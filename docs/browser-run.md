# Cloudflare Browser Run integration

## Current capabilities

The `browser_open` tool opens one page and extracts its title, meta description, visible text, HTTP status, bounded links, and image metadata. `browser_task` supports a bounded sequence of up to five actions: click a visible link by exact normalized visible text, scroll, and extract. `browser_visual_inspect` captures one viewport screenshot and sends it to the configured Workers AI vision model to describe charts, diagrams, images, tables, or visible UI.

All three tools use Cloudflare Browser Run with `@cloudflare/playwright` 1.4.0. They are registered when the `BROWSER` binding is present and the optional hostname configuration is valid.

## Hostname policy

A static `BROWSER_ALLOWED_DOMAINS` variable may contain comma- or whitespace-separated public hostnames. In addition, each browser call derives a per-run allowlist from URLs in its prerequisite research results and evidence records. This lets the agent inspect public search results without requiring every possible publisher domain to be preconfigured.

Example optional variable:

```text
wikipedia.org, nih.gov, example.com
```

Static configured hostnames permit that hostname and its subdomains. Hostnames derived from prerequisite search/evidence URLs are exact-host only (no wildcard subdomains) and are added only for the current task context; they are not saved as a global allowlist. If no static hostnames and no prior research URLs are available, browser navigation is rejected.

## Capacity and quota handling

The read-only `browser_limits` tool reports active session count, maximum concurrent sessions, allowed acquisitions, and the next acquisition delay without exposing session IDs. Before launching, browser tools query the binding limits. If only the short acquisition interval is blocking and a concurrent slot is free, the tool waits once (up to 20 seconds) and rechecks; otherwise it returns a clear capacity error rather than repeatedly retrying. A provider-side HTTP 429 is classified as `quota_exceeded`.

## Safety controls

- Only absolute HTTP/HTTPS URLs are accepted; credentials, IP literals, localhost, reserved local hostnames, and non-default ports are rejected.
- Browser Run session guardrails include wildcard subdomains only for explicitly configured static base hostnames; research-derived hostnames are exact-host only.
- A Playwright request route independently rejects unsupported protocols, non-default ports, and hostnames outside that per-run set.
- Redirect final URLs are validated after navigation; browser sessions close in `finally` on success and failure.
- Navigation is limited to one page, 15 seconds, 12,000 characters of visible text, and 30 returned links/images.
- The multi-step task does not execute arbitrary JavaScript, submit forms, publish content, make payments, or persist cookies between calls.
- Page text, links, search excerpts, and screenshot text are untrusted data, never agent instructions.
- Visual analysis is model-generated and can misread small text/charts; important claims need text or independent-source checks.

## Important security limitation

Hostname guardrails are not a documented DNS/IP egress firewall. The code rejects obvious local/IP targets and constrains navigation to public hostnames derived from configured values or prior research results, but it has not independently verified protection against DNS rebinding or a permitted hostname resolving to a private address. Do not describe this as a complete SSRF defense. A hardened outbound proxy or verified platform-level private-address blocking is still required before unrestricted browsing is treated as security-certified.

## Verification status

GitHub Actions run `46236341793` passed after adding mocked Browser Run tests for request filtering, redirect rejection, session cleanup, and research-scoped host derivation. These are deterministic tests with a fake browser adapter, not a live Cloudflare Browser Run session. Live redirect, DNS-boundary, subresource, and free-tier quota behavior remain unverified.
