const $ = (id) => document.getElementById(id);
const apiKeyInput = $("apiKey");
const connectButton = $("connectButton");
const runButton = $("runButton");
const taskForm = $("taskForm");
const taskInput = $("taskInput");
const resultPanel = $("resultPanel");
const resultText = $("resultText");
const connectionState = $("connectionState");
let connected = false;

function updateConnection(message) {
  connectionState.textContent = message || (connected ? "Connected to Zero Agent." : "Not connected");
  connectionState.classList.toggle("connected", connected);
  $("connectCard").hidden = connected;
  $("workspace").hidden = !connected;
  runButton.disabled = !connected;
}

async function connectWithKey(key) {
  connectionState.textContent = "Verifying API key…";
  connectButton.disabled = true;
  connectButton.textContent = "Checking…";
  try {
    const response = await fetch("/api/session", {
      method: "POST",
      headers: { "Authorization": "Bearer " + key }
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.authenticated !== true) {
      throw new Error(payload.error || "Authentication failed (" + response.status + ")");
    }
    sessionStorage.setItem("zero_agent_api_key", key);
    connected = true;
    apiKeyInput.value = "";
    updateConnection("Connected successfully. Your agent is ready.");
  } catch (error) {
    sessionStorage.removeItem("zero_agent_api_key");
    connected = false;
    updateConnection(error.message === "Unauthorized" ? "Invalid API key. Check it and try again." : error.message);
  } finally {
    connectButton.disabled = false;
    connectButton.textContent = "Connect";
  }
}

connectButton.addEventListener("click", () => {
  const key = apiKeyInput.value.trim();
  if (!key) {
    connectionState.textContent = "Paste your API key first.";
    return;
  }
  connectWithKey(key);
});

$("disconnectButton").addEventListener("click", () => {
  sessionStorage.removeItem("zero_agent_api_key");
  connected = false;
  updateConnection("Disconnected. Your key was cleared from this session.");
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
    let display;
    if (typeof payload.result === "string") {
      display = payload.result;
    } else if (payload.action === "calculator") {
      display = `${payload.input} = ${payload.result}`;
    } else if (payload.action === "datetime" && payload.result) {
      display = `${payload.result.utc}\n${payload.result.iso}`;
    } else {
      display = JSON.stringify(payload.result ?? payload, null, 2);
    }
    resultText.textContent = display;
  } catch (error) {
    resultText.textContent = `Could not complete the request: ${error.message}`;
    if (/unauthorized/i.test(error.message)) {
      sessionStorage.removeItem("zero_agent_api_key");
      connected = false;
      updateConnection("Session expired or invalid key. Please reconnect.");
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
const savedKey = sessionStorage.getItem("zero_agent_api_key");
if (savedKey) {
  connectWithKey(savedKey);
} else {
  updateConnection();
}