/**
 * ZERO AGENT V3 — fail-closed outbound HTTP egress.
 *
 * This helper permits only fixed provider endpoints and never falls back to
 * global fetch(). Task-scoped original-page fetching is implemented separately
 * and requires the same VPC binding plus an attested Gateway IP-deny policy.
 */
const ALLOWED_HOSTS = new Set([
  "en.wikipedia.org",
  "api.crossref.org",
  "www.ebi.ac.uk",
  "api.tavily.com",
  "lite.duckduckgo.com",
  "duckduckgo.com"
]);

export function createGatewayFetch(egressBinding) {
  if (!egressBinding || typeof egressBinding.fetch !== "function") {
    return async function unavailableGatewayFetch() {
      throw new Error("Secure outbound egress is unavailable; research requests are disabled.");
    };
  }

  return async function gatewayFetch(input, init = {}) {
    let url;
    try {
      url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    } catch {
      throw new Error("Outbound research URL is invalid.");
    }
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !ALLOWED_HOSTS.has(url.hostname.toLowerCase())) {
      throw new Error("Outbound research destination is not permitted.");
    }

    // Redirects are intentionally manual. Callers must not follow an unvalidated
    // Location header using global fetch or another network path.
    const response = await egressBinding.fetch(url.toString(), {
      ...init,
      redirect: "manual"
    });
    if (response && response.status >= 300 && response.status < 400) {
      try { await response.body?.cancel?.(); } catch {}
      throw new Error("Outbound research redirect was blocked; destination must be independently validated.");
    }
    return response;
  };
}

export const SECURE_EGRESS_REQUIRED_PROVIDERS = [...ALLOWED_HOSTS];

// Public search is also required to use the explicit Gateway binding at runtime.
// An injected fetch implementation is supported only for deterministic unit tests.
const PUBLIC_SEARCH_HOSTS = new Set([
  "api.tavily.com",
  "lite.duckduckgo.com",
  "duckduckgo.com",
  "en.wikipedia.org"
]);

export function createPublicSearchFetch(egressBinding = null, fetchImpl = null) {
  const gatewayFetch = egressBinding && typeof egressBinding.fetch === "function"
    ? createGatewayFetch(egressBinding)
    : null;
  const injectedFetch = typeof fetchImpl === "function" ? fetchImpl : null;

  return async function publicSearchFetch(input, init = {}) {
    let url;
    try {
      url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    } catch {
      throw new Error("Public search URL is invalid.");
    }
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !PUBLIC_SEARCH_HOSTS.has(url.hostname.toLowerCase())) {
      throw new Error("Public search destination is not permitted.");
    }
    const method = String(init.method || "GET").toUpperCase();
    if (!["GET", "POST"].includes(method)) {
      throw new Error("Public search method is not permitted.");
    }

    if (!gatewayFetch && !injectedFetch) {
      throw new Error("Secure outbound egress is unavailable; public web search is disabled.");
    }
    const response = gatewayFetch
      ? await gatewayFetch(url.toString(), { ...init, redirect: "manual" })
      : await injectedFetch(url.toString(), { ...init, redirect: "manual" });
    if (response && response.status >= 300 && response.status < 400 && response.status !== 304) {
      try { await response.body?.cancel?.(); } catch {}
      throw new Error("Public search redirect was blocked.");
    }
    return response;
  };
}

