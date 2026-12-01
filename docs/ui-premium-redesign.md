# UI Premium Redesign

Branch: `feature/ui-premium-redesign`  
Base: `feature/v3-autonomous-research` @ `eb323e577e146efa5fc90fbbcd56014e64907409`

## Decisions (approved)

- Vanilla JS + CSS only (no Vite, no Alpine in production)
- Preserve all V3 backend APIs and functionality
- Preserve PWA and Android compatibility
- Keep existing frontend recoverable (incremental restyle of `public/`)
- No fake Browser or Files surfaces
- Do not merge to `main` or deploy production from this workstream without separate approval

## Phases

- A: Branch preparation (this document)
- B: Design tokens + CSS foundation
- C: Shell restyle (sidebar, top bar, composer) without breaking IDs
- D: Wire real API data into new visual components
- E: Honest surfaces (theme only; report from real sources; no mock browser/files)
- F: Hardening + Android contract tests

## Recoverability

Existing `public/index.html`, `public/app.js`, `public/styles.css`, `public/sw.js` remain the production frontend path. Changes are incremental commits on this branch only.

## Milestone log

| Phase | Commit | Notes |
|-------|--------|--------|
| A | branch prep | Base `eb323e5`; docs only |
| B | tokens | Semantic CSS variables + light theme |
| C | shell | Sidebar/topbar/composer/buttons restyle |
| D | components | Messages/cards/approvals visual polish |
| E | theme | theme-color meta sync; no fake browser/files |
| F | pending | Full test suite when deps available |

Android UI contract: 4/4 passing after Phases B–E.
