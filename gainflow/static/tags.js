"use strict";

const checkedTracks = new Set();
let historyHead = null;
let historyRequest = 0;
let historyJobs = [];
let historySelected = null;
const restoreSkipped = new Set();
let historyTable;

function tagControls() {
  const busy = pending || latest.state === "running" || !latest.library;
  byId("delete-history").disabled = busy || !historyHead;
  for (const button of document.querySelectorAll("#history-detail button")) button.disabled = busy || !!button.dataset.unavailable;
}

function shownChecks() {
  return checkedTracks.size ? checkedTracks : autoChecked;
}

function selectionCell(path) {
  const input = document.createElement("input");
  input.type = "checkbox";
  input.value = path;
  input.setAttribute("aria-label", "Select " + path);
  input.checked = shownChecks().has(path);
  input.onchange = () => {
    if (!checkedTracks.size) for (const ready of autoChecked) checkedTracks.add(ready);
    if (input.checked) checkedTracks.add(path);
    else checkedTracks.delete(path);
    invalidateContext();
    checksCleared = !checkedTracks.size;
    controls();
  };
  return input;
}

async function tagAction(operation, paths, source) {
  if (pending || latest.state === "running") return;
  if (!paths.length) {
    byId("notice").textContent = "No catalog tracks in this scope. Analyze the folders first.";
    return;
  }
  const version = contextVersion;
  const reviewedJob = latest.id;
  const individual = operation === "Analyze and Apply" && checkedTracks.size > 0;
  pending = true;
  controls();
  const notice = byId("notice");
  notice.textContent = "";
  try {
    const plan = await api("tag-plan", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({operation, paths, source, individual, library: latest.library,
        profile_id: source ? undefined : selectedProfile().id})});
    const s = plan.snapshot;
    if (!source && (contextVersion !== version || latest.id !== reviewedJob)) throw new Error("Selection changed. Review again.");
    const wholeFolders = operation === "Analyze and Apply" && !individual;
    const remove = operation === "Remove";
    const action = remove ? "ReplayGain tags will be removed from these files." :
      source ? "The tags saved before job #" + source + " will be restored." :
      wholeFolders ? "New and changed files will be measured, then ReplayGain tags will be written. Existing values are replaced."
        : "ReplayGain tags will be written to these files. Existing values are replaced.";
    const facts = element("dl", "", "effects");
    for (const [name, value] of [
      ["Profile", s.profile + " · " + s.target + " LUFS"],
      ["Gain", s.mode + (remove || source ? "" : " · " + s.clipping + " clipping")],
      ["Files", plan.candidates === plan.count ? plan.count : plan.candidates + " of " + plan.count + " can be changed"]
    ]) if (value !== null) facts.append(element("dt", name), element("dd", value));
    const label = remove ? "Remove gain" : operation === "Apply" ? "Apply gain" :
      operation === "Analyze and Apply" ? "Analyze & Apply" : operation;
    if (!await ask({title: label + "?", action: label, danger: remove, check: remove,
      kind: remove ? "remove" : source ? "restore" : "apply",
      body: [action, facts,
        wholeFolders ? textList(s.scope.map(path => path ? "/" + path : "Entire library")) : fileList(individual ? paths : s.scope),
        ...(s.album ? [element("p", "Album tags change only when the whole album is selected.", "ask-note")] : []),
        element("p", source ? "Keep a backup of your music." : "You can undo this from History, but keep a backup of your music.", "ask-note")]})) return;
    if (!source && (contextVersion !== version || latest.id !== reviewedJob)) throw new Error("Selection changed. Review again.");
    await api("tag-jobs", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({token: plan.token, confirmed: true})});
    checkedTracks.clear();
    invalidateContext();
    syncSelection();
    update(await api("jobs/latest"));
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    pending = false;
    controls();
  }
}

function panel(title) {
  const box = element("div", "", "panel");
  box.append(element("h2", title));
  return box;
}

function listHistory() {
  byId("history-list").replaceChildren(...historyJobs.map(job => {
    const button = element("button", "");
    button.type = "button";
    if (job.id === historySelected) button.setAttribute("aria-current", "true");
    const title = element("strong", "#" + job.id + " · " + job.snapshot.operation + " · ");
    title.append(jobStatus(job.state));
    button.append(title, element("span", job.local_start.replace("T", " ")),
      element("span", [job.snapshot.profile, !job.active && "Previous library"].filter(Boolean).join(" · ")));
    button.onclick = () => {
      if (job.id === historySelected) return;
      historySelected = job.id;
      listHistory();
      showHistoryJob();
    };
    const item = element("li", "");
    item.append(button);
    return item;
  }));
  if (!historyJobs.length) byId("history-list").append(element("li", "No jobs yet.", "empty"));
}

