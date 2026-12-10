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
  .total-row { display: flex; align-items: baseline; gap: 12px; height: 40px; margin-top: 6px; }
  .total { font-size: 28px; font-weight: 700; white-space: nowrap; }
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
  .hours { min-width: 72px; text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; white-space: nowrap; }
  .add-toggle { margin-top: 10px; width: 100%; padding: 6px; }
  .add-toggle:disabled { cursor: default; opacity: .6; }
  #status.locked { color: var(--color-text-secondary, GrayText); }
  form.add { display: none; margin-top: 10px; gap: 8px; flex-direction: column; }
  form.add.open { display: flex; }
  form.add .row { display: flex; gap: 8px; }
  form.add input[type=text], form.add input[type=number], form.add input[type=search] {
    font: inherit; padding: 5px 8px; border-radius: 6px; min-width: 0;
    border: 1px solid var(--color-border-primary, rgba(127,127,127,.4));
    background: var(--color-background-primary, Canvas); color: inherit;
  }
  form.add .task-search { flex: 1; }
  form.add .hours-in { width: 80px; }
  form.add .comment-in { flex: 1; }
  .results { list-style: none; margin: 0; padding: 0; height: 156px; overflow: auto;
    border: 1px solid var(--color-border-secondary, rgba(127,127,127,.2)); border-radius: 6px; }
  .results li { border-top: 0; padding: 6px 8px; cursor: pointer; display: block; }
  .results li:hover, .results li.active { background: var(--color-background-secondary, rgba(127,127,127,.12)); }
  .selected { font-size: 13px; height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .primary { background: var(--color-background-info, #2563eb); color: var(--color-text-inverse, #fff); border-color: transparent; }
  .del, .del-slot { width: 64px; flex: none; }
  .del {
    border: 0; background: transparent; padding: 2px 0; text-align: center; align-self: center;
    color: var(--color-text-secondary, GrayText); opacity: .6;
  }
  li:hover .del, .del:focus { opacity: 1; }
  .del.confirm {
    opacity: 1; color: var(--color-text-inverse, #fff);
    background: var(--color-text-danger, #c0392b); font-size: 12px;
  }
  #status {
    flex: 1; min-width: 0; text-align: right; font-size: 13px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    color: var(--color-text-secondary, GrayText);
  }
  #status.error { color: var(--color-text-danger, #c0392b); }
  #list { transition: opacity .15s; }
  #list.loading { opacity: .45; pointer-events: none; }
  #list > li { box-sizing: border-box; min-height: 52px; }
  li.placeholder { align-items: center; color: var(--color-text-secondary, GrayText); font-size: 13px; }
  .skeleton { height: 12px; border-radius: 4px; background: var(--color-background-secondary, rgba(127,127,127,.15)); }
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
  <div class="total-row">
    <div class="total" id="total">– h</div>
    <div id="status" role="status" aria-live="polite"></div>
  </div>
  <ul id="list">
    <li class="placeholder"><div class="main"><div class="skeleton" style="width:55%"></div><div class="skeleton" style="width:35%;margin-top:8px"></div></div></li>
    <li class="placeholder"><div class="main"><div class="skeleton" style="width:45%"></div><div class="skeleton" style="width:30%;margin-top:8px"></div></div></li>
  </ul>
  <button type="button" id="add-toggle" class="add-toggle">+ Add registration</button>
  <form id="add" class="add" autocomplete="off">
    <input type="search" id="task-search" class="task-search" placeholder="Search task or project…" aria-label="Search task">
    <ul id="results" class="results" role="listbox"></ul>
    <div id="selected" class="selected"></div>
    <div class="row">
      <input type="number" id="add-hours" class="hours-in" min="0.25" max="24" step="0.25" placeholder="Hours" aria-label="Hours" required>
      <input type="text" id="add-comment" class="comment-in" placeholder="Comment (optional)" aria-label="Comment">
    </div>
    <div class="row">
      <button type="submit" id="add-save" class="primary">Add</button>
      <button type="button" id="add-cancel">Cancel</button>
    </div>
  </form>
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

  // Closed (submitted/approved) weeks are read-only: no inline edits, deletes or adds.
  let weekLocked = false;
  function setLocked(locked, status) {
    weekLocked = locked;
    const toggle = $("add-toggle");
    toggle.disabled = locked;
    toggle.textContent = locked ? "\u{1F512} Week is closed" : "+ Add registration";
    if (locked && form.classList.contains("open")) toggleForm(false);
    if (locked) {
      // Timelog's "Closed" week status means submitted, awaiting approval.
      setStatus("\u{1F512} " + (status === "Approved" ? "Approved" : "Submitted"));
      $("status").classList.add("locked");
    } else setStatus("");
  }

  function setStatus(text, isError) {
    $("status").textContent = text || "";
    $("status").title = text || "";
    $("status").className = isError ? "error" : "";
  }

  function render(o) {
    if (!o || !o.date || !Array.isArray(o.registrations)) return;
    const locked = !!o.locked;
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
      const m = document.createElement("div");
      m.className = "meta";
      m.textContent = [r.project, r.comment].filter(Boolean).join(" · ") || "\u00a0";
      main.append(m);
      const hours = document.createElement("div");
      hours.className = "hours";
      if (!locked && r.id != null && r.taskId != null) hours.append(hoursInput(r), "h");
      else hours.textContent = fmtHours(r.hours || 0);
      li.append(main, hours);
      if (!locked && deleteId(r) !== undefined) li.append(deleteButton(r));
      else if (!locked && o.registrations.some((x) => deleteId(x) !== undefined)) {
        const slot = document.createElement("span");
        slot.className = "del-slot";
        li.append(slot);
      }
      return li;
    }));
    if (!o.registrations.length) {
      const li = document.createElement("li");
      li.className = "placeholder";
      li.innerHTML = '<div class="main"><div class="task">No hours registered</div><div class="meta">Use + Add registration below</div></div>';
      list.append(li);
    }
    list.classList.remove("loading");
    holdHeight(list);
    setLocked(locked, o.weekStatus);
  }

  // Never let the list shrink while the widget is open: switching days or
  // deleting rows would otherwise make the whole widget jump up and down.
  let listMax = 0;
  function holdHeight(list) {
    list.style.minHeight = "";
    listMax = Math.max(listMax, list.offsetHeight);
    list.style.minHeight = listMax + "px";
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

  // Prefer the GUID when the API gives one, else the numeric TimeRegistrationID.
  const deleteId = (r) => r.guid ?? r.id;

  function deleteButton(r) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "del";
    btn.textContent = "\u{1F5D1}";
    btn.title = "Delete registration";
    btn.setAttribute("aria-label", "Delete " + (r.task || "registration"));
    let armed, timer;
    const disarm = () => {
      armed = false;
      clearTimeout(timer);
      btn.classList.remove("confirm");
      btn.textContent = "\u{1F5D1}";
    };
    btn.onclick = async () => {
      if (!armed) {
        armed = true;
        btn.classList.add("confirm");
        btn.textContent = "Delete?";
        timer = setTimeout(disarm, 3000);
        return;
      }
      clearTimeout(timer);
      btn.disabled = true;
      setStatus("Deleting…");
      try {
        const res = await app.callServerTool({ name: "delete_time_registration", arguments: { id: deleteId(r) } });
        if (res.isError) throw new Error(res.content?.[0]?.text || "Delete failed");
        await load(currentDate);
        app.updateModelContext?.({
          content: [{ type: "text", text: "User deleted the " + r.hours + " h registration on '" + (r.task || deleteId(r)) + "' for " + currentDate + " in the widget." }],
        }).catch(() => {});
      } catch (e) {
        btn.disabled = false;
        disarm();
        setStatus(String(e?.message || e), true);
      }
    };
    btn.addEventListener("blur", () => armed && setTimeout(disarm, 150));
    return btn;
  }

  const app = new App({ name: "Timelog day hours", version: "1.0.0" });

  async function load(date) {
    if (!date) return;
    currentDate = date;
    $("title").textContent = fmtDate(date);
    $("list").classList.add("loading");
    setStatus("Loading…");
    try {
      const res = await app.callServerTool({ name: "get_day_registrations", arguments: { date } });
      if (res.isError) throw new Error(res.content?.[0]?.text || "Request failed");
      render(res.structuredContent);
    } catch (e) {
      $("list").classList.remove("loading");
      setStatus(String(e?.message || e), true);
    }
  }

  function applyContext(ctx) {
    if (!ctx) return;
    if (ctx.theme) applyDocumentTheme(ctx.theme);
    if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
  }

  app.addEventListener("toolinput", (params) => {
    const date = params?.arguments?.Date || params?.arguments?.date;
    if (date) { currentDate = date; $("title").textContent = fmtDate(date); setStatus("Loading…"); }
  });
  app.addEventListener("toolresult", (result) => {
    if (result?.structuredContent?.registrations) render(result.structuredContent);
    else load(currentDate);
  });
  app.addEventListener("hostcontextchanged", applyContext);

  // --- Add registration ---
  let selectedTask, searchTimer, searchSeq = 0;
  const form = $("add");

  function resetForm() {
    form.reset();
    selectedTask = undefined;
    $("results").replaceChildren();
    $("selected").textContent = "";
  }
  function toggleForm(open) {
    form.classList.toggle("open", open);
    $("add-toggle").style.display = open ? "none" : "";
    if (open) { $("task-search").focus(); searchTasks(""); } else resetForm();
  }
  function selectTask(t) {
    selectedTask = t;
    $("selected").textContent = "Task: " + t.name + (t.project ? " · " + t.project : "");
    $("results").replaceChildren();
    $("task-search").value = "";
    $("add-hours").focus();
  }
  async function searchTasks(text) {
    const seq = ++searchSeq;
    if (!$("results").children.length) {
      const li = document.createElement("li");
      li.className = "meta";
      li.textContent = "Searching…";
      $("results").replaceChildren(li);
    }
    try {
      const args = text ? { searchText: text } : {};
      const res = await app.callServerTool({ name: "search_tasks", arguments: args });
      if (seq !== searchSeq) return;
      if (res.isError) throw new Error(res.content?.[0]?.text || "Search failed");
      const tasks = (res.structuredContent?.tasks || []).slice(0, 10);
      $("results").replaceChildren(...tasks.map((t) => {
        const li = document.createElement("li");
        li.setAttribute("role", "option");
        const name = document.createElement("div");
        name.className = "task";
        name.textContent = t.name;
        li.append(name);
        if (t.project) {
          const m = document.createElement("div");
          m.className = "meta";
          m.textContent = t.project;
          li.append(m);
        }
        li.onclick = () => selectTask(t);
        return li;
      }));
      if (!tasks.length) {
        const li = document.createElement("li");
        li.className = "meta";
        li.textContent = text ? "No tasks match \u201c" + text + "\u201d." : "Type to search tasks.";
        $("results").append(li);
      }
    } catch (e) {
      if (seq === searchSeq) setStatus(String(e?.message || e), true);
    }
  }
  $("task-search").addEventListener("input", (e) => {
    clearTimeout(searchTimer);
    const text = e.target.value.trim();
    searchTimer = setTimeout(() => searchTasks(text), 300);
  });
  $("task-search").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); $("results").firstElementChild?.click(); }
  });
  $("add-toggle").onclick = () => { if (!weekLocked) toggleForm(true); };
  $("add-cancel").onclick = () => toggleForm(false);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const hours = Number($("add-hours").value);
    if (!selectedTask) { setStatus("Pick a task first.", true); $("task-search").focus(); return; }
    if (!currentDate) { setStatus("No day selected.", true); return; }
    if (!Number.isFinite(hours) || hours <= 0) { setStatus("Enter the number of hours.", true); $("add-hours").focus(); return; }
    const comment = $("add-comment").value.trim();
    const args = { TaskID: selectedTask.id, Date: currentDate, Hours: hours };
    if (comment) args.Comment = comment;
    $("add-save").disabled = true;
    setStatus("Saving…");
    try {
      const res = await app.callServerTool({ name: "create_time_registration", arguments: args });
      if (res.isError) throw new Error(res.content?.[0]?.text || "Could not create registration");
      const task = selectedTask;
      toggleForm(false);
      if (res.structuredContent?.registrations) render(res.structuredContent);
      else await load(currentDate);
      app.updateModelContext?.({
        content: [{ type: "text", text: "User added " + hours + " h on '" + task.name + "' for " + currentDate + " in the widget." }],
      }).catch(() => {});
    } catch (e) {
      setStatus(String(e?.message || e), true);
    } finally {
      $("add-save").disabled = false;
    }
  });

  $("prev").onclick = () => currentDate && load(shift(currentDate, -1));
  $("next").onclick = () => currentDate && load(shift(currentDate, 1));
  $("refresh").onclick = () => load(currentDate);

  app.connect().then(() => applyContext(app.getHostContext())).catch((e) => setStatus(String(e?.message || e), true));
})();
</script>
</body>
</html>`;
}
