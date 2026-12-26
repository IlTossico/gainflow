"use strict";

// Page message with a shared look: "error", "ok" or plain when no kind is given.
function say(node, text, kind = "") {
  node.textContent = text;
  node.dataset.kind = kind;
}

const fields = [
  ["Path", "path", 260], ["Artist", "artist"], ["Title", "title"], ["Album", "album"],
  ["Status", "status", 230], ["Track LUFS", "lufs"], ["Peak", "peak"],
  ["Track gain (dB)", "gain"], ["Album LUFS", "albumLufs"], ["Album peak", "albumPeak"],
  ["Album gain (dB)", "albumGain"], ["Gain details", "detail", 180],
  ["Existing tags", "tags", 245], ["Tag preview", "proposal", 260]
];
let resultTable;
let tableReady = false;

// Saved results keep the internal wording.
const albumReasons = {
  "Incomplete or ambiguous album membership": "tracks are missing or the album tags do not match",
  "Album analysis failed": "a track of this album could not be analyzed",
  "No finite album gain": "the album is silent",
  "Album member disabled by profile": "the profile leaves out a format of this album"
};
const albumSkipped = reason => "Album gain skipped" + (reason ? ": " + (albumReasons[reason] ?? reason) : "");
const plainReason = text => text?.replace("Album deferred:", "Album gain skipped:")
  .replace("Album removal deferred:", "Album tags kept:").replace("Album restore deferred:", "Restore skipped:");

function detailRow(row) {
  const p = row.preview;
  const track = p?.track ?? row.measurement;
  const album = p?.album ?? row.album_measurement;
  const showTrack = p ? p.selected && p.track && previewProfile.track : row.mode !== "album";
  const showAlbum = p ? p.album : row.mode !== "track";
  const status = [row.reused ? "Reused" : row.state, row.reason, row.deferred && albumSkipped(row.deferred),
    row.assessment?.excluded && "Excluded in saved scan",
    row.assessment?.album_deferred && !row.deferred && albumSkipped(),
    row.stale && "Stale track", row.album_stale && "Stale album",
    row.applied_job && "Verified application #" + row.applied_job,
    row.measured_job && "Measured in #" + row.measured_job,
    row.measurement && !row.stale && !row.album && "Independent", !row.selected && "Related member",
    "Job #" + row.job + (latest.id === row.job ? "" : " · Earlier"),
    row.profile + " · " + row.target + " LUFS"].filter(Boolean).join("\n");
  const detail = (name, value) => {
    if (!value) return "";
    const flags = [value.exact === false && "estimate", value.lufs === null && "−∞ LUFS",
      value.limited ? "limited" : value.risk ? "at risk" : value.risk === null && "risk uncertain"];
    return flags.some(Boolean) ? name + " · " + flags.filter(Boolean).join(", ") : "";
  };
  return {
    label: trackState(row), path: row.path, artist: row.artist, title: row.title, album: row.album, status,
    missing: !!row.missing_tags, albumSkipped: !!row.assessment?.album_deferred,
    risk: !!row.measurement && !row.stale &&
      !!("risk" in (row.assessment || {}) ? row.assessment.risk : row.measurement.limited),
    lufs: track?.lufs, peak: track?.peak, gain: showTrack ? track?.gain : null,
    albumLufs: album?.lufs, albumPeak: album?.peak, albumGain: showAlbum ? album?.gain : null,
    detail: [detail("Track", track), detail("Album", album)].filter(Boolean).join("\n"),
    tags: row.tags ? tagSummary(row.tags) : "Unavailable", proposal: proposed(p)
  };
}

