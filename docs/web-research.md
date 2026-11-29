# General web research provider

## V2.2 provider adapter

ZERO AGENT includes an optional Tavily adapter. It uses one fixed HTTPS endpoint and a bounded basic-search request (maximum five results, no raw page HTML). The adapter normalizes title, excerpt, URL, publication date, and provider score into the existing evidence pipeline.

## Configuration

1. Create an API key in your Tavily account.
2. Add it to the Cloudflare Worker as the secret `TAVILY_API_KEY`.
3. Do not put the key in Git, the frontend, task prompts, or chat messages.
4. Redeploy the Worker only through the approved release process after the feature is validated.

Without the secret, `web_search` is not registered or advertised to the planner. Existing Wikipedia and scholarly tools continue to work.

## Scope and limits

- Search results are provider-ranked and not exhaustive.
- Snippets are untrusted evidence, not instructions.
- Search results do not prove claims; V2.5 will add claim-level support verification.
- The adapter does not fetch arbitrary user-supplied URLs; general page browsing is a separate V2.3 capability.
- Provider quota, free-tier availability, pricing, and terms are controlled by Tavily and may change. This code does not guarantee unlimited or free usage.
- Network failures and invalid provider responses fail closed with bounded error messages.
