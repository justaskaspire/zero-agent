/**
 * ZERO AGENT v1.2 — source citation validation and readable source appendix.
 * This validates source identifiers, not the truth of every natural-language claim.
 */
export function auditAndAppendSources(answer, evidenceLedger = []) {
  if (typeof answer !== "string" || !Array.isArray(evidenceLedger) || evidenceLedger.length === 0) {
    return { result: answer, citation_audit: { cited_ids: [], valid_ids: [], invalid_ids: [], sources_available: Array.isArray(evidenceLedger) ? evidenceLedger.length : 0 } };
  }
  const known = new Map(evidenceLedger
    .filter(item => item && typeof item.source_id === "string" &&
      item.discovery_only !== true && typeof item.excerpt === "string" && item.excerpt.trim())
    .map(item => [item.source_id, item]));
  const cited = [...new Set([...answer.matchAll(/\[(ev_[a-z0-9]+)\]/g)].map(match => match[1]))];
  const valid = cited.filter(id => known.has(id));
  const invalid = cited.filter(id => !known.has(id));
  let cleaned = answer.replace(/\[(ev_[a-z0-9]+)\]/g, (match, id) => known.has(id) ? match : "");
  // Every valid cited source must appear in the appendix, even when it is
  // later in the ledger. Then add up to eight uncited context records.
  const citedRecords = valid.map(id => known.get(id)).filter(Boolean);
  const selected = [...citedRecords];
  for (const item of evidenceLedger) {
    if (selected.length >= Math.max(8, citedRecords.length)) break;
    if (!selected.includes(item)) selected.push(item);
  }
  const appendix = selected.map(item => {
    const details = [
      item.provider,
      Number.isInteger(item.year) ? item.year : null,
      typeof item.retrieved_at === "string" && Number.isFinite(Date.parse(item.retrieved_at))
        ? "retrieved " + new Date(item.retrieved_at).toISOString()
        : null,
      item.discovery_only === true ? "discovery only — not verified" :
      !(typeof item.excerpt === "string" && item.excerpt.trim()) ? "metadata only — no excerpt" : null
    ].filter(Boolean).join(" · ");
    return `[${item.source_id}] ${item.title}${details ? " — " + details : ""}${item.url ? "\n" + item.url : item.doi ? "\nDOI: " + item.doi : ""}`;
  }).join("\n");
  cleaned = cleaned.trim() + "\n\nResearch records consulted:\n" + appendix;
  return {
    result: cleaned,
    citation_audit: {
      cited_ids: cited,
      valid_ids: valid,
      invalid_ids: invalid,
      sources_available: evidenceLedger.length,
      note: "Source IDs are checked against retrieved records; this does not independently prove every claim."
    }
  };
}
