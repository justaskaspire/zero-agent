# Diagnostic deployment

The guarded production diagnostic deployment is limited to `feature/v3-autonomous-research` and requires `[deploy-diagnostics]` in the pushed commit message. It runs the full test suite before deploying and verifies `/health` plus runtime `web_search` registration through `/ready`. The authenticated diagnostic API routes continue to require `AGENT_API_KEY`.

This workflow uses Wrangler deployment records for post-deploy verification because Cloudflare Access service-token secrets are not configured in this repository.


## Long answers and source rendering

User-facing model answers use a configurable `MAX_ANSWER_TOKENS` ceiling (default 16,384; hard maximum 16,384). Internal JSON planning and completion-evaluation calls remain tightly bounded. Source IDs are rendered as compact numbered HTTPS Markdown links, and secure bare HTTPS URLs are clickable in the chat UI. The 16K value is a requested completion ceiling, not a guarantee that every request can use the full amount; the model context budget and account limits still apply.


The citation regression tests assert that internal evidence IDs are converted to compact numbered HTTPS links and that unverified/discovery records remain labelled.

Corrected the metadata-only source label assertion to match the compact appendix output.
