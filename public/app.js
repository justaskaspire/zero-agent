const $ = (id) => document.getElementById(id);
const API_KEY_SLOT = "zero_agent_session_key";
let apiKey = sessionStorage.getItem(API_KEY_SLOT) || "";
let busy = false;
let activePanel = "chat";
let toastTimer;
let jobsRefreshTimer;
let lastPrompt = "";
let recentRuns = [];

function authHeaders(json = true) {
  return { ...(json ? { "Content-Type": "application/json" } : {}), Authorization: `Bearer ${apiKey}` };
}
async function api(path, options = {}) {
  const response = await fetch(path, { ...options, headers: { ...authHeaders(options.body !== undefined), ...(options.headers || {}) } });
  let data;
  try { data = await response.json(); } catch { throw new Error(`Server returned HTTP ${response.status}.`); }
  if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status}).`);
  return data;
}
function showToast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("visible"), 3200);
}
function setConnected(connected) {
  $("statusDot").classList.toggle("online", connected);
  $("connectionText").textContent = connected ? "Connected" : "Not connected";
  $("accountState").textContent = connected ? "Secure session active" : "Connect API key";
  $("logoutButton").disabled = !connected;
}
function showAuth(message = "") {
  $("authModal").classList.remove("hidden");
  $("authError").textContent = message;
  $("apiKeyInput").value = "";
  $("apiKeyInput").focus();
}
function hideAuth() { $("authModal").classList.add("hidden"); }
function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function inlineMarkdown(value) {
  let html = escapeHTML(value);
  const savedLinks = [];
  html = html.replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, (_match, label, href) => {
    let safeHref;
    try { const parsed = new URL(href); if (parsed.protocol !== "https:") return label; safeHref = parsed.href; }
    catch { return label; }
    const token = `@@ZERO_LINK_${savedLinks.length}@@`;
    savedLinks.push(`<a href="${escapeHTML(safeHref)}" target="_blank" rel="noopener noreferrer">${label}</a>`);
    return token;
  });
  html = html.replace(/https:\/\/[^\s<>"']+/g, raw => {
    const trimmed = raw.replace(/[.,!?;:]+$/, "");
    const trailing = raw.slice(trimmed.length);
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:") return raw;
      return `<a href="${escapeHTML(parsed.href)}" target="_blank" rel="noopener noreferrer">${escapeHTML(trimmed)}</a>${trailing}`;
    } catch { return raw; }
  });
  html = html.replace(/@@ZERO_LINK_(\d+)@@/g, (_match, index) => savedLinks[Number(index)] || "");
  return html
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*]+)\*/g, "<em>$1</em>");
}
function renderMarkdownText(value) {
  const lines = String(value).split("\n");
  const output = [];
  let paragraph = [], list = null;
  const flushParagraph = () => { if (paragraph.length) { output.push("<p>" + paragraph.map(inlineMarkdown).join("<br>") + "</p>"); paragraph = []; } };
  const flushList = () => { if (list) { output.push("</" + list + ">"); list = null; } };
  const cells = line => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(cell => cell.trim());
  const isDivider = line => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], trimmed = line.trim();
    if (!trimmed) { flushParagraph(); flushList(); continue; }
    if (trimmed.startsWith("|") && i + 1 < lines.length && isDivider(lines[i + 1])) {
      flushParagraph(); flushList();
      const headers = cells(line), rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) { rows.push(cells(lines[i])); i++; }
      i--;
      output.push("<div class=\"markdown-table-wrap\"><table><thead><tr>" + headers.map(cell => "<th>" + inlineMarkdown(cell) + "</th>").join("") + "</tr></thead><tbody>" + rows.map(row => "<tr>" + headers.map((_, index) => "<td>" + inlineMarkdown(row[index] || "") + "</td>").join("") + "</tr>").join("") + "</tbody></table></div>");
      continue;
    }
    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (heading) { flushParagraph(); flushList(); const level = heading[1].length; output.push("<h" + level + ">" + inlineMarkdown(heading[2]) + "</h" + level + ">"); continue; }
    if (/^(---+|___+|\*\*\*+)$/.test(trimmed)) { flushParagraph(); flushList(); output.push("<hr>"); continue; }
    const bullet = trimmed.match(/^[-*+]\s+(.+)$/);
    const numbered = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      flushParagraph(); const nextList = bullet ? "ul" : "ol";
      if (list !== nextList) { flushList(); list = nextList; output.push("<" + list + ">"); }
      output.push("<li>" + inlineMarkdown((bullet || numbered)[1]) + "</li>"); continue;
    }
    if (trimmed.startsWith("> ")) { flushParagraph(); flushList(); output.push("<blockquote>" + inlineMarkdown(trimmed.slice(2)) + "</blockquote>"); continue; }
    flushList(); paragraph.push(trimmed);
  }
  flushParagraph(); flushList();
  return output.join("");
}
function renderMarkdown(value) {
  const source = String(value ?? "");
  const parts = source.split(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g);
  let html = "";
  for (let i = 0; i < parts.length; i += 3) {
    html += renderMarkdownText(parts[i] || "");
    if (parts[i + 1] !== undefined) html += "<pre><code" + (parts[i + 1] ? " class=\"language-" + escapeHTML(parts[i + 1]) + "\"" : "") + ">" + escapeHTML(parts[i + 2] || "") + "</code></pre>";
  }
  return html;
}
function setMessageText(article, value) {
  const body = article.querySelector(".message-body");
  body.dataset.raw = String(value ?? "");
  body.innerHTML = renderMarkdown(value);
}
function makeMessageAction(label, title, handler) {
  const button = document.createElement("button");
  button.type = "button"; button.className = "message-action"; button.textContent = label; button.title = title; button.setAttribute("aria-label", title);
  button.addEventListener("click", handler);
  return button;
}
function addMessage(role, text, meta = "") {
  $("welcome").classList.add("hidden");
  const article = document.createElement("article");
  article.className = `message ${role}`;
  article.dataset.messageRole = role;
  const avatar = document.createElement("div");
  avatar.className = "message-avatar";
  avatar.textContent = role === "user" ? "Y" : "Z";
  const content = document.createElement("div");
  content.className = "message-content";
  const label = document.createElement("div");
  label.className = "message-label";
  label.textContent = role === "user" ? "YOU" : "ZERO AGENT";
  const body = document.createElement("div");
  body.className = "message-body";
  content.append(label, body);
  body.dataset.raw = String(text ?? "");
  body.innerHTML = renderMarkdown(text);
  if (meta) {
    const detail = document.createElement("div");
    detail.className = "message-meta";
    detail.textContent = meta;
    content.append(detail);
  }
  if (role === "user" || (role === "assistant" && meta !== "AGENT WORKING")) {
    const actions = document.createElement("div");
    actions.className = "message-actions";
    actions.append(makeMessageAction("⧉ Copy", "Copy message", async () => {
      try { await navigator.clipboard.writeText(body.dataset.raw || body.textContent); showToast("Copied to clipboard."); }
      catch { showToast("Clipboard access is unavailable in this browser."); }
    }));
    if (role === "user") {
      actions.append(makeMessageAction("✎ Edit", "Edit this prompt", () => {
        const prompt = body.dataset.raw || body.textContent;
        let next = article.nextElementSibling;
        while (next) { const remove = next; next = next.nextElementSibling; remove.remove(); }
        article.remove(); lastPrompt = "";
        switchPanel("chat"); $("messageInput").value = prompt; $("messageInput").focus();
        $("messageInput").dispatchEvent(new Event("input", { bubbles: true }));
      }));
    } else {
      actions.append(makeMessageAction("↻ Regenerate", "Regenerate response", () => {
        if (!lastPrompt || busy) return;
        article.remove();
        sendMessage(lastPrompt, { appendUser: false, clearInput: false });
      }));
    }
    content.append(actions);
  }
  article.append(avatar, content);
  $("messages").append(article);
  article.scrollIntoView({ behavior: "smooth", block: "end" });
  return article;
}
function resultText(data) {
  const pieces = [];
  if (data.action) pieces.push(`Status: ${data.action.replaceAll("_", " ")}`);
  if (data.result !== undefined) pieces.push(typeof data.result === "string" ? data.result : JSON.stringify(data.result, null, 2));
  if (data.error) pieces.push(data.error);
  if (data.approval) pieces.push(`Approval needed: ${data.approval.message || "This action needs your permission."}
