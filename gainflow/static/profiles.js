"use strict";

let savedProfiles = [];
let supportedFormats = [];

function selectedProfile() {
  return savedProfiles.find(p => p.id === Number(byId("profile").value));
}

let editingId = null;
let savedDraft = "";
let copiedDraft = false;

function readEditor() {
  return {
    name: byId("profile-name").value.trim(),
    target: byId("target").valueAsNumber,
    track: byId("track-gain").checked,
    album: byId("album-gain").checked,
    clipping: byId("clipping").value,
    formats: Array.from(document.querySelectorAll("#formats input:checked"), box => box.value)
  };
}

function editorDirty() {
  return savedDraft !== "" && (copiedDraft || JSON.stringify(readEditor()) !== savedDraft);
}

async function canDiscard() {
  return !editorDirty() || ask({title: "Discard unsaved profile changes?", action: "Discard", kind: "delete", danger: true});
}

function updateSave() {
  byId("save-profile").disabled = !editorDirty();
}

function listProfiles() {
  byId("profile-list").replaceChildren(...savedProfiles.map(p => {
    const button = element("button", "");
    button.type = "button";
    if (p.id === editingId) button.setAttribute("aria-current", "true");
    button.append(element("strong", p.name), element("span",
      [p.target + " LUFS", [p.track && "Track", p.album && "Album"].filter(Boolean).join(" + "),
       p.clipping + " clipping"].join(" · ")));
    button.onclick = async () => {
      if (p.id !== editingId && await canDiscard()) showEditor(p);
    };
    const item = element("li", "");
    item.append(button);
    return item;
  }));
}

function showEditor(profile, copy = false) {
  const draft = !profile || copy;
  editingId = draft ? null : profile.id;
  copiedDraft = copy;
  byId("copy-profile").disabled = byId("delete-profile").disabled = draft;
  byId("profile-name").value = copy ? profile.name.slice(0, 75) + " copy" : profile?.name ?? "";
  byId("target").value = profile?.target ?? -18;
  byId("track-gain").checked = profile?.track ?? true;
  byId("album-gain").checked = profile?.album ?? true;
  byId("clipping").value = profile?.clipping ?? "prevent";
  byId("formats").replaceChildren(...supportedFormats.map(ext => {
    const label = element("label", "");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = ext;
    box.checked = !profile || profile.formats.includes(ext);
    label.append(box, " " + ext.slice(1).toUpperCase());
    return label;
  }));
  say(byId("profile-status"), draft ? "Unsaved profile" : "");
  savedDraft = JSON.stringify(readEditor());
  updateSave();
  listProfiles();
}

// The Library selection is independent from the profile open in the editor.
function selectProfile(id) {
  byId("profile").value = id || "";
  const p = selectedProfile();
  byId("profile-summary").textContent = p
    ? [p.target + " LUFS", p.track && "Track", p.album && "Album", p.clipping + " clipping",
       p.formats.length + " formats"].filter(Boolean).join(" · ")
    : "Create a profile to scan.";
  byId("profile-summary").title = byId("profile-summary").textContent;
  invalidateContext();
  controls();
}

async function loadProfiles(changedId) {
  const active = selectedProfile()?.id;
  const data = await api("profiles");
  savedProfiles = data.profiles;
  supportedFormats = data.formats;
  const select = byId("profile");
  select.replaceChildren(...savedProfiles.map(p => new Option(p.name, p.id)));
  select.disabled = !savedProfiles.length;
  const kept = savedProfiles.some(p => p.id === active);
  if (kept) select.value = active;
  if (!kept || active === changedId) selectProfile(kept ? active : savedProfiles[0]?.id);
}

function initProfiles() {
  const status = byId("profile-status");
  const form = byId("profile-form");
  byId("profile").onchange = e => selectProfile(e.target.value);
  form.oninput = updateSave;
  byId("new-profile").onclick = async () => { if (await canDiscard()) showEditor(); };
  byId("copy-profile").onclick = async () => {
    const p = savedProfiles.find(p => p.id === editingId);
    if (p && await canDiscard()) showEditor(p, true);
  };
  document.querySelector('#library a[href="#profiles"]').addEventListener("click", () => {
    const p = selectedProfile();
    if (p && !editorDirty()) showEditor(p);
  });
  window.addEventListener("beforeunload", event => { if (editorDirty()) event.preventDefault(); });
  form.onsubmit = async event => {
    event.preventDefault();
    const id = editingId;
    const body = readEditor();
    if (!body.name || !body.formats.length || !(body.track || body.album)) {
      say(status, "Enter a name, choose a gain mode and enable at least one format.", "error");
      return;
    }
    byId("save-profile").disabled = true;
    try {
      const result = await api(id ? "profiles/" + id : "profiles", {
        method: id ? "PUT" : "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify(body)
      });
      await loadProfiles(result.id);
      showEditor(savedProfiles.find(p => p.id === result.id));
      say(status, "Profile saved.", "ok");
    } catch (error) {
      say(status, error.message, "error");
      updateSave();
    }
  };
  byId("delete-profile").onclick = async () => {
    const p = savedProfiles.find(p => p.id === editingId);
    if (!p || !await ask({title: "Delete “" + p.name + "”?", action: "Delete profile", kind: "delete", danger: true,
      body: "Historical jobs keep their settings."})) return;
    try {
      await api("profiles/" + p.id, {method: "DELETE"});
      await loadProfiles(p.id);
      showEditor(selectedProfile());
      say(status, "Profile deleted.", "ok");
    } catch (error) {
      say(status, error.message, "error");
    }
  };
  loadProfiles().then(() => showEditor(selectedProfile()))
    .catch(error => { byId("notice").textContent = error.message; });
}
