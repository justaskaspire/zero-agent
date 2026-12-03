/* ==========================================================================
   ZERO AGENT — frontend application (Teamily premium redesign)
   Vanilla ES2020. No framework, no build step, no runtime dependencies.
   All network calls target the existing Worker API surface unchanged.
   ========================================================================== */

"use strict";

/* --------------------------------------------------------------------------
   Constants & state
   -------------------------------------------------------------------------- */
const API_KEY_SLOT = "zero_agent_session_key";
const THEME_SLOT = "zero_agent_theme";
const SIDEBAR_SLOT = "zero_agent_sidebar_collapsed";
const PRIVACY_SLOT = "zero_agent_privacy";
const MAX_ATTACHMENT_BYTES = 256 * 1024;
const MAX_ATTACHMENTS = 4;
const MAX_TEXT_ATTACHMENT_CHARS = 12000;

const $ = (id) => document.getElementById(id);

let apiKey = sessionStorage.getItem(API_KEY_SLOT) || "";
let busy = false;
let activePanel = "chat";
let toastTimer = 0;
let jobsRefreshTimer = 0;
let lastPrompt = "";
let recentRuns = [];
let currentRunId = null;
let activeController = null;
let attachments = [];
let serverCapabilities = null;

const PANELS = ["chat", "history", "research", "browser", "approvals", "goals", "jobs", "settings"];

/* --------------------------------------------------------------------------
   Small utilities
   -------------------------------------------------------------------------- */
function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB"];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatDate(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleString(undefined, {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
  });
}

function hostOf(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.hostname.replace(/^www\./, "") : "";
  } catch { return ""; }
}

function safeHttpsUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" ? parsed.href : "";
  } catch { return ""; }
}

function showToast(message) {
  const toast = $("toast");
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 3200);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to legacy path */ }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch { return false; }
}

/* --------------------------------------------------------------------------
   API layer — unchanged endpoints, unchanged auth header
   -------------------------------------------------------------------------- */
function authHeaders(json = true) {
  return {
    ...(json ? { "Content-Type": "application/json" } : {}),
    Authorization: `Bearer ${apiKey}`
  };
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { ...authHeaders(options.body !== undefined), ...(options.headers || {}) }
  });
  let data;
  try { data = await response.json(); }
  catch { throw new Error(`Server returned HTTP ${response.status}.`); }
  if (!response.ok) {
    const error = new Error(data.error || `Request failed (HTTP ${response.status}).`);
    error.status = response.status;
    throw error;
  }
  return data;
}

/* --------------------------------------------------------------------------
   Markdown renderer
   Supports: fenced code (with copy), headings, lists, tables, blockquotes,
   rules, inline code, bold, italic, links, bare URLs, citation chips.
   -------------------------------------------------------------------------- */
