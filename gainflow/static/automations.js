"use strict";

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
let editingSchedule = null;
let scheduleLibrary;
let scheduleFolders = [];
let scheduleRows = [];
let scheduleProfiles = [];
let scheduleTree;
let scheduleRestoring = false;
let scheduleStale = false;
let scheduleDraft = "";
let scheduleRefresh;
let scheduleRequest = 0;

function setEnabled(on) {
  const button = byId("schedule-enabled");
  button.setAttribute("aria-pressed", String(on));
  button.textContent = on ? "Enabled" : "Disabled";
}

function showScope(paths) {
  scheduleFolders = paths;
  byId("schedule-scope").textContent = paths.map(p => "/" + p).join(" · ") || "No folders selected";
}

async function showTree(paths) {
  scheduleTree?.destroy();
  showScope(paths);
  scheduleRestoring = true;
  const tree = scheduleTree = createFolderTree("schedule-folders", "schedule-folder-status", () => {
    if (scheduleRestoring) return;
    showScope(tree.getSelectedNodes(true).map(node => decodeURIComponent(node.key.slice(1))));
    updateScheduleSave();
  });
  const key = path => "f" + encodeURIComponent(path);
  try {
    await tree.ready;
    await tree.findKey(key("")).setExpanded(true);
    for (const path of paths) {
      const parts = path ? path.split("/") : [];
      for (let i = 1; i < parts.length; i++) {
        await tree.findKey(key(parts.slice(0, i).join("/")))?.setExpanded(true);
      }
      if (tree !== scheduleTree) return;
      tree.findKey(key(path))?.setSelected(true);
    }
  } catch {
    // The tree reports loading errors; the saved folders stay listed below it.
  }
  if (tree === scheduleTree) scheduleRestoring = false;
}

function readSchedule() {
  const frequency = byId("frequency").value;
  return {
    library: scheduleLibrary, folders: scheduleFolders, profile_id: Number(byId("schedule-profile").value),
    enabled: byId("schedule-enabled").getAttribute("aria-pressed") === "true", write: byId("schedule-write").checked,
    frequency, day: frequency === "daily" ? null : Number(byId("schedule-day").value),
    time: byId("schedule-time").value
  };
}

function scheduleDirty() {
  return scheduleDraft !== "" && JSON.stringify(readSchedule()) !== scheduleDraft;
}

async function canLeaveSchedule() {
  return !scheduleDirty() || ask({title: "Discard unsaved automation changes?", action: "Discard", kind: "delete", danger: true});
}

function updateScheduleSave() {
  byId("schedule-save").disabled = scheduleStale || !scheduleDirty();
}

function showDays(day) {
  const frequency = byId("frequency").value;
  const select = byId("schedule-day");
  select.parentElement.hidden = frequency === "daily";
  const values = frequency === "weekly" ? weekdays : Array.from({length: 31}, (_, i) => i + 1);
  select.replaceChildren(...values.map((name, i) => new Option(name, i + 1)));
  select.value = day || 1;
}

function scheduleDay(row) {
  return row.frequency === "weekly" ? weekdays[row.day - 1] : row.day ? "day " + row.day : "";
}

function listSchedules() {
  byId("schedules").replaceChildren(...scheduleRows.map(row => {
    const button = element("button", "");
    button.type = "button";
    if (row.id === editingSchedule) button.setAttribute("aria-current", "true");
    const frequency = row.frequency[0].toUpperCase() + row.frequency.slice(1);
    const next = !row.current ? "Library replaced · create a new automation" : !row.enabled
      ? "Disabled" : row.next ? "Next · " + row.next.replace("T", " ") : "Unavailable";
    button.append(
      element("strong", "#" + row.id + " · " + (scheduleProfiles.find(p => p.id === row.profile_id)?.name ?? "")),
      element("span", [frequency, [scheduleDay(row), row.time].filter(Boolean).join(" ")].join(" · ")),
      element("span", row.folders.map(p => "/" + p).join(" · ")),
      element("span", next));
    if (row.write) button.append(element("span", "Writes tags", "writes-tags"));
    button.onclick = async () => {
      if (row.id !== editingSchedule && await canLeaveSchedule()) editSchedule(row);
    };
    const item = element("li", "");
    item.append(button);
    return item;
  }));
  if (!scheduleRows.length) byId("schedules").append(element("li", "No saved automations.", "empty"));
}

