# ZERO AGENT

A mobile-friendly, installable Progressive Web App (PWA) backed by a Cloudflare Worker. The current agent supports model-based intent selection with deterministic arithmetic and date/time tools.

## Files

- `index.js` — Worker API, authentication, and routing.
- `public/` — PWA interface, manifest, icons, and service worker.
- `wrangler.toml` — Workers AI, rate-limit, and Static Assets bindings.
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

- `GET /` — serves the PWA interface through Workers Static Assets.
- `GET /health` — liveness check; does not prove dependencies are configured.
- `GET /ready` — checks whether the required secret and bindings exist.
- `POST /api/session` — validates the supplied API key without invoking AI.
- `POST /api/agent` — authenticated agent request.
- Other public asset paths — served from `public/` by Workers Static Assets.

The frontend keeps the API key in the current browser tab's `sessionStorage`, validates it through `/api/session`, and restores the connected workspace after a page refresh in that same tab. The service worker caches only the static application shell; API requests are not cached.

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


## Fast response behavior

Common greetings and thanks are answered locally by the Worker without invoking Workers AI. Other requests continue through the existing model-based agent path. The main-branch CI workflow runs the full test suite; production deployment is guarded by the `[deploy-fast-reply]` commit-message marker and verifies readiness and authentication before and after deployment.

## Conversational follow-ups

The web app clears the composer after submission and displays successful user/agent exchanges in the current page session. It sends up to the latest 10 messages with each follow-up so the model can understand references to earlier answers. This in-memory conversation is not persisted across page reloads. Failed submissions restore the submitted text when the composer is still empty.