// Quote all text and prefix formula starters (including compatibility forms)
// and leading controls. Spreadsheet re-saving may strip this protection.
function csvCell(value) {
  if (Number.isFinite(value)) return String(value);
  let text = String(value ?? "");
  if (/^[\s\p{Cc}\p{Cf}]*[=+@−-]|^[\s\p{Cf}]*\p{Cc}/u.test(text.normalize("NFKC"))) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

function csvContent(matches) {
  const lines = [fields.map(([title]) => csvCell(title)).join(",")];
  for (const row of matches) lines.push(fields.map(([, key]) => csvCell(row[key])).join(","));
  return lines.join("\r\n") + "\r\n";
}

function matchesFilter(row, query) {
  return fields.some(([, key]) => String(row[key] ?? "").toLowerCase().includes(query));
}

function activeResults() {
  return tableReady ? resultTable.getData("active") : [];
}

const states = {
  "Not analyzed": "cancelled", Analyzed: "analyzed", Applied: "completed", Outdated: "partial",
  Processing: "processing", Unsupported: "unsupported", Error: "failed", Skipped: "skipped"
};
let expandedPath;
let activePaths = new Set();
let folderScope = new Set();
let processingPath;
let filterTimer;
const pickAll = document.createElement("input");
pickAll.type = "checkbox";
pickAll.setAttribute("aria-label", "Select all filtered tracks");

function trackState(row) {
  if (row.state === "error") return "Error";
  if (row.stale || row.album_stale && row.album_measurement) return "Outdated";
  if (row.state === "skipped") return /unsupported|unverified|opus excluded/i.test(row.reason) ? "Unsupported" : "Skipped";
  if (row.applied_job) return "Applied";
  return row.measurement ? "Analyzed" : "Not analyzed";
}

function inFolders(path) {
  if (!folderScope.size || folderScope.has("")) return true;
  for (let i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1)) {
    if (folderScope.has(path.slice(0, i))) return true;
  }
  return false;
}

function countCatalogScope() {
  catalogScopeCount = folderScope.size ? rows.reduce((count, row) => count + Number(inFolders(row.path)), 0) : 0;
}

function filterResults(reset = true) {
  if (!tableReady) return;
  if (reset) {
    checkedTracks.clear();
    invalidateContext();
  }
  folderScope = new Set(selected());
  countCatalogScope();
  const query = byId("filter").value.trim().toLowerCase();
  const status = byId("status-filter").value;
  const matchesStatus = row => !status || (["missing", "risk", "albumSkipped"].includes(status) ? row[status] : status === "All skipped" ?
    row.label === "Skipped" || row.label === "Unsupported" : row.label === status);
  resultTable.setFilter(row => inFolders(row.path) && matchesStatus(row) &&
    (!query || row.label.toLowerCase().includes(query) || matchesFilter(row, query)));
  controls();
}

function syncSelection() {
  const count = shownChecks().size;
  const total = activePaths.size;
  pickAll.checked = !!total && count >= total;
  pickAll.indeterminate = count > 0 && count < total;
  pickAll.disabled = !total;
  byId("selection").hidden = !count;
  byId("selection-count").textContent = count + " tracks selected";
  byId("matches").textContent = total;
  byId("totals").textContent = rows.length + " total · " +
    (total !== rows.length ? total + " filtered · " : "") + count + " selected";
  byId("export").disabled = !total;
  byId("clear-filter").disabled = !byId("filter").value && !byId("status-filter").value;
  syncVisibleChecks();
}

function syncVisibleChecks() {
  for (const input of byId("results").querySelectorAll(".tabulator-row input")) {
    const checked = shownChecks().has(input.value);
    if (input.checked !== checked) input.checked = checked;
  }
}

function selectFiltered(all) {
  checkedTracks.clear();
  if (all) for (const path of activePaths) checkedTracks.add(path);
  invalidateContext();
  checksCleared = !checkedTracks.size;
  controls();
}

function render() {
  expandedPath = null;
  if (tableReady) {
    const data = rows.map(detailRow);
    measureColumns(data);
    fitTrackColumns(true);
    resultTable.replaceData(data);
  }
  tagControls();
}

function expandRow(path) {
  const previous = expandedPath;
  expandedPath = previous === path ? null : path;
  for (const key of [previous, expandedPath]) {
    const row = key && resultTable.getRow(key);
    if (!row) continue;
    row.reformat();
    row.normalizeHeight();
  }
  resultTable.redraw();
}

