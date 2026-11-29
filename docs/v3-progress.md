# ZERO AGENT V3 development progress

Last updated: 2026-11-29

## Working branch

- Repository: `justaskaspire/zero-agent`
- Development branch: `feature/v3-autonomous-research`
- Latest reviewed commit: `72f15db463ae64c9a73c3bf223f1d0f7317c535d`
- Production remains on the existing v2.0.0 deployment. This work has not deployed to production and has not changed `main`.

## Current code audit

The branch already contains implementation modules for several planned milestones. Their presence is not equivalent to live operational verification.

| Milestone | Code observed | Remaining work |
|---|---|---|
| V2.1 Security foundation | CORS no longer grants arbitrary origins; API key and rate limiter checks; bounded inputs; fixed trusted tool registry | Review endpoint consistency, single-operator authorization scope, rate-limit key scope, retention, cancellation, and live behavior |
| V2.2 General web search | Optional Tavily adapter, normalized result records, evidence-ledger integration, secret-gated registration | Configure `TAVILY_API_KEY` outside source control and run controlled live search; add provider abstraction/fallback if justified |
| V2.3 Browser foundation | Cloudflare Browser Run binding, Playwright adapter, one-page text/link inspection, hostname allowlist, redirect/final-URL validation, guarded subrequests, bounded multi-step browser task tool (navigate/click/scroll/extract) | Dynamic-page and live Browser Run tests, stronger DNS/network-boundary review, session/navigation recovery, popup/new-tab handling |
| V2.4 Visual inspection | Single-viewport screenshot analysis through Workers AI vision; page visuals can be queried through browser visual inspection | User uploads, PDF/document parsing, file storage, size limits, page/figure extraction, visual test fixtures |
| V2.5 Evidence assessment | Evidence ledger, citation-ID audit, model-assisted claim/evidence assessment; supported claims now require at least one known citation with a non-empty excerpt | Independent corroboration, stronger claim-to-excerpt mapping, contradiction handling, calibrated evaluation; model assessment is not proof |
| V2.6 Autonomous execution | Bounded planner, dependency execution, limited recovery/replanning and completion evaluation | General observe-act-evaluate-replan loop across browser tasks, stronger task budgets and recovery evaluations |
| V2.7 Durable workflows and memory | D1 history, memories, goals, approvals, jobs and task checkpoints | Evaluate Cloudflare Workflows, cancellation, cleanup/retention, memory retrieval quality and operational verification |
| V2.8 Research workspace | Existing chat, history, approvals, goals and jobs panels; added a Research Library view that aggregates unique evidence records from saved runs | Dedicated browser activity, file upload/document viewer, live activity and visual artifact previews |
| V2.9 Reliability and security | Unit tests, bounded execution and request controls | Full adversarial tests, integration tests, concurrency and recovery tests, security review |
| V3.0 release | Not complete | End-to-end acceptance tests and release gates |

## Additional implementation in this continuation\n\n- Added `browser_task`, a bounded same-session browser workflow with at most five click visible links by exact accessible name, scroll, and extract steps. It does not execute arbitrary JavaScript, submit forms, or persist cookies between calls.\n- Registered the tool only when Browser Run and a non-empty explicit hostname allowlist are configured.\n- Updated the planner instructions so it can choose a bounded browser workflow after searching.\n- Added lightweight lexical relevance ranking for explicitly saved memories so the planner receives a smaller, more task-relevant context set instead of the newest ten records regardless of the current goal.\n- Tightened evidence verification: a model-generated `supported` status is downgraded to `unclear` if it has no valid source record with a non-empty excerpt.\n- Added parser and evidence regression tests.\n- Browser-task text extraction is now included in the run-scoped evidence ledger, so final synthesis can cite extracted page text.\n\n## Security changes in this continuation

- Added regression cases for alternate numeric IPv4 representations of loopback and link-local metadata addresses.
- Added regression cases for IPv6 literals, trailing-dot hostnames and hostname-suffix lookalikes.
- Browser navigation now rejects explicit non-default ports.
- Browser subresource routing applies the same non-default-port restriction, not just the initial navigation.
- The browser remains disabled unless both the Browser Run binding and an explicit hostname allowlist are configured. Autonomous link clicks are restricted to accessible-name-matched links; the tool does not click arbitrary buttons or submit forms.

The port restriction is intentionally conservative: browser destinations must use the default HTTP or HTTPS port. If a legitimate target requires a custom port, it should not be silently allowed; the policy needs an explicit reviewed change.

## Document-ingestion constraint\n\nPDF parsing is intentionally not enabled yet. The current Cloudflare Workers Free CPU budget is 10 ms per invocation, and PDF parsing is CPU-bound; published serverless PDF tooling notes that ordinary multi-page documents can exceed this Free limit. Enabling server-side PDF parsing without a paid CPU budget would risk unreliable failures. A later implementation should either parse in the browser/client and send bounded extracted text, or use a separately approved compute/provider path. No paid service or plan upgrade has been enabled.\n\n## Verification status

- GitHub accepted the commits listed above on the development branch.\n- Opened draft PR #1 for integration visibility; it has not been merged. The branch contains a large historical delta from default `main` (309 commits reported by GitHub at PR creation), so do not merge until the intended v2.0 base and complete diff are reconciled.
- The available GitHub workflow-run lookup returned no runs for the latest commit. It only exposes pull-request-triggered runs in this integration, so this does **not** establish that push CI passed or failed.
- GitHub Actions workflow run `46234945003` completed successfully for the branch head at PR-ready checkpoint `054f6cfeda585c73266c91571335022f97cb0189`. Its single job completed dependency installation, browser JavaScript syntax validation, and the full `npm test` suite successfully.\n- GitHub Actions workflow run `46235076281` completed successfully after browser-task extraction was added to the evidence ledger. The job completed dependency installation, browser application syntax validation, and the full test suite.\n- The Research Library UI was added after that run. Its markup and client-side logic were inspected, but the latest frontend changes have not yet received a confirmed fresh CI result.
- No live Tavily search, Browser Run session, Workers AI vision request, D1 operation, Cron execution, or production deployment was performed during this continuation.
- Do not treat the current browser security tests as a complete SSRF guarantee. DNS resolution and provider-side browser isolation still require explicit review and live testing.

## Additional release engineering\n\n- Added `docs/v3-configuration.md` with safe secret handling, optional Tavily setup, browser hostname allowlist requirements, model overrides and free-tier constraints.\n\n- Added `docs/v3-acceptance.md` with explicit, testable V3.0 gates covering autonomy, research, browser safety, visual/document handling, evidence, memory, workspace, security and release. The release is intentionally marked NOT READY until the gates are proven.\n\n## Next implementation sequence

1. Obtain authoritative CI status through GitHub Actions or a local checkout.
2. Add integration tests around Browser Run navigation, redirects, request interception, browser closure and failures.
3. Extend browser capability beyond one-page inspection with bounded, explicit navigation and interaction primitives.
4. Implement document intake and extraction with strict size/type limits and evidence locators.
5. Improve claim verification and corroboration.
6. Continue through durable workflow, workspace, reliability and V3.0 acceptance gates.

## Safety and release boundaries

- Do not modify `main` or the production branch as part of development.
- Do not deploy production or apply new remote D1 migrations without a separate explicit release approval.
- Keep credentials in Cloudflare secrets/settings, never in source files or chat.
- Prefer free-tier services and enforce provider quotas; do not enable paid usage without explicit authorization.
