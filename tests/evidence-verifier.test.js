import test from "node:test";
import assert from "node:assert/strict";
import { verifyEvidenceClaims, summarizeSourceDiversity } from "../evidence-verifier.js";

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
      claim: "The system completed 12 tests successfully.", answer_quote: "Twelve tests passed.",
      status: "supported",
      supporting_excerpts: [{ source_id: "ev_known1", excerpt: "The system completed 12 tests successfully." }],
      explanation: "The excerpt directly states the test count and outcome."
    }] }) }) }
  });
  assert.equal(verify.status, "assessed");
  assert.equal(verify.claims.length, 1);
  assert.deepEqual(verify.claims[0].supporting_source_ids, ["ev_known1"]);
  assert.equal(verify.claims[0].supporting_excerpts[0].excerpt, "The system completed 12 tests successfully.");
  assert.equal(verify.counts.supported, 1);
  assert.match(verify.note, /not independent proof/);
});

test("evidence verifier does not upgrade unknown statuses to supported", async () => {
  const verify = await verifyEvidenceClaims("Claim.", evidence, {
    AI: { run: async () => ({ response: JSON.stringify({ claims: [{
      claim: "Claim", answer_quote: "Claim.",
      status: "certain",
      supporting_excerpts: [{ source_id: "ev_known1", excerpt: "The system completed 12 tests successfully." }]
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
      claim: "A claim based only on a title.", answer_quote: "Claim.",
      status: "supported",
      supporting_excerpts: [{ source_id: "ev_title1", excerpt: "Relevant title" }]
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
      claim: "A claim attributed only to a search snippet.", answer_quote: "Claim.",
      status: "supported",
      supporting_excerpts: [{ source_id: "ev_discovery_only", excerpt: "A search snippet that repeats the claim." }]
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


test("source diversity counts original hostnames without claiming independent ownership", () => {
  const summary = summarizeSourceDiversity([
    ...evidence,
    { source_id: "ev_same_host", url: "https://example.com/another-report", excerpt: "Another page." },
    { source_id: "ev_second_host", url: "https://research.example.org/report", excerpt: "A separate page." },
    { source_id: "ev_discovery", url: "https://discovery.example.net/", discovery_only: true }
  ]);
  assert.equal(summary.original_page_records, 3);
  assert.equal(summary.distinct_source_urls, 3);
  assert.equal(summary.distinct_hostnames, 2);
  assert.equal(summary.assessment, "multiple_hostnames_heuristic_only");
  assert.match(summary.limitation, /does not establish independent ownership/);
});

test("evidence review prompt warns that multiple hostnames do not prove independent corroboration", async () => {
  let prompt = "";
  const verify = await verifyEvidenceClaims("Claim.", [
    ...evidence,
    { source_id: "ev_second", provider: "Another site", title: "Another report", excerpt: "A different excerpt.", url: "https://research.example.org/report" }
  ], {
    AI: { run: async (_model, request) => {
      prompt = request.messages[1].content;
      return { response: JSON.stringify({ claims: [] }) };
    } }
  });
  assert.equal(verify.status, "assessed");
  assert.match(prompt, /Different hostnames are only a discovery clue/);
  assert.match(prompt, /not proof of independent ownership/);
  assert.equal(verify.source_diversity.distinct_hostnames, 2);
});


test("one-host evidence is explicitly reported as insufficient for multi-host corroboration", async () => {
  let prompt = "";
  const verify = await verifyEvidenceClaims("Claim.", [
    { source_id: "ev_a", provider: "Publisher", title: "Article A", excerpt: "Evidence A.", url: "https://publisher.example/a" },
    { source_id: "ev_b", provider: "Publisher", title: "Article B", excerpt: "Evidence B.", url: "https://publisher.example/b" }
  ], {
    AI: { run: async (_model, request) => {
      prompt = request.messages[1].content;
      return { response: JSON.stringify({ claims: [] }) };
    } }
  });
  assert.equal(verify.source_diversity.distinct_hostnames, 1);
  assert.equal(verify.source_diversity.assessment, "single_hostname_only");
  assert.match(prompt, /only one hostname/);
});


test("evidence review receives retrieval timestamps but does not confuse them with publication dates", async () => {
  let prompt = "";
  await verifyEvidenceClaims("A current factual claim.", [{
    source_id: "ev_recent",
    provider: "Original source",
    title: "Current report",
    excerpt: "The report states the current figure.",
    year: 2024,
    retrieved_at: "2026-11-29T10:00:00.000Z",
    url: "https://example.org/report"
  }], {
    AI: { run: async (_model, request) => {
      prompt = request.messages[1].content;
      return { response: JSON.stringify({ claims: [] }) };
    } }
  });
  assert.match(prompt, /retrieved_at/);
  assert.match(prompt, /Do not assume a retrieval timestamp is the publication or last-updated date/);
  assert.match(prompt, /2026-11-29T10:00:00.000Z/);
});


test("evidence verifier preserves explicit contradicted status and cited conflict evidence", async () => {
  const verify = await verifyEvidenceClaims("The policy started in 2025.", [
    { source_id: "ev_a", provider: "Official archive", title: "Archived policy", excerpt: "The policy started in 2024.", url: "https://archive.example/policy" },
    { source_id: "ev_b", provider: "Official update", title: "Policy update", excerpt: "The policy started in 2025.", url: "https://updates.example/policy" }
  ], {
    AI: { run: async () => ({ response: JSON.stringify({ claims: [{
      claim: "The policy started in 2025.", answer_quote: "The policy started in 2025.",
      status: "contradicted",
      supporting_excerpts: [
        { source_id: "ev_a", excerpt: "The policy started in 2024." },
        { source_id: "ev_b", excerpt: "The policy started in 2025." }
      ],
      explanation: "The supplied original-source excerpts state different start years."
    }] }) }) }
  });
  assert.equal(verify.status, "assessed");
  assert.equal(verify.counts.contradicted, 1);
  assert.equal(verify.claims[0].status, "contradicted");
  assert.deepEqual(verify.claims[0].supporting_source_ids, ["ev_a", "ev_b"]);
});

test("evidence verifier rejects fabricated or paraphrased supporting excerpts", async () => {
  const verify = await verifyEvidenceClaims("A factual claim.", evidence, {
    AI: { run: async () => ({ response: JSON.stringify({ claims: [{
      claim: "A factual claim.", answer_quote: "A factual claim.", status: "supported",
      supporting_excerpts: [{ source_id: "ev_known1", excerpt: "The system completed twelve tests successfully." }]
    }] }) }) }
  });
  assert.equal(verify.claims[0].status, "unclear");
  assert.deepEqual(verify.claims[0].supporting_source_ids, []);
  assert.deepEqual(verify.claims[0].supporting_excerpts, []);
});

test("evidence verifier accepts whitespace-normalized exact excerpt quotes", async () => {
  const verify = await verifyEvidenceClaims("Twelve tests passed.", evidence, {
    AI: { run: async () => ({ response: JSON.stringify({ claims: [{
      claim: "The system completed 12 tests successfully.", answer_quote: "Twelve tests passed.", status: "supported",
      supporting_excerpts: [{ source_id: "ev_known1", excerpt: "The system completed 12 tests\n successfully." }]
    }] }) }) }
  });
  assert.equal(verify.claims[0].status, "supported");
  assert.deepEqual(verify.claims[0].supporting_source_ids, ["ev_known1"]);
});


test("evidence verifier downgrades claims that cannot be traced to an exact draft quote", async () => {
  const verify = await verifyEvidenceClaims("The sky is blue.", evidence, {
    AI: { run: async () => ({ response: JSON.stringify({ claims: [{
      claim: "A fabricated statement about the system.",
      answer_quote: "The system has 900 users.",
      status: "supported",
      supporting_excerpts: [{ source_id: "ev_known1", excerpt: "The system completed 12 tests successfully." }]
    }] }) }) }
  });
  assert.equal(verify.claims[0].status, "unclear");
  assert.equal(verify.claims[0].answer_quote, "");
});
