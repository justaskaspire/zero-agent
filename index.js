/**
 * ZERO AGENT v0.1
 * Cloudflare Worker: one-request, hybrid AI + deterministic tools.
 *
 * Required bindings/secrets:
 *   AI              Workers AI binding
 *   AGENT_API_KEY   Worker secret used to protect POST /api/agent
 *
 * Optional variable:
 *   AI_MODEL        Defaults to @cf/google/gemma-4-26b-a4b-it
 *
 * Routes:
 *   GET  /          Basic service status
 *   GET  /health    Health check
 *   POST /api/agent { "message": "..." }
 */

const DEFAULT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
const MAX_MESSAGE_LENGTH = 4000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/health")) {
      return json({
        ok: true,
        name: "ZERO AGENT",
        version: "0.1.0",
        status: "online",
        endpoint: "POST /api/agent"
      });
    }

    if (url.pathname !== "/api/agent") {
      return json({ ok: false, error: "Not found" }, 404);
    }

    if (request.method !== "POST") {
      return json({ ok: false, error: "Method not allowed. Use POST." }, 405);
    }

    // Keep the endpoint closed until an API key is configured in Worker secrets.
    if (!env.AGENT_API_KEY) {
      return json({
        ok: false,
        error: "Server is not configured yet. Add the AGENT_API_KEY secret."
      }, 503);
    }

    const suppliedKey = request.headers.get("Authorization") || "";
    if (suppliedKey !== `Bearer ${env.AGENT_API_KEY}`) {
      return json({ ok: false, error: "Unauthorized" }, 401);
    }

    if (!env.AI || typeof env.AI.run !== "function") {
      return json({ ok: false, error: "Workers AI binding (AI) is missing." }, 503);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ ok: false, error: "Request body must be valid JSON." }, 400);
    }

    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message) {
      return json({ ok: false, error: 'Provide a non-empty "message" string.' }, 400);
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      return json({ ok: false, error: `Message is too long (maximum ${MAX_MESSAGE_LENGTH} characters).` }, 413);
    }

    try {
      const result = await runAgent(message, env);
      return json({
        ok: true,
        agent: "ZERO AGENT",
        version: "0.1.0",
        ...result
      });
    } catch (error) {
      console.error("ZERO AGENT error:", error);
      return json({
        ok: false,
        error: "The agent could not complete the request.",
        detail: error instanceof Error ? error.message : "Unknown error"
      }, 500);
    }
  }
};

async function runAgent(message, env) {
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
      { role: "user", content: message }
    ],
    temperature: 0.1,
    max_tokens: 500
  });

  const raw = typeof aiResult === "string"
    ? aiResult
    : (aiResult?.response || aiResult?.result || "");

  if (!raw || typeof raw !== "string") {
    throw new Error("The AI model returned an empty or unexpected response.");
  }

  const decision = parseModelJson(raw);

  if (decision.action === "calculator") {
    if (typeof decision.expression !== "string") {
      throw new Error("The model selected calculator without an expression.");
    }
    return {
      action: "calculator",
      input: decision.expression,
      result: calculate(decision.expression)
    };
  }

  if (decision.action === "datetime") {
    const now = new Date();
    return {
      action: "datetime",
      result: {
        iso: now.toISOString(),
        utc: now.toUTCString(),
        note: "Time is reported in UTC."
      }
    };
  }

  if (decision.action === "answer" && typeof decision.message === "string") {
    return { action: "answer", result: decision.message };
  }

  throw new Error("The AI model returned an unsupported action.");
}

function parseModelJson(text) {
  const cleaned = text.trim()
    .replace(/^\`\`\`(?:json)?\s*/i, "")
    .replace(/\s*\`\`\`$/, "");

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

// Small recursive-descent parser: evaluates arithmetic without eval() or Function().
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