function inlineMarkdown(value) {
  let html = escapeHTML(value);
  const saved = [];

  const stash = (fragment) => {
    const token = `\u0000ZERO${saved.length}\u0000`;
    saved.push(fragment);
    return token;
  };

  // Markdown links — numeric labels become citation chips.
  html = html.replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, (_match, label, href) => {
    const safe = safeHttpsUrl(href);
    if (!safe) return label;
    const text = label.trim();
    if (/^\d{1,3}$/.test(text)) {
      return stash(`<a class="citation" href="${escapeHTML(safe)}" target="_blank" rel="noopener noreferrer" title="Open source ${escapeHTML(text)}">${escapeHTML(text)}</a>`);
    }
    return stash(`<a href="${escapeHTML(safe)}" target="_blank" rel="noopener noreferrer">${label}</a>`);
  });

  // Bare https URLs
  html = html.replace(/https:\/\/[^\s<>"'\u0000]+/g, (raw) => {
    const trimmed = raw.replace(/[.,!?;:)\]]+$/, "");
    const trailing = raw.slice(trimmed.length);
    const safe = safeHttpsUrl(trimmed);
    if (!safe) return raw;
    return stash(`<a href="${escapeHTML(safe)}" target="_blank" rel="noopener noreferrer">${escapeHTML(trimmed)}</a>`) + trailing;
  });

  // Inline code first so its contents are not styled further.
  html = html.replace(/`([^`\n]+)`/g, (_m, code) => stash(`<code>${code}</code>`));

  html = html
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>")
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");

  html = html.replace(/\u0000ZERO(\d+)\u0000/g, (_m, index) => saved[Number(index)] || "");
  return html;
}

function renderMarkdownText(source) {
  const lines = String(source).split("\n");
  const out = [];
  let paragraph = [];
  let listType = null;

  const flushParagraph = () => {
    if (paragraph.length) {
      out.push(`<p>${paragraph.map(inlineMarkdown).join("<br>")}</p>`);
      paragraph = [];
    }
  };
  const flushList = () => {
    if (listType) { out.push(`</${listType}>`); listType = null; }
  };
  const splitCells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
  const isDivider = (line) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) { flushParagraph(); flushList(); continue; }

    // Table
    if (trimmed.startsWith("|") && i + 1 < lines.length && isDivider(lines[i + 1])) {
      flushParagraph(); flushList();
      const headers = splitCells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim().startsWith("|")) { rows.push(splitCells(lines[i])); i += 1; }
      i -= 1;
      out.push(
        '<div class="markdown-table-wrap"><table><thead><tr>' +
        headers.map((cell) => `<th>${inlineMarkdown(cell)}</th>`).join("") +
        "</tr></thead><tbody>" +
        rows.map((row) => "<tr>" + headers.map((_h, index) => `<td>${inlineMarkdown(row[index] || "")}</td>`).join("") + "</tr>").join("") +
        "</tbody></table></div>"
      );
      continue;
    }

    // Heading
    const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      flushParagraph(); flushList();
      const level = heading[1].length;
      out.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }

    // Horizontal rule
    if (/^(---+|___+|\*\*\*+)$/.test(trimmed)) { flushParagraph(); flushList(); out.push("<hr>"); continue; }

    // Lists
    const bullet = trimmed.match(/^[-*+]\s+(.+)$/);
    const numbered = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      flushParagraph();
      const next = bullet ? "ul" : "ol";
      if (listType !== next) { flushList(); listType = next; out.push(`<${listType}>`); }
      out.push(`<li>${inlineMarkdown((bullet || numbered)[1])}</li>`);
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      flushParagraph(); flushList();
      out.push(`<blockquote>${inlineMarkdown(trimmed.replace(/^>\s?/, ""))}</blockquote>`);
      continue;
    }

    flushList();
    paragraph.push(trimmed);
  }

  flushParagraph(); flushList();
  return out.join("");
}

function buildCodeBlock(language, code) {
  const wrapper = document.createElement("div");
  wrapper.className = "code-block";

  const head = document.createElement("div");
  head.className = "code-block-head";

  const lang = document.createElement("span");
  lang.className = "code-lang";
  lang.textContent = language || "code";

  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "code-copy";
  copy.textContent = "⧉ Copy";
  copy.setAttribute("aria-label", "Copy code block");
  copy.addEventListener("click", async () => {
    const ok = await copyText(code);
    copy.textContent = ok ? "✓ Copied" : "Copy failed";
    copy.classList.toggle("copied", ok);
    window.setTimeout(() => { copy.textContent = "⧉ Copy"; copy.classList.remove("copied"); }, 1800);
  });

  head.append(lang, copy);

  const pre = document.createElement("pre");
  const codeEl = document.createElement("code");
  if (language) codeEl.className = `language-${language}`;
  codeEl.textContent = code;
  pre.append(codeEl);

  wrapper.append(head, pre);
  return wrapper;
}

function renderMarkdownInto(container, value) {
  const source = String(value ?? "");
  container.replaceChildren();
  const parts = source.split(/```([a-zA-Z0-9_+#.-]*)\n?([\s\S]*?)```/g);
  for (let i = 0; i < parts.length; i += 3) {
    const text = parts[i] || "";
    if (text.trim()) {
      const holder = document.createElement("div");
      holder.innerHTML = renderMarkdownText(text);
      while (holder.firstChild) container.append(holder.firstChild);
    }
    if (parts[i + 1] !== undefined) {
      container.append(buildCodeBlock(parts[i + 1], (parts[i + 2] || "").replace(/\n$/, "")));
    }
  }
  if (!container.childNodes.length) {
    const p = document.createElement("p");
    p.textContent = source;
    container.append(p);
  }
}

/* --------------------------------------------------------------------------
   Connection state
   -------------------------------------------------------------------------- */
function setConnected(connected) {
  const dot = $("statusDot");
  if (dot) dot.classList.toggle("online", connected);
  const text = $("connectionText");
  if (text) text.textContent = connected ? "Connected" : "Not connected";
  const state = $("accountState");
  if (state) state.textContent = connected ? "Secure session active" : "Connect API key";
  const logout = $("logoutButton");
  if (logout) logout.disabled = !connected;
}

function showAuth(message = "") {
  $("authModal").classList.remove("hidden");
  $("authError").textContent = message;
  $("apiKeyInput").value = "";
  window.setTimeout(() => $("apiKeyInput").focus(), 40);
}

function hideAuth() { $("authModal").classList.add("hidden"); }

async function connect(key) {
  apiKey = String(key || "").trim();
  if (!apiKey) { $("authError").textContent = "Paste your API key first."; return; }
  const button = $("connectButton");
  button.disabled = true;
  button.textContent = "Verifying…";
  try {
    const response = await fetch("/api/history", { headers: { Authorization: `Bearer ${apiKey}` } });
    let data = {};
    try { data = await response.json(); } catch { /* non-JSON */ }
    if (response.status === 401) throw new Error("That API key was not accepted. Check the Cloudflare AGENT_API_KEY secret.");
    if (!response.ok && response.status !== 503) throw new Error(data.error || "Could not connect.");
    sessionStorage.setItem(API_KEY_SLOT, apiKey);
    hideAuth();
    setConnected(true);
    showToast("Connected to ZERO AGENT.");
    loadRecentTasks();
    loadCapabilities();
    if (activePanel === "history") loadHistory();
    if (activePanel === "approvals") loadApprovals();
    if (activePanel === "goals") loadGoals();
    if (activePanel === "jobs") loadJobs();
    if (activePanel === "settings") renderSettings();
  } catch (error) {
    apiKey = "";
    $("authError").textContent = error.message;
  } finally {
    button.disabled = false;
    button.textContent = "Connect securely →";
  }
}

/* --------------------------------------------------------------------------
   Message construction
   -------------------------------------------------------------------------- */
function makeMessageAction(label, title, handler) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "message-action";
  button.textContent = label;
  button.title = title;
  button.setAttribute("aria-label", title);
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
  avatar.setAttribute("aria-hidden", "true");
  avatar.textContent = role === "user" ? "Y" : "Z";

  const content = document.createElement("div");
  content.className = "message-content";

  const label = document.createElement("div");
  label.className = "message-label";
  label.textContent = role === "user" ? "YOU" : "ZERO AGENT";

  const body = document.createElement("div");
  body.className = "message-body";
  body.dataset.raw = String(text ?? "");
  renderMarkdownInto(body, text);

  content.append(label, body);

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
      const ok = await copyText(body.dataset.raw || body.textContent || "");
      showToast(ok ? "Copied to clipboard." : "Clipboard access is unavailable in this browser.");
    }));
    if (role === "user") {
      actions.append(makeMessageAction("✎ Edit", "Edit this prompt", () => {
        const prompt = body.dataset.raw || body.textContent || "";
        let next = article.nextElementSibling;
        while (next) { const remove = next; next = next.nextElementSibling; remove.remove(); }
        article.remove();
        lastPrompt = "";
        switchPanel("chat");
        $("messageInput").value = prompt;
        $("messageInput").focus();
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

function setMessageText(article, value) {
  const body = article.querySelector(".message-body");
  if (!body) return;
  body.dataset.raw = String(value ?? "");
  renderMarkdownInto(body, value);
}

/* --------------------------------------------------------------------------
   Agent activity panel — driven by real plan/execution data
   -------------------------------------------------------------------------- */
const TOOL_LABELS = {
  calculator: "Calculate",
  datetime: "Check date & time",
  wikipedia_search: "Search Wikipedia",
  scholarly_search: "Search scholarly sources",
  web_search: "Search the web",
  think: "Synthesize findings",
  save_note: "Save note",
  browser_open: "Open page",
  browser_task: "Run page actions",
  browser_visual_inspect: "Inspect page visually",
  browser_limits: "Check browser limits"
};

function toolLabel(tool) {
  return TOOL_LABELS[tool] || String(tool || "task").replace(/_/g, " ");
}

function buildActivityPanel() {
  const panel = document.createElement("div");
  panel.className = "activity";
  panel.innerHTML = `
    <div class="activity-head">
      <span class="activity-title">Agent activity</span>
      <span class="activity-state running">running</span>
    </div>
    <div class="activity-progress"><div class="activity-progress-bar indeterminate"></div></div>
    <div class="activity-steps"></div>
    <div class="activity-foot"></div>
  `;
  return panel;
}

function setActivityState(panel, state, label) {
  const badge = panel.querySelector(".activity-state");
  if (!badge) return;
  badge.className = `activity-state ${state}`;
  badge.textContent = label || state;
}

function renderActivitySteps(panel, plan, execution) {
  const steps = panel.querySelector(".activity-steps");
  if (!steps) return;
  steps.replaceChildren();
  if (!Array.isArray(plan) || !plan.length) return;

  for (const task of plan) {
    const status = String(task.status || "pending");
    const row = document.createElement("div");
    row.className = `step ${status}`;

    const icon = document.createElement("span");
    icon.className = "step-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = status === "completed" ? "✓"
      : status === "failed" ? "✕"
      : status === "awaiting_approval" ? "!"
      : status === "running" ? "•"
      : "·";

    const body = document.createElement("div");
    body.className = "step-body";

    const name = document.createElement("span");
    name.className = "step-name";
    name.textContent = toolLabel(task.tool);

    const tool = document.createElement("span");
    tool.className = "step-tool";
    tool.textContent = task.tool || "task";

    const detail = document.createElement("div");
    detail.className = "step-detail";
    detail.textContent = status === "completed" ? "Completed"
      : status === "failed" ? "Failed"
      : status === "awaiting_approval" ? "Waiting for your approval"
      : status === "running" ? "Running…"
      : "Queued";

    body.append(name, tool, detail);
    row.append(icon, body);
    steps.append(row);
  }

  const bar = panel.querySelector(".activity-progress-bar");
  if (bar && execution && Number.isFinite(execution.total) && execution.total > 0) {
    bar.classList.remove("indeterminate");
    bar.style.width = `${Math.round((Number(execution.completed || 0) / execution.total) * 100)}%`;
  }
}

function renderActivityFoot(panel, data) {
  const foot = panel.querySelector(".activity-foot");
  if (!foot) return;
  foot.replaceChildren();

  const chip = (text, kind = "") => {
    const span = document.createElement("span");
    span.className = `meta-chip ${kind}`.trim();
    span.textContent = text;
    return span;
  };

  if (data.execution) {
    foot.append(chip(`${data.execution.completed || 0}/${data.execution.total || 0} steps`));
  }
  if (data.autonomy) {
    const status = String(data.autonomy.completion_status || "not evaluated");
    const kind = status === "complete" ? "ok" : status === "incomplete" ? "warn" : "";
    foot.append(chip(`completion: ${status.replace(/_/g, " ")}`, kind));
    if (Number.isFinite(data.autonomy.followup_rounds)) {
      foot.append(chip(`${data.autonomy.followup_rounds} follow-up round${data.autonomy.followup_rounds === 1 ? "" : "s"}`));
    }
  }
  if (data.quality_report) {
    const report = data.quality_report;
    foot.append(chip(`${report.evidence_records || 0} evidence records`));
    foot.append(chip(`${report.valid_source_citations || 0} valid citations`, (report.invalid_source_citations || 0) > 0 ? "warn" : "ok"));
    if (report.invalid_source_citations) foot.append(chip(`${report.invalid_source_citations} invalid citations`, "bad"));
  }
  if (data.evidence_verification?.status === "assessed") {
    const counts = data.evidence_verification.counts || {};
    foot.append(chip(`${counts.supported || 0} supported claims`, "ok"));
    if (counts.partially_supported) foot.append(chip(`${counts.partially_supported} partial`, "warn"));
    if (counts.unsupported) foot.append(chip(`${counts.unsupported} unsupported`, "warn"));
    if (counts.contradicted) foot.append(chip(`${counts.contradicted} contradicted`, "bad"));
  }
  if (data.fallback_used) foot.append(chip("direct answer fallback", "warn"));
}

/* --------------------------------------------------------------------------
   Result text — human readable, no fabricated content
   -------------------------------------------------------------------------- */
function resultText(data) {
  const pieces = [];
  if (data.action) pieces.push(`Status: ${String(data.action).replaceAll("_", " ")}`);
  if (data.result !== undefined) {
    pieces.push(typeof data.result === "string" ? data.result : JSON.stringify(data.result, null, 2));
  }
  if (data.error) pieces.push(data.error);
  if (data.approval) {
    pieces.push(`Approval needed: ${data.approval.message || "This action needs your permission."}\nTool: ${data.approval.tool || "unknown"}`);
  }
  if (data.execution) pieces.push(`Tasks completed: ${data.execution.completed}/${data.execution.total}`);
  if (data.quality_report) {
    pieces.push(`Quality checks: ${data.quality_report.evidence_records} evidence records · ${data.quality_report.valid_source_citations} valid citations · ${data.quality_report.invalid_source_citations} invalid citations`);
  }
  if (data.evidence_verification?.status === "assessed") {
    const counts = data.evidence_verification.counts || {};
    pieces.push(`Evidence review: ${data.evidence_verification.claims?.length || 0} claims assessed · ${counts.supported || 0} supported · ${counts.partially_supported || 0} partial · ${counts.unsupported || 0} unsupported · ${counts.contradicted || 0} contradicted (AI-assisted, not proof)`);
  }
  if (data.evidence_verification?.status === "assessed" && data.evidence_verification.source_diversity) {
    const diversity = data.evidence_verification.source_diversity;
    pieces.push(`Source diversity: ${diversity.distinct_source_urls || 0} original URLs across ${diversity.distinct_hostnames || 0} hostnames (hostname count is not proof of independent sources)`);
  }
  if (data.evidence_verification?.status === "assessed" && (data.evidence_verification.counts?.contradicted || 0) > 0) {
    pieces.push("Warning: the evidence review found claims with conflicting source evidence. Check the cited excerpts before relying on them.");
  }
  if (data.autonomy) {
    pieces.push(`Autonomy: ${data.autonomy.followup_rounds || 0} follow-up rounds · ${data.autonomy.completion_status || "not evaluated"} · budget ${data.autonomy.task_budget || "n/a"} tasks`);
  }
  if (Array.isArray(data.plan) && data.plan.length) {
    pieces.push("Plan:\n" + data.plan.map((task) => `• ${task.id}: ${task.tool} — ${task.status}`).join("\n"));
  }
  return pieces.join("\n\n") || "The agent returned a response without a displayable result.";
}

/* --------------------------------------------------------------------------
   Evidence / source cards
   -------------------------------------------------------------------------- */
function renderEvidence(article, records) {
  if (!Array.isArray(records) || !records.length) return;
  const valid = records.filter((record) => record && typeof record.title === "string" && typeof record.source_id === "string");
  if (!valid.length) return;

  const panel = document.createElement("details");
  panel.className = "evidence-panel";

  const discoveryCount = valid.filter((record) => record.discovery_only === true).length;
  const summary = document.createElement("summary");
  summary.textContent = `Research sources (${valid.length}) · ${valid.length - discoveryCount} original · ${discoveryCount} discovery-only`;
  panel.append(summary);

  const grid = document.createElement("div");
  grid.className = "source-grid";

  valid.slice(0, 12).forEach((record, index) => {
    const href = typeof record.url === "string" ? safeHttpsUrl(record.url) : "";
    const card = document.createElement(href ? "a" : "div");
    card.className = "source-card" + (record.discovery_only === true ? " discovery-only" : "");
    if (href) {
      card.href = href;
      card.target = "_blank";
      card.rel = "noopener noreferrer";
    }

    const top = document.createElement("div");
    top.className = "source-top";

    const badge = document.createElement("span");
    badge.className = "source-index";
    badge.textContent = String(index + 1);

    const title = document.createElement("span");
    title.className = "source-title";
    title.textContent = record.title;

    top.append(badge, title);

    const host = href ? hostOf(href) : "";
    if (host) {
      const hostEl = document.createElement("span");
      hostEl.className = "source-host";
      hostEl.textContent = host;
      top.append(hostEl);
    }

    card.append(top);

    const metaBits = [
      record.provider,
      Number.isInteger(record.year) ? String(record.year) : null,
      record.retrieved_at ? `Retrieved ${formatDate(record.retrieved_at)}` : null,
      record.discovery_only === true ? "Discovery only — not claim support" : "Original source"
    ].filter(Boolean);

    if (metaBits.length) {
      const meta = document.createElement("div");
      meta.className = "source-meta";
      for (const bit of metaBits) {
        const span = document.createElement("span");
        span.textContent = bit;
        meta.append(span);
      }
      card.append(meta);
    }

    if (typeof record.excerpt === "string" && record.excerpt.trim()) {
      const excerpt = document.createElement("p");
      excerpt.className = "source-excerpt";
      excerpt.textContent = record.excerpt;
      card.append(excerpt);
    }

    if (href) {
      const open = document.createElement("span");
      open.className = "source-open";
      open.textContent = "Open source ↗";
      card.append(open);
    }

    grid.append(card);
  });

  panel.append(grid);
  const container = article.querySelector(".message-content") || article;
  container.append(panel);
}

/* --------------------------------------------------------------------------
   Approval request card inside a message
   -------------------------------------------------------------------------- */
function renderApprovalRequest(article, data) {
  if (!data.approval) return;
  const card = document.createElement("div");
  card.className = "approval-request";

  const heading = document.createElement("h4");
  heading.textContent = "◇ Approval required";

  const copy = document.createElement("p");
  copy.textContent = `${data.approval.message || "This action needs your permission."} Tool: ${data.approval.tool || "unknown"}. No action was performed.`;

  card.append(heading, copy);

  if (data.approval_id) {
    const actions = document.createElement("div");
    actions.className = "approval-actions";

    for (const decision of ["approve", "reject"]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = decision === "approve" ? "primary-button compact" : "subtle-button";
      button.textContent = decision === "approve" ? "Approve" : "Reject";
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          const result = await api(`/api/approvals/${encodeURIComponent(data.approval_id)}/${decision}`, { method: "POST", body: "{}" });
          showToast(result.status || "Approval updated");
          card.remove();
          loadApprovals();
        } catch (error) {
          showToast(error.message);
          button.disabled = false;
        }
      });
      actions.append(button);
    }
    card.append(actions);
  } else {
    const note = document.createElement("p");
    note.textContent = "This approval could not be saved to the workspace, so it can only be reviewed from the Approvals panel once persistence is configured.";
    card.append(note);
  }

  const container = article.querySelector(".message-content") || article;
  container.append(card);
}

/* --------------------------------------------------------------------------
   Attachments — real text extraction, honest about image limits
   -------------------------------------------------------------------------- */
function renderAttachmentTray() {
  const tray = $("attachmentTray");
  if (!tray) return;
  tray.replaceChildren();
  tray.hidden = attachments.length === 0;

  attachments.forEach((item, index) => {
    const chip = document.createElement("span");
    chip.className = "attachment-chip";

    if (item.previewUrl) {
      const img = document.createElement("img");
      img.src = item.previewUrl;
      img.alt = "";
      chip.append(img);
    }

    const name = document.createElement("span");
    name.className = "attachment-name";
    name.textContent = item.name;

    const size = document.createElement("span");
    size.className = "attachment-size";
    size.textContent = formatBytes(item.size);

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "attachment-remove";
    remove.setAttribute("aria-label", `Remove ${item.name}`);
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      attachments.splice(index, 1);
      renderAttachmentTray();
    });

    chip.append(name, size, remove);
    tray.append(chip);
  });
}

