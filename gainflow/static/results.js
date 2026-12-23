"use strict";

const fields = [
  ["Path", "path", 260], ["Artist", "artist"], ["Title", "title"], ["Album", "album"],
  ["Status", "status", 230], ["Track LUFS", "lufs"], ["Peak", "peak"],
  ["Track gain (dB)", "gain"], ["Album LUFS", "albumLufs"], ["Album peak", "albumPeak"],
  ["Album gain (dB)", "albumGain"], ["Gain details", "detail", 180],
  ["Existing tags", "tags", 245], ["Tag preview", "proposal", 260]
];
let resultTable;
let tableReady = false;

function detailRow(row) {
  const p = row.preview;
  const track = p?.track ?? row.measurement;
  const album = p?.album ?? row.album_measurement;
  const showTrack = p ? p.selected && p.track && previewProfile.track : row.mode !== "album";
  const showAlbum = p ? p.album : row.mode !== "track";
  const status = [row.reused ? "Reused" : row.state, row.reason, row.deferred && "Deferred: " + row.deferred,
    row.assessment?.excluded && "Excluded in saved scan",
    row.assessment?.album_deferred && !row.deferred && "Album tags deferred in saved scan",
    row.stale && "Stale track", row.album_stale && "Stale album",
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
    path: row.path, artist: row.artist, title: row.title, album: row.album, status,
    lufs: track?.lufs, peak: track?.peak, gain: showTrack ? track?.gain : null,
    albumLufs: album?.lufs, albumPeak: album?.peak, albumGain: showAlbum ? album?.gain : null,
    detail: [detail("Track", track), detail("Album", album)].filter(Boolean).join("\n"),
    tags: row.tags ? tagSummary(row.tags) : "Unavailable", proposal: proposed(p),
    warning: row.state === "error" ? "text-danger" :
      row.deferred || row.reason || row.stale || row.album_stale ? "text-warning" : "text-success"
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

function filterResults() {
  if (!tableReady) return;
  const query = byId("filter").value.trim().toLowerCase();
  if (query) resultTable.setFilter(matchesFilter, query);
  else resultTable.clearFilter();
}

function render() {
  if (tableReady) resultTable.replaceData(rows.map(detailRow));
  tagControls();
}

function initResults() {
  const columns = fields.map(([title, field, width]) => ({
    title, field, width: width ?? 150, variableHeight: true,
    sorter: width || ["artist", "title", "album"].includes(field) ? "string" : "number",
    formatter(cell) {
      const value = cell.getValue();
      const text = Number.isFinite(value) ? value.toFixed(field.toLowerCase().includes("peak") ? 6 : 2) : value;
      const node = element("span", text ?? "—", field === "status" ? cell.getData().warning : "");
      if (text) node.title = text;
      return node;
    }
  }));
  columns.unshift({title: "Pick", width: 65, headerSort: false, frozen: true,
    formatter: cell => selectionCell(cell.getData().path)});
  resultTable = new Tabulator("#results", {
    index: "path", height: "min(65vh, 48rem)", renderVertical: "virtual", columns,
    placeholder: "No matching results", layout: "fitData"
  });
  resultTable.on("tableBuilt", () => {
    tableReady = true;
    render();
    filterResults();
    for (const column of resultTable.getColumns().slice(1)) {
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
    byId("matches").textContent = matches.length + " of " + rows.length;
    byId("export").disabled = !matches.length;
  });
  byId("filter").oninput = filterResults;
  byId("export").onclick = () => {
    const blob = new Blob(["\uFEFF", csvContent(activeResults())], {type: "text/csv;charset=utf-8"});
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "gainflow.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
}
