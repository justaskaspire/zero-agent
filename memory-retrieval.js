const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "about",
  "what", "when", "where", "which", "who", "how", "why", "are", "was",
  "were", "have", "has", "had", "will", "would", "could", "should",
  "your", "you", "our", "their", "them", "they", "his", "her", "its",
  "not", "but", "can", "all", "any", "use", "using", "make", "need"
]);

/**
 * Select a small, query-relevant subset of explicitly saved memories.
 * This is lexical ranking, not semantic inference; ties favor newer records.
 */
export function selectRelevantMemories(memories, query, limit = 10) {
  if (!Array.isArray(memories)) return [];
  const requested = Number(limit);\n  const bounded = Number.isFinite(requested) ? Math.max(1, Math.min(20, Math.trunc(requested))) : 10;
  const queryTerms = tokenize(query);
  return memories
    .filter(item => item && typeof item.content === "string" && item.content.trim())
    .map((item, index) => {
      const terms = new Set(tokenize(String(item.category || "") + " " + item.content));
      let score = 0;
      for (const term of queryTerms) if (terms.has(term)) score += 1;
      if (item.category === "goal") score += 0.25;
      const timestamp = Number(item.created_at);
      return { item, score, timestamp: Number.isFinite(timestamp) ? timestamp : 0, index };
    })
    .sort((a, b) => b.score - a.score || b.timestamp - a.timestamp || a.index - b.index)
    .slice(0, bounded)
    .map(entry => entry.item);
}

function tokenize(value) {
  return [...new Set(String(value || "").toLowerCase()
    .normalize("NFKC")
    .match(/[\p{L}\p{N}]{3,}/gu) || [])]
    .filter(term => !STOP_WORDS.has(term));
}
