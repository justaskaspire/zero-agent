# ZERO AGENT security model (V2.1 baseline)

## Deployment model

ZERO AGENT v2.0 is a single-operator service protected by one Worker secret (`AGENT_API_KEY`). It is not a multi-tenant application. Jobs, memories, goals, history, and approvals are not partitioned by user identity. Do not expose the shared API key to untrusted users or embed it in a public client.

## Cross-origin access

The first-party interface is served by the same Worker origin as its API. V2.1 removes the wildcard `Access-Control-Allow-Origin: *` grant. No arbitrary origin is authorized. Same-origin browser requests continue to work without CORS. A separately hosted frontend must not be enabled by weakening this default; implement and test an exact origin allowlist before such a deployment.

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
- No general web/browser tool or SSRF policy yet.
- Prompt-injection resistance for external web/document content is not yet complete.
- Task timeout wrappers may not abort the underlying operation.
- Running jobs cannot currently be cancelled.
- Automated retention/deletion policy is not implemented.
- Citation validation checks source IDs, not whether a source entails a claim.
- Live Cloudflare AI, D1 concurrency, Cron, and browser/device behavior require separate live verification.

## Change control

V3 development happens on `feature/v3-autonomous-research`. Production deployment, destructive data migrations, new paid services, and irreversible external actions are separate release gates. Existing production D1 data and the v2.0 deployment must be preserved.
