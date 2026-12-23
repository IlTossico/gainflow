"use strict";

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
let editingSchedule = null;
let scheduleLibrary;
let scheduleFolders = [];
let scheduleRefresh;
let scheduleRequest = 0;

function showScope(paths) {
  scheduleFolders = paths;
  byId("schedule-scope").textContent = paths.map(p => "/" + p).join(" · ") || "No folders selected";
}

function showDays(day) {
  const frequency = byId("frequency").value;
  const select = byId("schedule-day");
  select.parentElement.hidden = frequency === "daily";
  const values = frequency === "weekly" ? weekdays : Array.from({length: 31}, (_, i) => i + 1);
  select.replaceChildren(...values.map((name, i) => new Option(name, i + 1)));
  select.value = day || 1;
}

function editSchedule(row) {
  editingSchedule = row?.id ?? null;
  byId("schedule-title").textContent = row ? "Edit automation #" + row.id : "New automation";
  showScope(row?.folders ?? selected());
  byId("schedule-profile").value = row?.profile_id ?? selectedProfile()?.id ?? byId("schedule-profile").options[0]?.value;
  byId("frequency").value = row?.frequency ?? "daily";
  showDays(row?.day);
  byId("schedule-time").value = row?.time ?? "";
  byId("schedule-enabled").checked = row?.enabled ?? true;
  byId("schedule-write").checked = row?.write ?? false;
}

async function changeSchedule(id, body) {
  const status = byId("schedule-status");
  try {
    await api("automations" + (id ? "/" + id : ""), {
      method: !body ? "DELETE" : id ? "PUT" : "POST",
      headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)
    });
    status.textContent = body ? "Automation saved." : "Automation deleted.";
    if (editingSchedule === id) editSchedule();
    await loadSchedules();
  } catch (error) {
    status.textContent = error.message;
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
    if (scheduleLibrary !== data.library) {
      scheduleLibrary = data.library;
      editSchedule();
    }
    byId("zone").textContent = data.timezone
      ? "Server time · " + data.timezone + " · " + data.local.replace("T", " ")
      : "Scheduling unavailable. Check the server time zone.";
    byId("schedules").replaceChildren(...data.schedules.map(row => {
      const card = element("div", "", "card card-body text-break");
      const day = row.frequency === "weekly" ? weekdays[row.day - 1] : row.day;
      const name = profiles.find(p => p.id === row.profile_id)?.name;
      const next = !row.current ? "Library replaced · create a new automation" : !row.enabled
        ? "Disabled" : row.next ? "Next · " + row.next.replace("T", " ") : "Unavailable";
      card.append(element("strong", ["#" + row.id, name, row.frequency, day, row.time,
        row.write ? "Analyze and Apply" : "Analyze only"].filter(Boolean).join(" · ")),
        element("div", row.folders.map(p => "/" + p).join(" · ")), element("div", next));
      const actions = element("div", "", "d-flex gap-2 mt-2");
      if (row.current) {
        const edit = element("button", "Edit", "btn btn-sm");
        edit.onclick = () => { editSchedule(row); profile.focus(); };
        actions.append(edit);
      }
      const remove = element("button", "Delete", "btn btn-sm");
      remove.onclick = () => {
        if (confirm("Delete automation #" + row.id + "?")) changeSchedule(row.id);
      };
      actions.append(remove);
      card.append(actions);
      return card;
    }));
  } catch (error) {
    byId("schedule-status").textContent = error.message;
  }
  scheduleRefresh = setTimeout(() => {
    if (!byId("automations").hidden) loadSchedules();
  }, 30000);
}

async function loadScheduleEvents() {
  const list = byId("schedule-events");
  try {
    const events = await api("automations/events");
    list.replaceChildren(...events.map(e => element("div",
      e.occurred.replace("T", " ") + " · #" + e.automation + " · " + e.message)));
    if (!events.length) list.textContent = "No automation events.";
  } catch (error) {
    list.textContent = error.message;
  }
}

document.getElementById("frequency").onchange = () => showDays();
document.getElementById("use-folders").onclick = () => showScope(selected());
document.getElementById("schedule-new").onclick = () => editSchedule();
document.getElementById("schedule-form").onsubmit = event => {
  event.preventDefault();
  if (!scheduleFolders.length) {
    byId("schedule-status").textContent = "Select folders in Library first.";
    return;
  }
  const frequency = byId("frequency").value;
  const profile = byId("schedule-profile");
  const body = {
    library: scheduleLibrary, folders: scheduleFolders, profile_id: Number(profile.value),
    enabled: byId("schedule-enabled").checked, write: byId("schedule-write").checked,
    frequency, day: frequency === "daily" ? null : Number(byId("schedule-day").value),
    time: byId("schedule-time").value
  };
  if (body.enabled && body.write && !confirm("Allow recurring ReplayGain writes with " +
      profile.selectedOptions[0].text + " (including future profile edits) in these folders and subfolders?\n" +
      scheduleFolders.map(p => "/" + p).join("\n"))) return;
  changeSchedule(editingSchedule, body);
};
