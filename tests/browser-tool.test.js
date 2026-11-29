import test from "node:test";
import assert from "node:assert/strict";
import { parseAllowedDomains, validateBrowserUrl, parseVisualInput, parseBrowserTaskInput, validateBrowserTaskLink, matchVisibleBrowserLink, isPotentiallyDestructiveBrowserLink, createBrowserOpenTool, createBrowserVisualTool, createBrowserTaskTool, createBrowserLimitsTool } from "../browser-tool.js";
import { createDefaultToolRegistry } from "../tool-registry.js";
import { buildEvidenceLedger } from "../evidence-ledger.js";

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
    "http://router.home/",
    "http://intranet.corp/",
    "http://service.lan/",
    "http://hidden.onion/",
    "file:///etc/passwd"
  ]) {
    assert.throws(() => validateBrowserUrl(value, allowed));
  }
});

test("browser URL validation blocks alternate numeric encodings of loopback and private IPv4", () => {
  const allowed = ["example.com"];
  for (const value of [
    "http://2130706433/",
    "http://0x7f000001/",
    "http://0177.0.0.1/",
    "http://0xA9FEA9FE/",
    "http://2852039166/"
  ]) {
    assert.throws(() => validateBrowserUrl(value, allowed));
  }
});

test("browser URL validation blocks IPv6 and hostname suffix or trailing-dot bypasses", () => {
  const allowed = ["example.com"];
  for (const value of [
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "https://example.com./",
    "https://example.com.evil.test/",
    "https://example.com:8443/private-service/"
  ]) {
    assert.throws(() => validateBrowserUrl(value, allowed));
  }
});

test("browser URL validation rejects credentials and unsupported schemes", () => {
  assert.throws(() => validateBrowserUrl("https://user:pass@example.com/", ["example.com"]), /without embedded credentials/);
  assert.throws(() => validateBrowserUrl("ftp://example.com/", ["example.com"]), /HTTP or HTTPS/);
});

test("browser_open is registered only with Browser Run; research results can supply a scoped host allowlist", () => {
  const base = { AI: { run: async () => ({ response: "ok" }) } };
  const disabled = createDefaultToolRegistry({ env: base, model: "test", calculate: value => value });
  const enabled = createDefaultToolRegistry({
    env: { ...base, BROWSER: {}, BROWSER_ALLOWED_DOMAINS: "example.com" },
    model: "test",
    calculate: value => value
  });
  const dynamic = createDefaultToolRegistry({ env: { ...base, BROWSER: {} }, model: "test", calculate: value => value });
  assert.equal(disabled.has("browser_open"), false);
  assert.equal(enabled.has("browser_open"), true);
  assert.equal(dynamic.has("browser_open"), true);
  assert.equal(dynamic.has("browser_limits"), true);
});

test("browser page output becomes a traceable evidence record", () => {
  const ledger = buildEvidenceLedger(
    [{ id: "page_1", tool: "browser_open" }],
    {
      page_1: {
        title: "Research page",
        url: "https://example.com/research",
        requested_url: "https://example.com/research",
        text: "A visible page excerpt."
      }
    }
  );
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].provider, "Browser Run");
  assert.equal(ledger[0].excerpt, "A visible page excerpt.");
  assert.match(ledger[0].source_id, /^ev_/);
});

test("visual inspection input requires a URL and a focused question", () => {
  assert.deepEqual(parseVisualInput('{"url":"https://example.com","question":"What does this chart show?"}'), {
    url: "https://example.com",
    question: "What does this chart show?"
  });
  assert.throws(() => parseVisualInput('{"url":"https://example.com"}'), /must be JSON/);
});

test("browser visual tool is registered only when browser, allowlist, and AI are available", () => {
  const base = { AI: { run: async () => ({ response: "ok" }) } };
  const withoutBrowser = createDefaultToolRegistry({
    env: { ...base, BROWSER_ALLOWED_DOMAINS: "example.com" },
    model: "test",
    calculate: value => value
  });
  const withBrowser = createDefaultToolRegistry({
    env: { ...base, BROWSER: {}, BROWSER_ALLOWED_DOMAINS: "example.com" },
    model: "test",
    calculate: value => value
  });
  const dynamic = createDefaultToolRegistry({ env: { ...base, BROWSER: {} }, model: "test", calculate: value => value });
  assert.equal(withoutBrowser.has("browser_visual_inspect"), false);
  assert.equal(withBrowser.has("browser_visual_inspect"), true);
  assert.equal(dynamic.has("browser_visual_inspect"), true);
});