function editSchedule(row) {
  editingSchedule = row?.id ?? null;
  scheduleStale = !!row && !row.current;
  byId("schedule-title").textContent = row ? "Edit automation #" + row.id : "New automation";
  byId("schedule-delete").disabled = !row;
  byId("schedule-profile").value = row?.profile_id ?? selectedProfile()?.id ?? byId("schedule-profile").options[0]?.value;
  byId("frequency").value = row?.frequency ?? "daily";
  showDays(row?.day);
  byId("schedule-time").value = row?.time ?? "";
  setEnabled(row?.enabled ?? true);
  byId(row?.write ? "schedule-write" : "schedule-scan").checked = true;
  say(byId("schedule-status"), scheduleStale ? "Library replaced · create a new automation." : "");
  showTree(row?.folders ?? []);
  scheduleDraft = JSON.stringify(readSchedule());
  updateScheduleSave();
  listSchedules();
}

async function changeSchedule(id, body) {
  const status = byId("schedule-status");
  try {
    const result = await api("automations" + (id ? "/" + id : ""), {
      method: !body ? "DELETE" : id ? "PUT" : "POST",
      headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)
    });
    scheduleDraft = "";
    await loadSchedules();
    editSchedule(body ? scheduleRows.find(row => row.id === result.id) : undefined);
    say(status, body ? "Automation saved." : "Automation deleted.", "ok");
  } catch (error) {
    say(status, error.message, "error");
    updateScheduleSave();
  }
}

async function loadSchedules() {
  clearTimeout(scheduleRefresh);
  const request = ++scheduleRequest;
  try {
    const [data, {profiles}] = await Promise.all([api("automations"), api("profiles")]);
    if (request !== scheduleRequest) return;
    const profile = byId("schedule-profile");
    const previous = profile.value;
    if (profile.options.length !== profiles.length || profiles.some((p, i) =>
        profile.options[i].value !== String(p.id) || profile.options[i].text !== p.name)) {
      profile.replaceChildren(...profiles.map(p => new Option(p.name, p.id)));
    }
    if (previous) profile.value = previous;
    scheduleRows = data.schedules;
    scheduleProfiles = profiles;
    if (scheduleLibrary !== data.library) {
      scheduleLibrary = data.library;
      editSchedule();
    } else listSchedules();
    byId("zone").textContent = data.timezone
      ? "Server time · " + data.timezone + " · " + data.local.replace("T", " ")
      : "Scheduling unavailable. Check the server time zone.";
  } catch (error) {
    say(byId("schedule-status"), error.message, "error");
  }
  scheduleRefresh = setTimeout(() => {
    if (!byId("automations").hidden) loadSchedules();
  }, 30000);
}

function loadScheduleEvents(events) {
  const list = byId("schedule-events");
  list.replaceChildren(...events.map(e => element("div",
    e.occurred.replace("T", " ") + " · #" + e.automation + " · " + e.message)));
  if (!events.length) list.textContent = "No automation events.";
}

document.getElementById("frequency").onchange = () => showDays();
document.getElementById("schedule-form").oninput = updateScheduleSave;
document.getElementById("schedule-form").onchange = updateScheduleSave;
document.getElementById("schedule-enabled").onclick = event => {
  setEnabled(event.currentTarget.getAttribute("aria-pressed") !== "true");
  updateScheduleSave();
};
document.getElementById("schedule-new").onclick = async () => { if (await canLeaveSchedule()) editSchedule(); };
document.getElementById("schedule-delete").onclick = async () => {
  const id = editingSchedule;
  if (await ask({title: "Delete automation #" + id + "?", action: "Delete automation", kind: "delete", danger: true})) {
    changeSchedule(id);
  }
};
window.addEventListener("beforeunload", event => { if (scheduleDirty()) event.preventDefault(); });
document.getElementById("schedule-form").onsubmit = async event => {
  event.preventDefault();
  if (!scheduleFolders.length) {
    say(byId("schedule-status"), "Select at least one folder.", "error");
    return;
  }
  const body = readSchedule();
  const id = editingSchedule;
  if (body.enabled && body.write && !await ask({title: "Allow recurring ReplayGain writes?",
    action: "Save automation", kind: "save",
    body: ["Each run writes tags with " + byId("schedule-profile").selectedOptions[0].text +
      " (including future profile edits) in these folders and subfolders:",
      textList(body.folders.map(p => "/" + p))]})) return;
  byId("schedule-save").disabled = true;
  changeSchedule(id, body);
};
