"use strict";

const byId = id => document.getElementById(id);
const analyze = byId("analyze");
const full = byId("full");
let pending = false;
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
  requireSession(response);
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

// Shared confirmation dialog. Resolves true only through the action button.
function ask({title, body = [], action, kind, danger = false, check = false}) {
  const dialog = byId("ask");
  const ok = byId("ask-ok");
  const yes = byId("ask-yes");
  byId("ask-title").textContent = title;
  byId("ask-body").replaceChildren(...[body].flat().map(item =>
    typeof item === "string" ? element("p", item) : item));
  byId("ask-check").hidden = !check;
  yes.checked = false;
  yes.onchange = () => { ok.disabled = check && !yes.checked; };
  yes.onchange();
  ok.textContent = action;
  ok.dataset.kind = kind;
  ok.classList.toggle("danger", danger);
  ok.onclick = () => dialog.close("ok");
  byId("ask-cancel").onclick = () => dialog.close();
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise(resolve => {
    dialog.onclose = () => resolve(dialog.returnValue === "ok");
  });
}
window.addEventListener("hashchange", () => byId("ask").close());

function textList(items) {
  const list = element("ul", "", "ask-list");
  list.append(...items.map(item => element("li", item)));
  return list;
}

// Name each folder once, then its files.
function fileList(paths) {
  const folders = new Map();
  for (const path of paths) {
    const cut = path.lastIndexOf("/");
    const folder = "/" + path.slice(0, Math.max(cut, 0));
    if (!folders.has(folder)) folders.set(folder, []);
    folders.get(folder).push(path.slice(cut + 1));
  }
  const list = element("ul", "", "ask-list");
  for (const [folder, names] of folders) {
    const item = element("li", "");
    const files = element("ul", "");
    files.append(...names.map(name => element("li", name)));
    item.append(element("strong", folder), files);
    list.append(item);
  }
  return list;
}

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
  const name = views.find(id => location.hash === "#" + id) || "dashboard";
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
window.addEventListener("hashchange", () => {
  byId("notice").textContent = "";
  navigate();
});

let folderTree;
let chart, gainChart;

function selected() {
  return folderTree ? folderTree.getSelectedNodes(true).map(node => decodeURIComponent(node.key.slice(1))) : [];
}

let contextVersion = 0;
let catalogScopeCount = 0;
let applyPaths = [];
let scannedFolders = [];
// Tracks shown as checked because Apply gain covers the whole folder selection.
let autoChecked = new Set();
let checksCleared = false;
let cancelling;
const actionNames = {analyze: "Analyze", combined: "Analyze & Apply", full: "Full scan", remove: "Remove gain"};

function invalidateContext() {
  contextVersion++;
  checksCleared = false;
  clearPreview();
  byId("preview-info").open = false;
}

function initiator(job) {
  const operation = job.snapshot?.operation;
  if (operation === "Analyze") return job.snapshot.full ? "full" : "analyze";
  return {"Analyze and Apply": "combined", Remove: "remove", Apply: "analyze", Restore: "analyze"}[operation];
}

// Folders must have been scanned whole: the catalog does not know unscanned files.
function scannedWhole(folders) {
  const contains = (folder, path) => !folder || path === folder || path.startsWith(folder + "/");
  const unlisted = rows.filter(row => row.reason === "Incomplete folder listing").map(row => row.path);
  return folders.every(folder => !unlisted.some(path => contains(folder, path)) &&
    scannedFolders.some(scan => contains(scan, folder) &&
      !unlisted.some(path => contains(scan, path) && contains(path, folder))));
}

// Paths ready to write without measuring again: every catalogued track in scope
// has a valid result for these profile settings and at least one tag differs.
function readyPaths() {
  const p = selectedProfile();
  const folders = selected();
  if (!p || checksCleared || libraryDirty || latest.state === "running" || !(checkedTracks.size || folders.length)) return [];
  if (!checkedTracks.size && !scannedWhole(folders)) return [];
  const mode = ["track", "album"].filter(key => p[key]).join(" + ");
  const paths = [];
  let changes = false;
  for (const row of rows) {
    if (!(checkedTracks.size ? checkedTracks.has(row.path) : inFolders(row.path))) continue;
    if (!p.formats.includes(row.path.slice(row.path.lastIndexOf(".")).toLowerCase())) continue;
    if (row.stale || !row.selected) return [];
    if (row.state !== "measured") continue;
    if (row.target !== p.target || row.mode !== mode || row.clipping !== p.clipping || p.album && row.album_stale) return [];
    if (row.assessment?.excluded) continue;
    paths.push(row.path);
    changes ||= !!(row.tag_changes && row.writable);
  }
  return changes ? paths : [];
}

