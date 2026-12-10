import { McpServer } from "@modelcontextprotocol/server";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
  RESOURCE_URI_META_KEY,
} from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import { TimelogClient } from "../client.js";
import { getAllPages, rawItems } from "../paging.js";
import { combineLock, fetchWeeklyLock } from "../week-lock.js";
import { renderDayHoursHtml } from "../ui/day-hours.js";

export const DAY_HOURS_URI = "ui://timelog/day-hours.html";

/** `_meta` that makes a tool render the day-hours widget in hosts that support MCP Apps. */
export const DAY_HOURS_TOOL_META = { ui: { resourceUri: DAY_HOURS_URI }, [RESOURCE_URI_META_KEY]: DAY_HOURS_URI };

export interface DayRegistration {
  id?: string | number;
  /** GUID of the registration, if the API returns one (preferred for deletion). */
  guid?: string;
  taskId?: string | number;
  billable?: boolean;
  task?: string;
  project?: string;
  comment?: string;
  hours: number;
}

export interface DayOverview {
  date: string;
  totalHours: number;
  registrations: DayRegistration[];
  /** True when the day's week is submitted/approved: the widget then disables editing. */
  locked?: boolean;
  /** Timesheet status text for the week, when known. */
  weekStatus?: string;
  [key: string]: unknown;
}

type Raw = Record<string, unknown>;

const pick = (o: Raw, ...keys: string[]) => keys.map((k) => o[k]).find((v) => v !== undefined && v !== null && v !== "");
const str = (v: unknown) => (v === undefined ? undefined : String(v));

function toItems(data: unknown): Raw[] {
  if (Array.isArray(data)) return data.map((d) => ((d as Raw)?.Properties as Raw) ?? (d as Raw));
  if (data && typeof data === "object") {
    const o = data as Raw;
    for (const key of ["Entities", "Items", "Data", "Registrations"]) {
      if (Array.isArray(o[key])) return toItems(o[key]);
    }
    if (o.Properties && typeof o.Properties === "object") return toItems(o.Properties);
  }
  return [];
}

function toHours(o: Raw): number {
  const hours = pick(o, "Hours", "RegHours", "RegistrationHours", "TotalHours");
  if (hours !== undefined) return Number(hours) || 0;
  const minutes = pick(o, "Minutes", "RegMinutes");
  return minutes !== undefined ? (Number(minutes) || 0) / 60 : 0;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toGuid(o: Raw): string | undefined {
  for (const key of ["TimeRegistrationGUID", "TimeRegistrationGuid", "GUID", "Guid", "ID", "Id", "TimeRegistrationID"]) {
    const v = o[key];
    if (typeof v === "string" && UUID.test(v)) return v;
  }
  return undefined;
}

function toBillable(o: Raw): boolean | undefined {
  const b = pick(o, "Billable", "IsBillable");
  if (b !== undefined) return Boolean(b);
  const bh = pick(o, "BillableHours", "BillableMinutes");
  return bh !== undefined ? Number(bh) > 0 : undefined;
}

/** Normalises the Timelog get-by-date response for a single day. */
export function toDayOverview(date: string, data: unknown): DayOverview {
  const registrations = toItems(data)
    .filter((o) => {
      const d = pick(o, "Date", "RegistrationDate");
      return d === undefined || String(d).startsWith(date);
    })
    .map((o) => ({
      id: pick(o, "TimeRegistrationID", "ID", "Id") as string | number | undefined,
      guid: toGuid(o),
      taskId: pick(o, "TaskID", "TaskId") as string | number | undefined,
      billable: toBillable(o),
      task: str(pick(o, "TaskName", "TaskNo", "Name", "AbsenceCodeName", "AbsenceName")),
      project: str(pick(o, "ProjectName", "ProjectNo", "CustomerName")),
      comment: str(pick(o, "Comment", "AdditionalComment")),
      hours: Math.round(toHours(o) * 100) / 100,
    }));
  const totalHours = Math.round(registrations.reduce((sum, r) => sum + r.hours, 0) * 100) / 100;
  return { date, totalHours, registrations };
}

export interface TaskOption {
  id: string | number;
  name: string;
  project?: string;
}

/** Normalises the Timelog task search response into selectable options. */
export function toTaskOptions(data: unknown): { tasks: TaskOption[]; [key: string]: unknown } {
  const tasks = toItems(data).flatMap((o) => {
    const id = pick(o, "TaskID", "TaskId", "ID", "Id") as string | number | undefined;
    if (id === undefined) return [];
    const name = str(pick(o, "TaskName", "Name", "TaskNo")) ?? String(id);
    return [{ id, name, project: str(pick(o, "ProjectName", "ProjectNo", "CustomerName")) }];
  });
  return { tasks };
}

export async function fetchDayOverview(client: TimelogClient, date: string): Promise<DayOverview> {
  const [data, weekly] = await Promise.all([
    getAllPages(client, "/v1/time-tracking-item/get-by-date", { startDate: date, endDate: date }),
    fetchWeeklyLock(client, date),
  ]);
  const lock = combineLock(weekly, rawItems(data));
  return { ...toDayOverview(date, data), locked: lock.locked, ...(lock.status && { weekStatus: lock.status }) };
}

/** Best-effort day overview for attaching to a write result; never fails the write. */
export async function tryFetchDayOverview(client: TimelogClient, date: string): Promise<DayOverview | undefined> {
  try {
    return await fetchDayOverview(client, date);
  } catch {
    return undefined;
  }
}

let html: string | undefined;

export function registerDayOverview(server: McpServer, client: TimelogClient) {
  registerAppResource(
    server,
    "Timelog day hours",
    DAY_HOURS_URI,
    { description: "Widget showing the hours registered on a day" },
    async () => ({
      contents: [{ uri: DAY_HOURS_URI, mimeType: RESOURCE_MIME_TYPE, text: (html ??= renderDayHoursHtml()) }],
    }),
  );

  registerAppTool(
    server,
    "get_day_registrations",
    {
      description: "Show the time registrations and total hours for a single day.",
      inputSchema: z.object({
        date: z.string().describe("Date, format YYYY-MM-DD"),
      }),
      _meta: DAY_HOURS_TOOL_META,
    },
    async ({ date }) => {
      const overview = await fetchDayOverview(client, date);
      return {
        content: [{ type: "text" as const, text: JSON.stringify(overview, null, 2) }],
        structuredContent: overview,
      };
    },
  );
}
