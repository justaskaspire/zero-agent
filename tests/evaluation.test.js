import test from "node:test";
import assert from "node:assert/strict";
import worker from "../index.js";

const API_KEY = "evaluation-secret";

function request(message) {
  return new Request("https://zero-agent.test/api/agent", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${API_KEY}`
    },
    body: JSON.stringify({ message })
  });
}

function env(run) {
  return {
    AGENT_API_KEY: API_KEY,
    AGENT_RATE_LIMITER: { limit: async () => ({ success: true }) },
    AI: { run }
  };
}

async function evaluate(message, ai) {
  const response = await worker.fetch(request(message), env(ai));
  return { status: response.status, body: await response.json() };
}

test("evaluation: planner accepts a Markdown-fenced task graph", async () => {
  const result = await evaluate("Calculate 19 times 23.", async (_model, input) => {
    if (input.messages[0].content.includes("task planner")) {
      return { response: "```json\n{\"tasks\":[{\"id\":\"multiply\",\"tool\":\"calculator\",\"input\":\"19 * 23\",\"depends_on\":[]}] }\n```" };
    }
    return { response: "19 multiplied by 23 is 437." };
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.task_results.multiply, 437);
  assert.equal(result.body.result, "19 multiplied by 23 is 437.");
  assert.equal(result.body.answer_synthesized, true);
});

test("evaluation: dependency results reach the reasoning tool", async () => {
  let sawDependencyResult = false;
  const result = await evaluate("Calculate 8 plus 9, then explain the result.", async (_model, input) => {
    const system = input.messages[0].content;
    if (system.includes("task planner")) {
      return { response: JSON.stringify({ tasks: [
        { id: "sum", tool: "calculator", input: "8 + 9", depends_on: [] },
        { id: "explain", tool: "think", input: "Explain the calculation result.", depends_on: ["sum"] }
      ] }) };
    }
    const prompt = input.messages[1].content;
    sawDependencyResult = prompt.includes('Task sum:') && prompt.includes('17');
    return { response: "8 + 9 equals 17." };
  });

  assert.equal(result.status, 200);
  assert.equal(sawDependencyResult, true);
  assert.equal(result.body.result, "8 + 9 equals 17.");
  assert.equal(result.body.execution.completed, 2);
});

test("evaluation: malformed planner output triggers a direct-answer fallback", async () => {
  let calls = 0;
  const result = await evaluate("Explain what a computer CPU does.", async () => {
    calls += 1;
    return calls === 1
      ? { response: "I will think about this. No JSON." }
      : { response: "A CPU executes instructions and coordinates the computer's operations." };
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.fallback_used, true);
  assert.match(result.body.result, /executes instructions/i);
  assert.equal(calls, 2);
});

test("evaluation: non-reasoning final tools are followed by answer synthesis", async () => {
  let calls = 0;
  const result = await evaluate("What is 144 divided by 12? Explain briefly.", async (_model, input) => {
    calls += 1;
    if (input.messages[0].content.includes("task planner")) {
      return { response: JSON.stringify({ tasks: [
        { id: "divide", tool: "calculator", input: "144 / 12", depends_on: [] }
      ] }) };
    }
    assert.match(input.messages[1].content, /144/);
    return { response: "144 divided by 12 is 12." };
  });

  assert.equal(result.status, 200);
  assert.equal(result.body.task_results.divide, 12);
  assert.equal(result.body.result, "144 divided by 12 is 12.");
  assert.equal(calls, 2);
});

test("evaluation: unsupported tool plans fail safely without exposing internals", async () => {
  const result = await evaluate("Do something unsupported.", async () => ({
    response: JSON.stringify({ tasks: [
      { id: "unsafe", tool: "arbitrary_browser", input: "visit a site", depends_on: [] }
    ] })
  }));

  assert.equal(result.status, 500);
  assert.equal(result.body.code, "AGENT_EXECUTION_FAILED");
  assert.equal(result.body.failure_reason, "invalid_or_unsupported_plan");
  assert.equal("detail" in result.body, false);
  assert.equal("stack" in result.body, false);
});


test("evaluation: one bounded recovery replans after a failed reasoning task and reuses completed work", async () => {
  let plannerCalls = 0;
  let recoveryCalls = 0;
  let thinkCalls = 0;
  const result = await evaluate("Calculate 8 plus 9, then explain the result.", async (_model, input) => {
    const system = input.messages[0].content;
    if (system.includes("task planner")) {
      plannerCalls += 1;
      return { response: JSON.stringify({ tasks: [
        { id: "sum", tool: "calculator", input: "8 + 9", depends_on: [] },
        { id: "explain", tool: "think", input: "Explain the calculation result.", depends_on: ["sum"] }
      ] }) };
    }
    if (system.includes("bounded recovery planner")) {
      recoveryCalls += 1;
      return { response: JSON.stringify({ tasks: [
        { id: "replan_explain", tool: "think", input: "Use the completed calculation to explain the result.", depends_on: ["sum"] }
      ] }) };
    }
    thinkCalls += 1;
    return thinkCalls <= 2
      ? { response: "" }
      : { response: "8 + 9 equals 17. The calculator completed the sum before recovery." };
  });

  assert.equal(result.status, 200);
  assert.equal(plannerCalls, 1);
  assert.equal(recoveryCalls, 1);
  assert.equal(thinkCalls, 3);
  assert.equal(result.body.recovery_attempted, true);
  assert.equal(result.body.recovery_succeeded, true);
  assert.equal(result.body.replan_count, 1);
  assert.equal(result.body.task_results.sum, 17);
  assert.equal(result.body.execution.completed, 2);
  assert.match(result.body.result, /8 \+ 9 equals 17/);
});

test("evaluation: recovery planner output with non-replan task IDs is rejected safely", async () => {
  let recoveryCalls = 0;
  const result = await evaluate("Calculate and explain.", async (_model, input) => {
    const system = input.messages[0].content;
    if (system.includes("task planner")) return { response: JSON.stringify({ tasks: [
      { id: "sum", tool: "calculator", input: "2 + 2", depends_on: [] },
      { id: "explain", tool: "think", input: "Explain.", depends_on: ["sum"] }
    ] }) };
    if (system.includes("bounded recovery planner")) {
      recoveryCalls += 1;
      return { response: JSON.stringify({ tasks: [
        { id: "wrong_prefix", tool: "think", input: "Try again.", depends_on: ["sum"] }
      ] }) };
    }
    return { response: "" };
  });

  assert.equal(result.status, 200);
  assert.equal(recoveryCalls, 1);
  assert.equal(result.body.action, "failed");
  assert.equal(result.body.recovery_attempted, true);
  assert.equal(result.body.recovery_succeeded, false);
});
