ZERO AGENT V3 — Gateway policy setup

Workers VPC is free during beta and routes env.EGRESS.fetch() through Cloudflare Gateway. The preview binding is configured in wrangler.preview.toml.

Cloudflare documentation confirms Gateway DNS, HTTP and Network policies apply to Workers VPC public Internet egress, and logs identify the Traffic Source as Workers VPC. See https://developers.cloudflare.com/workers-vpc/configuration/vpc-networks/ and https://developers.cloudflare.com/cloudflare-one/traffic-controls/network-policies/.

Account configuration required:
1. Create/enable a Cloudflare Zero Trust organization and configure Gateway.
2. Enable the Gateway proxy for HTTP and Network traffic.
3. Review current policies and precedence.
4. Create a Network Block policy using Destination IP CIDR ranges to block non-public IPv4/IPv6 destinations and cloud metadata IPs.
5. Optionally combine Traffic Destination = Internet, after verifying the actual route in logs.
6. Do not assume the rule can be scoped to only ZERO AGENT: the current documented Traffic Source selector does not list Workers VPC, although logs identify it as WORKERS_VPC. A destination-IP block may therefore affect other Gateway traffic in this account. Review this impact before saving.
7. Inspect Gateway Network logs and verify the preview Worker is shown as Workers VPC.

Use a complete, reviewed list derived from IANA special-purpose IPv4 and IPv6 registries. Include private, loopback, link-local, shared-address, documentation, benchmarking, multicast, reserved, unspecified, ULA, IPv4-mapped IPv6, NAT64 special-use and metadata ranges. Do not use an incomplete hand-written list as proof of coverage.

Do not add a catch-all block policy. Keep production V2 untouched.

Live acceptance required: public HTTPS success; private/reserved IPv4 and IPv6 denial; controlled DNS rebinding from public to private blocked; redirect rejection; Gateway logs show expected policy decision. Until these tests pass, do not claim DNS-rebinding or SSRF protection. Browser Run stays disabled because its complete network path is not proven to obey this boundary.
