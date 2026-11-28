/**
 * ZERO AGENT v0.9 — optional Telegram webhook interface.
 * A configured chat allowlist is mandatory; no public-by-default bot access.
 */
import { createMemoryStore } from "./memory-store.js";

const TELEGRAM_API = "https://api.telegram.org";

export async function handleTelegramWebhook(request, env, { runAgent, fetchImpl = fetch } = {}) {
  if (request.method !== "POST") return reply({ ok: false, error: "Method not allowed." }, 405);
  if (!env.TELEGRAM_BOT_TOKEN || !/^\d+:[A-Za-z0-9_-]{20,}$/.test(env.TELEGRAM_BOT_TOKEN) ||
      !env.TELEGRAM_WEBHOOK_SECRET || !env.TELEGRAM_ALLOWED_CHAT_IDS) {
    return reply({ ok: false, error: "Telegram is not configured." }, 503);
  }
  if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TELEGRAM_WEBHOOK_SECRET) {
    return reply({ ok: false, error: "Unauthorized" }, 401);
  }
  const allowed = new Set(env.TELEGRAM_ALLOWED_CHAT_IDS.split(",").map(value => value.trim()).filter(Boolean));
  if (!allowed.size) return reply({ ok: false, error: "No Telegram chat IDs are allowed." }, 503);
  if (!env.AGENT_RATE_LIMITER || typeof env.AGENT_RATE_LIMITER.limit !== "function") {
    return reply({ ok: false, error: "Rate limiter is not configured." }, 503);
  }
  try {
    const limited = await env.AGENT_RATE_LIMITER.limit({ key: "zero-agent-telegram" });
    if (!limited.success) return reply({ ok: false, error: "Rate limit exceeded." }, 429);
  } catch {
    return reply({ ok: false, error: "Request protection is unavailable." }, 503);
  }

  let update;
  try {
    const raw = await readLimitedRequest(request, 16 * 1024);
    update = JSON.parse(raw);
  } catch {
    return reply({ ok: false, error: "Invalid or oversized webhook body." }, 400);
  }
  const message = update?.message;
  const chatId = message?.chat?.id;
  const text = typeof message?.text === "string" ? message.text.trim() : "";
  if (chatId === undefined || !allowed.has(String(chatId))) return reply({ ok: false, error: "Chat is not allowed." }, 403);
  if (!text) return reply({ ok: true, ignored: true });
  if (text.length > 4000) return reply({ ok: false, error: "Message is too long." }, 413);
  if (typeof runAgent !== "function") return reply({ ok: false, error: "Agent handler is unavailable." }, 503);

  let result;
  try {
    result = await runAgent(text, env);
  } catch {
    result = { action: "failed", error: "The agent could not complete the request." };
  }
  if (result?.action === "approval_required" && result.pending_execution &&
      env.AGENT_DB && typeof env.AGENT_DB.prepare === "function") {
    try {
      const approvalId = crypto.randomUUID();
      await createMemoryStore(env.AGENT_DB).createApproval({
        id: approvalId, taskId: result.approval.task_id, tool: result.approval.tool,
        goal: text, pendingExecution: result.pending_execution
      });
      result.approval_id = approvalId;
    } catch (error) {
      console.error("ZERO AGENT Telegram approval persistence failed:", error);
    }
  }
  const responseText = toTelegramText(result);
  try {
    await sendTelegramMessage(fetchImpl, env.TELEGRAM_BOT_TOKEN, chatId, responseText);
  } catch {
    return reply({ ok: false, error: "Could not deliver the Telegram reply." }, 502);
  }

  if (env.AGENT_DB && typeof env.AGENT_DB.prepare === "function") {
    try {
      await createMemoryStore(env.AGENT_DB).saveRun({
        id: crypto.randomUUID(), goal: text, status: result?.action || "completed",
        result: result?.result ?? result?.error ?? null, plan: result?.plan ?? null
      });
    } catch (error) {
      console.error("ZERO AGENT Telegram history persistence failed:", error);
    }
  }
  return reply({ ok: true, delivered: true });
}

function toTelegramText(result) {
  let text;
  if (typeof result?.result === "string") text = result.result;
  else if (result?.action === "approval_required") text = "This task needs your approval before the protected action can run." + (result.approval_id ? " Approval ID: " + result.approval_id + ". Use the authenticated approvals API to approve or reject it." : " Persistent approval storage is not configured.");
  else if (result?.action === "failed") text = "Task failed: " + String(result.error || "Unknown error");
  else text = JSON.stringify(result?.result ?? result ?? {});
  if (typeof text !== "string") text = String(text);
  return text.slice(0, 3900) || "The agent returned an empty response.";
}

async function sendTelegramMessage(fetchImpl, token, chatId, text) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetchImpl(TELEGRAM_API + "/bot" + token + "/sendMessage", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
      redirect: "error",
      signal: controller.signal
    });
    if (!response?.ok) throw new Error("Telegram API request failed.");
    const payload = await response.json();
    if (payload?.ok !== true) throw new Error("Telegram rejected the message.");
  } finally {
    clearTimeout(timer);
  }
}

async function readLimitedRequest(request, maxBytes) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new Error("Body too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

function reply(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}
