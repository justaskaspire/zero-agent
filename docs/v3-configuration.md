# ZERO AGENT V3 configuration guide

Never commit API keys or paste secrets into source files or chat.

## Runtime bindings

- `AI`: Cloudflare Workers AI binding.
- `AGENT_API_KEY`: Bearer key stored as a Cloudflare Worker secret.
- `AGENT_RATE_LIMITER`: Cloudflare Rate Limiting binding.
- `AGENT_DB`: D1 database used for runs, memories, approvals, jobs and checkpoints.
- `ASSETS`: static frontend assets.
- `BROWSER`: Cloudflare Browser Run binding, declared in Wrangler configuration; live operation still requires account-side validation.

## General web search (secure egress required)

The `web_search`, `wikipedia_search`, `scholarly_search`, and `web_fetch` tools are registered only when both the `EGRESS` Workers VPC binding is present and `RESEARCH_EGRESS_POLICY_VERIFIED="true"` is set after the account-level policy has passed live tests. They never fall back to the Worker's global `fetch()` in production.

- If `TAVILY_API_KEY` exists, general search uses Tavily basic search through Gateway egress.
- Without the key, it uses DuckDuckGo Lite through Gateway egress; no API key is required.
- If the `EGRESS` binding is absent, or the policy-attestation variable is not exactly `"true"`, all outbound research tools are disabled.
- `web_fetch` accepts only an exact HTTPS URL returned by a prerequisite research task, fetches bounded HTML/plain text through Gateway, and rejects redirects, scripts, subresources, arbitrary URLs, and non-text content.
- Readiness distinguishes the binding from the operator attestation and always reports `research_egress_policy_verified: false`; the Worker cannot independently inspect or prove account-level Gateway policy enforcement.

Only set `RESEARCH_EGRESS_POLICY_VERIFIED="true"` after enabling Gateway proxying, installing a reviewed IPv4/IPv6 destination-IP deny policy, confirming the correct Workers VPC traffic path in Gateway logs, and passing public-destination, private/reserved-address, metadata, and DNS-rebinding tests. This flag is an operator attestation, not cryptographic proof.

Configure Tavily as a Worker secret in Cloudflare settings or with Wrangler's secret command. Never place the key in `wrangler.toml`, GitHub commits, or chat.

Search results from either provider are discovery hints only. The Evidence Ledger marks them `discovery_only:true`, and the claim verifier excludes them from factual support. Fetch original pages before relying on claims.

Tavily usage is quota-limited. DuckDuckGo Lite may rate-limit or change its HTML format. Do not enable paid usage without explicit approval.

## Browser hostname policy

The browser tools require the `BROWSER` binding. A static `BROWSER_ALLOWED_DOMAINS` variable is optional:

```text
example.org, docs.example.org, www.example.net
```

- Use plain public hostnames only; no schemes, ports, paths, credentials, or wildcards.
- Each configured static base hostname permits that hostname and its subdomains.
- When static hostnames are absent, browser tools can derive a per-task hostname allowlist from URLs returned by prerequisite research tools and recorded in the run evidence context.
- Research-derived hostnames are exact-host only (no wildcard subdomains), scoped to that task, and not saved as global configuration.
- A direct URL with no matching static or prerequisite research hostname is rejected.
- Private/local targets, IP literals, unsupported schemes, credentials and non-default ports remain blocked.

The read-only `browser_limits` tool exposes account session capacity and acquisition delay. Browser tools check limits before launching and may wait once for a short acquisition interval (up to 20 seconds) when a concurrent slot is free.

The hostname policy is a conservative browser boundary, not a proven DNS/IP egress firewall. DNS rebinding and provider-side private-address protections still need live verification. Do not claim unrestricted browsing is security-certified.

## Optional model selection

- `AI_MODEL`: planning/reasoning model override.
- `VERIFIER_MODEL`: evidence/completion review model override.
- `VISION_MODEL`: visual inspection model override.

If absent, the Worker uses its built-in defaults.

## Free-tier and cost boundaries

