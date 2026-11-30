ZERO AGENT V3 — Cloudflare Workers VPC deployment permission blocker

Observed on 2026-11-30 in GitHub Actions run 46365233705, step 'Deploy isolated V3 preview Worker':

Workers VPC binding configuration failed because credentials are not authorized for the requested VPC resource. Cloudflare error 10196.

The unit and integration suite passed first: 179 tests passed, 0 failed. Deployment stopped before preview deployment, secret creation, readiness checks, or any live egress tests. Production V2 was not changed.

Cloudflare's official troubleshooting guide says error 10196 means the account member or API token deploying the Worker cannot use Workers VPC. Assign Connectivity Directory Bind or Connectivity Directory Admin to the member, and add the matching permission to the API token. The token inherits roles from the member who created it. Roles supplied only by SSO group mapping may not be inherited; assign the role directly to the member.

Required user-side fix:
1. In Cloudflare, open account member permissions and assign Connectivity Directory Bind directly to the member that owns the GitHub Actions deploy API token. If Cloudflare still reports insufficient rights for the cf1:network binding, use Connectivity Directory Admin as the documented higher role.
2. Create or update the account API token used by CI so it includes the corresponding Connectivity Directory Bind permission, while retaining the existing minimum permissions needed to deploy Workers and update the preview secret.
3. In GitHub repository Settings > Secrets and variables > Actions, replace CLOUDFLARE_DEPLOY_TOKEN with the new token. Never paste the token into chat or commit it.
4. Re-run the V3 preview workflow after updating the secret.

Official source: https://developers.cloudflare.com/workers-vpc/reference/troubleshooting/ (section: Error 10196 when deploying a Worker with a VPC binding).

No paid plan is required for Workers VPC during beta. Do not upgrade to Workers Paid to resolve this error; it is an authorization/role problem, not a billing problem.
