"use strict";

const byId = id => document.getElementById(id);
const analyze = byId("analyze");
const full = byId("full");
let pending = false;
const cancel = byId("cancel");
let latest = {};
let rows = [];
let requestId = 0;
let previewProfile = null;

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
  const views = ["dashboard", "library", "profiles", "automations", "history", "settings"];
  const name = views.find(id => location.hash === "#" + id) || "library";
  for (const id of views) byId(id).hidden = id !== name;
  for (const link of document.querySelectorAll("nav a")) {
    if (link.hash === "#" + name) {
      link.setAttribute("aria-current", "page");
      document.title = link.textContent + " · Gainflow";
    } else link.removeAttribute("aria-current");
  }
  window.scrollTo(0, 0);
  if (name === "history") loadHistory();
  if (name === "automations") loadSchedules();
}
window.addEventListener("hashchange", navigate);
navigate();

function selected() {
  return Array.from(document.querySelectorAll("#folders input:checked"), box => box.value);
}

function controls() {
  const busy = pending || !latest.library || latest.state === "running";
  analyze.disabled = full.disabled = busy || !selected().length || !selectedProfile();
  byId("preview").disabled = busy || !selectedProfile();
  byId("replace").disabled = byId("clear").disabled = busy;
  tagControls();
}

function folder(path) {
  const node = element("div", "");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.value = path;
  box.onchange = () => { clearPreview(); controls(); };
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
  const summary = previewProfile ? "Preview · " + previewProfile.name + " · " + previewProfile.target + " LUFS · " +
    previewProfile.clipping : "Saved measurements · Use Preview tags to compare the selected profile.";
  byId("dashboard-profile").textContent = summary;
  const risk = valid.filter(r => (r.preview ?? r.assessment)?.risk ?? r.measurement.limited);
  const albumRisk = new Set(valid.filter(r => r.album_measurement && !r.album_stale &&
    ((r.preview ?? r.assessment)?.album_risk ?? (!r.preview && r.album_measurement.limited)))
    .map(r => r.members[0]));
  const limited = valid.filter(r => (r.preview ?? r.assessment)?.limited ?? (
    r.measurement.limited || (!r.album_stale && r.album_measurement?.limited)));
  const changes = rows.filter(r => r.preview && Object.values(r.preview.proposals).some(t => t.change !== "same"));
  const counts = [
    ["Measured tracks", valid.length], ["Measured albums", albums.size],
    ["Tracks at risk", risk.length], ["Albums at risk", albumRisk.size], ["Gain limited", limited.length],
    ["Skipped", rows.filter(r => r.state === "skipped").length],
    ["Errors", rows.filter(r => r.state === "error").length]
  ];
  if (previewProfile) {
    const excluded = rows.filter(r => r.preview.excluded).length;
    const needed = rows.filter(r => r.preview.selected && r.preview.needs_scan).length;
    const deferred = rows.filter(r => r.preview.album_deferred).length;
    counts.push(["Excluded", excluded], ["Album deferred", deferred], ["Tag changes · tracks", changes.length]);
    byId("preview-status").textContent = [summary, risk.length + " tracks at risk", albumRisk.size + " albums at risk", limited.length + " limited",
      excluded + " excluded", deferred + " album deferred", changes.length + " tracks need changes",
      needed + " need a scan", "≈ estimates only"].join(" · ");
  } else {
    byId("preview-status").textContent = "Showing saved gains. Preview tags to compare a profile without scanning.";
  }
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
          (m.exact === false ? "≈ " : "") + (m.gain > 0 ? "+" : "") + m.gain.toFixed(2) +
          (m.limited ? "\nLimited" : m.risk ? "\nAt risk" : m.risk === null ? "\nRisk uncertain" : "")];
}

function proposed(p) {
  if (!p) return "—";
  const lines = Object.entries(p.proposals).map(([field, tag]) =>
    field.replace("replaygain_", "").replace("_", " ") + " " + tag.value + " · " +
    (tag.change === "absent" ? "add" : tag.change));
  if (p.selected && p.needs_scan) lines.push("Scan for exact values");
  return [...lines, ...p.reasons].join("\n") || "No proposal";
}