function trackDetails(row) {
  const data = row.getData();
  const target = row.getElement();
  target.querySelector(".track-details")?.remove();
  if (data.path !== expandedPath) return;
  const details = element("div", "", "track-details");
  const block = (name, value) => {
    const section = element("div");
    section.append(element("strong", name), element("div", value || "—"));
    details.append(section);
  };
  block("Track", [data.path, data.title, data.artist, data.album].filter(Boolean).join("\n"));
  const levels = (lufs, peak, gain) => [
    (lufs ?? "—") + " LUFS", "Peak " + (peak ?? "—"), "Calculated gain " + (gain ?? "—") + " dB"
  ].join("\n");
  block("Track measurements", levels(data.lufs, data.peak, data.gain));
  block("Album measurements", levels(data.albumLufs, data.albumPeak, data.albumGain));
  block("Analysis & provenance", data.status);
  block("Existing ReplayGain tags", data.tags);
  block("Gain details & warnings", data.detail || "No additional details");
  block("Tag preview", data.proposal);
  target.append(details);
}

function statusCell(cell) {
  const data = cell.getData();
  const state = data.path === processingPath ? "Processing" : data.label;
  const label = element("span", state, "job-state " + states[state]);
  label.title = data.status;
  return label;
}

function setProcessing(path) {
  if (processingPath === path) return;
  const previous = processingPath;
  processingPath = path;
  if (!tableReady) return;
  for (const key of [previous, path]) {
    if (!key || !activePaths.has(key)) continue;
    const row = resultTable.getRow(key);
    if (row) row.reformat();
  }
}

// The menu stores intent. Temporary viewport constraints only affect the rendered columns.
const measures = ["lufs", "peak", "gain", "albumLufs", "albumPeak", "albumGain"];
const defaultFields = ["title", "artist", "album", ...measures, "label"];
const optionalFields = ["path", "tags", "detail", "proposal"];
const fieldOrder = [...defaultFields, ...optionalFields];
const columnTitles = Object.fromEntries(fields.map(([title, field]) => [field, title]));
Object.assign(columnTitles, {label: "Status", peak: "Track peak"});
const minimum = {};
const preferred = {};
const manual = {};
const textLimits = {title: 210, artist: 155, album: 180, path: 260, tags: 200, detail: 180, proposal: 200};

function measureColumns(data) {
  const ctx = document.createElement("canvas").getContext("2d");
  const padding = 8 * 2 + 1; // Both sides and the separator.
  ctx.font = "500 12px Inter";
  for (const key of fieldOrder) {
    minimum[key] = Math.ceil(ctx.measureText(columnTitles[key]).width) + padding + 13;
  }
  ctx.font = "12px Inter";
  const longestStatus = Math.max(...Object.keys(states).map(label => ctx.measureText(label).width));
  minimum.label = Math.max(minimum.label, Math.ceil(longestStatus) + padding + 14 + 6);
  ctx.font = '13px "IBM Plex Mono"';
  for (const key of measures) {
    const peak = key.toLowerCase().includes("peak");
    let length = peak ? 8 : 6;
    for (const row of data) {
      if (Number.isFinite(row[key])) length = Math.max(length, row[key].toFixed(peak ? 6 : 2).length);
    }
    minimum[key] = Math.max(minimum[key], Math.ceil(ctx.measureText("0").width * length) + padding);
  }
  ctx.font = "13px Inter";
  for (const [key, cap] of Object.entries(textLimits)) {
    let size = Math.max(minimum[key], key === "title" ? 110 : 90);
    for (const row of data) {
      if (size >= cap) break;
      const value = row[key] || (key === "title" ? row.path.split("/").pop() : "");
      if (value) size = Math.max(size, Math.ceil(ctx.measureText(value).width) + padding);
    }
    preferred[key] = Math.min(cap, size);
  }
}

const wanted = new Set(defaultFields);
const choices = new Map();
let widthFrame;
let lastWidth = 0;

function loadColumns() {
  try {
    const saved = JSON.parse(localStorage.getItem("gainflow.columns"));
    if (Array.isArray(saved) && saved.includes("title")) {
      wanted.clear();
      for (const field of fieldOrder) if (saved.includes(field)) wanted.add(field);
    }
    const sizes = JSON.parse(localStorage.getItem("gainflow.columnWidths"));
    for (const field of fieldOrder) {
      if (Number.isFinite(sizes?.[field]) && sizes[field] > 0) manual[field] = sizes[field];
    }
  } catch {}
}

