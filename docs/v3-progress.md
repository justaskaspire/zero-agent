# ZERO AGENT V3 development progress

Last updated: 2026-12-02

## Branch and release boundary

- Repository: `justaskaspire/zero-agent`
- Development branch: `feature/v3-autonomous-research`
- Development head is tracked by the branch ref; check the GitHub branch for the exact current SHA.
- PR #1 was merged into `experiment/phase-1-usability` on 2026-11-30 (merge commit `d53376181400e5fc5396a9f61dd41b6dbeaf0fd1`).
- `main` remains unchanged. A controlled V3.0.0 test build was deployed to the production Worker; this does not mean V3 is released or feature-complete.
- The user explicitly authorized a controlled V3.0.0 production test deployment. It is deployed; this is not a claim that all V3 features are complete.

## Implementation status

| Area | Implemented | Still required |
|---|---|---|
| Security foundation | API key checks, rate limiting, bounded inputs, no wildcard CORS grant, fixed trusted tool registry | Endpoint-by-endpoint review, live auth/rate-limit tests, DNS-boundary verification, retention policy |
| Web research | Wikipedia, Crossref, Europe PMC, optional Tavily adapter, normalized records and evidence integration | Configure/test Tavily in Cloudflare; provider outage and quota tests |
| Browser | One-page inspection, bounded five-step navigate/click/scroll/extract task, screenshot vision, image metadata, request filtering, redirect validation, session cleanup | DNS rebinding/private-address verification, popup/new-tab handling |
| Browser host policy | Optional static `BROWSER_ALLOWED_DOMAINS` plus task-scoped hostnames derived from prerequisite research result URLs | Live provider guardrail verification; do not call this a complete SSRF defense |
| Evidence | Run-scoped ledger, citation-ID audit, excerpt-backed supported-claim rule, model-assisted claim review | Stronger corroboration and contradiction handling; model review remains an aid, not proof |
| Autonomy | Bounded planner, dependency waves, checkpoints, one bounded failure-recovery replan, up to two completion-evaluation follow-up rounds | Real-world end-to-end tasks, better recovery and stop-state evaluations |
| Memory/workflows | D1 memories, goals, history, approvals, jobs, checkpoints; lexical relevance ranking | Running-job cancellation, retention/cleanup, D1/Cron live tests, evaluate Workflows only if useful within free limits |
| Workspace | Chat, history, approvals, goals, jobs, Research Library, Browser Activity | File intake/document viewer, live activity/artifact previews, Android-only acceptance |
| Documents | PDF parsing intentionally deferred because Free Worker CPU limits make server-side parsing unreliable | Bounded client-side text extraction or separately approved compute path; no PDF claim until tested |

## Live Cloudflare account audit — 2026-12-02

Read-only inspection of the connected Cloudflare account confirmed:

- Production Worker `zero-agent` has `AGENT_DB`, `AGENT_API_KEY`, `AI`, `ASSETS`, `BROWSER` and rate-limit bindings. It does **not** currently have an `EGRESS` VPC binding.
- The Cloudflare Access applications API returns `access.api.error.not_enabled`: Access is not enabled for this account, so the account's Access application/policy configuration cannot currently be inspected or verified.
- The Gateway traffic-rules API currently returns an empty list; no Gateway policy has been configured through that API.
- The account's virtual-network list is empty. The default `cf1:network` Workers VPC binding can still route public egress through Gateway, but Cloudflare documents that a Zero Trust organization with Gateway set up and Gateway proxy enabled is required.
- Production D1 `agent-zero-memory` was queried read-only. Tables `agent_runs`, `agent_memories`, `agent_approvals`, `agent_jobs` and `d1_migrations` exist; migrations `0001`–`0005` are recorded, including `0005_job_cancellation.sql`. This corrects the stale database-list metadata that reported `num_tables: 0`.
- No Cloudflare settings, policies, bindings, secrets, Worker deployments or D1 rows were changed during this audit.

**Result:** production is correctly blocked from release. Do not set `RESEARCH_EGRESS_POLICY_VERIFIED=true`, add an EGRESS binding, or enable research until the account owner enables/configures Gateway, creates and tests the required outbound restrictions, and confirms the actual traffic path. Access must also be enabled and configured before the private production deployment gate can pass. These are account-level prerequisites, not code defects that can safely be bypassed in a repository commit.

## Recent browser reliability work

- Added an injectable Browser Run launch adapter so the browser lifecycle can be tested without consuming real Browser Run minutes.
- Added tests that prove per-request routing continues for an allowed subdomain and blocks an unrelated hostname.
- Added redirect-final-URL rejection and session-close tests.
- Browser tools now derive task-scoped hostnames from prerequisite research result URLs and evidence records, while retaining optional static configured hostnames.
- Dynamic hostnames are exact-host only and not persisted globally. If a URL is not in the static list or the task's prior research context, navigation is rejected.
- Existing private/local hostname, IP-literal, unsupported scheme, credential and custom-port checks remain in place.

## Verification

- GitHub Actions run `46236341793` passed on commit `0f9293ff689f7ddfdccc21c2a35f5519b21011ab`. The job completed dependency installation, frontend JavaScript syntax validation, and the full `npm test` suite.
- That suite includes 125 tests; the earlier intermediate commits `aef8649` and `a561abe` failed due to a temporary regression in URL validation. The bug was fixed in `07047f1`; subsequent CI passed.
- Mocked Browser Run tests are not live Cloudflare Browser Run tests.
- Earlier isolated-preview results are not production acceptance. The production V3.0.0 test deployment is recorded in the section at the end of this document; no production D1 migration was run.
- Production D1 was later inspected read-only on 2026-12-02: migrations `0001` through `0005` are recorded. No new production migration is currently required by this V3 candidate.
- Package and Worker version strings are `3.0.0` in the production test deployment.

