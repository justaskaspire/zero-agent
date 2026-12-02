import test from "node:test";
import assert from "node:assert/strict";
import { createGatewayFetch, createPublicSearchFetch } from "../gateway-egress.js";
import { createDefaultToolRegistry } from "../tool-registry.js";

test("Gateway egress fails closed when the binding is absent", async () => {
  const request = createGatewayFetch(null);
  await assert.rejects(() => request("https://en.wikipedia.org/w/api.php"), /Secure outbound egress is unavailable/);
});

test("Gateway egress accepts only HTTPS requests to fixed research providers", async () => {
  const calls = [];
  const request = createGatewayFetch({
    async fetch(url, init) {
      calls.push({ url, init });
      return new Response("ok", { status: 200 });
    }
  });
  const response = await request("https://en.wikipedia.org/w/api.php");
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.redirect, "manual");
});

test("Gateway egress rejects arbitrary hosts, private destinations, ports, and non-HTTPS", async () => {
  let called = false;
  const request = createGatewayFetch({
    async fetch() { called = true; return new Response("unexpected"); }
  });
  for (const url of [
    "https://example.com/",
    "https://127.0.0.1/",
    "http://en.wikipedia.org/",
    "https://api.crossref.org:8443/",
    "https://user:pass@api.crossref.org/"
  ]) {
    await assert.rejects(() => request(url), /not permitted/);
  }
  assert.equal(called, false);
});

test("Gateway egress blocks redirects instead of following them", async () => {
  let called = 0;
  const request = createGatewayFetch({
    async fetch() {
      called += 1;
      return new Response(null, { status: 302, headers: { Location: "http://127.0.0.1/" } });
    }
  });
  await assert.rejects(() => request("https://en.wikipedia.org/w/api.php"), /redirect was blocked/);
  assert.equal(called, 1);
});

test("runtime registry disables all outbound research when Gateway is absent", () => {
  const registry = createDefaultToolRegistry({
    env: { AI: { run: async () => ({ response: "ok" }) }, BROWSER: {} },
    model: "test",
    calculate: value => value
  });
  assert.equal(registry.has("web_search"), false);
  assert.equal(registry.has("wikipedia_search"), false);
  assert.equal(registry.has("scholarly_search"), false);
  assert.equal(registry.has("browser_open"), false);
  assert.equal(registry.has("browser_task"), false);
  assert.equal(registry.has("browser_visual_inspect"), false);
});

test("runtime registry exposes research only through Gateway or explicit test injection", () => {
  const gatewayRegistry = createDefaultToolRegistry({
    env: { EGRESS: { fetch: async () => new Response("ok") }, RESEARCH_EGRESS_POLICY_VERIFIED: "true" },
    model: "test",
    calculate: value => value
  });
  assert.equal(gatewayRegistry.has("web_search"), true);
  assert.equal(gatewayRegistry.has("wikipedia_search"), true);
  assert.equal(gatewayRegistry.has("scholarly_search"), true);
  assert.equal(gatewayRegistry.has("web_fetch"), true);
});

test("Gateway binding without policy attestation does not register research tools", () => {
  const registry = createDefaultToolRegistry({
    env: { EGRESS: { fetch: async () => new Response("ok") } },
    model: "test",
    calculate: value => value
  });
  assert.equal(registry.has("web_search"), false);
  assert.equal(registry.has("wikipedia_search"), false);
  assert.equal(registry.has("scholarly_search"), false);
  assert.equal(registry.has("web_fetch"), false);
});

test("public search fetch fails closed without Gateway or an explicit test fetch", async () => {
  const searchFetch = createPublicSearchFetch(null);
  await assert.rejects(
    () => searchFetch("https://lite.duckduckgo.com/lite/", { method: "POST" }),
    /Secure outbound egress is unavailable/
  );
});
