const form = document.querySelector("#settings form");
const theme = document.querySelector("#theme");
const button = form.querySelector("button");
const message = form.querySelector("[role=status]");
const engine = document.querySelector("#engine");
const workers = document.querySelector("#workers");
const globalFormats = document.querySelector("#global-formats");
const themeToggle = document.querySelector("#theme-toggle");

function showTheme(value) {
  theme.value = document.documentElement.dataset.bsTheme = value;
  themeToggle.firstElementChild.textContent = value === "dark" ? "Light mode" : "Dark mode";
  chart?.update();
  gainChart?.update();
}

themeToggle.onclick = async () => {
  const next = document.documentElement.dataset.bsTheme === "dark" ? "light" : "dark";
  themeToggle.disabled = button.disabled = true;
  try {
    showTheme((await settings({
      method: "PUT",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({theme: next})
    })).theme);
  } catch {
    document.querySelector("#notice").textContent = "Could not change the theme. Try again.";
  } finally {
    themeToggle.disabled = button.disabled = false;
  }
};

async function settings(options) {
  const response = await fetch("/api/settings", options);
  if (!response.ok) throw new Error(response.statusText);
  return response.json();
}

settings().then(data => {
  engine.textContent = data.engine;
  showTheme(data.theme);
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
  button.disabled = theme.disabled = workers.disabled = themeToggle.disabled = false;
}).catch(() => {
  engine.textContent = "Status unavailable";
  message.textContent = "Could not load settings. Reload to retry.";
});

theme.onchange = () => { message.textContent = ""; };
form.onsubmit = async event => {
  event.preventDefault();
  const formats = Array.from(globalFormats.querySelectorAll(":checked"), input => input.value);
  if (!formats.length) {
    message.textContent = "Enable at least one format.";
    return;
  }
  button.disabled = theme.disabled = workers.disabled = globalFormats.parentElement.disabled = true;
  message.textContent = "Saving…";
  try {
    const saved = await settings({
      method: "PUT",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({theme: theme.value, workers: workers.valueAsNumber, formats})
    });
    showTheme(saved.theme);
    invalidateContext();
    controls();
    message.textContent = "Settings saved.";
  } catch {
    message.textContent = "Save failed. Try again.";
  } finally {
    button.disabled = theme.disabled = workers.disabled = globalFormats.parentElement.disabled = false;
  }
};
