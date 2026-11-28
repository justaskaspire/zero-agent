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
        safeJson(result, 12000), safeJson(plan, 12000), createdAt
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
    }
  });
}

function safeJson(value, maxLength) {
  if (value === undefined) return null;
  try { return JSON.stringify(value).slice(0, maxLength); }
  catch { return null; }
}
function parseJson(value) {
  if (typeof value !== "string") return null;
  try { return JSON.parse(value); } catch { return null; }
}
