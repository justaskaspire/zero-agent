import { buildEvidenceLedger } from "./evidence-ledger.js";
/**
 * ZERO AGENT v1.0 — bounded, failure-aware, resumable plan execution.
 */
export const MAX_PLAN_TASKS = 12;
export const MAX_TASK_RETRIES = 1;
export const DEFAULT_TASK_TIMEOUT_MS = 45_000;
export const DEFAULT_PLAN_TIMEOUT_MS = 110_000;

export async function executePlan(plan, registry, {
  taskTimeoutMs = DEFAULT_TASK_TIMEOUT_MS,
  planTimeoutMs = DEFAULT_PLAN_TIMEOUT_MS,
  initialResults = {},
  completedTaskIds = [],
  approvedTaskIds = [],
  executionId = null,
  onCheckpoint = null
} = {}) {
  if (!plan || !Array.isArray(plan.tasks) || plan.tasks.length < 1 || plan.tasks.length > MAX_PLAN_TASKS) {
    throw new Error("Plan must contain between 1 and 12 tasks.");
  }
  if (!Number.isFinite(taskTimeoutMs) || taskTimeoutMs < 100 || taskTimeoutMs > 60_000) throw new Error("Invalid task timeout.");
  if (!Number.isFinite(planTimeoutMs) || planTimeoutMs < 100 || planTimeoutMs > 120_000) throw new Error("Invalid plan timeout.");

  // Preserve already-valid IDs for backwards compatibility. Replace only
  // missing or invalid model-generated IDs, then remap dependency references.
  const aliases = new Map();
  const normalizedTasks = plan.tasks.map((task, index) => {
    const originalId = task?.id;
    const valid = typeof originalId === "string" && /^[a-zA-Z0-9_-]{1,32}$/.test(originalId);
    const id = valid ? originalId : `task_${index + 1}`;
    if (originalId !== undefined && originalId !== null) {
      const key = `${typeof originalId}:${String(originalId)}`;
      if (aliases.has(key)) throw new Error("Duplicate task identifier.");
      aliases.set(key, id);
    }
    return { ...task, id };
  }).map(task => ({
    ...task,
    depends_on: Array.isArray(task.depends_on)
      ? task.depends_on.map(dependency => aliases.get(`${typeof dependency}:${String(dependency)}`) || dependency)
      : task.depends_on
  }));

  // The final reasoning step must wait for every research task so it sees
  // the complete evidence ledger, even if the model omitted a dependency.
  const finalTask = normalizedTasks[normalizedTasks.length - 1];
  if (finalTask?.tool === "think") {
    const researchIds = normalizedTasks
      .filter(task => task.tool === "wikipedia_search" || task.tool === "scholarly_search" || task.tool === "web_search" || task.tool === "web_fetch" || task.tool === "browser_open" || task.tool === "browser_task" || task.tool === "browser_visual_inspect")
      .map(task => task.id)
      .filter(id => id !== finalTask.id);
    const dependencies = Array.isArray(finalTask.depends_on) ? finalTask.depends_on : [];
    finalTask.depends_on = [...new Set([...dependencies, ...researchIds])];
  }

  const tasks = new Map();
  for (const task of normalizedTasks) {
    if (task.id === "__zero_agent_evidence_ledger__") throw new Error("Task identifier is reserved.");
    if (tasks.has(task.id)) throw new Error("Duplicate task identifier.");
    if (!registry.has(task.tool)) throw new Error("Unsupported tool in plan.");
    let input = task.input;
    if (task.tool === "browser_limits" && (input === undefined || input === null)) input = "";
    // Models often express structured browser/page-fetch arguments as nested JSON objects.
    // Normalize only explicitly read-only URL tools; all other tools keep
    // the strict string-only input contract.
    if (["browser_open", "browser_task", "browser_visual_inspect", "web_fetch"].includes(task.tool) &&
        input && typeof input === "object" && !Array.isArray(input)) {
      input = JSON.stringify(input);
    }
    if (typeof input !== "string" || input.length > 2000) throw new Error("Invalid task input.");
    const dependencies = task.depends_on === undefined ? [] : task.depends_on;
    if (!Array.isArray(dependencies) || dependencies.length > MAX_PLAN_TASKS ||
        dependencies.some(id => typeof id !== "string" || id === task.id) ||
        new Set(dependencies).size !== dependencies.length) {
      throw new Error("Invalid task dependencies.");
    }
    tasks.set(task.id, { ...task, input, depends_on: dependencies, status: "pending" });
  }
  for (const task of tasks.values()) {
    for (const dependency of task.depends_on) if (!tasks.has(dependency)) throw new Error("Plan references an unknown dependency.");
  }

  if (!initialResults || typeof initialResults !== "object" || Array.isArray(initialResults) ||
      !Array.isArray(completedTaskIds) || !Array.isArray(approvedTaskIds)) throw new Error("Invalid resume state.");
  const completedSet = new Set(completedTaskIds);
  const approvedSet = new Set(approvedTaskIds);
  if ([...completedSet, ...approvedSet].some(id => typeof id !== "string" || !tasks.has(id))) throw new Error("Resume state references an unknown task.");
  for (const id of completedSet) tasks.get(id).status = "completed";
  const results = Object.assign(Object.create(null), initialResults);
  let completed = completedSet.size;
  let executionRounds = 0;
  const deadline = Date.now() + planTimeoutMs;
  const checkpointState = () => ({
    plan: [...tasks.values()].map(({ id, tool, input, depends_on }) => ({ id, tool, input, depends_on })),
    task_results: { ...results },
    completed_task_ids: [...tasks.values()].filter(task => task.status === "completed").map(task => task.id)
  });
  if (typeof onCheckpoint === "function") await persistCheckpoint(onCheckpoint, checkpointState);
  while (completed < tasks.size) {
    executionRounds += 1;
    if (executionRounds > MAX_PLAN_TASKS) throw new Error("Plan contains a dependency cycle.");
    const remaining = deadline - Date.now();
    if (remaining <= 0) return failedResult(tasks, results, completed, executionRounds, "Plan execution time limit exceeded.");
    const ready = [...tasks.values()].filter(task => task.status === "pending" && task.depends_on.every(id => tasks.get(id).status === "completed"));
    if (!ready.length) throw new Error("Plan cannot make progress.");

    const waveResults = await Promise.all(ready.map(async task => {
      task.status = "running";
      const context = Object.fromEntries(task.depends_on.map(id => [id, results[id]]));
      const evidenceLedger = buildEvidenceLedger([...tasks.values()], results);
      if (evidenceLedger.length) context.__zero_agent_evidence_ledger__ = evidenceLedger;
      let lastError;
      const toolInfo = typeof registry.describe === "function" ? registry.describe().find(item => item.name === task.tool) : null;
      const maxAttempts = toolInfo?.permission === "approval_required" ? 0 : MAX_TASK_RETRIES;
      for (let attempt = 0; attempt <= maxAttempts; attempt += 1) {
        const remainingTime = deadline - Date.now();
        if (remainingTime <= 0) {
          lastError = new Error("Plan execution time limit exceeded.");
          break;
        }
        try {
          const controller = new AbortController();
          const taskContext = { ...context, signal: controller.signal };
          const value = await withTimeout(
            registry.execute(task.tool, task.input, taskContext, {
              approved: approvedSet.has(task.id),
              idempotencyKey: executionId ? `${executionId}:${task.id}` : null
            }),
            Math.min(taskTimeoutMs, remainingTime),
            () => controller.abort(new Error("Task execution time limit exceeded."))
          );
          return { id: task.id, ok: true, value, attempts: attempt + 1 };
        } catch (error) {
          lastError = error;
          if (error?.code === "APPROVAL_REQUIRED" || error?.message === "Tool is blocked by policy." ||
              error?.code === "TASK_TIMEOUT") break;
        }
      }
      return {
        id: task.id, ok: false, error: safeError(lastError),
        attempts: lastError?.code === "APPROVAL_REQUIRED" ? 0 : maxAttempts + 1,
        code: lastError?.code
      };
    }));

    let approvalOutcome = null;
    let failureOutcome = null;
    for (const outcome of waveResults) {
      const task = tasks.get(outcome.id);
      if (!outcome.ok) {
        task.status = outcome.code === "APPROVAL_REQUIRED" ? "awaiting_approval" : "failed";
        if (outcome.code === "APPROVAL_REQUIRED") approvalOutcome ||= outcome;
        else failureOutcome ||= outcome;
        continue;
      }
      task.status = "completed";
      results[outcome.id] = outcome.value;
      completed += 1;
    }
    if (typeof onCheckpoint === "function" && waveResults.some(outcome => outcome.ok)) {
      await persistCheckpoint(onCheckpoint, checkpointState);
    }
    if (failureOutcome) {
      return failedResult(tasks, results, completed, executionRounds, failureOutcome.error, failureOutcome.id);
    }
    if (approvalOutcome) {
      const task = tasks.get(approvalOutcome.id);
      const alreadyCompleted = [...tasks.values()].filter(item => item.status === "completed").map(item => item.id);
      return {
        action: "approval_required",
        approval: { tool: task.tool, task_id: task.id, message: "This tool needs explicit user approval. No action was performed." },
        plan: planSummary(tasks), task_results: results,
        evidence_ledger: buildEvidenceLedger([...tasks.values()], results),
        pending_execution: {
          plan: [...tasks.values()].map(item => ({ id: item.id, tool: item.tool, input: item.input, depends_on: item.depends_on || [] })),
          task_results: results,
          completed_task_ids: alreadyCompleted,
          task_id: task.id
        },
        execution: { completed, total: tasks.size, rounds: executionRounds }
      };
    }
  }

  const lastTask = [...tasks.values()].at(-1);
  return {
    action: "autonomous",
    result: results[lastTask.id],
    plan: planSummary(tasks),
    task_results: results,
    evidence_ledger: buildEvidenceLedger([...tasks.values()], results),
    execution: { completed: tasks.size, total: tasks.size, rounds: executionRounds }
  };
}

