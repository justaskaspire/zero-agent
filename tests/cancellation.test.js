import test from "node:test";
import assert from "node:assert/strict";
import { createWikipediaResearchTool } from "../research-tool.js";
import { createScholarlyResearchTool } from "../scholarly-research-tool.js";
import { createTavilySearchTool } from "../web-search.js";

test("Wikipedia fetch inherits task abort signal", async () => {
  const taskController = new AbortController();
  let requestSignal;
  const tool = createWikipediaResearchTool({
    fetchImpl: async (_url, options) => new Promise((_resolve, reject) => {
      requestSignal = options.signal;
      options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })
  });
  const pending = tool("photosynthesis", { signal: taskController.signal });
  await Promise.resolve();
  taskController.abort();
  await assert.rejects(pending, /aborted/);
  assert.equal(requestSignal.aborted, true);
});

test("scholarly provider requests inherit task abort signal", async () => {
  const taskController = new AbortController();
  const requestSignals = [];
  const tool = createScholarlyResearchTool({
    fetchImpl: async (_url, options) => new Promise((_resolve, reject) => {
      requestSignals.push(options.signal);
      options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })
  });
  const pending = tool("AI safety", { signal: taskController.signal });
  await Promise.resolve();
  taskController.abort();
  await assert.rejects(pending, /All scholarly research sources are unavailable/);
  assert.equal(requestSignals.length, 2);
  assert.equal(requestSignals.every(signal => signal.aborted), true);
});

test("Tavily fetch inherits task abort signal", async () => {
  const taskController = new AbortController();
  let requestSignal;
  const tool = createTavilySearchTool({
    apiKey: "test-key",
    fetchImpl: async (_url, options) => new Promise((_resolve, reject) => {
      requestSignal = options.signal;
      options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
    })
  });
  const pending = tool("research agents", { signal: taskController.signal });
  await Promise.resolve();
  taskController.abort();
  await assert.rejects(pending, /aborted/);
  assert.equal(requestSignal.aborted, true);
});
