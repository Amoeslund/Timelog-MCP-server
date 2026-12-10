import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/**
 * Loads the MCP Apps client bundle and turns its trailing `export{...}` into a
 * global, so it can be inlined in a classic <script> (widgets are sandboxed and
 * cannot load external scripts).
 */
export function loadAppBundle(): string {
  const path = require.resolve("@modelcontextprotocol/ext-apps/app-with-deps");
  const src = readFileSync(path, "utf8");
  const match = src.match(/export\s*\{([^}]*)\}\s*;?\s*$/);
  if (!match) throw new Error("Unexpected @modelcontextprotocol/ext-apps bundle format");
  const entries = match[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [local, exported = local] = s.split(/\s+as\s+/);
      return `${JSON.stringify(exported)}:${local}`;
    });
  return `${src.slice(0, match.index)}\nwindow.McpExtApps={${entries.join(",")}};`;
}

export function renderDayHoursHtml(): string {
  // Escape "</script" so the inlined bundle cannot close the tag early.
  const bundle = loadAppBundle().replace(/<\/script/gi, "<\\/script");
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { color-scheme: light dark; }
  body {
    margin: 0;
    font-family: var(--font-sans, system-ui, sans-serif);
    color: var(--color-text-primary, CanvasText);
    background: transparent;
  }
  .card {
    border: 1px solid var(--color-border-primary, rgba(127,127,127,.3));
    border-radius: var(--border-radius-lg, 12px);
    padding: 14px 16px;
    background: var(--color-background-primary, Canvas);
  }
  header { display: flex; align-items: center; gap: 8px; }
  h1 { font-size: 15px; margin: 0; flex: 1; font-weight: 600; }
  button {
    font: inherit; cursor: pointer; border-radius: 6px; padding: 2px 8px;
    border: 1px solid var(--color-border-primary, rgba(127,127,127,.3));
    background: var(--color-background-secondary, transparent);
    color: inherit;
  }
  .total { font-size: 28px; font-weight: 700; margin: 8px 0 2px; }
  .total small { font-size: 13px; font-weight: 400; color: var(--color-text-secondary, GrayText); }
  ul { list-style: none; padding: 0; margin: 10px 0 0; }
  li {
    display: flex; gap: 12px; padding: 8px 0;
    border-top: 1px solid var(--color-border-secondary, rgba(127,127,127,.15));
  }
  .main { flex: 1; min-width: 0; }
  .task { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta { font-size: 12px; color: var(--color-text-secondary, GrayText); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hours input {
    width: 64px; font: inherit; font-weight: 600; text-align: right; font-variant-numeric: tabular-nums;
    border: 1px solid transparent; border-bottom: 1px dashed var(--color-border-primary, rgba(127,127,127,.5));
    border-radius: 6px; padding: 2px 4px; margin-right: 2px;
    background: transparent; color: inherit;
  }
  .hours input:hover, .hours input:focus { border-color: var(--color-border-primary, rgba(127,127,127,.4)); outline: none; }
  .hours input.saving { opacity: .5; }
  .hours input.failed { border-color: var(--color-text-danger, #c0392b); }
  .hours { font-variant-numeric: tabular-nums; font-weight: 600; white-space: nowrap; }
  .empty, .error { font-size: 13px; color: var(--color-text-secondary, GrayText); margin-top: 8px; }
  .error { color: var(--color-text-danger, #c0392b); }
</style>
</head>
<body>
<div class="card">
  <header>
    <button id="prev" title="Previous day" aria-label="Previous day">&#8249;</button>
    <h1 id="title">Hours</h1>
    <button id="next" title="Next day" aria-label="Next day">&#8250;</button>
    <button id="refresh" title="Refresh" aria-label="Refresh">&#8635;</button>
  </header>
  <div class="total" id="total">–</div>
  <ul id="list"></ul>
  <div id="status" class="empty">Waiting for data…</div>
</div>
<script>${bundle}</script>
<script>
(() => {
  const { App, applyDocumentTheme, applyHostStyleVariables, applyHostFonts } = window.McpExtApps;
  const $ = (id) => document.getElementById(id);
  let currentDate;

  const fmtHours = (h) => (Math.round(h * 100) / 100).toLocaleString(undefined, { maximumFractionDigits: 2 }) + " h";
  const fmtDate = (d) => new Date(d + "T00:00:00").toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
  const shift = (d, days) => {
    const t = new Date(d + "T00:00:00Z");
    t.setUTCDate(t.getUTCDate() + days);
    return t.toISOString().slice(0, 10);
  };

  function setStatus(text, isError) {
    $("status").textContent = text || "";
    $("status").className = isError ? "error" : "empty";
  }

  function render(o) {
    if (!o || !o.date || !Array.isArray(o.registrations)) return;
    currentDate = o.date;
    $("title").textContent = fmtDate(o.date);
    $("total").innerHTML = "";
    $("total").append(fmtHours(o.totalHours || 0));
    const small = document.createElement("small");
    small.textContent = " logged";
    $("total").append(small);
    const list = $("list");
    list.replaceChildren(...o.registrations.map((r) => {
      const li = document.createElement("li");
      const main = document.createElement("div");
      main.className = "main";
      const task = document.createElement("div");
      task.className = "task";
      task.textContent = r.task || "Registration";
      main.append(task);
      const meta = [r.project, r.comment].filter(Boolean).join(" · ");
      if (meta) {
        const m = document.createElement("div");
        m.className = "meta";
        m.textContent = meta;
        main.append(m);
      }
      const hours = document.createElement("div");
      hours.className = "hours";
      if (r.id !== undefined && r.taskId !== undefined) hours.append(hoursInput(r), "h");
      else hours.textContent = fmtHours(r.hours || 0);
      li.append(main, hours);
      return li;
    }));
    setStatus(o.registrations.length ? "" : "No hours registered on this day.");
  }

  function hoursInput(r) {
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.max = "24";
    input.step = "0.25";
    input.value = String(r.hours || 0);
    input.title = "Edit hours";
    input.setAttribute("aria-label", "Hours for " + (r.task || "registration"));
    const save = async () => {
      const value = Number(input.value);
      if (!Number.isFinite(value) || value < 0 || value === r.hours) { input.value = String(r.hours || 0); return; }
      input.classList.remove("failed");
      input.classList.add("saving");
      input.disabled = true;
      try {
        const args = { TimeRegistrationID: r.id, TaskID: r.taskId, Date: currentDate, Hours: value };
        if (r.billable !== undefined) args.Billable = r.billable;
        const res = await app.callServerTool({ name: "update_time_registration", arguments: args });
        if (res.isError) throw new Error(res.content?.[0]?.text || "Update failed");
        if (res.structuredContent?.registrations) render(res.structuredContent);
        else await load(currentDate);
        app.updateModelContext?.({
          content: [{ type: "text", text: "User changed hours for '" + (r.task || r.id) + "' on " + currentDate + " from " + r.hours + " to " + value + " in the widget." }],
        }).catch(() => {});
      } catch (e) {
        input.classList.add("failed");
        input.value = String(r.hours || 0);
        setStatus(String(e?.message || e), true);
      } finally {
        input.classList.remove("saving");
        input.disabled = false;
      }
    };
    input.addEventListener("change", save);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); if (e.key === "Escape") { input.value = String(r.hours || 0); input.blur(); } });
    return input;
  }

  const app = new App({ name: "Timelog day hours", version: "1.0.0" });

  async function load(date) {
    if (!date) return;
    setStatus("Loading…");
    try {
      const res = await app.callServerTool({ name: "get_day_registrations", arguments: { date } });
      if (res.isError) throw new Error(res.content?.[0]?.text || "Request failed");
      render(res.structuredContent);
    } catch (e) {
      setStatus(String(e?.message || e), true);
    }
  }

  function applyContext(ctx) {
    if (!ctx) return;
    if (ctx.theme) applyDocumentTheme(ctx.theme);
    if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
  }

  app.ontoolinput = (params) => {
    const date = params?.arguments?.Date || params?.arguments?.date;
    if (date) { currentDate = date; $("title").textContent = fmtDate(date); setStatus("Loading…"); }
  };
  app.ontoolresult = (result) => {
    if (result?.structuredContent?.registrations) render(result.structuredContent);
    else load(currentDate);
  };
  app.onhostcontextchanged = applyContext;

  $("prev").onclick = () => currentDate && load(shift(currentDate, -1));
  $("next").onclick = () => currentDate && load(shift(currentDate, 1));
  $("refresh").onclick = () => load(currentDate);

  app.connect().then(() => applyContext(app.getHostContext())).catch((e) => setStatus(String(e?.message || e), true));
})();
</script>
</body>
</html>`;
}
