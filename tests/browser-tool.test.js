import test from "node:test";
import assert from "node:assert/strict";
import { parseAllowedDomains, validateBrowserUrl } from "../browser-tool.js";

test("browser allowlist accepts plain public hostnames", () => {
  assert.deepEqual(parseAllowedDomains("example.com, docs.example.org"), ["example.com", "docs.example.org"]);
});

test("browser allowlist rejects wildcard and malformed entries", () => {
  assert.throws(() => parseAllowedDomains("*.example.com"), /plain hostnames/);
  assert.throws(() => parseAllowedDomains("localhost"), /invalid or non-public/);
});

test("browser URL validation requires an allowlisted public hostname", () => {
  const allowed = ["example.com"];
  assert.equal(validateBrowserUrl("https://www.example.com/path#section", allowed).toString(), "https://www.example.com/path");
  assert.throws(() => validateBrowserUrl("https://not-example.com/", allowed), /not in BROWSER_ALLOWED_DOMAINS/);
});

test("browser URL validation blocks local and IP-literal destinations", () => {
  const allowed = ["example.com"];
  for (const value of [
    "http://127.0.0.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://localhost/",
    "http://service.internal/",
    "file:///etc/passwd"
  ]) {
    assert.throws(() => validateBrowserUrl(value, allowed));
  }
});

test("browser URL validation rejects credentials and unsupported schemes", () => {
  assert.throws(() => validateBrowserUrl("https://user:pass@example.com/", ["example.com"]), /without embedded credentials/);
  assert.throws(() => validateBrowserUrl("ftp://example.com/", ["example.com"]), /HTTP or HTTPS/);
});