function isTextFile(file) {
  if (file.type.startsWith("text/")) return true;
  return /\.(txt|md|markdown|csv|json|js|mjs|ts|tsx|jsx|py|html|css|xml|yml|yaml|log)$/i.test(file.name);
}

async function addFiles(fileList) {
  const files = Array.from(fileList || []);
  for (const file of files) {
    if (attachments.length >= MAX_ATTACHMENTS) {
      showToast(`You can attach up to ${MAX_ATTACHMENTS} files per message.`);
      break;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      showToast(`${file.name} is larger than ${formatBytes(MAX_ATTACHMENT_BYTES)} and was skipped.`);
      continue;
    }

    if (file.type.startsWith("image/")) {
      attachments.push({
        name: file.name,
        size: file.size,
        kind: "image",
        previewUrl: URL.createObjectURL(file),
        text: null
      });
      continue;
    }

    if (!isTextFile(file)) {
      showToast(`${file.name} is not a text file. Only text and image previews are supported.`);
      continue;
    }

    try {
      const text = await file.text();
      attachments.push({
        name: file.name,
        size: file.size,
        kind: "text",
        previewUrl: null,
        text: text.slice(0, MAX_TEXT_ATTACHMENT_CHARS),
        truncated: text.length > MAX_TEXT_ATTACHMENT_CHARS
      });
    } catch {
      showToast(`Could not read ${file.name}.`);
    }
  }
  renderAttachmentTray();
}

