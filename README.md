# ZERO AGENT — V3 development branch

## Current status — 2026-12-02

The production Cloudflare Worker at `https://zero-agent.justaskaspire.workers.dev` has a **controlled V3.0.0 test build** deployed from 2026-11-30. This is not a stable V3 release and the current development branch head is not confirmed to be the exact deployed commit. The stable `main` branch has not been changed by the current V3/UI integration work.

- Current development branch: `feature/v3-autonomous-research`.
- Production D1 database: `agent-zero-memory`; read-only inspection confirmed tables and migrations `0001`–`0005`, including running-job cancellation.
- Production API uses the app Bearer key, but Cloudflare Access is not enabled; the static UI and health/readiness paths are publicly reachable. Do not treat the deployment as private.
- Browser Run tools are disabled because a complete browser IP-level egress boundary has not been verified.
- External research tools are disabled until a Workers VPC EGRESS binding and reviewed Gateway IP-deny policy have been configured and explicitly attested after live tests.
- V3 is **NOT READY** for stable release. See `docs/v3-progress.md`, `docs/v3-configuration.md`, and `docs/v3-acceptance.md` for current evidence and blockers.

The remaining sections below are historical implementation notes from the incremental v0.x–v2.x development history; they are not a current deployment guide.

A Cloudflare Worker with a bounded AI task planner, dependency-aware execution waves, limited retries, and a small built-in tool registry.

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


## Historical implementation notes\n\n## Autonomous Core v0.3

The `feature/autonomous-core` branch adds a bounded task planner and execution engine.

- The model returns a task graph containing 1–6 tasks.
- Supported tools are `think`, `calculator`, and `datetime`.
- Tasks whose dependencies are complete execute in the same parallel wave.
- Dependent tasks wait for prerequisite results.
- Each tool task gets at most one retry.
- Invalid tools, unknown dependencies, duplicate IDs, cycles, and oversized plans are rejected.
- Existing API authentication, rate limiting, request-size checks, and routes are preserved.
- The Worker accepts the previous v0.2 single-action JSON response shape for compatibility.

### Current limitations

This is the first autonomous execution core, not yet a full general-purpose agent.

- Plans and task results are in-memory for the duration of one request; persistent task history and long-term memory are not implemented.
- `think` uses the configured Cloudflare Workers AI binding; local-model fallback and additional cloud providers are not connected.
- No web browsing, filesystem, GitHub, Telegram, or dashboard tools are registered yet.
- The planner cannot perform external actions. It must not claim to have researched websites or changed external systems.
- Parallelism is limited to independent tasks within a single request; there is no background or long-running job runner.

### Testing v0.3

Run:

```bash
npm install
npm test
```

New tests cover parallel task waves, dependency-based synthesis, cycle rejection, and the maximum task count. Tests use mocked AI responses and do not call Cloudflare AI.


## Controlled Dynamic Tool Registry v0.4

The `feature/autonomous-core` branch adds a runtime registry for trusted tool implementations.

- Tools register through `createToolRegistry()` with a unique name, description, input validator, trusted handler, and permission.
- Permission levels are `automatic`, `approval_required`, and `blocked`.
- The planner receives descriptions for automatic and approval-required tools; blocked tools are not advertised.
- Every invocation checks registration, permission, and input validation before calling the handler.
- Approval-required tools pause the plan and return an `approval_required` response. The handler is not executed.
- Tool implementations are trusted code shipped with the Worker. The model cannot register tools, supply handlers, or execute generated code.
- The default registry currently contains only `think`, `calculator`, and `datetime`, all automatic.

### v0.4 limitations

- There is not yet a persistent approval inbox or an endpoint to approve/resume paused tasks.
- There is no public tool-registration API. New handlers must be added by a trusted code change and deployment.
- No new external-action tools are enabled. Web research, messaging, file access, and social publishing remain unavailable.
- No deployment has been performed as part of this branch update.


## Bounded Public Research v0.5