## Remaining path to full V3.0 feature acceptance

1. Complete security and integration tests, including prompt injection, redirect and browser boundary cases.
2. Finish browser and research provider live verification in the configured Cloudflare account.
3. Complete the user-visible Android research workspace and webpage visual inspection; keep document-upload parsing deferred unless a tested free, bounded client-side path is available.
4. Verify D1 job/checkpoint behavior and define safe cancellation/retention behavior.
5. Run the complex-task acceptance suite: autonomous plan, multi-source research, guarded navigation, text/image inspection, evidence-backed synthesis, recovery, and honest partial-completion reporting.
6. Finish the release workflow and formal release/tag only after full feature acceptance.
7. Re-enable research and browser only after verified Gateway egress, IP-level SSRF controls, and live adversarial tests. The current production test build intentionally keeps both disabled.

## Cost and safety boundaries

- Prefer existing free-tier services. Do not enable paid usage or upgrade plans.
- Keep secrets in Cloudflare settings/GitHub secrets, never in source or chat.
- The user authorized a controlled test deployment before full feature acceptance. Keep the missing security boundaries disabled; do not describe this test build as a fully accepted feature-complete release.
- Do not run D1 migrations unless a schema change is actually required and remote migration status is checked first.


## Isolated live-preview verification

- Added `wrangler.preview.toml` for a separate `zero-agent-v3-preview` Worker. It uses the Browser Run binding, a separate rate-limit namespace, static `example.com`/ `iana.org` test hosts, and no production D1 database.
- Added a gated GitHub Actions workflow that runs the full test suite, deploys only the preview Worker, creates a random preview-only API key, and tests bounded browser navigation plus screenshot-based visual inspection.
- The preview workflow is intentionally separate from production deployment and only runs when a commit includes `[preview-v3]`.
- The isolated preview workflow is separate from production deployment and uses no production D1 database. No production deployment or production D1 change is part of this preview.


### First live-preview result

- The isolated preview Worker deployed successfully and Cloudflare reported the `BROWSER`, `AI`, rate-limit and static-assets bindings.
- The preview-only API secret was created and the `/ready` check confirmed the Browser Run binding is present.
- The first authenticated browser-task request returned HTTP 500 with the Worker's generic safe error response. This is a real integration failure, not a passing browser test.
- The initial workflow exposed its generated preview key in runner environment logs. The key is being rotated; the workflow now masks the generated value before publishing it to later steps.
- Added a temporary preview Worker log-tail step and expanded failure diagnostics so the next run can identify the actual runtime exception. No production Worker or production D1 resource was touched.


### Preview diagnostics follow-up

- Enabled Cloudflare observability only in the isolated preview configuration.
- Added a preview-only `DEBUG_AGENT_ERRORS` flag that returns a redacted error name/message for authenticated diagnostic requests; production keeps this disabled.
- Updated the workflow to rotate and mask the preview key, attach a live Worker log tail, and print the sanitized failure detail if the next browser test fails.


### Live-preview failure diagnosis

- The preview API returned a sanitized `Invalid task input.` error when the planner attempted the browser workflow. Browser Run binding and preview deployment succeeded; the failure occurred at the tool input-validation boundary before browser navigation.
- Tightened the planner-facing browser tool descriptions with explicit, bounded JSON input examples for `browser_task` and `browser_visual_inspect`. Tool descriptions remain within the registry's 240-character limit.
- The next preview run will rotate the masked preview key again and retest the planner-to-browser path. The previous run is not counted as a browser acceptance pass.


### Browser planner input normalization

- The second preview run identified the exact failure: the planner emitted structured browser arguments as a nested JSON object, while the task executor accepted only string inputs.
- Updated the executor to serialize structured objects only for the three read-only browser tools (`browser_open`, `browser_task`, `browser_visual_inspect`). Other tools retain strict string-only inputs.
- Added a regression test proving nested browser task objects are safely serialized and still pass the browser tool's own JSON schema validation.
- The next live preview run will retest multi-step navigation and screenshot inspection against the isolated preview Worker.


### Browser Run quota handling

- The live preview reached the actual Browser Run launch call and Cloudflare returned HTTP 429, `Rate limit exceeded`. This is now a provider-capacity blocker; the Browser binding itself is configured and the previous planner-input failure has been fixed.
- Added a read-only `browser_limits` tool that reports active session count, maximum concurrency, allowed acquisitions, and next-acquisition delay without exposing session IDs.
- Browser launch now checks the binding's live limits before acquiring a session and fails clearly instead of repeatedly retrying when capacity is unavailable.
- Planner instructions require a limits check before browser work and tell the agent to stop retrying when capacity is exhausted.
- Failure classification now identifies browser rate limits as `quota_exceeded`.
- The preview workflow checks capacity first and only runs browser navigation/screenshot acceptance if the account reports an available acquisition. It never upgrades or uses paid Browser Run capacity.


### Current automated checkpoint