function composeOutgoingMessage(rawText) {
  const textParts = [];
  const imageNames = [];

  for (const item of attachments) {
    if (item.kind === "text" && item.text) {
      textParts.push(
        `--- Attached file: ${item.name}${item.truncated ? " (truncated)" : ""} ---\n${item.text}\n--- End of ${item.name} ---`
      );
    } else if (item.kind === "image") {
      imageNames.push(item.name);
    }
  }

  let message = rawText;
  if (textParts.length) message += `\n\n${textParts.join("\n\n")}`;
  if (imageNames.length) {
    message += `\n\n[Attached images: ${imageNames.join(", ")}. This Worker's /api/agent endpoint accepts text only, so image contents were not transmitted.]`;
  }
  return message;
}

/* --------------------------------------------------------------------------
   Send / stop
   -------------------------------------------------------------------------- */
function setBusy(value) {
  busy = value;
  const send = $("sendButton");
  const stop = $("stopButton");
  const composer = $("composer");
  const mode = $("agentMode");
  if (send) send.disabled = value;
  if (stop) stop.hidden = !value;
  if (composer) composer.classList.toggle("is-busy", value);
  if (mode) mode.classList.toggle("is-busy", value);
}

async function sendMessage(text, options = {}) {
  if (!text.trim() || busy) return;
  if (!apiKey) { showAuth(); return; }

  const cleanText = text.trim();
  const outgoing = composeOutgoingMessage(cleanText);

  if (options.appendUser !== false) addMessage("user", cleanText);
  if (options.clearInput !== false) {
    $("messageInput").value = "";
    $("messageInput").style.height = "auto";
  }
  lastPrompt = cleanText;

  const pending = addMessage("assistant", "", "AGENT WORKING");
  const body = pending.querySelector(".message-body");
  body.replaceChildren();

  const activity = buildActivityPanel();
  const content = pending.querySelector(".message-content");
  content.insertBefore(activity, content.querySelector(".message-meta"));

  setBusy(true);
  activeController = new AbortController();
  const startedAt = Date.now();

  try {
    const response = await fetch("/api/agent", {
      method: "POST",
      headers: authHeaders(true),
      body: JSON.stringify({ message: outgoing }),
      signal: activeController.signal
    });

    let data;
    try { data = await response.json(); }
    catch { throw new Error(`Server returned HTTP ${response.status}.`); }

    if (!response.ok) {
      const error = new Error(data.error || `Request failed (HTTP ${response.status}).`);
      error.status = response.status;
      throw error;
    }

    setMessageText(pending, resultText(data));
    renderActivitySteps(activity, data.plan, data.execution);
    renderActivityFoot(activity, data);

    const failed = data.action === "failed";
    const waiting = data.action === "approval_required";
    setActivityState(activity, failed ? "failed" : waiting ? "waiting" : "done",
      failed ? "failed" : waiting ? "approval" : "complete");

    const bar = activity.querySelector(".activity-progress-bar");
    if (bar) {
      bar.classList.remove("indeterminate");
      bar.style.width = "100%";
      if (failed) bar.style.background = "var(--danger)";
      if (waiting) bar.style.background = "var(--warning)";
    }

    renderEvidence(pending, data.evidence_ledger);
    renderApprovalRequest(pending, data);

    const meta = pending.querySelector(".message-meta");
    if (meta) {
      meta.replaceChildren();
      const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
      const bits = [];
      if (data.approval_id) bits.push(`Approval ID: ${data.approval_id}`);
      else if (data.execution) bits.push(`Completed ${data.execution.completed} of ${data.execution.total} tasks`);
      else bits.push("Task finished");
      bits.push(`${elapsed}s`);
      for (const bit of bits) {
        const chip = document.createElement("span");
        chip.className = "meta-chip";
        chip.textContent = bit;
        meta.append(chip);
      }
    }

    if (data.action === "approval_required") showToast("This task is waiting for your approval.");
    if (data.action === "failed") showToast("The agent could not finish this task.");
    loadRecentTasks();
  } catch (error) {
    if (error.name === "AbortError") {
      setMessageText(pending, "Stopped by you. The request was cancelled in this browser; the Worker may still finish work it already started.");
      setActivityState(activity, "failed", "stopped");
      const bar = activity.querySelector(".activity-progress-bar");
      if (bar) { bar.classList.remove("indeterminate"); bar.style.width = "100%"; bar.style.background = "var(--text-tertiary)"; }
      const meta = pending.querySelector(".message-meta");
      if (meta) meta.textContent = "Cancelled";
    } else {
      setMessageText(pending, error.message);
      setActivityState(activity, "failed", "failed");
      const bar = activity.querySelector(".activity-progress-bar");
      if (bar) { bar.classList.remove("indeterminate"); bar.style.width = "100%"; bar.style.background = "var(--danger)"; }
      const meta = pending.querySelector(".message-meta");
      if (meta) meta.textContent = error.status === 401 ? "Authentication failed — reconnect with the current API key." : "Request failed";
      if (error.status === 401) {
        sessionStorage.removeItem(API_KEY_SLOT);
        apiKey = "";
        setConnected(false);
        showAuth("Your session expired. Reconnect with the current API key.");
      }
    }
  } finally {
    activeController = null;
    setBusy(false);
    for (const item of attachments) if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    attachments = [];
    renderAttachmentTray();
    $("messageInput").focus();
  }
}

