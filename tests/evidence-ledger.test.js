import test from "node:test";
import assert from "node:assert/strict";
import { buildEvidenceLedger } from "../evidence-ledger.js";
import { executePlan } from "../agent-core.js";

test("evidence ledger creates stable source IDs without inventing absent metadata", () => {
  const tasks = [{ id: "wiki", tool: "wikipedia_search" }];
  const results = {
    wiki: { query: "photosynthesis", results: [{
      title: "Photosynthesis", extract: "Plants convert light energy into chemical energy.",
      url: "https://en.wikipedia.org/wiki/Photosynthesis"
    }], retrieved_at: "2026-11-29T09:00:00.000Z" }
  };
  const first = buildEvidenceLedger(tasks, results);
  const second = buildEvidenceLedger(tasks, results);
  assert.equal(first.length, 1);
  assert.match(first[0].source_id, /^ev_[a-z0-9]+$/);
  assert.equal(first[0].source_id, second[0].source_id);
  assert.equal(first[0].title, "Photosynthesis");
  assert.equal(first[0].excerpt, "Plants convert light energy into chemical energy.");
  assert.equal(first[0].retrieved_at, "2026-11-29T09:00:00.000Z");
  assert.equal("year" in first[0], false);
  assert.equal("authors" in first[0], false);
});

test("evidence ledger merges duplicate DOI records and retains provider provenance", () => {
  const tasks = [{ id: "papers", tool: "scholarly_search" }];
  const results = {
    papers: {
      query: "AI evaluation",
      sources: [
        { name: "Crossref", results: [{ title: "Evaluating AI", doi: "10.1234/ai.1", year: 2024, url: "https://doi.org/10.1234/ai.1" }] },
        { name: "Europe PMC", results: [{ title: "Evaluating AI", doi: "10.1234/ai.1", abstract: "An abstract." }] }
      ]
    }
  };
  const ledger = buildEvidenceLedger(tasks, results);
  assert.equal(ledger.length, 1);
  assert.deepEqual(ledger[0].providers, ["Crossref", "Europe PMC"]);
  assert.equal(ledger[0].doi, "10.1234/ai.1");
  assert.equal(ledger[0].year, 2024);
  assert.equal(ledger[0].excerpt, "An abstract.");
});

test("evidence ledger rejects unsafe URLs and caps records and excerpts", () => {
  const tasks = [{ id: "wiki", tool: "wikipedia_search" }];
  const results = { wiki: { results: Array.from({ length: 40 }, (_, index) => ({
    title: "Source " + index,
    extract: "x".repeat(2500),
    url: index === 0 ? "javascript:alert(1)" : "https://en.wikipedia.org/wiki/Source_" + index
  })) } };
  const ledger = buildEvidenceLedger(tasks, results);
  assert.equal(ledger.length, 30);
  assert.equal("url" in ledger[0], false);
  assert.equal(ledger[1].excerpt.length, 1800);
});

test("reasoning tasks receive the run evidence ledger in addition to direct dependencies", async () => {
  let captured;
  const registry = {
    has: () => true,
    execute: async (name, _input, context) => {
      if (name === "wikipedia_search") return {
        query: "photosynthesis",
        results: [{ title: "Photosynthesis", extract: "Light energy is converted.", url: "https://en.wikipedia.org/wiki/Photosynthesis" }]
      };
      captured = context;
      return "synthesis complete";
    }
  };
  const result = await executePlan({ tasks: [
    { id: "research", tool: "wikipedia_search", input: "photosynthesis", depends_on: [] },
    { id: "synthesis", tool: "think", input: "Summarize the research.", depends_on: [] }
  ] }, registry);
  assert.equal(result.action, "autonomous");
  assert.equal(captured.__zero_agent_evidence_ledger__.length, 1);
  assert.equal(captured.__zero_agent_evidence_ledger__[0].title, "Photosynthesis");
  assert.equal(result.evidence_ledger.length, 1);
  assert.deepEqual(result.plan[1].depends_on, ["research"]);
});

test("evidence ledger indexes browser_task extraction steps", () => {
  const ledger = buildEvidenceLedger(
    [{ id: "browse", tool: "browser_task" }],
    {
      browse: {
        url: "https://example.com/start",
        title: "Research page",
        actions: [
          { action: "click", text: "Articles", url: "https://example.com/articles" },
          { action: "extract", url: "https://example.com/articles", text: "The page states that the project began in 2024." }
        ]
      }
    }
  );
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].provider, "Browser Run");
  assert.equal(ledger[0].url, "https://example.com/articles");
  assert.equal(ledger[0].excerpt, "The page states that the project began in 2024.");
});