// One row per file, merging its measurement with the tags the job changed.
function historyRows(job, analysis, tags) {
  const measured = new Map(analysis.map(row => [row.path, row]));
  const changed = new Map(tags.map(event => [event.path, event]));
  return [...new Set([...measured.keys(), ...changed.keys()])].sort().map(path => {
    const scan = measured.get(path);
    const event = changed.get(path);
    const outstanding = event?.state === "verified" && !event.undone && !event.restores;
    const gain = scope => {
      const [before, after] = event?.values?.["replaygain_" + scope + "_gain"] ?? [];
      // Duplicated tags have several old values, so a single difference would mislead.
      const difference = before?.includes(",") ? NaN : parseFloat(after) - parseFloat(before);
      return {before, after, difference};
    };
    const track = gain("track");
    const album = gain("album");
    const status = event ? [event.undone ? "Restored by #" + event.undone : event.state,
      event.state !== "verified" && plainReason(event.detail), event.blocked && "Rollback blocked",
      outstanding && event.newer && "Restore newer first"] :
      [scan.reused ? "Reused" : scan.state, scan.reason, scan.deferred && albumSkipped(scan.deferred), scan.excluded && "Excluded",
       scan.album_deferred && !scan.deferred && albumSkipped()];
    return {path, name: path.split("/").pop().toLowerCase(), lufs: scan?.lufs,
      eligible: !!(job.active && outstanding && !event.blocked && !event.newer),
      error: ["error", "uncertain"].includes(event?.state ?? scan.state),
      status: status.filter(Boolean).join(" · "), track, album,
      trackDifference: track.difference, albumDifference: album.difference};
  });
}

function gainCell(change) {
  if (change.before === undefined && change.after === undefined) return "";
  const cell = element("span", (change.before ?? "none") + " → ");
  cell.append(element("strong", change.after ?? "none"));
  if (change.difference) {
    cell.append(" ", element("span", (change.difference > 0 ? "+" : "") + change.difference.toFixed(2), "tag-difference"));
  }
  return cell;
}

// Tabulator inserts plain tooltip values as HTML.
function textTooltip(event, cell) {
  return cell.getValue() ? element("div", cell.getValue()) : "";
}

function historyFiles(job, host, rows, hasTags, onChoice) {
  const key = path => job.id + "/" + path;
  const tick = (checked, disabled, label) => {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = checked;
    input.disabled = disabled;
    input.setAttribute("aria-label", label);
    return input;
  };
  const all = tick(false, !rows.some(row => row.eligible), "Select all listed files");
  const syncAll = () => {
    const eligible = rows.filter(row => row.eligible);
    const count = eligible.filter(row => !restoreSkipped.has(key(row.path))).length;
    all.checked = count > 0 && count === eligible.length;
    all.indeterminate = count > 0 && count < eligible.length;
  };
  // Status and gains are only as wide as their longest text; File takes the rest.
  const fit = (texts, min) => Math.min(432, texts.reduce((width, text) => Math.max(width, Math.ceil(text.length * 7.2) + 32), min));
  const gainText = ({before, after, difference}) => before === undefined && after === undefined ? "" :
    (before ?? "none") + " → " + (after ?? "none") + (difference ? " " + difference.toFixed(2) : "");
  const columns = [
    {title: "", width: 30, minWidth: 30, resizable: false, headerSort: false, titleFormatter: () => all, formatter: cell => {
      const row = cell.getData();
      const input = tick(row.eligible && !restoreSkipped.has(key(row.path)), !row.eligible, "Select " + row.path);
      input.onchange = () => {
        if (input.checked) restoreSkipped.delete(key(row.path));
        else restoreSkipped.add(key(row.path));
        syncAll();
        onChoice();
      };
      return input;
    }},
    {title: "File", field: "path", formatter: cell => {
      const path = cell.getValue();
      const cut = path.lastIndexOf("/");
      // Cut long paths on the left, so the file name stays visible.
      const clip = element("span", "", "path-end");
      const full = element("bdi", "");
      full.dir = "ltr";
      full.append(element("span", "/" + path.slice(0, cut + 1), "text-secondary"), path.slice(cut + 1));
      clip.append(full);
      return clip;
    }, tooltip: textTooltip, minWidth: 260},
    {title: "Status", field: "status", formatter: "plaintext", tooltip: textTooltip,
      width: fit(rows.map(row => row.status), 112)}
  ];
  if (rows.some(row => row.lufs != null)) columns.push({title: "LUFS", field: "lufs", sorter: "number", width: 92});
  if (hasTags) {
    for (const [scope, title] of [["track", "Track gain (dB)"], ["album", "Album gain (dB)"]]) {
      columns.push({title, field: scope + "Difference", sorter: "number",
        width: fit(rows.map(row => gainText(row[scope])), 142),
        formatter: cell => gainCell(cell.getData()[scope])});
    }
  }
  historyTable = new Tabulator(host, {data: rows, columns, layout: "fitColumns", renderVertical: "virtual",
    height: rows.length > 14 ? "440px" : false, placeholder: "No matching files",
    rowFormatter: row => row.getElement().classList.toggle("text-danger", row.getData().error)});
  all.onchange = () => {
    for (const row of historyTable.getData("active").filter(row => row.eligible)) {
      if (all.checked) restoreSkipped.delete(key(row.path));
      else restoreSkipped.add(key(row.path));
    }
    historyTable.getRows().forEach(row => row.reformat());
    syncAll();
    onChoice();
  };
  syncAll();
}