- GitHub Actions on commit `6300a639d6d09e1daaa3e69b55107022569e3530` passed the full test suite and `wrangler deploy --dry-run --config wrangler.preview.toml`.
- New tests cover Browser Run limits reporting without session IDs, exact-host policy, capacity preflight, one bounded acquisition wait, visual screenshot handling, multi-step task lifecycle, and structured browser input normalization.
- The live preview workflow is now being rerun with the `browser_limits` preflight so it can distinguish a short acquisition delay from a full concurrency/quota block before spending browser time.


### Browser limits RPC compatibility fix

- The preview limits check reached the new tool but failed because Cloudflare's RPC binding method wrappers do not support JavaScript `Function.bind`.
- Updated the tool to invoke `BROWSER.limits()` and `BROWSER.history()` directly through closures, and added regression tests that deliberately throw if `bind` is accessed.
- The live browser task was not attempted in this run; no Browser Run session was consumed by the failed limits check.
- The next preview run will validate the account capacity values and only proceed to browser navigation if a slot/acquisition is available.


### HTTP 429 retry handling

- The latest live preview successfully queried Browser Run limits and confirmed a free acquisition slot, but the subsequent browser launch still received HTTP 429. This demonstrates that the limits snapshot can be stale or omit a short-lived acquisition throttle.
- Browser launch now reads the `Retry-After` header when exposed by Playwright. If headers are omitted, it rechecks `BROWSER.limits()` and uses the reported short acquisition delay when a concurrent slot is free.
- At most one bounded retry (20 seconds maximum) is allowed. Daily quota exhaustion or a persistent 429 is reported as a quota failure; the agent does not loop or upgrade.
- Added tests for both header-based and binding-limits fallback retry paths. The next preview run will verify this behavior against the live Worker.


### Current capacity-retry test checkpoint

- The full CI suite and preview Wrangler dry-run passed on `6fd0321c0828ff5e47694fa69f84c6df19ccab1e`.
- The retry tests cover both a numeric `Retry-After` header and a fresh Browser Run limits response when the header is absent.
- The live preview is being rerun with the RPC-safe limits tool and one bounded 429 retry. Browser capacity is still not considered verified until the live multi-step and visual tests pass.


### D1 and release readiness hardening

- `/ready` now runs a read-only `SELECT 1 AS ok` probe against the configured D1 binding and exposes persistence readiness only when the query succeeds.
- The production deployment workflow inspects the remote `agent-zero-memory` migration list before deployment; it does not apply migrations. V3 currently adds no D1 schema migration.
- The post-deployment readiness gate requires both Browser Run and D1 persistence bindings to be operational.


### Live preview retry candidate

- Full automated CI and Wrangler preview-config dry-run passed on the current D1-readiness candidate.
- Production release now includes a read-only remote D1 migration inspection and a live D1 `SELECT 1` readiness probe; no migration is applied.
- Starting another isolated preview run with the RPC-safe Browser Run limits tool and the one-retry HTTP 429 handler. Production remains untouched.


### Latest live Browser Run result and bounded fallback

- The previous preview's `browser_limits` call succeeded and reported 0 active sessions, 4 concurrent slots, and 1 allowed acquisition, but the actual launch still returned HTTP 429 without a usable `Retry-After` header.
- The agent now performs one final 20-second wait/retry when the capacity snapshot says a slot and acquisition are available but the provider still returns 429. It stops after that single retry and reports `quota_exceeded` if the provider continues to reject the launch.
- The limits diagnostic no longer calls session history; it uses only the fast `BROWSER.limits()` RPC.
- Added preview UI-asset and unauthenticated-API smoke checks. The next preview run tests the current candidate; production remains blocked until browser navigation and screenshot inspection succeed.


### First successful Browser Run session

- The latest isolated preview passed UI asset checks, API authentication checks, Browser Run capacity preflight, and successfully launched a real Browser Run session.
- The browser navigated to `https://example.com`; the test then failed because Playwright's exact accessible-role locator did not resolve the page's visible link within 5 seconds. This is now a selector compatibility issue, not a Browser Run quota failure.
- Replaced the click lookup with a read-only DOM scan that matches visible anchor text after whitespace/case normalization, then validates the resolved href against the task-scoped host allowlist before clicking.
- Added regression coverage for normalized text, hidden links, and safe destination selection. The next preview run will repeat multi-step navigation and then screenshot inspection.


### Selector regression tests

- Updated the browser-task fake page to model visible anchor enumeration and clicking.
- Corrected the normalization test to include an actual newline/whitespace sequence rather than a literal backslash sequence.
- The current full CI suite and Wrangler preview dry-run passed on `0889afdea3a1e5c28bffe3343b3d13a50381ff7d`.
- Starting the next live preview to verify the visible-anchor click, destination allowlist check, extraction, and screenshot-based visual inspection.


### Live link-selector diagnostics

- The latest preview confirmed Browser Run launch, navigation, and the task-level capacity checks. The normalized anchor matcher still found no matching visible link on the loaded page.
- The error now includes the current page URL and up to ten bounded visible-link labels, allowing the next run to distinguish a changed test page, interstitial, or selector issue without another manual browser session.
- Full CI and Wrangler preview-config validation passed on `b4e7cf01cfdff0344d87192cbde472ad2eaf4c95`.
- Repeating the isolated preview with the expanded selector diagnostics before proceeding to screenshot inspection.


### Current example.com test-page update

- The selector diagnostics revealed that the live `https://example.com/` page now exposes a visible link labelled `learn more`, not the older `More information...` label used by the test.
- The browser tool correctly refused to click a non-existent label; this was a stale test fixture, not a navigation or allowlist failure.
- Updated the isolated preview acceptance task to click the currently visible `learn more` link. The destination remains subject to the same task-scoped host validation.
- Re-running the preview to verify the click, extraction, and screenshot path.


