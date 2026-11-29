import test from "node:test";
import assert from "node:assert/strict";
import { createWikipediaResearchTool } from "../research-tool.js";
import { createScholarlyResearchTool } from "../scholarly-research-tool.js";
import { createTavilySearchTool } from "../web-search.js";
import { executePlan } from "../agent-core.js";
import { createToolRegistry } from "../tool-registry.js";
import { createMemoryStore } from "../memory-store.js";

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


test("running durable jobs record cancellation requests and fence normal completion", async () => {
  const row = {
    id: "job-running", goal: "test", status: "running", result_json: null,
    created_at: 1, updated_at: 2, lease_until: 100000, attempt_count: 1,
    max_attempts: 3, claim_token: "claim-1", last_error: null,
    completed_at: null, checkpoint_json: null, cancel_requested_at: null
  };
  const db = {
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async run() {
          if (sql.includes("SET cancel_requested_at = COALESCE")) {
            if (row.status !== "running" || row.cancel_requested_at !== null) return { meta: { changes: 0 } };
            row.cancel_requested_at = values[0];
            row.updated_at = values[1];
            return { meta: { changes: 1 } };
          }
          if (sql.includes("SET status = ?") && sql.includes("cancel_requested_at IS NULL")) {
            const [status, result_json, last_error, updated_at, completed_at, id, token, now] = values;
            if (row.id !== id || row.status !== "running" || row.claim_token !== token ||
                row.lease_until < now || (status !== "cancelled" && row.cancel_requested_at !== null)) {
              return { meta: { changes: 0 } };
            }
            Object.assign(row, { status, result_json, last_error, updated_at, completed_at });
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        },
        async first() { return { ...row }; }
      };
      return statement;
    }
  };
  const store = createMemoryStore(db);
  assert.deepEqual(await store.cancelJob("job-running", 50), { cancelled: false, requested: true });
  assert.equal((await store.getJob("job-running")).cancel_requested_at, 50);
  assert.equal(await store.finishJob("job-running", "claim-1", "completed", { result: "late" }, 60), false);
  assert.equal(await store.finishJob("job-running", "claim-1", "cancelled", { action: "cancelled" }, 60), true);
  assert.equal(row.status, "cancelled");
});
