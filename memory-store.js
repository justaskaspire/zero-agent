/**
 * ZERO AGENT v0.6 — optional Cloudflare D1 persistence.
 * Memory is explicitly user-managed; the agent never silently writes personal facts.
 */
const MAX_MEMORY_CHARS = 1200;

export function createMemoryStore(db) {
  if (!db || typeof db.prepare !== "function") throw new Error("A Cloudflare D1 binding is required.");
  return Object.freeze({
    async saveRun({ id, goal, status, result, plan, createdAt = Date.now() }) {
      await db.prepare(
        "INSERT INTO agent_runs (id, goal, status, result_json, plan_json, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(
        id, String(goal).slice(0, 4000), status,
        safeJson(result, 50000), safeJson(plan, 12000), createdAt
      ).run();
    },
    async listRuns(limit = 20) {
      const bounded = Math.max(1, Math.min(50, Number(limit) || 20));
      const result = await db.prepare(
        "SELECT id, goal, status, result_json, plan_json, created_at FROM agent_runs ORDER BY created_at DESC LIMIT ?"
      ).bind(bounded).all();
      return (result.results || []).map(row => ({
        id: row.id, goal: row.goal, status: row.status,
        result: parseJson(row.result_json), plan: parseJson(row.plan_json), created_at: row.created_at
      }));
    },
    async remember({ id, category = "note", content, createdAt = Date.now() }) {
      if (typeof content !== "string" || !content.trim() || content.length > MAX_MEMORY_CHARS) {
        throw new Error("Memory content must be between 1 and 1200 characters.");
      }
      const safeCategory = typeof category === "string" && /^[a-z0-9_-]{1,24}$/i.test(category) ? category : "note";
      await db.prepare(
        "INSERT INTO agent_memories (id, category, content, created_at) VALUES (?, ?, ?, ?)"
      ).bind(id, safeCategory, content.trim(), createdAt).run();
    },
    async rememberOnce({ id, category = "note", content, createdAt = Date.now() }) {
      if (typeof content !== "string" || !content.trim() || content.length > MAX_MEMORY_CHARS) {
        throw new Error("Memory content must be between 1 and 1200 characters.");
      }
      if (typeof id !== "string" || !id || id.length > 240) throw new Error("A valid idempotency ID is required.");
      const safeCategory = typeof category === "string" && /^[a-z0-9_-]{1,24}$/i.test(category) ? category : "note";
      const result = await db.prepare(
        "INSERT INTO agent_memories (id, category, content, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING"
      ).bind(id, safeCategory, content.trim(), createdAt).run();
      return Number(result.meta?.changes || 0) === 1;
    },
    async updateMemory({ id, category = "note", content }) {
      if (typeof content !== "string" || !content.trim() || content.length > MAX_MEMORY_CHARS) {
        throw new Error("Memory content must be between 1 and 1200 characters.");
      }
      const safeCategory = typeof category === "string" && /^[a-z0-9_-]{1,24}$/i.test(category) ? category : "note";
      const result = await db.prepare(
        "UPDATE agent_memories SET category = ?, content = ? WHERE id = ?"
      ).bind(safeCategory, content.trim(), id).run();
      return Number(result.meta?.changes || 0) > 0;
    },
    async listMemories(limit = 30) {
      const bounded = Math.max(1, Math.min(50, Number(limit) || 30));
      const result = await db.prepare(
        "SELECT id, category, content, created_at FROM agent_memories ORDER BY created_at DESC LIMIT ?"
      ).bind(bounded).all();
      return result.results || [];
    },
    async deleteMemory(id) {
      const result = await db.prepare("DELETE FROM agent_memories WHERE id = ?").bind(id).run();
      return Number(result.meta?.changes || 0) > 0;
    },
    async clearMemories() {
      await db.prepare("DELETE FROM agent_memories").run();
    },
    async createJob({ id, goal, createdAt = Date.now() }) {
      if (typeof goal !== "string" || !goal.trim() || goal.length > 4000) throw new Error("Job goal must be between 1 and 4000 characters.");
      await db.prepare(
        "INSERT INTO agent_jobs (id, goal, status, created_at, updated_at, lease_until) VALUES (?, ?, 'pending', ?, ?, 0)"
      ).bind(id, goal.trim(), createdAt, createdAt).run();
    },
    async getJob(id) {
      const row = await db.prepare(
        "SELECT id, goal, status, result_json, created_at, updated_at, lease_until, attempt_count, max_attempts, last_error, completed_at, checkpoint_json, cancel_requested_at FROM agent_jobs WHERE id = ? LIMIT 1"
      ).bind(id).first();
      return row ? {
        id: row.id, goal: row.goal, status: row.status,
        result: parseJson(row.result_json), created_at: row.created_at,
        updated_at: row.updated_at, lease_until: row.lease_until,
        attempt_count: Number(row.attempt_count || 0), max_attempts: Number(row.max_attempts || 3),
        last_error: row.last_error || null, completed_at: row.completed_at || null, checkpoint: parseJson(row.checkpoint_json), cancel_requested_at: row.cancel_requested_at || null
      } : null;
    },
    async listJobs(limit = 20) {
      const bounded = Math.max(1, Math.min(50, Number(limit) || 20));
      const result = await db.prepare(
        "SELECT id, goal, status, result_json, created_at, updated_at, attempt_count, max_attempts, last_error, completed_at, checkpoint_json, cancel_requested_at FROM agent_jobs ORDER BY created_at DESC LIMIT ?"
      ).bind(bounded).all();
      return (result.results || []).map(row => {
        const checkpoint = parseJson(row.checkpoint_json);
        return {
          id: row.id, goal: row.goal, status: row.status,
          result: parseJson(row.result_json), created_at: row.created_at, updated_at: row.updated_at,
          attempt_count: Number(row.attempt_count || 0), max_attempts: Number(row.max_attempts || 3),
          last_error: row.last_error || null, completed_at: row.completed_at || null,
          cancel_requested_at: row.cancel_requested_at || null,
          progress: checkpoint ? { completed: Array.isArray(checkpoint.completed_task_ids) ? checkpoint.completed_task_ids.length : 0,
            total: Array.isArray(checkpoint.plan) ? checkpoint.plan.length : 0 } : null
        };
      });
    },
    async saveJobCheckpoint(id, claimToken, checkpoint, updatedAt = Date.now(), leaseMs = 180_000) {
      const encoded = requiredJson(checkpoint, 50000);
      const leaseUntil = updatedAt + Math.max(60_000, Math.min(900_000, leaseMs));
      // A successful checkpoint is also a lease heartbeat. An expired worker
      // cannot revive its lease, even if no replacement worker has claimed yet.
      const saved = await db.prepare(
        "UPDATE agent_jobs SET checkpoint_json = ?, updated_at = ?, lease_until = ? WHERE id = ? AND status = 'running' AND claim_token = ? AND lease_until >= ?"
      ).bind(encoded, updatedAt, leaseUntil, id, claimToken, updatedAt).run();
      return Number(saved.meta?.changes || 0) === 1;
    },
    async failExhaustedJobs(now = Date.now()) {
      const message = "Job stopped after reaching its maximum retry count.";
      const result = await db.prepare(
        "UPDATE agent_jobs SET status = 'failed', result_json = ?, last_error = ?, updated_at = ?, lease_until = 0, completed_at = ? WHERE status = 'running' AND lease_until < ? AND attempt_count >= max_attempts"
      ).bind(safeJson({ action: "failed", error: message }, 50000), message, now, now, now).run();
      return Number(result.meta?.changes || 0);
    },
    async claimNextJob(now = Date.now(), leaseMs = 180_000) {
      const candidate = await db.prepare(
        "SELECT id FROM agent_jobs WHERE status = 'pending' OR (status = 'running' AND lease_until < ? AND attempt_count < max_attempts) ORDER BY created_at ASC LIMIT 1"
      ).bind(now).first();
      if (!candidate?.id) return null;
      const leaseUntil = now + Math.max(60_000, Math.min(900_000, leaseMs));
      const claimToken = crypto.randomUUID();
      const claimed = await db.prepare(
        "UPDATE agent_jobs SET status = 'running', updated_at = ?, lease_until = ?, claim_token = ?, attempt_count = attempt_count + 1, last_error = NULL WHERE id = ? AND (status = 'pending' OR (status = 'running' AND lease_until < ? AND attempt_count < max_attempts))"
      ).bind(now, leaseUntil, claimToken, candidate.id, now).run();
      if (Number(claimed.meta?.changes || 0) !== 1) return null;
      const job = await createMemoryStore(db).getJob(candidate.id);
      return job ? { ...job, claim_token: claimToken } : null;
    },
    async finishJob(id, claimToken, status, result, updatedAt = Date.now()) {
      if (!["completed", "failed", "awaiting_approval", "cancelled"].includes(status)) throw new Error("Invalid job status.");
      if (typeof claimToken !== "string" || !claimToken) throw new Error("A valid job claim token is required.");
      const errorMessage = status === "failed" ? String(result?.error || "Job failed.").slice(0, 1000) : null;
      const completedAt = status === "awaiting_approval" ? null : updatedAt;
      const saved = await db.prepare(
        "UPDATE agent_jobs SET status = ?, result_json = ?, last_error = ?, updated_at = ?, completed_at = ?, lease_until = 0, claim_token = NULL WHERE id = ? AND status = 'running' AND claim_token = ? AND lease_until >= ? AND (? = 'cancelled' OR cancel_requested_at IS NULL)"
      ).bind(status, safeJson(result, 50000), errorMessage, updatedAt, completedAt, id, claimToken, updatedAt, status).run();
      return Number(saved.meta?.changes || 0) === 1;
    },
    async resolveAwaitingJob(id, status, result, updatedAt = Date.now()) {
      if (!["awaiting_approval", "completed", "failed"].includes(status)) throw new Error("Invalid resolved job status.");
      const lastError = status === "failed" ? String(result?.error || "Job failed.").slice(0, 1000) : null;
      const completedAt = status === "awaiting_approval" ? null : updatedAt;
      const saved = await db.prepare(
        "UPDATE agent_jobs SET status = ?, result_json = ?, last_error = ?, updated_at = ?, completed_at = ?, lease_until = 0, claim_token = NULL WHERE id = ? AND status = 'awaiting_approval'"
      ).bind(status, safeJson(result, 50000), lastError, updatedAt, completedAt, id).run();
      return Number(saved.meta?.changes || 0) === 1;
    },
    async cancelJob(id, updatedAt = Date.now()) {
      const pending = await db.prepare(
        "UPDATE agent_jobs SET status = 'cancelled', updated_at = ?, completed_at = ?, lease_until = 0 WHERE id = ? AND status = 'pending'"
      ).bind(updatedAt, updatedAt, id).run();
      if (Number(pending.meta?.changes || 0) === 1) return { cancelled: true, requested: false };
      const running = await db.prepare(
        "UPDATE agent_jobs SET cancel_requested_at = COALESCE(cancel_requested_at, ?), updated_at = ? WHERE id = ? AND status = 'running' AND cancel_requested_at IS NULL"
      ).bind(updatedAt, updatedAt, id).run();
      if (Number(running.meta?.changes || 0) === 1) return { cancelled: false, requested: true };
      const current = await createMemoryStore(db).getJob(id);
      if (current?.status === 'running' && current.cancel_requested_at) return { cancelled: false, requested: true };
      return null;
    },
    async createApproval({ id, taskId, tool, goal, pendingExecution, jobId = null, createdAt = Date.now() }) {
      await db.prepare(
        "INSERT INTO agent_approvals (id, task_id, tool, goal, plan_json, task_results_json, completed_task_ids_json, status, created_at, updated_at, job_id) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)"
      ).bind(
        id, taskId, tool, String(goal).slice(0, 4000),
        requiredJson(pendingExecution.plan, 50000),
        requiredJson(pendingExecution.task_results, 50000),
        requiredJson(pendingExecution.completed_task_ids, 4000),
        createdAt, createdAt, jobId
      ).run();
    },
    async getApproval(id) {
      const row = await db.prepare(
        "SELECT id, task_id, tool, goal, plan_json, task_results_json, completed_task_ids_json, status, created_at, updated_at, job_id FROM agent_approvals WHERE id = ? LIMIT 1"
      ).bind(id).first();
      if (!row) return null;
      return {
        id: row.id, task_id: row.task_id, tool: row.tool, goal: row.goal, status: row.status, job_id: row.job_id || null,
        plan: parseJson(row.plan_json), task_results: parseJson(row.task_results_json),
        completed_task_ids: parseJson(row.completed_task_ids_json),
        created_at: row.created_at, updated_at: row.updated_at
      };
    },
    async listApprovals(limit = 30) {
      const bounded = Math.max(1, Math.min(50, Number(limit) || 30));
      const result = await db.prepare(
        "SELECT id, task_id, tool, goal, status, created_at, updated_at, job_id FROM agent_approvals ORDER BY created_at DESC LIMIT ?"
      ).bind(bounded).all();
      return result.results || [];
    },
    async claimApproval(id, updatedAt = Date.now(), leaseMs = 300_000) {
      const staleBefore = updatedAt - Math.max(60_000, Math.min(900_000, leaseMs));
      const result = await db.prepare(
        "UPDATE agent_approvals SET status = 'processing', updated_at = ? WHERE id = ? AND (status = 'pending' OR (status = 'processing' AND updated_at < ?))"
      ).bind(updatedAt, id, staleBefore).run();
      return Number(result.meta?.changes || 0) === 1;
    },
    async finishApproval(id, status, claimAt, updatedAt = Date.now(), leaseMs = 300_000) {
      if (!["approved", "rejected", "failed"].includes(status)) throw new Error("Invalid approval status.");
      if (!Number.isFinite(claimAt) || !Number.isFinite(updatedAt)) throw new Error("Valid approval timestamps are required.");
      const boundedLease = Math.max(60_000, Math.min(900_000, leaseMs));
      const saved = await db.prepare(
        "UPDATE agent_approvals SET status = ?, updated_at = ? WHERE id = ? AND status = 'processing' AND updated_at = ? AND updated_at >= ?"
      ).bind(status, updatedAt, id, claimAt, updatedAt - boundedLease).run();
      return Number(saved.meta?.changes || 0) === 1;
    }
  });
}

function safeJson(value, maxLength) {
  if (value === undefined) return null;
  try {
    const encoded = JSON.stringify(value);
    if (encoded.length <= maxLength) return encoded;
    return JSON.stringify({ truncated: true, preview: encoded.slice(0, Math.max(0, maxLength - 80)) });
  } catch { return null; }
}
function requiredJson(value, maxLength) {
  let encoded;
  try { encoded = JSON.stringify(value); }
  catch { throw new Error("Approval data could not be serialized."); }
  if (typeof encoded !== "string" || encoded.length > maxLength) throw new Error("Approval data exceeded the persistence limit.");
  return encoded;
}
function parseJson(value) {
  if (typeof value !== "string") return null;
  try { return JSON.parse(value); } catch { return null; }
}
