/**
 * ZERO AGENT v0.5 — bounded public-source research.
 * Queries the official MediaWiki API on en.wikipedia.org only.
 */

const API_ENDPOINT = "https://en.wikipedia.org/w/api.php";
const MAX_QUERY_LENGTH = 180;
const MAX_RESPONSE_CHARS = 500_000;
const REQUEST_TIMEOUT_MS = 8_000;

export function createWikipediaResearchTool({ fetchImpl = fetch } = {}) {
  return async function wikipediaSearch(input, context = {}) {
    const query = input.trim();
    if (query.length < 3 || query.length > MAX_QUERY_LENGTH) {
      throw new Error("Research query must be between 3 and 180 characters.");
    }

    const url = new URL(API_ENDPOINT);
    url.searchParams.set("action", "query");
    url.searchParams.set("generator", "search");
    url.searchParams.set("gsrsearch", query);
    url.searchParams.set("gsrnamespace", "0");
    url.searchParams.set("gsrlimit", "5");
    url.searchParams.set("prop", "extracts|info");
    url.searchParams.set("exintro", "1");
    url.searchParams.set("explaintext", "1");
    url.searchParams.set("exsentences", "5");
    url.searchParams.set("inprop", "url");
    url.searchParams.set("format", "json");
    url.searchParams.set("formatversion", "2");

    const controller = new AbortController();
    const externalSignal = context?.signal;
    const onAbort = () => controller.abort(externalSignal?.reason);
    if (externalSignal?.aborted) onAbort();
    else externalSignal?.addEventListener?.("abort", onAbort, { once: true });
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let raw;
    try {
      const response = await fetchImpl(url.toString(), {
        method: "GET",
        headers: { "Accept": "application/json", "User-Agent": "ZERO-AGENT/0.5 (public research prototype)" },
        redirect: "manual",
        signal: controller.signal
      });
      if (!response || !response.ok) throw new Error("Public research source is unavailable.");
      const declaredLength = Number(response.headers?.get?.("content-length") || 0);
      if (declaredLength > MAX_RESPONSE_CHARS) throw new Error("Research response exceeded the size limit.");
      raw = await readResponseLimited(response, MAX_RESPONSE_CHARS);
    } finally {
      clearTimeout(timeout);
      externalSignal?.removeEventListener?.("abort", onAbort);
    }

    let payload;
    try { payload = JSON.parse(raw); }
    catch { throw new Error("Research source returned invalid data."); }

    const pages = Array.isArray(payload?.query?.pages) ? payload.query.pages : [];
    return {
      source: "Wikipedia",
      retrieved_at: new Date().toISOString(),
      source_policy: "Searches the English Wikipedia public API only; this is not a general web search.",
      query,
      results: pages.slice(0, 5).map(page => ({
        title: String(page.title || "").slice(0, 200),
        extract: String(page.extract || "").slice(0, 1800),
        url: typeof page.fullurl === "string" && page.fullurl.startsWith("https://en.wikipedia.org/") ? page.fullurl : null
      })).filter(page => page.title && page.url)
    };
  };
}


async function readResponseLimited(response, maxChars) {
  if (!response.body || typeof response.body.getReader !== "function") {
    const text = await response.text();
    if (text.length > maxChars) throw new Error("Research response exceeded the size limit.");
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
        throw new Error("Research response exceeded the size limit.");
      }
    }
    text += decoder.decode();
    if (text.length > maxChars) throw new Error("Research response exceeded the size limit.");
    return text;
  } finally {
    reader.releaseLock();
  }
}
