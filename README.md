# ZERO AGENT

A small Cloudflare Worker that combines model-based intent selection with deterministic arithmetic and date/time tools.

## Files

- `index.js` — Worker implementation.
- `wrangler.toml` — Workers AI and rate-limit bindings.
- `tests/worker.test.js` — Node.js built-in test suite.
- `package.json` — ESM mode and test command.

## Required Cloudflare configuration

1. Deploy this repository as a Cloudflare Worker named `zero-agent`.
2. Keep the Workers AI binding named `AI`; it is declared in `wrangler.toml`.
3. Add the Worker secret `AGENT_API_KEY` in Cloudflare. Do not put its value in GitHub.
4. The `AGENT_RATE_LIMITER` binding is declared in `wrangler.toml` and limits requests to 20 per 60 seconds per Cloudflare location. Cloudflare documents these limits as approximate, not globally strict.
5. Optional: set `AI_MODEL` as a Worker environment variable to override the default model.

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

Requires Node.js with the built-in test runner:

```bash
npm test
```

The tests use mocked AI and rate-limit bindings. They do not call Cloudflare or consume Workers AI usage.

## Deployment

Cloudflare Workers Builds should deploy the Worker from the repository root using Wrangler. The project has no compilation step. Set the deploy command to `npx wrangler deploy` if the build configuration asks for one.

The Worker is not considered live until Cloudflare deployment succeeds and `/ready` plus an authenticated `POST /api/agent` request have been tested.