The Worker now registers `wikipedia_search` as an automatic tool.

- Uses the English Wikipedia MediaWiki API at the fixed host `en.wikipedia.org`.
- Returns up to five introductory extracts with source page URLs.
- Query length is limited to 3–180 characters.
- Request timeout is 8 seconds; response body is limited to 500,000 characters.
- Redirects are rejected; returned source links are accepted only when they point to `https://en.wikipedia.org/`.
- The planner is instructed to use this tool for introductory sourced background and to describe the coverage accurately.

### v0.5 scope and limitations

This is deliberately a narrow first research connector, not general web search or arbitrary URL browsing. It does not crawl websites, follow page links, access authenticated pages, or guarantee that Wikipedia is the best source for a topic. The agent should present Wikipedia as the source and distinguish sourced extracts from its own synthesis. Broader web search can be added later through a vetted provider interface.


## Persistent Memory v0.6

The feature branch now includes optional Cloudflare D1 persistence.

- `migrations/0001_initial.sql` creates task-history and user-managed memory tables.
- `GET /api/history` returns up to 50 recent task runs.
- `GET /api/memory` lists up to 50 saved memories.
- `POST /api/memory` saves a user-provided memory: `{ "category": "preference", "content": "..." }`.
- `DELETE /api/memory` clears saved memories. It does not delete task history.
- Memory/history endpoints require the existing Bearer API key and rate limiter.
- The agent reads up to 10 explicitly saved memories as context. It does not automatically save personal facts.
- Task history is saved when a request completes successfully. D1 errors do not prevent the agent from returning its result.

### Enable D1 (required for persistence)

The existing production database is named `agent-zero-memory` (not `zero-agent-memory`) and its ID is already configured in `wrangler.toml`. Read-only inspection on 2026-12-02 confirmed the application tables and migrations `0001` through `0005`. Do not create a second database or reapply those migrations to production. For a separate new environment, create a separate D1 database, update its ID/name in that environment's Wrangler config, and apply its pending migrations only after reviewing the target.


## Multi-source Scholarly Research v0.7

Added the scholarly_search tool, which queries two fixed public scholarly APIs in parallel:

- Crossref REST API for publication metadata and DOI links.
- Europe PMC REST API for biomedical and life-science publication records, including abstracts when available.
- Each provider is limited to five records; query length is 3–160 characters.
- Requests reject redirects, have an 8-second timeout, and cap response bodies at 400,000 characters.
- If one provider is unavailable, results from the other can still be returned.
- This is scholarly research, not general web search or unrestricted browsing. The planner must state that scope accurately.

## Reliability and Execution Limits v0.8

The execution engine now applies bounded execution policies:

- Per-task timeout defaults to 12 seconds.
- Per-plan deadline defaults to 45 seconds.
- Timeout values are validated and capped.
- Duplicate dependencies and oversized dependency lists are rejected.
- A failed task returns structured failure information and preserves successful prerequisite results instead of converting every tool failure into an opaque server error.
- Task history records the final action status.
- Timeouts bound the agent's wait, but JavaScript cannot forcibly stop an already-started handler; all registered external tools must continue to enforce their own request timeouts.

## Telegram Interface v0.9

An optional Telegram webhook endpoint is available at /api/telegram/webhook.

- Requires TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, and TELEGRAM_ALLOWED_CHAT_IDS Worker secrets/variables.
- Chat allowlisting is mandatory; an empty allowlist does not create a public bot.
- Validates Telegram's X-Telegram-Bot-Api-Secret-Token header and uses the existing rate limiter.
- Accepts text messages only, with bounded request/message sizes.
- Replies through the fixed api.telegram.org Bot API host; redirects are rejected and the outbound request times out after 8 seconds.
- Configure the Telegram webhook to this Worker route and set the same secret token on Telegram's setWebhook request.
- Telegram credentials and chat IDs are not included in source control. No bot has been created or connected by this code change.

## v1.0 Approval and Resume Workflow

