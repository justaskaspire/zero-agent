import test from "node:test";
import assert from "node:assert/strict";
import { createWikipediaResearchTool } from "../research-tool.js";
import { createScholarlyResearchTool } from "../scholarly-research-tool.js";
import { createTavilySearchTool } from "../web-search.js";
import { executePlan } from "../agent-core.js";
import { createToolRegistry } from "../tool-registry.js";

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


test("job cancellation stops execution before the first task wave", async () => {
  const registry = createToolRegistry();
  let executed = false;
  registry.register({
    name: "read_only",
    description: "A harmless test tool.",
    permission: "automatic",
    inputSchema: { validate: value => typeof value === "string" },
    handler: async value => { executed = true; return value; }
  });
  const cancellation = new Error("Job cancellation requested.");
  cancellation.code = "JOB_CANCELLED";
  await assert.rejects(
    () => executePlan({ tasks: [{ id: "one", tool: "read_only", input: "test", depends_on: [] }] }, registry, {
      onCheckpoint: async () => { throw cancellation; }
    }),
    error => error.code === "JOB_CANCELLED"
  );
  assert.equal(executed, false);
});
