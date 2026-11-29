# ZERO AGENT security model (V2.1 baseline)

## Deployment model

ZERO AGENT v2.0 is a single-operator service protected by one Worker secret (`AGENT_API_KEY`). It is not a multi-tenant application. Jobs, memories, goals, history, and approvals are not partitioned by user identity. Do not expose the shared API key to untrusted users or embed it in a public client.

## Cross-origin access

The first-party interface is served by the same Worker origin as its API. V2.1 removes the wildcard `Access-Control-Allow-Origin: *` grant. No arbitrary origin is authorized. Same-origin browser requests continue to work without CORS. A separately hosted frontend must not be enabled by weakening this default; implement and test an exact origin allowlist before such a deployment.

## Android workspace browser protections

The first-party Android web workspace's static HTML response receives a restrictive Content Security Policy: scripts, styles, connections and form submissions are limited to the same origin; objects and framing are blocked; images/fonts are limited to same-origin and data URLs. Responses also set `X-Content-Type-Options: nosniff`, a strict referrer policy, and disable camera, microphone and geolocation. This reduces browser attack surface but does not replace output encoding, dependency review, API authentication, or Cloudflare Access.

## Authentication and rate limits

- Protected API routes require the configured Bearer API key.
- The existing Cloudflare Rate Limiter binding remains required and fails closed if unavailable.
- Rate-limit buckets are shared by endpoint under the current single-operator model; this is not per-user abuse isolation.
- Keep `AGENT_API_KEY` in Cloudflare Worker secrets. Never commit or log its value.

## Trusted tool boundary

- The model may propose task graphs but cannot register executable handlers.
- Tool handlers come from the fixed trusted registry.
- Permission checks and input validation run before each tool handler.
- Approval-required tools pause without executing until the user approves.
- Treat model output, memories, research excerpts, browser content, and uploaded documents as untrusted data.

## Known limitations (not yet solved)

- No per-user ownership or tenant isolation.
- Optional Tavily web search and guarded Browser Run tools exist on the development branch. Browser inspection requires the Browser Run binding and a hostname allowlist supplied either by static configuration or by prerequisite research/evidence scoped to the current task; DNS rebinding/private-address enforcement is not independently verified, so this is not yet a complete SSRF defense.
- External search/page content is marked untrusted in planner, reasoning and evidence-review contexts. A model-assisted claim/evidence assessment and citation audit exist, but they are not independent proof of entailment or a complete prompt-injection isolation boundary.
- Task timeout wrappers may not abort the underlying operation.
- Running jobs cannot currently be cancelled.
- Automated retention/deletion policy is not implemented.
- Citation validation checks source IDs, not whether a source entails a claim.
- Live Cloudflare AI, D1 concurrency, Cron, and browser/device behavior require separate live verification.

## Change control

V3 development happens on `feature/v3-autonomous-research`. Production deployment, destructive data migrations, new paid services, and irreversible external actions are separate release gates. Existing production D1 data and the v2.0 deployment must be preserved.

## Browser click safety

Browser Run currently supports navigation, scrolling, extraction, and visible-link clicks only. It does not expose arbitrary page JavaScript, form filling, payment, or publishing controls. A conservative heuristic blocks common destructive/account-changing link labels and URL action patterns before a click. This is a defense-in-depth filter, not a complete action classifier: a deceptive or unusual GET endpoint could still cause a side effect. Do not use ZERO AGENT for consequential account actions or treat browser clicks as approval-authorized. A robust per-action approval design remains a release gate before any broader interactive automation.

## Browser-specific restriction

Browser tools are not registered unless the `BROWSER` binding is configured. Each session receives an explicit allowlist: configured static hostnames (with their subdomains) and/or exact hostnames obtained from prerequisite research for that task. Obvious IP-literal and local destinations are rejected. DNS rebinding and private-address egress protection remain open security gates; unrestricted arbitrary-domain browsing is not enabled.