test("final synthesis waits for browser_task extraction before reasoning", async () => {
  let captured;
  const registry = {
    has: () => true,
    execute: async (name, _input, context) => {
      if (name === "browser_task") return {
        url: "https://example.com",
        title: "Research page",
        actions: [{ action: "extract", url: "https://example.com/page", text: "Evidence excerpt." }]
      };
      captured = context;
      return "synthesis complete";
    }
  };
  const result = await executePlan({ tasks: [
    { id: "browse", tool: "browser_task", input: '{"url":"https://example.com","steps":[{"action":"extract"}]}', depends_on: [] },
    { id: "synthesis", tool: "think", input: "Synthesize the page.", depends_on: [] }
  ] }, registry);
  assert.deepEqual(result.plan[1].depends_on, ["browse"]);
  assert.equal(captured.__zero_agent_evidence_ledger__[0].excerpt, "Evidence excerpt.");
});

test("task timeout aborts the handler signal", async () => {
  let aborted = false;
  const registry = {
    has: () => true,
    execute: async (_name, _input, context) => new Promise((_resolve, reject) => {
      context.signal.addEventListener("abort", () => {
        aborted = true;
        reject(new Error("cancelled"));
      }, { once: true });
    })
  };
  const result = await executePlan({
    tasks: [{ id: "slow", tool: "slow_tool", input: "wait", depends_on: [] }]
  }, registry, { taskTimeoutMs: 100, planTimeoutMs: 500 });
  assert.equal(result.action, "failed");
  assert.equal(aborted, true);
});


test("web search snippets stay discovery-only until an original page is extracted", () => {
  const tasks = [
    { id: "search", tool: "web_search" },
    { id: "page", tool: "web_fetch" }
  ];
  const url = "https://example.com/research";
  const discovery = buildEvidenceLedger(tasks, {
    search: {
      source: "DuckDuckGo Lite",
      query: "example research",
      retrieved_at: "2026-11-29T09:00:00.000Z",
      results: [{ title: "Research page", extract: "Search result snippet.", url }]
    }
  });
  assert.equal(discovery.length, 1);
  assert.equal(discovery[0].discovery_only, true);
  assert.equal(discovery[0].provider, "DuckDuckGo Lite");
  assert.equal(discovery[0].retrieved_at, "2026-11-29T09:00:00.000Z");

  const verified = buildEvidenceLedger(tasks, {
    search: {
      source: "DuckDuckGo Lite",
      query: "example research",
      results: [{ title: "Research page", extract: "Search result snippet.", url }]
    },
    page: {
      title: "Research page — original",
      text: "The original page contains the full text and primary details for this research topic.",
      excerpt: "The original page contains the full text and primary details for this research topic.",
      source: "Original page fetch",
      url,
      requested_url: url,
      retrieved_at: "2026-11-29T09:05:00.000Z"
    }
  });
  assert.equal(verified.length, 1);
  assert.equal("discovery_only" in verified[0], false);
  assert.equal(verified[0].provider, "Original page fetch");
  assert.equal(verified[0].excerpt, "The original page contains the full text and primary details for this research topic.");
  assert.equal(verified[0].retrieved_at, "2026-11-29T09:05:00.000Z");
  assert.deepEqual(verified[0].providers, ["DuckDuckGo Lite", "Original page fetch"]);
});


test("evidence ledger preserves restricted fallback provider identity", () => {
  const ledger = buildEvidenceLedger(
    [{ id: "search", tool: "web_search" }],
    { search: {
      source: "Wikipedia (restricted fallback)",
      query: "autonomous agents",
      retrieved_at: "2026-11-29T10:00:00.000Z",
      results: [{
        title: "Intelligent agent",
        extract: "An autonomous agent is a system that acts toward goals.",
        url: "https://en.wikipedia.org/wiki/Intelligent_agent"
      }]
    } }
  );
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].provider, "Wikipedia (restricted fallback)");
  assert.equal(ledger[0].discovery_only, true);
});


test("final synthesis waits for web_fetch and normalizes its structured URL input", async () => {
  let pageInput;
  let synthesisContext;
  const registry = {
    has: () => true,
    execute: async (name, input, context) => {
      if (name === "web_search") return {
        source: "Test search",
        results: [{ title: "Original page", url: "https://example.org/article", extract: "Search snippet." }]
      };
      if (name === "web_fetch") {
        pageInput = input;
        return {
          title: "Original page",
          url: "https://example.org/article",
          requested_url: "https://example.org/article",
          excerpt: "Original page evidence excerpt.",
          text: "Original page evidence excerpt."
        };
      }
      synthesisContext = context;
      return "synthesis complete";
    }
  };
  const result = await executePlan({ tasks: [
    { id: "search", tool: "web_search", input: "topic", depends_on: [] },
    { id: "page", tool: "web_fetch", input: { url: "https://example.org/article" }, depends_on: ["search"] },
    { id: "synthesis", tool: "think", input: "Summarize the source.", depends_on: [] }
  ] }, registry);
  assert.equal(pageInput, '{"url":"https://example.org/article"}');
  assert.deepEqual(result.plan[2].depends_on, ["search", "page"]);
  assert.equal(synthesisContext.__zero_agent_evidence_ledger__[0].excerpt, "Original page evidence excerpt.");
});
