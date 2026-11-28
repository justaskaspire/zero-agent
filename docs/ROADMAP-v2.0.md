# ZERO AGENT — v2.0 Development Status

This document tracks implemented code on `experiment/phase-1-usability`. A green mocked CI run is not proof of live Workers AI accuracy. Production remains on its previously deployed version until a separate deployment approval is given.

## Version milestones

| Version | Scope | Status |
|---|---|---|
| v1.0 | Authenticated Worker, bounded task planner, trusted tools, approvals, memory/history foundation | Deployed foundation |
| v1.1 | Run-scoped Evidence Ledger, stable source IDs, deduplication, bounded metadata, evidence passed to reasoning | Implemented on experiment branch |
| v1.2 | Exact source-ID citation checks, invalid-ID removal, source appendix, source cards | Implemented on experiment branch |
| v1.3 | Deterministic quality metadata and expanded automated/manual evaluation | Implemented on experiment branch; live factuality not independently measured |
| v1.4 | Publication-year filters for Crossref and Europe PMC | Implemented on experiment branch; general web search is still unavailable |
| v1.5 | One bounded recovery/replan after partial execution failure, reusing completed task results | Implemented on experiment branch |
| v1.6 | User-managed persistent goals using the existing D1 memory table; goal CRUD API | Implemented on experiment branch; requires existing D1 binding and initial memory migration |
| v1.7 | Expandable research source cards, persistent source history, Goals workspace | Implemented on experiment branch |
| v1.8 | Automatic final-reasoning dependencies on research tasks, reserved internal context key, stricter planner/recovery constraints | Implemented on experiment branch |
| v1.9 | Durable background jobs with checkpoints and restart-safe continuation | Not implemented; requires a durable Cloudflare execution primitive and account-level setup |
| v2.0 | Release-grade autonomous platform with validated live performance, durable execution, safe tool orchestration, and operational documentation | Not release-ready yet |

## Current behavior

1. The planner creates a bounded graph of up to six tasks.
2. Trusted tools execute in dependency waves.
3. Research results are normalized into a run-scoped Evidence Ledger (maximum 30 records).
4. The final reasoning task is automatically made dependent on all research tasks in the plan.
5. The answer may cite exact `[ev_...]` IDs. Unknown IDs are removed and reported.
6. A source appendix and structured evidence records are returned to the UI.
7. If a task fails after earlier tasks completed, ZERO AGENT may make one recovery-planning call and execute only newly planned tasks, reusing completed results.
8. User-managed goals are stored as `goal` category records in the existing D1 memory table. The agent may use them as context but never changes them automatically.
9. Run history can preserve the answer, evidence records, citation audit, and quality metadata.

## Important limitations

- Source-ID validation proves only that a cited ID exists in the run's retrieved records. It does not prove the source supports the claim.
- Wikipedia, Crossref, and Europe PMC remain the only research providers. There is no unrestricted browser or general web-search tool.
- The recovery loop is limited to one attempt; it is not open-ended self-improvement.
- Goal records are user-managed context, not a complete project-management engine.
- Requests still execute synchronously. There is no durable queue, background worker, or guaranteed continuation after request termination.
- There is no live-model evaluation report yet. Current automated tests use mocked model responses.
- No production deployment, D1 migration, paid API integration, or new Cloudflare resource creation is authorized by these code changes.

## v2.0 release gates

1. Complete and test a durable background execution design using a confirmed Cloudflare capability and cost model.
2. Add restart-safe checkpoints and explicit resume semantics.
3. Complete live-model evaluations against the manual prompt suite and record model ID, date, outputs, and limitations.
4. Review authentication, rate limits, approvals, tool permissions, prompt-injection boundaries, and data retention.
5. Verify UI behavior on Android and desktop.
6. Run the full test suite and a production-like integration test.
7. Obtain explicit approval before applying any D1 migration or deploying to the existing Worker.

## Branch and deployment policy

- All development in this roadmap stays on `experiment/phase-1-usability`.
- `main` and `feature/autonomous-core` remain untouched.
- The deployment workflow is gated by a commit message marker. No commit in this development work intentionally uses that marker.
- Do not claim v2.0 is released until all release gates are completed and the deployed Worker is verified.
