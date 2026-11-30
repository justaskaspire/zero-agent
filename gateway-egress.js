/**
 * ZERO AGENT V3 — fail-closed outbound HTTP egress.
 *
 * Only fixed public research providers are reachable through the Cloudflare
 * Workers VPC/Gateway binding. Never falls back to global fetch().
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