/* --------------------------------------------------------------------------
   Recent tasks / history
   -------------------------------------------------------------------------- */
async function loadRecentTasks() {
  const list = $("recentChats");
  if (!list || !apiKey) return;
  try {
    const data = await api("/api/history");
    recentRuns = Array.isArray(data.runs) ? data.runs.slice(0, 30) : [];
    renderRecentTasks($("historySearch")?.value || "");
  } catch {
    list.replaceChildren();
    const empty = document.createElement("p");
    empty.className = "recent-empty";
    empty.textContent = "History is temporarily unavailable.";
    list.append(empty);
  }
}

function renderRecentTasks(query = "") {
  const list = $("recentChats");
  if (!list) return;
  list.replaceChildren();
  const normalized = query.trim().toLowerCase();
  const matches = recentRuns.filter((run) => String(run.goal || "").toLowerCase().includes(normalized));

  if (!matches.length) {
    const empty = document.createElement("p");
    empty.className = "recent-empty";
    empty.textContent = normalized ? "No matching saved tasks." : "Your saved tasks will appear here.";
    list.append(empty);
    return;
  }

  for (const run of matches.slice(0, 15)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "recent-task" + (run.id && run.id === currentRunId ? " active" : "");
    button.textContent = run.goal || "Untitled task";
    button.title = run.goal || "";
    button.addEventListener("click", () => restoreSavedRun(run));
    list.append(button);
  }
}

function restoreSavedRun(run) {
  $("messages").replaceChildren();
  lastPrompt = String(run.goal || "");
  currentRunId = run.id || null;
  switchPanel("chat");
  addMessage("user", lastPrompt);

  const saved = run.result && typeof run.result === "object" ? run.result : null;
  let answer = saved
    ? (saved.answer || saved.result || saved.error || "Run details were saved, but no response text is available.")
    : (typeof run.result === "string" ? run.result : JSON.stringify(run.result, null, 2));
  if (typeof answer !== "string") answer = JSON.stringify(answer, null, 2);

  const reply = addMessage("assistant", answer, `${run.status || "saved"} · ${formatDate(run.created_at)}`);
  if (saved?.evidence_ledger) renderEvidence(reply, saved.evidence_ledger);
  if (saved?.plan) {
    const activity = buildActivityPanel();
    const content = reply.querySelector(".message-content");
    content.insertBefore(activity, content.querySelector(".message-meta"));
    renderActivitySteps(activity, saved.plan, saved.execution);
    renderActivityFoot(activity, saved);
    setActivityState(activity, saved.action === "failed" ? "failed" : "done", saved.action === "failed" ? "failed" : "complete");
    const bar = activity.querySelector(".activity-progress-bar");
    if (bar) { bar.classList.remove("indeterminate"); bar.style.width = "100%"; }
  }
}

/* --------------------------------------------------------------------------
   Panels
   -------------------------------------------------------------------------- */
function switchPanel(panel) {
  if (!PANELS.includes(panel)) return;
  activePanel = panel;
  clearInterval(jobsRefreshTimer);
  jobsRefreshTimer = 0;

  for (const id of PANELS) {
    const view = $(`${id}View`);
    if (view) view.classList.toggle("hidden", id !== panel);
    const nav = document.querySelector(`[data-panel="${id}"]`);
    if (nav) nav.classList.toggle("active", id === panel);
  }

  const title = $("topTitle");
  if (title) {
    const label = panel === "chat" ? "Chat" : panel[0].toUpperCase() + panel.slice(1);
    title.firstChild.textContent = `${label} `;
  }

  closeSidebar();

  if (panel === "history") loadHistory();
  if (panel === "research") loadResearch();
  if (panel === "browser") loadBrowser();
  if (panel === "approvals") loadApprovals();
  if (panel === "goals") loadGoals();
  if (panel === "settings") renderSettings();
  if (panel === "jobs") {
    loadJobs();
    jobsRefreshTimer = window.setInterval(() => {
      if (activePanel === "jobs" && !document.hidden) loadJobs();
    }, 15000);
  }
}

function makeEmpty(target, message) {
  const p = document.createElement("p");
  p.className = "empty-state";
  p.textContent = message;
  target.append(p);
}

async function loadHistory() {
  const list = $("historyList");
  list.replaceChildren();
  try {
    const data = await api("/api/history");
    if (!data.runs?.length) return makeEmpty(list, "No saved runs yet. Your completed tasks will appear here.");
    for (const run of data.runs) {
      const card = document.createElement("article");
      card.className = "data-card";

      const title = document.createElement("h3");
      title.textContent = run.goal || "Untitled task";

      const meta = document.createElement("p");
      meta.textContent = `${run.status || "saved"} · ${formatDate(run.created_at)}`;

      const detail = document.createElement("pre");
      const saved = run.result && typeof run.result === "object" ? run.result : null;
      detail.textContent = saved
        ? (saved.answer || saved.error || "Run details saved.")
        : (typeof run.result === "string" ? run.result : JSON.stringify(run.result, null, 2));

      card.append(title, meta, detail);
      if (saved?.evidence_ledger) renderEvidence(card, saved.evidence_ledger);
      list.append(card);
    }
  } catch (error) { makeEmpty(list, error.message); }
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
    heading.textContent = `${records.length} unique source records from ${runs.length} saved runs.`;
    list.append(heading);

    for (const record of records) {
      const card = document.createElement("article");
      card.className = "data-card";

      const title = document.createElement("h3");
      title.textContent = record.title;

      const meta = document.createElement("p");
      meta.textContent = [record.provider, record.year, record.retrieved_at ? `Retrieved ${formatDate(record.retrieved_at)}` : null, record.source_id].filter(Boolean).join(" · ");

      const goal = document.createElement("p");
      goal.textContent = `Research task: ${String(record.run_goal || "Saved run")}`;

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
        if (!record || typeof record.source_id !== "string" || !String(record.provider || "").startsWith("Browser Run")) continue;
        const identity = `${record.source_id}|${String(record.url || "")}`;
        if (seen.has(identity)) continue;
        seen.add(identity);
        records.push({ ...record, run_goal: run.goal, run_created_at: run.created_at });
      }
    }

    if (!records.length) return makeEmpty(list, "No browser activity saved yet. Inspect a page during a research task to see it here.");

    const heading = document.createElement("p");
    heading.className = "empty-state";
    heading.textContent = `${records.length} inspected page or visual records.`;
    list.append(heading);

    for (const record of records) {
      const card = document.createElement("article");
      card.className = "data-card";

      const title = document.createElement("h3");
      title.textContent = record.title;

      const meta = document.createElement("p");
      meta.textContent = [record.provider, record.retrieved_at ? `Retrieved ${formatDate(record.retrieved_at)}` : null, record.source_id].filter(Boolean).join(" · ");

      const goal = document.createElement("p");
      goal.textContent = `Research task: ${String(record.run_goal || "Saved run")}`;

      card.append(title, meta, goal);
      renderEvidence(card, [record]);
      list.append(card);
    }
  } catch (error) { makeEmpty(list, error.message); }
}

