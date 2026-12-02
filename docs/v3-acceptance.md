# ZERO AGENT V3.0 acceptance gates

V3.0 is not releasable until every required gate below is verified. Unit tests alone do not establish live provider capability.

## Current live infrastructure blockers — 2026-12-02

- [ ] Cloudflare Access is not enabled for the connected account (Access applications API returned `access.api.error.not_enabled`). Production private-access checks cannot pass yet.
- [ ] The production `zero-agent` Worker has no `EGRESS` VPC binding.
- [ ] The account Gateway rules API returned no configured traffic rules. A VPC binding alone is not an IP-level SSRF guarantee; the required Gateway policy and live adversarial tests are still absent.
- [x] Production D1 schema was inspected read-only: the four agent tables and migrations `0001`–`0005` exist, including cooperative job cancellation.
- [x] Latest branch CI run `46807767240` passed the full `npm test` suite and frontend JavaScript syntax/config validation on the current branch head. This is code-level verification only, not live deployment acceptance.

## 1. Core task execution
- [ ] User goal becomes a valid bounded task graph.
- [ ] Dependencies, parallel waves, checkpoints and resume behavior are tested.
- [ ] Failed tasks preserve completed results and recover without repeating unsafe side effects.
- [ ] Completion evaluator adds targeted follow-up work only when useful and respects global task/time budgets.
- [ ] No infinite loop; every stop state explains what remains.

## 2. Web research
- [ ] General search, Wikipedia, scholarly research and original-page fetching remain disabled unless both the EGRESS binding and an explicit operator attestation of tested Gateway IP-deny policies are present. DuckDuckGo Lite may bot-check; the restricted English-Wikipedia fallback is not general-web coverage.
- [x] Search results are bounded, parsed, deduplicated and source-attributed; discovery snippets are not accepted as claim evidence.
- [x] Provider bot-check/rate-limit/unavailable states are surfaced without presenting empty results as successful research.
- [x] Relevant sources returned by discovery can be opened and inspected through the guarded browser in the isolated preview; broad live multi-site acceptance remains outstanding.

## 3. Browser execution
- [x] Browser Run binding is configured and tested in the isolated target-account preview Worker.
- [x] Static hostnames are validated; otherwise per-run hostnames are derived only from prerequisite research results/evidence.
- [x] Navigation, visible-link clicking, scrolling and extraction are tested against a controlled live website in the isolated preview.
- [x] Private/local destinations, IP literals, unsafe schemes, credentials and custom ports are blocked by URL validation tests.
- [x] Requests outside the task-scoped hostname set are blocked in route-handler tests.
- [x] Page content and screenshot text are treated as untrusted data in planner/reasoner/evidence-review prompts; prompt-injection boundary regressions pass.
- [x] Browser sessions close on success and failure in tests and the live preview; timeout cleanup is covered by cancellation tests.
- [x] Browser Run capacity is checked before acquisition; short rate-limit windows receive at most one bounded retry and persistent 429/quota failures are reported honestly.
- [x] Arbitrary JavaScript execution, form submission, publishing and payment controls are not exposed; common destructive/account-changing links are blocked by a heuristic guard.
- [ ] A complete per-action approval design is still required before supporting consequential browser actions; heuristic link filtering is not a guarantee against side effects.
- [ ] **Release blocker — DNS rebinding:** hostname allowlists and browser request routing do not prove that the resolved destination IP is public or pinned at connection time. No IP-level egress enforcement has been verified. A public allowlisted hostname that resolves or re-resolves to a private/reserved address may bypass hostname-only checks. Do not claim SSRF-proof browsing; production release remains blocked until a verified IP-aware egress control exists or the browser capability is disabled.

## 4. Visual inspection
- [ ] Screenshot/image inspection is tested with known chart, diagram, text and UI fixtures.
- [ ] Page image metadata is extracted only from URLs permitted by the task-scoped host policy.
- [ ] OCR/visual uncertainty is reported and important claims are cross-checked.
- [x] Visual inspection works with the configured Workers AI vision model in the isolated preview; account capacity is checked before acquisition.

