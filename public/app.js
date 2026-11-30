const $ = (id) => document.getElementById(id);
const apiKeyInput = $("apiKey");
const connectButton = $("connectButton");
const runButton = $("runButton");
const taskForm = $("taskForm");
const taskInput = $("taskInput");
const resultText = $("resultText");
const connectionState = $("connectionState");
const menuButton = $("menuButton");
const sidebar = $("sidebar");
const sidebarBackdrop = $("sidebarBackdrop");
const conversationLog = $("conversationLog");
const HISTORY_KEY = "zero_agent_chat_history";
const MAX_HISTORY_MESSAGES = 10;
const MAX_SAVED_CHATS = 25;
let connected = false;
let conversationHistory = [];
let currentChatId = null;
let savedChats = loadSavedChats();

function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function loadSavedChats() {
  try {
    const value = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(value) ? value.filter((chat) => chat && typeof chat.id === "string" && Array.isArray(chat.messages)) : [];
  } catch {
    return [];
  }
}

function saveChats() {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(savedChats.slice(0, MAX_SAVED_CHATS)));
  } catch {
    resultText.textContent = "Chat history could not be saved on this device.";
  }
}

function titleFor(messages) {
  const first = messages.find((item) => item.role === "user");
  if (!first) return "New chat";
  const title = first.content.replace(/\s+/g, " ").trim();
  return title.length > 38 ? title.slice(0, 38).trimEnd() + "…" : title;
}

function persistCurrentChat() {
  if (!currentChatId || conversationHistory.length === 0) return;
  const chat = {
    id: currentChatId,
    title: titleFor(conversationHistory),
    updatedAt: Date.now(),
    messages: conversationHistory.slice(-40)
  };
  savedChats = [chat, ...savedChats.filter((item) => item.id !== currentChatId)]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_SAVED_CHATS);
  saveChats();
  renderChatHistory();
}

function renderChatHistory() {
  const list = $("chatHistory");
  list.replaceChildren();
  if (!savedChats.length) {
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = "Your recent chats will appear here.";
    list.append(empty);
    return;
  }
  for (const chat of savedChats) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "history-item" + (chat.id === currentChatId ? " active" : "");
    const marker = document.createElement("span");
    marker.textContent = "◦";
    marker.setAttribute("aria-hidden", "true");
    const title = document.createElement("span");
    title.className = "history-title";
    title.textContent = chat.title || "Untitled chat";
    button.append(marker, title);
    button.addEventListener("click", () => openSavedChat(chat.id));
    list.append(button);
  }
}

function renderConversation() {
  conversationLog.replaceChildren();
  $("emptyState").hidden = conversationHistory.length > 0;
  for (const item of conversationHistory) {
    const message = document.createElement("article");
    message.className = "chat-message " + (item.pending ? "assistant pending" : item.role);
    const label = document.createElement("div");
    label.className = "chat-role";
    label.textContent = item.role === "user" ? "YOU" : "ZERO AGENT";
    const content = document.createElement("div");
    content.className = "chat-content";
    content.textContent = item.content;
    message.append(label, content);
    conversationLog.append(message);
  }
  conversationLog.scrollTop = conversationLog.scrollHeight;
  renderChatHistory();
}

function updateConnection(message) {
  connectionState.textContent = message || (connected ? "Connected to Zero Agent." : "Not connected");
  $("connectCard").hidden = connected;
  $("workspace").hidden = !connected;
  menuButton.hidden = !connected;
  $("newChatButton").hidden = !connected;
  runButton.disabled = !connected;
  if (!connected) closeSidebar();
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
    updateConnection("Connected successfully.");
    renderChatHistory();
  } catch (error) {
    sessionStorage.removeItem("zero_agent_api_key");
    connected = false;
    updateConnection(error.message === "Unauthorized" ? "Invalid API key. Check it and try again." : error.message);
  } finally {
    connectButton.disabled = false;
    connectButton.textContent = "Connect";
  }
}

let sidebarProgress = 0;
let sidebarDrag = null;
let sidebarCloseTimer = 0;

