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

function selectionCell(path) {
  const input = document.createElement("input");
  input.type = "checkbox";
  input.value = path;
  input.setAttribute("aria-label", "Select " + path);
  input.checked = checkedTracks.has(path);
  input.onchange = () => {
    if (input.checked) checkedTracks.add(path);
    else checkedTracks.delete(path);
    invalidateContext();
    syncSelection();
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
  const analysisId = operation === "Apply" && paths === applyPaths ? analysisTicket?.id : undefined;
  const individual = operation === "Analyze and Apply" && checkedTracks.size > 0;
  pending = true;
  controls();
  const notice = byId("notice");
  notice.textContent = "";
  try {
    const plan = await api("tag-plan", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({operation, paths, source, individual, analysis_id: analysisId, library: latest.library,
        profile_id: source ? undefined : selectedProfile().id})});
    const s = plan.snapshot;
    if (!source && (contextVersion !== version || latest.id !== reviewedJob)) throw new Error("Selection changed. Review again.");
    const targets = individual ? paths : s.scope;
    const action = operation === "Remove" ? "Remove gain and peak fields for enabled modes." :
      source ? "Restore saved fields from job #" + source + "." :
      "Add missing gain and peak fields and overwrite conflicting values.";
    const folderNames = selected();
    const folderReview = folderNames.slice(0, 8).map(p => "/" + p).join(", ") +
      (folderNames.length > 8 ? " … (" + folderNames.length + " folders)" : "");
    const facts = element("dl", "", "effects");
    for (const [name, value] of [
      ["Profile", s.profile + " · " + s.target + " LUFS"],
      ["Tags", s.mode + " · " + s.clipping + " clipping · " + s.formats.join(" ")],
      ["Scope", source ? "Restore verified changes" : checkedTracks.size ? "Checked tracks only" :
        "Selected folders · " + folderReview],
      ["Files", plan.count + " reviewed · up to " + plan.candidates + " candidates"]
    ]) facts.append(element("dt", name), element("dd", value));
    const remove = operation === "Remove";
    const label = remove ? "Remove gain" : operation === "Apply" ? "Apply gain" :
      operation === "Analyze and Apply" ? "Analyze & Apply" : operation;
    if (!await ask({title: label + "?", action: label, danger: remove, check: remove,
      kind: remove ? "remove" : source ? "restore" : "apply",
      body: [facts, action, textList(targets.map(path => path || "Entire library")),
        "Only complete selected albums can change album tags. Files can fail individually.",
        "Back up your music first. Rollback is not a backup."]})) return;
    if (!source && (contextVersion !== version || latest.id !== reviewedJob)) throw new Error("Selection changed. Review again.");
    await api("tag-jobs", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({token: plan.token, confirmed: true})});
    checkedTracks.clear();
    invalidateContext();
    syncSelection();
    update(await api("jobs/latest"));
  } catch (error) {
    if (analysisId) invalidateContext();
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
      event.state !== "verified" && event.detail, event.blocked && "Rollback blocked",
      outstanding && event.newer && "Restore newer first"] :
      [scan.reused ? "Reused" : scan.state, scan.reason, scan.deferred, scan.excluded && "Excluded",
       scan.album_deferred && "Album tags deferred"];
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
    all.checked = eligible.length > 0 && eligible.every(row => !restoreSkipped.has(key(row.path)));
  };
  const columns = [
    {title: "", width: 36, headerSort: false, titleFormatter: () => all, formatter: cell => {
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
    {title: "File", field: "path", formatter: cell => element("span", "/" + cell.getValue()), tooltip: true, widthGrow: 3, minWidth: 180},
    {title: "Status", field: "status", formatter: "plaintext", tooltip: true, widthGrow: 1, minWidth: 110}
  ];
  if (rows.some(row => row.lufs != null)) columns.push({title: "LUFS", field: "lufs", sorter: "number", width: 80});
  if (hasTags) {
    for (const [scope, title] of [["track", "Track gain (dB)"], ["album", "Album gain (dB)"]]) {
      columns.push({title, field: scope + "Difference", sorter: "number", minWidth: 210, widthGrow: 1,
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

async function showHistoryJob() {
  const detail = byId("history-detail");
  historyTable?.destroy();
  historyTable = null;
  const job = historyJobs.find(job => job.id === historySelected);
  if (!job) return detail.replaceChildren();
  const s = job.snapshot;

  const summary = panel("#" + job.id + " · " + s.operation);
  const meta = element("p", "", "text-secondary");
  meta.append(jobStatus(job.state), " · " + [job.local_start.replace("T", " "), jobDuration(job)].join(" · "));
  const counts = element("dl", "", "history-counts");
  counts.append(...metrics([
    ["processed", "Processed"], ["new", "New"], ["measured", "Measured"], ["reused", "Reused"],
    ["risk", "Tracks at risk"], ["album_risk", "Albums at risk"], ["limited", "Limited"],
    ["excluded", "Excluded"], ["analysis_skipped", "Analysis skips"], ["analysis_deferred", "Analysis deferrals"],
    ["verified", "Verified"], ["unchanged", "Unchanged"], ["skipped", "Skipped"],
    ["deferred", "Deferred"], ["removed", "Catalog removals"], ["error", "Errors"]
  ].filter(([key]) => job[key] || key === "processed").map(([key, label]) =>
    [label, job[key] + (key === "processed" && job.total != null ? "/" + job.total : "")])));
  summary.append(meta, counts, element("div", job.activity ?? "", job.error ? "text-danger" : "text-secondary"));

  const settingsUsed = panel("Settings used");
  const rows = element("dl", "", "history-settings");
  for (const [name, value] of [
    ["Profile", s.profile], ["Target", s.target + " LUFS"], ["Mode", s.mode], ["Clipping", s.clipping],
    ["Formats", s.formats?.join(" ")], ["Engine", s.engine], ["Threads", s.workers],
    ["Full scan", s.full && "Yes"], ["Selected tracks", s.track_count],
    ["Folders", s.scope.map(p => p || "Entire library").join(", ")],
    ["Automation", s.automation && s.operation !== "Restore" && "#" + s.automation],
    ["Restores job", s.source && "#" + s.source], ["Library", job.library]
  ]) if (value) rows.append(element("dt", name), element("dd", value));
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
  detail.replaceChildren(summary, settingsUsed, filesPanel);
  try {
    const {analysis, tags} = await api("history/" + job.id);
    if (!files.isConnected) return;
    const rows = historyRows(job, analysis, tags);
    const eligible = rows.filter(row => row.eligible).map(row => row.path);
    const checked = () => eligible.filter(path => !restoreSkipped.has(job.id + "/" + path));
    const host = element("div", "");
    host.id = "history-table";
    files.replaceChildren(host);

    const restore = panel("Restore");
    const button = element("button", "Restore");
    button.type = "button";
    button.id = "restore-all";
    button.onclick = () => tagAction("Restore", checked(), job.id);
    const count = element("span", "", "text-secondary");
    const actions = element("div", "", "d-flex flex-wrap align-items-center gap-3");
    actions.append(button, count);
    restore.append(actions);
    if (!eligible.length) restore.append(element("div", tags.length ? "No changes from this job can be restored."
      : "This job wrote no tags, so there is nothing to restore.", "text-secondary mt-2"));
    detail.append(restore);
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