async function loadApprovals() {
  const list = $("approvalsList");
  list.replaceChildren();
  try {
    const data = await api("/api/approvals");
    const pending = (data.approvals || []).filter((item) => item.status === "pending");
    const count = $("approvalCount");
    if (count) count.textContent = pending.length ? String(pending.length) : "";

    if (!data.approvals?.length) return makeEmpty(list, "No approval requests yet.");

    for (const item of data.approvals) {
      const card = document.createElement("article");
      card.className = "data-card";

      const title = document.createElement("h3");
      title.textContent = item.goal || "Approval request";

      const meta = document.createElement("p");
      meta.textContent = `Tool: ${item.tool} · Status: ${item.status}`;

      card.append(title, meta);

      if (item.status === "pending") {
        const actions = document.createElement("div");
        actions.className = "approval-actions";
        for (const decision of ["approve", "reject"]) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = decision === "approve" ? "primary-button compact" : "subtle-button";
          button.textContent = decision === "approve" ? "Approve" : "Reject";
          button.addEventListener("click", async () => {
            button.disabled = true;
            try {
              const result = await api(`/api/approvals/${encodeURIComponent(item.id)}/${decision}`, { method: "POST", body: "{}" });
              showToast(result.status || "Approval updated");
              loadApprovals();
            } catch (error) {
              showToast(error.message);
              button.disabled = false;
            }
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
  const list = $("goalsList");
  list.replaceChildren();
  try {
    const data = await api("/api/goals");
    if (!data.goals?.length) return makeEmpty(list, "No goals saved yet. Add one above.");

    for (const goal of data.goals) {
      const card = document.createElement("article");
      card.className = "data-card goal-card";

      const title = document.createElement("h3");
      title.textContent = goal.title;

      const meta = document.createElement("p");
      meta.textContent = `Status: ${goal.status}`;

      card.append(title, meta);

      if (goal.description) {
        const description = document.createElement("p");
        description.className = "goal-description";
        description.textContent = goal.description;
        card.append(description);
      }

      const actions = document.createElement("div");
      actions.className = "approval-actions";

      const nextStatus = goal.status === "active" ? "paused" : "active";
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "subtle-button";
      toggle.textContent = goal.status === "active" ? "Pause" : "Resume";
      toggle.disabled = goal.status === "completed";
      toggle.addEventListener("click", async () => {
        toggle.disabled = true;
        try {
          await api(`/api/goals/${encodeURIComponent(goal.id)}`, { method: "PATCH", body: JSON.stringify({ status: nextStatus }) });
          loadGoals();
        } catch (error) { showToast(error.message); toggle.disabled = false; }
      });

      const complete = document.createElement("button");
      complete.type = "button";
      complete.className = "primary-button compact";
      complete.textContent = "Complete";
      complete.disabled = goal.status === "completed";
      complete.addEventListener("click", async () => {
        complete.disabled = true;
        try {
          await api(`/api/goals/${encodeURIComponent(goal.id)}`, { method: "PATCH", body: JSON.stringify({ status: "completed" }) });
          loadGoals();
        } catch (error) { showToast(error.message); complete.disabled = false; }
      });

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "subtle-button";
      remove.textContent = "Delete";
      remove.addEventListener("click", async () => {
        if (!window.confirm("Delete this goal?")) return;
        remove.disabled = true;
        try {
          await api(`/api/goals/${encodeURIComponent(goal.id)}`, { method: "DELETE" });
          loadGoals();
        } catch (error) { showToast(error.message); remove.disabled = false; }
      });

      actions.append(toggle, complete, remove);
      card.append(actions);
      list.append(card);
    }
  } catch (error) { makeEmpty(list, error.message); }
}

async function loadJobs() {
  const list = $("jobsList");
  list.replaceChildren();
  try {
    const data = await api("/api/jobs");
    if (!data.jobs?.length) return makeEmpty(list, "No background jobs yet. Queue a task above.");

    for (const job of data.jobs) {
      const card = document.createElement("article");
      card.className = "data-card job-card";

      const title = document.createElement("h3");
      title.textContent = job.goal || "Background task";

      const progressText = job.progress && job.progress.total ? ` · Progress ${job.progress.completed}/${job.progress.total}` : "";
      const meta = document.createElement("p");
      meta.textContent = `${job.status}${progressText} · ${formatDate(job.created_at)} · Attempt ${job.attempt_count || 0}/${job.max_attempts || 3} · ID ${job.id}`;

      card.append(title, meta);

      if (job.last_error) {
        const error = document.createElement("p");
        error.className = "job-error";
        error.textContent = `Last error: ${job.last_error}`;
        card.append(error);
      }

      if (job.result) {
        const detail = document.createElement("pre");
        const saved = job.result;
        detail.textContent = saved.result || saved.error || JSON.stringify(saved, null, 2);
        card.append(detail);
      }

      if (job.status === "pending") {
        const actions = document.createElement("div");
        actions.className = "approval-actions";
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "subtle-button";
        cancel.textContent = "Cancel";
        cancel.addEventListener("click", async () => {
          cancel.disabled = true;
          try {
            await api(`/api/jobs/${encodeURIComponent(job.id)}`, { method: "DELETE" });
            showToast("Job cancelled.");
            loadJobs();
          } catch (error) { showToast(error.message); cancel.disabled = false; }
        });
        actions.append(cancel);
        card.append(actions);
      }

      if (job.result?.evidence_ledger) renderEvidence(card, job.result.evidence_ledger);
      list.append(card);
    }
  } catch (error) { makeEmpty(list, error.message); }
}

/* --------------------------------------------------------------------------
   Settings
   -------------------------------------------------------------------------- */
async function loadCapabilities() {
  if (!apiKey) return null;
  try {
    const response = await fetch("/api/diagnostics/tools", { headers: authHeaders(false) });
    if (!response.ok) return null;
    const data = await response.json();
    serverCapabilities = data;
    return data;
  } catch { return null; }
}

function settingRow(title, description, control) {
  const row = document.createElement("div");
  row.className = "setting-row";

  const copy = document.createElement("div");
  copy.className = "setting-copy";
  const b = document.createElement("b");
  b.textContent = title;
  const small = document.createElement("small");
  small.textContent = description;
  copy.append(b, small);

  const holder = document.createElement("div");
  holder.className = "setting-control";
  if (control) holder.append(control);

  row.append(copy, holder);
  return row;
}

function buildSegmented(options, current, onSelect) {
  const group = document.createElement("div");
  group.className = "segmented";
  group.setAttribute("role", "group");
  for (const option of options) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = option.label;
    button.setAttribute("aria-pressed", String(option.value === current));
    button.addEventListener("click", () => {
      for (const sibling of group.children) sibling.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
      onSelect(option.value);
    });
    group.append(button);
  }
  return group;
}

function buildSwitch(checked, onChange) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "switch";
  button.setAttribute("role", "switch");
  button.setAttribute("aria-checked", String(checked));
  button.setAttribute("aria-label", checked ? "Enabled" : "Disabled");
  button.addEventListener("click", () => {
    const next = button.getAttribute("aria-checked") !== "true";
    button.setAttribute("aria-checked", String(next));
    button.setAttribute("aria-label", next ? "Enabled" : "Disabled");
    onChange(next);
  });
  return button;
}

function readPrivacy() {
  try {
    const value = JSON.parse(localStorage.getItem(PRIVACY_SLOT) || "{}");
    return {
      saveHistory: value.saveHistory !== false,
      showSources: value.showSources !== false
    };
  } catch { return { saveHistory: true, showSources: true }; }
}

function writePrivacy(next) {
  try { localStorage.setItem(PRIVACY_SLOT, JSON.stringify(next)); } catch { /* storage unavailable */ }
}

function renderSettings() {
  const list = $("settingsList");
  if (!list) return;
  list.replaceChildren();

  const theme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
  const privacy = readPrivacy();

  /* Appearance */
  const appearance = document.createElement("section");
  appearance.className = "settings-group";
  const appearanceTitle = document.createElement("h2");
  appearanceTitle.textContent = "Appearance";
  appearance.append(appearanceTitle);
  appearance.append(settingRow(
    "Theme",
    "Dark is the default premium interface. Your choice is stored in this browser.",
    buildSegmented(
      [{ label: "Dark", value: "dark" }, { label: "Light", value: "light" }],
      theme,
      (value) => applyTheme(value)
    )
  ));
  appearance.append(settingRow(
    "Sidebar",
    "Collapse the navigation rail on desktop. Mobile always uses the slide-over panel.",
    buildSegmented(
      [{ label: "Expanded", value: "expanded" }, { label: "Collapsed", value: "collapsed" }],
      document.getElementById("appShell").classList.contains("sidebar-collapsed") ? "collapsed" : "expanded",
      (value) => setSidebarCollapsed(value === "collapsed")
    )
  ));
  list.append(appearance);

  /* Connection */
  const connection = document.createElement("section");
  connection.className = "settings-group";
  const connectionTitle = document.createElement("h2");
  connectionTitle.textContent = "Connection & API";
  connection.append(connectionTitle);
  connection.append(settingRow(
    "API key",
    apiKey ? "A key is active for this browser tab only. It is never written to disk." : "No key is active. Connect to use the agent.",
    (() => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "subtle-button";
      button.textContent = apiKey ? "Replace key" : "Connect";
      button.addEventListener("click", () => showAuth());
      return button;
    })()
  ));
  connection.append(settingRow(
    "Endpoint",
    "All requests go to this origin's existing Worker routes. No third-party endpoint is used.",
    (() => {
      const span = document.createElement("span");
      span.className = "capability";
      span.textContent = "/api/agent";
      return span;
    })()
  ));
  connection.append(settingRow(
    "Disconnect",
    "Clears the key from this tab's session storage.",
    (() => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "subtle-button";
      button.textContent = "Disconnect";
      button.disabled = !apiKey;
      button.addEventListener("click", () => {
        sessionStorage.removeItem(API_KEY_SLOT);
        apiKey = "";
        setConnected(false);
        renderSettings();
        showAuth();
      });
      return button;
    })()
  ));
  list.append(connection);

  /* Privacy */
  const privacyGroup = document.createElement("section");
  privacyGroup.className = "settings-group";
  const privacyTitle = document.createElement("h2");
  privacyTitle.textContent = "Privacy";
  privacyGroup.append(privacyTitle);
  privacyGroup.append(settingRow(
    "Show research sources",
    "Display the source cards and citation chips returned by the agent.",
    buildSwitch(privacy.showSources, (value) => {
      writePrivacy({ ...readPrivacy(), showSources: value });
      showToast(value ? "Source cards enabled." : "Source cards hidden.");
    })
  ));
  privacyGroup.append(settingRow(
    "Keep local conversation view",
    "Remember the messages you see in this tab so a refresh restores the view. Server-side run history is controlled by the Worker's D1 binding.",
    buildSwitch(privacy.saveHistory, (value) => {
      writePrivacy({ ...readPrivacy(), saveHistory: value });
      if (!value) {
        try { localStorage.removeItem("zero_agent_local_view"); } catch { /* ignore */ }
      }
      showToast(value ? "Local view will be kept." : "Local view cleared.");
    })
  ));
  privacyGroup.append(settingRow(
    "Clear local data",
    "Removes the stored theme, sidebar and privacy preferences from this browser.",
    (() => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "subtle-button";
      button.textContent = "Clear";
      button.addEventListener("click", () => {
        try {
          localStorage.removeItem(THEME_SLOT);
          localStorage.removeItem(SIDEBAR_SLOT);
          localStorage.removeItem(PRIVACY_SLOT);
          localStorage.removeItem("zero_agent_local_view");
        } catch { /* ignore */ }
        showToast("Local preferences cleared.");
        renderSettings();
      });
      return button;
    })()
  ));
  list.append(privacyGroup);

  /* Agent configuration (read-only, from the Worker) */
  const agent = document.createElement("section");
  agent.className = "settings-group";
  const agentTitle = document.createElement("h2");
  agentTitle.textContent = "Agent configuration";
  agent.append(agentTitle);

  const tools = Array.isArray(serverCapabilities?.registered_tools) ? serverCapabilities.registered_tools : null;
  const capabilityList = document.createElement("div");
  capabilityList.className = "capability-list";

  if (tools && tools.length) {
    for (const tool of tools) {
      const chip = document.createElement("span");
      chip.className = "capability";
      chip.textContent = tool.name;
      chip.title = `Permission: ${tool.permission || "standard"}`;
      capabilityList.append(chip);
    }
  } else {
    const chip = document.createElement("span");
    chip.className = "capability off";
    chip.textContent = apiKey ? "Tool registry unavailable" : "Connect to load the tool registry";
    capabilityList.append(chip);
  }
  agent.append(capabilityList);

  agent.append(settingRow(
    "Model selection",
    "The model is chosen by the Worker (AI_MODEL variable, default @cf/google/gemma-4-26b-a4b-it). It is not switchable from the browser, so no selector is shown.",
    (() => {
      const span = document.createElement("span");
      span.className = "capability off";
      span.textContent = "server-side";
      return span;
    })()
  ));
  agent.append(settingRow(
    "Agent mode",
    "Autonomous plan execution with bounded follow-up rounds. Approval-gated tools pause until you decide.",
    (() => {
      const span = document.createElement("span");
      span.className = "capability";
      span.textContent = "autonomous";
      return span;
    })()
  ));
  list.append(agent);

  /* About */
  const about = document.createElement("section");
  about.className = "settings-group";
  const aboutTitle = document.createElement("h2");
  aboutTitle.textContent = "About";
  about.append(aboutTitle);
  about.append(settingRow("Version", "ZERO AGENT v3.0.0 · Teamily UI redesign", (() => {
    const span = document.createElement("span");
    span.className = "capability";
    span.textContent = "v3.0.0";
    return span;
  })()));
  about.append(settingRow("Install", "Install ZERO AGENT as a PWA from your browser menu.", (() => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "subtle-button";
    button.textContent = "Install";
    button.addEventListener("click", () => {
      if (deferredInstallPrompt) deferredInstallPrompt.prompt();
      else showToast("Use your browser menu → Install app / Add to Home screen.");
    });
    return button;
  })()));
  list.append(about);
}

