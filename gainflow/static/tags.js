"use strict";

const checkedTracks = new Set();
let historyHead = null;
let historyRequest = 0;

function tagControls() {
  const busy = pending || latest.state === "running" || !latest.library;
  byId("delete-history").disabled = busy || !historyHead;
  byId("selection-count").textContent = checkedTracks.size + " checked";
  byId("combined").disabled = byId("analyze").disabled;
  byId("apply").disabled = byId("remove").disabled = busy || !checkedTracks.size || !selectedProfile();
  byId("dashboard-apply").disabled = byId("apply").disabled;
  byId("dashboard-apply").textContent = "Apply selected (" + checkedTracks.size + ") · " +
    (selectedProfile()?.name ?? "Select a profile in Library");
  for (const button of document.querySelectorAll("#operations button")) button.disabled = busy;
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
    clearPreview();
    tagControls();
  };
  return input;
}

async function tagAction(operation, paths, source) {
  if (pending || latest.state === "running" || !paths.length) return;
  pending = true;
  controls();
  const notice = byId("notice");
  notice.textContent = "";
  try {
    const plan = await api("tag-plan", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({operation, paths, source, library: latest.library,
        profile_id: source ? undefined : selectedProfile().id})});
    const s = plan.snapshot;
    const scope = s.scope.slice(0, 8).map(path => path || "Entire library");
    if (s.scope.length > 8) scope.push("… and " + (s.scope.length - 8) + " more");
    const action = operation === "Remove" ? "Remove gain and peak fields for enabled modes." :
      source ? "Restore saved fields from job #" + source + "." :
      "Add missing gain and peak fields and overwrite conflicting values.";
    const review = [operation + " · " + s.profile + " · " + s.target + " LUFS",
      s.mode + " · " + s.clipping + " clipping · " + s.formats.join(" "),
      action, ...scope, plan.count + " files reviewed · up to " + plan.candidates + " candidates",
      "Only complete selected albums can change album tags. Files can fail individually.",
      "Back up your music first. Rollback is not a backup. Continue?"];
    if (!confirm(review.join("\n"))) return;
    await api("tag-jobs", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({token: plan.token, confirmed: true})});
    checkedTracks.clear();
    clearPreview();
    render();
    update(await api("jobs/latest"));
  } catch (error) {
    notice.textContent = error.message;
  } finally {
    pending = false;
    controls();
  }
}

