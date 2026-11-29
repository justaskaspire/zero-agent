# ZERO AGENT V3.0 acceptance gates

V3.0 is not releasable until every required gate below is either verified or explicitly documented as unavailable. Unit tests alone do not establish live provider capability.

## 1. Core task execution
- [ ] User goal becomes a valid bounded task graph.
- [ ] Dependencies, parallel waves, checkpoints and resume behavior are tested.
- [ ] Failed tasks preserve completed results and recover without repeating unsafe side effects.
- [ ] Completion evaluator can add targeted follow-up work and respects the global task/time budget.
- [ ] No infinite loop; every stop state explains what remains.

## 2. Web research
- [ ] General web search works with a configured provider key.
- [ ] Search results are normalized, bounded, deduplicated and source-attributed.
- [ ] Search provider failure is reported honestly; existing research tools remain usable.
- [ ] Relevant sources can be opened and inspected through the guarded browser.

## 3. Browser execution
- [ ] Browser Run binding is configured.
- [ ] Explicit hostname allowlist is configured and tested.
- [ ] Navigation, redirects, links, scrolling and extraction are tested against a controlled website.
- [ ] Off-allowlist hosts, private/local destinations, IP literals, unsafe schemes and custom ports are blocked.
- [ ] Page content is treated as untrusted data and cannot change tool policy.
- [ ] Browser sessions close on success, failure and timeout.
- [ ] No arbitrary JavaScript execution, form submission, publishing, payment or destructive clicks without an explicit approval design.

## 4. Visual and document intelligence
- [ ] Screenshot/image inspection is tested with known chart, diagram, text and UI fixtures.
- [ ] OCR/visual uncertainty is reported.
- [ ] Document ingestion has strict MIME, size, page-count and parser limits.
- [ ] Extracted text includes page/section locators.
- [ ] Scanned PDFs and image-heavy pages have a documented OCR/rendering path.
- [ ] If the Free Worker CPU limit makes server-side parsing unreliable, use client-side extraction or a separately approved compute path; do not silently enable paid infrastructure.

## 5. Evidence and citations
- [ ] Every source record has a stable source ID, title, URL/provider and retrieval metadata where available.
- [ ] Citations only reference source IDs in the run evidence ledger.
- [ ] A supported claim requires excerpt-backed evidence.
- [ ] Contradictory, weak, missing and outdated evidence is surfaced.
- [ ] Model-assisted assessment is labelled as an aid, not proof.
- [ ] Unsupported claims are not presented as verified facts.

## 6. Memory and durable work
- [ ] Only user-approved memory is stored.
- [ ] Retrieval is relevant to the current task and memory content is never treated as instructions.
- [ ] D1 history, jobs, approvals and checkpoints survive Worker restarts.
- [ ] Retry/claim behavior is idempotent where possible and external side effects are never described as exactly-once without proof.
- [ ] Cancellation and retention behavior is documented and tested.
- [ ] Workflows are adopted only if they improve reliability within the user's cost constraints.

## 7. Workspace
- [ ] Chat, history, Research Library, goals, jobs and approvals work on Android and desktop.
- [ ] Evidence source cards expose readable excerpts and safe external links.
- [ ] Browser activity and document artifacts are visible where supported.
- [ ] Errors, pending approvals, partial completion and quota failures are understandable.

## 8. Security and release
- [ ] Auth and rate limits are tested on every protected endpoint.
- [ ] CORS, SSRF, prompt injection, upload parsing, secrets, and resource budgets are reviewed.
- [ ] No unresolved critical/high severity issues.
- [ ] Full automated tests and browser JavaScript syntax checks pass on the release commit.
- [ ] Controlled live integration tests pass for each configured provider.
- [ ] Production D1 migration and deployment steps are reviewed separately.
- [ ] Release version/docs match the actual release.
- [ ] Production deployment is not performed as part of a development-only checkpoint.

## Current release status

**NOT READY.** Several foundational capabilities exist, but document ingestion, full browser interaction verification, provider credential configuration, broader security testing, workspace completion, and end-to-end acceptance remain open.
