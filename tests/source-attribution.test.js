import test from "node:test";
import assert from "node:assert/strict";
import { auditAndAppendSources } from "../source-attribution.js";

const ledger = [
  { source_id: "ev_abc123", provider: "Wikipedia", title: "Photosynthesis", excerpt: "Plants use light energy to convert carbon dioxide and water into sugars.", year: 2025, retrieved_at: "2026-11-29T09:00:00.000Z", url: "https://en.wikipedia.org/wiki/Photosynthesis" },
  { source_id: "ev_def456", provider: "Crossref", title: "Plant science", excerpt: "A research abstract describing plant science.", doi: "10.1234/plant.1" }
];

test("source attribution preserves valid IDs and appends retrieved source records", () => {
  const output = auditAndAppendSources("Plants use light [ev_abc123].", ledger);
  assert.match(output.result, /\[ev_abc123\]/);
  assert.match(output.result, /https:\/\/en\.wikipedia\.org/);
  assert.match(output.result, /retrieved 2026-11-29T09:00:00\.000Z/);
  assert.deepEqual(output.citation_audit.valid_ids, ["ev_abc123"]);
  assert.deepEqual(output.citation_audit.invalid_ids, []);
});

test("source attribution removes fabricated IDs and reports them", () => {
  const output = auditAndAppendSources("Claim [ev_notreal] and evidence [ev_abc123].", ledger);
  assert.doesNotMatch(output.result, /ev_notreal/);
  assert.deepEqual(output.citation_audit.invalid_ids, ["ev_notreal"]);
  assert.deepEqual(output.citation_audit.valid_ids, ["ev_abc123"]);
});

test("source attribution rejects discovery-only and excerptless citation IDs", () => {
  const records = [
    ...ledger,
    {
      source_id: "ev_discovery1",
      provider: "DuckDuckGo Lite",
      title: "Search snippet",
      excerpt: "A search snippet is not original page evidence.",
      url: "https://example.org/",
      discovery_only: true
    },
    {
      source_id: "ev_titleonly1",
      provider: "Test",
      title: "Title only",
      url: "https://example.net/"
    }
  ];
  const output = auditAndAppendSources(
    "Claim [ev_discovery1] and title-only [ev_titleonly1], with source [ev_abc123].",
    records
  );
  assert.deepEqual(output.citation_audit.invalid_ids, ["ev_discovery1", "ev_titleonly1"]);
  assert.deepEqual(output.citation_audit.valid_ids, ["ev_abc123"]);
  const answerText = output.result.split("Research records consulted:")[0];
  assert.doesNotMatch(answerText, /\[ev_discovery1\]|\[ev_titleonly1\]/);
  assert.match(output.result, /discovery only — not verified/);
  assert.match(output.result, /metadata only — no excerpt/);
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


test("source appendix includes cited records even when they appear after the first eight", () => {
  const records = Array.from({ length: 12 }, (_, index) => ({
    source_id: "ev_source" + String(index).padStart(2, "0"),
    provider: "Research provider",
    title: "Research source " + index,
    excerpt: "Evidence excerpt " + index + ".",
    url: "https://example.org/source-" + index
  }));
  const output = auditAndAppendSources("Claim [ev_source11].", records);
  assert.deepEqual(output.citation_audit.valid_ids, ["ev_source11"]);
  assert.match(output.result, /Research source 11/);
  assert.match(output.result, /https:\/\/example\.org\/source-11/);
});