### Verified live browser + vision milestone

- Isolated preview run `46239499589` completed successfully.
- Verified one real Browser Run evidence source from a bounded task that navigated from `example.com`, clicked the visible `learn more` link, and extracted the destination page.
- Verified one real `Browser Run + Workers AI vision` evidence source from screenshot inspection.
- Both agent requests returned `action: autonomous`, completed all 3 planned tasks, and reported completion status `complete`. This is a successful integration test, not independent proof of factual correctness.
- Strengthened the next preview gate to inspect actual task results: click + extract actions, final IANA hostname, extracted text, and a non-empty visual observation mentioning the page.


### No-key general web search added

- `web_search` is now always registered. It uses Tavily when `TAVILY_API_KEY` is configured and DuckDuckGo Lite when no key is present.
- DuckDuckGo Lite results are parsed into title, snippet and original URL fields; sponsored links, private/IP destinations, local hostnames and DuckDuckGo redirect URLs are excluded from the final source list.
- Search-result records are marked `discovery_only:true`. The claim verifier excludes them from factual support; a fetched original page must supply the excerpt used to support a claim.
- Readiness reports the active search provider. No paid search key is required for the DuckDuckGo fallback.
- Unit tests and Wrangler preview dry-run passed. The next live preview includes a real no-key search request to verify the provider can be reached from the Worker runtime.


### No-key search CI checkpoint

- Full automated CI passed on the current DuckDuckGo fallback, evidence-ledger, verifier, quality-report and UI changes.
- Search snippets are excluded from factual claim verification and visibly labelled as discovery-only in the Research Library.
- The isolated preview's live no-key DuckDuckGo Lite request has now passed against the Worker runtime; provider bot-check/unavailable states still fail closed rather than fabricating results.


### DuckDuckGo Lite live-provider adjustment

- The first Worker-runtime search request reached DuckDuckGo Lite but produced no parsed organic results. The provider's current markup/transport differs from older examples.
- Updated the adapter to POST URL-encoded query data, identify result anchors independent of attribute order/quote style, pair snippets by document position, and recognize current direct result URLs as well as legacy redirect-wrapped URLs.
- Added explicit bot-check/CAPTCHA detection so a blocked response is reported as provider-unavailable instead of an empty or fabricated result set.
- Added tests for current markup, legacy redirect URLs, sponsored-link filtering, private/DNS-to-private URL rejection, and challenge pages. Full CI passed on the latest code.
- The updated adapter passed live no-key search verification in the isolated preview workflow.


### Browser action safety update

- Added a pre-click heuristic that blocks common destructive/account-changing labels and URL action patterns.
- Added unit coverage for label-based and URL-based blocking and a task-level assertion that the browser closes without clicking a blocked link.
- This is defense in depth, not a full action-approval system. Arbitrary JavaScript, forms, payment and publishing controls remain unavailable; a robust per-action approval flow is still a release gate for consequential actions.


### Evidence citation hardening

- The claim verifier now constructs its allowed source-ID set from original-page evidence only, so a model cannot cite a discovery-only search snippet even when other original evidence exists.
- The final citation audit now removes discovery-only and excerptless IDs, retaining only source records with original-page excerpts. The appendix labels discovery-only records as unverified leads.
- Added regression tests for both cases. The complete automated suite is running on the newest citation-audit commit.

### Latest full isolated preview acceptance

