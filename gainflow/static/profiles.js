"use strict";

let savedProfiles = [];
let supportedFormats = [];

function selectedProfile() {
  return savedProfiles.find(p => p.id === Number(byId("profile").value));
}

function showEditor(profile, copy = false) {
  const draft = !profile || copy;
  byId("edit-profile").value = draft ? "" : profile.id;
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
  byId("profile-status").textContent = draft ? "Unsaved profile" : "";
}

function selectProfile(id) {
  byId("profile").value = id || "";
  const p = selectedProfile();
  byId("profile-summary").textContent = p
    ? [p.target + " LUFS", p.track && "Track", p.album && "Album", p.clipping + " clipping",
       p.formats.length + " formats"].filter(Boolean).join(" · ")
    : "Create a profile to scan.";
  byId("profile-summary").title = byId("profile-summary").textContent;
  showEditor(p);
  invalidateContext();
  controls();
}

async function loadProfiles(id) {
  const data = await api("profiles");
  savedProfiles = data.profiles;
  supportedFormats = data.formats;
  for (const key of ["profile", "edit-profile"]) {
    const select = byId(key);
    select.replaceChildren(...savedProfiles.map(p => new Option(p.name, p.id)));
    select.disabled = !savedProfiles.length;
  }
  byId("edit-profile").add(new Option("New profile", ""));
  selectProfile(id ?? savedProfiles[0]?.id);
}

function initProfiles() {
  const status = byId("profile-status");
  byId("profile").onchange = e => selectProfile(e.target.value);
  byId("edit-profile").onchange = e => {
    if (e.target.value) selectProfile(e.target.value);
    else showEditor();
  };
  byId("new-profile").onclick = () => showEditor();
  byId("copy-profile").onclick = () => showEditor(selectedProfile(), true);
  byId("profile-form").onsubmit = async event => {
    event.preventDefault();
    const id = byId("edit-profile").value;
    const body = {
      name: byId("profile-name").value.trim(),
      target: byId("target").valueAsNumber,
      track: byId("track-gain").checked,
      album: byId("album-gain").checked,
      clipping: byId("clipping").value,
      formats: Array.from(document.querySelectorAll("#formats input:checked"), box => box.value)
    };
    if (!body.name || !body.formats.length || !(body.track || body.album)) {
      status.textContent = "Enter a name, choose a gain mode and enable at least one format.";
      return;
    }
    const save = event.submitter || byId("profile-form").querySelector("button");
    save.disabled = true;
    try {
      const result = await api(id ? "profiles/" + id : "profiles", {
        method: id ? "PUT" : "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify(body)
      });
      await loadProfiles(result.id);
      status.textContent = "Profile saved and selected. Review calculated gains in Library.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      save.disabled = false;
    }
  };
  byId("delete-profile").onclick = async () => {
    const p = selectedProfile();
    if (!p || !confirm("Delete “" + p.name + "”? Historical jobs keep their settings.")) return;
    try {
      await api("profiles/" + p.id, {method: "DELETE"});
      await loadProfiles();
      status.textContent = "Profile deleted.";
    } catch (error) {
      status.textContent = error.message;
    }
  };
  loadProfiles().catch(error => { byId("notice").textContent = error.message; });
}
