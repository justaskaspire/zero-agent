/**
 * ZERO AGENT V2.2 — public web search with Tavily or a no-key DuckDuckGo Lite fallback.
 * Search endpoints are fixed; user-supplied URLs are never fetched by this module.
 */
import { createWikipediaResearchTool } from "./research-tool.js";

const API_ENDPOINT = "https://api.tavily.com/search";
const DDG_ENDPOINT = "https://lite.duckduckgo.com/lite/";
const MAX_QUERY_LENGTH = 200;
const MAX_RESPONSE_CHARS = 300_000;
const TIMEOUT_MS = 8_000;

export function createWebSearchTool({ apiKey = "", fetchImpl = fetch } = {}) {
  const primary = typeof apiKey === "string" && apiKey.trim()
    ? createTavilySearchTool({ apiKey, fetchImpl })
    : createDuckDuckGoSearchTool({ fetchImpl });
  const restrictedFallback = createWikipediaResearchTool({ fetchImpl });

  return async function resilientWebSearch(input, context = {}) {
    if (context?.signal?.aborted) throw new Error("Search cancelled before provider request.");
    try {
      const result = await primary(input, context);
      if (Array.isArray(result?.results) && result.results.length > 0) return result;
      throw new Error("General search provider returned no usable results.");
    } catch (primaryError) {
      if (context?.signal?.aborted) throw primaryError;
      try {
        const fallback = await restrictedFallback(input, context);
        return {
          ...fallback,
          source: "Wikipedia (restricted fallback)",
          source_policy: "Fallback after general web search failed. This is English Wikipedia-only discovery, not general web coverage; results are discovery hints and must be inspected at original URLs before supporting claims.",
          fallback_from: primaryError instanceof Error ? primaryError.message.slice(0, 180) : "Primary search unavailable."
        };
      } catch (fallbackError) {
        const primaryMessage = primaryError instanceof Error ? primaryError.message : "Primary search unavailable.";
        const fallbackMessage = fallbackError instanceof Error ? fallbackError.message : "Restricted fallback unavailable.";
        throw new Error("Search unavailable. General provider: " + primaryMessage + " Restricted Wikipedia fallback: " + fallbackMessage);
      }
    }
  };
}

