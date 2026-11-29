import test from "node:test";
import assert from "node:assert/strict";
import { verifyEvidenceClaims } from "../evidence-verifier.js";

const evidence = [{
  source_id: "ev_known1",
  provider: "Test source",
  title: "Test article",
  excerpt: "The system completed 12 tests successfully.",
  url: "https://example.com/test"
}];

test("evidence verifier normalizes claims and filters invented source IDs", async () => {
  const verify = await verifyEvidenceClaims("Twelve tests passed.", evidence, {
    AI: { run: async () => ({ response: JSON.stringify({ claims: [{
      claim: "The system completed 12 tests successfully.",
      status: "supported",
      supporting_source_ids: ["ev_known1", "ev_fake999"],
      explanation: "The excerpt directly states the test count and outcome."
    }] }) }) }
  });
  assert.equal(verify.status, "assessed");
  assert.equal(verify.claims.length, 1);
  assert.deepEqual(verify.claims[0].supporting_source_ids, ["ev_known1"]);
  assert.equal(verify.counts.supported, 1);
  assert.match(verify.note, /not independent proof/);
});

test("evidence verifier does not upgrade unknown statuses to supported", async () => {
  const verify = await verifyEvidenceClaims("Claim.", evidence, {
    AI: { run: async () => ({ response: JSON.stringify({ claims: [{
      claim: "Claim",
      status: "certain",
      supporting_source_ids: ["ev_known1"]
    }] }) }) }
  });
  assert.equal(verify.claims[0].status, "unclear");
});

test("evidence verifier returns unavailable for malformed model output", async () => {
  const verify = await verifyEvidenceClaims("Claim.", evidence, {
    AI: { run: async () => ({ response: "not json" }) }
  });
  assert.equal(verify.status, "unavailable");
  assert.deepEqual(verify.claims, []);
});

test("evidence verifier skips when no evidence is available", async () => {
  const verify = await verifyEvidenceClaims("Claim.", [], {
    AI: { run: async () => ({ response: "{}" }) }
  });
  assert.equal(verify.status, "skipped");
});

test("evidence verifier downgrades supported claims without excerpt-backed citations", async () => {
  const titleOnly = [{ source_id: "ev_title1", provider: "Test", title: "Relevant title", excerpt: "" }];
  const verify = await verifyEvidenceClaims("Claim.", titleOnly, {
    AI: { run: async () => ({ response: JSON.stringify({ claims: [{
      claim: "A claim based only on a title.",
      status: "supported",
      supporting_source_ids: ["ev_title1"]
    }] }) }) }
  });
  assert.equal(verify.claims[0].status, "unclear");
  assert.deepEqual(verify.claims[0].supporting_source_ids, []);
});


test("evidence verifier cannot cite a discovery-only snippet when original evidence also exists", async () => {
  const records = [
    ...evidence,
    {
      source_id: "ev_discovery_only",
      provider: "DuckDuckGo Lite",
      title: "Search result snippet",
      excerpt: "A search snippet that repeats the claim.",
      url: "https://example.org/result",
      discovery_only: true
    }
  ];
  const verify = await verifyEvidenceClaims("Claim.", records, {
    AI: { run: async () => ({ response: JSON.stringify({ claims: [{
      claim: "A claim attributed only to a search snippet.",
      status: "supported",
      supporting_source_ids: ["ev_discovery_only"]
    }] }) }) }
  });
  assert.equal(verify.status, "assessed");
  assert.equal(verify.claims[0].status, "unclear");
  assert.deepEqual(verify.claims[0].supporting_source_ids, []);
});

test("evidence verifier never treats search discovery snippets as claim support", async () => {
  let modelCalls = 0;
  const verify = await verifyEvidenceClaims("A factual claim from a search snippet.", [{
    source_id: "ev_discovery",
    provider: "DuckDuckGo Lite",
    title: "Search result",
    excerpt: "A search snippet that may be incomplete.",
    url: "https://example.com/",
    discovery_only: true
  }], {
    AI: { run: async () => { modelCalls += 1; return { response: "{}" }; } }
  });
  assert.equal(verify.status, "skipped");
  assert.match(verify.reason, /Only search discovery snippets/);
  assert.equal(modelCalls, 0);
});
