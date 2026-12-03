# ZERO AGENT — Teamily UI Redesign

Branch: `feature/teamily-ui-redesign`
Base: `feature/ui-premium-redesign` (the existing redesign branch found during Step 1 inspection — **not** `main`)

## What this is

A complete frontend redesign of the ZERO AGENT PWA. The backend is untouched: the
Cloudflare Worker, its routes, authentication, API-key handling, rate limiting,
D1 persistence, approvals, jobs, goals and memory all behave exactly as before.

The frontend remains a dependency-free vanilla ES2020 PWA — no framework, no
bundler, no build step, no external fonts or CDNs. This keeps the install small
and fast on low-RAM Android devices.

## Design direction

Premium dark interface inspired by the conversation experience of ChatGPT, the
sidebar and modern shell of Grok, and the research/citation presentation of
Perplexity — as an original design, not a copy.

- **Surfaces**: near-black `#08070c` base through charcoal `#14131c` / `#1a1924`
  elevated layers, with a subtle CSS-only neon-purple ambient wash.
- **Accent**: neon purple `#a78bfa` with a `#b79bff → #8b5cf6 → #6d4ae0` gradient
  for primary actions, the brand mark and progress.
- **Typography**: system font stack (Inter when present), tight negative tracking
  on headings, 1.75 line-height for message bodies.
- **Components**: generously rounded (12–28px radii), 1px hairline borders,
  layered shadows, restrained motion (120–320ms, `cubic-bezier(0.16, 1, 0.3, 1)`).
- **Light theme**: a full token override, not an inverted filter.

## Screens and components

### Main chat
- Clean conversation layout with distinct user/assistant treatment.
- Markdown rendering: headings, ordered/unordered lists, tables, blockquotes,
  horizontal rules, inline code, bold/italic, links and bare URLs.
- Code blocks with a language label and a working **Copy** button (Clipboard API
  with a `execCommand` fallback).
- Clickable citation chips: numeric markdown links such as `[1](https://…)`
  render as compact purple chips that open the source.
- Image and document previews: attached images show a thumbnail chip; text files
  are read in the browser and inlined into the request.
- Responsive message layout with per-message Copy / Edit / Regenerate actions.

### Sidebar
- Collapsible navigation rail (desktop) and slide-over panel (mobile) with a
  scrim, Escape-to-close and focus return.
- New conversation, conversation search, recent-task history, saved research,
  browser activity, goals, background jobs, approvals (with a pending badge) and
  settings.
- Connection status and account row pinned to the bottom.

### Intelligent input
- Rounded composer with auto-growing textarea, Enter to send, Shift+Enter for a
  new line.
- File attachments (up to 4, 256 KB each) with a removable attachment tray.
- Image uploads with local preview.
- Send and **Stop** controls — Stop aborts the in-flight request via
  `AbortController`.
- Agent mode indicator in the top bar that switches to a busy state while a run
  is in progress.

### Agent activity
A dedicated execution panel rendered from the Worker's real `plan`, `execution`,
`autonomy`, `quality_report` and `evidence_verification` fields:
- current task list with per-step status (completed / running / failed /
  awaiting approval / queued),
- a determinate progress bar driven by `execution.completed / execution.total`,
- completion status, follow-up rounds, evidence-record and citation counts,
- an approval request card with working Approve / Reject buttons that call
  `POST /api/approvals/{id}/approve|reject`.

### Research results
- Professional source cards with an index badge, title, hostname, provider, year,
  retrieval time and excerpt.
- Clear hierarchy: original sources versus discovery-only snippets (dashed
  border, explicit "Discovery only — not claim support" label).
- Clickable references that open the original page in a new tab.

### Settings
- **Appearance**: dark/light theme, sidebar expanded/collapsed.
- **Connection & API**: API key state, replace/connect, endpoint disclosure,
  disconnect.
- **Privacy**: show/hide research sources, keep/clear the local conversation
  view, clear all local preferences.
- **Agent configuration**: the live tool registry read from
  `GET /api/diagnostics/tools`, plus an honest note that model selection is
  server-side (`AI_MODEL`) and therefore not switchable from the browser.
- **About**: version and PWA install.

## Files changed

| File | Change |
| --- | --- |
| `public/index.html` | Rewritten shell: sidebar, top bar, chat, 7 list views, settings, auth modal |
| `public/styles.css` | Rewritten design-token system and all component styles |
| `public/app.js` | Rewritten application logic (markdown, activity, attachments, views, settings) |
| `public/manifest.webmanifest` | Updated name/description/theme colours, `display_override` |
| `public/sw.js` | Cache name bumped to `zero-agent-v3-shell-teamily-1` |
| `tests/ui-redesign-contract.test.js` | New contract test for the redesign |

## Preserved functionality

- **Authentication**: `sessionStorage` API key, `Authorization: Bearer …` header,
  `/api/history` probe on connect, 401 handling that clears the key and reopens
  the auth modal.
- **API endpoints**: `/api/agent`, `/api/history`, `/api/approvals`,
  `/api/approvals/{id}/approve|reject`, `/api/goals`, `/api/goals/{id}`,
  `/api/jobs`, `/api/jobs/{id}`, `/api/memory`, `/api/diagnostics/tools`.
- **Features**: approvals, background jobs (with 15s polling while visible),
  goals, saved research, browser activity, run history, PWA install prompt and
  service-worker app-shell caching.
- **Backend**: no Worker, migration, tool or test file was modified.

## Honest limitations (no mock functionality)

- `/api/agent` accepts **text only**. Attached images are previewed locally and
  the message states plainly that their contents were not transmitted. No fake
  vision result is produced.
- Model selection is server-side; the settings screen says so instead of showing
  a selector that would do nothing.
- Stop aborts the browser request; the Worker may still finish work it already
  started. The UI says this rather than claiming a server-side cancel.
- The local conversation view is a browser convenience; server-side run history
  depends on the Worker's D1 binding.

## Verification

- `npm test` — **198/198 pass** (187 pre-existing + 11 new contract tests).
- `node --check public/app.js` and `node --check public/sw.js` — clean.
- ID cross-reference between `app.js` and `index.html` — no missing IDs.
- Headless Chromium (Playwright) at 1440×900 and 390×800, dark and light:
  zero `pageerror` and zero console errors; no horizontal overflow; 8 nav items,
  3 suggestions, 44px touch targets, safe-area insets applied.
- Functional run against a stubbed network layer (app code untouched): connect →
  send → markdown (heading, list, table, blockquote, inline code), 1 code block
  with a working Copy button, 2 citation chips, 3-step activity panel in
  `complete` state, 2 source cards (1 discovery-only), settings with 5 groups and
  the live tool registry.

### Not tested

- Real Android device / real 4GB-RAM phone performance.
- Live Worker responses (no `AGENT_API_KEY` or Cloudflare bindings available in
  this environment); the network layer was stubbed for the functional run only.
- Real file uploads to a backend (the endpoint is text-only by design).
