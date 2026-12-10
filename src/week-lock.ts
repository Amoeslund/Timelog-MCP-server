import { TimelogClient } from "./client.js";
import { rawItems } from "./paging.js";

type Raw = Record<string, unknown>;

export interface WeekLock {
  /** True when the week's timesheet is submitted (Closed) or Approved, so it must not be edited. */
  locked: boolean;
  /** Status text from Timelog, when it gives one. */
  status?: string;
}

/** Monday and Sunday (YYYY-MM-DD) of the ISO week containing `date`. */
export function weekBounds(date: string): { start: string; end: string } {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  const offset = (d.getUTCDay() + 6) % 7; // days since Monday
  const start = new Date(d);
  start.setUTCDate(d.getUTCDate() - offset);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

/**
 * Reads `GET /v1/timesheet-status/weekly`
 * (https://docs.timelog.com/api-reference/rest/v1/get-v1-timesheet-status-weekly):
 * one entity per employee with a `Details` list of weeks, each with
 * `TimesheetStatus` = Empty | Open | Closed (submitted) | Approved and
 * `StartDate` / `EndDate`. Closed and Approved weeks are locked.
 * Anything unrecognised counts as open, so a parsing problem never blocks
 * normal logging (Timelog itself still rejects writes to locked days).
 */
export function toWeekLock(date: string, data: unknown): WeekLock {
  const employees = rawItems(data).map((d) => ((d as Raw)?.Properties as Raw) ?? (d as Raw));
  for (const employee of employees) {
    const details = Array.isArray(employee?.Details) ? (employee.Details as unknown[]) : [];
    for (const d of details) {
      const week = ((d as Raw)?.Properties as Raw) ?? (d as Raw);
      const start = String(week?.StartDate ?? "").slice(0, 10);
      const end = String(week?.EndDate ?? "").slice(0, 10);
      if (!start || !end || date < start || date > end) continue;
      const status = typeof week.TimesheetStatus === "string" ? week.TimesheetStatus : undefined;
      if (status === "Closed" || status === "Approved") return { locked: true, status };
      if (status) return { locked: false, status };
    }
  }
  return { locked: false };
}

/** Live check: get-by-date rows carry `Status: true` once the employee has submitted (closed) the day. */
export function dayIsClosed(items: unknown[]): boolean {
  return items.some((d) => (((d as Raw)?.Properties as Raw) ?? (d as Raw))?.Status === true);
}

const userIds = new WeakMap<TimelogClient, Promise<number>>();

function myUserId(client: TimelogClient): Promise<number> {
  let id = userIds.get(client);
  if (!id) {
    id = client.get<{ Properties: { UserID: number } }>("/v1/user/me").then((me) => me.Properties.UserID);
    id.catch(() => userIds.delete(client));
    userIds.set(client, id);
  }
  return id;
}

/** Weekly timesheet status for the authenticated user. Any lookup failure counts as open. */
export async function fetchWeeklyLock(client: TimelogClient, date: string): Promise<WeekLock> {
  try {
    const { start, end } = weekBounds(date);
    const weekly = await client.get("/v1/timesheet-status/weekly", {
      startDate: start,
      endDate: end,
      userId: String(await myUserId(client)),
      $pagesize: "50",
    });
    return toWeekLock(date, weekly);
  } catch {
    return { locked: false };
  }
}

/** Combines the (pre-computed) weekly status with the live closed flag on the day's rows. */
export function combineLock(weekly: WeekLock, dayItems: unknown[]): WeekLock {
  if (!weekly.locked && dayIsClosed(dayItems)) return { locked: true, status: "Closed" };
  return weekly;
}

/** Week lock for the authenticated user. Any lookup failure counts as open. */
export async function fetchWeekLock(client: TimelogClient, date: string): Promise<WeekLock> {
  const [weekly, day] = await Promise.all([
    fetchWeeklyLock(client, date),
    client.get("/v1/time-tracking-item/get-by-date", { startDate: date, endDate: date, $pagesize: "1" }).catch(() => undefined),
  ]);
  return combineLock(weekly, rawItems(day));
}

/** Throws if the week containing `date` is closed for the authenticated user. */
export async function assertWeekOpen(client: TimelogClient, date: string): Promise<void> {
  const lock = await fetchWeekLock(client, date);
  if (lock.locked) {
    const { start, end } = weekBounds(date);
    throw new Error(
      `The week ${start} – ${end} is closed${lock.status ? ` (timesheet ${lock.status})` : ""}; registrations in it can't be changed.`,
    );
  }
}
