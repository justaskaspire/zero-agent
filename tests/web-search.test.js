import test from "node:test";
import assert from "node:assert/strict";
import { createTavilySearchTool } from "../web-search.js";
import { createDefaultToolRegistry } from "../tool-registry.js";
import { buildEvidenceLedger } from "../evidence-ledger.js";

const fixture = {
  results: [
    {
      title: "Example result",
      url: "https://example.com/article",
      content: "A short factual search excerpt.",
      published_date: "2026-10-10",
      score: 0.91
    },
    {
      title: "Unsafe result",
      url: "javascript:alert(1)",
      content: "This must be discarded."
    }
  ]
};

test("Tavily adapter normalizes bounded public search results", async () => {
  let request;
  const tool = createTavilySearchTool({
    apiKey: "test-key",
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return new Response(JSON.stringify(fixture), { status: 200 });
    }
  });
  const result = await tool("autonomous agents");
  assert.equal(request.url, "https://api.tavily.com/search");
  assert.equal(request.body.api_key, "test-key");
  assert.equal(request.body.max_results, 5);
  assert.equal(result.source, "Tavily");
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].title, "Example result");
  assert.equal(result.results[0].extract, "A short factual search excerpt.");
  assert.equal(result.results[0].url, "https://example.com/article");
});

test("Tavily adapter rejects invalid query sizes before network access", async () => {
  let called = false;
  const tool = createTavilySearchTool({
    apiKey: "test-key",
    fetchImpl: async () => { called = true; return new Response("{}"); }
  });
  await assert.rejects(() => tool("ab"), /between 3 and 200/);
  assert.equal(called, false);
});

test("Tavily adapter fails closed on provider errors", async () => {
  const tool = createTavilySearchTool({
    apiKey: "test-key",
    fetchImpl: async () => new Response("no", { status: 503 })
  });
  await assert.rejects(() => tool("test query"), /provider is unavailable/);
});

test("Tavily adapter requires a configured secret", () => {
  assert.throws(() => createTavilySearchTool({ apiKey: "" }), /TAVILY_API_KEY/);
});

test("web_search is registered only when its provider secret exists", () => {
  const base = { AI: { run: async () => ({ response: "ok" }) } };
  const withoutKey = createDefaultToolRegistry({ env: base, model: "test", calculate: value => value });
  const withKey = createDefaultToolRegistry({
    env: { ...base, TAVILY_API_KEY: "configured-secret" },
    model: "test",
    calculate: value => value
  });
  assert.equal(withoutKey.has("web_search"), false);
  assert.equal(withKey.has("web_search"), true);
});

test("web search results become traceable evidence records", () => {
  const ledger = buildEvidenceLedger(
    [{ id: "search_1", tool: "web_search" }],
    {
      search_1: {
        query: "research agents",
        results: [{
          title: "Research agents overview",
          extract: "An excerpt from the public web.",
          url: "https://example.org/agents",
          published_date: "2025-03-04"
        }]
      }
    }
  );
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].provider, "Tavily Web Search");
  assert.equal(ledger[0].year, 2025);
  assert.equal(ledger[0].excerpt, "An excerpt from the public web.");
  assert.match(ledger[0].source_id, /^ev_/);
});
