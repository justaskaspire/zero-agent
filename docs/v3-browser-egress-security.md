# ZERO AGENT V3 — Browser and outbound egress security

Status: **FREE SAFE BASELINE IMPLEMENTED; full browser isolation remains disabled and unverified.**

## Decision: free-only architecture

Use Cloudflare Workers VPC with `network_id = "cf1:network"` as the only outbound route for programmatic research HTTP requests. Workers VPC is documented as free on all Workers plans while in beta. A VPC Network binding with this network ID routes Worker `fetch()` calls through Cloudflare Gateway; no Cloudflare Tunnel or paid Container is needed for public Internet egress.

Official documentation:
- Workers VPC overview and free beta status: https://developers.cloudflare.com/workers-vpc/
- VPC Networks and public Internet egress: https://developers.cloudflare.com/workers-vpc/configuration/vpc-networks/
- Gateway policy enforcement for Workers VPC: https://developers.cloudflare.com/changelog/post/2026-06-05-gateway-egress/
- Browser Run guardrails: https://developers.cloudflare.com/browser-run/features/guardrails/
- Browser Run outbound Workers: https://developers.cloudflare.com/browser-run/features/outbound-workers/

## Implemented in the V3 branch

1. Added `gateway-egress.js`:
   - Requires the explicit `EGRESS` binding.
   - Never falls back to global `fetch()`.
   - Allows HTTPS only, standard port only, no embedded credentials.
   - Restricts programmatic research requests to fixed providers: Wikipedia, Crossref, Europe PMC, Tavily, and DuckDuckGo Lite.
   - Forces manual redirect handling and rejects 3xx responses.
   - Fails closed when the binding is absent.

2. Updated `tool-registry.js`:
   - Wikipedia, scholarly, and general web research tools are registered only when the Gateway binding exists (or when a fetch implementation is explicitly injected by unit tests).
   - All production research HTTP requests use the Gateway fetch wrapper.
   - No unguarded global-fetch fallback remains in the production registry.

3. Updated `wrangler.preview.toml`:
   - Added the free Workers VPC binding `EGRESS` with `network_id = "cf1:network"`.
   - Production `wrangler.toml`, production Worker, and production D1 are unchanged.

4. Updated `index.js` readiness reporting:
   - Reports browser execution as disabled.
   - Reports whether secure research egress is configured.
   - Reports web search as disabled if the Gateway binding is absent.

5. Updated browser registry tests and added `tests/gateway-egress.test.js`:
   - Missing binding fails closed.
   - Only the fixed provider allowlist and HTTPS standard port are accepted.
   - Redirects are rejected.
   - Browser Run tools are not exposed.

## Browser execution: deliberately disabled

Browser Run hostname guardrails and Playwright request routing are not destination-IP enforcement. Browser Run's documented outbound Worker feature does not cover HTTPS as a universal network boundary. The browser's underlying DNS resolution and connection path cannot be proven to obey Gateway policies merely by routing Worker `fetch()` calls through the EGRESS binding.

Therefore `browser_open`, `browser_task`, and `browser_visual_inspect` are intentionally not registered in the V3 runtime. The implementation files remain for future work, but no model task can invoke them. Do not re-enable these tools based on hostname allowlisting alone.

## Required Cloudflare account setup (free)

The preview binding requires:
- A Cloudflare Zero Trust organization.
- Gateway enabled and its proxy enabled for HTTP and Network policies.
- Gateway policies that deny private, loopback, link-local, metadata, reserved, and other non-public destination ranges, including IPv4 and IPv6.
- A specific policy for Workers VPC egress, with the traffic source verified in Gateway logs.

The code and Wrangler binding do not create or prove these account-level policies. Do not assume that a configured VPC binding alone blocks private destinations.

## Live verification still required

Before claiming the egress path is secure, deploy only the isolated V3 preview and verify:
- A known public HTTPS provider succeeds through `env.EGRESS.fetch()`.
- Private IPv4, loopback, link-local, metadata, IPv6 loopback, ULA, IPv6 link-local, multicast, unspecified, documentation, and reserved destinations are denied by Gateway.
- Hostnames that alternate between public and prohibited DNS answers are denied after the prohibited answer is returned.
- Gateway logs show the request as Workers VPC traffic and show the expected deny policy.
- Redirects are rejected by the application; no code follows them outside the Gateway binding.
- Missing EGRESS binding fails closed and web research tools are absent.
- Preview CI and deployment tests pass.

The fixed-host request allowlist reduces the research fetch surface. It does not replace destination-IP policy enforcement. DNS-rebinding protection is not claimed until the live adversarial tests pass.

## Release decision

**Safe subset:** implemented in source and preview configuration; no paid services; production V2 untouched.

**Stage 2 release gate:** not fully passed. The browser is disabled, and Cloudflare account Gateway policy configuration plus live destination-IP/DNS-rebinding verification remain outstanding. If those checks cannot be performed, V3 may ship only with browser execution disabled and research egress explicitly marked unavailable/unverified.
