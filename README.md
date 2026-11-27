# ZERO AGENT

A small Cloudflare Worker that combines model-based intent selection with deterministic arithmetic and date/time tools.

## Files

- `index.js` — Worker implementation.
- `wrangler.toml` — Workers AI and rate-limit bindings.
- `tests/worker.test.js` — Node.js built-in test suite.
- `package.json` — ESM mode, test/build/deploy scripts, and Wrangler CLI.

## Required Cloudflare configuration

1. Connect this repository to Cloudflare Workers Builds and use the repository root.
2. Keep the Worker name as `zero-agent`.
3. Keep the Workers AI binding named `AI`; it is declared in `wrangler.toml`.
4. Add the Worker secret `AGENT_API_KEY` in Cloudflare. Do not put its value in GitHub.
5. The `AGENT_RATE_LIMITER` binding is declared in `wrangler.toml` and limits authenticated requests to 20 per 60 seconds per Cloudflare location. Cloudflare documents these limits as approximate, not globally strict.
6. Optional: set `AI_MODEL` as a Worker environment variable to override the default model.

Wrangler 4.36.0 or later is required for the rate-limiting binding. The project declares Wrangler as a development dependency.

## Cloudflare Workers Builds commands

- Root directory: `/`
- Build command: `npm run build` (runs the test suite)
- Deploy command: `npm run deploy` (runs `wrangler deploy`)

There is no separate compilation step.

## Routes

- `GET /` — basic service information.
- `GET /health` — liveness check; does not prove dependencies are configured.
- `GET /ready` — checks whether the required secret and bindings exist.
- `POST /api/agent` — authenticated agent request.

Example request:

```http
POST /api/agent
Authorization: Bearer YOUR_AGENT_API_KEY
Content-Type: application/json

{"message":"What is 25 * (4 + 2)?"}
```

## Local tests

Requires Node.js:

```bash
npm install
npm test
```

The tests use mocked AI and rate-limit bindings. They do not call Cloudflare or consume Workers AI usage.

## Deployment verification

After Cloudflare reports a successful deployment:

1. Open `/health` to verify the Worker responds.
2. Open `/ready` to verify the secret and bindings are configured.
3. Send an authenticated `POST /api/agent` request and verify a response.

The Worker is not considered live until these checks pass.
