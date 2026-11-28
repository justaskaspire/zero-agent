/**
 * ZERO AGENT v0.3 — bounded autonomous execution core.
 * The planner proposes a DAG; this module validates and executes it.
 */

export const MAX_PLAN_TASKS = 6;
export const MAX_TASK_RETRIES = 1;
const ALLOWED_TOOLS = new Set(["think", "calculator", "datetime"]);

export async function executePlan(plan, env, model, calculate) {
  if (!plan || !Array.isArray(plan.tasks) || plan.tasks.length < 1 || plan.tasks.length > MAX_PLAN_TASKS) {
    throw new Error("Plan must contain between 1 and 6 tasks.");
  }

  const tasks = new Map();
  for (const task of plan.tasks) {
    if (!task || typeof task.id !== "string" || !/^[a-zA-Z0-9_-]{1,32}$/.test(task.id)) {
      throw new Error("Invalid task identifier.");
    }
    if (tasks.has(task.id)) throw new Error("Duplicate task identifier.");
    if (!ALLOWED_TOOLS.has(task.tool)) throw new Error("Unsupported tool in plan.");
    if (typeof task.input !== "string" || task.input.length > 2000) throw new Error("Invalid task input.");
    const dependencies = task.depends_on === undefined ? [] : task.depends_on;
    if (!Array.isArray(dependencies) || dependencies.some(id => typeof id !== "string" || id === task.id)) {
      throw new Error("Invalid task dependencies.");
    }
    tasks.set(task.id, { ...task, depends_on: dependencies, status: "pending" });
  }

  for (const task of tasks.values()) {
    for (const dependency of task.depends_on) {
      if (!tasks.has(dependency)) throw new Error("Plan references an unknown dependency.");
    }
  }

  const results = {};
  let completed = 0;
  let executionRounds = 0;

  while (completed < tasks.size) {
    executionRounds += 1;
    if (executionRounds > MAX_PLAN_TASKS) throw new Error("Plan contains a dependency cycle.");

    const ready = [...tasks.values()].filter(task =>
      task.status === "pending" && task.depends_on.every(id => tasks.get(id).status === "completed")
    );
    if (ready.length === 0) throw new Error("Plan cannot make progress.");

    // All tasks in this wave have satisfied dependencies, so they can run concurrently.
    const waveResults = await Promise.all(ready.map(async task => {
      task.status = "running";
      const context = Object.fromEntries(task.depends_on.map(id => [id, results[id]]));
      let lastError;
      for (let attempt = 0; attempt <= MAX_TASK_RETRIES; attempt += 1) {
        try {
          const value = await runTool(task, context, env, model, calculate);
          return { id: task.id, ok: true, value, attempts: attempt + 1 };
        } catch (error) {
          lastError = error;
        }
      }
      return { id: task.id, ok: false, error: safeError(lastError), attempts: MAX_TASK_RETRIES + 1 };
    }));

    for (const outcome of waveResults) {
      const task = tasks.get(outcome.id);
      if (!outcome.ok) {
        task.status = "failed";
        throw new Error("A planned task failed: " + outcome.id + " (" + outcome.error + ")");
      }
      task.status = "completed";
      results[outcome.id] = outcome.value;
      completed += 1;
    }
  }

  const lastTask = [...tasks.values()].at(-1);
  return {
    action: "autonomous",
    result: results[lastTask.id],
    plan: [...tasks.values()].map(({ id, tool, depends_on, status }) => ({ id, tool, depends_on, status })),
    task_results: results,
    execution: { completed: tasks.size, total: tasks.size, rounds: executionRounds }
  };
}

async function runTool(task, context, env, model, calculate) {
  if (task.tool === "calculator") return calculate(task.input);
  if (task.tool === "datetime") {
    const now = new Date();
    return { iso: now.toISOString(), utc: now.toUTCString(), note: "Time is reported in UTC." };
  }
  if (task.tool === "think") {
    const prior = Object.keys(context).length ? JSON.stringify(context) : "No prior task results.";
    const response = await env.AI.run(model, {
      messages: [
        { role: "system", content: "You are ZERO AGENT. Complete the assigned subtask using only the supplied context and your general knowledge. Be clear about uncertainty. Do not claim external access." },
        { role: "user", content: "Goal/subtask: " + task.input + "\nAvailable prerequisite results: " + prior }
      ],
      temperature: 0.2,
      max_tokens: 700,
      chat_template_kwargs: { enable_thinking: false }
    });
    const text = typeof response === "string" ? response : (response?.response ?? response?.result ?? "");
    if (typeof text !== "string" || !text.trim()) throw new Error("AI returned an empty subtask result.");
    return text.trim();
  }
  throw new Error("Tool is not registered.");
}

function safeError(error) {
  return error instanceof Error ? error.message.slice(0, 160) : "Unknown tool error";
}
