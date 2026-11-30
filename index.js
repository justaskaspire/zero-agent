/**
 * ZERO AGENT v0.2
 * Cloudflare Worker: AI reasoning with a small set of deterministic tools.
 * Required bindings/secrets: AI, AGENT_API_KEY, AGENT_RATE_LIMITER.
 * Optional variable: AI_MODEL.
 */

const DEFAULT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const MAX_MESSAGE_LENGTH = 4000;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_HISTORY_MESSAGES = 10;
const MAX_HISTORY_CHARS = 12000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, status: "alive", version: "0.2.0" });
    }

    if (request.method === "GET" && url.pathname === "/ready") {
      const missing = [];
      if (!env.AGENT_API_KEY) missing.push("AGENT_API_KEY");
      if (!env.AI || typeof env.AI.run !== "function") missing.push("AI binding");
      if (!env.AGENT_RATE_LIMITER || typeof env.AGENT_RATE_LIMITER.limit !== "function") missing.push("AGENT_RATE_LIMITER binding");
      return missing.length
        ? json({ ok: false, status: "not_ready", missing }, 503)
        : json({ ok: true, status: "ready", version: "0.2.0" });
    }

    if (url.pathname === "/api/session") {
      if (request.method !== "POST") return json({ ok: false, error: "Method not allowed. Use POST." }, 405);
      if (!env.AGENT_API_KEY) return json({ ok: false, error: "Server is not configured." }, 503);
      const sessionKey = request.headers.get("Authorization") || "";
      if (sessionKey !== "Bearer " + env.AGENT_API_KEY) return json({ ok: false, error: "Unauthorized" }, 401);
      return json({ ok: true, authenticated: true, agent: "ZERO AGENT" });
    }

    if (url.pathname === "/" && (!env.ASSETS || typeof env.ASSETS.fetch !== "function")) {
      return json({ ok: true, agent: "ZERO AGENT", version: "0.2.0" });
    }

    if (url.pathname !== "/api/agent") {
      // Serve the mobile PWA shell and static files through Workers Static Assets.
      if (env.ASSETS && typeof env.ASSETS.fetch === "function") {
        return env.ASSETS.fetch(request);
      }
      return json({ ok: false, error: "Not found" }, 404);
    }

    if (request.method !== "POST") {
      return json({ ok: false, error: "Method not allowed. Use POST." }, 405);
    }

    if (!env.AGENT_API_KEY) {
      return json({ ok: false, error: "Server is not configured." }, 503);
    }

    const suppliedKey = request.headers.get("Authorization") || "";
    if (suppliedKey !== `Bearer ${env.AGENT_API_KEY}`) {
      return json({ ok: false, error: "Unauthorized" }, 401);
    }

    if (!env.AGENT_RATE_LIMITER || typeof env.AGENT_RATE_LIMITER.limit !== "function") {
      return json({ ok: false, error: "Server rate limiter is not configured." }, 503);
    }

    try {
      const { success } = await env.AGENT_RATE_LIMITER.limit({ key: "zero-agent-api" });
      if (!success) {
        return json({ ok: false, error: "Rate limit exceeded. Try again shortly." }, 429);
      }
    } catch (error) {
      console.error("ZERO AGENT rate limiter error:", error);
      return json({ ok: false, error: "Request protection is temporarily unavailable." }, 503);
    }

    let bodyText;
    try {
      bodyText = await readBodyLimited(request, MAX_BODY_BYTES);
    } catch (error) {
      if (error instanceof RequestBodyTooLargeError) {
        return json({ ok: false, error: `Request body is too large (maximum ${MAX_BODY_BYTES} bytes).` }, 413);
      }
      return json({ ok: false, error: "Could not read request body." }, 400);
    }

    let body;
    try {
      body = JSON.parse(bodyText);
    } catch {
      return json({ ok: false, error: "Request body must be valid JSON." }, 400);
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ ok: false, error: "Request body must be a JSON object." }, 400);
    }

    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message) {
      return json({ ok: false, error: 'Provide a non-empty "message" string.' }, 400);
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      return json({ ok: false, error: `Message is too long (maximum ${MAX_MESSAGE_LENGTH} characters).` }, 413);
    }

    const history = validateHistory(body.history);
    if (!history.ok) return json({ ok: false, error: history.error }, 400);

    // Handle common conversational openers without paying the latency of an AI inference.
    const quickReply = getQuickReply(message);
    if (quickReply !== null) {
      return json({ ok: true, agent: "ZERO AGENT", version: "0.2.0", action: "answer", result: quickReply });
    }

    if (!env.AI || typeof env.AI.run !== "function") {
      return json({ ok: false, error: "AI service is not configured." }, 503);
    }

    try {
      const result = await runAgent(message, env, history.messages);
      return json({ ok: true, agent: "ZERO AGENT", version: "0.2.0", ...result });
    } catch (error) {
      const errorName = error && typeof error.name === "string" ? error.name : "Error";
      const errorMessage = error && typeof error.message === "string" ? error.message : String(error);
      // Log only the exception name/message. Never log request bodies, prompts, or credentials.
      console.error("ZERO AGENT error:", JSON.stringify({
        name: errorName,
        message: errorMessage.slice(0, 500)
      }));
      return json({ ok: false, error: "The agent could not complete the request." }, 500);
    }
  }
};