test("visual observations become traceable evidence records", () => {
  const ledger = buildEvidenceLedger(
    [{ id: "visual_1", tool: "browser_visual_inspect" }],
    {
      visual_1: {
        title: "Chart page",
        url: "https://example.com/chart",
        question: "Explain the chart",
        observation: "The line rises over the displayed period."
      }
    }
  );
  assert.equal(ledger.length, 1);
  assert.equal(ledger[0].provider, "Browser Run + Workers AI vision");
  assert.equal(ledger[0].excerpt, "The line rises over the displayed period.");
});

test("browser task parser accepts bounded click, scroll, and extract steps", () => {
  const task = parseBrowserTaskInput(JSON.stringify({
    url: "https://example.com",
    steps: [{ action: "click", text: "Research" }, { action: "scroll", direction: "down" }, { action: "extract" }]
  }));
  assert.equal(task.steps.length, 3);
  assert.equal(task.steps[0].text, "Research");
});

test("browser task parser rejects excessive, malformed, and unsupported actions", () => {
  assert.throws(() => parseBrowserTaskInput(JSON.stringify({ url: "https://example.com", steps: [] })));
  assert.throws(() => parseBrowserTaskInput(JSON.stringify({
    url: "https://example.com", steps: Array.from({ length: 6 }, () => ({ action: "extract" }))
  })));
  assert.throws(() => parseBrowserTaskInput(JSON.stringify({
    url: "https://example.com", steps: [{ action: "evaluate", code: "alert(1)" }]
  })));
  assert.throws(() => parseBrowserTaskInput(JSON.stringify({
    url: "https://example.com", steps: [{ action: "click", text: "x".repeat(101) }]
  })));
});

test("browser_task is registered only with Browser Run and explicit allowlist", () => {
  const base = { AI: { run: async () => ({ response: "ok" }) } };
  const disabled = createDefaultToolRegistry({ env: base, model: "test", calculate: value => value });
  const enabled = createDefaultToolRegistry({
    env: { ...base, BROWSER: {}, BROWSER_ALLOWED_DOMAINS: "example.com" },
    model: "test",
    calculate: value => value
  });
  const dynamic = createDefaultToolRegistry({ env: { ...base, BROWSER: {} }, model: "test", calculate: value => value });
  assert.equal(disabled.has("browser_task"), false);
  assert.equal(enabled.has("browser_task"), true);
  assert.equal(dynamic.has("browser_task"), true);
});

test("browser task link validation allows only allowlisted HTTP(S) destinations", () => {
  const allowed = ["example.com"];
  assert.equal(
    validateBrowserTaskLink("/research", "https://example.com/start", allowed).toString(),
    "https://example.com/research"
  );
  assert.throws(() => validateBrowserTaskLink("javascript:alert(1)", "https://example.com/", allowed));
  assert.throws(() => validateBrowserTaskLink("https://evil.test/", "https://example.com/", allowed));
  assert.throws(() => validateBrowserTaskLink("http://2130706433/", "https://example.com/", allowed));
  assert.throws(() => validateBrowserTaskLink("https://example.com:8443/", "https://example.com/", allowed));
  assert.throws(() => validateBrowserTaskLink("", "https://example.com/", allowed));
});


function makeFakeBrowser({ finalUrl = null, clickHref = "/next", clickText = "Next page" } = {}) {
  let routeHandler;
  let closeCount = 0;
  let currentUrl = "";
  const page = {
    setDefaultNavigationTimeout() {},
    setDefaultTimeout() {},
    async route(_pattern, handler) { routeHandler = handler; },
    async goto(url) { currentUrl = finalUrl || url; return { status: () => 200 }; },
    url() { return currentUrl; },
    async title() { return "Research page"; },
    async screenshot() { return new Uint8Array([1, 2, 3]); },
    async waitForLoadState() {},
    async evaluate() {},
    getByRole() {
      const link = {
        first() { return link; },
        async getAttribute() { return clickHref; },
        async click() { currentUrl = new URL(clickHref, currentUrl).toString(); }
      };
      return link;
    },
    locator(selector) {
      if (selector === 'meta[name="description"]') return { getAttribute: async () => "A test page." };
      if (selector === "body") return { innerText: async () => "Visible page text." };
      if (selector === "a") return {
        evaluateAll: async callback => callback([{
          innerText: clickText,
          textContent: clickText,
          getAttribute: name => name === "href" ? clickHref : null,
          offsetWidth: 10,
          offsetHeight: 10,
          getClientRects: () => [{}]
        }]),
        nth: index => ({
          async click() {
            if (index !== 0) throw new Error("Unexpected anchor index.");
            currentUrl = new URL(clickHref, currentUrl).toString();
          }
        })
      };
      if (selector === "a[href]" || selector === "img[src]") return { evaluateAll: async () => [] };
      throw new Error("Unexpected locator: " + selector);
    }
  };
  const browser = {
    async newPage() { return page; },
    async close() { closeCount += 1; }
  };
  return {
    browser,
    getRouteHandler: () => routeHandler,
    getCloseCount: () => closeCount
  };
}

