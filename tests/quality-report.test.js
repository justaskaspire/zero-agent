import test from "node:test";
import assert from "node:assert/strict";
import { buildQualityReport } from "../quality-report.js";

test("quality report exposes measurable execution and source checks without claiming factual verification", () => {
  const report = buildQualityReport({
    action: "autonomous",
    execution: { completed: 3, total: 3 },
    evidence_ledger: [{ source_id: "ev_a" }, { source_id: "ev_search", discovery_only: true }],
    recovery_attempted: true,
    recovery_succeeded: true
  }, { valid_ids: ["ev_a"], invalid_ids: [] });
  assert.equal(report.execution_complete, true);
  assert.equal(report.tasks_completed, 3);
  assert.equal(report.evidence_records, 2);
  assert.equal(report.original_page_evidence_records, 1);
  assert.equal(report.discovery_only_records, 1);
  assert.equal(report.valid_source_citations, 1);
  assert.equal(report.recovery_succeeded, true);
  assert.match(report.limits.join(" "), /discovery snippets are not claim-supporting evidence/);
  assert.match(report.limits.join(" "), /does not independently prove factual claims/);
});

test("quality report records incomplete execution and invalid source IDs", () => {
  const report = buildQualityReport({
    action: "failed",
    execution: { completed: 1, total: 2 },
    evidence_ledger: []
  }, { valid_ids: [], invalid_ids: ["ev_fake"] });
  assert.equal(report.execution_complete, false);
  assert.equal(report.tasks_completed, 1);
  assert.equal(report.invalid_source_citations, 1);
});


test("quality report includes source-diversity limits without treating hostnames as proof", () => {
  const report = buildQualityReport({
    action: "autonomous",
    execution: { completed: 1, total: 1 },
    evidence_ledger: [{ source_id: "ev_a" }]
  }, null, {
    status: "assessed",
    claims: [],
    source_diversity: {
      distinct_hostnames: 1,
      assessment: "single_hostname_only"
    }
  });
  assert.equal(report.source_diversity.distinct_hostnames, 1);
  assert.match(report.limits.join(" "), /not proof of independent sources/);
});
