import test from "node:test";
import assert from "node:assert/strict";
import worker from "../index.js";

const env = {
  AGENT_API_KEY: "test-secret",
  AGENT_RATE_LIMITER: { limit: async () => ({ success: true }) },
  AI: { run: async () => ({ response: JSON.stringify({ action: "answer", message: "ok" }) }) }
};

test("API responses do not grant arbitrary cross-origin access", async () => {
  const response = await worker.fetch(new Request("https://zero-agent.test/health", {
    headers: { Origin: "https://attacker.example" }
  }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
});

test("preflight does not authorize arbitrary origins", async () => {
  const response = await worker.fetch(new Request("https://zero-agent.test/api/agent", {
    method: "OPTIONS",
    headers: {
      Origin: "https://attacker.example",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type"
    }
  }), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), null);
});

test("same-origin API use remains available without a CORS grant", async () => {
  const response = await worker.fetch(new Request("https://zero-agent.test/health"), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).status, "alive");
});