test("browser_open applies request allowlist and closes the browser after inspection", async () => {
  const fake = makeFakeBrowser();
  const tool = createBrowserOpenTool({
    browserBinding: {},
    allowedDomains: ["example.com"],
    launchImpl: async (_binding, options) => {
      assert.deepEqual(options.guardrails.allowedDomains, ["example.com", "*.example.com"]);
      return fake.browser;
    }
  });
  const result = await tool("https://example.com/research");
  assert.equal(result.status, 200);
  assert.equal(result.text, "Visible page text.");
  assert.equal(fake.getCloseCount(), 1);

  let allowedAction = "";
  await fake.getRouteHandler()({
    request: () => ({ url: () => "https://docs.example.com/script.js" }),
    continue: async () => { allowedAction = "continue"; },
    abort: async () => { allowedAction = "abort"; }
  });
  assert.equal(allowedAction, "continue");

  let blockedAction = "";
  await fake.getRouteHandler()({
    request: () => ({ url: () => "https://evil.example.net/collect" }),
    continue: async () => { blockedAction = "continue"; },
    abort: async () => { blockedAction = "abort"; }
  });
  assert.equal(blockedAction, "abort");
});

test("browser_open closes the browser when a redirect leaves the configured allowlist", async () => {
  const fake = makeFakeBrowser({ finalUrl: "https://outside.example.net/redirected" });
  const tool = createBrowserOpenTool({
    browserBinding: {},
    allowedDomains: ["example.com"],
    launchImpl: async () => fake.browser
  });
  await assert.rejects(() => tool("https://example.com/start"), /not in BROWSER_ALLOWED_DOMAINS/);
  assert.equal(fake.getCloseCount(), 1);
});


test("browser_open derives a per-run allowlist from prior research results", async () => {
  const fake = makeFakeBrowser({ finalUrl: "https://research.example.org/article" });
  const tool = createBrowserOpenTool({
    browserBinding: {},
    allowedDomains: [],
    launchImpl: async (_binding, options) => {
      assert.deepEqual(options.guardrails.allowedDomains, ["research.example.org"]);
      return fake.browser;
    }
  });
  const context = {
    search_1: {
      source: "Tavily",
      results: [{ title: "Research article", url: "https://research.example.org/article" }]
    }
  };
  const result = await tool("https://research.example.org/article", context);
  assert.equal(result.url, "https://research.example.org/article");
  assert.equal(fake.getCloseCount(), 1);

  await assert.rejects(
    () => tool("https://unrelated.example.net/article", context),
    /not in BROWSER_ALLOWED_DOMAINS/
  );
  await assert.rejects(
    () => tool("https://sub.research.example.org/article", context),
    /not in BROWSER_ALLOWED_DOMAINS/
  );
  await assert.rejects(
    () => tool("http://127.0.0.1/", {
      search_2: { results: [{ url: "http://127.0.0.1/" }] }
    }),
    /Private, local, and IP-literal/
  );
});


