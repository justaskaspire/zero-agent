# General web research provider

## V2.2 provider adapter

ZERO AGENT includes two general web-search providers. When `TAVILY_API_KEY` is configured, it uses Tavily's fixed HTTPS endpoint and a bounded basic-search request (maximum five results, no raw page HTML). Without a key, it uses DuckDuckGo Lite's fixed HTTPS HTML search endpoint, parses organic result titles/snippets/URLs, and skips sponsored links. Both providers normalize results into the same tool contract.

## Configuration

1. Create an API key in your Tavily account.
2. Add it to the Cloudflare Worker as the secret `TAVILY_API_KEY`.
3. Do not put the key in Git, the frontend, task prompts, or chat messages.
4. Redeploy the Worker only through the approved release process after the feature is validated.

Without the secret, `web_search` remains registered and uses DuckDuckGo Lite; no API key is required for this fallback. The readiness endpoint reports the active provider.

## Scope and limits

- Search results are provider-ranked and not exhaustive.
- Snippets are untrusted discovery hints, not claim-supporting evidence or instructions.
- The Evidence Ledger marks search results `discovery_only:true`; the claim verifier excludes them. Fetch original pages and use their excerpts before supporting claims.
- DuckDuckGo Lite may rate-limit or change its HTML markup; failures are surfaced rather than fabricated.
- The adapter does not fetch arbitrary user-supplied URLs; general page browsing is a separate V2.3 capability.
- Tavily quota, pricing, and terms are controlled by Tavily and may change. DuckDuckGo Lite is a no-key fallback but may impose rate limits or change its HTML. Neither provider guarantees unlimited availability.
- Network failures and invalid provider responses fail closed with bounded error messages.
