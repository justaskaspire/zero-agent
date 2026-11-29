/**
 * ZERO AGENT v1.3 — deterministic execution-quality metadata.
 * This reports observable runtime checks; it is not a factuality score.
 */
export function buildQualityReport(execution, citationAudit = null, evidenceVerification = null) {
  const completed = Number(execution?.execution?.completed || 0);
  const total = Number(execution?.execution?.total || 0);
  const ledger = Array.isArray(execution?.evidence_ledger) ? execution.evidence_ledger : [];
  const evidenceCount = ledger.length;
  const discoveryOnlyCount = ledger.filter(item => item?.discovery_only === true).length;
  const originalEvidenceCount = evidenceCount - discoveryOnlyCount;
  const invalidCitations = Array.isArray(citationAudit?.invalid_ids) ? citationAudit.invalid_ids.length : 0;
  const sourceDiversity = evidenceVerification?.source_diversity || null;
  const validCitations = Array.isArray(citationAudit?.valid_ids) ? citationAudit.valid_ids.length : 0;
  return {
    execution_complete: execution?.action === "autonomous",
    tasks_completed: completed,
    tasks_total: total,
    evidence_records: evidenceCount,
    original_page_evidence_records: originalEvidenceCount,
    discovery_only_records: discoveryOnlyCount,
    valid_source_citations: validCitations,
    invalid_source_citations: invalidCitations,
    evidence_verification_status: evidenceVerification?.status || "not_run",
    evidence_claims_assessed: Array.isArray(evidenceVerification?.claims) ? evidenceVerification.claims.length : 0,
    source_diversity: sourceDiversity,
    recovery_attempted: Boolean(execution?.recovery_attempted),
    recovery_succeeded: Boolean(execution?.recovery_succeeded),
    limits: [
      "Source IDs are checked against retrieved records.",
      "Search discovery snippets are not claim-supporting evidence; original page excerpts are required.",
      "Citation validation does not independently prove factual claims.",
      "Live model accuracy requires separate human evaluation.",
      "Distinct hostnames are a discovery heuristic, not proof of independent sources."
    ]
  };
}
