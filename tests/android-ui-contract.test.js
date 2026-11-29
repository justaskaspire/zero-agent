import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");

test("Android workspace declares a mobile viewport and accessible menu control", () => {
  assert.match(html, /name="viewport"[^>]*content="width=device-width, initial-scale=1, viewport-fit=cover"/);
  assert.match(html, /id="mobileMenu"[^>]*aria-controls="sidebar"[^>]*aria-expanded="false"/);
});

test("Android workspace includes narrow-screen, touch-target, and dynamic viewport rules", () => {
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /min-height:\s*44px/);
  assert.match(css, /100dvh/);
  assert.match(css, /env\(safe-area-inset-top\)/);
  assert.match(css, /max-height:\s*32dvh/);
});

test("mobile navigation exposes state and supports Escape to close", () => {
  assert.match(app, /setAttribute\("aria-expanded",\s*String\(open\)\)/);
  assert.match(app, /setAttribute\("aria-label",\s*open \? "Close menu" : "Open menu"\)/);
  assert.match(app, /event\.key === "Escape"/);
  assert.match(app, /classList\.remove\("open"\)/);
});


test("Android research summary labels hostname diversity as a heuristic and warns about contradictions", () => {
  assert.match(app, /hostname count is not proof of independent sources/);
  assert.match(app, /conflicting source evidence/);
});