test("browser visual inspection uses a bounded screenshot and closes its browser session", async () => {
  const fake = makeFakeBrowser({ finalUrl: "https://charts.example.org/report" });
  let visionRequest;
  const tool = createBrowserVisualTool({
    browserBinding: {},
    allowedDomains: [],
    AI: {
      async run(model, request) {
        visionRequest = { model, request };
        return { response: "The visible line trends upward." };
      }
    },
    model: "vision-test-model",
    launchImpl: async (_binding, options) => {
      assert.deepEqual(options.guardrails.allowedDomains, ["charts.example.org"]);
      return fake.browser;
    }
  });
  const result = await tool(JSON.stringify({
    url: "https://charts.example.org/report",
    question: "What trend is visible in the chart?"
  }), {
    prior_search: { results: [{ url: "https://charts.example.org/report" }] }
  });
  assert.equal(result.observation, "The visible line trends upward.");
  assert.equal(visionRequest.model, "vision-test-model");
  assert.match(visionRequest.request.messages[1].content[1].image_url.url, /^data:image\/png;base64,/);
  assert.equal(fake.getCloseCount(), 1);
});


test("browser_task performs bounded link navigation, scrolling, extraction and cleanup", async () => {
  const fake = makeFakeBrowser();
  const tool = createBrowserTaskTool({
    browserBinding: {},
    allowedDomains: [],
    launchImpl: async (_binding, options) => {
      assert.deepEqual(options.guardrails.allowedDomains, ["research.example.org"]);
      return fake.browser;
    }
  });
  const result = await tool(JSON.stringify({
    url: "https://research.example.org/start",
    steps: [
      { action: "click", text: "Next page" },
      { action: "scroll", direction: "down" },
      { action: "extract" }
    ]
  }), {
    search: { results: [{ url: "https://research.example.org/start" }] }
  });
  assert.equal(result.actions.length, 4);
  assert.equal(result.actions[1].action, "click");
  assert.equal(result.actions[1].url, "https://research.example.org/next");
  assert.equal(result.actions[2].action, "scroll");
  assert.equal(result.actions[3].action, "extract");
  assert.equal(result.actions[3].text, "Visible page text.");
  assert.equal(fake.getCloseCount(), 1);
});


test("browser_limits reports acquisition capacity without exposing session IDs", async () => {
  const limitsMethod = async () => ({
    activeSessions: [{ id: "sensitive-session-id" }],
    maxConcurrentSessions: 2,
    allowedBrowserAcquisitions: 0,
    timeUntilNextAllowedBrowserAcquisition: 18000
  });
  Object.defineProperty(limitsMethod, "bind", { get() { throw new Error("RPC methods cannot be bound."); } });
  const tool = createBrowserLimitsTool({
    browserBinding: { limits: limitsMethod }
  });
  const result = await tool("");
  assert.equal(result.active_sessions, 1);
  assert.equal(result.max_concurrent_sessions, 2);
  assert.equal(result.allowed_browser_acquisitions, 0);
  assert.equal(result.time_until_next_acquisition_ms, 18000);
  assert.equal(JSON.stringify(result).includes("sensitive-session-id"), false);
  await assert.rejects(() => tool("unexpected"), /empty string/);
});


test("browser launch stops before acquisition when Browser Run reports no capacity", async () => {
  let launchAttempted = false;
  const tool = createBrowserOpenTool({
    browserBinding: {
      async limits() {
        return {
          activeSessions: [{ id: "active-session" }, { id: "another-session" }],
          maxConcurrentSessions: 2,
          allowedBrowserAcquisitions: 0,
          timeUntilNextAllowedBrowserAcquisition: 12000
        };
      }
    },
    allowedDomains: ["example.com"],
    launchImpl: async () => {
      launchAttempted = true;
      throw new Error("launch should not run when capacity is zero");
    }
  });
  await assert.rejects(() => tool("https://example.com"), /Browser Run capacity unavailable/);
  assert.equal(launchAttempted, false);
});


test("browser launch waits once for a short acquisition window when a slot is free", async () => {
  let checks = 0;
  let launched = false;
  const fake = makeFakeBrowser();
  const tool = createBrowserOpenTool({
    browserBinding: {
      async limits() {
        checks += 1;
        return checks === 1
          ? {
              activeSessions: [],
              maxConcurrentSessions: 2,
              allowedBrowserAcquisitions: 0,
              timeUntilNextAllowedBrowserAcquisition: 1
            }
          : {
              activeSessions: [],
              maxConcurrentSessions: 2,
              allowedBrowserAcquisitions: 1,
              timeUntilNextAllowedBrowserAcquisition: 0
            };
      }
    },
    allowedDomains: ["example.com"],
    launchImpl: async () => {
      launched = true;
      return fake.browser;
    }
  });
  const result = await tool("https://example.com");
  assert.equal(result.status, 200);
  assert.equal(checks, 2);
  assert.equal(launched, true);
  assert.equal(fake.getCloseCount(), 1);
});


