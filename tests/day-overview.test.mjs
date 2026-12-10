import test from "node:test";
import vm from "node:vm";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { TimelogClient } from "../dist/client.js";
import { DAY_HOURS_URI, registerDayOverview, toDayOverview, toTaskOptions } from "../dist/tools/day-overview.js";
import { registerCreateTimeRegistration } from "../dist/tools/create-registration.js";
import { registerDeleteTimeRegistration } from "../dist/tools/delete-registration.js";
import { renderDayHoursHtml } from "../dist/ui/day-hours.js";

const entities = [
  { Properties: { ID: 1, Date: "2026-12-10T00:00:00", TaskName: "Dev", ProjectName: "Acme", Hours: 2.5, Comment: "API" } },
  { Properties: { ID: 2, Date: "2026-12-10T00:00:00", TaskName: "Meeting", Minutes: 30 } },
  { Properties: { ID: 3, Date: "2026-12-11T00:00:00", TaskName: "Other day", Hours: 7 } },
];

test("toDayOverview normalises entities and filters to the day", () => {
  const o = toDayOverview("2026-12-10", { Entities: entities });
  assert.equal(o.totalHours, 3);
  assert.deepEqual(o.registrations.map((r) => [r.task, r.hours]), [["Dev", 2.5], ["Meeting", 0.5]]);
  assert.equal(o.registrations[0].project, "Acme");
});

test("toDayOverview exposes the registration GUID for deletion", () => {
  const guid = "3f2b8c1e-9a4d-4e2b-8f7a-1c2d3e4f5a6b";
  const o = toDayOverview("2026-12-10", [{ Properties: { TimeRegistrationID: 42, ID: guid, Hours: 1 } }, { Properties: { ID: 7, Hours: 1 } }]);
  assert.equal(o.registrations[0].guid, guid);
  assert.equal(o.registrations[0].id, 42);
  assert.equal(o.registrations[1].guid, undefined);
});

test("toDayOverview handles empty / unknown shapes", () => {
  assert.deepEqual(toDayOverview("2026-12-10", null).registrations, []);
  assert.equal(toDayOverview("2026-12-10", []).totalHours, 0);
});

test("toTaskOptions normalises task search results", () => {
  const { tasks } = toTaskOptions({ Entities: [{ Properties: { TaskID: 5, TaskName: "Dev", ProjectName: "Acme" } }, { Properties: { Foo: 1 } }] });
  assert.deepEqual(tasks, [{ id: 5, name: "Dev", project: "Acme" }]);
});

test("widget HTML inlines the MCP Apps bundle without module exports", () => {
  const html = renderDayHoursHtml();
  assert.match(html, /window\.McpExtApps=\{/);
  assert.doesNotMatch(html, /export\s*\{[^}]*\}\s*;?\s*<\/script>/);
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi)].map((m) => m[1]);
  assert.equal(scripts.length, 2);
  for (const src of scripts) new vm.Script(src); // throws on syntax errors
});

let requests = [];
async function connect() {
  requests = [];
  globalThis.fetch = async (url, opts) => {
    requests.push({ url: String(url), method: opts?.method ?? "GET" });
    if (opts?.method === "DELETE") return new Response(null, { status: 204 });
    if (String(url).includes("/v1/user/me")) return Response.json({ Properties: { UserID: 7 } });
    if (opts?.method === "POST") return Response.json({ ok: true });
    return Response.json({ Entities: entities });
  };
  const server = new McpServer({ name: "t", version: "1" });
  const tl = new TimelogClient({ pat: "x", baseUrl: "https://api.example.com" });
  registerDayOverview(server, tl);
  registerCreateTimeRegistration(server, tl);
  registerDeleteTimeRegistration(server, tl);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "c", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

test("create_time_registration links the widget and returns the day overview", async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  const create = tools.find((t) => t.name === "create_time_registration");
  assert.equal(create._meta.ui.resourceUri, DAY_HOURS_URI);

  const res = await client.callTool({ name: "create_time_registration", arguments: { TaskID: 1, Date: "2026-12-10", Hours: 1 } });
  assert.equal(res.structuredContent.totalHours, 3);

  const resource = await client.readResource({ uri: DAY_HOURS_URI });
  assert.equal(resource.contents[0].mimeType, "text/html;profile=mcp-app");
});

test("delete_time_registration accepts a numeric TimeRegistrationID or a GUID", async () => {
  const client = await connect();
  for (const id of [42, "42", "3f2b8c1e-9a4d-4e2b-8f7a-1c2d3e4f5a6b"]) {
    const res = await client.callTool({ name: "delete_time_registration", arguments: { id } });
    assert.ok(!res.isError, JSON.stringify(res));
    assert.equal(requests.at(-1).url, `https://api.example.com/v1/time-registration/${id}`);
    assert.equal(requests.at(-1).method, "DELETE");
  }
  const bad = await client.callTool({ name: "delete_time_registration", arguments: { id: "../user/me" } });
  assert.ok(bad.isError);
});
