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

const compactScreen = matchMedia("(max-width: 700px)");
const sidebarButton = byId("collapse");
function setSidebar(compact) {
  document.body.classList.toggle("compact", compact);
  sidebarButton.setAttribute("aria-expanded", String(!compact));
  sidebarButton.firstElementChild.textContent = compact ? "Expand sidebar" : "Collapse sidebar";
}
function restoreSidebar() {
  let compact = compactScreen.matches;
  try { compact ||= localStorage.getItem("gainflow.sidebar") === "compact"; } catch {}
  setSidebar(compact);
}
sidebarButton.onclick = () => {
  const compact = !document.body.classList.contains("compact");
  setSidebar(compact);
  if (!compactScreen.matches) {
    try { localStorage.setItem("gainflow.sidebar", compact ? "compact" : "expanded"); } catch {}
  }
};
byId("navigation").onclick = event => {
  if (compactScreen.matches && event.target.closest("a")) setSidebar(true);
};
compactScreen.onchange = restoreSidebar;
restoreSidebar();

function metrics(items) {
  return items.map(([name, value, style = ""]) => {
    const group = element("div");
    group.append(element("dt", name), element("dd", value, style));
    return group;
  });
}

function jobStatus(state) {
  return element("span", state[0].toUpperCase() + state.slice(1), "job-state " + state);
}

function showOperation(job) {
  const box = byId("latest-summary");
  if (!job.id) {
    box.textContent = "No operations yet.";
    return;
  }
  const fields = element("dl", "", "metrics");
  fields.append(...metrics([
    ["Operation", job.snapshot.operation + " #" + job.id, "operation"],
    ["Processed", job.processed + (job.total == null ? "" : " / " + job.total)],
    ["Duration", jobDuration(job)], ["Status", ""]
  ]));
  fields.lastChild.lastChild.append(jobStatus(job.state));
  const detail = [job.snapshot.profile, job.new != null && job.new + " new",
    job.measured + " measured", (job.reused ?? 0) + " reused",
    job.verified != null && job.verified + " verified", job.skipped + " skipped", job.error + " errors"];
  box.replaceChildren(fields, element("div", detail.filter(Boolean).join(" · "), "detail"));
}

function jobDuration(job) {
  return job.ended ? (job.state === "interrupted" ? "Last checkpoint at " : "") +
    Math.max(0, job.ended - job.started).toFixed(1) + " s"
    : job.state === "running" ? "In progress" : "Duration unknown";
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
  if (name === "library" && tableReady) resultTable.redraw(true);
  if (latest.state && name === "library" && libraryDirty) refresh();
  if (latest.state && name === "dashboard") loadDashboard();
  else clearTimeout(activityTimer);
}
window.addEventListener("hashchange", navigate);

let folderTree;
let chart, gainChart;

function selected() {
  return folderTree ? folderTree.getSelectedNodes().map(node => decodeURIComponent(node.key.slice(1))) : [];
}

function controls() {
  const busy = pending || !latest.library || latest.state === "running";
  analyze.disabled = full.disabled = busy || !selected().length || !selectedProfile();
  byId("preview").disabled = busy || !selectedProfile();
  byId("replace").disabled = byId("clear").disabled = busy;
  tagControls();
}

function initFolders() {
  if (folderTree) folderTree.destroy();
  const folder = path => ({
    key: "f" + encodeURIComponent(path), title: path.split("/").pop() || "Entire library", lazy: true
  });
  const status = byId("folder-status");
  status.textContent = "";
  folderTree = new mar10.Wunderbaum({
    // Hide the header in app.css. Wunderbaum otherwise serializes an inline
    // style when rebuilding the tree, which the page's CSP correctly blocks.
    header: true,
    element: byId("folders"), checkbox: true, selectMode: "multi",
    source: [folder("")],
    iconMap: {
      folder: "tree-folder", folderOpen: "tree-folder", folderLazy: "tree-folder", doc: "tree-folder",
      checkChecked: "tree-checked", checkUnchecked: "tree-empty",
      expanderExpanded: "tree-open", expanderCollapsed: "tree-expand", expanderLazy: "tree-expand",
      loading: "tree-loading", error: "tree-error", noData: "tree-empty"
    },
    lazyLoad: async ({node}) => {
      try {
        const paths = await api("folders?path=" + node.key.slice(1));
        status.textContent = paths.length ? "" : "No subfolders";
        return paths.map(folder);
      } catch (error) {
        status.textContent = error.message + ". Reopen to retry.";
        throw error;
      }
    },
    select: () => { clearPreview(); controls(); }
  });
}

