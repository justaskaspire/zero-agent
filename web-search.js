/**
 * ZERO AGENT V2.2 — optional Tavily-backed public web search.
 * Calls one fixed HTTPS API endpoint; it does not fetch user-supplied URLs.
 */
const API_ENDPOINT = "https://api.tavily.com/search";
const MAX_QUERY_LENGTH = 200;
const MAX_RESPONSE_CHARS = 300_000;
const TIMEOUT_MS = 8_000;

export function createTavilySearchTool({ apiKey, fetchImpl = fetch } = {}) {
  if (typeof apiKey !== "string" || !apiKey.trim()) {
    throw new Error("Tavily search requires the TAVILY_API_KEY secret.");
  }

  return async function webSearch(input, context = {}) {
    const query = typeof input === "string" ? input.trim() : "";
    if (query.length < 3 || query.length > MAX_QUERY_LENGTH) {
      throw new Error("Web search query must be between 3 and 200 characters.");
    }

    const controller = new AbortController();
    const externalSignal = context?.signal;
    const onAbort = () => controller.abort(externalSignal?.reason);
    if (externalSignal?.aborted) onAbort();
    else externalSignal?.addEventListener?.("abort", onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let raw;
    try {
      const response = await fetchImpl(API_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify({
          api_key: apiKey,
          query,
          search_depth: "basic",
          topic: "general",
          max_results: 5,
          include_answer: false,
          include_raw_content: false
        }),
        redirect: "manual",
        signal: controller.signal
      });
      if (!response || !response.ok) {
        throw new Error(response?.status === 401 || response?.status === 403
          ? "Web search provider rejected its configured credentials."
          : "Web search provider is unavailable.");
      }
      const declared = Number(response.headers?.get?.("content-length") || 0);
      if (declared > MAX_RESPONSE_CHARS) throw new Error("Web search response exceeded the size limit.");
      raw = await readLimited(response, MAX_RESPONSE_CHARS);
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener?.("abort", onAbort);
    }

    let payload;
    try { payload = JSON.parse(raw); }
    catch { throw new Error("Web search provider returned invalid data."); }

    const results = Array.isArray(payload?.results) ? payload.results : [];
    return {
      source: "Tavily",
      source_policy: "General public web search via Tavily basic search; coverage and ranking are provider-dependent, not exhaustive.",
      query,
      results: results.slice(0, 5).map(item => ({
        title: clean(item?.title, 300),
        extract: clean(item?.content, 1800),
        url: safeWebUrl(item?.url),
        ...(typeof item?.published_date === "string" ? { published_date: clean(item.published_date, 40) } : {}),
        ...(Number.isFinite(item?.score) ? { score: Math.max(0, Math.min(1, item.score)) } : {})
      })).filter(item => item.title && item.url)
    };
  };
}

async function readLimited(response, maxChars) {
  if (!response.body || typeof response.body.getReader !== "function") {
    const text = await response.text();
    if (text.length > maxChars) throw new Error("Web search response exceeded the size limit.");
    return text;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      if (text.length > maxChars) {
        await reader.cancel();
        throw new Error("Web search response exceeded the size limit.");
      }
    }
    text += decoder.decode();
    if (text.length > maxChars) throw new Error("Web search response exceeded the size limit.");
    return text;
  } finally {
    reader.releaseLock();
  }
}

function clean(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function safeWebUrl(value) {
  if (typeof value !== "string" || value.length > 1000) return null;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password
      ? url.toString()
      : null;
  } catch { return null; }
}