class RequestBodyTooLargeError extends Error {}

async function readBodyLimited(request, maxBytes) {
  const contentLength = request.headers.get("Content-Length");
  if (contentLength !== null) {
    const declaredLength = Number(contentLength);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new RequestBodyTooLargeError();
    }
  }

  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new RequestBodyTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function getQuickReply(message) {
  const normalized = message
    .toLowerCase()
    .trim()
    .replace(/[.!?,;:]+$/g, "")
    .replace(/\s+/g, " ");

  const replies = new Map([
    ["hi", "Hey! 👋 What can I help you with?"],
    ["hello", "Hello! 👋 What can I help you with?"],
    ["hey", "Hey! 👋 What can I help you with?"],
    ["hi there", "Hey! 👋 What can I help you with?"],
    ["hello there", "Hello! 👋 What can I help you with?"],
    ["hey there", "Hey! 👋 What can I help you with?"],
    ["good morning", "Good morning! ☀️ What can I help you with?"],
    ["good afternoon", "Good afternoon! What can I help you with?"],
    ["good evening", "Good evening! What can I help you with?"],
    ["how are you", "I'm doing well and ready to help. What are we working on?"],
    ["thanks", "You're welcome!"],
    ["thank you", "You're welcome!"],
    ["thx", "You're welcome!"]
  ]);

  return replies.get(normalized) ?? null;
}

function validateHistory(value) {
  if (value === undefined) return { ok: true, messages: [] };
  if (!Array.isArray(value) || value.length > MAX_HISTORY_MESSAGES) {
    return { ok: false, error: `History must contain no more than ${MAX_HISTORY_MESSAGES} messages.` };
  }
  let totalChars = 0;
  const messages = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || !["user", "assistant"].includes(item.role) || typeof item.content !== "string" || !item.content.trim()) {
      return { ok: false, error: "History contains an invalid message." };
    }
    totalChars += item.content.length;
    if (item.content.length > MAX_MESSAGE_LENGTH || totalChars > MAX_HISTORY_CHARS) {
      return { ok: false, error: "Conversation history is too long." };
    }
    messages.push({ role: item.role, content: item.content });
  }
  return { ok: true, messages };
}

