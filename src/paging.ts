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
 * GETs every page of a paged list endpoint. Paged Timelog endpoints take
 * `$page` / `$pagesize` (default page size 10) and report `PageNumber` /
 * `TotalPage` as strings in `Properties` (https://docs.timelog.com/rest/conventions/pagination).
 * Stops on the last page, on an empty page (`Entities` omitted), or when a page
 * adds nothing new. Returns the first page's response with the item list
 * replaced by all items.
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
    const data = await client.get(path, { ...params, $page: String(page), $pagesize: String(PAGE_SIZE) });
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
    const paging = (data as { Properties?: { PageNumber?: unknown; TotalPage?: unknown } })?.Properties;
    const pageNumber = parseInt(String(paging?.PageNumber ?? ""), 10);
    const totalPage = parseInt(String(paging?.TotalPage ?? ""), 10);
    if (Number.isFinite(pageNumber) && Number.isFinite(totalPage) && pageNumber >= totalPage) break;
  }
  if (Array.isArray(first)) return all;
  if (first && typeof first === "object") {
    const key = ["Entities", "Items", "Data", "Registrations"].find((k) => Array.isArray((first as Raw)[k]));
    if (key) return { ...(first as Raw), [key]: all };
  }
  return first;
}
