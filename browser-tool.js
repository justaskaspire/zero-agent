/**
 * ZERO AGENT V2.3 — guarded, one-page Browser Run inspection.
 * Browsing is disabled unless BROWSER and BROWSER_ALLOWED_DOMAINS are configured.
 */
const MAX_URL_LENGTH = 1200;
const MAX_PAGE_TEXT = 12_000;
const NAVIGATION_TIMEOUT_MS = 15_000;
const MAX_LINKS = 30;

export function parseAllowedDomains(value) {
  if (typeof value !== "string" || !value.trim()) return [];
  const entries = value.split(/[\s,]+/).map(item => item.trim().toLowerCase()).filter(Boolean);
  const domains = [];
  for (const entry of entries) {
    if (entry.includes("*") || entry.includes("/") || entry.includes(":") || entry.includes("@")) {
      throw new Error("BROWSER_ALLOWED_DOMAINS must contain plain hostnames, one per comma or space.");
    }
    const parsed = new URL("https://" + entry);
    const host = parsed.hostname.toLowerCase();
    if (host !== entry || !isPublicHostname(host)) {
      throw new Error("BROWSER_ALLOWED_DOMAINS contains an invalid or non-public hostname.");
    }
    if (!domains.includes(host)) domains.push(host);
  }
  return domains.slice(0, 50);
}

export function validateBrowserUrl(value, allowedDomains) {
  if (typeof value !== "string" || value.length > MAX_URL_LENGTH) {
    throw new Error("Browser URL must be a string no longer than 1200 characters.");
  }
  let url;
  try { url = new URL(value); }
  catch { throw new Error("Provide a valid absolute HTTP or HTTPS URL."); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Only public HTTP or HTTPS URLs without embedded credentials are allowed.");
  }
  const host = url.hostname.toLowerCase();
  if (!isPublicHostname(host)) throw new Error("Private, local, and IP-literal browser destinations are blocked.");
  if (!allowedDomains.some(domain => host === domain || host.endsWith("." + domain))) {
    throw new Error("This hostname is not in BROWSER_ALLOWED_DOMAINS.");
  }
  url.hash = "";
  return url;
}

export function createBrowserOpenTool({ browserBinding, allowedDomains } = {}) {
  if (!browserBinding || typeof browserBinding !== "object") throw new Error("Browser Run binding is unavailable.");
  if (!Array.isArray(allowedDomains) || !allowedDomains.length) throw new Error("No browser host allowlist is configured.");

  return async function browserOpen(input) {
    let target = input.trim();
    try {
      const parsed = JSON.parse(target);
      if (parsed && typeof parsed.url === "string") target = parsed.url;
    } catch {}
    const url = validateBrowserUrl(target, allowedDomains);
    const { launch } = await import("@cloudflare/playwright");
    const browser = await launch(browserBinding, {
      guardrails: {
        allowedDomains: allowedDomains.flatMap(domain => [domain, "*." + domain])
      }
    });

    try {
      const page = await browser.newPage();
      page.setDefaultNavigationTimeout(NAVIGATION_TIMEOUT_MS);
      page.setDefaultTimeout(5_000);
      await page.route("**/*", async route => {
        try {
          const requestUrl = new URL(route.request().url());
          const permittedProtocol = requestUrl.protocol === "http:" || requestUrl.protocol === "https:";
          const permittedHost = isPublicHostname(requestUrl.hostname) &&
            allowedDomains.some(domain => requestUrl.hostname === domain || requestUrl.hostname.endsWith("." + domain));
          if (permittedProtocol && permittedHost) await route.continue();
          else await route.abort("blockedbyclient");
        } catch {
          await route.abort("blockedbyclient");
        }
      });

      const response = await page.goto(url.toString(), {
        waitUntil: "domcontentloaded",
        timeout: NAVIGATION_TIMEOUT_MS
      });
      const finalUrl = validateBrowserUrl(page.url(), allowedDomains);
      const title = (await page.title()).slice(0, 300);
      const description = await page.locator('meta[name="description"]').getAttribute("content").catch(() => null);
      const text = (await page.locator("body").innerText({ timeout: 5_000 }).catch(() => "")).slice(0, MAX_PAGE_TEXT);
      const links = await page.locator("a[href]").evaluateAll(anchors =>
        anchors.slice(0, 30).map(anchor => ({
          text: (anchor.innerText || anchor.getAttribute("aria-label") || "").trim().slice(0, 180),
          href: anchor.href
        }))
      );
      return {
        source: "Browser Run",
        source_policy: "One page inspected in a guarded Browser Run session. Only configured hostnames and their subdomains are permitted; external subresources outside the allowlist are blocked.",
        requested_url: url.toString(),
        url: finalUrl.toString(),
        title,
        description: typeof description === "string" ? description.slice(0, 500) : null,
        status: response?.status() ?? null,
        text,
        links: links.filter(link => {
          try {
            const linkUrl = new URL(link.href);
            return ["http:", "https:"].includes(linkUrl.protocol) && isPublicHostname(linkUrl.hostname);
          } catch { return false; }
        }).slice(0, MAX_LINKS)
      };
    } finally {
      await browser.close();
    }
  };
}

function isPublicHostname(host) {
  const value = String(host || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!value || value === "localhost" || value.endsWith(".localhost") ||
      value.endsWith(".local") || value.endsWith(".internal") ||
      value.endsWith(".test") || value.endsWith(".invalid") ||
      value.endsWith(".example") || value === "metadata.google.internal") return false;
  if (value.includes(":")) return false;
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(value)) return false;
  if (!value.includes(".") || value.length > 253) return false;
  return value.split(".").every(label =>
    label.length > 0 && label.length <= 63 &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
  );
}
