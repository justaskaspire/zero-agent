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
const conversationHistory = [];
const MAX_HISTORY_MESSAGES = 10;

function renderConversation() {
  const log = $("conversationLog");
  log.replaceChildren();
  for (const item of conversationHistory) {
    const bubble = document.createElement("article");
    bubble.className = `chat-message ${item.role}`;
    const label = document.createElement("div");
    label.className = "chat-role";
    label.textContent = item.role === "user" ? "YOU" : "ZERO AGENT";
    const content = document.createElement("div");
    content.className = "chat-content";
    content.textContent = item.content;
    bubble.append(label, content);
    log.append(bubble);
  }
  log.scrollTop = log.scrollHeight;
}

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
taskInput.addEventListener("input", () => {
  taskInput.style.height = "auto";
  taskInput.style.height = Math.min(taskInput.scrollHeight, 160) + "px";
});
taskInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!runButton.disabled && taskInput.value.trim()) taskForm.requestSubmit();
  }
});
taskForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = taskInput.value.trim();
  if (!message || !connected) return;
  const key = sessionStorage.getItem("zero_agent_api_key");
  const historyForRequest = conversationHistory.slice(-MAX_HISTORY_MESSAGES);
  taskInput.value = "";
  taskInput.style.height = "auto";
  taskInput.focus();
  runButton.disabled = true;
  runButton.querySelector("span").textContent = "…";
  runButton.setAttribute("aria-label", "Working");
  resultPanel.hidden = false;
  resultText.textContent = "Sending your objective to Zero Agent…";
  try {
    const response = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
      body: JSON.stringify({ message, history: historyForRequest })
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
    conversationHistory.push({ role: "user", content: message }, { role: "assistant", content: display });
    if (conversationHistory.length > MAX_HISTORY_MESSAGES) {
      conversationHistory.splice(0, conversationHistory.length - MAX_HISTORY_MESSAGES);
      if (conversationHistory[0]?.role === "assistant") conversationHistory.shift();
    }
    renderConversation();
    resultText.textContent = "";
  } catch (error) {
    if (!taskInput.value) {
      taskInput.value = message;
      taskInput.dispatchEvent(new Event("input"));
    }
    resultText.textContent = `Could not complete the request: ${error.message}`;
    if (/unauthorized/i.test(error.message)) {
      sessionStorage.removeItem("zero_agent_api_key");
      connected = false;
      updateConnection("Session expired or invalid key. Please reconnect.");
    }
  } finally {
    runButton.disabled = !connected;
    runButton.querySelector("span").textContent = "↑";
    runButton.setAttribute("aria-label", "Send message");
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