let summaryData;
let dashboardRequest = 0;
let activityRequest = 0;
let activityTimer;
let libraryDirty = true;

function percent(count, total) {
  return total ? Number((100 * count / total).toFixed(1)) + "%" : "N/A";
}

function coverage(id, title, count, total, detail) {
  const box = byId(id);
  const bar = element("progress");
  bar.max = total || 1;
  bar.value = count;
  bar.setAttribute("aria-label", title);
  box.replaceChildren(element("strong", percent(count, total), "figure-value"),
    bar, element("div", count + " / " + total + " " + title, "font-monospace"), element("p", detail));
}

function plot(id, labels, bins, colors) {
  const canvas = byId(id);
  const token = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const color = () => token("--secondary");
  const font = {family: "IBM Plex Mono", size: 13};
  canvas.setAttribute("aria-label", labels.map((label, i) => label + ": " + bins[i] + " tracks").join("; "));
  const existing = Chart.getChart(canvas);
  if (existing) {
    existing.data.datasets[0].data = bins;
    existing.update();
    return existing;
  }
  return new Chart(canvas, {
    type: "bar",
    data: {labels, datasets: [{label: "Tracks", data: bins,
      backgroundColor: ctx => token(colors[ctx.dataIndex] ?? "--accent"), maxBarThickness: 72}]},
    options: {animation: false, maintainAspectRatio: false, plugins: {legend: {display: false}},
      scales: {x: {grid: {display: false}, ticks: {color, font, autoSkip: false, maxRotation: 65}},
        y: {grid: {color: () => token("--tblr-border-color")}, beginAtZero: true, ticks: {color, font, precision: 0}}}}
  });
}

function renderDashboard(data) {
  const c = data.counts;
  const total = c.tracks || 0;
  const analyzed = c.analyzed || 0;
  const size = total === (c.sized || 0) ? (total ? formatBytes(c.bytes) : "0 B") : "N/A";
  byId("stats").replaceChildren(...metrics([
    ["Tracks", total], ["Albums", data.albums], ["Analyzed", analyzed],
    ["Average LUFS", data.average?.toFixed(2) ?? "N/A"], ["Library size", size]
  ]));
  byId("stats").children[1].title = "Measured albums";
  coverage("analysis-coverage", "analyzed", analyzed, total, (total - analyzed) + " not analyzed");
  const unknown = total - (c.tagged || 0) - (c.untagged || 0);
  coverage("tag-coverage", "with recorded tags", c.tagged || 0, total,
    (c.untagged || 0) + " without · " + unknown + " unknown · Presence only, including partial tags");
  const formats = Object.entries(data.formats).sort((a, b) => b[1] - a[1]);
  byId("audio-formats").replaceChildren(...formats.map(([name, count]) => {
    const row = element("div", "", "format-row");
    const bar = element("progress");
    bar.max = total;
    bar.value = count;
    bar.setAttribute("aria-label", name);
    row.append(element("span", name), bar, element("span", count + " · " + percent(count, total), "font-monospace"));
    return row;
  }));
  if (!total) byId("audio-formats").textContent = "No catalog entries yet.";
  byId("range").textContent = data.average == null ? "No finite measurements yet" :
    "LUFS · " + data.minimum + " to " + data.maximum + " · " + data.loudness.reduce((a, b) => a + b) + " finite";
  chart = plot("histogram", ["< −24", "−24 to <−18", "−18 to <−14", "−14 to <−10", "≥ −10"], data.loudness, []);
  const ref = data.reference;
  byId("gain-reference").textContent = data.gains.some(Boolean) ?
    "Calculated track gain (dB) · " + (ref ? ref[0] + " · " + ref[1] + " LUFS" : "Mixed profiles or targets") :
    "No calculated track gains yet";
  gainChart = plot("gain-chart", ["< −3", "−3 to <0", "0", ">0 to 3", "> 3"], data.gains,
    ["--warning", "--warning", "--secondary", "--accent", "--accent"]);
  renderHealth(data);
}

