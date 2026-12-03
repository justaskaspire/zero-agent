import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const manifest = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));

test("redesign keeps every existing API endpoint wired in the frontend", () => {
  for (const endpoint of [
    "/api/agent",
    "/api/history",
    "/api/approvals",
    "/api/goals",
    "/api/jobs",
    "/api/diagnostics/tools"
  ]) {
    assert.ok(app.includes(endpoint), `frontend must still call ${endpoint}`);
  }
});

test("authentication still uses the session-scoped API key and Bearer header", () => {
  assert.match(app, /const API_KEY_SLOT = "zero_agent_session_key"/);
  assert.match(app, /sessionStorage\.setItem\(API_KEY_SLOT, apiKey\)/);
  assert.match(app, /Authorization: `Bearer \$\{apiKey\}`/);
  assert.match(html, /id="apiKeyInput" type="password"/);
});

test("chat surface provides markdown, code copy, citations and stop control", () => {
  assert.match(app, /function renderMarkdownInto/);
  assert.match(app, /copy\.className = "code-copy"/);
  assert.match(app, /class="citation"/);
  assert.match(html, /id="stopButton"/);
  assert.match(app, /activeController\.abort\(\)/);
});

test("agent activity panel renders real plan statuses only", () => {
  assert.match(app, /function buildActivityPanel/);
  assert.match(app, /function renderActivitySteps/);
  for (const status of ["completed", "running", "failed", "awaiting_approval", "pending"]) {
    assert.ok(app.includes(status), `activity panel must handle ${status}`);
  }
  assert.match(app, /data\.plan/);
});

test("sidebar exposes new chat, search, history, research and settings", () => {
  assert.match(html, /id="newChat"/);
  assert.match(html, /id="historySearch"/);
  assert.match(html, /id="recentChats"/);
  assert.match(html, /data-panel="research"/);
  assert.match(html, /data-panel="settings"/);
  assert.match(html, /id="sidebarCollapse"/);
});

test("composer supports attachments and an agent mode indicator", () => {
  assert.match(html, /id="fileInput" type="file" multiple/);
  assert.match(html, /id="attachmentTray"/);
  assert.match(html, /id="agentMode"/);
  assert.match(app, /function addFiles/);
});

test("settings cover appearance, privacy, API and agent configuration", () => {
  assert.match(app, /function renderSettings/);
  assert.match(app, /"Appearance"/);
  assert.match(app, /"Privacy"/);
  assert.match(app, /"Connection & API"/);
  assert.match(app, /"Agent configuration"/);
});

test("design tokens define a dark premium palette with neon purple accent", () => {
  assert.match(css, /--bg-base: #08070c/);
  assert.match(css, /--accent: #a78bfa/);
  assert.match(css, /--accent-gradient/);
  assert.match(css, /html\[data-theme="light"\]/);
});

test("mobile-first rules keep 44px touch targets and safe areas", () => {
  assert.match(css, /@media \(max-width: 760px\)/);
  assert.match(css, /min-height: 44px/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /100dvh/);
});

test("PWA manifest keeps standalone display and maskable icon", () => {
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/");
  assert.ok(manifest.icons.some((icon) => icon.purpose === "maskable"));
});

test("no mock or fabricated agent output is generated in the frontend", () => {
  assert.ok(!/mock|fake|dummy|sample response/i.test(app), "frontend must not fabricate agent responses");
  assert.match(app, /This Worker's \/api\/agent endpoint accepts text only/);
});
