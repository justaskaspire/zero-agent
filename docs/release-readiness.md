# ZERO AGENT v2.0 release readiness

Status: **v2.0.0 release candidate — user has authorized proceeding toward production deployment; production D1 migration and live validation remain outstanding.**

## Audited source baseline

- Repository: `justaskaspire/zero-agent`
- Branch: `experiment/phase-1-usability`
- Release candidate version: `2.0.0` (package metadata).
- Audited code HEAD: `754808dd3d307f55a2d9e86d1dc8e09f74d1c8bb`
- Exact-code-HEAD GitHub Actions test run: [46154702122](https://github.com/justaskaspire/zero-agent/actions/runs/46154702122) — **success**. All steps passed, including browser JavaScript syntax validation and the full test suite.
- The production deployment workflow is now manual-only, restricted to this branch, and requires the exact confirmation input `YES`; it reruns syntax checks and tests before deploying. It has not been dispatched.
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

The v2 additions are additive and depend on the earlier tables. The remote D1 database was inspected read-only in [run 46154702167](https://github.com/justaskaspire/zero-agent/actions/runs/46154702167). Wrangler reported **all four migrations pending**: `0001_initial.sql`, `0002_approvals.sql`, `0003_agent_jobs.sql`, and `0004_agent_job_checkpoints.sql`. A read-only `sqlite_master` query confirmed that `agent_runs`, `agent_memories`, and `agent_approvals` already exist; `agent_jobs` does not yet exist, and the existing `agent_approvals` definition does not yet contain `job_id`. The schema inspection wrote zero rows and reported `changed_db: false`. No migration was applied. The four migrations are needed to register the existing base schema and add the v2.0 jobs/checkpoint schema. Applying them requires separate explicit user approval. A read-only GitHub Actions workflow is triggered only by a commit containing `[inspect-d1]` on this release branch; it lists remote migration status without applying changes. The migration workflow is separately gated by `[migrate-d1-approved]`, and the deployment workflow by `[deploy-v2.0]`. The migration marker must not be used until the user explicitly approves remote D1 schema changes. Before applying, inspect the remote pending-migration list and confirm the database is the intended `zero-agent-memory` instance.

The migration workflow runs only on this release branch when a commit contains the exact approval marker `[migrate-d1-approved]`. A separate read-only inspection workflow runs on `[inspect-d1]` and does not apply migrations. The deployment workflow runs only on `[deploy-v2.0]` and reruns syntax checks and tests before deployment.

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
| Exact-HEAD automated CI | PASS | Run `46154527396` succeeded on `a97831f1f1b6c9b76f9f4bec49916805ce1d5435`, including `node --check public/app.js` and `npm test` |
| Browser JS syntax check | PASS | `node --check public/app.js` passed in exact-HEAD run `46154527396` |
| Migration SQL review | PASS | Reviewed all four migrations; read-only remote inspection confirms all four pending and the existing base tables match the pre-v2 schema |
| Live D1 CRUD and job lifecycle | NOT VERIFIED | Controlled test against the intended D1 database |
| Live Cron scheduling and lease recovery | NOT VERIFIED | Observe a queued job execute and recover after an interrupted lease |
| Live Workers AI execution | NOT VERIFIED | Controlled request using the configured model |
| Approval-gated tool | PARTIAL PASS | Mocked tool-level and executor-level tests confirm pause/no-write and approved resume/write; mocked API routes cover list, reject, approve, resume, and duplicate-action protection; live API/browser flow remains unverified |
| Live approval API/browser flow | NOT VERIFIED | Exercise approve, reject, and resume against a test D1 database |
| Browser/mobile smoke test | NOT VERIFIED | Test the actual deployed candidate in a browser |
| Retention and operational monitoring | OPEN | Decide retention policy and operational alerting |
| Version metadata / release tag | DEFERRED | Set consistent v2.0.0 version metadata at release-candidate cut |
| Production D1 migrations | BLOCKED | All four migrations are pending on remote D1; applying them requires separate explicit user approval |
| Production deployment | AUTHORIZED, NOT RUN | User has authorized proceeding toward deployment; release gates and D1 migration remain outstanding |

## Safe release sequence

1. Remote read-only inspection confirms all four migrations are pending. The base tables exist, but the v2.0 `agent_jobs` table and `agent_approvals.job_id` column do not.
2. Obtain explicit approval before applying the four migrations in order. The existing base tables are retained by the `IF NOT EXISTS` statements; the later migrations add the missing jobs schema.
3. Verify live D1 CRUD, approval resume, Cron scheduling, Workers AI execution, and browser behavior.
4. Confirm the exact release commit and rerun CI on that commit.
5. Cut the v2.0.0 release tag only after all live gates pass.
6. Deploy from `experiment/phase-1-usability` using the production workflow, which requires the explicit `[deploy-v2.0]` commit marker on the release branch and reruns syntax checks and tests.

## Explicitly not done

- No production deployment has been run.
- No remote D1 migration has been applied.
- No change to `main`.
- No claim of live Cloudflare verification.
