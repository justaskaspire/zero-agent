# ZERO AGENT v2.0 release readiness

Status: **release preparation only — not approved for production release**.

## Audited source baseline

- Repository: `justaskaspire/zero-agent`
- Branch: `experiment/phase-1-usability`
- Audited code HEAD: `cff740f6793d7cac8cd774056837da6361c6f60c`
- Exact-code-HEAD GitHub Actions test run: [46154348479](https://github.com/justaskaspire/zero-agent/actions/runs/46154348479) — **success**. All steps passed, including browser JavaScript syntax validation and the full test suite.
- The paired production-deployment workflow run [46154348450](https://github.com/justaskaspire/zero-agent/actions/runs/46154348450) was **skipped**, as expected because the commit did not carry the deployment trigger.
- `main` and the deployed Worker were not changed by this audit.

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

The v2 additions are additive and depend on the earlier tables. The remote D1 migration history has **not** been inspected, and no migration has been applied during this audit. Before applying, inspect the remote pending-migration list and confirm the database is the intended `zero-agent-memory` instance.

The migration workflow was corrected to check out the selected dispatch branch and to run only when dispatching from `experiment/phase-1-usability` with the exact input `YES`. This change does not execute the workflow or apply migrations.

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
| Exact-HEAD automated CI | PASS | Run `46154348479` succeeded on `cff740f6793d7cac8cd774056837da6361c6f60c`, including `node --check public/app.js` and `npm test` |
| Browser JS syntax check | PASS | `node --check public/app.js` passed in exact-HEAD run `46154348479` |
| Migration SQL review | Reviewed | Remote migration history and pending list still need inspection |
| Live D1 CRUD and job lifecycle | NOT VERIFIED | Controlled test against the intended D1 database |
| Live Cron scheduling and lease recovery | NOT VERIFIED | Observe a queued job execute and recover after an interrupted lease |
| Live Workers AI execution | NOT VERIFIED | Controlled request using the configured model |
| Approval-gated tool | PARTIAL PASS | Mocked tool-level and executor-level tests confirm pause/no-write and approved resume/write; mocked API routes cover list, reject, approve, resume, and duplicate-action protection; live API/browser flow remains unverified |
| Live approval API/browser flow | NOT VERIFIED | Exercise approve, reject, and resume against a test D1 database |
| Browser/mobile smoke test | NOT VERIFIED | Test the actual deployed candidate in a browser |
| Retention and operational monitoring | OPEN | Decide retention policy and operational alerting |
| Version metadata / release tag | DEFERRED | Set consistent v2.0.0 version metadata at release-candidate cut |
| Production D1 migrations | NOT APPROVED | Requires explicit user approval |
| Production deployment | NOT APPROVED | Requires explicit user approval |

## Safe release sequence

1. Complete the remaining release gates above.
2. Confirm the exact release commit and rerun CI on that commit.
3. Inspect the remote D1 migration history; apply migrations in order only after explicit approval.
4. Verify live D1, Cron, Workers AI, and browser behavior in a controlled environment.
5. Cut consistent v2.0.0 release metadata/tag only after the candidate passes.
6. Obtain separate explicit approval before production deployment.

## Explicitly not done

- No production deployment.
- No remote D1 migration.
- No change to `main`.
- No claim of live Cloudflare verification.