test("browser launch honors Retry-After once for an HTTP 429 response", async () => {
  let attempts = 0;
  const fake = makeFakeBrowser();
  const tool = createBrowserOpenTool({
    browserBinding: {},
    allowedDomains: ["example.com"],
    launchImpl: async () => {
      attempts += 1;
      if (attempts === 1) {
        const error = new Error("Too many requests");
        error.status = 429;
        error.headers = { get: name => name === "Retry-After" ? "1" : null };
        throw error;
      }
      return fake.browser;
    }
  });
  const result = await tool("https://example.com");
  assert.equal(result.status, 200);
  assert.equal(attempts, 2);
  assert.equal(fake.getCloseCount(), 1);
});


test("browser launch uses updated binding limits when a 429 omits Retry-After", async () => {
  let limitsCalls = 0;
  let launchCalls = 0;
  const fake = makeFakeBrowser();
  const tool = createBrowserOpenTool({
    browserBinding: {
      async limits() {
        limitsCalls += 1;
        if (limitsCalls === 1 || limitsCalls === 3) {
          return {
            activeSessions: [],
            maxConcurrentSessions: 2,
            allowedBrowserAcquisitions: 1,
            timeUntilNextAllowedBrowserAcquisition: 0
          };
        }
        return {
          activeSessions: [],
          maxConcurrentSessions: 2,
          allowedBrowserAcquisitions: 0,
          timeUntilNextAllowedBrowserAcquisition: 1
        };
      }
    },
    allowedDomains: ["example.com"],
    launchImpl: async () => {
      launchCalls += 1;
      if (launchCalls === 1) {
        const error = new Error("Unable to create new browser: code: 429: message: Rate limit exceeded");
        error.status = 429;
        throw error;
      }
      return fake.browser;
    }
  });
  const result = await tool("https://example.com");
  assert.equal(result.status, 200);
  assert.equal(limitsCalls, 2);
  assert.equal(launchCalls, 2);
  assert.equal(fake.getCloseCount(), 1);
});


test("browser task blocks obvious destructive and account-changing link actions", () => {
  for (const [label, url] of [
    ["Delete account", "https://example.com/settings"],
    ["Continue", "https://example.com/account/delete?confirm=1"],
    ["Pay now", "https://example.com/checkout"],
    ["Next", "https://example.com/action?operation=transfer-funds"]
  ]) {
    assert.equal(isPotentiallyDestructiveBrowserLink(label, new URL(url)), true);
  }
  assert.equal(isPotentiallyDestructiveBrowserLink("Read the research", new URL("https://example.com/articles/research")), false);
  assert.equal(isPotentiallyDestructiveBrowserLink("Learn more", new URL("https://example.com/help")), false);
});

test("browser_task refuses a potentially destructive link before clicking it", async () => {
  const fake = makeFakeBrowser({ clickText: "Delete account", clickHref: "/settings" });
  const tool = createBrowserTaskTool({
    browserBinding: {},
    allowedDomains: [],
    launchImpl: async () => fake.browser
  });
  await assert.rejects(() => tool(JSON.stringify({
    url: "https://research.example.org/start",
    steps: [{ action: "click", text: "Delete account" }]
  }), {
    search: { results: [{ url: "https://research.example.org/start" }] }
  }), /potentially destructive or account-changing link/);
  assert.equal(fake.getCloseCount(), 1);
});

test("browser task matches visible anchor text after whitespace normalization", () => {
  const match = matchVisibleBrowserLink([
    { index: 0, text: "Hidden link", href: "https://example.com/hidden", visible: false },
    { index: 1, text: "  More\n information...  ", href: "https://www.iana.org/domains/example", visible: true },
    { index: 2, text: "More information...", href: "javascript:alert(1)", visible: true }
  ], "More information...");
  assert.equal(match.index, 1);
  assert.equal(match.href, "https://www.iana.org/domains/example");
  assert.throws(() => matchVisibleBrowserLink([], "Missing link"), /No visible link matched/);
});


test("browser URL validation rejects DNS-to-private hostname services", () => {
  assert.throws(() => validateBrowserUrl("https://127.0.0.1.nip.io/", ["127.0.0.1.nip.io"]));
  assert.throws(() => validateBrowserUrl("https://app.localtest.me/", ["app.localtest.me"]));
});