function setSidebarProgress(value) {
  sidebarProgress = Math.max(0, Math.min(1, value));
  sidebar.style.setProperty("--sidebar-progress", String(sidebarProgress));
  sidebarBackdrop.style.opacity = String(sidebarProgress * 0.52);
}

function openSidebar() {
  if (!connected) return;
  window.clearTimeout(sidebarCloseTimer);
  sidebarBackdrop.hidden = false;
  sidebar.inert = false;
  sidebar.setAttribute("aria-hidden", "false");
  menuButton.setAttribute("aria-expanded", "true");
  sidebar.classList.remove("is-dragging");
  sidebar.classList.add("is-open");
  sidebarBackdrop.classList.add("is-visible");
  setSidebarProgress(1);
}

function closeSidebar() {
  window.clearTimeout(sidebarCloseTimer);
  sidebar.classList.remove("is-open", "is-dragging");
  sidebarBackdrop.classList.remove("is-visible", "is-dragging");
  setSidebarProgress(0);
  sidebar.inert = true;
  sidebar.setAttribute("aria-hidden", "true");
  menuButton.setAttribute("aria-expanded", "false");
  sidebarCloseTimer = window.setTimeout(() => {
    if (!sidebar.classList.contains("is-open") && !sidebarDrag) sidebarBackdrop.hidden = true;
  }, 280);
}

function startNewChat() {
  currentChatId = null;
  conversationHistory = [];
  resultText.textContent = "";
  taskInput.value = "";
  taskInput.style.height = "auto";
  renderConversation();
  closeSidebar();
  taskInput.focus({ preventScroll: true });
}

function openSavedChat(id) {
  const chat = savedChats.find((item) => item.id === id);
  if (!chat) return;
  currentChatId = chat.id;
  conversationHistory = chat.messages.map((item) => ({ role: item.role, content: item.content }));
  resultText.textContent = "";
  renderConversation();
  closeSidebar();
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

menuButton.addEventListener("click", openSidebar);
$("closeSidebarButton").addEventListener("click", closeSidebar);
sidebarBackdrop.addEventListener("click", closeSidebar);
$("newChatButton").addEventListener("click", startNewChat);
$("sidebarNewChatButton").addEventListener("click", startNewChat);

taskInput.addEventListener("input", () => {
  taskInput.style.height = "auto";
  taskInput.style.height = Math.min(taskInput.scrollHeight, 150) + "px";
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
  const historyForRequest = conversationHistory.filter((item) => !item.pending).slice(-MAX_HISTORY_MESSAGES);
  if (!currentChatId) currentChatId = makeId();

  conversationHistory.push({ role: "user", content: message });
  const pendingItem = { role: "assistant", content: "Working…", pending: true };
  conversationHistory.push(pendingItem);
  taskInput.value = "";
  taskInput.style.height = "auto";
  runButton.disabled = true;
  runButton.querySelector("span").textContent = "…";
  runButton.setAttribute("aria-label", "Working");
  resultText.textContent = "";
  renderConversation();

  try {
    const response = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
      body: JSON.stringify({ message, history: historyForRequest })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "Request failed (" + response.status + ")");
    let display;
    if (typeof payload.result === "string") {
      display = payload.result;
    } else if (payload.action === "calculator") {
      display = String(payload.input) + " = " + String(payload.result);
    } else if (payload.action === "datetime" && payload.result) {
      display = String(payload.result.utc || "") + "\n" + String(payload.result.iso || "");
    } else {
      display = JSON.stringify(payload.result ?? payload, null, 2);
    }
    pendingItem.content = display;
    delete pendingItem.pending;
    persistCurrentChat();
  } catch (error) {
    conversationHistory = conversationHistory.filter((item) => item !== pendingItem);
    resultText.textContent = "Could not complete the request: " + error.message;
    if (/unauthorized/i.test(error.message)) {
      sessionStorage.removeItem("zero_agent_api_key");
      connected = false;
      updateConnection("Session expired or invalid key. Please reconnect.");
    }
    persistCurrentChat();
  } finally {
    renderConversation();
    runButton.disabled = !connected;
    runButton.querySelector("span").textContent = "↑";
    runButton.setAttribute("aria-label", "Send message");
  }
});

