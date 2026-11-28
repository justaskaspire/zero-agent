import test from "node:test";
import assert from "node:assert/strict";
import { auditAndAppendSources } from "../source-attribution.js";

const ledger = [
  { source_id: "ev_abc123", provider: "Wikipedia", title: "Photosynthesis", year: 2025, url: "https://en.wikipedia.org/wiki/Photosynthesis" },
  { source_id: "ev_def456", provider: "Crossref", title: "Plant science", doi: "10.1234/plant.1" }
];

test("source attribution preserves valid IDs and appends retrieved source records", () => {
  const output = auditAndAppendSources("Plants use light [ev_abc123].", ledger);
  assert.match(output.result, /\[ev_abc123\]/);
  assert.match(output.result, /https:\/\/en\.wikipedia\.org/);
  assert.deepEqual(output.citation_audit.valid_ids, ["ev_abc123"]);
  assert.deepEqual(output.citation_audit.invalid_ids, []);
});

test("source attribution removes fabricated IDs and reports them", () => {
  const output = auditAndAppendSources("Claim [ev_notreal] and evidence [ev_abc123].", ledger);
  assert.doesNotMatch(output.result, /ev_notreal/);
  assert.deepEqual(output.citation_audit.invalid_ids, ["ev_notreal"]);
  assert.deepEqual(output.citation_audit.valid_ids, ["ev_abc123"]);
});

test("source attribution reports available records when answer has no citations", () => {
  const output = auditAndAppendSources("A short answer.", ledger);
  assert.deepEqual(output.citation_audit.cited_ids, []);
  assert.equal(output.citation_audit.sources_available, 2);
  assert.match(output.result, /Research records consulted/);
});

test("source attribution leaves answers unchanged when there is no evidence", () => {
  const output = auditAndAppendSources("General answer.", []);
  assert.equal(output.result, "General answer.");
  assert.equal(output.citation_audit.sources_available, 0);
});