function formatBytes(bytes) {
  const index = Math.min(4, Math.floor(Math.log2(Math.max(1, bytes)) / 10));
  return Number((bytes / 1024 ** index).toFixed(2)) + " " + ["B", "KiB", "MiB", "GiB", "TiB"][index];
}

function renderHealth(data) {
  const c = data.counts;
  const h = previewHealth ?? c;
  byId("dashboard-profile").textContent = (previewHealth ? "Health preview · " + previewProfile.name +
    " · " + previewProfile.target + " LUFS · " + previewProfile.clipping : "Saved measurements") +
    " · Stale measurements excluded · Tag status for comparable tracks only";
  const items = [
    ["Up to date", h.current || 0, "current"], ["Outdated tags", h.outdated || 0, "outdated"],
    ["Missing tags", h.missing || 0, "missing"], ["Clipping risk", h.risk || 0, "risk"],
    ["Albums at risk", h.albumRisk ?? data.albumRisk, "risk"], ["Gain limited", h.limited || 0, "outdated"],
    ["Skipped", c.skipped || 0, "missing"], ["Errors", c.error || 0, "risk"],
    ["Tag changes", h.changes ?? ((h.missing || 0) + (h.outdated || 0))]
  ];
  if (previewHealth) items.push(["Excluded", h.excluded], ["Album deferred", h.deferred]);
  byId("health").replaceChildren(...metrics(items));
}

async function loadDashboard() {
  const id = ++dashboardRequest;
  loadActivity();
  try {
    const data = summaryData ?? await api("dashboard");
    if (id !== dashboardRequest) return;
    summaryData = data;
    renderDashboard(data);
  } catch (error) {
    if (id === dashboardRequest) byId("notice").textContent = error.message;
  }
}

async function loadActivity() {
  clearTimeout(activityTimer);
  const id = ++activityRequest;
  const next = byId("next-automation");
  const last = byId("last-scan");
  try {
    const {upcoming, enabled, scan} = await api("dashboard/activity");
    if (id !== activityRequest) return;
    if (upcoming) {
      const delay = Date.parse(upcoming.next) - Date.now() + 2000;
      if (!byId("dashboard").hidden) {
        activityTimer = setTimeout(loadActivity, Math.min(2147483647, Math.max(30000, delay)));
      }
      next.replaceChildren(element("strong", "Automation #" + upcoming.id), jobStatus("pending"),
        element("div", upcoming.next.replace("T", " "), "font-monospace"),
        element("p", "Profile · " + (upcoming.profile ?? "Unavailable")));
    } else next.textContent = enabled ? "Next run unavailable." : "No automations scheduled.";
    if (scan) {
      last.replaceChildren(element("strong", "Full scan #" + scan.id), jobStatus(scan.state),
        element("div", scan.local.replace("T", " "), "font-monospace"),
        element("p", jobDuration(scan) + " · " + scan.scope.map(path => "/" + path).join(", ")));
    } else last.textContent = "No full scan in this library’s history.";
  } catch {
    if (id === activityRequest) next.textContent = last.textContent = "Activity unavailable.";
  }
}

