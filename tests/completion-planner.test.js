import test from "node:test";
import assert from "node:assert/strict";
import { evaluateGoalCompletion } from "../completion-planner.js";

const tools = [
  { name: "web_search", description: "Search web", permission: "automatic" },
  { name: "browser_open", description: "Inspect page", permission: "automatic" },
  { name: "think", description: "Synthesize", permission: "automatic" }
];

test("completion evaluator returns complete without follow-up tasks", async () => {
  const result = await evaluateGoalCompletion({
    goal: "Research the topic",
    plan: [{ id: "task_1", tool: "think" }],
    taskResults: {},
    evidenceLedger: [],
    availableTools: tools,
    AI: { run: async () => ({ response: JSON.stringify({ complete: true, reason: "The request is answered.", tasks: [] }) }) }
  });
  assert.equal(result.status, "complete");
  assert.deepEqual(result.tasks, []);
});

test("completion evaluator accepts only bounded trusted follow-up tasks", async () => {
  const result = await evaluateGoalCompletion({
    goal: "Research the topic",
    plan: [{ id: "task_1", tool: "think" }],
    taskResults: {},
    evidenceLedger: [],
    availableTools: tools,
    AI: { run: async () => ({ response: JSON.stringify({
      complete: false,
      reason: "A second source is needed.",
      tasks: [
        { id: "followup_search", tool: "web_search", input: "Find a second independent source", depends_on: [] },
        { id: "followup_final", tool: "think", input: "Synthesize the sources", depends_on: ["followup_search", "task_1"] }
      ]
    }) }) }
  });
  assert.equal(result.status, "incomplete");
  assert.equal(result.tasks.length, 2);
});

test("completion evaluator rejects unregistered tools", async () => {
  const result = await evaluateGoalCompletion({
    goal: "Research",
    plan: [],
    taskResults: {},
    evidenceLedger: [],
    availableTools: tools,
    AI: { run: async () => ({ response: JSON.stringify({
      complete: false,
      reason: "Need more.",
      tasks: [{ id: "followup_1", tool: "shell", input: "run arbitrary code", depends_on: [] }]
    }) }) }
  });
  assert.equal(result.status, "uncertain");
  assert.deepEqual(result.tasks, []);
});

test("completion evaluator rejects follow-up plans without a final synthesis task", async () => {
  const result = await evaluateGoalCompletion({
    goal: "Research",
    plan: [],
    taskResults: {},
    evidenceLedger: [],
    availableTools: tools,
    AI: { run: async () => ({ response: JSON.stringify({
      complete: false,
      reason: "Need more.",
      tasks: [{ id: "followup_1", tool: "web_search", input: "Search", depends_on: [] }]
    }) }) }
  });
  assert.equal(result.status, "uncertain");
});
