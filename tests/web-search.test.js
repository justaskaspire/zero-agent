import test from "node:test";
import assert from "node:assert/strict";
import { createTavilySearchTool, createDuckDuckGoSearchTool, createWebSearchTool } from "../web-search.js";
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

test("web_search is registered with DuckDuckGo fallback and Tavily override", () => {
  const base = { AI: { run: async () => ({ response: "ok" }) } };
  const withoutKey = createDefaultToolRegistry({ env: { ...base, EGRESS: { fetch: async () => new Response("{}") }, RESEARCH_EGRESS_POLICY_VERIFIED: "true" }, model: "test", calculate: value => value });
  const withKey = createDefaultToolRegistry({
    env: { ...base, EGRESS: { fetch: async () => new Response("{}") }, RESEARCH_EGRESS_POLICY_VERIFIED: "true", TAVILY_API_KEY: "configured-secret" },
    model: "test",
    calculate: value => value
  });
  assert.equal(withoutKey.has("web_search"), true);
  assert.equal(withKey.has("web_search"), true);
});

test("web search results become traceable evidence records", () => {
  const ledger = buildEvidenceLedger(
    [{ id: "search_1", tool: "web_search" }],
    {
      search_1: {
        source: "DuckDuckGo Lite",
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
  assert.equal(ledger[0].provider, "DuckDuckGo Lite");
  assert.equal(ledger[0].discovery_only, true);
  assert.equal(ledger[0].year, 2025);
  assert.equal(ledger[0].excerpt, "An excerpt from the public web.");
  assert.match(ledger[0].source_id, /^ev_/);
});


test("DuckDuckGo Lite fallback parses organic results and unwraps redirect URLs", async () => {
  const html = `
    <table>
      <tr><td><a rel="nofollow" href="https://example.com/article" class='result-link'>Example &amp; Test</a></td></tr>
      <tr><td class="result-snippet">An <b>example</b> snippet.</td></tr>
      <tr><td><a class="result-link" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.org%2Fguide">Example Guide</a></td></tr>
      <tr><td class="result-snippet">Second useful result.</td></tr>
      <tr><td><a class="result-link" href="https://sponsored.example/ad">Sponsored link</a></td></tr>
      <tr><td class="result-snippet">Paid placement.</td></tr>
    </table>`;
  let requestedUrl = "";
  const search = createDuckDuckGoSearchTool({
    fetchImpl: async (url, options) => {
      requestedUrl = url;
      assert.equal(options.method, "POST");
      assert.equal(options.redirect, "manual");
      assert.ok(options.signal);
      assert.match(options.body, /q=example\+topic/);
      return {
        ok: true,
        status: 200,
        url,
        headers: new Headers({ "content-type": "text/html" }),
        body: null,
        text: async () => html
      };
    }
  });
  const result = await search("example topic");
  assert.equal(requestedUrl, "https://lite.duckduckgo.com/lite/");
  assert.equal(result.source, "DuckDuckGo Lite");
  assert.equal(result.results.length, 2);
  assert.equal(result.results[0].title, "Example & Test");
  assert.equal(result.results[0].url, "https://example.com/article");
  assert.equal(result.results[0].extract, "An example snippet.");
  assert.equal(result.results[1].url, "https://example.org/guide");
  assert.match(result.source_policy, /discovery hints/);
});

test("DuckDuckGo Lite rejects redirects before following them", async () => {
  let called = false;
  const search = createDuckDuckGoSearchTool({
    fetchImpl: async (_url, options) => {
      called = true;
      assert.equal(options.redirect, "manual");
      return new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1/private" }
      });
    }
  });
  await assert.rejects(() => search("redirect safety"), /provider is unavailable/);
  assert.equal(called, true);
});

test("DuckDuckGo Lite rejects private/IP result URLs and provider redirects", async () => {
  const html = `
    <table>
      <tr><td><a class="result-link" href="http://127.0.0.1/admin">Local host</a></td></tr>
      <tr><td class="result-snippet">Private result.</td></tr>
      <tr><td><a class="result-link" href="http://127.0.0.1.nip.io/admin">Private mapping host</a></td></tr>
      <tr><td class="result-snippet">DNS-to-private result.</td></tr>
    </table>`;
  const search = createDuckDuckGoSearchTool({
    fetchImpl: async url => ({
      ok: true, status: 200, url,
      headers: new Headers(),
      body: null,
      text: async () => html
    })
  });
  const result = await search("private network");
  assert.equal(result.results.length, 0);

  const redirected = createDuckDuckGoSearchTool({
    fetchImpl: async () => ({
      ok: true, status: 200, url: "https://evil.example/search",
      headers: new Headers(),
      body: null,
      text: async () => html
    })
  });
  await assert.rejects(() => redirected("redirect test"), /redirected outside/);
});

test("web search uses DuckDuckGo Lite when Tavily is not configured", async () => {
  let calls = 0;
  const search = createWebSearchTool({
    apiKey: "",
    fetchImpl: async url => {
      calls += 1;
      return {
        ok: true, status: 200, url,
        headers: new Headers(),
        body: null,
        text: async () => `<table><tr><td><a class="result-link" href="https://example.com">Example</a></td></tr><tr><td class="result-snippet">Example result.</td></tr></table>`
      };
    }
  });
  const result = await search("example search");
  assert.equal(calls, 1);
  assert.equal(result.source, "DuckDuckGo Lite");
  assert.equal(result.results[0].url, "https://example.com/");
});


test("DuckDuckGo Lite challenge pages are reported as provider unavailable", async () => {
  const search = createDuckDuckGoSearchTool({
    fetchImpl: async url => ({
      ok: true, status: 200, url,
      headers: new Headers({ "content-type": "text/html" }),
      body: null,
      text: async () => '<div id="anomaly-modal">Complete the security check</div>'
    })
  });
  await assert.rejects(() => search("example search"), /bot-check page/);
});


test("general search falls back to restricted Wikipedia discovery after a provider bot-check", async () => {
  const calls = [];
  const search = createWebSearchTool({
    apiKey: "",
    fetchImpl: async (url, options = {}) => {
      calls.push(url);
      if (url === "https://lite.duckduckgo.com/lite/") {
        return {
          ok: true, status: 200, url,
          headers: new Headers({ "content-type": "text/html" }),
          body: null,
          text: async () => '<div id="anomaly-modal">unusual traffic</div>'
        };
      }
      if (url.startsWith("https://en.wikipedia.org/w/api.php?")) {
        return new Response(JSON.stringify({ query: { pages: [{
          title: "Autonomous agent",
          extract: "An autonomous agent is a system that acts toward goals.",
          fullurl: "https://en.wikipedia.org/wiki/Intelligent_agent"
        }] } }), { status: 200, headers: { "content-type": "application/json" } });
      }
      throw new Error("Unexpected provider URL: " + url);
    }
  });
  const result = await search("autonomous agent");
  assert.deepEqual(calls.map(url => new URL(url).hostname), ["lite.duckduckgo.com", "en.wikipedia.org"]);
  assert.equal(result.source, "Wikipedia (restricted fallback)");
  assert.equal(result.results.length, 1);
  assert.match(result.source_policy, /not general web coverage/);
  assert.match(result.fallback_from, /bot-check/);
});

test("general search does not start fallback after task cancellation", async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  const search = createWebSearchTool({
    fetchImpl: async () => { calls += 1; throw new Error("cancelled"); }
  });
  await assert.rejects(() => search("cancelled query", { signal: controller.signal }));
  assert.equal(calls, 0);
});


test("general search falls back when the primary provider returns no usable hits", async () => {
  const search = createWebSearchTool({
    fetchImpl: async url => {
      if (url === "https://lite.duckduckgo.com/lite/") {
        return { ok: true, status: 200, url, headers: new Headers({ "content-type": "text/html" }), body: null, text: async () => "<html><body>No organic results</body></html>" };
      }
      if (url.startsWith("https://en.wikipedia.org/w/api.php?")) {
        return new Response(JSON.stringify({ query: { pages: [{
          title: "Agent",
          extract: "An agent is an entity that perceives and acts.",
          fullurl: "https://en.wikipedia.org/wiki/Intelligent_agent"
        }] } }), { status: 200 });
      }
      throw new Error("Unexpected URL");
    }
  });
  const result = await search("agent systems");
  assert.equal(result.source, "Wikipedia (restricted fallback)");
  assert.equal(result.results.length, 1);
  assert.match(result.fallback_from, /no usable results/);
});
