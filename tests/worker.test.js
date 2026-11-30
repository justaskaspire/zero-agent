import test from "node:test";
import assert from "node:assert/strict";
import worker from "../index.js";

const API_KEY = "test-secret";

function makeEnv(overrides = {}) {
  return {
    AGENT_API_KEY: API_KEY,
    AGENT_RATE_LIMITER: { limit: async () => ({ success: true }) },
    AI: { run: async () => ({ response: JSON.stringify({ action: "answer", message: "Hello" }) }) },
    ...overrides
  };
}

function makeRequest(path, { method = "GET", body, headers = {} } = {}) {
  return new Request(`https://zero-agent.test${path}`, {
    method,
    headers: body === undefined ? headers : { "Content-Type": "application/json", ...headers },
    body
  });
}

async function post(message, env = makeEnv(), history) {
  return worker.fetch(makeRequest("/api/agent", {
    method: "POST",
    body: JSON.stringify(history === undefined ? { message } : { message, history }),
    headers: { Authorization: `Bearer ${API_KEY}` }
  }), env);
}

test("root returns service information", async () => {
  const response = await worker.fetch(makeRequest("/"), makeEnv());
  assert.equal(response.status, 200);
  assert.equal((await response.json()).version, "0.2.0");
});

test("health is a liveness check", async () => {
  const response = await worker.fetch(makeRequest("/health"), {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "alive");
});

test("ready reports missing bindings", async () => {
  const response = await worker.fetch(makeRequest("/ready"), {});
  assert.equal(response.status, 503);
  assert.deepEqual((await response.json()).missing, ["AGENT_API_KEY", "AI binding", "AGENT_RATE_LIMITER binding"]);
});

test("ready succeeds when required bindings exist", async () => {
  const response = await worker.fetch(makeRequest("/ready"), makeEnv());
  assert.equal(response.status, 200);
});

test("unknown routes return 404", async () => {
  const response = await worker.fetch(makeRequest("/missing"), makeEnv());
  assert.equal(response.status, 404);
});

test("agent route rejects non-POST methods", async () => {
  const response = await worker.fetch(makeRequest("/api/agent"), makeEnv());
  assert.equal(response.status, 405);
});

test("agent route rejects missing API key configuration", async () => {
  const response = await worker.fetch(makeRequest("/api/agent", { method: "POST", body: "{}" }), makeEnv({ AGENT_API_KEY: undefined }));
  assert.equal(response.status, 503);
});

test("agent route rejects invalid credentials", async () => {
  const response = await worker.fetch(makeRequest("/api/agent", { method: "POST", body: "{}" }), makeEnv());
  assert.equal(response.status, 401);
});

test("agent route rejects malformed JSON", async () => {
  const response = await worker.fetch(makeRequest("/api/agent", {
    method: "POST", body: "{bad", headers: { Authorization: `Bearer ${API_KEY}` }
  }), makeEnv());
  assert.equal(response.status, 400);
});

test("agent route safely rejects JSON null and arrays", async () => {
  for (const body of ["null", "[]"]) {
    const response = await worker.fetch(makeRequest("/api/agent", {
      method: "POST", body, headers: { Authorization: `Bearer ${API_KEY}` }
    }), makeEnv());
    assert.equal(response.status, 400);
  }
});

test("agent route rejects empty messages", async () => {
  const response = await post("   ");
  assert.equal(response.status, 400);
});

test("agent route rejects messages over the character limit", async () => {
  const response = await post("x".repeat(4001));
  assert.equal(response.status, 413);
});

test("agent route rejects oversized request bodies", async () => {
  const body = JSON.stringify({ message: "x".repeat(70 * 1024) });
  const response = await worker.fetch(makeRequest("/api/agent", {
    method: "POST", body, headers: { Authorization: `Bearer ${API_KEY}` }
  }), makeEnv());
  assert.equal(response.status, 413);
});

test("agent route enforces rate limiting", async () => {
  const env = makeEnv({ AGENT_RATE_LIMITER: { limit: async () => ({ success: false }) } });
  const response = await post("hello", env);
  assert.equal(response.status, 429);
});

test("agent route reports missing AI binding", async () => {
  const response = await post("Explain something", makeEnv({ AI: undefined }));
  assert.equal(response.status, 503);
});

test("common greetings use the fast response path without calling AI", async () => {
  const env = makeEnv({ AI: { run: async () => { throw new Error("AI should not be called for a greeting"); } } });
  for (const [message, expected] of [
    ["hi", "Hey! 👋 What can I help you with?"],
    ["Hello!", "Hello! 👋 What can I help you with?"],
    ["  GOOD MORNING  ", "Good morning! ☀️ What can I help you with?"],
    ["how are you?", "I'm doing well and ready to help. What are we working on?"],
    ["thanks", "You're welcome!"]
  ]) {
    const response = await post(message, env);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).result, expected);
  }
});