### Explicitly deferred beyond V3.0
User-uploaded PDF, DOCX, XLSX, PPTX parsing and scanned-document OCR are not required for the stated V3.0 goal of web research, guarded browser execution and webpage visual inspection. They remain deferred until a bounded client-side extraction path or separately approved compute path is implemented and tested. Do not advertise document-upload support before then.

## 5. Evidence and citations
- [x] Every source record has a stable source ID, title, URL/provider and normalized retrieval timestamp where supplied by its source tool.
- [x] Citations only reference original-page source IDs in the run evidence ledger; discovery-only and excerptless IDs are removed.
- [x] A supported claim requires excerpt-backed original-page evidence.
- [ ] Contradictory, weak, missing and outdated evidence is surfaced.
- [x] Source diversity is reported using original URL/hostname counts with an explicit warning that hostname diversity does not prove independent ownership or reporting.
- [x] The Android result summary surfaces an explicit warning when the model-assisted review marks claims as contradicted.
- [x] Model-assisted assessment is labelled as an aid, not proof.
- [ ] Unsupported claims are not presented as verified facts.
- [ ] Substantive factual research uses at least two independent original sources when feasible; source conflicts and single-source limitations are made explicit.

## 6. Memory and durable work
- [ ] Only user-approved memory is stored.
- [ ] Retrieval is relevant to the current task and memory content is never treated as instructions.
- [ ] D1 history, jobs, approvals and checkpoints survive Worker restarts.
- [x] Retry/claim behavior is fenced and idempotent where implemented; approved `save_note` uses a deterministic approval/task idempotency key and conflict-ignore write, with regression coverage. This guarantee does not extend to future side-effect tools. External side effects are never described as exactly-once without proof.
- [x] Pending-job cancellation and cooperative running-job cancellation are implemented with regression tests. A running task observes cancellation at its next durable checkpoint; an already-running bounded provider/browser operation may finish first. This is not hard interruption. No automatic retention/cleanup policy is enabled.
- [ ] Workflows are adopted only if they improve reliability within the user's cost constraints.

## 7. Android-only workspace
- [ ] Android phones are the only supported client target; PC/desktop support is out of scope.
- [ ] Portrait and landscape layouts remain usable at narrow phone widths (including 360 CSS px).
- [ ] Navigation, approval controls and primary actions are touch-friendly (target size at least 44 CSS px where practical).
- [ ] Soft keyboard does not hide the message composer or the active input.
- [ ] Safe-area insets, browser viewport changes, refresh and temporary network loss are handled without losing the current visible state.
- [x] First-party workspace HTML applies restrictive CSP and browser security headers; a Worker regression test verifies the policy and response preservation.
- [ ] Chat, history, Research Library, goals, jobs and approvals work on Android.
- [ ] Evidence source cards expose readable excerpts and safe external links.
- [ ] Browser activity and screenshot observations are visible where supported.
- [ ] Errors, pending approvals, partial completion and quota failures are understandable.

## 8. Security and release
- [ ] Auth and rate limits are tested on every protected endpoint.
- [ ] CORS, SSRF, prompt injection, secrets and resource budgets are reviewed.
- [ ] No unresolved critical/high severity issues.
- [ ] Full automated tests and browser JavaScript syntax checks pass on the release commit.
- [ ] Controlled live integration tests pass for each configured provider.
- [ ] Production D1 migration status is inspected read-only; migrations run only if required.
- [ ] The readiness endpoint performs a read-only D1 probe and reports persistence unavailable if it fails.
- [ ] Release version/docs match the actual release.
- [ ] Deployment workflow verifies V3.0 health and readiness after deployment.

## Current release status