function withTimeout(promise, timeoutMs, onTimeout = null) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      try { if (typeof onTimeout === "function") onTimeout(); } catch {}
      const error = new Error("Task execution time limit exceeded.");
      error.code = "TASK_TIMEOUT";
      reject(error);
    }, timeoutMs);
    Promise.resolve(promise).then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); }
    );
  });
}

function planSummary(tasks) {
  return [...tasks.values()].map(({ id, tool, depends_on, status }) => ({ id, tool, depends_on, status }));
}
function failedResult(tasks, results, completed, rounds, error, failedTaskId = null) {
  return {
    action: "failed",
    error: String(error || "Task failed.").slice(0, 160),
    failed_task_id: failedTaskId,
    plan: planSummary(tasks),
    task_results: results,
    evidence_ledger: buildEvidenceLedger([...tasks.values()], results),
    execution: { completed, total: tasks.size, rounds }
  };
}
function safeError(error) {
  return error instanceof Error ? error.message.slice(0, 160) : "Unknown tool error";
}

async function persistCheckpoint(callback, getState) {
  try { await callback(getState()); }
  catch (error) {
    if (error?.code === "JOB_CANCELLED") throw error;
    const failure = new Error("Could not persist the background task checkpoint.");
    failure.code = "CHECKPOINT_PERSIST_FAILED";
    throw failure;
  }
}
