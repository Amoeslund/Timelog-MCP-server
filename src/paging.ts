import { TimelogClient } from "./client.js";

type Raw = Record<string, unknown>;

export const PAGE_SIZE = 100;
export const MAX_PAGES = 20;

/** The list of items in a Timelog response, without unwrapping `Properties`. */
export function rawItems(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object") {
    for (const key of ["Entities", "Items", "Data", "Registrations"]) {
      const v = (data as Raw)[key];
      if (Array.isArray(v)) return v;
    }
  }
  return [];
}

function itemKey(item: unknown): string {
  const o = ((item as Raw)?.Properties as Raw) ?? (item as Raw);
  for (const k of ["TimeRegistrationID", "TimeRegistrationGUID", "GUID", "ID", "Id"]) {
    if (o?.[k] !== undefined && o[k] !== null) return `${k}:${String(o[k])}`;
  }
  return JSON.stringify(item);
}

/**
 * GETs every page of a list endpoint. Timelog list endpoints page their
 * results (reportedly 10 items by default), so a busy day can be cut short.
 * Requests large pages and keeps going until a page adds nothing new; if the
 * API ignores the paging parameters, the repeated first page stops the loop.
 * Returns the first page's response with the item list replaced by all items.
 */
export async function getAllPages(
  client: TimelogClient,
  path: string,
  params: Record<string, string>,
): Promise<unknown> {
  let first: unknown;
  const seen = new Set<string>();
  const all: unknown[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const data = await client.get(path, { ...params, pageNumber: String(page), pageSize: String(PAGE_SIZE) });
    if (page === 1) first = data;
    let added = 0;
    for (const item of rawItems(data)) {
      const key = itemKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      all.push(item);
      added++;
    }
    if (added === 0) break;
  }
  if (Array.isArray(first)) return all;
  if (first && typeof first === "object") {
    const key = ["Entities", "Items", "Data", "Registrations"].find((k) => Array.isArray((first as Raw)[k]));
    if (key) return { ...(first as Raw), [key]: all };
  }
  return first;
}
