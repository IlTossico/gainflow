"use strict";

const checkedTracks = new Set();

function tagControls() {
  const busy = pending || latest.state === "running" || !latest.library;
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

async function loadHistory() {
  loadScheduleEvents();
  const list = byId("operations");
  try {
    const jobs = await api("tag-history");
    list.replaceChildren();
    if (!jobs.length) list.textContent = "No tag operations yet.";
    for (const job of jobs) {
      const s = job.snapshot;
      const card = element("details", "", "card card-body");
      const date = new Date(job.started * 1000).toLocaleString();
      const duration = job.ended ? Math.round(job.ended - job.started) + " s" : "In progress";
      card.append(element("summary", "#" + job.id + " · " + s.operation + " · " + job.state +
        " · " + date + " · " + duration + (job.active ? "" : " · Previous library")));
      const body = element("div", "", "mt-3");
      card.append(body);
      card.ontoggle = async () => {
        if (!card.open) return;
        body.replaceChildren(element("p", [s.profile, s.target + " LUFS", s.mode, s.clipping,
          s.source && "From #" + s.source, s.scope.map(p => p || "Entire library").join(", ")].filter(Boolean).join(" · ")));
        try {
          const events = await api("tag-history/" + job.id);
          const choices = [];
          for (const event of events) {
            const line = element("label", "", "d-block py-1");
            if (job.active && event.state === "verified" && !event.blocked && !event.undone && !event.restores) {
              const input = document.createElement("input");
              input.type = "checkbox";
              input.value = event.path;
              choices.push(input);
              line.append(input, " ");
            }
            const fields = event.intent?.fields.map(k => k.replace("replaygain_", "")).join(", ");
            line.append([event.path, event.state, fields, event.detail,
              event.undone && "Restored by #" + event.undone, event.blocked && "Rollback blocked"]
              .filter(Boolean).join(" · "));
            body.append(line);
          }
          if (!events.length) body.append(element("p", job.activity));
          if (choices.length) {
            const all = element("button", "Restore all outstanding", "btn mt-2 me-2");
            const some = element("button", "Restore checked", "btn mt-2");
            all.onclick = () => tagAction("Restore", choices.map(c => c.value), job.id);
            some.onclick = () => tagAction("Restore", choices.filter(c => c.checked).map(c => c.value), job.id);
            body.append(all, some);
            tagControls();
          }
        } catch (error) {
          body.append(element("p", error.message, "text-danger"));
        }
      };
      list.append(card);
    }
  } catch (error) {
    list.textContent = error.message;
  }
}

function initTagActions() {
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
