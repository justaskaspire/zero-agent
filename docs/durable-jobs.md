# ZERO AGENT durable background jobs

Historical design note from `experiment/phase-1-usability`; V3 implementation and acceptance status are tracked in `docs/v3-progress.md` and `docs/v3-acceptance.md`.

## API

All routes require `Authorization: Bearer <AGENT_API_KEY>` and the configured rate limiter.

- `POST /api/jobs` — JSON body `{"message":"..."}`; returns HTTP 202 and a pending job ID.
- `GET /api/jobs` — lists up to 50 recent jobs, including progress, attempt counts, and last error.
- `GET /api/jobs/{id}` — reads one job and its persisted result.
- `DELETE /api/jobs/{id}` — cancels a pending job, or records a cooperative cancellation request for a running job.

Messages are limited to 4,000 characters. The API returns 503 when the D1 binding is unavailable.

## Processing and recovery

The Worker scheduled handler calls `processNextJob`. The cron expression polls once per minute and processes at most one job per scheduled invocation.

D1 claims use unique claim tokens (fencing tokens). Completion and checkpoint updates must match the current token, preventing an expired worker from overwriting a newer attempt. Claims increment `attempt_count`; jobs allow up to `max_attempts` (default 3). Expired jobs at the retry limit are marked failed with a persisted explanation.

The executor writes a checkpoint before starting a plan and after each completed execution wave. A checkpoint stores the validated task plan, completed task IDs, and task results. When a running lease expires, the next attempt resumes from that checkpoint and skips tasks already marked complete. The Jobs panel shows completed/total task progress.

A checkpoint cannot make an external side effect exactly-once: if a tool performs an action and the Worker stops before the checkpoint is durably saved, that tool may run again after recovery. Current registered tools are primarily research/reasoning utilities; this remains an important design constraint for future side-effecting tools.

The job runner uses the same `runAgent` pipeline as synchronous requests. Approval-required outcomes are saved in the approvals table and linked to the originating job. The Jobs panel shows the approval ID; approving or rejecting the request updates the associated job to its final status. If another approval is needed, the job remains `awaiting_approval` and is linked to the next approval. Completed, failed, and approval-required outcomes map to `completed`, `failed`, and `awaiting_approval`.

## Database setup

- `migrations/0003_agent_jobs.sql` creates the original job table.
- `migrations/0004_agent_job_checkpoints.sql` additively adds retry, fencing, completion, and checkpoint columns, plus the optional approval-to-job link.
- `migrations/0005_job_cancellation.sql` adds `cancel_requested_at` for cooperative cancellation of running jobs.

Neither migration has been applied to production as part of this development work. Apply them in order only after separate review and explicit approval.

## Current limitations / verification boundary

- Scheduler polling is one minute; this is not an instant queue.
- One job is processed per scheduled invocation; throughput is intentionally conservative.
- Running-job cancellation is cooperative: an active bounded provider/browser operation may finish before the next durable checkpoint observes the cancellation request.
- There is no automatic retention/cleanup policy yet.
- Recovery resumes at completed task boundaries, not within a running tool call.
- Automatic retries are for interrupted/expired leases. An ordinary failed tool/plan result is saved as failed rather than retried at the whole-job level.
- CI uses mocked D1 and AI bindings. Passing tests do not prove live Cloudflare Cron, D1 migration, or Workers AI behavior.
- Production deployment and D1 migrations require separate explicit approval.