The v1.0 branch adds a persistent, explicit approval lifecycle for tools registered with the approval_required permission.

- Plans pause before a protected handler is called.
- The full bounded plan, completed task IDs, and prior task results are stored in D1.
- GET /api/approvals lists approval records.
- POST /api/approvals/{id}/approve claims a pending approval once, resumes the plan, and does not rerun completed prerequisite tasks.
- POST /api/approvals/{id}/reject rejects a pending approval without running its handler.
- Approval records move through pending, processing, approved, rejected, or failed states; abandoned processing claims can be reclaimed after a five-minute lease.
- Protected actions are not automatically retried after approval, reducing duplicate-side-effect risk.
- All approval endpoints require the existing Bearer API key, rate limiter, D1 binding, and migrations.

### v1.0 setup requirements and current boundaries

- Apply both migrations in order: 0001_initial.sql and 0002_approvals.sql.
- D1 is optional for basic agent requests, but persistent history, memory, and resumable approvals require the AGENT_DB binding.
- Telegram requires a bot token, webhook secret, and explicit allowed chat IDs; it is implemented but not connected.
- The default toolset still contains safe reasoning, calculation, time, Wikipedia, and scholarly research tools. No real-world external-action handler is enabled by default.
- This is v1.0 of the bounded agent foundation, not a claim of unrestricted autonomy. It cannot execute arbitrary code, browse arbitrary URLs, or act on external accounts.
- No D1 database was created, no secrets were configured, no deployment was performed, and main was not modified as part of this work.


## ZERO AGENT v2.0 development track

The v2.0 implementation is deployed from `experiment/phase-1-usability`. Package and Worker API version metadata are `2.0.0`. The four approved migrations have been applied successfully to the production D1 database. The deployment workflow's post-deployment health and readiness checks passed. `main` remains unchanged.

Implemented on the experiment branch:
- Bounded dependency-aware planning and execution using a fixed trusted tool registry.
- Run-scoped Evidence Ledger with deterministic source IDs and bounded records.
- Source citation auditing that rejects unknown IDs and exposes source records; it does not prove that every claim is supported.
- Structured execution-quality metadata and automated/manual evaluation scenarios.
- Publication-year filters for Crossref and Europe PMC.
- One bounded recovery/replanning attempt after partial execution failure, reusing completed task results.
- User-managed persistent goals using the existing D1 memory table.
- First-party workspace panels for chat, history, approvals, goals, and background jobs.
- Durable background jobs with scheduled processing, claim-token fencing, bounded interrupted-job retries, task-wave checkpoints, and resume from saved checkpoints.
- Approval records linked to queued jobs, including follow-on approval handling.
- An approval-gated `save_note` tool: persistent notes are written only after the user explicitly approves the pending action.

See:
- [v2.0 architecture](docs/v2.0-architecture.md)
- [durable jobs and recovery semantics](docs/durable-jobs.md)
- [release-readiness audit](docs/release-readiness.md)

### Verified boundaries and limitations
- Research providers remain English Wikipedia, Crossref, and Europe PMC; this is not unrestricted web search.
- Citation-ID validation does not independently prove factual claims.
- Recovery is limited to one replan attempt.
- Background recovery is at task-wave boundaries. A tool that completes just before a failed checkpoint may run again; exactly-once side effects are not guaranteed.
- The scheduler is configured for one-minute polling and processes at most one job per invocation.
- Running jobs cannot currently be cancelled through the API, and no automatic retention policy is implemented.
- Automated CI uses mocked AI and D1 bindings. Passing CI does not prove live Cloudflare Cron, D1, Workers AI, or production migration behavior.
- The approval-gated note action is tested with a mocked D1 store; live D1 persistence and the complete browser approve/reject/resume flow remain unverified.
- Production D1 migration is complete and schema verification passed. The v2.0 Worker is deployed; the deployment workflow's health and readiness smoke checks passed. Live Cron job execution, Workers AI task execution, and full browser/mobile workflows still need operational verification.