- Preview workflow run [46245456344](https://github.com/justaskaspire/zero-agent/actions/runs/46245456344) completed successfully.
- Verified on that candidate: preview Worker deployment/readiness, no-key DuckDuckGo Lite search, authenticated UI/API checks, Browser Run limits, multi-step navigation/click/extraction, and screenshot-based Workers AI visual inspection.
- This preview result predates the newest citation-audit hardening commits; those changes must pass the current CI and preview workflow before release.


### Security audit follow-up — 2026-11-29

- Code review found that the no-key DuckDuckGo Lite adapter used automatic HTTP redirect following. Although it validated the final response URL afterward, the redirect target had already been contacted. The adapter now uses manual redirect handling and fails closed on non-2xx responses; a regression test verifies a redirect to a loopback URL is not followed.
- This hardens the fixed-provider search request path. It does not resolve the separate Browser Run DNS-rebinding/private-address limitation.
- Re-run the complete test suite and isolated preview acceptance workflow after this change; do not treat the change as verified until CI completes.
- Production remains on v2.0.0. V3.0 remains unreleased; the current branch still has open acceptance gates for chart/diagram visual fixtures, cross-source contradiction handling, live D1/Cron checks, Android-only workspace acceptance, and private-access deployment configuration.


### Post-audit hardening and CI checkpoint — 2026-11-29

- DuckDuckGo Lite requests now use `redirect: manual`; redirect responses fail closed before the Worker contacts an untrusted redirect destination. Added a regression test for a redirect to loopback.
- The updated suite passed 154/154 tests, browser-app syntax validation, and Wrangler preview-config dry-run in GitHub Actions run `46249269976`.
- The production deployment workflow now requires Cloudflare Access service-token secrets, verifies that unauthenticated health requests are blocked, and uses the service token for pre/post-deployment health and readiness checks.
- Cloudflare Access itself and the two GitHub service-token secrets still need to be configured in the account/repository. Production deployment remains blocked until that gate is proven.
- The previous live preview success (`46245456344`) predates the redirect change. Re-run the isolated preview against this candidate before relying on the updated search adapter.


### Android-only client scope and research quality — 2026-11-29

- V3.0 client scope is Android phones only. PC/desktop UI and desktop acceptance are explicitly out of scope.
- Added mobile viewport and safe-area refinements, 44 CSS-pixel minimum touch targets for primary mobile controls, smaller-phone spacing, and keyboard-aware composer sizing.
- Improved the mobile navigation button's accessible expanded state and Escape-key close behavior.
- Updated planner, recovery, and completion-evaluation instructions to seek two independent original sources for substantive factual research when tools and task budgets permit; syndicated copies and search snippets do not count as independent source evidence. Source conflicts and single-source limitations must be surfaced.
- Added a regression assertion for the source-corroboration planning instruction. Added Android UI contract tests are pending CI.
- These are code-level changes only. Physical Android testing for portrait/landscape, soft keyboard, network interruption, and real touch interaction remains unverified.

- The Android UI contract tests are now included in the candidate; the next isolated preview run will verify the complete candidate test suite and existing live research/browser smoke tests.
- Added normalized retrieval timestamps to search, scholarly, Wikipedia, browser-page and visual-inspection results; the evidence ledger preserves them and prefers the original-page inspection time when merging a discovery record. Android Research Library and source cards now display the retrieval time. Regression tests cover timestamp preservation and discovery-to-original-source merging.

- Final cited-source appendices now include normalized retrieval timestamps as well, with a regression test; the candidate preview has been re-triggered after this last change.

- The Android menu's accessible label now switches between Open menu and Close menu; the UI contract test covers the expanded state, label, and Escape-key close behavior.


### Evidence diversity and contradiction review — 2026-11-29

- Evidence review now receives a deterministic source-diversity summary: original-page record count, distinct source URLs, and distinct hostnames.
- The summary explicitly labels multiple hostnames as a heuristic only. It does not claim independent ownership, reporting, or evidence; same-site URLs and syndicated/copied reporting must not be treated as independent corroboration.
- The model-assisted reviewer is instructed to distinguish genuinely independent evidence, avoid equating hostnames with independence, and avoid claiming multi-source corroboration when only one hostname is present.
- The quality report exposes the source-diversity summary and its limitation.
- Regression tests cover hostname counting, discovery-only exclusion, reviewer prompt constraints, and quality-report disclosure.
- This is a cautious diagnostic, not automated proof of source independence. Human/authoritative ownership checks and robust contradiction handling remain release gates.


### Evidence-diversity CI checkpoint — 2026-11-29

- The last completed full CI run on commit `0ab3b54234d1573f8663e4a01e1d6c4bdebe4ecd` passed 157/157 tests, with zero failures; Wrangler preview-config dry-run also passed. This run included the Android UI contract and retrieval-timestamp tests, but predates the source-diversity verifier changes below.
- Source-diversity diagnostics and their latest regression tests were committed after that run. A new full CI/live-preview result for the current head is still required.
- DNS rebinding remains unverified. The current browser hostname/route checks do not prove the destination IP used by the browser is public; no SSRF-complete claim is made.


- The Android research response now displays the number of original URLs and hostnames while explicitly warning that hostname count does not prove independent sources. It also surfaces a warning when the model-assisted evidence review marks claims as contradicted. UI contract tests cover both messages.
- This latest UI and evidence-diversity update still needs a fresh CI and isolated live-preview result before it can be considered verified.


- Acceptance checklist now records the Android-facing source-diversity diagnostic and contradiction warning as implemented. The broader evidence-quality gate remains open until cross-source conflict handling is validated against controlled fixtures and the latest CI/live-preview run passes.

- Evidence review now receives each source's normalized retrieval timestamp alongside publication year. The reviewer is instructed not to confuse retrieval time with publication/update time and to flag freshness uncertainty for time-sensitive claims; regression tests cover the prompt and supplied timestamp.

- Added a controlled contradictory-source regression fixture to ensure the verifier preserves the `contradicted` status and its excerpt-backed source IDs when two original sources disagree. This exercises model-output handling, not real-world model accuracy.

### Latest candidate preview diagnosis — 2026-11-29

- The current-head automated CI run `46251056784` passed all 164 tests, with browser JavaScript syntax validation and isolated-preview Wrangler configuration validation.
- The isolated live-preview run `46251051589` deployed the preview Worker and passed readiness/Browser Run binding checks, but its no-key DuckDuckGo Lite search smoke test received a provider bot-check page. The workflow stopped before UI and browser acceptance steps; this is a provider availability failure, not a Worker startup or unit-test failure.
- Updated the preview workflow to record search-provider availability and continue collecting UI, Browser Run and visual-inspection results before reporting the search gate as failed. This avoids losing all downstream diagnostics when the public search provider temporarily blocks the runner.
- No-key general web-search live availability remains unverified for this candidate; no paid provider key was added.

### Current-head live-preview acceptance — 2026-11-29

- Current-head CI run `46252696961` passed all 164 tests; browser application JavaScript syntax validation and isolated-preview Wrangler configuration validation also passed.
- Current-head isolated live-preview run `46252697020` completed successfully on commit `1983451373461a599a7214ab5c6691f52190ad93`.
- The preview deployed the isolated `zero-agent-v3-preview` Worker, verified readiness and the Browser Run binding, authenticated API behavior, and UI/static asset delivery.
- The no-key DuckDuckGo Lite search smoke test passed and returned public results. This verifies availability for this run only; it does not guarantee ongoing provider availability.
- Browser Run account capacity was available. A bounded multi-step browser task completed, and screenshot-based visual inspection returned a description of the controlled `example.com` page. This is a narrow live integration check, not proof of robust complex multi-site research or general visual accuracy.
- The preview job and all required steps completed successfully. Its final diagnostic tail did include two Browser Run WebSocket `ErrorEvent` log entries even though the tested requests returned HTTP 200 and the workflow acceptance steps passed. Investigate this cleanup/transport noise before treating browser lifecycle diagnostics as clean.
- The workflow's conditional “fail clearly when Browser Run capacity is unavailable” step was skipped because capacity was available; this is expected, not a failure.
- No production Worker, production D1 database, or production secrets were changed. The candidate is still not releasable: DNS rebinding/private-address egress, Access enforcement, durable-job/cancellation/retention behavior, broader Android device acceptance, complex research quality, and other unchecked gates remain open.

### Android workspace hardening — 2026-11-29

- The first-party workspace HTML response now receives a restrictive Content Security Policy: scripts, styles, connections and form submissions are same-origin only; objects and framing are blocked; images and fonts are restricted to same-origin/data URLs.
- Added `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and a Permissions Policy disabling camera, microphone and geolocation.
- Added a Worker regression test verifying the security headers and confirming the static asset response body/status are preserved.
- Corrected the security model's browser-allowlist description: the static `BROWSER_ALLOWED_DOMAINS` variable is optional; per-task exact hostnames can also be derived from prerequisite research/evidence.
- CI run `46253389698` on the implementation commit passed all 164 tests, browser JavaScript syntax validation, and Wrangler isolated-preview configuration validation. The CI run includes the new header regression test. This is defense-in-depth for the Android web workspace, not a substitute for output encoding, API authentication or Cloudflare Access. No new live-preview deployment has been triggered because this header-only change does not need another Browser Run session.

### Durable job lease renewal — 2026-11-29

- Audit found that durable jobs used a 3-minute claim lease but did not renew it when persisting successful task-wave checkpoints. A multi-wave task lasting longer than the lease could be reclaimed by the scheduled worker while its original execution was still active.
- A successful checkpoint now renews the claim lease for another bounded 3 minutes (clamped to the existing 1–15 minute lease range).
- Checkpoint writes now require the lease to still be valid at the write timestamp as well as matching the current claim token. An expired worker cannot revive its lease, even if a replacement worker has not claimed the job yet.
- Updated the D1-store regression fixture to verify lease renewal, rejection after expiry, and successful reclaim by a newer worker. Existing claim-token fencing still prevents the stale worker from completing a reclaimed job.
- Code and regression test are committed; automated CI has not yet been observed for this change. This is unit-level coverage only: a real D1/cron interruption-and-resume test is still required before the durable-work acceptance gate can pass.

### Strict job completion lease fencing — 2026-11-29

- Follow-up review found that claim-token fencing alone still allowed an expired worker to mark a job completed if no replacement worker had claimed it yet.
- Job completion now also requires the claim lease to be valid at the completion timestamp. This matches checkpoint writes: expired workers cannot renew progress or finalize work.
- Added regression coverage for an expired worker attempting late completion, and verified a currently leased worker can still finish.
- CI status for the latest code commit must be checked before treating this change as verified. Live D1/cron recovery remains outstanding.

### Durable-job fencing validation trigger — 2026-11-29

- The latest candidate includes both checkpoint lease renewal and strict lease validation on completion.
- Unit tests now cover expired checkpoint rejection, expired completion rejection, stale claim-token rejection, and completion by the currently leased worker.
- A fresh CI run is required on this exact candidate before these code changes can be called verified. No production deployment or production database change is authorized by this work.


### Durable-job CI and approval-recovery audit — 2026-11-29

- Exact current head `4142640f4228f75e2e9a3ac27e8e081bc748be4c` passed GitHub Actions run `46255111993` (workflow job completed successfully). The run checked out this exact SHA, installed dependencies, passed browser-app JavaScript syntax validation, passed the isolated-preview Wrangler configuration check, and passed the full Node test suite. This closes the missing-CI evidence gap for the checkpoint lease-renewal and strict completion-fencing commits; it does not replace live D1/Cron testing.
- Additional approval-recovery review found a remaining at-least-once side-effect risk: an approval processing lease can expire and be reclaimed while the original handler is still running. The claim timestamp prevents the stale handler from changing the final approval status, but `save_note` currently generates a fresh random memory ID on each execution. If the first handler writes the note and then loses its approval claim before recording completion, a retry can create a duplicate note. Do not describe approval actions as exactly-once until the note write is idempotent on the approval ID and covered by regression tests.
- Cancellation is currently pending-only: `cancelJob` updates rows only when status is `pending`. Running jobs cannot be cancelled through this store method, and no cancellation signal is propagated to active tool calls. The Android UI/API must not imply that running work can be stopped.
- No retention/cleanup policy is implemented in the inspected store. History, memories, jobs and approvals have bounded list views, but bounded listing is not deletion/retention. Define and test cleanup before release.
- D1 schema currently has no unique job-to-approval relation beyond the stable approval ID used by background jobs. Real D1/Cron interruption, recovery, and race tests remain open.


### Approval action idempotency and expiry fencing — 2026-11-29

- Approved tool execution now receives a stable execution key derived from the persisted approval ID and approved task ID. The key is passed as execution metadata, not mixed into model-visible task context.
- The `save_note` action now requires this key and uses a deterministic memory ID with `INSERT ... ON CONFLICT(id) DO NOTHING`. A retry of the same approved action therefore cannot create a second memory row. A replay reports that the note already exists. This is idempotent for this D1 note-write action; it is not a general exactly-once guarantee for arbitrary future side-effect tools.
- Approval completion now checks both the current claim timestamp and the five-minute bounded claim window. An expired worker cannot finalize the approval merely because a replacement worker has not yet reclaimed it.
- Regression tests cover missing idempotency metadata, deterministic note IDs, duplicate replay behavior, stale claim fencing, and expiry without a newer claimant.
- GitHub Actions run [46255703046](https://github.com/justaskaspire/zero-agent/actions/runs/46255703046) passed the full test suite, browser-app syntax validation, and preview Wrangler configuration check on code commit `7b2af047f3c0dbb63c78d27ea68c296b470ead13`. The branch head later advanced only through documentation commits. Live D1/Cron interruption-and-resume testing remains open.

## Fresh live-preview revalidation

A fresh isolated V3 preview is being requested after the latest approval-idempotency and documentation updates. This is a preview-only validation; it does not merge the PR, migrate production D1, or deploy production.

## Six-workstream execution update — 2026-11-29

The six remaining workstreams are being advanced in parallel. This section records evidence and boundaries; a checked item means only the exact test described passed.

### 1. Durable D1 jobs, cancellation, and retention

- Durable-job lease renewal, fencing, checkpoints, and bounded retry behavior are implemented and unit-tested.
- Running-job cancellation is still not implemented. The DELETE endpoint currently cancels only pending jobs; active tool calls have no cooperative cancellation signal.
- No automatic retention or deletion policy is enabled. This is intentional until a safe policy is selected; silently deleting personal research/history would be unsafe. Retention must cover runs, jobs, approvals, and memories separately and preserve user-managed notes.
- Live D1/Cron interruption-and-resume remains unverified; CI uses mocked D1.

### 2. Browser security and SSRF

- URL validation, task-scoped hostname allowlists, per-request hostname filtering, redirect validation, and browser session cleanup have regression tests.
- Private/local/IP-literal names and common DNS-mapping domains are rejected.
- DNS rebinding and public hostnames resolving to private addresses are not proven blocked by the Browser Run guardrail. Do not describe the browser as SSRF-proof. This remains a security release blocker until the provider boundary or a verified network-level control enforces destination IP policy.

### 3. Android-only workspace

- Mobile layout contracts, safe-area handling, touch target rules, keyboard-aware composer behavior, menu accessibility, and security headers have automated checks.
- The latest isolated preview verified UI asset delivery and API authentication, not real Android hardware interaction.
- Physical Android acceptance on the user's phone, including narrow portrait, landscape, soft keyboard, refresh/network interruption, and history/jobs/approvals flows, remains outstanding. Desktop/PC is out of scope.

### 4. Evidence quality and cross-site research

- Evidence ledger, source IDs, excerpt-backed citations, retrieval timestamps, source-diversity caveats, and model-assisted contradiction checks are implemented with unit tests.
- Hostname diversity is only a heuristic; it does not prove ownership or independent reporting. AI claim review is not proof of entailment.
- The latest live preview did not complete the general web-search acceptance: DuckDuckGo Lite returned a bot-check page and no results. Browser navigation and screenshot visual inspection passed in that run. General search availability is therefore currently provider-dependent and not verified as reliable in this preview.
- A multi-site task with original-page extraction, independently corroborated claims, contradiction handling, and citation audit still needs a successful live acceptance run.

### 5. Live integration and recovery

- On candidate commit `7d42fe4be26d007384f0651aa3cdffc84938917f`, GitHub Actions test runs `46255961520` and `46255967709` passed.
- Isolated preview run `46255961510`: preview deployment, readiness, Browser Run binding, UI assets, unauthenticated API rejection, bounded multi-step Browser Run task, and screenshot-based visual inspection passed. Search provider acceptance reported unavailable because DuckDuckGo Lite returned a bot-check page. Worker diagnostics still recorded a Browser Run WebSocket `ErrorEvent`; HTTP responses were successful and the underlying cause remains unknown.
- No production D1 migration, production merge, or production deployment occurred.

### 6. Release and Android acceptance

- Version metadata remains `2.0.0` in Worker/package metadata and must be updated consistently only after acceptance gates pass.
- Production deployment remains blocked by unresolved DNS-rebinding protection, unreliable no-key search acceptance, live D1/Cron verification, physical Android acceptance, and unverified Cloudflare Access enforcement/service-token setup.
- The release workflow still requires Cloudflare Access secrets and verifies unauthenticated denial before any deployment. Do not bypass these checks.


### Cooperative running-job cancellation implementation

- Added migration `0005_job_cancellation.sql` to persist a cancellation request timestamp for running jobs.
- DELETE on a pending job still cancels it immediately. DELETE on a running job now records a cancellation request and returns `cancellation_requested`.
- The background executor checks the durable flag at each task-wave checkpoint and stops before starting another wave. It then persists terminal `cancelled` state.
- Completion is fenced in D1: a worker cannot mark a cancellation-requested job completed or awaiting approval.
- This is cooperative, not hard interruption: an already-running provider/browser call may finish before the next checkpoint. It does not promise to interrupt arbitrary in-flight external actions.
- The migration must be applied to the target D1 database before this code is deployed. No production migration or deployment was run.


### Restricted no-key search fallback — 2026-11-29

- Added a bounded fallback chain: configured Tavily or no-key DuckDuckGo Lite remains the general-search primary; when it fails, is blocked by a bot-check, or returns no usable hits, ZERO AGENT tries the official English Wikipedia API.
- The fallback is explicitly labelled `Wikipedia (restricted fallback)`, carries the original provider failure reason, and states that it is not general-web coverage. It is never presented as a second general search engine or as independent corroboration.
- Cancellation is respected: a task whose signal is already aborted does not start the fallback request.
- Evidence-ledger provenance now preserves the actual fallback provider instead of incorrectly labelling it Tavily.
- Added regression tests for provider bot-check fallback, empty-result fallback, cancellation, and source-provider provenance. CI on the exact resulting head is pending.
- This improves graceful degradation but does **not** establish reliable general web search. No free independent general-search API with verified terms and stable access was confirmed; paid providers/keys were not added.


## Controlled production test deployment — 2026-11-30

- Status: **deployed successfully** to `https://zero-agent.justaskaspire.workers.dev/`.
- Version: `3.0.0`.
- Production deployment commit: `745d959f2e3b21425f4aaf557e4785ffddbff18b`.
- Cloudflare Worker Version ID: `602b5676-a353-4c34-9785-f4aacf05c14d`.
- GitHub Actions deployment run: `46371185165` (success).
- Automated suite: 181/181 tests passed; frontend JavaScript syntax check passed.
- Post-deploy checks passed: `/health` reports V3.0.0; `/ready` reports ready, persistence true, browser false, research egress false; unauthenticated `POST /api/agent` returns HTTP 401.
- No D1 migration was applied as part of the 2026-11-30 Worker deployment. A later read-only Cloudflare account inspection on 2026-12-02 confirmed that migrations `0001` through `0005` are now recorded and `agent_jobs.cancel_requested_at` exists. Full production table-by-table behavior and Cron recovery acceptance remain outstanding.
- Cloudflare Access service-token secrets were absent from GitHub Actions. The test deployment therefore retains the app-level Bearer API key and rate limiter, but does **not** have Cloudflare Access protection verified. The static UI and health/readiness metadata are publicly reachable; protected API operations require the existing `AGENT_API_KEY`. This is not full URL-level privacy.
- Browser Run tools are not registered and external research tools are not registered because production has no verified secure `EGRESS` binding. These capabilities must remain disabled until the Gateway/VPC boundary is configured and tested.
- No GitHub stable release/tag has been created. Treat this as a deployed V3.0.0 test build pending Jay's hands-on acceptance and remaining security work.


## Current workflow behavior — 2026-12-02

The current `.github/workflows/v3-preview.yml` is narrower than the earlier historical preview runs described above:

- It deploys the separate `zero-agent-v3-preview` Worker only when a push commit message contains `[preview-v3]`.
- It runs `npm test`, deploys the preview configuration, sets a random preview-only API key, checks `/ready`, verifies that research and browser tools remain disabled while Gateway policy is unattested, checks UI asset delivery, and verifies unauthenticated API rejection.
- Its readiness gate expects browser tools to be disabled (`features.browser === false`) and the `research_egress_binding` flag to be true. The binding is not proof that Gateway policies or IP-level SSRF protections are configured or enforced; readiness reports the separate operator attestation and always keeps `research_egress_policy_verified: false`.
- Browser Run navigation and screenshot acceptance are intentionally omitted from this current workflow. Earlier successful Browser Run preview runs remain historical evidence for the earlier candidate; they do not prove the current workflow or production test build has browser enabled.
- `wrangler.preview.toml` has no D1 binding, so this preview cannot validate persistent memories, approvals, jobs, or checkpoints.
- The production test deployment recorded above has browser and external research tools disabled, persistence readiness true, and Cloudflare Access protection unverified. Do not conflate preview feature flags, historical browser tests, and production runtime capabilities.

This section describes configuration and workflow code inspected on the V3 development branch. It does not claim that a new preview run was triggered.


## Live account configuration inspection — 2026-12-02

Read-only inspection through the connected Cloudflare account confirmed:

- Cloudflare Access is **not enabled** for the account; the Access applications API returned the explicit `access.api.error.not_enabled` response. The production Worker is therefore not protected by the required account-level Access application.
- The account's Gateway rules API returned an empty rule list. No account Gateway policy was visible to enforce the documented destination-IP deny boundary.
- The production D1 database ID referenced by `wrangler.toml` is the existing database whose actual Cloudflare name is `agent-zero-memory`, not `zero-agent-memory`. The Wrangler database name has now been corrected.
- Read-only SQL inspection confirmed the existing `agent_runs`, `agent_memories`, `agent_approvals`, and `agent_jobs` tables and recorded migrations `0001` through `0005`; `agent_jobs.cancel_requested_at` exists. The D1 data itself was not modified.
- The production deployment workflow now requires a separate `CLOUDFLARE_D1_READ_TOKEN` secret and checks the cancellation column with a read-only query before deployment.
- The production deployment workflow now requires Cloudflare Access service-token secrets and verifies Access blocks unauthenticated requests to the UI, health, readiness and API paths before it deploys. The service token must pass Access while the application API still rejects requests without the app Bearer key.

The Access and Gateway account configuration blockers cannot be truthfully marked fixed from repository changes. Access must be enabled and configured by the account owner. Gateway policy creation was deliberately not attempted because the documented destination-IP policy may affect other Gateway traffic in the account and requires a reviewed policy scope.