function columnSpace() {
  return byId("results").querySelector(".tabulator-tableholder").clientWidth - 60;
}

function fitTrackColumns(force = false) {
  byId("reset-columns").disabled = !Object.keys(manual).length &&
    wanted.size === defaultFields.length && defaultFields.every(key => wanted.has(key));
  const available = columnSpace();
  if (available <= 0 || (!force && available === lastWidth)) return;
  lastWidth = available;
  let free = available;
  const shown = new Set();
  for (const key of ["title", "artist", "album", "label", "gain", "lufs", "albumGain", "peak", "albumLufs", "albumPeak", ...optionalFields]) {
    if (!wanted.has(key) || minimum[key] > free) continue;
    shown.add(key);
    free -= minimum[key];
  }
  const compact = shown.size < wanted.size;
  byId("column-note").textContent = compact ? "Some columns are hidden until there is more space. Expand a track for details." : "";
  // Reserve manual widths first. Only shrink defaults when space is tight.
  const widths = {...minimum};
  let requested = 0;
  for (const key of shown) {
    if (manual[key]) {
      const extra = Math.min(free, Math.max(0, manual[key] - minimum[key]));
      widths[key] += extra;
      free -= extra;
    } else if (preferred[key]) requested += preferred[key] - minimum[key];
  }
  const scale = requested > free ? free / requested : 1;
  for (const key of shown) {
    if (!manual[key] && preferred[key]) {
      const extra = Math.floor((preferred[key] - minimum[key]) * scale);
      widths[key] += extra;
      free -= extra;
    }
  }
  // Fill the viewport with metadata only. Respect fixed widths whenever possible.
  const flexible = ["title", "artist", "album"].filter(key => shown.has(key) && !manual[key]);
  if (!flexible.length && shown.has("title")) flexible.push("title");
  for (const [index, key] of flexible.entries()) {
    const extra = Math.round(free / (flexible.length - index));
    widths[key] += extra;
    free -= extra;
  }
  resultTable.blockRedraw();
  try {
    for (const key of fieldOrder) {
      const col = resultTable.getColumn(key);
      const visible = shown.has(key);
      choices.get(key).parentElement.classList.toggle("temporarily-hidden", wanted.has(key) && !visible);
      if (visible !== col.isVisible()) visible ? col.show() : col.hide();
      if (!visible) continue;
      const size = widths[key];
      col.getDefinition().width = size;
      if (col.getWidth() !== size) col.setWidth(size);
    }
    byId("results").style.setProperty("--details-width", (available + 60) + "px");
  } finally {
    resultTable.restoreRedraw();
  }
  if (expandedPath) resultTable.getRow(expandedPath)?.normalizeHeight();
}

function changeColumn(field, box) {
  if (box.checked) {
    const required = [...wanted, field].reduce((sum, key) => sum + minimum[key], 0);
    if (required > columnSpace()) {
      box.checked = false;
      byId("columns").lastElementChild.scrollTop = 0;
      byId("column-note").textContent = "Not enough space. Hide another column or widen the table.";
      return;
    }
    wanted.add(field);
  } else wanted.delete(field);
  try { localStorage.setItem("gainflow.columns", JSON.stringify([...wanted])); } catch {}
  fitTrackColumns(true);
}

function rememberWidth(column) {
  const key = column.getField();
  manual[key] = column.getWidth();
  try { localStorage.setItem("gainflow.columnWidths", JSON.stringify(manual)); } catch {}
  fitTrackColumns(true);
}

function resetColumns() {
  wanted.clear();
  for (const key of defaultFields) wanted.add(key);
  for (const key of Object.keys(manual)) delete manual[key];
  for (const [key, box] of choices) box.checked = wanted.has(key);
  try {
    localStorage.removeItem("gainflow.columns");
    localStorage.removeItem("gainflow.columnWidths");
  } catch {}
  fitTrackColumns(true);
}

