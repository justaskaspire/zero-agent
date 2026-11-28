# ZERO AGENT v2.0 release readiness

Status: **DEPLOYED — ZERO AGENT v2.0.0 is live on the production Cloudflare Worker. All four D1 migrations were applied and verified. Deployment workflow and post-deployment health/readiness smoke checks passed.**

## Audited source baseline

- Repository: `justaskaspire/zero-agent`
- Branch: `experiment/phase-1-usability`
- Release candidate version: `2.0.0` (package metadata).
- Release candidate branch: `experiment/phase-1-usability`.
- Automated test run for the migration commit: [46154898346](https://github.com/justaskaspire/zero-agent/actions/runs/46154898346) — **success**, including browser JavaScript syntax validation and the full test suite.
- Approved migration workflow: [46154898350](https://github.com/justaskaspire/zero-agent/actions/runs/46154898350) — **success**.
- Production deployment run [46155135922](https://github.com/justaskaspire/zero-agent/actions/runs/46155135922) — **success** on commit `cc00c5dc5a6a6daed56bb72f6cd37f00e1f86cdc`. It reran syntax checks and tests, confirmed the previous Worker was ready, deployed v2.0, and verified the deployed v2.0 health and readiness endpoints.
- The production Worker now runs v2.0.0. `main` remains unchanged.

## Audit results

### Code and security review

- API routes inspected for Bearer-key checks, rate-limiter checks, request validation, and D1 binding checks.
- Tool execution remains behind a fixed trusted registry; model output cannot register handlers.
- Job claim and checkpoint writes are fenced with a claim token.
- Approval completion is fenced against the claim timestamp; a stale approval worker cannot finalize an approval reclaimed by a newer worker. The failure path also avoids marking the associated background job failed when that worker no longer owns the approval.
- Checkpoint recovery skips tasks already marked completed.
- The implementation explicitly does **not** promise exactly-once execution across the side-effect/checkpoint crash window.
- CORS currently allows all origins, while API routes require a Bearer key. Reassess this if the application becomes multi-user or embeds credentials in browser cookies.
- Rate-limit keys are fixed per endpoint rather than per authenticated user. This is consistent with the current single-shared-key model, but should be revisited before multi-user support.
- There is no per-user ownership model for jobs, goals, memories, or approvals. Treat the current deployment as a single-operator service.

### Database migration review

Reviewed in order:
1. `0001_initial.sql` — creates `agent_runs` and `agent_memories`.
2. `0002_approvals.sql` — creates `agent_approvals`.
3. `0003_agent_jobs.sql` — creates `agent_jobs` and its indexes.
4. `0004_agent_job_checkpoints.sql` — adds retry/checkpoint columns to `agent_jobs` and `job_id` to `agent_approvals`.

The v2 additions are additive and depend on the earlier tables. The remote D1 database was first inspected read-only in [run 46154702167](https://github.com/justaskaspire/zero-agent/actions/runs/46154702167). It showed the three existing base tables and the missing jobs/checkpoint additions. After the user's explicit approval, migration workflow [46154898350](https://github.com/justaskaspire/zero-agent/actions/runs/46154898350) applied all four migrations successfully and then verified migration history, the `agent_jobs`/`agent_approvals` table definitions, and their columns. The workflow completed successfully. The existing base tables were preserved and the v2.0 jobs/checkpoint schema was added.

The migration workflow runs only on this release branch when a commit contains the exact approval marker `[migrate-d1-approved]`. A separate read-only inspection workflow runs on `[inspect-d1]`. The deployment workflow runs only on `[deploy-v2.0]`, reruns syntax checks and tests, verifies the existing Worker is ready, deploys, and verifies v2.0 health/readiness responses.

### Background jobs and recovery

- Reviewed the queue, claim, lease, retry-exhaustion, checkpoint, resume, and finish SQL paths.
- The scheduler is configured for once-per-minute polling and processes at most one job per invocation.
- Interrupted jobs can be reclaimed up to the configured attempt limit (default 3).
- Checkpoints are saved before execution and after completed waves.
- Ordinary failed task/plan results are persisted as failed; whole-job retries are for interrupted/expired leases.
- Running-job cancellation and automatic retention/cleanup are not implemented.
- CI uses mocked D1. Live concurrency, lease timing, cron delivery, and remote SQL behavior remain unverified.

### Approval workflow

- Reviewed approval creation, single-claim processing, rejection, resume, and background-job status synchronization.
- Added regression coverage for approval claim fencing: after a stale claim is reclaimed, the older worker cannot finish the approval.
- Background jobs entering `awaiting_approval` now keep `completed_at` null; completion time is reserved for terminal outcomes.
- Migration `0004` is required because approval inserts now include `job_id`.
- Added a default `save_note` tool with `approval_required` permission. It accepts only a JSON object containing a note body, validates the body length, and writes to D1 only when the execution resumes with the user's approval.
- Added automated tests verifying the tool pauses without writing, then persists only when invoked with explicit approval, and that `executePlan` returns an approval-required pause before resuming the protected task only when its task ID is explicitly approved. These tests use mocked D1.
- Added a mocked-D1 test that verifies an `awaiting_approval` job has no `completed_at` timestamp.
- Added authenticated API-route tests for listing approvals, rejecting a pending approval, and returning `409` for repeated rejection. Added a mocked-D1 HTTP approve/resume test confirming the protected note is persisted after approval and repeated approval returns `409` without a second write. These are mocked-D1 tests, not live database verification.
- **Still unverified:** full API/browser approve, reject, and resume flow against live D1; CI mocks the database and AI.

### User interface

- Inspected chat, history, approvals, goals, jobs, and source-card rendering paths.
- Added `node --check public/app.js` to CI so the browser application receives a syntax check.
- A real browser/device smoke test has not been performed. Visual layout, mobile behavior, accessibility, and live API interactions remain unverified.

## Remaining release gates

| Gate | Status | Required evidence |
|---|---|---|
| Automated CI | PASS | Run `46154898346` succeeded on the approved migration commit, including `node --check public/app.js` and `npm test` |
| Browser JS syntax check | PASS | `node --check public/app.js` passed in CI run `46154898346` |
| Migration SQL review | PASS | Reviewed all four migrations; post-migration verification confirms the expected v2.0 schema |
| D1 migrations and schema | PASS | All four migrations applied and post-migration schema checks passed in run `46154898350` |
| Live Cron scheduling and lease recovery | NOT VERIFIED | Observe a queued job execute and recover after an interrupted lease |
| Live Workers AI execution | NOT VERIFIED | Controlled request using the configured model |
| Approval-gated tool | PARTIAL PASS | Mocked tool-level and executor-level tests confirm pause/no-write and approved resume/write; mocked API routes cover list, reject, approve, resume, and duplicate-action protection; live API/browser flow remains unverified |
| Live approval API/browser flow | NOT VERIFIED | Exercise approve, reject, and resume against a test D1 database |
| Browser/mobile smoke test | NOT VERIFIED | Test the actual deployed candidate in a browser |
| Retention and operational monitoring | OPEN | Decide retention policy and operational alerting |
| Version metadata | PASS | `package.json` and Worker health/readiness API version strings set to `2.0.0` |
| Git release tag | DEFERRED | Create after successful production smoke checks |
| Production D1 migrations | PASS | All four migrations applied and schema verification passed in run `46154898350` |
| Production deployment | PASS | Deployment run `46155135922` succeeded on `cc00c5dc5a6a6daed56bb72f6cd37f00e1f86cdc`; preflight, deployment, `/health` version check, and `/ready` check all passed |

## Safe release sequence

1. All four approved D1 migrations were applied and verified successfully.
2. Production deployment completed successfully in run `46155135922`.
3. Post-deployment `/health` and `/ready` checks confirmed version `2.0.0` and readiness.
4. Continue controlled live checks for D1-backed API operations, Workers AI task execution, Cron scheduling, approvals, and browser/mobile behavior.

## Explicitly not done

- Production deployment completed successfully through the approved v2.0 deployment workflow.
- All four remote D1 migrations have been applied and verified.
- Post-deployment health and readiness checks passed.
- No change to `main`.
- No claim of live Cloudflare verification.
