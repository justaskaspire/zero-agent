import test from "node:test";
import assert from "node:assert/strict";
import { createGatewayFetch } from "../gateway-egress.js";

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