// Track the panel continuously while the user drags; settle open/closed on release.
function sidebarWidth() {
  return sidebar.getBoundingClientRect().width || Math.min(window.innerWidth * 0.86, 340);
}

function beginSidebarDrag(event) {
  if (event.pointerType === "mouse" || event.button !== 0 || !connected) return;
  const isOpen = sidebar.classList.contains("is-open");
  const onPanel = sidebar.contains(event.target);
  const onBackdrop = event.target === sidebarBackdrop;
  const fromLeftEdge = !isOpen && event.clientX <= 26;
  if (!(isOpen && (onPanel || onBackdrop)) && !fromLeftEdge) return;

  window.clearTimeout(sidebarCloseTimer);
  if (!isOpen) {
    sidebarBackdrop.hidden = false;
    sidebar.inert = false;
    sidebar.setAttribute("aria-hidden", "false");
    sidebar.classList.add("is-open");
    sidebarBackdrop.classList.add("is-visible");
    setSidebarProgress(0);
  }

  sidebar.classList.add("is-dragging");
  sidebarBackdrop.classList.add("is-dragging");
  sidebarDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    startProgress: isOpen ? sidebarProgress || 1 : 0,
    lastX: event.clientX,
    lastTime: performance.now(),
    velocity: 0,
    horizontal: false
  };
}

function moveSidebarDrag(event) {
  if (!sidebarDrag || event.pointerId !== sidebarDrag.pointerId) return;
  const dx = event.clientX - sidebarDrag.startX;
  const dy = event.clientY - sidebarDrag.startY;
  if (!sidebarDrag.horizontal) {
    if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
    if (Math.abs(dy) > Math.abs(dx) * 1.15) {
      cancelSidebarDrag();
      return;
    }
    sidebarDrag.horizontal = true;
  }
  if (event.cancelable) event.preventDefault();
  const width = sidebarWidth();
  const progress = sidebarDrag.startProgress + dx / width;
  setSidebarProgress(progress);
  const now = performance.now();
  const elapsed = Math.max(1, now - sidebarDrag.lastTime);
  sidebarDrag.velocity = (event.clientX - sidebarDrag.lastX) / elapsed;
  sidebarDrag.lastX = event.clientX;
  sidebarDrag.lastTime = now;
}

function finishSidebarDrag(event, cancelled = false) {
  if (!sidebarDrag || (event && event.pointerId !== sidebarDrag.pointerId)) return;
  const drag = sidebarDrag;
  sidebarDrag = null;
  sidebar.classList.remove("is-dragging");
  sidebarBackdrop.classList.remove("is-dragging");
  const width = sidebarWidth();
  const shouldOpen = !cancelled && (sidebarProgress >= 0.38 || drag.velocity > 0.45);
  const shouldClose = !cancelled && (sidebarProgress <= 0.62 || drag.velocity < -0.45);
  if (shouldOpen && !shouldClose) {
    openSidebar();
  } else if (shouldClose && !shouldOpen) {
    closeSidebar();
  } else if (sidebarProgress >= 0.5) {
    openSidebar();
  } else {
    closeSidebar();
  }
}

function cancelSidebarDrag() {
  if (!sidebarDrag) return;
  finishSidebarDrag(null, true);
}

document.addEventListener("pointerdown", beginSidebarDrag, { passive: true });
document.addEventListener("pointermove", moveSidebarDrag, { passive: false });
document.addEventListener("pointerup", (event) => finishSidebarDrag(event), { passive: true });
document.addEventListener("pointercancel", (event) => finishSidebarDrag(event, true), { passive: true });

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && sidebar.classList.contains("is-open")) closeSidebar();
});

function updateAppHeight() {
  const viewportHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  const height = Math.min(window.innerHeight || viewportHeight, viewportHeight);
  document.documentElement.style.setProperty("--app-height", Math.round(height) + "px");
}
updateAppHeight();
window.addEventListener("resize", updateAppHeight, { passive: true });
if (window.visualViewport) window.visualViewport.addEventListener("resize", updateAppHeight, { passive: true });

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

renderChatHistory();
const savedKey = sessionStorage.getItem("zero_agent_api_key");
if (savedKey) connectWithKey(savedKey);
else updateConnection();