let previewHealth;
function updatePreviewSummary() {
  previewHealth = null;
  if (!previewProfile) {
    byId("preview-status").textContent = "Showing saved gains. Preview tags to compare a profile without scanning.";
    return;
  }
  const summary = "Preview · " + previewProfile.name + " · " + previewProfile.target + " LUFS · " + previewProfile.clipping;
  const valid = rows.filter(r => r.measurement && !r.stale);
  const risk = valid.filter(r => r.preview.risk).length;
  const albumRisk = new Set(valid.filter(r => r.album_measurement && !r.album_stale && r.preview.album_risk)
    .map(r => r.members[0])).size;
  const limited = valid.filter(r => r.preview.limited).length;
  const excluded = rows.filter(r => r.preview.excluded).length;
  const needed = rows.filter(r => r.preview.selected && r.preview.needs_scan).length;
  const deferred = rows.filter(r => r.preview.album_deferred).length;
  const h = {current: 0, missing: 0, outdated: 0, risk, albumRisk, limited, excluded, deferred};
  for (const row of valid) {
    const changes = Object.values(row.preview.proposals).map(p => p.change);
    if (changes.length) h[changes.includes("absent") ? "missing" : changes.includes("replace") ? "outdated" : "current"]++;
  }
  previewHealth = h;
  byId("preview-status").textContent = [summary, risk + " tracks at risk", albumRisk + " albums at risk", limited + " limited",
    excluded + " excluded", deferred + " album deferred", (h.missing + h.outdated) + " tracks need changes",
    needed + " need a scan", "≈ estimates only"].join(" · ");
}

function proposed(p) {
  if (!p) return "—";
  const lines = Object.entries(p.proposals).map(([field, tag]) =>
    field.replace("replaygain_", "").replace("_", " ") + " " + tag.value + " · " +
    (tag.change === "absent" ? "add" : tag.change));
  if (p.selected && p.needs_scan) lines.push("Scan for exact values");
  return [...lines, ...p.reasons].join("\n") || "No proposal";
}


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
  updatePreviewSummary();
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
    libraryDirty = false;
    rows = preview ? data.rows : data;
    const available = new Set(rows.map(r => r.path));
    for (const path of checkedTracks) if (!available.has(path)) checkedTracks.delete(path);
    updatePreviewSummary();
    if (summaryData && !byId("dashboard").hidden) renderHealth(summaryData);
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
    initFolders();
    previewProfile = null;
    rows = [];
    render();
    updatePreviewSummary();
  }
  latest = job;
  showOperation(job);
  byId("identity").textContent = job.library;
  const running = job.state === "running";
  const bar = document.querySelector("main > aside progress");
  cancel.hidden = !running;
  bar.hidden = !running;
  controls();
  if (job.total) {
    bar.max = job.total;
    bar.value = job.processed;
  } else bar.removeAttribute("value");
  const percent = job.total ? Math.floor(100 * job.processed / job.total) + "% · " : "";
  const operation = byId("job");
  if (job.id) {
    const name = job.snapshot.operation !== "Analyze" ? job.snapshot.operation : job.snapshot.full ? "Full scan" : "Scan";
    operation.replaceChildren(name + " #" + job.id + " · ", jobStatus(job.state),
      " · " + percent + job.processed + "/" + (job.total ?? "?"));
  } else operation.textContent = "Ready to analyze";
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
  if (first || !running) {
    ++requestId;
    ++dashboardRequest;
    summaryData = null;
    libraryDirty = true;
    if (!byId("library").hidden) refresh();
    else {
      clearPreview();
      if (!byId("dashboard").hidden) loadDashboard();
    }
  }
  if (!byId("history").hidden && (first || !running || job.id !== historyHead?.last_job)) loadHistory();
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
navigate();
initFolders();
initResults();
initProfiles();
initTagActions();
const stream = new EventSource("/api/events");
stream.onmessage = event => {
  byId("connection").textContent = "";
  update(JSON.parse(event.data));
};
stream.onerror = () => { byId("connection").textContent = "Progress disconnected. Reconnecting…"; };
