# ZERO AGENT V3.0 implementation roadmap

Baseline: v2.0.0 production source, branched to `feature/v3-autonomous-research`.

## Milestones

- V2.1 Foundation/security: harden cross-origin defaults, document the single-operator security model, preserve trusted tools, add regression coverage, reconcile release documentation.
- V2.2 General web research: provider adapters, multi-query search, ranking/deduplication, page extraction and source metadata.
- V2.3 Browser engine: controlled Playwright sessions, navigation/inspection/click/type/screenshot, SSRF and redirect protections, prompt-injection boundaries.
- V2.4 Visual inspection: webpage screenshot, chart, diagram and image analysis; PDF/office-document upload parsing is deferred beyond V3.0 unless a bounded free client-side path is implemented and tested.
- V2.5 Evidence verification: atomic claims, source support checks, corroboration/contradiction handling, traceable citations and uncertainty labels.
- V2.6 Autonomous execution: bounded observe-act-evaluate-replan loop, alternate-source recovery, explicit completion criteria and budgets.
- V2.7 Durable workflows/memory: durable orchestration, checkpointing, retry/idempotency design, useful scoped memory.
- V2.8 Android-first research workspace: phone-sized chat, research, browser activity, tasks, memory, goals and approvals; desktop/PC support is out of scope.
- V2.9 Security/reliability: end-to-end threat review, isolation, retention, resource limits, adversarial and regression evaluations.
- V3.0 Release: end-to-end acceptance tests and a release report separating verified behavior from remaining limitations.

## Rules

0. Android phones are the only supported client target for V3.0; do not spend release effort on PC or desktop layouts.

1. Preserve the v2.0 branch and `main`; no direct production deployment from this development branch.
2. Preserve existing D1 tables and data. Add only forward, additive migrations when necessary.
3. Free-tier-first. Do not enable paid services or billing-sensitive features without explicit approval.
4. Keep credentials in provider secret stores, never in source or chat.
5. Every new external-content tool must treat returned content as untrusted instructions-wise.
6. Browser navigation must enforce SSRF protection, validate every redirect, and block private, loopback, link-local, and metadata destinations.
7. Keep execution bounded by wall-clock, task, browser-action, page, file-size, and model-token budgets.
8. Never claim a source supports a claim until the evidence verifier has actually checked it.
9. Run automated tests after each milestone; mark live service tests as unverified unless actually exercised.
10. Do not change production bindings, apply production migrations, or deploy without a distinct release decision.

## Acceptance target

Given a complex research goal without specified sites or steps, the agent should independently plan, search, browse, inspect allowed files/images, verify key claims across sources, recover from failures within budget, and produce a cited report with explicit uncertainty. If it cannot complete, it must report the exact blocker and evidence gap.
