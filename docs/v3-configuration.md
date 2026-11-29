# ZERO AGENT V3 configuration guide

This guide documents optional external configuration. Never commit API keys or paste secrets into source files.

## Required runtime bindings already used by the Worker

- `AI`: Cloudflare Workers AI binding.
- `AGENT_API_KEY`: Bearer key stored as a Cloudflare Worker secret.
- `AGENT_RATE_LIMITER`: Cloudflare Rate Limiting binding.
- `AGENT_DB`: D1 database used for runs, memories, approvals, jobs and checkpoints.
- `ASSETS`: static frontend assets.
- `BROWSER`: Cloudflare Browser Run binding. It is declared in Wrangler configuration but live operation still requires deployment-side validation.

## Optional general web search

The `web_search` tool is registered only when `TAVILY_API_KEY` exists.

Configure it as a Worker secret in the Cloudflare dashboard or with Wrangler's secret command. Do not place the key in `wrangler.toml`, GitHub commits, or chat.

If it is not configured, the agent continues to use the built-in Wikipedia and scholarly research tools. It must state that general web search is unavailable rather than pretending it searched the wider web.

Tavily quotas are limited by its current free plan. Monitor the provider's usage dashboard and do not enable paid usage without explicit approval.

## Browser hostname policy

The `browser_open`, `browser_task`, and `browser_visual_inspect` tools are registered only when `BROWSER_ALLOWED_DOMAINS` is a non-empty comma- or whitespace-separated list of plain public hostnames.

Example variable value (not a secret):

```text
example.org, docs.example.org, www.example.net
```

- Do not include URL schemes, ports, paths, credentials or wildcard patterns.
- Each browser session permits the configured hostname and its subdomains.
- Keep the list as small as practical. Required third-party asset hosts must be added explicitly.
- The browser tool currently cannot navigate to arbitrary domains that are not in the configured allowlist.
- Do not add internal, localhost, private-network or metadata-service hostnames.

## Optional model selection

- `AI_MODEL`: planning/reasoning model override.
- `VERIFIER_MODEL`: evidence/completion review model override.
- `VISION_MODEL`: visual inspection model override.

If these are absent, the Worker uses its built-in defaults.

## Free-tier and cost boundaries

- Keep Cloudflare Workers, Workers AI, Browser Run, D1 and R2 usage within the current account quotas.
- Browser Run time and Workers AI neurons are limited on free tiers; this is not unlimited autonomous execution.
- The Free Workers CPU allowance is very small (10 ms per invocation). Do not assume CPU-heavy document parsing will work reliably there.
- PDF upload/parse is not enabled in the current branch. Prefer bounded client-side text extraction or a separately approved compute path until CPU limits and parsing behavior are validated.
- No paid provider, plan upgrade, R2 bucket creation, production migration or deployment is authorized by this guide.
