import test from "node:test";
import assert from "node:assert/strict";
import { createPageFetchTool } from "../page-fetch-tool.js";

const resultContext = {
  search_1: {
    source: "DuckDuckGo Lite",
    results: [{ title: "Example", url: "https://example.org/research?q=1#section", extract: "discovery only" }]
  }
};

test("page fetch extracts original-page title, description and text from a prerequisite URL", async () => {
  let call;
  const fetcher = createPageFetchTool({
    fetchImpl: async (url, init) => {
      call = { url, init };
      return new Response('<html><head><title>Example Research</title><meta name="description" content="A page summary"></head><body><h1>Finding</h1><script>steal()</script><p>Original evidence text.</p></body></html>', {
        status: 200, headers: { "Content-Type": "text/html" }
      });
    }
  });
  const result = await fetcher(JSON.stringify({ url: "https://example.org/research?q=1#different" }), resultContext);
  assert.equal(result.title, "Example Research");
  assert.equal(result.description, "A page summary");
  assert.match(result.text, /Original evidence text/);
  assert.doesNotMatch(result.text, /steal/);
  assert.equal(call.init.redirect, "manual");
  assert.equal(call.init.method, "GET");
});

test("page fetch routes original pages through the explicit Gateway binding", async () => {
  let called = false;
  const fetcher = createPageFetchTool({
    egressBinding: {
      async fetch(url, init) {
        called = true;
        assert.equal(url, "https://example.org/research?q=1");
        assert.equal(init.redirect, "manual");
        return new Response("Gateway-routed page text.", { headers: { "Content-Type": "text/plain" } });
      }
    }
  });
  const result = await fetcher(JSON.stringify({ url: "https://example.org/research?q=1" }), resultContext);
  assert.equal(called, true);
  assert.equal(result.text, "Gateway-routed page text.");
});

test("page fetch rejects arbitrary URLs not present in prerequisite research results", async () => {
  let called = false;
  const fetcher = createPageFetchTool({ fetchImpl: async () => { called = true; return new Response("bad"); } });
  await assert.rejects(() => fetcher(JSON.stringify({ url: "https://attacker.com/" }), resultContext), /exactly match/);
  assert.equal(called, false);
});

test("page fetch rejects private, insecure, credentialed and custom-port URLs", async () => {
  const fetcher = createPageFetchTool({ fetchImpl: async () => new Response("unexpected") });
  for (const url of [
    "http://example.org/",
    "https://127.0.0.1/",
    "https://2130706433/",
    "https://user:pass@example.org/",
    "https://example.org:8443/"
  ]) {
    await assert.rejects(() => fetcher(JSON.stringify({ url }), resultContext));
  }
});

test("page fetch rejects redirects without following their destination", async () => {
  let calls = 0;
  const fetcher = createPageFetchTool({
    fetchImpl: async () => {
      calls += 1;
      return new Response(null, { status: 302, headers: { Location: "https://attacker.example/" } });
    }
  });
  await assert.rejects(() => fetcher(JSON.stringify({ url: "https://example.org/research?q=1" }), resultContext), /redirect was blocked/);
  assert.equal(calls, 1);
});

test("page fetch enforces response size and content type limits", async () => {
  const large = createPageFetchTool({
    fetchImpl: async () => new Response("x".repeat(300_001), { headers: { "Content-Type": "text/plain" } })
  });
  await assert.rejects(() => large(JSON.stringify({ url: "https://example.org/research?q=1" }), resultContext), /size limit/);
  const binary = createPageFetchTool({
    fetchImpl: async () => new Response("binary", { headers: { "Content-Type": "application/pdf" } })
  });
  await assert.rejects(() => binary(JSON.stringify({ url: "https://example.org/research?q=1" }), resultContext), /content type/);
});

test("page fetch fails closed when neither Gateway nor explicit test fetch is supplied", async () => {
  const fetcher = createPageFetchTool();
  await assert.rejects(() => fetcher(JSON.stringify({ url: "https://example.org/research?q=1" }), resultContext), /Secure outbound egress is unavailable/);
});

test("page fetch can use exact URLs from scholarly prerequisite results", async () => {
  let called = false;
  const fetcher = createPageFetchTool({
    fetchImpl: async () => {
      called = true;
      return new Response("A scholarly landing page.", { headers: { "Content-Type": "text/plain" } });
    }
  });
  const context = { papers: { sources: [{ name: "Crossref", results: [{ url: "https://doi.org/10.1234/example" }] }] } };
  const result = await fetcher(JSON.stringify({ url: "https://doi.org/10.1234/example" }), context);
  assert.equal(called, true);
  assert.equal(result.text, "A scholarly landing page.");
});