// Several folders open in a menu, so the panel keeps its height.
function folderMenu(names) {
  if (names.length < 2) return names[0];
  const menu = element("details", "", "folder-menu");
  menu.append(element("summary", names.length + " folders"), element("div", names.join("\n")));
  return menu;
}

async function showHistoryJob() {
  const detail = byId("history-detail");
  historyTable?.destroy();
  historyTable = null;
  const job = historyJobs.find(job => job.id === historySelected);
  if (!job) return detail.replaceChildren();
  const s = job.snapshot;
  const tagsOnly = ["Apply", "Remove", "Restore"].includes(s.operation);
  const folders = s.scope;

  const summary = panel("#" + job.id + " · " + s.operation);
  const meta = element("p", "", "text-secondary");
  meta.append(jobStatus(job.state), " · " + [job.local_start.replace("T", " "), jobDuration(job)].join(" · "));
  const counts = element("dl", "", "history-counts");
  counts.append(...metrics([
    ["processed", "Processed"], ["new", "New"], ["measured", "Measured"], ["reused", "Reused"],
    ["risk", "Tracks at risk"], ["album_risk", "Albums at risk"], ["limited", "Limited"],
    ["excluded", "Excluded"], ["analysis_skipped", "Analysis skips"], ["analysis_deferred", "Album gain skipped in analysis"],
    ["verified", "Verified"], ["unchanged", "Unchanged"], ["skipped", "Skipped"],
    ["deferred", "Album gain skipped"], ["removed", "Catalog removals"], ["error", "Errors"]
  ].filter(([key]) => job[key] || key === "processed").map(([key, label]) =>
    [label, job[key] + (key === "processed" && job.total != null ? "/" + job.total : "")])));
  summary.append(meta, counts, element("div", job.error && tagsOnly ? job.error + (job.error === 1 ? " file was" : " files were") +
    " not changed. The reason is in the Files list." : job.activity ?? "", job.error ? "text-danger" : "text-secondary"));

  const settingsUsed = panel("Settings used");
  const rows = element("dl", "", "history-settings");
  for (const [name, value] of [
    ["Profile", s.profile], ["Target", s.target + " LUFS"], ["Mode", s.mode], ["Clipping", s.clipping],
    ["Formats", s.formats?.join(" ")], ["Engine", s.engine], ["Threads", s.workers],
    ["Full scan", s.full && "Yes"], ["Selected tracks", s.track_count],
    [folders.length === 1 ? "Folder" : "Folders", folderMenu(folders.map(p => p ? "/" + p : tagsOnly ? "/" : "Entire library"))],
    ["Automation", s.automation && s.operation !== "Restore" && "#" + s.automation],
    ["Restores job", s.source && "#" + s.source]
  ]) {
    if (!value) continue;
    const cell = element("dd");
    cell.append(value);
    rows.append(element("dt", name), cell);
  }
  settingsUsed.append(rows);

  const filesPanel = panel("Files");
  const files = element("div", "Loading outcomes…");
  const search = element("input", "", "form-control form-control-sm file-search");
  search.type = "search";
  search.placeholder = "Search file name";
  search.setAttribute("aria-label", "Search file name");
  const head = element("div", "", "files-head");
  head.append(filesPanel.firstChild, search);
  filesPanel.append(head, files);
  const overview = element("div", "", "history-overview");
  overview.append(summary, settingsUsed);
  detail.replaceChildren(overview, filesPanel);
  try {
    const {analysis, tags} = await api("history/" + job.id);
    if (!files.isConnected) return;
    const rows = historyRows(job, analysis, tags);
    const eligible = rows.filter(row => row.eligible).map(row => row.path);
    const checked = () => eligible.filter(path => !restoreSkipped.has(job.id + "/" + path));
    const host = element("div", "");
    host.id = "history-table";
    const count = element("div", "", "history-selection");
    count.setAttribute("role", "status");
    files.replaceChildren(...(eligible.length ? [count] : []), host);

    const button = element("button", "Restore");
    button.type = "button";
    button.id = "restore-all";
    button.onclick = () => tagAction("Restore", checked(), job.id);
    const restore = element("div", "", "history-restore");
    restore.append(button);
    if (!eligible.length) restore.append(element("span", tags.length ? "No changes from this job can be restored."
      : "This job wrote no tags, so there is nothing to restore.", "text-secondary"));
    summary.append(restore);
    const countChoices = () => {
      const total = checked().length;
      count.textContent = total + (total === 1 ? " file selected" : " files selected");
      button.dataset.unavailable = total ? "" : "true";
      tagControls();
    };
    historyFiles(job, host, rows, tags.length > 0, countChoices);
    countChoices();
    const table = historyTable;
    const filter = () => {
      const text = search.value.trim().toLowerCase();
      table.setFilter(row => row.name.includes(text));
    };
    table.on("tableBuilt", () => { search.oninput = filter; filter(); });
  } catch (error) {
    files.replaceChildren(element("p", error.message, "text-danger"));
  }
}