function historyCard(job) {
  const s = job.snapshot;
  const card = element("details", "", "card card-body");
  const duration = job.ended ? (job.state === "interrupted" ? "Last checkpoint at " : "") +
    Math.max(0, job.ended - job.started).toFixed(1) + " s"
    : job.state === "running" ? "In progress" : "Duration unknown";
  card.append(element("summary", ["#" + job.id, s.operation, job.state, s.profile,
    job.local_start.replace("T", " "), duration, !job.active && "Previous library"].filter(Boolean).join(" · ")));
  const body = element("div", "", "mt-3");
  card.append(body);
  card.ontoggle = async () => {
    if (!card.open) return;
    const counts = [
      ["processed", "processed"], ["new", "new"], ["measured", "measured"], ["reused", "reused"],
      ["risk", "tracks at risk"], ["album_risk", "albums at risk"], ["limited", "limited"],
      ["excluded", "excluded"], ["analysis_skipped", "analysis skips"], ["analysis_deferred", "analysis deferrals"],
      ["verified", "verified"], ["unchanged", "unchanged"], ["skipped", "skipped"],
      ["deferred", "deferred"], ["removed", "catalog removals"], ["error", "errors"]
    ].filter(([key]) => job[key] != null).map(([key, label]) =>
      job[key] + (key === "processed" && job.total != null ? "/" + job.total : "") + " " + label);
    body.replaceChildren(
      element("p", [s.target + " LUFS", s.mode, s.clipping, s.engine, s.workers && s.workers + " thread(s)",
        s.formats?.join(" "), s.full && "Full scan", s.automation && s.operation !== "Restore" && "Automation #" + s.automation,
        s.source && "From #" + s.source].filter(Boolean).join(" · ")),
      element("p", "Library " + job.library + " · " + s.scope.map(p => p || "Entire library").join(", ")),
      element("p", counts.join(" · "), "font-monospace"),
      element("p", job.activity, job.error ? "text-danger" : ""));
    const files = element("div", "Loading outcomes…");
    body.append(files);
    try {
      const {analysis, tags} = await api("history/" + job.id);
      files.replaceChildren();
      if (analysis.length) {
        const scan = element("details", "", "mb-2");
        scan.append(element("summary", "Analysis · " + analysis.length + " files"));
        for (const row of analysis) {
          scan.append(element("div", [row.path, row.reused ? "Reused" : row.state,
            row.lufs != null && row.lufs + " LUFS", row.reason, row.deferred, row.excluded && "Excluded",
            row.album_deferred && "Album tags deferred"].filter(Boolean).join(" · "),
            row.state === "error" ? "text-danger" : ""));
        }
        files.append(scan);
      }
      const choices = [];
      for (const event of tags) {
        const line = element("label", "", "d-block py-1");
        const outstanding = event.state === "verified" && !event.undone && !event.restores;
        if (job.active && outstanding && !event.blocked && !event.newer) {
          const input = document.createElement("input");
          input.type = "checkbox";
          input.value = event.path;
          choices.push(input);
          line.append(input, " ");
        }
        const fields = event.intent?.fields.map(k => k.replace("replaygain_", "")).join(", ");
        line.append([event.path, event.state, fields, event.detail,
          event.undone && "Restored by #" + event.undone, event.blocked && "Rollback blocked",
          outstanding && event.newer && "Restore the newer change first"].filter(Boolean).join(" · "));
        if (["error", "uncertain"].includes(event.state)) line.classList.add("text-danger");
        files.append(line);
      }
      if (choices.length) {
        const all = element("button", "Restore all eligible", "btn mt-2 me-2");
        const some = element("button", "Restore checked", "btn mt-2");
        all.onclick = () => tagAction("Restore", choices.map(c => c.value), job.id);
        some.onclick = () => tagAction("Restore", choices.filter(c => c.checked).map(c => c.value), job.id);
        files.append(all, some);
        tagControls();
      }
    } catch (error) {
      files.replaceChildren(element("p", error.message, "text-danger"));
    }
  };
  return card;
}

async function loadHistory() {
  const id = ++historyRequest;
  const list = byId("operations");
  historyHead = null;
  tagControls();
  try {
    const {jobs, events} = await api("history");
    if (id !== historyRequest) return;
    if (jobs.length || events.length) {
      historyHead = {last_job: jobs[0]?.id ?? null, last_event: events[0]?.id ?? null};
    }
    loadScheduleEvents(events);
    list.replaceChildren(...jobs.map(historyCard));
    if (!jobs.length) list.textContent = "No jobs yet.";
    tagControls();
  } catch (error) {
    if (id === historyRequest) list.textContent = error.message;
  }
}

async function deleteHistory() {
  if (!historyHead || !confirm("Permanently delete ALL job history and automation events across all libraries? This removes rollback records. You will no longer be able to restore past tag changes. Music and current analysis will stay unchanged.")) return;
  const status = byId("history-status");
  byId("delete-history").disabled = true;
  try {
    await api("history", {method: "DELETE", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({...historyHead, confirm_rollback_loss: true})});
    status.textContent = "History and rollback records deleted.";
    update(await api("jobs/latest"));
  } catch (error) {
    status.textContent = error.message;
    loadHistory();
  }
}

function initTagActions() {
  byId("refresh-history").onclick = loadHistory;
  byId("delete-history").onclick = deleteHistory;
  byId("combined").onclick = () => tagAction("Analyze and Apply", selected());
  byId("apply").onclick = () => tagAction("Apply", [...checkedTracks]);
  byId("dashboard-apply").onclick = byId("apply").onclick;
  byId("remove").onclick = () => tagAction("Remove", [...checkedTracks]);
  byId("select-results").onclick = () => {
    for (const row of activeResults()) checkedTracks.add(row.path);
    clearPreview();
    render();
  };
  byId("clear-results").onclick = () => {
    checkedTracks.clear();
    clearPreview();
    render();
  };
}
