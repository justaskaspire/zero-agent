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
  const citedRecords = valid.map(id => known.get(id)).filter(Boolean);
  const selected = [...citedRecords];
  for (const item of evidenceLedger) {
    if (selected.length >= Math.max(8, citedRecords.length)) break;
    if (!selected.includes(item)) selected.push(item);
  }
  const sourceNumbers = new Map(selected.map((item, index) => [item.source_id, index + 1]));
  let cleaned = answer.replace(/\[(ev_[a-z0-9]+)\]/g, (match, id) => {
    const item = known.get(id);
    if (!item) return "";
    const number = sourceNumbers.get(id);
    try {
      const url = new URL(item.url);
      return url.protocol === "https:" ? `[${number}](${url.href})` : `[${number}]`;
    } catch { return `[${number}]`; }
  });
  const appendix = selected.map(item => {
    const number = sourceNumbers.get(item.source_id);
    const details = [
      item.provider,
      Number.isInteger(item.year) ? item.year : null,
      item.discovery_only === true ? "discovery only" :
      !(typeof item.excerpt === "string" && item.excerpt.trim()) ? "metadata only" : null
    ].filter(Boolean).join(" · ");
    let reference = `[${number}]`;
    try {
      const url = new URL(item.url);
      if (url.protocol === "https:") reference = `[${number}](${url.href})`;
    } catch {}
    return `- ${reference} ${item.title}${details ? " · " + details : ""}`;
  }).join("\n");
  cleaned = cleaned.trim() + (appendix ? "\n\n**Sources**\n" + appendix : "");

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