- Keep Cloudflare Workers, Workers AI, Browser Run, D1 and R2 usage within current account quotas.
- Browser Run time and Workers AI neurons are limited on free tiers; autonomous execution is not unlimited.
- The Free Workers CPU allowance is small (10 ms per invocation). Do not assume CPU-heavy document parsing will work reliably there.
- PDF upload/parsing is not enabled. A later implementation should use bounded client-side extraction or a separately approved compute path.
- No paid provider, plan upgrade, or new production D1 migration is part of this configuration.


## Production Gateway egress setup

The production Worker must not expose research tools merely because a VPC binding exists. After Gateway proxying and the reviewed IPv4/IPv6 destination-IP deny policy are active, run the public/private/reserved/metadata and DNS-rebinding acceptance tests described in `docs/v3-gateway-policy-setup.md`. Confirm the expected Workers VPC traffic and policy decisions in Gateway logs.

Only after those live tests pass, add the following to production `wrangler.toml`:

```toml
[[vpc_networks]]
binding = "EGRESS"
network_id = "cf1:network"
remote = true

[vars]
RESEARCH_EGRESS_POLICY_VERIFIED = "true"
REQUIRE_RESEARCH_EGRESS = "true"
REQUIRE_PERSISTENCE = "true"
```

The variable is an operator attestation, not an independent runtime proof. Never set it to true before the live tests pass. The production deployment workflow blocks release unless both the binding and attestation are present. Keep Browser Run disabled; this VPC binding does not prove that Browser Run traffic uses the same egress boundary.

The live account audit on 2026-12-02 found no EGRESS binding on either the production `zero-agent` Worker or the `zero-agent-v3-preview` Worker, and no configured Gateway traffic rules. Although `wrangler.preview.toml` declares an EGRESS binding, the deployed preview Worker's settings API does not show it; the source declaration is not evidence of a successful binding deployment. The earlier preview deployment returned Cloudflare error 10196 for the VPC binding. The member that owns the GitHub Actions deploy token and the token itself need the documented **Connectivity Directory Bind** permission (or the documented higher Connectivity Directory Admin role). See `docs/v3-vpc-deploy-permissions.md`. Do not solve this by upgrading to a paid plan.

## Private production access (required before V3 deployment)

The production Worker must be protected by Cloudflare Access at the Worker level. A `workers.dev` hostname is publicly reachable by default; API-key authentication alone does not satisfy the private-deployment requirement.

1. The connected Cloudflare account was rechecked on 2026-12-02 and still reports Access as not enabled (`access.api.error.not_enabled`), so the account's Access applications and policies cannot currently be inspected or verified. Open the Cloudflare Zero Trust dashboard and enable Access for the account first; the Access applications API must become available.
2. In Cloudflare Workers & Pages, open the `zero-agent` Worker and select **Access**.
3. Choose **Protect this Worker behind Access** and apply it to **All traffic** (production and previews for this Worker).
4. Add an allow policy for the user's Cloudflare account identity or exact personal email.
5. Create a Cloudflare Access service token and add a policy allowing that service token. This is for GitHub Actions health/readiness checks only.
6. Add the service token values to GitHub Actions secrets:
   - `CF_ACCESS_CLIENT_ID`
   - `CF_ACCESS_CLIENT_SECRET`
   - `CLOUDFLARE_D1_READ_TOKEN` — a separate Cloudflare API token with D1 Read permission for the workflow's read-only production schema check.
6. Keep the existing `CLOUDFLARE_DEPLOY_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets. Do not put any of these values in source control.
7. The production deployment workflow requires both service-token secrets. Before deployment it verifies that unauthenticated requests to the UI, health, readiness, and API paths are blocked by Access, and that the service token can reach health/readiness. It also verifies that an API request without the application Bearer key is still rejected after passing Access. Post-deployment checks repeat these tests.

Do not merge or deploy V3 until the Access policy is active and both service-token secrets are configured. The isolated `zero-agent-v3-preview` Worker is a separate test target and does not contain production D1 data or secrets.
