const form = document.querySelector("#settings form");
const button = form.querySelector("button");
const message = form.querySelector("[role=status]");
const engine = document.querySelector("#engine");
const workers = document.querySelector("#workers");
const globalFormats = document.querySelector("#global-formats");
const themeToggle = document.querySelector("#theme-toggle");

function showTheme(value) {
  document.documentElement.dataset.bsTheme = value;
  themeToggle.firstElementChild.textContent = value === "dark" ? "Light mode" : "Dark mode";
  chart?.update();
  gainChart?.update();
}

themeToggle.onclick = async () => {
  const next = document.documentElement.dataset.bsTheme === "dark" ? "light" : "dark";
  themeToggle.disabled = true;
  try {
    showTheme((await settings({
      method: "PUT",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({theme: next})
    })).theme);
  } catch {
    document.querySelector("#notice").textContent = "Could not change the theme. Try again.";
  } finally {
    themeToggle.disabled = false;
  }
};

let savedSettings = "";

function readSettingsForm() {
  return {
    workers: workers.valueAsNumber,
    formats: Array.from(globalFormats.querySelectorAll(":checked"), input => input.value)
  };
}

function settingsDirty() {
  return savedSettings !== "" && JSON.stringify(readSettingsForm()) !== savedSettings;
}

function updateSettingsSave() {
  button.disabled = !settingsDirty();
}

async function settings(options) {
  const response = await fetch("/api/settings", options);
  if (!response.ok) throw new Error(response.statusText);
  return response.json();
}

settings().then(data => {
  engine.textContent = data.engine;
  if (data.music_changed) document.querySelector("#moved").showModal();
  showTheme(data.theme);
  const threads = Math.max(data.workers, Math.min(data.cpus, 32));
  workers.max = threads;
  document.querySelector("#thread-limit").textContent = threads;
  workers.value = data.workers;
  for (const ext of data.supported) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = ext;
    input.checked = data.formats.includes(ext);
    label.append(input, " " + ext.slice(1).toUpperCase());
    globalFormats.append(label);
  }
  savedSettings = JSON.stringify(readSettingsForm());
  workers.disabled = themeToggle.disabled = false;
}).catch(() => {
  engine.textContent = "Status unavailable";
  message.textContent = "Could not load settings. Reload to retry.";
});

form.oninput = () => {
  message.textContent = "";
  updateSettingsSave();
};
window.addEventListener("beforeunload", event => { if (settingsDirty()) event.preventDefault(); });
form.onsubmit = async event => {
  event.preventDefault();
  const draft = readSettingsForm();
  if (!draft.formats.length) {
    message.textContent = "Enable at least one format.";
    return;
  }
  button.disabled = themeToggle.disabled = workers.disabled = globalFormats.parentElement.disabled = true;
  message.textContent = "Saving…";
  try {
    const saved = await settings({
      method: "PUT",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({theme: document.documentElement.dataset.bsTheme, ...draft})
    });
    showTheme(saved.theme);
    savedSettings = JSON.stringify(draft);
    invalidateContext();
    controls();
    message.textContent = "Settings saved.";
  } catch {
    message.textContent = "Save failed. Try again.";
  } finally {
    themeToggle.disabled = workers.disabled = globalFormats.parentElement.disabled = false;
    updateSettingsSave();
  }
};
