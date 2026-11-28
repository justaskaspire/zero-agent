# ZERO AGENT durable background jobs

Status: experimental on `experiment/phase-1-usability`. This document describes the current implementation; it is not a production-readiness claim.

## API

All routes require the configured `Authorization: Bearer <AGENT_API_KEY>` header and the configured rate limiter.

- `POST /api/jobs` — JSON body `{"message":"..."}`; returns HTTP 202 and a pending job ID.
- `GET /api/jobs` — lists up to 50 recent jobs, including attempt counts and last error.
- `GET /api/jobs/{id}` — reads one job and its persisted result.
- `DELETE /api/jobs/{id}` — cancels a pending job. A running job cannot be cancelled by this endpoint.

A queued message is limited to 4,000 characters. The API returns 503 when the D1 binding is unavailable.

## Processing and reliability

The Worker scheduled handler calls `processNextJob`. The cron expression polls once per minute and processes at most one job per scheduled invocation.

D1 claims use a unique claim token (a fencing token). Completion updates must match the current token, so an expired worker cannot overwrite the result of a newer attempt. Claims increment `attempt_count`; jobs allow up to `max_attempts` (default 3). Expired jobs at the retry limit are marked failed with a persisted explanation.

The job runner calls the same `runAgent` pipeline used by synchronous requests. Completed, failed, and approval-required outcomes are persisted as `completed`, `failed`, and `awaiting_approval` respectively. Approval metadata is retained in the saved result.

## Database setup

Migration `migrations/0003_agent_jobs.sql` creates the `agent_jobs` table and indexes, including retry and fencing metadata. It has **not** been applied to production as part of this development work. Do not enable production background jobs until the migration has been separately reviewed and explicitly approved.

## Current limitations / verification boundary

- The scheduler polls at one-minute intervals; this is not an instant queue.
- One job is processed per scheduled invocation; throughput is intentionally conservative.
- Job cancellation is available only while status is `pending`.
- There is no automatic retention/cleanup policy yet.
- A reclaimed job restarts the full agent run. There is no task-by-task checkpointing, so work completed before interruption may be repeated.
- A job that returns an ordinary agent failure is marked failed; automatic retry is for interrupted/expired leases, not every model/tool failure.
- CI uses mocked D1 and AI bindings. Passing tests do not prove live Cloudflare Cron, D1 migration, or Workers AI behavior.
- Production deployment and the D1 migration require separate explicit approval.