function controls() {
  applyPaths = readyPaths();
  autoChecked = new Set(applyPaths);
  const running = latest.state === "running";
  const busy = pending || !latest.library || running;
  const folders = selected();
  const tracks = checkedTracks.size;
  const scoped = tracks || folders.length;
  byId("folder-count").textContent = folders.length + " selected";
  const scope = tracks ? tracks + (tracks === 1 ? " checked track only" : " checked tracks only") : folders.length ?
    "Folders · " + folders.map(p => "/" + p).join(", ") : "Select folders or check tracks to begin";
  byId("scope").textContent = scope;
  byId("scope").title = scope;
  for (const [key, name] of Object.entries(actionNames)) {
    const button = byId(key);
    const active = initiator(latest) === key;
    const cancelHere = running && active;
    const apply = key === "analyze" && applyPaths.length > 0;
    const failed = active && latest.state === "failed";
    button.disabled = cancelHere ? cancelling === latest.id : busy || !scoped || !selectedProfile() ||
      (key === "remove" && (libraryDirty || !tracks && !catalogScopeCount));
    button.dataset.state = cancelHere ? "running" : apply ? "completed" : failed ? "failed" : "ready";
    button.textContent = cancelHere ? cancelling === latest.id ? "Cancelling…" :
      latest.snapshot.operation === "Apply" ? "Cancel applying" :
      latest.snapshot.operation === "Analyze" ? "Cancel analysis" : "Cancel operation" :
      apply ? "Apply gain" : failed && key === "analyze" && latest.snapshot.operation === "Analyze" ?
      "Retry analysis" : name;
  }
  byId("again").hidden = busy || !applyPaths.length;
  byId("preview-info").hidden = busy || !scoped || !selectedProfile() || libraryDirty;
  byId("apply-saved").disabled = busy || !previewProfile || !scoped;
  for (const id of ["clear", "replace", "moved-replace"]) byId(id).disabled = busy || !byId(id.replace("-replace", "") + "-yes").checked;
  byId("moved-keep").disabled = busy;
  byId("busy-note").hidden = !running;
  tagControls();
  if (tableReady) syncSelection();
}

function scopeTracks() {
  return checkedTracks.size ? [...checkedTracks] :
    selected().length ? rows.filter(row => inFolders(row.path)).map(row => row.path) : [];
}

async function runAction(key, again = false) {
  if (latest.state === "running") {
    if (initiator(latest) === key) cancelOperation();
    return;
  }
  if (pending || byId(key).disabled) return;
  if (key === "analyze" && applyPaths.length && !again) return tagAction("Apply", applyPaths);
  if (key === "remove") return tagAction("Remove", scopeTracks());
  const tracks = [...checkedTracks];
  if (key === "combined") return tagAction("Analyze and Apply", tracks.length ? tracks : selected());
  const fresh = key === "full";
  if (fresh) {
    const version = contextVersion;
    const library = latest.library;
    if (!await ask({title: "Run a full scan?", action: "Full scan", kind: "scan",
      body: "Measure the selection and related album members again. Music files will remain unchanged."})) return;
    if (pending || latest.state === "running" || latest.library !== library || contextVersion !== version) return;
  }
  invalidateContext();
  submit("jobs", {...(tracks.length ? {tracks} : {folders: selected()}), full: fresh, confirmed: fresh});
}

function timeLeft(seconds) {
  if (seconds < 60) return "less than a minute left";
  const minutes = Math.round(seconds / 60);
  return "about " + (minutes < 60 ? minutes + " min" :
    Math.floor(minutes / 60) + " h" + (minutes % 60 ? " " + minutes % 60 + " min" : "")) + " left";
}

