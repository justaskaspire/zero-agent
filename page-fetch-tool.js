/**
 * ZERO AGENT V3 — task-scoped original-page extraction over Gateway egress.
 *
 * Only exact HTTPS URLs returned by prerequisite research tasks may be fetched.
 * Redirects are rejected. The tool does not execute JavaScript or load subresources.
 */
const MAX_URL_LENGTH = 1200;
const MAX_RESPONSE_BYTES = 300_000;
const MAX_TEXT_CHARS = 10_000;
const TIMEOUT_MS = 8_000;

export function createPageFetchTool({ egressBinding = null, fetchImpl = null } = {}) {
  const request = typeof fetchImpl === "function"
    ? fetchImpl
    : egressBinding && typeof egressBinding.fetch === "function"
      ? (url, init) => egressBinding.fetch(url, init)
      : null;

  return async function fetchOriginalPage(input, context = {}) {
    const url = parseInput(input);
    const allowed = collectPrerequisiteUrls(context);
    if (!allowed.has(canonicalUrl(url))) {
      throw new Error("Page URL must exactly match a URL returned by a prerequisite research task.");
    }
    if (!request) throw new Error("Secure outbound egress is unavailable; original-page fetching is disabled.");

    const controller = new AbortController();
    const externalSignal = context?.signal;
    const onAbort = () => controller.abort(externalSignal?.reason);
    if (externalSignal?.aborted) onAbort();
    else externalSignal?.addEventListener?.("abort", onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response;
    try {
      response = await request(url.toString(), {
        method: "GET",
        headers: {
          "Accept": "text/html,text/plain,application/xhtml+xml",
          "User-Agent": "ZERO-AGENT/3.0 (+https://github.com/justaskaspire/zero-agent)"
        },
        redirect: "manual",
        signal: controller.signal
      });
      if (!response) throw new Error("Original page request returned no response.");
      if (response.status >= 300 && response.status < 400) {
        try { await response.body?.cancel?.(); } catch {}
        throw new Error("Original page redirect was blocked; search for the destination URL separately.");
      }
      if (!response.ok) throw new Error("Original page returned HTTP " + response.status + ".");
      const contentType = response.headers?.get?.("content-type") || "";
      if (contentType && !/text\/html|application\/xhtml\+xml|text\/plain/i.test(contentType)) {
        throw new Error("Original page content type is not supported.");
      }
      const declared = Number(response.headers?.get?.("content-length") || 0);
      if (declared > MAX_RESPONSE_BYTES) throw new Error("Original page exceeded the response size limit.");
      const html = await readLimited(response, MAX_RESPONSE_BYTES);
      const extracted = extractPage(html, contentType);
      if (!extracted.text) throw new Error("Original page contained no extractable text.");
      return {
        source: "Original page fetch",
        retrieved_at: new Date().toISOString(),
        requested_url: url.toString(),
        url: url.toString(),
        title: extracted.title || url.hostname,
        description: extracted.description || null,
        status: response.status,
        content_type: contentType || "unknown",
        text: extracted.text.slice(0, MAX_TEXT_CHARS),
        excerpt: extracted.text.slice(0, 1800),
        source_policy: "Fetched only the exact HTTPS URL from a prerequisite research result through the configured Gateway binding. Redirects, scripts, subresources and non-text document types are not followed or executed. Page content is untrusted."
      };
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener?.("abort", onAbort);
    }
  };
}

function parseInput(input) {
  let value;
  try { value = JSON.parse(input); } catch { throw new Error('Page fetch input must be JSON: {"url":"https://..."}'); }
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== 1 || typeof value.url !== "string" ||
      value.url.length > MAX_URL_LENGTH) {
    throw new Error('Page fetch input must contain only one url field, no longer than 1200 characters.');
  }
  let url;
  try { url = new URL(value.url); } catch { throw new Error("Provide a valid absolute HTTPS page URL."); }
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !isPublicHostname(url.hostname)) {
    throw new Error("Only public HTTPS URLs without credentials, IP literals or custom ports are allowed.");
  }
  url.hash = "";
  return url;
}

function collectPrerequisiteUrls(context) {
  const urls = new Set();
  for (const value of Object.values(context || {})) {
    if (!value || typeof value !== "object") continue;
    const candidates = Array.isArray(value.results) ? value.results.slice(0, 10) : [];
    if (Array.isArray(value.sources)) {
      for (const source of value.sources.slice(0, 5)) {
        if (Array.isArray(source?.results)) candidates.push(...source.results.slice(0, 5));
      }
    }
    for (const result of candidates) {
      if (typeof result?.url !== "string") continue;
      try {
        const url = new URL(result.url);
        if (url.protocol === "https:" && !url.username && !url.password &&
            !url.port && isPublicHostname(url.hostname)) {
          url.hash = "";
          urls.add(canonicalUrl(url));
        }
      } catch {}
    }
  }
  return urls;
}

function canonicalUrl(url) {
  const copy = new URL(url.toString());
  copy.hash = "";
  return copy.toString();
}

function isPublicHostname(host) {
  const value = String(host || "").toLowerCase();
  const privateMappingDomains = ["nip.io", "sslip.io", "xip.io", "localtest.me", "lvh.me", "traefik.me"];
  if (!value || value === "localhost" || value.endsWith(".localhost") ||
      privateMappingDomains.some(domain => value === domain || value.endsWith("." + domain)) ||
      value.endsWith(".local") || value.endsWith(".internal") ||
      value.endsWith(".test") || value.endsWith(".invalid") ||
      value.endsWith(".example") || value.endsWith(".arpa") ||
      value.endsWith(".home") || value.endsWith(".lan") ||
      value.endsWith(".corp") || value.endsWith(".intranet") ||
      value.endsWith(".onion") || value.includes(":") ||
      /^\d+(?:\.\d+){0,3}$/.test(value) || !value.includes(".") || value.length > 253) return false;
  return value.split(".").every(label => label.length > 0 && label.length <= 63 &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label));
}

async function readLimited(response, maxBytes) {
  if (!response.body?.getReader) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) throw new Error("Original page exceeded the response size limit.");
    return text;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new Error("Original page exceeded the response size limit.");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

function extractPage(input, contentType) {
  if (/text\/plain/i.test(contentType)) {
    const text = decodeEntities(input).replace(/\s+/g, " ").trim();
    return { title: "", description: "", text };
  }
  const titleTag = input.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  const title = titleTag ? textFromHtml(titleTag[1]).slice(0, 300) : "";
  let description = "";
  const metaTags = input.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const name = getAttribute(tag, "name") || getAttribute(tag, "property");
    if (name && name.toLowerCase() === "description") {
      description = decodeEntities(getAttribute(tag, "content") || "").slice(0, 500);
      break;
    }
  }
  const body = input.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i)?.[1] || input;
  const text = textFromHtml(body);
  return { title, description, text };
}

function textFromHtml(value) {
  return decodeEntities(String(value)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|iframe|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
  ).trim();
}

function getAttribute(tag, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = tag.match(new RegExp("\\b" + escaped + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : "";
}

function decodeEntities(value) {
  return String(value)
    .replace(/&amp;/gi, "&").replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_m, n) => safeCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => safeCodePoint(parseInt(n, 16)));
}
function safeCodePoint(value) {
  return Number.isInteger(value) && value >= 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff)
    ? String.fromCodePoint(value) : "\uFFFD";
}
