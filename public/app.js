const $ = (id) => document.getElementById(id);
const apiKeyInput = $("apiKey");
const connectButton = $("connectButton");
const runButton = $("runButton");
const taskForm = $("taskForm");
const taskInput = $("taskInput");
const resultPanel = $("resultPanel");
const resultText = $("resultText");
const connectionState = $("connectionState");
let connected = Boolean(sessionStorage.getItem("zero_agent_api_key"));

function updateConnection() {
  connectionState.textContent = connected ? "Key saved for this browser session." : "Not connected";
  connectionState.classList.toggle("connected", connected);
  runButton.disabled = !connected;
}
connectButton.addEventListener("click", () => {
  const key = apiKeyInput.value.trim();
  if (!key) {
    connectionState.textContent = "Paste your API key first.";
    return;
  }
  sessionStorage.setItem("zero_agent_api_key", key);
  apiKeyInput.value = "";
  connected = true;
  updateConnection();
});
$("toggleKey").addEventListener("click", () => {
  const showing = apiKeyInput.type === "text";
  apiKeyInput.type = showing ? "password" : "text";
  $("toggleKey").textContent = showing ? "SHOW" : "HIDE";
  $("toggleKey").setAttribute("aria-label", showing ? "Show API key" : "Hide API key");
});
taskForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = taskInput.value.trim();
  if (!message || !connected) return;
  const key = sessionStorage.getItem("zero_agent_api_key");
  runButton.disabled = true;
  runButton.querySelector("span").textContent = "Working…";
  resultPanel.hidden = false;
  resultText.textContent = "Sending your objective to Zero Agent…";
  try {
    const response = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
      body: JSON.stringify({ message })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || `Request failed (${response.status})`);
    const answer = payload.result;
    resultText.textContent = typeof answer === "string" ? answer : JSON.stringify(answer, null, 2);
  } catch (error) {
    resultText.textContent = `Could not complete the request: ${error.message}`;
    if (/unauthorized/i.test(error.message)) {
      sessionStorage.removeItem("zero_agent_api_key");
      connected = false;
      updateConnection();
    }
  } finally {
    runButton.disabled = !connected;
    runButton.querySelector("span").textContent = "Run objective";
  }
});

let installPrompt = null;
const installButton = $("installButton");
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});
installButton.addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  installButton.hidden = true;
});
window.addEventListener("appinstalled", () => {
  installButton.hidden = true;
  installPrompt = null;
});
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
updateConnection();