function showFeedback(job, view = "library") {
  const running = job.state === "running";
  const bar = byId(view + "-bar");
  const info = byId(view + "-job");
  const path = byId(view + "-path");
  bar.hidden = !job.id;
  bar.dataset.state = job.state;
  if (job.total > 0) {
    bar.max = job.total;
    bar.value = job.processed;
    bar.removeAttribute("aria-valuetext");
  } else {
    bar.max = 1;
    if (running) bar.removeAttribute("value");
    else bar.value = 0;
    bar.setAttribute("aria-valuetext", "Total unavailable");
  }
  byId(view + "-id").textContent = running ? "Job #" + job.id : "";
  info.replaceChildren();
  path.textContent = "";
  if (view === "library") setProcessing(running && job.activity?.includes(" · ") && job.verified != null ?
    job.activity.slice(job.activity.indexOf(" · ") + 3) : null);
  if (!job.id) return;
  const name = job.snapshot.full && job.snapshot.operation === "Analyze" ? "Full scan" : job.snapshot.operation;
  const phase = running && job.phase === "tags" ? " · Writing tags" : "";
  const parts = [name + " #" + job.id + phase, job.processed + (job.total != null ? " / " + job.total : "") + " tracks"];
  if (running) {
    info.className = "feedback-running";
    const icon = jobStatus("running");
    icon.textContent = name + phase;
    info.append(icon, element("span", parts[1], "font-monospace"));
    if (job.total) {
      info.append(element("span", Math.floor(100 * job.processed / job.total) + "%" +
        (job.eta == null ? "" : " · " + timeLeft(job.eta)), "progress-percent"));
    }
    path.textContent = job.activity;
    path.title = job.activity;
    return;
  } else {
    if (job.verified != null) parts.push(job.verified + " verified");
    else parts.push(job.measured + " measured", job.reused + " reused");
    for (const key of ["skipped", "deferred", "excluded", "error", "unchanged"]) {
      if (job[key]) parts.push(job[key] + " " + (key === "deferred" ? "album gain skipped" : key));
    }
    if (job.analysis_skipped) parts.push(job.analysis_skipped + " analysis skips");
    if (job.analysis_deferred) parts.push(job.analysis_deferred + " album gain skipped in analysis");
    if (job.state === "failed" || job.state === "interrupted" || job.total === 0) parts.push(job.activity);
    if (job.state === "cancelled") parts.push("Completed changes retained");
  }
  info.className = "feedback-" + job.state;
  info.append(jobStatus(job.state), " · " + parts.join(" · "));
}

function initWorkspace() {
  const pane = byId("workspace");
  const handle = byId("splitter");
  const toggle = byId("folder-toggle");
  let width = 360;
  function resize(value) {
    width = Math.min(560, Math.max(164, value));
    pane.style.setProperty("--folder-width", width + "px");
    handle.setAttribute("aria-valuenow", Math.round(width));
  }
  function collapse(hidden) {
    pane.classList.toggle("tree-hidden", hidden);
    toggle.setAttribute("aria-expanded", String(!hidden));
    toggle.title = hidden ? "Show folders" : "Hide folders";
  }
  function save() {
    try { localStorage.setItem("gainflow.folders", JSON.stringify({width, hidden: pane.classList.contains("tree-hidden")})); } catch {}
  }
  let saved;
  try { saved = JSON.parse(localStorage.getItem("gainflow.folders")); } catch {}
  resize(Number(saved?.width) || width);
  collapse(!!saved?.hidden);
  toggle.onclick = () => { collapse(!pane.classList.contains("tree-hidden")); save(); };
  handle.setAttribute("aria-valuemin", "164");
  handle.setAttribute("aria-valuemax", "560");
  handle.onpointerdown = event => handle.setPointerCapture(event.pointerId);
  handle.onpointermove = event => {
    if (handle.hasPointerCapture(event.pointerId)) resize(event.clientX - pane.getBoundingClientRect().left);
  };
  handle.onlostpointercapture = save;
  handle.onkeydown = event => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    resize(width + (event.key === "ArrowRight" ? 16 : -16));
    save();
  };
  for (const key of Object.keys(actionNames)) byId(key).onclick = () => runAction(key);
  byId("again").onclick = () => runAction("analyze", true);
  byId("preview-info").ontoggle = event => {
    if (event.target.open && !event.target.hidden && !previewProfile) refresh(true);
  };
  byId("apply-saved").onclick = () => tagAction("Apply", scopeTracks());
  document.addEventListener("click", event => {
    for (const menu of document.querySelectorAll("#columns, .hint, .folder-menu")) if (!menu.contains(event.target)) menu.open = false;
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") for (const menu of document.querySelectorAll("#columns, .hint, .folder-menu")) menu.open = false;
  });
}

