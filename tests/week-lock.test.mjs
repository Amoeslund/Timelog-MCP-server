import test from "node:test";
import assert from "node:assert/strict";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { TimelogClient } from "../dist/client.js";
import { toWeekLock, weekBounds, fetchWeekLock, combineLock } from "../dist/week-lock.js";
import { registerCreateTimeRegistration } from "../dist/tools/create-registration.js";
import { registerUpdateTimeRegistration } from "../dist/tools/update-registration.js";
import { registerDayOverview } from "../dist/tools/day-overview.js";

test("weekBounds returns Monday–Sunday", () => {
  assert.deepEqual(weekBounds("2026-12-10"), { start: "2026-12-07", end: "2026-12-13" }); // Thursday
  assert.deepEqual(weekBounds("2026-12-07"), { start: "2026-12-07", end: "2026-12-13" }); // Monday
  assert.deepEqual(weekBounds("2026-12-13"), { start: "2026-12-07", end: "2026-12-13" }); // Sunday
});

const weekly = (...weeks) => ({
  Properties: { TotalRecord: String(weeks.length), TotalPage: "1", PageNumber: "1" },
  Entities: [{ Properties: { EmployeeUserID: 7, AggregationType: 1, Details: weeks } }],
});
const week = (StartDate, EndDate, TimesheetStatus) => ({ StartDate, EndDate, TimesheetStatus });

test("toWeekLock: Closed and Approved weeks are locked, Empty and Open are not", () => {
  for (const s of ["Closed", "Approved"]) {
    assert.deepEqual(toWeekLock("2026-12-10", weekly(week("2026-12-07", "2026-12-13", s))), { locked: true, status: s });
  }
  for (const s of ["Empty", "Open"]) {
    assert.deepEqual(toWeekLock("2026-12-10", weekly(week("2026-12-07", "2026-12-13", s))), { locked: false, status: s });
  }
});

test("toWeekLock: picks the week containing the date; unknown shapes are open", () => {
  const two = weekly(week("2026-11-30", "2026-12-06", "Approved"), week("2026-12-07", "2026-12-13", "Open"));
  assert.equal(toWeekLock("2026-12-10", two).locked, false);
  assert.equal(toWeekLock("2026-12-03", two).locked, true);
  assert.equal(toWeekLock("2026-12-20", two).locked, false);
  assert.equal(toWeekLock("2026-12-10", null).locked, false);
  assert.equal(toWeekLock("2026-12-10", { Properties: { TotalRecord: "0" } }).locked, false);
});

test("a day with a closed (Status: true) registration is locked even if the weekly status lags", () => {
  assert.deepEqual(combineLock({ locked: false, status: "Open" }, [{ Properties: { Status: true } }]), { locked: true, status: "Closed" });
  assert.deepEqual(combineLock({ locked: false }, [{ Properties: { Status: false } }]), { locked: false });
});

function mock(status, onWrite = () => {}) {
  globalThis.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes("/v1/user/me")) return Response.json({ Properties: { UserID: 7 } });
    if (u.includes("/v1/timesheet-status/weekly")) {
      if (status === "error") return new Response("boom", { status: 500 });
      return Response.json(weekly(week("2026-12-07", "2026-12-13", status)));
    }
    if (opts?.method === "POST") { onWrite(u); return Response.json({ ok: true }); }
    return Response.json({ Entities: [] });
  };
}

test("fetchWeekLock treats lookup errors as open", async () => {
  mock("error");
  const lock = await fetchWeekLock(new TimelogClient({ pat: "x", baseUrl: "https://api.example.com" }), "2026-12-10");
  assert.equal(lock.locked, false);
});

async function connect() {
  const server = new McpServer({ name: "t", version: "1" });
  const tl = new TimelogClient({ pat: "x", baseUrl: "https://api.example.com" });
  registerCreateTimeRegistration(server, tl);
  registerUpdateTimeRegistration(server, tl);
  registerDayOverview(server, tl);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

test("writes to a closed week are refused; open weeks still work", async () => {
  const writes = [];
  mock("Approved", (u) => writes.push(u));
  let client = await connect();
  const create = await client.callTool({ name: "create_time_registration", arguments: { TaskID: 1, Date: "2026-12-10", Hours: 1 } });
  assert.equal(create.isError, true);
  assert.match(create.content[0].text, /2026-12-07 – 2026-12-13 is closed \(timesheet Approved\)/);
  const update = await client.callTool({ name: "update_time_registration", arguments: { TimeRegistrationID: 1, TaskID: 1, Date: "2026-12-10", Hours: 2 } });
  assert.equal(update.isError, true);
  assert.equal(writes.length, 0);

  const day = await client.callTool({ name: "get_day_registrations", arguments: { date: "2026-12-10" } });
  assert.equal(day.structuredContent.locked, true);
  assert.equal(day.structuredContent.weekStatus, "Approved");

  mock("Open", (u) => writes.push(u));
  client = await connect();
  const ok = await client.callTool({ name: "create_time_registration", arguments: { TaskID: 1, Date: "2026-12-10", Hours: 1 } });
  assert.ok(!ok.isError, JSON.stringify(ok));
  assert.equal(writes.length, 1);
});