export function createDuckDuckGoSearchTool({ fetchImpl = fetch } = {}) {
  return async function webSearch(input, context = {}) {
    const query = typeof input === "string" ? input.trim() : "";
    if (query.length < 3 || query.length > MAX_QUERY_LENGTH) {
      throw new Error("Web search query must be between 3 and 200 characters.");
    }

    const url = new URL(DDG_ENDPOINT);
    const controller = new AbortController();
    const externalSignal = context?.signal;
    const onAbort = () => controller.abort(externalSignal?.reason);
    if (externalSignal?.aborted) onAbort();
    else externalSignal?.addEventListener?.("abort", onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let html;
    try {
      const response = await fetchImpl(url.toString(), {
        method: "POST",
        headers: {
          "Accept": "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "Mozilla/5.0 (compatible; ZERO-AGENT/3.0; +https://github.com/justaskaspire/zero-agent)"
        },
        body: new URLSearchParams({ q: query }).toString(),
        redirect: "manual",
        signal: controller.signal
      });
      if (!response || !response.ok) {
        throw new Error(response?.status === 429
          ? "DuckDuckGo search is rate-limited; retry later."
          : "DuckDuckGo search provider is unavailable.");
      }
      const contentType = response.headers?.get?.("content-type") || "";
      if (contentType && !/text\/html|application\/xhtml\+xml/i.test(contentType)) {
        throw new Error("DuckDuckGo search returned a non-HTML response.");
      }
      if (response.url) {
        const finalUrl = new URL(response.url);
        if (finalUrl.protocol !== "https:" || !["duckduckgo.com", "lite.duckduckgo.com"].includes(finalUrl.hostname)) {
          throw new Error("DuckDuckGo search redirected outside its fixed provider host.");
        }
      }
      const declared = Number(response.headers?.get?.("content-length") || 0);
      if (declared > MAX_RESPONSE_CHARS) throw new Error("Web search response exceeded the size limit.");
      html = await readLimited(response, MAX_RESPONSE_CHARS);
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener?.("abort", onAbort);
    }

    if (/id=["']anomaly-modal|unusual traffic|complete the security check|g-recaptcha|captcha/i.test(html)) {
      throw new Error("DuckDuckGo Lite returned a bot-check page; search is temporarily unavailable.");
    }
    const results = parseDuckDuckGoLite(html).slice(0, 5);
    return {
      source: "DuckDuckGo Lite",
      source_policy: "No-key public web search. Results and snippets are discovery hints, not verified evidence; fetch original pages before supporting claims.",
      query,
      retrieved_at: new Date().toISOString(),
      results
    };
  };
}

function parseDuckDuckGoLite(html) {
  if (typeof html !== "string" || !html) return [];
  const anchors = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)]
    .filter(match => /class\s*=\s*["'][^"']*\bresult-link\b/i.test(match[1]));
  const snippets = [...html.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)]
    .filter(match => /class\s*=\s*["'][^"']*\bresult-snippet\b/i.test(match[1]));
  const results = [];
  const seen = new Set();

  for (let index = 0; index < anchors.length && results.length < 5; index += 1) {
    const anchor = anchors[index];
    const hrefMatch = anchor[1].match(/href\s*=\s*["']([^"']+)["']/i);
    const title = decodeHtml(stripTags(anchor[2]));
    const url = hrefMatch ? unwrapDuckDuckGoUrl(decodeHtml(hrefMatch[1])) : null;
    if (!title || !url || /sponsored link/i.test(title) || /^more info$/i.test(title) || seen.has(url)) continue;
    const anchorEnd = anchor.index + anchor[0].length;
    const nextAnchor = anchors[index + 1];
    const nextAnchorPosition = nextAnchor ? nextAnchor.index : Number.POSITIVE_INFINITY;
    const snippet = snippets.find(item => item.index > anchorEnd && item.index < nextAnchorPosition);
    const extract = snippet ? decodeHtml(stripTags(snippet[2])).slice(0, 1800) : "";
    results.push({ title: title.slice(0, 300), extract, url });
    seen.add(url);
  }
  return results;
}

function unwrapDuckDuckGoUrl(value) {
  if (typeof value !== "string" || value.length > 2000) return null;
  try {
    const url = new URL(value, "https://duckduckgo.com/");
    if (url.hostname === "duckduckgo.com" && url.pathname === "/l/") {
      const target = url.searchParams.get("uddg");
      return target ? safeWebUrl(target) : null;
    }
    return safeWebUrl(url.toString());
  } catch { return null; }
}

function stripTags(value) {
  return String(value ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function decodeHtml(value) {
  return String(value ?? "")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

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
      retrieved_at: new Date().toISOString(),
      source_policy: "General public web search via Tavily basic search; coverage and ranking are provider-dependent, not exhaustive. Treat results as discovery hints and fetch original pages before supporting claims.",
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
    const host = url.hostname.toLowerCase();
    const localSuffixes = [".localhost", ".local", ".internal", ".lan", ".home"];
    const privateMappingDomains = ["nip.io", "sslip.io", "xip.io", "localtest.me", "lvh.me", "traefik.me"];
    const privateV4 = /^(?:10\.|127\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)/;
    const isIpLiteral = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":");
    const defaultPort = url.protocol === "https:" ? "443" : "80";
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password ||
        (url.port && url.port !== defaultPort) || isIpLiteral || !host.includes(".") ||
        host === "localhost" || host === "duckduckgo.com" || host.endsWith(".duckduckgo.com") ||
        host.endsWith(".onion") || localSuffixes.some(suffix => host.endsWith(suffix)) ||
        privateMappingDomains.some(domain => host === domain || host.endsWith("." + domain)) ||
        privateV4.test(host)) return null;
    return url.toString();
  } catch { return null; }
}
