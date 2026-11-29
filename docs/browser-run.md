# Cloudflare Browser Run integration

## What V2.3 currently provides

The optional `browser_open` tool opens one page, extracts its title, meta description, visible text, HTTP status, and a bounded list of links. The `browser_visual_inspect` tool captures one viewport screenshot and sends it to the configured Workers AI vision model to describe charts, diagrams, images, tables, or visible UI. Both use Cloudflare Browser Run with `@cloudflare/playwright` 1.4.0. The tool is registered only when both the `BROWSER` binding and `BROWSER_ALLOWED_DOMAINS` configuration are present.

## Configuration (development branch only)

1. Enable Browser Run in the Cloudflare account.
2. Add the Browser Run binding named `BROWSER` to the Worker.
3. Set the Worker variable `BROWSER_ALLOWED_DOMAINS` to a comma-separated list of trusted base hostnames, for example `wikipedia.org, nih.gov, example.com`.
4. Each configured base hostname permits that hostname and its subdomains. Do not add broad or untrusted domains.
5. Keep the development Worker and production Worker separate until the feature passes live tests and receives a release decision.

No Cloudflare API token is embedded in this code. The binding is the supported Worker integration. Visual inspection reuses the existing Workers AI binding and may consume Workers AI quota; free usage is limited and not unlimited.

## Safety controls

- Only absolute HTTP/HTTPS URLs are accepted; credentials, IP literals, localhost, and reserved local hostnames are rejected.
- Browser Run session guardrails restrict network requests to configured hostnames and their subdomains.
- A Playwright request route also rejects requests outside the configured hostnames.
- Navigation is limited to one page, 15 seconds, 12,000 characters of visible text, and 30 returned links.
- The page's visible content, links, and screenshot text are untrusted data, never agent instructions.
- Visual analysis is model-generated, can misread small text/charts, and must be cross-checked against page text or independent sources for important claims.

## Important security limitation

Hostname guardrails are not a documented DNS/IP egress firewall. The current code rejects obvious local/IP targets and constrains the hostname allowlist, but it has not independently verified protection against DNS rebinding or a permitted hostname resolving to a private address. Do not configure broad allowlists or treat this as a complete SSRF defense. A hardened outbound proxy or verified platform-level private-address blocking is still required before unrestricted arbitrary-domain browsing.

## Live verification status

Unit tests cover URL validation, allowlist behavior, optional registration, and evidence-ledger integration. A real Browser Run session, redirects, subresource blocking, and Cloudflare free-tier quota behavior remain unverified until exercised in the configured account.
