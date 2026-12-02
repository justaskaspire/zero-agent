/**
 * ZERO AGENT v1.1 — bounded, run-scoped evidence ledger.
 * Records preserve provenance; search snippets are discovery-only until an original page is extracted.
 */
const MAX_RECORDS = 30;
const MAX_EXCERPT_CHARS = 1800;
const MAX_AUTHORS = 12;

export function buildEvidenceLedger(tasks, taskResults) {
  const taskById = new Map((Array.isArray(tasks) ? tasks : []).map(task => [task.id, task]));
  const records = new Map();

  for (const [taskId, value] of Object.entries(taskResults || {})) {
    const task = taskById.get(taskId);
    if (!task || !value || typeof value !== "object") continue;
    const candidates = [];

    if (task.tool === "wikipedia_search" && Array.isArray(value.results)) {
      for (const item of value.results) candidates.push({
        provider: "Wikipedia",
        title: item?.title,
        excerpt: item?.extract,
        year: item?.year,
        url: item?.url,
        query: value.query,
        retrieved_at: value.retrieved_at
      });
    }

    if (task.tool === "browser_visual_inspect" && typeof value.url === "string") {
      candidates.push({
        provider: "Browser Run + Workers AI vision",
        title: value.title,
        excerpt: value.observation,
        url: value.url,
        query: value.question,
        retrieved_at: value.retrieved_at
      });
    }

    if (task.tool === "browser_open" && typeof value.url === "string") {
      candidates.push({
        provider: "Browser Run",
        title: value.title,
        excerpt: value.text,
        url: value.url,
        query: value.requested_url,
        retrieved_at: value.retrieved_at
      });
    }

    if (task.tool === "browser_task" && Array.isArray(value.actions)) {
      for (const action of value.actions) {
        if (action?.action !== "extract" || typeof action.url !== "string") continue;
        candidates.push({
          provider: "Browser Run",
          title: value.title,
          excerpt: action.text,
          url: action.url,
          query: value.url,
          retrieved_at: value.retrieved_at
        });
      }
    }

    if (task.tool === "web_fetch" && typeof value.url === "string") {
      candidates.push({
        provider: "Original page fetch",
        title: value.title,
        excerpt: value.excerpt || value.text,
        url: value.url,
        query: value.requested_url,
        retrieved_at: value.retrieved_at
      });
    }

    if (task.tool === "web_search" && Array.isArray(value.results)) {
      for (const item of value.results) candidates.push({
        provider: cleanText(value.source, 80) || "Web Search",
        title: item?.title,
        excerpt: item?.extract,
        year: typeof item?.published_date === "string" ? Number.parseInt(item.published_date.slice(0, 4), 10) : undefined,
        url: item?.url,
        query: value.query,
        discovery_only: true,
        retrieved_at: value.retrieved_at
      });
    }

    if (task.tool === "scholarly_search" && Array.isArray(value.sources)) {
      for (const source of value.sources) {
        for (const item of Array.isArray(source?.results) ? source.results : []) candidates.push({
          provider: source?.name || "Scholarly index",
          title: item?.title,
          authors: item?.authors,
          year: item?.year,
          journal: item?.journal,
          doi: item?.doi,
          url: item?.url,
          excerpt: item?.abstract,
          query: value.query,
          retrieved_at: value.retrieved_at
        });
      }
    }

    for (const candidate of candidates) {
      const title = cleanText(candidate.title, 500);
      if (!title) continue;
      const doi = cleanDoi(candidate.doi);
      const url = safeHttpsUrl(candidate.url);
      const identity = doi ? "doi:" + doi : url ? "url:" + url : "title:" + title.toLowerCase();
      const sourceId = "ev_" + hash(identity);
      const existing = records.get(identity);
      const retrievedAt = cleanTimestamp(candidate.retrieved_at);
      const record = {
        source_id: sourceId,
        provider: cleanText(candidate.provider, 80) || "Research source",
        title,
        ...(Array.isArray(candidate.authors) ? { authors: candidate.authors.slice(0, MAX_AUTHORS).map(author => cleanText(author, 120)).filter(Boolean) } : {}),
        ...(Number.isInteger(candidate.year) && candidate.year >= 1000 && candidate.year <= 3000 ? { year: candidate.year } : {}),
        ...(cleanText(candidate.journal, 200) ? { journal: cleanText(candidate.journal, 200) } : {}),
        ...(doi ? { doi } : {}),
        ...(url ? { url } : {}),
        ...(cleanText(candidate.excerpt, MAX_EXCERPT_CHARS) ? { excerpt: cleanText(candidate.excerpt, MAX_EXCERPT_CHARS) } : {}),
        ...(cleanText(candidate.query, 180) ? { query: cleanText(candidate.query, 180) } : {}),
        ...(retrievedAt ? { retrieved_at: retrievedAt } : {}),
        ...(candidate.discovery_only === true ? { discovery_only: true } : {}),
        task_id: taskId
      };
      if (existing) {
        if (candidate.discovery_only !== true) {
          delete existing.discovery_only;
          existing.provider = record.provider;
          if (record.title) existing.title = record.title;
          if (record.url) existing.url = record.url;
          if (record.excerpt) existing.excerpt = record.excerpt;
          if (record.retrieved_at) existing.retrieved_at = record.retrieved_at;
        }
        if (!existing.providers.includes(record.provider)) existing.providers.push(record.provider);
        for (const field of ["authors", "year", "journal", "doi", "url", "excerpt", "query", "retrieved_at"]) {
          if ((existing[field] === undefined || existing[field] === null || existing[field] === "") && record[field] !== undefined) existing[field] = record[field];
        }
      } else if (records.size < MAX_RECORDS) {
        records.set(identity, { ...record, providers: [record.provider] });
      }
    }
  }

  return [...records.values()].map(({ providers, ...record }) => ({
    ...record,
    ...(providers.length > 1 ? { providers } : {})
  }));
}

function cleanText(value, max) {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : "";
}
function cleanTimestamp(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : "";
}
function cleanDoi(value) {
  const doi = cleanText(value, 200).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
  return /^10\.\d{4,9}\/[\S]+$/i.test(doi) ? doi : "";
}
function safeHttpsUrl(value) {
  const url = cleanText(value, 1000);
  if (!url) return "";
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" ? parsed.toString().slice(0, 1000) : "";
  } catch { return ""; }
}
function hash(value) {
  let result = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    result ^= value.charCodeAt(index);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(36);
}
