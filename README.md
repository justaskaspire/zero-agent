## ZERO AGENT v2.0 development track

The v2.0 implementation milestone is complete on `experiment/phase-1-usability`. It is not yet a production release. The deployed Worker and `main` remain unchanged unless separately approved.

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
- The current default tool registry contains no `approval_required` tool, so the approval workflow infrastructure has no active default-tool path until a trusted protected tool is added.
- No production D1 migration or v2.0 deployment is included in this development milestone.

