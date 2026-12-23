"use strict";

const byId = id => document.getElementById(id);
const analyze = byId("analyze");
const full = byId("full");
let pending = false;
const cancel = byId("cancel");
let latest = {};
let rows = [];
let requestId = 0;

function element(tag, text, classes = "") {
  const node = document.createElement(tag);
  node.className = classes;
  node.textContent = text;
  return node;
}

async function api(url, options) {
  const response = await fetch("/api/" + url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Request failed");
  return data;
}

function navigate() {
  const views = ["dashboard", "library", "settings"];
  const name = views.find(id => location.hash === "#" + id) || "library";
  for (const id of views) byId(id).hidden = id !== name;
  for (const link of document.querySelectorAll("nav a")) {
    if (link.hash === "#" + name) {
      link.setAttribute("aria-current", "page");
      document.title = link.textContent + " · Gainflow";
    } else link.removeAttribute("aria-current");
  }
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", navigate);
navigate();

function selected() {
  return Array.from(document.querySelectorAll("#folders input:checked"), box => box.value);
}

function controls() {
  const busy = pending || !latest.library || latest.state === "running";
  analyze.disabled = full.disabled = busy || !selected().length;
  byId("replace").disabled = byId("clear").disabled = busy;
}

function folder(path) {
  const node = element("div", "");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.value = path;
  box.onchange = controls;
  const label = element("label", "");
  label.append(box, " " + (path.split("/").pop() || "Entire library"));
  const branch = document.createElement("details");
  const caption = element("summary", "Subfolders");
  const children = element("div", "");
  branch.append(caption, children);
  let loaded = false;
  branch.ontoggle = async () => {
    if (!branch.open || loaded) return;
    loaded = true;
    children.textContent = "Loading…";
    try {
      const paths = await api("folders?path=" + encodeURIComponent(path));
      children.replaceChildren(...paths.map(folder));
      if (!paths.length) children.textContent = "No subfolders";
    } catch (error) {
      children.textContent = error.message + ". Reopen to retry.";
      loaded = false;
    }
  };
  node.append(label, branch);
  branch.open = !path;
  return node;
}
byId("folders").append(folder(""));

function dashboard() {
  const valid = rows.filter(r => r.measurement && !r.stale);
  const albums = new Set(valid.filter(r => r.album_measurement && !r.album_stale).map(r => r.members[0]));
  const limited = valid.filter(r => r.measurement.limited || (!r.album_stale && r.album_measurement?.limited));
  const counts = [
    ["Measured tracks", valid.length], ["Measured albums", albums.size],
    ["Clipping limited", limited.length], ["Deferred tracks", rows.filter(r => r.deferred).length],
    ["Skipped", rows.filter(r => r.state === "skipped").length],
    ["Errors", rows.filter(r => r.state === "error").length]
  ];
  byId("stats").replaceChildren(...counts.map(([name, count]) => {
    const column = element("div", "", "col-6 col-md-4 col-xl-2");
    const card = element("div", name, "card card-body");
    card.append(element("strong", count, "fs-1 font-monospace"));
    column.append(card);
    return column;
  }));
  const values = valid.map(r => r.measurement.lufs).filter(Number.isFinite);
  const average = values.reduce((a, b) => a + b, 0) / values.length;
  const min = values.reduce((a, b) => Math.min(a, b), Infinity);
  const max = values.reduce((a, b) => Math.max(a, b), -Infinity);
  byId("range").textContent = values.length
    ? "Track mean " + average.toFixed(2) + " · min " + min + " · max " + max + " (finite tracks only)"
    : "No finite measurements yet";
  const bounds = [-Infinity, -24, -18, -14, -10, Infinity];
  const labels = ["< −24", "−24 to < −18", "−18 to < −14", "−14 to < −10", "≥ −10"];
  byId("distribution").replaceChildren(...labels.map((label, i) => {
    const count = values.filter(v => v >= bounds[i] && v < bounds[i + 1]).length;
    const bar = document.createElement("meter");
    bar.max = values.length || 1;
    bar.value = count;
    bar.setAttribute("aria-label", label + " LUFS");
    const line = element("div", label, "font-monospace");
    line.append(bar, String(count));
    return line;
  }));
}

function numbers(m) {
  if (!m) return ["—", "—", "—"];
  return [m.lufs === null ? "−∞" : m.lufs.toFixed(2), m.peak.toFixed(6),
          (m.gain > 0 ? "+" : "") + m.gain.toFixed(2) + (m.limited ? "\nLimited" : "")];
}

function render() {
  const filter = byId("filter").value.trim().toLowerCase();
  const body = document.createDocumentFragment();
  for (const row of rows) {
    const title = [row.path, row.artist, row.title, row.album].filter(Boolean).join("\n");
    const status = [row.reused ? "Reused" : row.state, row.reason, row.deferred && "Deferred: " + row.deferred,
      row.stale && "Stale track", row.album_stale && "Stale album",
      row.measured_job && "Measured in #" + row.measured_job,
      row.measurement && !row.stale && !row.album && "Independent", !row.selected && "Related member",
      "Job #" + row.job + (latest.id === row.job ? "" : " · Earlier")].filter(Boolean).join("\n");
    if (!(title + "\n" + status).toLowerCase().includes(filter)) continue;
    const tr = document.createElement("tr");
    const tags = row.tags ? tagSummary(row.tags) : "Unavailable";
    const cells = [title, status, ...numbers(row.measurement), ...numbers(row.album_measurement), tags];
    for (const text of cells) tr.append(element("td", text));
    tr.children[1].className = row.state === "error" ? "text-danger" :
      row.deferred || row.reason || row.stale || row.album_stale ? "text-warning" : "text-success";
    body.append(tr);
  }
  byId("matches").textContent = body.childElementCount + " of " + rows.length;
  byId("results").replaceChildren(body);
}
byId("filter").oninput = render;

function tagSummary(tags) {
  if (!Object.keys(tags).length) return "Absent";
  const standard = ["track_gain", "track_peak", "album_gain", "album_peak"];
  const fields = standard.map(name => "replaygain_" + name);
  const lines = fields.map((key, i) => standard[i].replace("_", " ") + ": " + (tags[key] ?? "Absent"));
  for (const [key, value] of Object.entries(tags)) {
    if (!fields.includes(key)) lines.push(key + ": " + value);
  }
  return lines.join("\n");
}

async function refresh() {
  const id = ++requestId;
  try {
    const data = await api("results");
    if (id !== requestId) return;
    rows = data;
    dashboard();
    render();
  } catch (error) {
    byId("notice").textContent = error.message;
  }
}

function update(job) {
  const first = !latest.state;
  if (!first && latest.library !== job.library) {
    byId("folders").replaceChildren(folder(""));
    rows = [];
    render();
    dashboard();
  }
  latest = job;
  byId("identity").textContent = job.library;
  const running = job.state === "running";
  const bar = document.querySelector("progress");
  cancel.hidden = !running;
  bar.hidden = !running;
  controls();
  if (job.total) {
    bar.max = job.total;
    bar.value = job.processed;
  } else bar.removeAttribute("value");
  const percent = job.total ? Math.floor(100 * job.processed / job.total) + "% · " : "";
  byId("job").textContent = job.id
    ? (job.snapshot.full ? "Full scan" : "Scan") + " #" + job.id + " · " + job.state + " · " + percent + job.processed + "/" + (job.total ?? "?")
    : "Ready to analyze";
  byId("activity").textContent = job.id ? [
    job.activity, job.measured + " measured", (job.reused ?? 0) + " reused",
    (job.removed ?? 0) + " removed", job.skipped + " skipped", job.error + " errors",
    job.deferred + " deferred", job.eta != null && "ETA " + job.eta + " s"
  ].filter(Boolean).join(" · ") : "";
  if (first || !running) refresh();
}

async function submit(url, body) {
  pending = true;
  controls();
  byId("notice").textContent = "";
  byId("maintenance").textContent = "";
  try {
    await api(url, {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({...body, library: latest.library})});
    update(await api("jobs/latest"));
    if (body.action) byId("maintenance").textContent = body.action === "clear"
      ? "Analysis cleared. Job history preserved." : "New library ready. Select folders in Library.";
  } catch (error) {
    byId("notice").textContent = error.message;
  } finally {
    pending = false;
    controls();
  }
}
analyze.onclick = () => submit("jobs", {folders: selected()});
full.onclick = () => {
  if (confirm("Measure all selected tracks and related album members again? Music files will remain unchanged.")) {
    submit("jobs", {folders: selected(), full: true, confirmed: true});
  }
};
byId("clear").onclick = () => {
  if (confirm("Clear all saved library analysis? Music, settings and job history will be kept.")) {
    submit("library", {action: "clear", confirmed: true});
  }
};
byId("replace").onclick = () => {
  if (confirm("Have you mounted a different music collection? Start a new library identity and clear current results? Previous jobs stay linked to the old library.")) {
    submit("library", {action: "replace", confirmed: true});
  }
};
cancel.onclick = async () => {
  cancel.disabled = true;
  try {
    await api("jobs/" + latest.id + "/cancel", {method: "POST"});
  } catch (error) {
    byId("notice").textContent = error.message;
  } finally {
    cancel.disabled = false;
  }
};
const stream = new EventSource("/api/events");
stream.onmessage = event => {
  byId("connection").textContent = "";
  update(JSON.parse(event.data));
};
stream.onerror = () => { byId("connection").textContent = "Progress disconnected. Reconnecting…"; };
