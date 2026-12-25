"use strict";

const form = document.querySelector("form");
const username = document.querySelector("#username");
const password = document.querySelector("#password");
const button = form.querySelector("button");
const notice = document.querySelector("#login-status");

function show(text, kind = "error") {
  notice.className = kind;
  notice.textContent = text;
}

fetch("/api/login").then(response => response.json()).then(({configured}) => {
  if (configured) return;
  username.disabled = password.disabled = button.disabled = true;
  show("No password is set. Set your own LOGIN_PASSWORD in the compose file and recreate the container.", "warning");
}).catch(() => show("Gainflow is not responding. Reload to retry."));

form.onsubmit = async event => {
  event.preventDefault();
  button.disabled = true;
  show("");
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({username: username.value, password: password.value})
    });
    if (response.ok) {
      location.replace("/" + location.hash);
      return;
    }
    show(response.status === 401 ? "Wrong username or password." : "Sign in failed. Try again.");
    password.select();
  } catch {
    show("Gainflow is not responding. Try again.");
  }
  button.disabled = false;
};