function render() {
  const filter = byId("filter").value.trim().toLowerCase();
  const body = document.createDocumentFragment();
  for (const row of rows) {
    const title = [row.path, row.artist, row.title, row.album].filter(Boolean).join("\n");
    const status = [row.reused ? "Reused" : row.state, row.reason, row.deferred && "Deferred: " + row.deferred,
      row.assessment?.excluded && "Excluded in saved scan",
      row.assessment?.album_deferred && !row.deferred && "Album tags deferred in saved scan",
      row.stale && "Stale track", row.album_stale && "Stale album",
      row.measured_job && "Measured in #" + row.measured_job,
      row.measurement && !row.stale && !row.album && "Independent", !row.selected && "Related member",
      "Job #" + row.job + (latest.id === row.job ? "" : " · Earlier"),
      row.profile + " · " + row.target + " LUFS"].filter(Boolean).join("\n");
    if (!(title + "\n" + status).toLowerCase().includes(filter)) continue;
    const tr = document.createElement("tr");
    const tags = row.tags ? tagSummary(row.tags) : "Unavailable";
    const p = row.preview;
    const track = numbers(p?.track ?? row.measurement);
    const album = numbers(p?.album ?? row.album_measurement);
    if (p ? (!p.selected || !p.track || !previewProfile.track) : row.mode === "album") track[2] = "—";
    if (p ? !p.album : row.mode === "track") album[2] = "—";
    const cells = [title, status, ...track, ...album, tags, proposed(p)];
    for (const text of cells) tr.append(element("td", text));
    tr.children[1].className = row.state === "error" ? "text-danger" :
      row.deferred || row.reason || row.stale || row.album_stale ? "text-warning" : "text-success";
    tr.prepend(selectionCell(row.path));
    body.append(tr);
  }
  byId("matches").textContent = body.childElementCount + " of " + rows.length;
  byId("results").replaceChildren(body);
  tagControls();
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

function clearPreview() {
  if (!previewProfile) return;
  previewProfile = null;
  for (const row of rows) delete row.preview;
  dashboard();
  render();
}

async function refresh(preview = false) {
  const id = ++requestId;
  const profile = selectedProfile();
  const folders = selected();
  const paths = [...checkedTracks];
  try {
    const data = preview ? await api("preview", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({profile_id: profile.id, folders, paths})
    }) : await api("results");
    if (id !== requestId) return;
    if (preview && (profile !== selectedProfile() || JSON.stringify(folders) !== JSON.stringify(selected())
        || JSON.stringify(paths) !== JSON.stringify([...checkedTracks]))) return;
    previewProfile = preview ? data.profile : null;
    rows = preview ? data.rows : data;
    const available = new Set(rows.map(r => r.path));
    for (const path of checkedTracks) if (!available.has(path)) checkedTracks.delete(path);
    dashboard();
    render();
  } catch (error) {
    byId("notice").textContent = error.message;
  }
}
byId("preview").onclick = () => refresh(true);

function update(job) {
  const first = !latest.state;
  if (!first && latest.library !== job.library) {
    checkedTracks.clear();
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
    ? (job.snapshot.operation !== "Analyze" ? job.snapshot.operation : job.snapshot.full ? "Full scan" : "Scan") + " #" + job.id + " · " + job.state + " · " + percent + job.processed + "/" + (job.total ?? "?")
    : "Ready to analyze";
  byId("activity").textContent = job.id ? [
    job.snapshot.profile + " · " + job.snapshot.target + " LUFS", job.activity,
    job.verified != null && job.verified + " verified", job.unchanged != null && job.unchanged + " unchanged",
    job.measured + " measured", (job.reused ?? 0) + " reused",
    job.risk != null && job.risk + " tracks at risk", job.album_risk != null && job.album_risk + " albums at risk",
    job.limited != null && job.limited + " limited",
    job.excluded != null && job.excluded + " excluded",
    (job.removed ?? 0) + " removed", job.skipped + " skipped", job.error + " errors",
    job.deferred + " deferred", job.eta != null && "ETA " + job.eta + " s"
  ].filter(Boolean).join(" · ") : "";
  if (first || !running) refresh();
  if (!byId("history").hidden && !running) loadHistory();
}

async function submit(url, body) {
  if (url === "jobs") body.profile_id = selectedProfile().id;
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
initProfiles();
initTagActions();
const stream = new EventSource("/api/events");
stream.onmessage = event => {
  byId("connection").textContent = "";
  update(JSON.parse(event.data));
};
stream.onerror = () => { byId("connection").textContent = "Progress disconnected. Reconnecting…"; };