/* --------------------------------------------------------------------------
   Theme & sidebar
   -------------------------------------------------------------------------- */
function applyTheme(theme) {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (theme === "light") {
    document.documentElement.dataset.theme = "light";
    if (meta) meta.setAttribute("content", "#f7f6fb");
    $("themeToggle")?.setAttribute("aria-label", "Switch to dark theme");
  } else {
    delete document.documentElement.dataset.theme;
    if (meta) meta.setAttribute("content", "#08070c");
    $("themeToggle")?.setAttribute("aria-label", "Switch to light theme");
  }
  try { localStorage.setItem(THEME_SLOT, theme); } catch { /* ignore */ }
}

function setSidebarCollapsed(collapsed) {
  $("appShell").classList.toggle("sidebar-collapsed", collapsed);
  try { localStorage.setItem(SIDEBAR_SLOT, collapsed ? "1" : "0"); } catch { /* ignore */ }
  const button = $("sidebarCollapse");
  if (button) button.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
}

function setSidebarOpenState(open) {
  const menu = $("mobileMenu");
  if (!menu) return;
  menu.setAttribute("aria-expanded", String(open));
  menu.setAttribute("aria-label", open ? "Close menu" : "Open menu");
}

function openSidebar() {
  if (!apiKey) return;
  const sidebar = $("sidebar");
  const scrim = $("sidebarScrim");
  scrim.hidden = false;
  requestAnimationFrame(() => scrim.classList.add("visible"));
  sidebar.classList.add("open");
  setSidebarOpenState(true);
}