Tool: ${data.approval.tool || "unknown"}`);
  if (data.execution) pieces.push(`Tasks completed: ${data.execution.completed}/${data.execution.total}`);
  if (data.quality_report) pieces.push(`Quality checks: ${data.quality_report.evidence_records} evidence records · ${data.quality_report.valid_source_citations} valid citations · ${data.quality_report.invalid_source_citations} invalid citations`);
  if (data.evidence_verification?.status === "assessed") pieces.push(`Evidence review: ${data.evidence_verification.claims?.length || 0} claims assessed · ${data.evidence_verification.counts?.supported || 0} supported · ${data.evidence_verification.counts?.partially_supported || 0} partial · ${data.evidence_verification.counts?.unsupported || 0} unsupported · ${data.evidence_verification.counts?.contradicted || 0} contradicted (AI-assisted, not proof)`);
  if (data.evidence_verification?.status === "assessed" && data.evidence_verification.source_diversity) {
    const diversity = data.evidence_verification.source_diversity;
    pieces.push(`Source diversity: ${diversity.distinct_source_urls || 0} original URLs across ${diversity.distinct_hostnames || 0} hostnames (hostname count is not proof of independent sources)`);
  }
  if (data.evidence_verification?.status === "assessed" && (data.evidence_verification.counts?.contradicted || 0) > 0) {
    pieces.push("Warning: the evidence review found claims with conflicting source evidence. Check the cited excerpts before relying on them.");
  }
  if (data.autonomy) pieces.push(`Autonomy: ${data.autonomy.followup_rounds || 0} follow-up rounds · ${data.autonomy.completion_status || "not evaluated"} · budget ${data.autonomy.task_budget || "n/a"} tasks`);
  if (Array.isArray(data.plan) && data.plan.length) pieces.push("Plan:\n" + data.plan.map(t => `• ${t.id}: ${t.tool} — ${t.status}`).join("\n"));
  return pieces.join("\n\n") || "The agent returned a response without a displayable result.";
}

function renderEvidence(article, records) {
  if (!Array.isArray(records) || !records.length) return;
  const panel = document.createElement("details");
  panel.className = "evidence-panel";
  const summary = document.createElement("summary");
  const discoveryCount = records.filter(record => record?.discovery_only === true).length;
  summary.textContent = `Research sources (${records.length}) · ${records.length - discoveryCount} original · ${discoveryCount} discovery-only`;
  panel.append(summary);
  for (const record of records.slice(0, 12)) {
    if (!record || typeof record.title !== "string" || typeof record.source_id !== "string") continue;
    const item = document.createElement("div");
    item.className = record.discovery_only === true ? "evidence-item discovery-only" : "evidence-item";
    const title = document.createElement("b");
    title.textContent = record.title;
    const meta = document.createElement("small");
    meta.textContent = [record.source_id, record.provider, record.year, record.retrieved_at ? "Retrieved " + new Date(record.retrieved_at).toLocaleString() : null, record.discovery_only === true ? "Discovery only — not claim support" : "Original source"].filter(Boolean).join(" · ");
    item.append(title, meta);
    if (typeof record.excerpt === "string" && record.excerpt) {
      const excerpt = document.createElement("p");
      excerpt.textContent = record.excerpt;
      item.append(excerpt);
    }
    if (typeof record.url === "string") {
      try {
        const url = new URL(record.url);
        if (url.protocol === "https:") {
          const link = document.createElement("a");
          link.href = url.href;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "Open source ↗";
          item.append(link);
        }
      } catch {}
    }
    panel.append(item);
  }
  const container = article.querySelector(".message-content") || article;
  container.append(panel);
}

async function sendMessage(text, options = {}) {
  if (!text.trim() || busy) return;
  if (!apiKey) return showAuth();
  const cleanText = text.trim();
  if (options.appendUser !== false) addMessage("user", cleanText);
  if (options.clearInput !== false) $("messageInput").value = "";
  lastPrompt = cleanText;
  const pending = addMessage("assistant", "Thinking through your request…", "AGENT WORKING");
  busy = true; $("sendButton").disabled = true;
  try {
    const data = await api("/api/agent", { method: "POST", body: JSON.stringify({ message: text.trim() }) });
    setMessageText(pending, resultText(data));
    renderEvidence(pending, data.evidence_ledger);
    loadRecentTasks();
    pending.querySelector(".message-meta").textContent = data.approval_id ? `Approval ID: ${data.approval_id}` : data.execution ? `Completed ${data.execution.completed} of ${data.execution.total} tasks` : "Task finished";
    if (data.action === "approval_required") showToast("This task is waiting for your approval.");
  } catch (error) {
    setMessageText(pending, error.message);
    pending.querySelector(".message-meta").textContent = error.message === "Unauthorized" ? "Authentication failed — reconnect with the current API key." : "Request failed";
    if (error.message === "Unauthorized") { sessionStorage.removeItem(API_KEY_SLOT); apiKey = ""; setConnected(false); }
  } finally { busy = false; $("sendButton").disabled = false; $("messageInput").focus(); }
}

async function loadRecentTasks() {
  const list = $("recentChats");
  if (!list || !apiKey) return;
  try {
    const data = await api("/api/history");
    recentRuns = Array.isArray(data.runs) ? data.runs.slice(0, 30) : [];
    renderRecentTasks($("historySearch")?.value || "");
  } catch {
    list.replaceChildren();
    const empty = document.createElement("p"); empty.className = "recent-empty"; empty.textContent = "History is temporarily unavailable."; list.append(empty);
  }
}
function renderRecentTasks(query = "") {
  const list = $("recentChats");
  if (!list) return;
  list.replaceChildren();
  const normalized = query.trim().toLowerCase();
  const matches = recentRuns.filter(run => String(run.goal || "").toLowerCase().includes(normalized));
  if (!matches.length) {
    const empty = document.createElement("p"); empty.className = "recent-empty"; empty.textContent = normalized ? "No matching saved tasks." : "Your saved tasks will appear here."; list.append(empty); return;
  }
  for (const run of matches.slice(0, 15)) {
    const button = document.createElement("button");
    button.type = "button"; button.className = "recent-task"; button.textContent = run.goal || "Untitled task"; button.title = run.goal || "";
    button.addEventListener("click", () => restoreSavedRun(run));
    list.append(button);
  }
}
function restoreSavedRun(run) {
  $("messages").replaceChildren();
  lastPrompt = String(run.goal || "");
  switchPanel("chat");
  addMessage("user", lastPrompt);
  const saved = run.result && typeof run.result === "object" ? run.result : null;
  let answer = saved ? (saved.answer || saved.result || saved.error || "Run details were saved, but no response text is available.") : (typeof run.result === "string" ? run.result : JSON.stringify(run.result, null, 2));
  if (typeof answer !== "string") answer = JSON.stringify(answer, null, 2);
  const reply = addMessage("assistant", answer, `${run.status || "saved"} · ${run.created_at ? new Date(run.created_at).toLocaleString() : "Saved task"}`);
  if (saved?.evidence_ledger) renderEvidence(reply, saved.evidence_ledger);
}
function switchPanel(panel) {
  activePanel = panel;
  clearInterval(jobsRefreshTimer);
  jobsRefreshTimer = null;
  for (const id of ["chat", "history", "research", "browser", "approvals", "goals", "jobs"]) {
    $(id + "View").classList.toggle("hidden", id !== panel);
    document.querySelector(`[data-panel="${id}"]`).classList.toggle("active", id === panel);
  }
  $("topTitle").firstChild.textContent = panel[0].toUpperCase() + panel.slice(1) + " ";
  $("sidebar").classList.remove("open");
  $("mobileMenu").setAttribute("aria-expanded", "false");
  $("mobileMenu").setAttribute("aria-label", "Open menu");
  if (panel === "history") loadHistory();
  if (panel === "research") loadResearch();
  if (panel === "browser") loadBrowser();
  if (panel === "approvals") loadApprovals();
  if (panel === "goals") loadGoals();
  if (panel === "jobs") {
    loadJobs();
    jobsRefreshTimer = setInterval(() => { if (activePanel === "jobs" && !document.hidden) loadJobs(); }, 15000);
  }
}
function makeEmpty(target, message) {
  const p = document.createElement("p"); p.className = "empty-state"; p.textContent = message; target.append(p);
}
async function loadResearch() {
  const list = $("researchList");
  list.replaceChildren();
  try {
    const data = await api("/api/history");
    const runs = Array.isArray(data.runs) ? data.runs : [];
    const records = [];
    const seen = new Set();
    for (const run of runs) {
      const saved = run.result && typeof run.result === "object" ? run.result : null;
      const ledger = Array.isArray(saved?.evidence_ledger) ? saved.evidence_ledger : [];
      for (const record of ledger) {
        if (!record || typeof record.source_id !== "string" || seen.has(record.source_id)) continue;
        seen.add(record.source_id);
        records.push({ ...record, run_goal: run.goal, run_created_at: run.created_at });
      }
    }
    if (!records.length) return makeEmpty(list, "No research sources saved yet. Complete a research task to build your library.");
    const heading = document.createElement("p");
    heading.className = "empty-state";
    heading.textContent = records.length + " unique source records from " + runs.length + " saved runs.";
    list.append(heading);
    for (const record of records) {
      const card = document.createElement("article");
      card.className = "data-card";
      const title = document.createElement("h3");
      title.textContent = record.title;
      const meta = document.createElement("p");
      meta.textContent = [record.provider, record.year, record.retrieved_at ? "Retrieved " + new Date(record.retrieved_at).toLocaleString() : null, record.source_id].filter(Boolean).join(" · ");
      const goal = document.createElement("p");
      goal.textContent = "Research task: " + String(record.run_goal || "Saved run");
      card.append(title, meta, goal);
      renderEvidence(card, [record]);
      list.append(card);
    }
  } catch (error) { makeEmpty(list, error.message); }
}

async function loadBrowser() {
  const list = $("browserList");
  list.replaceChildren();
  try {
    const data = await api("/api/history");
    const runs = Array.isArray(data.runs) ? data.runs : [];
    const records = [];
    const seen = new Set();
    for (const run of runs) {
      const saved = run.result && typeof run.result === "object" ? run.result : null;
      const ledger = Array.isArray(saved?.evidence_ledger) ? saved.evidence_ledger : [];
      for (const record of ledger) {
        if (!record || typeof record.source_id !== "string" ||
            !String(record.provider || "").startsWith("Browser Run")) continue;
        const identity = record.source_id + "|" + String(record.url || "");
        if (seen.has(identity)) continue;
        seen.add(identity);
        records.push({ ...record, run_goal: run.goal, run_created_at: run.created_at });
      }
    }
    if (!records.length) return makeEmpty(list, "No browser activity saved yet. Inspect a page during a research task to see it here.");
    const heading = document.createElement("p");
    heading.className = "empty-state";
    heading.textContent = records.length + " inspected page or visual records.";
    list.append(heading);
    for (const record of records) {
      const card = document.createElement("article");
      card.className = "data-card";
      const title = document.createElement("h3");
      title.textContent = record.title;
      const meta = document.createElement("p");
      meta.textContent = [record.provider, record.retrieved_at ? "Retrieved " + new Date(record.retrieved_at).toLocaleString() : null, record.source_id].filter(Boolean).join(" · ");
      const goal = document.createElement("p");
      goal.textContent = "Research task: " + String(record.run_goal || "Saved run");
      card.append(title, meta, goal);
      renderEvidence(card, [record]);
      list.append(card);
    }
  } catch (error) { makeEmpty(list, error.message); }
}

async function loadHistory() {
  const list = $("historyList"); list.replaceChildren();
  try {
    const data = await api("/api/history");
    if (!data.runs?.length) return makeEmpty(list, "No saved runs yet. Your completed tasks will appear here.");
    for (const run of data.runs) {
      const card = document.createElement("article"); card.className = "data-card";
      const title = document.createElement("h3"); title.textContent = run.goal;
      const meta = document.createElement("p"); meta.textContent = `${run.status} · ${run.created_at ? new Date(run.created_at).toLocaleString() : "Date unavailable"}`;
      const detail = document.createElement("pre");
      const saved = run.result && typeof run.result === "object" ? run.result : null;
      detail.textContent = saved ? (saved.answer || saved.error || "Run details saved.") : (typeof run.result === "string" ? run.result : JSON.stringify(run.result, null, 2));
      card.append(title, meta, detail);
      if (saved?.evidence_ledger) renderEvidence(card, saved.evidence_ledger);
      list.append(card);
    }
  } catch (error) { makeEmpty(list, error.message); }
}
async function loadApprovals() {
  const list = $("approvalsList"); list.replaceChildren();
  try {
    const data = await api("/api/approvals");
    const pending = (data.approvals || []).filter(a => a.status === "pending");
    $("approvalCount").textContent = pending.length || "";
    if (!data.approvals?.length) return makeEmpty(list, "No approval requests yet.");
    for (const item of data.approvals) {
      const card = document.createElement("article"); card.className = "data-card";
      const title = document.createElement("h3"); title.textContent = item.goal;
      const meta = document.createElement("p"); meta.textContent = `Tool: ${item.tool} · Status: ${item.status}`;
      card.append(title, meta);
      if (item.status === "pending") {
        const actions = document.createElement("div"); actions.className = "approval-actions";
        for (const decision of ["approve", "reject"]) {
          const button = document.createElement("button"); button.className = decision === "approve" ? "primary-button compact" : "subtle-button";
          button.textContent = decision === "approve" ? "Approve" : "Reject";
          button.addEventListener("click", async () => {
            button.disabled = true;
            try { const result = await api(`/api/approvals/${encodeURIComponent(item.id)}/${decision}`, { method: "POST", body: "{}" }); showToast(result.status || "Approval updated"); loadApprovals(); }
            catch (error) { showToast(error.message); button.disabled = false; }
          });
          actions.append(button);
        }
        card.append(actions);
      }
      list.append(card);
    }
  } catch (error) { makeEmpty(list, error.message); }
}

async function loadGoals() {
  const list = $("goalsList"); list.replaceChildren();
  try {
    const data = await api("/api/goals");
    if (!data.goals?.length) return makeEmpty(list, "No goals saved yet. Add one above.");
    for (const goal of data.goals) {
      const card = document.createElement("article"); card.className = "data-card goal-card";
      const title = document.createElement("h3"); title.textContent = goal.title;
      const meta = document.createElement("p"); meta.textContent = "Status: " + goal.status;
      card.append(title, meta);
      if (goal.description) {
        const description = document.createElement("p"); description.className = "goal-description"; description.textContent = goal.description;
        card.append(description);
      }
      const actions = document.createElement("div"); actions.className = "approval-actions";
      const nextStatus = goal.status === "active" ? "paused" : "active";
      const toggle = document.createElement("button"); toggle.className = "subtle-button";
      toggle.textContent = goal.status === "active" ? "Pause" : "Resume";
      toggle.disabled = goal.status === "completed";
      toggle.addEventListener("click", async () => {
        toggle.disabled = true;
        try { await api("/api/goals/" + encodeURIComponent(goal.id), { method: "PATCH", body: JSON.stringify({ status: nextStatus }) }); loadGoals(); }
        catch (error) { showToast(error.message); toggle.disabled = false; }
      });
      const complete = document.createElement("button"); complete.className = "primary-button compact"; complete.textContent = "Complete";
      complete.disabled = goal.status === "completed";
      complete.addEventListener("click", async () => {
        complete.disabled = true;
        try { await api("/api/goals/" + encodeURIComponent(goal.id), { method: "PATCH", body: JSON.stringify({ status: "completed" }) }); loadGoals(); }
        catch (error) { showToast(error.message); complete.disabled = false; }
      });
      const remove = document.createElement("button"); remove.className = "subtle-button"; remove.textContent = "Delete";
      remove.addEventListener("click", async () => {
        if (!window.confirm("Delete this goal?")) return;
        remove.disabled = true;
        try { await api("/api/goals/" + encodeURIComponent(goal.id), { method: "DELETE" }); loadGoals(); }
        catch (error) { showToast(error.message); remove.disabled = false; }
      });
      actions.append(toggle, complete, remove); card.append(actions); list.append(card);
    }
  } catch (error) { makeEmpty(list, error.message); }
}

async function loadJobs() {
  const list = $("jobsList"); list.replaceChildren();
  try {
    const data = await api("/api/jobs");
    if (!data.jobs?.length) return makeEmpty(list, "No background jobs yet. Queue a task above.");
    for (const job of data.jobs) {
      const card = document.createElement("article"); card.className = "data-card job-card";
      const title = document.createElement("h3"); title.textContent = job.goal;
      const progressText = job.progress && job.progress.total ? ` · Progress ${job.progress.completed}/${job.progress.total}` : "";
      const meta = document.createElement("p"); meta.textContent = `${job.status}${progressText} · ${job.created_at ? new Date(job.created_at).toLocaleString() : "Date unavailable"} · Attempt ${job.attempt_count || 0}/${job.max_attempts || 3} · ID ${job.id}`;
      card.append(title, meta);
      if (job.last_error) { const error = document.createElement("p"); error.className = "job-error"; error.textContent = "Last error: " + job.last_error; card.append(error); }
      if (job.result) {
        const detail = document.createElement("pre");
        const saved = job.result;
        detail.textContent = saved.result || saved.error || JSON.stringify(saved, null, 2);
        card.append(detail);
      }
      if (job.status === "pending") {
        const actions = document.createElement("div"); actions.className = "approval-actions";
        const cancel = document.createElement("button"); cancel.className = "subtle-button"; cancel.textContent = "Cancel";
        cancel.addEventListener("click", async () => {
          cancel.disabled = true;
          try { await api(`/api/jobs/${encodeURIComponent(job.id)}`, { method: "DELETE" }); showToast("Job cancelled."); loadJobs(); }
          catch (error) { showToast(error.message); cancel.disabled = false; }
        });
        actions.append(cancel); card.append(actions);
      }
      if (job.result?.evidence_ledger) renderEvidence(card, job.result.evidence_ledger);
      list.append(card);
    }
  } catch (error) { makeEmpty(list, error.message); }
}

async function connect(key) {
  apiKey = key.trim();
  try {
    const response = await fetch("/api/history", { headers: { Authorization: `Bearer ${apiKey}` } });
    const data = await response.json();
    if (response.status === 401) throw new Error("That API key was not accepted. Check the Cloudflare AGENT_API_KEY secret.");
    if (!response.ok && response.status !== 503) throw new Error(data.error || "Could not connect.");
    sessionStorage.setItem(API_KEY_SLOT, apiKey);
    hideAuth(); setConnected(true); showToast("Connected to ZERO AGENT."); loadRecentTasks();
    if (activePanel === "history") loadHistory();
    if (activePanel === "approvals") loadApprovals();
    if (activePanel === "goals") loadGoals();
    if (activePanel === "jobs") loadJobs();
  } catch (error) { apiKey = ""; $("authError").textContent = error.message; }
}
$("authForm").addEventListener("submit", event => { event.preventDefault(); connect($("apiKeyInput").value); });
$("composer").addEventListener("submit", event => { event.preventDefault(); sendMessage($("messageInput").value); });
$("messageInput").addEventListener("keydown", event => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); $("composer").requestSubmit(); } });
$("newChat").addEventListener("click", () => { $("messages").replaceChildren(); $("welcome").classList.remove("hidden"); lastPrompt = ""; $("messageInput").value = ""; switchPanel("chat"); $("messageInput").focus(); });
$("historySearch").addEventListener("input", event => renderRecentTasks(event.target.value));
$("themeToggle").addEventListener("click", () => {
  const light = document.documentElement.dataset.theme !== "light";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (light) {
    document.documentElement.dataset.theme = "light";
    localStorage.setItem("zero_agent_theme", "light");
    $("themeToggle").setAttribute("aria-label", "Switch to dark theme");
    if (meta) meta.setAttribute("content", "#fafafa");
  } else {
    delete document.documentElement.dataset.theme;
    localStorage.setItem("zero_agent_theme", "dark");
    $("themeToggle").setAttribute("aria-label", "Switch to light theme");
    if (meta) meta.setAttribute("content", "#0c0c0e");
  }
});
document.querySelectorAll("[data-panel]").forEach(button => button.addEventListener("click", () => switchPanel(button.dataset.panel)));
document.querySelectorAll("[data-prompt]").forEach(button => button.addEventListener("click", () => sendMessage(button.dataset.prompt)));
$("refreshHistory").addEventListener("click", loadHistory);
$("refreshResearch").addEventListener("click", loadResearch);
$("refreshBrowser").addEventListener("click", loadBrowser);
$("refreshApprovals").addEventListener("click", loadApprovals);
$("refreshGoals").addEventListener("click", loadGoals);
$("refreshJobs").addEventListener("click", loadJobs);
$("jobForm").addEventListener("submit", async event => {
  event.preventDefault();
  const button = $("jobForm").querySelector("button[type=submit]"); button.disabled = true;
  try {
    const created = await api("/api/jobs", { method: "POST", body: JSON.stringify({ message: $("jobMessage").value }) });
    $("jobForm").reset(); showToast(`Queued job ${created.job.id.slice(0, 8)}.`); loadJobs();
  } catch (error) { showToast(error.message); }
  finally { button.disabled = false; }
});
$("goalForm").addEventListener("submit", async event => {
  event.preventDefault();
  const button = $("goalForm").querySelector("button[type=submit]"); button.disabled = true;
  try {
    await api("/api/goals", { method: "POST", body: JSON.stringify({ title: $("goalTitle").value, description: $("goalDescription").value, status: "active" }) });
    $("goalForm").reset(); showToast("Goal saved."); loadGoals();
  } catch (error) { showToast(error.message); }
  finally { button.disabled = false; }
});
$("logoutButton").addEventListener("click", () => { sessionStorage.removeItem(API_KEY_SLOT); apiKey = ""; setConnected(false); showAuth(); });
$("accountButton").addEventListener("click", () => apiKey ? showToast("Your API key is stored only for this browser tab.") : showAuth());
$("mobileMenu").setAttribute("aria-expanded", "false");
$("mobileMenu").addEventListener("click", () => {
  const open = !$("sidebar").classList.contains("open");
  $("sidebar").classList.toggle("open", open);
  $("mobileMenu").setAttribute("aria-expanded", String(open));
  $("mobileMenu").setAttribute("aria-label", open ? "Close menu" : "Open menu");
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && $("sidebar").classList.contains("open")) {
    $("sidebar").classList.remove("open");
    $("mobileMenu").setAttribute("aria-expanded", "false");
    $("mobileMenu").setAttribute("aria-label", "Open menu");
    $("mobileMenu").focus();
  }
});

const savedTheme = localStorage.getItem("zero_agent_theme");
if (savedTheme === "light") {
  document.documentElement.dataset.theme = "light";
  $("themeToggle").setAttribute("aria-label", "Switch to dark theme");
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", "#fafafa");
}
setConnected(Boolean(apiKey));
if (apiKey) {
  fetch("/api/history", { headers: { Authorization: `Bearer ${apiKey}` } })
    .then(r => { if (r.status === 401) throw new Error("Unauthorized"); setConnected(true); loadRecentTasks(); })
    .catch(() => { sessionStorage.removeItem(API_KEY_SLOT); apiKey = ""; setConnected(false); showAuth("Please reconnect with your current API key."); });
} else showAuth();


// PWA installation and offline app-shell support.
let deferredInstallPrompt = null;
const installButton = $("installButton");
if (installButton) {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    installButton.hidden = false;
  });

  installButton.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try { await deferredInstallPrompt.userChoice; } catch {}
    deferredInstallPrompt = null;
    installButton.hidden = true;
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    installButton.hidden = true;
    showToast("ZERO AGENT installed successfully.");
  });
}

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" })
      .catch((error) => console.warn("ZERO AGENT service worker registration failed:", error));
  });
}
