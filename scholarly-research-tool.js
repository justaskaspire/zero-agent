/**
 * ZERO AGENT v0.7 — bounded multi-source scholarly research.
 * Uses only fixed public APIs from Crossref and Europe PMC.
 */
const CROSSREF_ENDPOINT = "https://api.crossref.org/v1/works";
const EUROPE_PMC_ENDPOINT = "https://www.ebi.ac.uk/europepmc/webservices/rest/search";
const MAX_QUERY_LENGTH = 160;
const MAX_BODY_CHARS = 400_000;
const TIMEOUT_MS = 8_000;

export function createScholarlyResearchTool({ fetchImpl = fetch } = {}) {
  return async function scholarlySearch(input, context = {}) {
    const parsed = parseQueryFilters(input.trim());
    const query = parsed.query;
    if (query.length < 3 || query.length > MAX_QUERY_LENGTH) {
      throw new Error("Scholarly research query must be between 3 and 160 characters.");
    }
    const [crossref, europePmc] = await Promise.all([
      fetchJson(buildCrossrefUrl(query, parsed.filters), fetchImpl, "Crossref", context.signal),
      fetchJson(buildEuropePmcUrl(query, parsed.filters), fetchImpl, "Europe PMC", context.signal)
    ]);
    if (!crossref.ok && !europePmc.ok) throw new Error("All scholarly research sources are unavailable.");
    return {
      query,
      retrieved_at: new Date().toISOString(),
      ...(parsed.filters ? { filters: parsed.filters } : {}),
      scope: "Scholarly metadata and article records only; this is not general web search.",
      sources: [
        { name: "Crossref", status: crossref.ok ? "ok" : "unavailable", results: crossref.results },
        { name: "Europe PMC", status: europePmc.ok ? "ok" : "unavailable", results: europePmc.results }
      ]
    };
  };
}

function buildCrossrefUrl(query, filters = null) {
  const url = new URL(CROSSREF_ENDPOINT);
  url.searchParams.set("query", query);
  url.searchParams.set("rows", "5");
  url.searchParams.set("select", "DOI,title,author,published,URL,type,container-title");
  if (filters) {
    const parts = [];
    if (filters.from_year) parts.push("from-pub-date:" + filters.from_year + "-01-01");
    if (filters.to_year) parts.push("until-pub-date:" + filters.to_year + "-12-31");
    if (parts.length) url.searchParams.set("filter", parts.join(","));
  }
  return url.toString();
}
function buildEuropePmcUrl(query, filters = null) {
  const url = new URL(EUROPE_PMC_ENDPOINT);
  url.searchParams.set("query", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("pageSize", "5");
  url.searchParams.set("resultType", "core");
  if (filters) {
    const from = (filters.from_year || 1900) + "-01-01";
    const to = (filters.to_year || 3000) + "-12-31";
    url.searchParams.set("query", "(" + query + ") AND FIRST_PDATE:[" + from + " TO " + to + "]");
  }
  return url.toString();
}

async function fetchJson(url, fetchImpl, sourceName, externalSignal = null) {
  const controller = new AbortController();
  const onAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal?.aborted) onAbort();
  else externalSignal?.addEventListener?.("abort", onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json", "User-Agent": "ZERO-AGENT/0.7 (public scholarly research prototype)" },
      redirect: "manual",
      signal: controller.signal
    });
    if (!response?.ok) return { ok: false, results: [] };
    const length = Number(response.headers?.get?.("content-length") || 0);
    if (length > MAX_BODY_CHARS) return { ok: false, results: [] };
    const raw = await readLimited(response, MAX_BODY_CHARS);
    const data = JSON.parse(raw);
    if (sourceName === "Crossref") return { ok: true, results: normalizeCrossref(data) };
    return { ok: true, results: normalizeEuropePmc(data) };
  } catch {
    return { ok: false, results: [] };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener?.("abort", onAbort);
  }
}


function parseQueryFilters(input) {
  let fromYear = null;
  let toYear = null;
  const query = input.replace(/\b(from|to):(\d{4})\b/gi, (_match, key, yearText) => {
    const year = Number(yearText);
    if (!Number.isInteger(year) || year < 1900 || year > 2100) throw new Error("Research year filters must be between 1900 and 2100.");
    if (key.toLowerCase() === "from") fromYear = year;
    else toYear = year;
    return " ";
  }).replace(/\s+/g, " ").trim();
  if (fromYear && toYear && fromYear > toYear) throw new Error("Research start year cannot be after the end year.");
  return {
    query,
    filters: fromYear || toYear ? {
      ...(fromYear ? { from_year: fromYear } : {}),
      ...(toYear ? { to_year: toYear } : {})
    } : null
  };
}

function normalizeCrossref(data) {
  const items = Array.isArray(data?.message?.items) ? data.message.items : [];
  return items.slice(0, 5).map(item => {
    const doi = typeof item.DOI === "string" && /^10\.\d{4,9}\/[\-._;()/:A-Z0-9]+$/i.test(item.DOI) ? item.DOI : null;
    const dateParts = item.published?.["date-parts"]?.[0];
    return {
      title: String(item.title?.[0] || "").slice(0, 240),
      authors: Array.isArray(item.author) ? item.author.slice(0, 5).map(a => [a.given, a.family].filter(Boolean).join(" ")).filter(Boolean) : [],
      year: Array.isArray(dateParts) && Number.isInteger(dateParts[0]) ? dateParts[0] : null,
      journal: String(item["container-title"]?.[0] || "").slice(0, 160),
      doi,
      url: doi ? "https://doi.org/" + encodeURI(doi) : null
    };
  }).filter(item => item.title);
}

function normalizeEuropePmc(data) {
  const items = Array.isArray(data?.resultList?.result) ? data.resultList.result : [];
  return items.slice(0, 5).map(item => {
    const pmid = typeof item.pmid === "string" && /^\d{1,12}$/.test(item.pmid) ? item.pmid : null;
    const pmcid = typeof item.pmcid === "string" && /^PMC\d{1,12}$/i.test(item.pmcid) ? item.pmcid : null;
    const doi = typeof item.doi === "string" && /^10\.\d{4,9}\/[\-._;()/:A-Z0-9]+$/i.test(item.doi) ? item.doi : null;
    const url = pmid ? "https://europepmc.org/article/MED/" + pmid
      : pmcid ? "https://europepmc.org/articles/" + pmcid
      : doi ? "https://doi.org/" + encodeURI(doi) : null;
    return {
      title: String(item.title || "").slice(0, 240),
      authors: String(item.authorString || "").slice(0, 300),
      year: /^\d{4}/.test(String(item.firstPublicationDate || "")) ? Number(String(item.firstPublicationDate).slice(0, 4)) : null,
      journal: String(item.journalTitle || "").slice(0, 160),
      abstract: String(item.abstractText || "").slice(0, 1200),
      doi, url
    };
  }).filter(item => item.title);
}

async function readLimited(response, maxChars) {
  if (!response.body?.getReader) {
    const text = await response.text();
    if (text.length > maxChars) throw new Error("Response too large.");
    return text;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      if (text.length > maxChars) {
        await reader.cancel();
        throw new Error("Response too large.");
      }
    }
    text += decoder.decode();
    if (text.length > maxChars) throw new Error("Response too large.");
    return text;
  } finally {
    reader.releaseLock();
  }
}
