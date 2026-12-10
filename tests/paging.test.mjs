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
    return Response.json({ Meta: "first", Entities: pageFor(Number(u.searchParams.get("pageNumber")), Number(u.searchParams.get("pageSize"))) });
  };
  return calls;
}

test("collects every page when the API honours pageNumber but caps the page size at 10", async () => {
  const calls = serve((n) => items.slice((n - 1) * 10, n * 10));
  const data = await getAllPages(client, "/v1/time-tracking-item/get-by-date", { startDate: "2026-12-10", endDate: "2026-12-10" });
  assert.equal(data.Entities.length, 25);
  assert.equal(data.Meta, "first");
  assert.equal(calls.length, 4); // 10 + 10 + 5 + empty
  assert.equal(calls[0].startDate, "2026-12-10");
  assert.equal(calls[0].pageSize, "100");
});

test("stops after one extra request when the API honours pageSize", async () => {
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

test("never requests more than MAX_PAGES pages", async () => {
  let id = 0;
  const calls = serve(() => [{ Properties: { TimeRegistrationID: ++id } }]);
  await getAllPages(client, "/x", {});
  assert.equal(calls.length, MAX_PAGES);
});
