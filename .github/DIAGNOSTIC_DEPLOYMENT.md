# Diagnostic deployment

The guarded production diagnostic deployment is limited to `feature/v3-autonomous-research` and requires `[deploy-diagnostics]` in the pushed commit message. It runs the full test suite before deploying and verifies `/health` plus runtime `web_search` registration through `/ready`. The authenticated diagnostic API routes continue to require `AGENT_API_KEY`.

This workflow uses Wrangler deployment records for post-deploy verification because Cloudflare Access service-token secrets are not configured in this repository.