function initResults() {
  loadColumns();
  measureColumns([]);
  const columns = [
    {title: "", width: 30, minWidth: 30, resizable: false, headerSort: false, frozen: true,
      formatter(cell) {
        const path = cell.getData().path;
        const toggle = element("button", "", "expand-row");
        toggle.setAttribute("aria-label", "Track details for " + path);
        toggle.setAttribute("aria-expanded", String(expandedPath === path));
        toggle.onclick = () => expandRow(path);
        return toggle;
      }},
    {title: "", titleFormatter: () => pickAll, width: 30, minWidth: 30, resizable: false, frozen: true,
      headerSort: false, formatter: cell => selectionCell(cell.getData().path)}
  ];
  for (const field of fieldOrder) {
    const title = columnTitles[field];
    const numeric = measures.includes(field);
    columns.push({
      title, field, visible: wanted.has(field), minWidth: 30, width: minimum[field],
      sorter: numeric ? "number" : "string", hozAlign: numeric ? "right" : "left",
      headerTooltip: field === "albumGain" ? "Calculated album gain in dB, not written tags" :
        field === "gain" ? "Calculated track gain in dB, not written tags" : title,
      formatter: field === "label" ? statusCell : cell => {
        let value = cell.getValue();
        if (field === "title" && !value) value = cell.getData().path.split("/").pop();
        if (Number.isFinite(value)) value = value.toFixed(field.toLowerCase().includes("peak") ? 6 : 2);
        const node = element("span", value || "—", numeric ? "font-monospace" : "");
        node.title = field === "title" ? cell.getData().path : node.textContent;
        return node;
      }
    });
    const label = element("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = wanted.has(field);
    choices.set(field, box);
    box.disabled = field === "title";
    box.onchange = () => changeColumn(field, box);
    label.append(box, " " + title);
    byId("columns").lastElementChild.append(label);
  }
  for (const state of Object.keys(states)) {
    if (state !== "Processing") byId("status-filter").add(new Option(state, state));
  }
  byId("status-filter").add(new Option("Skipped + unsupported", "All skipped"));
  byId("status-filter").add(new Option("Missing tags", "missing"));
  byId("status-filter").add(new Option("Clipping risk", "risk"));
  byId("status-filter").add(new Option("Album gain skipped", "albumSkipped"));
  resultTable = new Tabulator("#results", {
    index: "path", height: "100%", renderVertical: "virtual", columns,
    rowFormatter: trackDetails, placeholder: "No matching results", layout: "fitData", resizableColumnGuide: true
  });
  resultTable.on("columnResized", rememberWidth);
  resultTable.on("tableBuilt", () => {
    tableReady = true;
    document.fonts.ready.then(() => {
      measureColumns(resultTable.getData());
      fitTrackColumns(true);
    });
    const holder = byId("results").querySelector(".tabulator-tableholder");
    new ResizeObserver(() => {
      cancelAnimationFrame(widthFrame);
      widthFrame = requestAnimationFrame(() => fitTrackColumns());
    }).observe(holder);
    fitTrackColumns(true);
    filterResults(false);
    render();
    for (const column of resultTable.getColumns().slice(2)) {
      const header = column.getElement();
      header.tabIndex = 0;
      header.onkeydown = event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          header.click();
        }
      };
    }
  });
  resultTable.on("dataFiltered", (_, matches) => {
    activePaths = new Set(matches.map(row => row.getData().path));
    for (const key of checkedTracks) if (!activePaths.has(key)) checkedTracks.delete(key);
    syncSelection();
    controls();
  });
  resultTable.on("renderComplete", syncSelection);
  resultTable.on("scrollVertical", syncVisibleChecks);
  pickAll.onchange = () => selectFiltered(pickAll.checked);
  byId("select-results").onclick = () => selectFiltered(true);
  byId("clear-results").onclick = () => selectFiltered(false);
  byId("filter").oninput = () => {
    clearTimeout(filterTimer);
    if (checkedTracks.size) selectFiltered(false);
    filterTimer = setTimeout(filterResults, 160);
  };
  byId("status-filter").onchange = () => filterResults();
  byId("clear-filter").onclick = () => {
    clearTimeout(filterTimer);
    byId("filter").value = byId("status-filter").value = "";
    filterResults();
  };
  byId("reset-columns").onclick = resetColumns;
  byId("export").onclick = () => {
    const blob = new Blob(["\uFEFF", csvContent(activeResults())], {type: "text/csv;charset=utf-8"});
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "gainflow.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
}