**NOT READY — controlled test deployment only.** A V3.0.0 test build was deployed to the production Worker on 2026-11-30 (deployment commit `745d959f2e3b21425f4aaf557e4785ffddbff18b`; Actions run `46371185165`). This was not a stable release, and no release tag was created. The recorded post-deploy checks reported `/health` version `3.0.0`, `/ready` ready with persistence true, browser false and research egress false, and unauthenticated `POST /api/agent` returning HTTP 401. The deployment record also says Cloudflare Access service-token secrets were absent, so URL-level Access protection was not verified; the static UI and health/readiness metadata remained publicly reachable. Production D1 migration status has since been inspected read-only: migrations `0001` through `0005` are recorded and `agent_jobs.cancel_requested_at` exists. The controlled deployment does not establish that the current V3 development branch head is identical to the deployed commit. Historical isolated-preview runs verified bounded Browser Run navigation and screenshot vision, but those tests do not mean browser or external research is enabled in the production test build. Current open gates include DNS-rebinding/private-address egress protection, Cloudflare Access, live D1/Cron and durable-job checks, physical Android acceptance, broader research/citation quality, visual fixtures, and complex-task end-to-end acceptance.


### Latest exact-head CI evidence — 2026-11-29

- [x] GitHub Actions run [46255111993](https://github.com/justaskaspire/zero-agent/actions/runs/46255111993) passed on exact head `4142640f4228f75e2e9a3ac27e8e081bc748be4c`, including the full Node test suite, browser-app syntax validation, and isolated-preview Wrangler configuration validation.
- [ ] Live D1/Cron interruption-and-resume, approval idempotency, running-job cancellation, and retention/cleanup remain unverified or unimplemented.


### Approval idempotency hardening — 2026-11-29

- [x] Approved `save_note` writes use a stable approval/task idempotency key and a deterministic D1 primary key with conflict-ignore semantics; replay cannot create a duplicate note row.
- [x] Approval completion is fenced by both the current claim timestamp and its bounded lease window.
- [x] GitHub Actions run [46255703046](https://github.com/justaskaspire/zero-agent/actions/runs/46255703046) passed on code commit `7b2af047f3c0dbb63c78d27ea68c296b470ead13`, including the full test suite, browser-app syntax, and preview Wrangler configuration.
- [ ] Live D1/Cron interruption-and-resume still required. This narrow idempotency guarantee must not be generalized to future side-effect tools without their own idempotency design.


### Search degradation update — 2026-11-29

- [x] General-provider failure, bot-check, or empty-result response triggers a bounded English-Wikipedia API fallback.
- [x] Fallback source is explicitly labelled restricted and discovery-only; it is not represented as a second general web search provider.
- [x] Cancellation prevents starting the fallback after the task has been aborted.
- [ ] Independent general-web provider fallback and repeated live availability tests remain outstanding. No paid provider or key has been added.


### Browser security audit — 2026-11-29

- [x] Reviewed URL parsing, scheme/credential/port checks, hostname validation, static and research-derived allowlists, redirect destination validation, subresource request filtering, session isolation, and cleanup paths for the open, visual-inspection, and bounded-task tools.
- [x] Regression tests cover private/local names, IPv4 and IPv6 literals, alternate numeric IPv4 encodings, credentials, unsupported schemes, non-default ports, trailing-dot/suffix bypasses, and allowlist enforcement.
- [ ] **Not proven:** DNS resolution safety, DNS rebinding resistance, destination-IP pinning, and provider-side rejection of private/reserved IP destinations. Cloudflare Browser Run hostname guardrails are not evidence of IP-level enforcement.
- [ ] Therefore Stage 2 is **partially complete, not release-cleared**. Do not deploy an unrestricted browser capability to production until the IP-level egress gap is closed or browsing is disabled.


### Cloudflare egress feasibility decision — 2026-11-30

Official Cloudflare documentation was rechecked before selecting an implementation:

- Browser Run guardrails restrict HTTP/HTTPS requests by hostname. The documented policy does not establish destination-IP validation, DNS-rebinding resistance, or connection-time IP pinning.
- Browser Run `outboundByHost` is not a universal proxy: it applies only to explicitly mapped hostnames, supports HTTP requests only, and HTTPS requests use the browser's normal network path. Other hostnames also use the normal path. Guardrails do not apply to mapped requests or to fetches performed by the outbound Worker itself.
- Workers TCP sockets expose `connect({ hostname, port }, { secureTransport })`. The published API describes hostname-based connection and TLS modes, but does not document a supported way to resolve A/AAAA records, validate and pin a selected IP, then perform TLS using that pinned IP while independently setting and verifying the original hostname as SNI/certificate identity.
- Browser Run's documented launch options include guardrails and per-host outbound routing; no general browser HTTP/HTTPS proxy option is documented.

Decision:
- [x] Cloudflare Browser Run guardrails alone are insufficient as the SSRF boundary.
- [x] `outboundByHost` alone is insufficient because it cannot intercept all HTTPS and unmapped traffic.
- [x] A DNS preflight followed by ordinary `fetch(hostname)` is not accepted as IP pinning because the later connection may resolve independently.
- [ ] No Cloudflare-only, end-to-end IP-pinned egress design has been verified for all Browser Run traffic.
- [ ] Do not implement a speculative socket gateway or claim it is secure without proving DNS resolution, IP pinning, TLS hostname verification, redirects, and complete browser traffic coverage.
- [ ] Production browser execution remains blocked until a verified universal egress boundary exists. Otherwise the only safe fallback is to disable external Browser Run traffic, which would remove a core V3 capability and is not considered functional V3 acceptance.

The next viable architecture is a dedicated egress proxy/browser environment with enforceable network-level egress policy, provided its cost and hosting are acceptable. No paid service has been selected or provisioned.

Official references:
- Cloudflare Browser Run guardrails: https://developers.cloudflare.com/browser-run/features/guardrails/
- Cloudflare Browser Run outbound Workers: https://developers.cloudflare.com/browser-run/features/outbound-workers/
- Cloudflare Browser binding API: https://developers.cloudflare.com/browser-run/reference/browser-binding-api/
- Cloudflare Workers TCP sockets: https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/


### Live account checks — 2026-12-02

- [x] Read-only Cloudflare D1 inspection confirmed the four expected application tables, migrations `0001` through `0005`, and the `cancel_requested_at` column. No D1 rows or schema were changed during inspection.
- [ ] Cloudflare Access is not enabled in the account; the Access API returned `access.api.error.not_enabled`. Enable Access and configure an application for the production Worker before deployment.
- [ ] The account Gateway rules list is empty. No destination-IP deny policy was found. Do not enable outbound research or browser capabilities until the VPC/Gateway policy is configured and adversarially tested.
- [x] Production deployment workflow now requires Access service-token secrets, tests URL-level Access enforcement before/after deployment, checks application Bearer authentication separately, and verifies the production D1 cancellation column read-only.
- [ ] The deployment workflow's new external gates have not yet been run against live GitHub Actions secrets. A green code CI run does not prove those account settings or secrets exist.


### Gateway policy fail-closed gate — 2026-12-02

- [x] Runtime research tools now require both the Workers VPC `EGRESS` binding and `RESEARCH_EGRESS_POLICY_VERIFIED="true"`; a binding by itself cannot activate outbound research.
- [x] The public-search fetch helper no longer defaults to global `fetch()`; direct fetch is available only when a test explicitly injects a fetch implementation.
- [x] Readiness distinguishes the binding, operator attestation, and policy verification; it never claims the Worker has independently verified Cloudflare account policy.
- [ ] Account-level Gateway policies are still absent in the inspected account. Do not set the attestation variable or enable research until reviewed policies and live adversarial tests pass.


### Task-scoped original-page extraction — 2026-12-02

- [x] Added `web_fetch` for bounded static HTML/plain-text extraction of exact HTTPS URLs returned by prerequisite research tasks.
- [x] Redirects, arbitrary URLs, credentials, IP literals, custom ports, non-text types, scripts, subresources, and oversized responses are rejected or not executed.
- [x] Original-page excerpts are added to the evidence ledger and can be cited after evidence verification.
- [ ] Live provider and Gateway policy tests remain blocked until account-level Gateway configuration and the operator attestation are complete. This is not a JavaScript browser or screenshot capability.