function closeSidebar() {
  const sidebar = $("sidebar");
  const scrim = $("sidebarScrim");
  sidebar.classList.remove("open");
  scrim.classList.remove("visible");
  window.setTimeout(() => { if (!sidebar.classList.contains("open")) scrim.hidden = true; }, 220);
  setSidebarOpenState(false);
}

/* --------------------------------------------------------------------------
   Event wiring
   -------------------------------------------------------------------------- */
function wireEvents() {
  $("authForm").addEventListener("submit", (event) => {
    event.preventDefault();
    connect($("apiKeyInput").value);
  });

  $("composer").addEventListener("submit", (event) => {
    event.preventDefault();
    sendMessage($("messageInput").value);
  });

  $("messageInput").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      $("composer").requestSubmit();
    }
  });

  $("messageInput").addEventListener("input", () => {
    const input = $("messageInput");
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  });

  $("stopButton").addEventListener("click", () => {
    if (activeController) {
      activeController.abort();
      showToast("Stopping the request…");
    }
  });

  $("attachButton").addEventListener("click", () => $("fileInput").click());
  $("fileInput").addEventListener("change", async (event) => {
    await addFiles(event.target.files);
    event.target.value = "";
  });

  $("newChat").addEventListener("click", () => {
    $("messages").replaceChildren();
    $("welcome").classList.remove("hidden");
    lastPrompt = "";
    currentRunId = null;
    $("messageInput").value = "";
    $("messageInput").style.height = "auto";
    switchPanel("chat");
    $("messageInput").focus();
  });

  $("historySearch").addEventListener("input", (event) => renderRecentTasks(event.target.value));

  $("themeToggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    applyTheme(next);
    if (activePanel === "settings") renderSettings();
  });

  document.querySelectorAll("[data-panel]").forEach((button) => {
    button.addEventListener("click", () => switchPanel(button.dataset.panel));
  });

  document.querySelectorAll("[data-prompt]").forEach((button) => {
    button.addEventListener("click", () => sendMessage(button.dataset.prompt));
  });

  $("refreshHistory").addEventListener("click", loadHistory);
  $("refreshResearch").addEventListener("click", loadResearch);
  $("refreshBrowser").addEventListener("click", loadBrowser);
  $("refreshApprovals").addEventListener("click", loadApprovals);
  $("refreshGoals").addEventListener("click", loadGoals);
  $("refreshJobs").addEventListener("click", loadJobs);
  $("refreshSettings").addEventListener("click", async () => {
    await loadCapabilities();
    renderSettings();
  });

  $("jobForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $("jobForm").querySelector("button[type=submit]");
    button.disabled = true;
    try {
      const created = await api("/api/jobs", { method: "POST", body: JSON.stringify({ message: $("jobMessage").value }) });
      $("jobForm").reset();
      showToast(`Queued job ${String(created.job?.id || "").slice(0, 8)}.`);
      loadJobs();
    } catch (error) { showToast(error.message); }
    finally { button.disabled = false; }
  });

  $("goalForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = $("goalForm").querySelector("button[type=submit]");
    button.disabled = true;
    try {
      await api("/api/goals", {
        method: "POST",
        body: JSON.stringify({ title: $("goalTitle").value, description: $("goalDescription").value, status: "active" })
      });
      $("goalForm").reset();
      showToast("Goal saved.");
      loadGoals();
    } catch (error) { showToast(error.message); }
    finally { button.disabled = false; }
  });

  $("logoutButton").addEventListener("click", () => {
    sessionStorage.removeItem(API_KEY_SLOT);
    apiKey = "";
    setConnected(false);
    showAuth();
  });

  $("accountButton").addEventListener("click", () => {
    if (apiKey) showToast("Your API key is stored only for this browser tab.");
    else showAuth();
  });

  $("mobileMenu").addEventListener("click", () => {
    const open = !$("sidebar").classList.contains("open");
    if (open) openSidebar();
    else closeSidebar();
  });

  $("sidebarScrim").addEventListener("click", closeSidebar);
  $("sidebarCollapse").addEventListener("click", () => {
    setSidebarCollapsed(!$("appShell").classList.contains("sidebar-collapsed"));
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && $("sidebar").classList.contains("open")) {
      closeSidebar();
      $("mobileMenu").focus();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      $("newChat").click();
    }
  });

  // Close the mobile sidebar when the viewport grows past the breakpoint.
  const media = window.matchMedia("(min-width: 761px)");
  const onChange = (event) => { if (event.matches) closeSidebar(); };
  if (media.addEventListener) media.addEventListener("change", onChange);
  else if (media.addListener) media.addListener(onChange);
}

/* --------------------------------------------------------------------------
   PWA install + service worker
   -------------------------------------------------------------------------- */
let deferredInstallPrompt = null;

function wirePWA() {
  const installButton = $("installButton");
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    if (installButton) installButton.hidden = false;
  });

  installButton?.addEventListener("click", async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    try { await deferredInstallPrompt.userChoice; } catch { /* ignore */ }
    deferredInstallPrompt = null;
    installButton.hidden = true;
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    if (installButton) installButton.hidden = true;
    showToast("ZERO AGENT installed successfully.");
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" })
        .catch((error) => console.warn("ZERO AGENT service worker registration failed:", error));
    });
  }
}

/* --------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------- */
function boot() {
  wireEvents();
  wirePWA();

  const savedTheme = (() => { try { return localStorage.getItem(THEME_SLOT); } catch { return null; } })();
  if (savedTheme === "light") applyTheme("light");
  else applyTheme("dark");

  const collapsed = (() => { try { return localStorage.getItem(SIDEBAR_SLOT) === "1"; } catch { return false; } })();
  if (collapsed) setSidebarCollapsed(true);

  setConnected(Boolean(apiKey));
  renderAttachmentTray();

  if (apiKey) {
    fetch("/api/history", { headers: { Authorization: `Bearer ${apiKey}` } })
      .then((response) => {
        if (response.status === 401) throw new Error("Unauthorized");
        setConnected(true);
        loadRecentTasks();
        loadCapabilities();
      })
      .catch(() => {
        sessionStorage.removeItem(API_KEY_SLOT);
        apiKey = "";
        setConnected(false);
        showAuth("Please reconnect with your current API key.");
      });
  } else {
    showAuth();
  }
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
else boot();
