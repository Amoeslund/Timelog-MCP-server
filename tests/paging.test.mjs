import test from "node:test";
import assert from "node:assert/strict";
import { TimelogClient } from "../dist/client.js";
import { getAllPages, MAX_PAGES } from "../dist/paging.js";

const items = Array.from({ length: 25 }, (_, i) => ({ Properties: { TimeRegistrationID: i + 1, Hours: 1 } }));
const client = new TimelogClient({ pat: "x", baseUrl: "https://api.example.com" });

function serve(pageFor) {
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    calls.push(Object.fromEntries(u.searchParams));
    const entities = pageFor(Number(u.searchParams.get("$page")), Number(u.searchParams.get("$pagesize")));
    return Response.json({ Meta: "first", ...(entities.length && { Entities: entities }) });
  };
  return calls;
}

test("collects every page when the API caps the page size at 10", async () => {
  const calls = serve((n) => items.slice((n - 1) * 10, n * 10));
  const data = await getAllPages(client, "/v1/time-tracking-item/get-by-date", { startDate: "2026-12-10", endDate: "2026-12-10" });
  assert.equal(data.Entities.length, 25);
  assert.equal(data.Meta, "first");
  assert.equal(calls.length, 4); // 10 + 10 + 5 + empty
  assert.equal(calls[0].startDate, "2026-12-10");
  assert.equal(calls[0].$pagesize, "100");
  assert.equal(calls[0].$page, "1");
});

test("stops after one extra request when there is no paging info", async () => {
  const calls = serve((n, size) => items.slice((n - 1) * size, n * size));
  const data = await getAllPages(client, "/x", {});
  assert.equal(data.Entities.length, 25);
  assert.equal(calls.length, 2);
});

test("stops on a repeated page when the API ignores paging parameters", async () => {
  const calls = serve(() => items);
  const data = await getAllPages(client, "/x", {});
  assert.equal(data.Entities.length, 25);
  assert.equal(calls.length, 2);
});

test("stops on the last page reported by TotalPage", async () => {
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    const page = Number(u.searchParams.get("$page"));
    calls.push(page);
    return Response.json({ Properties: { TotalRecord: "25", TotalPage: "3", PageNumber: String(page) }, Entities: items.slice((page - 1) * 10, page * 10) });
  };
  const data = await getAllPages(client, "/x", {});
  assert.equal(data.Entities.length, 25);
  assert.deepEqual(calls, [1, 2, 3]);
  assert.equal(data.Properties.TotalRecord, "25");
});

test("never requests more than MAX_PAGES pages", async () => {
  let id = 0;
  const calls = serve(() => [{ Properties: { TimeRegistrationID: ++id } }]);
  await getAllPages(client, "/x", {});
  assert.equal(calls.length, MAX_PAGES);
});
