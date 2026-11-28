/**
 * ZERO AGENT v0.5 — bounded public-source research.
 * Queries the official MediaWiki API on en.wikipedia.org only.
 */

const API_ENDPOINT = "https://en.wikipedia.org/w/api.php";
const MAX_QUERY_LENGTH = 180;
const MAX_RESPONSE_CHARS = 500_000;
const REQUEST_TIMEOUT_MS = 8_000;

export function createWikipediaResearchTool({ fetchImpl = fetch } = {}) {
  return async function wikipediaSearch(input) {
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
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response;
    try {
      response = await fetchImpl(url.toString(), {
        method: "GET",
        headers: { "Accept": "application/json", "User-Agent": "ZERO-AGENT/0.5 (public research prototype)" },
        redirect: "error",
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!response || !response.ok) throw new Error("Public research source is unavailable.");
    const declaredLength = Number(response.headers?.get?.("content-length") || 0);
    if (declaredLength > MAX_RESPONSE_CHARS) throw new Error("Research response exceeded the size limit.");
    const raw = await response.text();
    if (raw.length > MAX_RESPONSE_CHARS) throw new Error("Research response exceeded the size limit.");

    let payload;
    try { payload = JSON.parse(raw); }
    catch { throw new Error("Research source returned invalid data."); }

    const pages = Array.isArray(payload?.query?.pages) ? payload.query.pages : [];
    return {
      source: "Wikipedia",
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