function initFolders() {
  if (folderTree) folderTree.destroy();
  folderTree = createFolderTree("folders", "folder-status", filterResults);
}

function createFolderTree(id, statusId, onSelect) {
  const folder = path => ({
    key: "f" + encodeURIComponent(path), title: path.split("/").pop() || "Entire library", lazy: true, tooltip: path || "Entire library"
  });
  const status = byId(statusId);
  say(status, "");
  const tree = new mar10.Wunderbaum({
    // Hide the header in app.css. Wunderbaum otherwise serializes an inline
    // style when rebuilding the tree, which the page's CSP correctly blocks.
    header: true,
    element: byId(id), checkbox: true, selectMode: "multi",
    source: [folder("")],
    iconMap: {
      folder: "tree-folder", folderOpen: "tree-folder", folderLazy: "tree-folder", doc: "tree-folder",
      checkUnknown: "tree-partial", checkChecked: "tree-checked", checkUnchecked: "tree-empty",
      expanderExpanded: "tree-open", expanderCollapsed: "tree-expand", expanderLazy: "tree-expand",
      loading: "tree-loading", error: "tree-error", noData: "tree-empty"
    },
    lazyLoad: async ({node}) => {
      try {
        const paths = await api("folders?path=" + node.key.slice(1));
        say(status, paths.length ? "" : "No subfolders");
        return paths.map(path => ({...folder(path), selected: !!node.selected}));
      } catch (error) {
        say(status, error.message + ". Reopen to retry.", "error");
        throw error;
      }
    },
    select: ({node}) => {
      // A checked child must never implicitly authorize files in its parent.
      // Use Wunderbaum's tri-state renderer without hierarchical upward promotion.
      tree.runWithDeferredUpdate(() => {
        const flag = node.selected;
        node.visit(child => child._changeSelectStatusProps(flag));
        node._changeSelectStatusProps(flag);
        for (const parent of node.getParentList().reverse()) {
          const partial = parent.children.some(child => child.selected || child.isPartsel());
          parent._changeSelectStatusProps(partial ? undefined : false);
        }
      });
      onSelect();
    }
  });
  return tree;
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
      backgroundColor: ctx => token(colors[ctx.dataIndex] ?? "--accent"), maxBarThickness: 72,
      borderRadius: 8, borderSkipped: false}]},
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
    (c.untagged || 0) + " without · " + unknown + " unknown");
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
  const items = [
    ["Up to date", h.current || 0, "current"], ["Outdated tags", h.outdated || 0, "outdated"],
    ["Missing tags", h.missing || 0, "missing"], ["Clipping risk", h.risk || 0, "risk"],
    ["Albums at risk", h.albumRisk ?? data.albumRisk, "risk"], ["Gain limited", h.limited || 0, "outdated"],
    ["Skipped", c.skipped || 0, "missing"], ["Errors", c.error || 0, "risk"]
  ];
  if (previewHealth) items.push(["Tag changes", h.changes ?? (h.missing + h.outdated)],
    ["Excluded", h.excluded], ["Album gain skipped", h.deferred]);
  // Zero is not a warning: keep the status colour for real counts only.
  const groups = metrics(items.map(([name, value, style]) => [name, value, value ? style : ""]));
  const filters = {Skipped: "All skipped", Errors: "Error"};
  // The filters read saved results, so preview counts are not linked.
  if (!previewHealth) Object.assign(filters, {"Missing tags": "missing", "Clipping risk": "risk"});
  items.forEach(([name, value], i) => {
    if (!value || !filters[name]) return;
    const link = element("a", name);
    link.href = "#library";
    link.onclick = () => {
      byId("filter").value = "";
      byId("status-filter").value = filters[name];
      filterResults();
    };
    groups[i].firstChild.replaceChildren(link);
  });
  byId("health").replaceChildren(...groups);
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
    excluded + " excluded", deferred + " album gain skipped", (h.missing + h.outdated) + " tracks need changes",
    needed + " need a scan", "≈ estimates only"].join(" · ");
}