async function runAgent(message, env, history = []) {
  const model = env.AI_MODEL || DEFAULT_MODEL;
  const systemPrompt = [
    "You are ZERO AGENT, a small hybrid AI agent.",
    "Choose exactly one action for the user's request.",
    'Return ONLY valid JSON, with no markdown or extra text.',
    'For arithmetic requests return: {"action":"calculator","expression":"arithmetic expression"}',
    'For requests asking for the current date or time return: {"action":"datetime"}',
    'For all other requests return: {"action":"answer","message":"your helpful answer"}',
    "Only send basic arithmetic using numbers, +, -, *, /, parentheses, and decimal points to the calculator.",
    "Do not claim to have accessed the internet, files, accounts, or external systems.",
    "If a request needs unavailable external information, say so in the answer."
  ].join("\n");

  const aiResult = await env.AI.run(model, {
    messages: [
      { role: "system", content: systemPrompt },
      ...history,
      { role: "user", content: message }
    ],
    temperature: 0.1,
    max_tokens: 2000,
    chat_template_kwargs: { enable_thinking: false }
  });

  // Workers AI models can return either the legacy { response } shape or
  // the OpenAI-compatible { choices: [{ message: { content } }] } shape.
  const choiceContent = aiResult?.choices?.[0]?.message?.content;
  const raw = typeof aiResult === "string"
    ? aiResult
    : (aiResult?.response ?? aiResult?.result ?? choiceContent ?? "");

  if (typeof raw !== "string" || !raw.trim()) {
    throw new Error("The AI model returned an empty or unexpected response.");
  }

  const decision = parseModelJson(raw);
  if (!decision || typeof decision !== "object" || Array.isArray(decision)) {
    throw new Error("The AI model returned an invalid action object.");
  }

  if (decision.action === "calculator") {
    if (typeof decision.expression !== "string") {
      throw new Error("The model selected calculator without an expression.");
    }
    return { action: "calculator", input: decision.expression, result: calculate(decision.expression) };
  }

  if (decision.action === "datetime") {
    const now = new Date();
    return { action: "datetime", result: { iso: now.toISOString(), utc: now.toUTCString(), note: "Time is reported in UTC." } };
  }

  if (decision.action === "answer" && typeof decision.message === "string") {
    return { action: "answer", result: decision.message };
  }

  throw new Error("The AI model returned an unsupported action.");
}

function parseModelJson(text) {
  const cleaned = text.trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");

  try {
    return JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf("{");
    const last = cleaned.lastIndexOf("}");
    if (first !== -1 && last > first) {
      return JSON.parse(cleaned.slice(first, last + 1));
    }
    throw new Error("The AI model did not return valid JSON.");
  }
}

function calculate(source) {
  if (source.length > 100) throw new Error("Calculator expression is too long.");

  const tokens = source.match(/\d+(?:\.\d+)?|\.\d+|[()+*/-]/g) || [];
  const compact = source.replace(/\s/g, "");
  if (tokens.join("") !== compact || tokens.length === 0) {
    throw new Error("Unsupported calculator expression.");
  }

  let position = 0;
  const peek = () => tokens[position];
  const take = () => tokens[position++];

  function parseExpression() {
    let value = parseTerm();
    while (peek() === "+" || peek() === "-") {
      const operator = take();
      const right = parseTerm();
      value = operator === "+" ? value + right : value - right;
    }
    return value;
  }

  function parseTerm() {
    let value = parseFactor();
    while (peek() === "*" || peek() === "/") {
      const operator = take();
      const right = parseFactor();
      if (operator === "/" && right === 0) throw new Error("Division by zero.");
      value = operator === "*" ? value * right : value / right;
    }
    return value;
  }

  function parseFactor() {
    if (peek() === "+") {
      take();
      return parseFactor();
    }
    if (peek() === "-") {
      take();
      return -parseFactor();
    }
    if (peek() === "(") {
      take();
      const value = parseExpression();
      if (take() !== ")") throw new Error("Missing closing parenthesis.");
      return value;
    }
    const token = take();
    if (token === undefined || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(token)) {
      throw new Error("Expected a number.");
    }
    return Number(token);
  }

  const result = parseExpression();
  if (position !== tokens.length || !Number.isFinite(result)) {
    throw new Error("Invalid or out-of-range calculator expression.");
  }
  return result;
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders()
    }
  });
}
