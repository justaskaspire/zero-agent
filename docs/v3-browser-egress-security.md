# ZERO AGENT V3 — Browser Egress Security Design

Status: **STAGE 2 BLOCKED — no IP-level enforcement is deployed or verified.**

This document records the security boundary required before unrestricted browser execution can be enabled in V3. It deliberately does not label hostname filtering as SSRF protection.

## Current implementation

The V3 branch uses Cloudflare Browser Run with:

- URL scheme, credentials, port, hostname, and task allowlist validation in `browser-tool.js`.
- Browser Run session `guardrails.allowedDomains`.
- Playwright request routing as defense in depth.
- Link and redirect validation, isolated sessions, and cleanup.

These controls are useful but are not an IP-level egress boundary. Cloudflare's Browser Run guardrails are documented as hostname restrictions for HTTP and HTTPS requests. The docs do not promise resolved-destination IP validation or connection-time IP pinning. Playwright routing is application-level request filtering and cannot prove that the browser's underlying network connection used a validated public IP.

## Verified platform constraints

1. Browser Run guardrails restrict hostnames, not documented destination IP ranges:
   https://developers.cloudflare.com/browser-run/features/guardrails/
2. Browser Run `outboundByHost` is not a universal HTTPS boundary. Unmapped traffic uses the browser's normal network path, and HTTPS is not routed through the outbound Worker:
   https://developers.cloudflare.com/browser-run/features/outbound-workers/
3. Cloudflare Workers TCP sockets expose hostname/port connection parameters, but the documented API does not provide a verified way to resolve an arbitrary hostname, pin the validated IP, and separately preserve the original hostname for TLS SNI and certificate verification:
   https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/
4. Cloudflare Containers can start with `enableInternet: false`, intercept HTTP and HTTPS egress, and deny all non-intercepted/non-HTTP traffic. HTTPS interception uses a Cloudflare-provided ephemeral CA and a WorkerEntrypoint:
   https://developers.cloudflare.com/containers/configuration/outbound-traffic/
5. Workers VPC can route Worker fetches through Cloudflare Gateway using a `cf1:network` binding. Gateway DNS, HTTP, and Network policies apply to that Worker egress:
   https://developers.cloudflare.com/workers-vpc/configuration/vpc-networks/
6. Gateway Network policies support destination-IP selectors and CIDR matching:
   https://developers.cloudflare.com/cloudflare-one/traffic-controls/network-policies/
7. Cloudflare's current Containers pricing documentation says Containers are included with the $5/month Workers Paid plan and lists no Free-tier container compute allowance:
   https://developers.cloudflare.com/containers/platform/pricing/

## Candidate architecture — not yet implemented or accepted as release-safe

The strongest Cloudflare-native candidate identified so far is to replace Browser Run as the browser network runtime with a browser process inside a Cloudflare Container, and force all of that container's outbound HTTP/S through a trusted Worker egress handler:

1. Run Chromium/Playwright inside a container with `enableInternet: false`.
2. Register catch-all HTTP and HTTPS outbound interception before starting the container. Do not allow direct Internet egress or arbitrary non-HTTP traffic.
3. The trusted intercept handler validates scheme, hostname, port, URL credentials, redirect behavior, and task policy.
4. The handler forwards requests only through a Workers VPC binding configured with `network_id = "cf1:network"`; it must never silently fall back to global `fetch()`.
5. Configure Cloudflare Gateway DNS and Network policies to block loopback, RFC1918, link-local, carrier-grade NAT, IPv6 loopback, IPv6 unique-local, IPv6 link-local, multicast, unspecified, documentation/reserved and metadata destinations. The exact complete CIDR set must be reviewed against authoritative IANA registries and Cloudflare-reserved ranges.
6. Configure Gateway proxying and verify that the policies match traffic from Workers VPC. A missing binding, missing Gateway proxy, policy error, or unrecognized traffic source must fail closed.
7. Handle redirects manually: revalidate each redirect target and ensure the next connection still passes through the same egress boundary. Do not forward credentials across origins.
8. Test DNS rebinding with controlled hostnames that return public addresses first and private/reserved addresses on later lookups. Test both HTTP and HTTPS, redirects, subresources, iframes, images, scripts, WebSockets, alternate IP encodings, IPv4-mapped IPv6, and connection retries.
9. Capture Gateway logs and assert that blocked destinations were denied at the destination-IP policy layer, not merely rejected by browser JavaScript.

This is a candidate design, not a security guarantee. In particular, the exact behavior of Gateway's resolved-IP enforcement for Workers VPC traffic under DNS rebinding, and full coverage of browser traffic through the container intercept chain, must be proven with live tests before release.

## Cost and authorization constraint

Cloudflare's Containers pricing page currently describes Containers as part of the $5/month Workers Paid plan, with metered usage beyond included allowances. No paid plan or additional service has been enabled by this work. Do not migrate the browser runtime to Containers or incur charges without the user's explicit approval.

## Release gate

Stage 2 may be marked complete only when all of the following are true:

- A full browser runtime is demonstrably forced through the egress boundary.
- No browser traffic can bypass the boundary over HTTP, HTTPS, WebSocket, alternate ports, DNS, redirects, retries, or subresources.
- Destination IP restrictions are enforced at connection time, including after DNS changes.
- Public destinations continue to work with valid TLS hostname/SNI and certificate verification.
- Adversarial SSRF and DNS-rebinding tests pass in a live isolated environment.
- Fail-closed behavior is demonstrated when Gateway, the VPC binding, or policy evaluation is unavailable.
- The implementation, deployment configuration, and tests are reviewed and CI is green.

Until then, retain the current restrictions and do not describe V3 browser execution as SSRF-proof. Production V2 must remain untouched.