function proposed(p) {
  if (!p) return "—";
  const lines = Object.entries(p.proposals).map(([field, tag]) =>
    field.replace("replaygain_", "").replace("_", " ") + " " + tag.value + " · " +
    (tag.change === "absent" ? "add" : tag.change));
  if (p.selected && p.needs_scan) lines.push("Scan for exact values");
  return [...lines, ...p.reasons.map(plainReason)].join("\n") || "No proposal";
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
  const version = contextVersion;
  const profile = selectedProfile();
  const folders = selected();
  const paths = [...checkedTracks];
  try {
    const [data, scanned] = await Promise.all([preview ? api("preview", {
      method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({profile_id: profile.id, folders, paths})
    }) : api("results"), api("scanned")]);
    if (id !== requestId) return;
    if (preview && (version !== contextVersion || profile !== selectedProfile() || JSON.stringify(folders) !== JSON.stringify(selected())
        || JSON.stringify(paths) !== JSON.stringify([...checkedTracks]))) return;
    previewProfile = preview ? data.profile : null;
    libraryDirty = false;
    scannedFolders = scanned;
    rows = preview ? data.rows : data;
    countCatalogScope();
    const available = new Set(rows.map(r => r.path));
    for (const path of checkedTracks) if (!available.has(path)) checkedTracks.delete(path);
    updatePreviewSummary();
    if (summaryData && !byId("dashboard").hidden) renderHealth(summaryData);
    render();
    controls();
  } catch (error) {
    byId("notice").textContent = error.message;
  }
}


function update(job) {
  const first = !latest.state;
  if (!first && latest.library !== job.library) {
    checkedTracks.clear();
    initFolders();
    folderScope.clear();
    catalogScopeCount = 0;
    previewProfile = null;
    rows = [];
    render();
    updatePreviewSummary();
  }
  if (latest.id !== job.id || latest.library !== job.library || latest.generation !== job.generation) {
    cancelling = null;
    byId("preview-info").open = false;
  }
  latest = job;
  showFeedback(job);
  showFeedback(job, "history");
  if (!job.id) byId("history-job").textContent = "No operations yet.";
  byId("history-cancel").hidden = job.state !== "running";
  byId("history-cancel").disabled = job.state === "running" && cancelling === job.id;
  showOperation(job);
  byId("identity").textContent = job.library;
  const running = job.state === "running";
  controls();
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
  if (url === "library") invalidateContext();
  if (url === "jobs") body.profile_id = selectedProfile().id;
  pending = true;
  controls();
  byId("notice").textContent = "";
  say(byId("maintenance"), "");
  try {
    await api(url, {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({...body, library: latest.library})});
    update(await api("jobs/latest"));
    if (body.action && body.action !== "keep") say(byId("maintenance"), body.action === "clear"
      ? "Analysis cleared. Job history preserved." : "New library ready. Select folders in Library.", "ok");
    return true;
  } catch (error) {
    byId("moved-status").textContent = error.message;
    say(byId(url === "library" ? "maintenance" : "notice"), error.message, "error");
  } finally {
    pending = false;
    controls();
  }
}
async function maintain(action) {
  // Show the outcome beside the button that was used.
  if (action !== "keep") byId(action).parentElement.append(byId("maintenance"));
  if (!await submit("library", {action, confirmed: true})) return;
  for (const id of ["clear-yes", "replace-yes", "moved-yes"]) byId(id).checked = false;
  if (action !== "clear") byId("moved").close();
  controls();
}
for (const id of ["clear-yes", "replace-yes", "moved-yes"]) byId(id).onchange = controls;
byId("clear").onclick = () => maintain("clear");
byId("replace").onclick = byId("moved-replace").onclick = () => maintain("replace");
byId("moved-keep").onclick = () => maintain("keep");
byId("moved").oncancel = event => event.preventDefault();
async function cancelOperation() {
  if (latest.state !== "running" || cancelling === latest.id) return;
  const jobId = latest.id;
  cancelling = jobId;
  controls();
  try {
    await api("jobs/" + jobId + "/cancel", {method: "POST"});
  } catch (error) {
    // A short job can finish between the SSE event and the cancellation request.
    const current = await api("jobs/latest").catch(() => null);
    if (latest.id !== jobId || latest.state !== "running") return;
    if (current && (current.id !== jobId || current.state !== "running")) {
      update(current);
    } else {
      byId("notice").textContent = error.message;
      cancelling = null;
      controls();
    }
  }
}
initWorkspace();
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
stream.onerror = () => {
  byId("connection").textContent = "Progress disconnected. Reconnecting…";
  // A refused stream does not retry: check whether the session has ended.
  if (stream.readyState === EventSource.CLOSED) settings().catch(() => {});
};
