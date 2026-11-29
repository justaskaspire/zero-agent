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