test("fast greetings still work when AI binding is unavailable", async () => {
  const env = makeEnv({ AI: undefined });
  const response = await post("hi", env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).result, "Hey! 👋 What can I help you with?");
});

test("non-greeting messages still use the AI model", async () => {
  let calls = 0;
  const env = makeEnv({ AI: { run: async () => {
    calls++;
    return { response: JSON.stringify({ action: "answer", message: "Model answer" }) };
  } } });
  const response = await post("Explain AI agents", env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).result, "Model answer");
  assert.equal(calls, 1);
});

test("AI answer generation allows up to 2000 output tokens and preserves long answers", async () => {
  let modelOptions;
  const longAnswer = "Detailed answer. ".repeat(250);
  const env = makeEnv({ AI: { run: async (_model, options) => {
    modelOptions = options;
    return { response: JSON.stringify({ action: "answer", message: longAnswer }) };
  } } });
  const response = await post("Give me a detailed explanation", env);
  assert.equal(response.status, 200);
  assert.equal(modelOptions.max_tokens, 2000);
  assert.equal((await response.json()).result, longAnswer);
});

test("agent route passes recent conversation history to the model", async () => {
  let modelMessages;
  const env = makeEnv({ AI: { run: async (_model, options) => {
    modelMessages = options.messages;
    return { response: JSON.stringify({ action: "answer", message: "It costs about the same as before." }) };
  } } });
  const history = [
    { role: "user", content: "Compare two phones." },
    { role: "assistant", content: "Phone A has a lower price." }
  ];
  const response = await post("What about its battery?", env, history);
  assert.equal(response.status, 200);
  assert.deepEqual(modelMessages.slice(1), [...history, { role: "user", content: "What about its battery?" }]);
});

test("agent route rejects malformed conversation history", async () => {
  const response = await post("Continue", makeEnv(), [{ role: "system", content: "not allowed" }]);
  assert.equal(response.status, 400);
});

test("agent route returns a model answer", async () => {
  const response = await post("Explain something");
  assert.equal(response.status, 200);
  assert.equal((await response.json()).result, "Hello");
});

test("calculator action evaluates arithmetic safely", async () => {
  const env = makeEnv({ AI: { run: async () => ({ response: JSON.stringify({ action: "calculator", expression: "2 * (3 + 4)" }) }) } });
  const response = await post("calculate this", env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).result, 14);
});

test("division by zero produces a generic server error", async () => {
  const env = makeEnv({ AI: { run: async () => ({ response: JSON.stringify({ action: "calculator", expression: "4 / 0" }) }) } });
  const response = await post("calculate this", env);
  assert.equal(response.status, 500);
  const payload = await response.json();
  assert.equal(payload.error, "The agent could not complete the request.");
  assert.equal("detail" in payload, false);
});

test("malformed model output produces a generic server error", async () => {
  const env = makeEnv({ AI: { run: async () => ({ response: "not JSON" }) } });
  const response = await post("Explain something", env);
  assert.equal(response.status, 500);
  assert.equal("detail" in await response.json(), false);
});

test("rate limiter errors fail closed", async () => {
  const env = makeEnv({ AGENT_RATE_LIMITER: { limit: async () => { throw new Error("internal detail"); } } });
  const response = await post("hello", env);
  assert.equal(response.status, 503);
  assert.equal("detail" in await response.json(), false);
});


test("session endpoint accepts valid API key without invoking AI", async () => {
  const env = makeEnv({ AI: { run: async () => { throw new Error("AI should not be called"); } } });
  const response = await worker.fetch(makeRequest("/api/session", {
    method: "POST",
    headers: { Authorization: "Bearer " + API_KEY }
  }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, authenticated: true, agent: "ZERO AGENT" });
});

test("session endpoint rejects invalid API key", async () => {
  const response = await worker.fetch(makeRequest("/api/session", {
    method: "POST",
    headers: { Authorization: "Bearer wrong-key" }
  }), makeEnv());
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error, "Unauthorized");
});

test("session endpoint rejects missing API key configuration", async () => {
  const response = await worker.fetch(makeRequest("/api/session", {
    method: "POST",
    headers: { Authorization: "Bearer " + API_KEY }
  }), makeEnv({ AGENT_API_KEY: undefined }));
  assert.equal(response.status, 503);
});