async function loadHistory() {
  const id = ++historyRequest;
  historyHead = null;
  tagControls();
  try {
    const {jobs, events} = await api("history");
    if (id !== historyRequest) return;
    if (jobs.length || events.length) {
      historyHead = {last_job: jobs[0]?.id ?? null, last_event: events[0]?.id ?? null};
    }
    loadScheduleEvents(events);
    // Keep an older job selected; otherwise follow the newest one.
    const followNewest = historySelected === historyJobs[0]?.id || !jobs.some(job => job.id === historySelected);
    historyJobs = jobs;
    if (followNewest) historySelected = jobs[0]?.id ?? null;
    listHistory();
    showHistoryJob();
    tagControls();
  } catch (error) {
    if (id === historyRequest) say(byId("history-status"), error.message, "error");
  }
}

async function deleteHistory() {
  if (!historyHead) return;
  // Delete only what existed when the question was asked.
  const head = {...historyHead};
  if (!await ask({title: "Delete all history?", action: "Delete all history", kind: "delete", danger: true, check: true,
    body: ["Permanently delete ALL job history and automation events across all libraries.",
      "This removes rollback records. You will no longer be able to restore past tag changes.",
      "Music and current analysis will stay unchanged."]})) return;
  const status = byId("history-status");
  byId("delete-history").disabled = true;
  try {
    await api("history", {method: "DELETE", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({...head, confirm_rollback_loss: true})});
    say(status, "History and rollback records deleted.", "ok");
    update(await api("jobs/latest"));
  } catch (error) {
    say(status, error.message, "error");
    loadHistory();
  }
}

function initTagActions() {
  byId("refresh-history").onclick = loadHistory;
  byId("delete-history").onclick = deleteHistory;
  byId("history-cancel").onclick = cancelOperation;
  const showTab = events => {
    byId("tab-jobs").setAttribute("aria-pressed", String(!events));
    byId("tab-events").setAttribute("aria-pressed", String(events));
    byId("history-jobs").hidden = events;
    byId("history-events").hidden = !events;
    if (!events) historyTable?.redraw(true);
  };
  byId("tab-jobs").onclick = () => showTab(false);
  byId("tab-events").onclick = () => showTab(true);
}
