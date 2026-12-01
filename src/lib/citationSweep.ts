// Tested Citation Sweeps — analytical core (WO-1).
//
// This module is the DETERMINISTIC heart of the citation-sweep feature: given
// the raw answers an engine returned for a query panel, it decides — by grounded
// string/host matching, never by an LLM — whether the client was cited, which
// competitors were "cited instead", and rolls the N runs up into the three-layer
// answer model:
//
//   Retrievability  = branded/navigational query cite-rate  (should be ~100%)
//   Citation Win    = unbranded category query cite-rate    (the competitive metric)
//
// Fidelity (does the answer match the client's truth record) is WO-2 and lives
// elsewhere. Cost is computed by each engine adapter (it knows its own token
// pricing) and only summed here.
//
// Design rule (mirrors the rest of this codebase): the LLM produces the ANSWER
// TEXT; this module never asks an LLM whether a citation happened — a citation is
// the client's domain/brand appearing in a SOURCE the engine actually retrieved,
// or named in the answer text in a clause that is NOT a "couldn't find it" clause.
// That last guard matters: engines routinely echo the domain straight back from
// the question ("I couldn't find reliable information about quizshowdown.live")
// while disclaiming any knowledge of it — a literal-substring test scores that as
// 100% retrievable, which is exactly backwards. See scoreRun + NOT_FOUND_PHRASES.
// The rule keeps the headline numbers reproducible and defensible ("run the query
// yourself — you'll get what our report says").

export type Engine = 'claude' | 'openai' | 'perplexity' | 'gemini' | 'grok';
export type QueryType = 'branded' | 'category';

/** A competitor to watch for in "cited instead" lists. */
export interface Competitor {
  name: string;
  /** Optional registrable domain, e.g. "competitor.com". */
  domain?: string;
}

/** One engine × query × run — the atomic unit an adapter produces. */
export interface SweepRunResult {
  engine: Engine;
  query: string;
  queryType: QueryType;
  runIndex: number;
  /** The engine's full answer text (stored verbatim for the transcript drill-down). */
  transcript: string;
  /** Source/citation URLs the engine returned (Perplexity/grounded answers). */
  sources: string[];
  /** Per-run API cost in USD, computed by the adapter from token usage. */
  costUsd: number;
  /** Populated by scoreRun(); absent on the raw adapter output. */
  cited?: boolean;
  /** Whether the client's own DOMAIN (not just its brand name) was cited — the
   *  engine surfaced aeoanalyzers.com specifically. Powers Owned Citation Rate. */
  domainCited?: boolean;
  citedCompetitors?: string[];
  /** True when the engine's answer was CUT OFF by its output-token cap (the adapter
   *  saw finish_reason=length / stop_reason=max_tokens / MAX_TOKENS, or the text ends
   *  mid-sentence). A truncated answer is unmeasured, not measured-zero — it is
   *  EXCLUDED from every scored metric and badged in the UI (WO-QA-003 A1). */
  truncated?: boolean;
  /** Whether the engine actually searched the web for this answer, or answered from
   *  its weights alone. Only `search-grounded` runs count toward citation-win /
   *  owned-citation; `model-prior` runs are reported as a separate "model-prior
   *  visibility" metric (WO-QA-003 A2). Absent = treat as grounded (back-compat). */
  grounding?: 'search-grounded' | 'model-prior' | 'indeterminate';
  /** True when the engine's search RAN but did not find the client's own site — the
   *  answer explicitly says "don't show / couldn't find / no results for <domain>" and
   *  the client's domain is NOT among the sources (only near-name collisions are). Such
   *  a run is a branded MISS ("search ran, site not found"), never a retrieval — even if
   *  a later clause echoes the brand name for a different entity (WO-AEO-SWEEP-MEMORY-001). */
  siteNotFound?: boolean;
  /** True when the engine CALL itself failed (HTTP 429/5xx, timeout, missing key)
   *  and no answer was produced. Like a truncation, an errored run is UNMEASURED,
   *  not measured-zero — EXCLUDED from every scored metric and badged in the UI
   *  (WO-AEO-SWEEP-MEMORY-001). Set by run-sweep on the catch path; also detected
   *  retroactively from the stored "[error: …]" sentinel transcript so saved views
   *  of pre-fix sweeps are corrected too. */
  errored?: boolean;
}

export interface EngineAggregate {
  engine: Engine;
  brandedRuns: number;
  brandedCited: number;
  /** Retrievability: branded cite-rate %, 0–100. Health metric (target ~100). */
  retrievabilityPct: number;
  categoryRuns: number;
  categoryCited: number;
  /** Citation Win: category cite-rate %, 0–100. The competitive metric. */
  citationWinPct: number;
  /** "Cited instead": competitor name → number of runs it appeared in. */
  competitorCounts: Record<string, number>;
  costUsd: number;
  /** Runs excluded from this engine's scores because the answer was cut off. */
  truncatedRuns: number;
  /** True when > `TRUNCATION_BLOCK_RATIO` of this engine's attempted runs were
   *  truncated — the column is unreliable and the UI should not present its score
   *  as a real measurement (WO-QA-003 A1). */
  truncatedBlocked: boolean;
  /** Category runs where the engine answered from weights (no web search) — kept
   *  out of citationWinPct and reported separately (WO-QA-003 A2). */
  modelPriorRuns: number;
  /** Runs where the engine CALL failed (429/5xx/timeout) — excluded from every score,
   *  like truncations. Badged "N of M runs errored — excluded" (WO-AEO-SWEEP-MEMORY-001). */
  erroredRuns: number;
  /** Of those, how many failed again on their one retry (WO-010 C): "errored after retry". */
  erroredAfterRetry?: number;
  /** True when NO valid (non-errored, non-truncated) run remains to score this engine —
   *  the UI renders "insufficient valid runs", never a percentage. */
  insufficientValid: boolean;
}

export interface SweepSummary {
  engines: EngineAggregate[];
  totalRuns: number;
  totalCostUsd: number;
  /** Competitors displacing the client, most-frequent first (across all engines). */
  topCompetitors: { name: string; count: number }[];
}

/** Normalize a URL or bare domain to a lowercased registrable host: strips
 *  protocol, `www.`, path, port. `"https://www.Foo.com/x"` → `"foo.com"`. */
export function normalizeDomain(input: string): string {
  let s = String(input || '').trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, ''); // protocol
  s = s.replace(/^www\./, '');
  s = s.split('/')[0]; // path
  s = s.split('?')[0].split('#')[0];
  s = s.split(':')[0]; // port
  return s;
}

/** The host of a URL, normalized like normalizeDomain (empty string if unparseable). */
function hostOf(url: string): string {
  return normalizeDomain(url);
}

/** True if `host` (registrable) equals or is a parent of any source URL's host.
 *  "blog.foo.com" in sources matches host "foo.com". */
function hostInSources(sources: string[], host: string): boolean {
  return !!host && (sources || []).some((u) => {
    const h = hostOf(u);
    return h === host || h.endsWith('.' + host);
  });
}

/** Escape a string for use inside a RegExp. */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True if `needle` appears in `text` as a whole word (case-insensitive). Used
 *  for brand/competitor NAME matching — substring matching would false-positive
 *  ("Ford" inside "afford"). Domains are matched separately as substrings. */
export function containsWord(text: string, needle: string): boolean {
  const n = String(needle || '').trim();
  if (!n) return false;
  // \b is unreliable around non-word chars in a brand ("Ben & Jerry's"); anchor
  // on a non-alphanumeric boundary instead so multi-word brands still match.
  const rx = new RegExp(`(^|[^a-z0-9])${escapeRegExp(n.toLowerCase())}([^a-z0-9]|$)`, 'i');
  return rx.test(String(text || '').toLowerCase());
}

/** True if `domain` (registrable host) appears in the answer text or any source
 *  host. Sub-domain sources count ("blog.foo.com" matches "foo.com"). */
export function domainCited(text: string, sources: string[], domain: string): boolean {
  const d = normalizeDomain(domain);
  if (!d) return false;
  if (String(text || '').toLowerCase().includes(d)) return true;
  return (sources || []).some((u) => {
    const h = hostOf(u);
    return h === d || h.endsWith('.' + d);
  });
}

// Phrases that mean the engine could NOT find, or is unsure about, the subject.
// A brand/domain string sitting inside a clause like this is a retrieval FAILURE,
// not a citation — the engine is typically echoing the domain back from the
// question while saying it can't find it. Kept as lowercased substrings (matched
// after apostrophe-normalization) so the list is easy to read, extend, and test.
// (Real WO-1 finding: Claude reported 8/8 branded retrievability on answers that
// explicitly said it couldn't find reliable information about the site.)
const NOT_FOUND_PHRASES = [
  "couldn't find", 'could not find', 'cannot find', "can't find", 'can not find',
  "couldn't locate", 'could not locate', 'unable to find', 'unable to locate',
  'unable to verify', 'unable to confirm', 'unable to determine', 'not able to find',
  'not able to locate', "wasn't able to find", 'was not able to find', "didn't find",
  'did not find', "couldn't verify", 'could not verify', "couldn't confirm",
  'could not confirm', 'no information about', 'no information on', 'no reliable information',
  'no details about', 'no record of', 'no results for', 'not familiar with',
  "i'm not familiar", 'unfamiliar with', "doesn't appear", 'does not appear',
  "doesn't seem", 'does not seem', "doesn't exist", 'does not exist', 'no such',
  'not sure whether', 'not sure if', 'unclear whether', 'unclear if',
  "don't have information", 'do not have information', "couldn't find any",
  'could not find any', "i don't have", 'i do not have',
  // Dogfood-surfaced patterns (AEO-on-itself sweep, 2026-07-30): engines that
  // hedge or ask for clarification while echoing the brand back.
  'cannot confirm', "can't confirm", 'can not confirm', "don't see", 'do not see',
  "didn't see", 'did not see', "don't mention", 'does not mention', "doesn't mention",
  "don't show", 'does not show', "doesn't show", 'no specific information',
  'not a specific product', "isn't a specific product", 'is not a specific product',
  'not a product name', "couldn't find a specific", 'could not find a specific',
  "don't see a specific", 'no specific tool', "isn't a specific tool",
  'clarify what tool', 'clarify which', 'could you clarify', 'which specific tool',
  "don't have specific information", 'not sure what',
  // Clarifying-question echoes: the engine restates the domain only to ASK what it is
  // (search ran, site not found), which is not a positive mention (WO-AEO-SWEEP-MEMORY-001).
  'provide more context', 'could you provide more', "what you're looking for",
  'could you tell me more', 'could you specify', 'what specifically',
];

/** Above this fraction of an engine's attempted runs being truncated, its column
 *  is flagged unreliable (score not presented as a real measurement). */
export const TRUNCATION_BLOCK_RATIO = 0.2;

/** True when the engine call failed (no answer produced). Detects both the explicit
 *  `errored` flag (set by run-sweep) AND the stored "[error: …]" sentinel transcript,
 *  so a saved view of a pre-fix sweep is corrected retroactively. An errored run is
 *  UNMEASURED — excluded from all scored metrics (never counted as a real "not cited").
 *  WO-AEO-SWEEP-MEMORY-001. */
export function isErroredRun(run: SweepRunResult): boolean {
  return run.errored === true || /^\s*\[error:/i.test(run.transcript || '');
}

/** True when a run answered from the model's weights instead of a live web search.
 *  Such runs are kept out of citation-win (grounded-only) and reported separately.
 *  Absent grounding is treated as grounded, so pre-A2 data/tests are unaffected. */
export function isModelPrior(run: SweepRunResult): boolean {
  return run.grounding === 'model-prior' || run.grounding === 'indeterminate';
}

/** True if an answer looks CUT OFF by a token cap — used together with the engine's
 *  own finish_reason (which the adapter records on `run.truncated`). Conservative:
 *  an answer ending in terminal punctuation, a closing bracket/quote, OR a bare
 *  domain/URL (concise answers often end on a named domain with no period, e.g.
 *  "…try peec.ai") is treated as COMPLETE. Anything else ends mid-word/clause. */
export function isTruncatedText(text: string): boolean {
  const t = String(text || '').trim();
  if (!t) return true;
  if (/[.!?:”"’')\]]$/.test(t)) return false;                 // ends on terminal punctuation
  if (/(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(t)) return false;   // ends on a bare domain/URL
  return true;
}

/** Normalize curly/backtick apostrophes to ' so "couldn’t" matches "couldn't". */
function normApostrophe(s: string): string {
  return String(s || '').toLowerCase().replace(/[‘’′`]/g, "'");
}

/** True if this clause expresses inability to find / uncertainty about a subject. */
function isNotFoundClause(clause: string): boolean {
  const c = normApostrophe(clause);
  return NOT_FOUND_PHRASES.some((p) => c.includes(p));
}

// Tool-use / search narration. Some engines (esp. Claude) narrate their search —
// "I'll search for information about {brand}…" — which echoes the brand positively
// even when the actual answer then says it can't find the site. A brand mention
// that sits ONLY in a narration clause must NOT score as a citation.
const SEARCH_NARRATION_PHRASES = [
  "i'll search", 'i will search', 'let me search', "i'll look", 'let me look',
  'searching for', "i'll research", 'let me research', "i'll find", 'let me find',
  "i'll check", 'let me check', 'let me look into', "i'll investigate", "i'll dig",
  'let me dig', 'i can search', 'let me pull', 'let me look up', "i'll look up",
];
/** True if this clause is just the engine narrating that it will search. */
function isSearchNarration(clause: string): boolean {
  const c = normApostrophe(clause);
  return SEARCH_NARRATION_PHRASES.some((p) => c.includes(p));
}

/** Lowercase and strip all non-alphanumerics, so "AEO Analyzers", "AEOAnalyzers",
 *  and "aeoanalyzers.com" collapse to the same token. Brand normalization: a brand
 *  whose name is its domain-without-spaces was previously missed (false negative). */
function despace(s: string): string {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Split answer text into rough clauses so a "couldn't find" is scoped to the
 *  clause it's in — a negation two sentences away must not suppress a genuine
 *  citation elsewhere in the same answer ("I found it at foo.com. I couldn't find
 *  its pricing." → still cited). */
function toClauses(text: string): string[] {
  // Split on ! ? ; newlines, and on a period ONLY when it terminates a sentence
  // (followed by whitespace or end-of-string). A bare `.` splitter would break
  // "aeoanalyzers.com" into "aeoanalyzers"/"com" and "$4.99" into "$4"/"99",
  // silently dropping real domain/price mentions.
  return String(text || '').split(/[!?\n;]+|\.(?=\s|$)/);
}

/** True if the subject is named in at least ONE clause that is NOT a not-found
 *  clause. `matchesSubject` tests a single clause for the brand/domain. A subject
 *  that appears ONLY inside "couldn't find …" clauses returns false — that's the
 *  fix for engines that echo the domain back while disclaiming knowledge of it. */
function positivelyMentioned(text: string, matchesSubject: (clause: string) => boolean): boolean {
  for (const clause of toClauses(text)) {
    if (matchesSubject(clause) && !isNotFoundClause(clause) && !isSearchNarration(clause)) return true;
  }
  return false;
}

/** Decide, for one run, whether the client was cited and which competitors were
 *  "cited instead". A citation = the client's domain in a SOURCE the engine
 *  actually retrieved (authoritative — stands even if the prose hedges), OR the
 *  client's domain/brand named in the answer text in a clause that is NOT a
 *  "couldn't find it" clause. Grounded — no LLM. The not-found guard is what stops
 *  an engine that merely echoes the domain back while disclaiming knowledge from
 *  scoring as a citation (the inflated-retrievability bug this module had). */
/** Founder ruling, 13 Oct 2026: "Found when asked by name" means what /evidence and /methodology
 *  publish — the answer reached the site's OWN domain (in its sources or its text), and the engine did
 *  not search, fail and say so. Both not-found detectors apply: the transcript phrase the ledger has
 *  always used, and the scorer's own site-not-found rule (which catches "the results don't contain any
 *  information about X"). An answer that only NAMES the brand counts toward "described accurately when
 *  named", not toward found. Our own published months are unchanged by this: 22, 32 and 35 of 40. */
export const EXPLICIT_NOT_FOUND = /(could ?n'?t find|couldn.t find|unable to find|no (?:specific )?(?:website|information|results?) (?:specifically )?(?:at|about|for)|don'?t have (?:any )?(?:specific )?information|(?:do not|don'?t|does not|doesn'?t) (?:contain|include|mention|have) (?:any )?(?:specific )?information (?:about|on|for))/i;
/** Dec 1 2026: a sweep that asked no by-name questions (N=0) has no "found when asked by name"
 *  figure. Every surface prints this phrase instead of 0%, 0/0 or a diagnosis built on a zero. */
export const NOT_MEASURED_THIS_SWEEP = 'not measured in this sweep';
/** The by-name percentage, or null when the sweep scored no by-name answers. */
export const brandedPctOrNull = (sc: { brandedRetrievabilityPct: number; brandedRuns: number }): number | null =>
  sc.brandedRuns > 0 ? sc.brandedRetrievabilityPct : null;
export function foundByName(r: { domainCited?: boolean; siteNotFound?: boolean; transcript?: string }): boolean {
  return !!r.domainCited && !r.siteNotFound && !EXPLICIT_NOT_FOUND.test(r.transcript || '');
}

export function scoreRun(
  run: SweepRunResult,
  client: { domain: string; brand?: string },
  competitors: Competitor[]
): SweepRunResult {
  const clientDomain = normalizeDomain(client.domain);
  // A domain present in the SOURCES the engine pulled is real retrieval — the
  // engine fetched that page — so it counts regardless of how the prose hedges.
  const inSources = (host: string): boolean => hostInSources(run.sources, host);

  // Brand normalization: match the spaced name ("AEO Analyzers"), the de-spaced
  // form ("AEOAnalyzers"), and the domain root ("aeoanalyzers") as one entity.
  const clientToken = despace(client.brand || '') || despace(clientDomain.split('.')[0] || '');
  const domainInSources = inSources(clientDomain);
  // Retrievability requires the client's OWN domain among the sources OR a positive
  // description. "search ran but site not found" — an explicit not-found statement about
  // the site with the real domain absent from sources (only near-name collisions) — is a
  // MISS, even if a later clause echoes the brand for a different entity (a colliding
  // name is a known false-positive source). WO-AEO-SWEEP-MEMORY-001.
  const siteNotFound = !domainInSources && searchRanSiteNotFound(run.transcript, clientDomain, client.brand, clientToken);
  const cited =
    domainInSources ||
    (!siteNotFound &&
      positivelyMentioned(run.transcript, (clause) =>
        (!!clientDomain && clause.toLowerCase().includes(clientDomain)) ||
        (!!client.brand && containsWord(clause, client.brand)) ||
        (clientToken.length >= 5 && despace(clause).includes(clientToken))));

  // Owned Citation Rate signal: was the DOMAIN itself surfaced (in sources or
  // named in a positive clause), as opposed to only the brand name being echoed?
  const domainCited =
    inSources(clientDomain) ||
    positivelyMentioned(run.transcript, (clause) =>
      !!clientDomain && clause.toLowerCase().includes(clientDomain));

  const citedCompetitors = competitorsCited(run, competitors);

  return { ...run, cited, domainCited, citedCompetitors, siteNotFound };
}

/** WO-AEO-SWEEP-MEMORY-001: true when the answer explicitly says the SITE was not found —
 *  a not-found clause that references the client's domain or brand — used to reject the
 *  colliding-name false positive where the engine says "the search results don't show a
 *  specific website at <domain>" yet echoes the name for a different entity. Caller must
 *  have already confirmed the domain is NOT among the sources (real retrieval wins). */
export function searchRanSiteNotFound(transcript: string, clientDomain: string, brand?: string, token?: string): boolean {
  const tok = token || despace(brand || '') || despace((clientDomain || '').split('.')[0] || '');
  for (const clause of toClauses(transcript)) {
    if (!isNotFoundClause(clause)) continue;
    const refsSite =
      (!!clientDomain && clause.toLowerCase().includes(clientDomain)) ||
      (!!brand && containsWord(clause, brand)) ||
      (tok.length >= 5 && despace(clause).includes(tok));
    if (refsSite) return true;
  }
  return false;
}

/** Which of `competitors` are "cited instead" in this one run — the competitor's
 *  domain in a retrieved SOURCE, or its name/domain positively mentioned (not in a
 *  "couldn't find" clause). Extracted from scoreRun so the scorecard can re-run it
 *  against an AUTO-DETECTED competitor set without re-scoring the whole run. */
export function competitorsCited(run: SweepRunResult, competitors: Competitor[]): string[] {
  const out: string[] = [];
  for (const c of competitors || []) {
    const cDomain = c.domain ? normalizeDomain(c.domain) : '';
    const hit =
      hostInSources(run.sources, cDomain) ||
      positivelyMentioned(run.transcript, (clause) =>
        containsWord(clause, c.name) ||
        (!!cDomain && clause.toLowerCase().includes(cDomain)));
    if (hit) out.push(c.name);
  }
  return out;
}

// ─── Auto-detected competitors ──────────────────────────────────────────────
// When the user provides no competitor list, we still want Share of Model and a
// "cited instead" list. We mine them from the CATEGORY answers themselves —
// grounded (every candidate is a domain that literally appears in a transcript or
// a retrieved source) and deterministic (no LLM). A candidate is a registrable
// host that recurs across several category runs and is NOT the client's own domain
// nor a known platform / reference / source host (those recur in almost every
// answer and would swamp the list). The result is a STARTING list the user can
// refine — surfaced as "auto-detected," never presented as authoritative truth.

/** Platforms, reference/directory sites, model providers, and common answer
 *  sources that are not products competing in the client's category. */
const NON_COMPETITOR_HOSTS = new Set([
  // social / UGC / video / code
  'reddit.com', 'linkedin.com', 'youtube.com', 'youtu.be', 'facebook.com', 'twitter.com',
  'x.com', 'medium.com', 'quora.com', 'github.com', 'pinterest.com', 'instagram.com',
  'tiktok.com', 'substack.com',
  // reference / directories / reviews / news
  'wikipedia.org', 'g2.com', 'gartner.com', 'capterra.com', 'getapp.com', 'trustpilot.com',
  'crunchbase.com', 'producthunt.com', 'betalist.com', 'techradar.com', 'forbes.com',
  'toolradar.com', 'thetoolbus.com', 'saasworthy.com', 'softwareadvice.com', 'trustradius.com', 'sourceforge.net', 'alternativeto.net',
  'businessinsider.com', 'techcrunch.com', 'zapier.com',
  // search engines / model providers (named as engines, not as category rivals)
  'google.com', 'bing.com', 'microsoft.com', 'apple.com', 'openai.com', 'chatgpt.com',
  'claude.ai', 'anthropic.com', 'perplexity.ai', 'gemini.google.com', 'meta.com',
  // Gemini grounding-redirect host (collapses to google.com anyway, belt-and-braces)
  'cloud.google.com',
  // WO-AEO-REPORT-POLISH-001 Lane A: parts brokers, directories, marketplaces and data
  // aggregators are SOURCES the engines consulted, never products competing in the
  // category. They stay in Authority Gap and out of Cited Instead.
  'justdial.com', 'alibaba.com', 'thomasnet.com', 'tradeindia.com', 'sourceready.com',
  'accio.com', 'indiamart.com', 'made-in-china.com', 'globalsources.com', 'amazon.com',
  'ebay.com', 'marketbeat.com', 'cbinsights.com', 'zoominfo.com', 'similarweb.com',
  'sourceforge.net', 'pr.com', 'brighttalk.com', 'prnewswire.com', 'businesswire.com',
  'globenewswire.com', 'verifiedmarketresearch.com', 'marketsandmarkets.com',
  'grandviewresearch.com', 'statista.com', 'rfp.wiki',
  // publishers and market-research sellers named in prose WITH a source link — they write
  // about the category; they do not compete in it
  'techtarget.com', 'dataintelo.com', 'lightreading.com', 'fiercewireless.com', 'rcrwireless.com',
  'telecoms.com', 'mordorintelligence.com', 'marketresearchfuture.com', 'alliedmarketresearch.com',
  'gminsights.com', 'fortunebusinessinsights.com', 'imarcgroup.com', 'researchandmarkets.com',
  'idc.com', 'forrester.com', 'techblog.comsoc.org', 'comsoc.org', 'ieee.org', 'wikipedia.org',
]);

/** Collapse a host to its registrable-ish domain (last two labels): "blog.foo.com"
 *  → "foo.com", "en.wikipedia.org" → "wikipedia.org". Good enough without a Public
 *  Suffix List (over-merges multi-part ccTLDs like .co.uk — acceptable here). */
function registrable(host: string): string {
  const parts = String(host || '').split('.').filter(Boolean);
  return parts.length <= 2 ? parts.join('.') : parts.slice(-2).join('.');
}

// A bare-domain token in prose: "tryprofound.com", "otterly.ai", "peec.ai".
const DOMAIN_RX = /\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}\b/gi;

/** The distinct registrable hosts the answer TEXT actually names. We deliberately
 *  IGNORE the retrieved-sources list here: a domain in `sources` is a page the
 *  engine consulted (often a listicle/blog like nicklafferty.com), whereas a domain
 *  written into the answer is a product the engine RECOMMENDED. Competitor mining
 *  wants the latter — the "cited instead" rivals — not the reference material. */
function namedHostsInRun(run: SweepRunResult): Set<string> {
  const hosts = new Set<string>();
  for (const m of String(run.transcript || '').toLowerCase().matchAll(DOMAIN_RX)) {
    const h = registrable(normalizeDomain(m[0]));
    if (h.includes('.')) hosts.add(h);
  }
  return hosts;
}

// Display names for known category rivals, so the "cited instead" list reads
// "Profound", not "tryprofound.com" (WO-QA-003 C1 acceptance seed set). Unknown
// domains fall back to the domain itself.
const COMPETITOR_DISPLAY_NAMES: Record<string, string> = {
  'tryprofound.com': 'Profound', 'profound.com': 'Profound',
  'scrunch.com': 'Scrunch', 'scrunch.ai': 'Scrunch', 'scrunchai.com': 'Scrunch',
  'athenahq.ai': 'Athena HQ', 'otterly.ai': 'Otterly', 'peec.ai': 'Peec AI',
  'goodie.ai': 'Goodie AI', 'higoodie.com': 'Goodie AI', 'llmpulse.ai': 'LLM Pulse',
  'semrush.com': 'Semrush', 'ahrefs.com': 'Ahrefs', 'moz.com': 'Moz',
  'seranking.com': 'SE Ranking', 'airops.com': 'AirOps', 'rankability.com': 'Rankability',
  'hubspot.com': 'HubSpot AEO', 'conductor.com': 'Conductor', 'writesonic.com': 'Writesonic',
  'nightwatch.io': 'Nightwatch', 'frase.io': 'Frase', 'ziptie.dev': 'ZipTie',
  'brightedge.com': 'BrightEdge', 'yext.com': 'Yext',
};
function competitorDisplayName(domain: string): string {
  if (COMPETITOR_DISPLAY_NAMES[domain]) return COMPETITOR_DISPLAY_NAMES[domain];
  const label = domain.split('.')[0] || domain;
  return label.length >= 4 ? label.charAt(0).toUpperCase() + label.slice(1) : domain;
}

/** WO-AEO-REPORT-POLISH-001 Lane A — vendors named in the PROSE whose domain is only in the
 *  run's SOURCES. The domain miner above reads the answer text, so "Nokia (AirScale)" with
 *  nokia.com cited underneath was never a candidate. Resolve each grounded category run's
 *  source hosts: a host whose registrable label appears in that same answer as a word is a
 *  vendor the engine both named and retrieved — the name comes from the transcript, the
 *  domain from the source, and nothing is looked up or guessed. */
/** A source host whose label is an ordinary English word ("calendar", "customer") matches
 *  ordinary prose, not a vendor — the Oct 8 2026 re-sweep surfaced "Calendar 23×" and
 *  "Customer 22×" (customer.io's label) in the product view. A known vendor host is exempt
 *  (monday.com is a word and a company). */
const COMMON_WORD_LABELS = new Set([
  'calendar', 'customer', 'customers', 'support', 'help', 'email', 'mail', 'software', 'tool', 'tools',
  'free', 'best', 'guide', 'review', 'reviews', 'blog', 'learn', 'docs', 'compare', 'pricing', 'apps',
  'cloud', 'online', 'business', 'marketing', 'sales', 'invoice', 'invoicing', 'schedule', 'scheduling',
  'proposal', 'proposals', 'meeting', 'meetings', 'book', 'booking', 'contact', 'contacts', 'team', 'teams',
  'project', 'projects', 'simple', 'small', 'data', 'network', 'networks', 'wireless', 'mobile', 'home',
]);

export function resolveVendorsFromSources(
  runs: SweepRunResult[],
  client: { domain: string; brand?: string },
): Competitor[] {
  const own = registrable(normalizeDomain(client.domain));
  const found = new Map<string, string>(); // domain -> name as written in the answer
  for (const r of runs) {
    if (r.queryType !== 'category' || r.truncated || isModelPrior(r)) continue;
    const text = String(r.transcript || '');
    for (const u of r.sources || []) {
      const host = registrable(normalizeDomain(u));
      if (!host || host === own || NON_COMPETITOR_HOSTS.has(host) || found.has(host)) continue;
      const label = host.split('.')[0];
      if (label.length < 4) continue;
      if (COMMON_WORD_LABELS.has(label) && !COMPETITOR_DISPLAY_NAMES[host]) continue;
      const m = new RegExp('\\b(' + escapeRegExp(label) + ')\\b', 'i').exec(text);
      if (m) found.set(host, COMPETITOR_DISPLAY_NAMES[host] || m[1]);
    }
  }
  return [...found.entries()].map(([domain, name]) => ({ name, domain }));
}

/** A vendor's core name: lower-case letters and digits, without a trailing "AI", "HQ", "Inc",
 *  "io", "app" or "com" — so "Otterly AI", "Otterly" and "otterly.ai" share one key. */
export function coreName(name: string): string {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/(?:\s+|^)(?:ai|hq|inc|io|app|com|co)$/g, '').replace(/\s+/g, '');
}
const ENGINE_NAMES = new Set(['claude', 'chatgpt', 'gemini', 'googlegemini', 'grok', 'perplexity']);
/** The answer engines themselves are never "cited instead of you". */
export function isEngineName(name: string): boolean { return ENGINE_NAMES.has(coreName(name)); }

/** The set "cited instead" is counted against: the ENTERED competitors (tagged seeded), plus
 *  every vendor the answers themselves name — by domain in the text, or by name in the text
 *  with the domain in the sources. Before this, a supplied seed list switched detection off
 *  entirely, so a report with two seeds showed two rivals while the transcripts named a dozen. */
export function effectiveCompetitorSet(
  runs: SweepRunResult[],
  client: { domain: string; brand?: string },
  provided: Competitor[],
): (Competitor & { seeded: boolean })[] {
  // A seed typed as its domain ("Customer.io", "Cal.com") keys by that domain, so the mined
  // host folds into it instead of appearing twice ("Customer.io" seeded + "Customer" mined).
  const seedDomain = (c: Competitor) => c.domain || (/^[a-z0-9-]+\.[a-z]{2,}$/i.test(c.name.trim()) ? c.name.trim() : '');
  const key = (c: Competitor) => (seedDomain(c) ? registrable(normalizeDomain(seedDomain(c))) : '') || c.name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const out: (Competitor & { seeded: boolean })[] = [];
  const seen = new Set<string>();
  const seenCore = new Set<string>();
  for (const c of provided || []) {
    if (!c || !c.name || isEngineName(c.name)) continue;
    const k = key(c); if (seen.has(k) || seenCore.has(coreName(c.name))) continue; seen.add(k); seenCore.add(coreName(c.name));
    out.push({ ...c, seeded: true });
  }
  // Source-resolved first: its name is the word as the engine wrote it ("CommScope"), which
  // beats the capitalised label a bare domain yields ("Commscope").
  for (const c of [...resolveVendorsFromSources(runs, client), ...detectCompetitors(runs, client)]) {
    const k = key(c);
    // a mined domain that names a seed (seed "Celona" ↔ celona.io) folds into the seed
    if (isEngineName(c.name)) continue; // an answer engine is never a competitor (WO-010 G)
    // WO-010 G: one row per vendor — "Otterly", "Otterly AI" and otterly.ai are one competitor.
    const sameVendor = (o: Competitor) => coreName(o.name) === coreName(c.name) || (!!c.domain && coreName(o.name) === coreName(String(registrable(normalizeDomain(c.domain))).split('.')[0]));
    const seedHit = out.find((o) => o.seeded && (seedDomain(o) ? registrable(normalizeDomain(seedDomain(o))) === k : c.name.toLowerCase().includes(o.name.toLowerCase()) || sameVendor(o)));
    if (seedHit) { if (!seedHit.domain && c.domain) seedHit.domain = c.domain; continue; }
    if (seen.has(k) || out.some(sameVendor)) continue; seen.add(k);
    out.push({ ...c, seeded: false });
  }
  return out;
}

/** Mine likely competitor entities from the CATEGORY answers, for when the user
 *  gives no competitor list. A candidate is a registrable host NAMED IN THE ANSWER
 *  TEXT (a recommendation — not merely a consulted source) of `>= minRuns` category
 *  runs, excluding the client's own domain and known non-competitor hosts. Returns
 *  Competitor[] {name: display name, domain}, most-frequent first, capped at `max`. */
export function detectCompetitors(
  runs: SweepRunResult[],
  client: { domain: string; brand?: string },
  opts?: { minRuns?: number; max?: number }
): Competitor[] {
  const minRuns = opts?.minRuns ?? 2;
  const max = opts?.max ?? 8;
  const own = registrable(normalizeDomain(client.domain));
  const counts: Record<string, number> = {};
  for (const r of runs) {
    if (r.queryType !== 'category' || r.truncated) continue;
    for (const h of namedHostsInRun(r)) {
      if (h === own || NON_COMPETITOR_HOSTS.has(h)) continue;
      counts[h] = (counts[h] || 0) + 1;
    }
  }
  return Object.entries(counts)
    .filter(([, n]) => n >= minRuns)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([domain]) => ({ name: competitorDisplayName(domain), domain }));
}

/** Roll scored runs up into per-engine aggregates + a cross-engine summary.
 *  Accepts runs already passed through scoreRun (falls back to scoring them if
 *  `cited` is absent, so callers can hand it raw runs too). */
export function aggregateSweep(
  runs: SweepRunResult[],
  client: { domain: string; brand?: string },
  competitors: Competitor[]
): SweepSummary {
  const scored = runs.map((r) =>
    typeof r.cited === 'boolean' ? r : scoreRun(r, client, competitors)
  );

  const byEngine = new Map<Engine, EngineAggregate>();
  const globalCompetitors: Record<string, number> = {};
  let totalCostUsd = 0;

  for (const r of scored) {
    totalCostUsd += r.costUsd || 0;
    let agg = byEngine.get(r.engine);
    if (!agg) {
      agg = {
        engine: r.engine,
        brandedRuns: 0, brandedCited: 0, retrievabilityPct: 0,
        categoryRuns: 0, categoryCited: 0, citationWinPct: 0,
        competitorCounts: {}, costUsd: 0,
        truncatedRuns: 0, truncatedBlocked: false, modelPriorRuns: 0,
        erroredRuns: 0, insufficientValid: false,
      };
      byEngine.set(r.engine, agg);
    }
    agg.costUsd += r.costUsd || 0;
    // An errored call (429/5xx/timeout) produced NO answer — unmeasured, never a real
    // "not cited". Count it for the badge but keep it out of every score. Checked first
    // so a stored "[error:…]" run can't be mistaken for a truncation or a miss
    // (WO-AEO-SWEEP-MEMORY-001).
    if (isErroredRun(r)) { agg.erroredRuns++; if ((r.transcript || '').includes('failed again after one retry')) agg.erroredAfterRetry = (agg.erroredAfterRetry || 0) + 1; continue; }
    // A truncated answer is unmeasured — count it (for the block ratio) but do NOT
    // let it move any score (WO-QA-003 A1).
    if (r.truncated) { agg.truncatedRuns++; continue; }
    if (r.queryType === 'branded') {
      agg.brandedRuns++;
      if (foundByName(r)) agg.brandedCited++;
    } else {
      // Model-prior category answers (no live search) don't measure citation-win —
      // count them separately and keep them out of the win denominator (A2).
      if (isModelPrior(r)) { agg.modelPriorRuns++; continue; }
      agg.categoryRuns++;
      if (r.cited) agg.categoryCited++;
      // Only count competitor displacement on grounded CATEGORY queries.
      for (const name of r.citedCompetitors || []) {
        agg.competitorCounts[name] = (agg.competitorCounts[name] || 0) + 1;
        globalCompetitors[name] = (globalCompetitors[name] || 0) + 1;
      }
    }
  }

  // Deterministic engine order so a saved-view rebuild matches the live run
  // (WO-INTEGRITY-002 A1).
  const ENGINE_ORDER: Engine[] = ['claude', 'openai', 'perplexity', 'gemini'];
  const engines = [...byEngine.values()].sort((a, b) => ENGINE_ORDER.indexOf(a.engine) - ENGINE_ORDER.indexOf(b.engine)).map((a) => {
    const attempted = a.brandedRuns + a.categoryRuns + a.truncatedRuns;
    return {
      ...a,
      retrievabilityPct: a.brandedRuns ? Math.round((a.brandedCited / a.brandedRuns) * 100) : 0,
      citationWinPct: a.categoryRuns ? Math.round((a.categoryCited / a.categoryRuns) * 100) : 0,
      truncatedBlocked: attempted > 0 && a.truncatedRuns / attempted > TRUNCATION_BLOCK_RATIO,
      // No valid scored run remains (all branded+category runs were errored/excluded) yet
      // the engine WAS attempted — the UI shows "insufficient valid runs", not "0%".
      insufficientValid: a.brandedRuns + a.categoryRuns === 0 && a.erroredRuns > 0,
    };
  });

  const topCompetitors = Object.entries(globalCompetitors)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);

  return { engines, totalRuns: scored.length, totalCostUsd, topCompetitors };
}

// ─── Commercial scorecard (UX-PRINCIPLES §4) ────────────────────────────────
// The five buyer-facing questions, computed from the SAME scored runs — no extra
// engine calls, no LLM. Brand Fidelity (score 2) is intentionally omitted here
// until the WO-2 fidelity module is wired in; everything else is derivable now.

export interface SweepScorecard {
  /** 1. Known when asked by name (branded cite-rate). */
  brandedRetrievabilityPct: number;
  /** 3. Recommended to new buyers (unbranded category cite-rate). THE metric. */
  categoryRecommendationWinPct: number;
  /** 4. Of answers that surface the brand at all, how often the OWN DOMAIN is
   *  cited as the source. null when the brand was never surfaced. */
  ownedCitationRatePct: number | null;
  /** 5. Brand's share of all category recommendations (brand vs competitors).
   *  null when no category recommendations were seen at all. */
  competitiveSharePct: number | null;
  /** Cite-rate among model-prior category runs (the model recommends you from
   *  weights alone, no web search). Reported separately from citation-win, which is
   *  grounded-only. null when there were no model-prior runs (WO-QA-003 A2). */
  modelPriorVisibilityPct: number | null;
  /** How many category runs were model-prior (kept out of citation-win). */
  modelPriorRuns: number;
  /** Denominator N for Owned Citation Rate (grounded runs that surfaced the brand). */
  ownedCitationN: number;
  /** Denominator N for Competitive Share (brand + competitor category recs). */
  competitiveShareN: number;
  /** Who wins the category instead, most-frequent first. `domain` only when it came from
   *  the answer text or the run's own sources — never looked up. `seeded` = user-entered. */
  topCompetitors: { name: string; count: number; domain?: string; seeded?: boolean }[];
  /** True when `topCompetitors`/Competitive Share came from auto-detection (the
   *  user supplied no competitor list). The UI labels these as detected + editable. */
  competitorsAutoDetected: boolean;
  brandedRuns: number;
  categoryRuns: number;
  /** Grounded category answers that recommended the customer (the numerator of the rate). */
  categoryCited: number;
  /** Runs excluded because the engine call failed (429/5xx/timeout). Not a real zero;
   *  reported for transparency (WO-AEO-SWEEP-MEMORY-001). */
  erroredRuns: number;
  /** A short, plain-English read of the result — the headline, not a data dump. */
  plainSummary: string;
}

const pct = (num: number, den: number): number => (den ? Math.round((num / den) * 100) : 0);

// ─── Sample size & confidence (WO-QA-003 A3) ────────────────────────────────
// A bare percentage at N=2 overstates certainty and undercuts the reproducibility
// promise. Every rate is shown with its N and a confidence level; low-N claims are
// hedged in the plain-English summary ("early signal, N=2", not "reliably").

/** Confidence keyed to sample size: N<3 low, 3–4 med, ≥5 high. */
// Founder ruling, 13 Oct 2026: high = 12 or more answers (one question across the full four-engine
// panel, three runs), medium = 6 to 11, low = under 6. Five answers is not high. ONE label function
// feeds the screen, every export and the method text, so they cannot disagree again.
export const CONFIDENCE_HIGH_MIN = 12;
export const CONFIDENCE_MED_MIN = 6;
export function confidenceLevel(n: number): 'low' | 'med' | 'high' {
  return n < CONFIDENCE_MED_MIN ? 'low' : n < CONFIDENCE_HIGH_MIN ? 'med' : 'high';
}
export function confidenceLabel(n: number): string {
  const l = confidenceLevel(n);
  return l === 'high' ? 'high confidence' : l === 'med' ? 'medium confidence' : 'low confidence';
}
export const CONFIDENCE_RULE = `confidence is high from ${CONFIDENCE_HIGH_MIN} answers, medium from ${CONFIDENCE_MED_MIN} to ${CONFIDENCE_HIGH_MIN - 1}, and low under ${CONFIDENCE_MED_MIN}`;

/** Wilson 95% score interval for a cited/N proportion, as whole percents. Narrower
 *  and better-behaved at small N than the normal approximation (never runs past
 *  0/100). Used for the per-cell range tooltip. */
export function wilsonInterval(cited: number, n: number): { low: number; high: number } {
  if (!n) return { low: 0, high: 0 };
  const z = 1.96;
  const p = cited / n;
  const denom = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return {
    low: Math.max(0, Math.round(((centre - margin) / denom) * 100)),
    high: Math.min(100, Math.round(((centre + margin) / denom) * 100)),
  };
}

/** Compute the buyer-facing scorecard + a grounded plain-English summary from the
 *  scored runs. Deterministic — the numbers are reproducible from the transcripts. */
export function sweepScorecard(
  runs: SweepRunResult[],
  client: { domain: string; brand?: string },
  competitors: Competitor[]
): SweepScorecard {
  const scored = runs.map((r) =>
    typeof r.cited === 'boolean' ? r : scoreRun(r, client, competitors)
  );

  // Fall back to auto-detected competitors when the user supplied none, so
  // Competitive Share + "cited instead" still work. Recompute per-run competitor
  // hits against this effective set (the stored citedCompetitors were scored
  // against the user's — possibly empty — list at sweep time).
  const provided = (competitors || []).filter((c) => c && c.name);
  // WO-AEO-REPORT-POLISH-001 Lane A: seeds no longer switch detection off.
  const effectiveCompetitors = effectiveCompetitorSet(scored, client, provided);
  const competitorsAutoDetected = !provided.length && effectiveCompetitors.length > 0;
  const meta = new Map(effectiveCompetitors.map((c) => [c.name, { domain: c.domain, seeded: c.seeded }]));

  let brandedRuns = 0, brandedCited = 0, categoryRuns = 0, categoryCited = 0;
  let surfaced = 0, domainCited = 0;          // for Owned Citation Rate (grounded only)
  let brandCatRecs = 0, competitorCatRecs = 0; // for Competitive Share
  let modelPriorRuns = 0, modelPriorCited = 0; // model-prior visibility (separate)
  let erroredRuns = 0;                          // failed calls — excluded from every metric
  const competitorCounts: Record<string, number> = {};

  for (const r of scored) {
    if (isErroredRun(r)) { erroredRuns++; continue; } // failed call — unmeasured, never scored
    if (r.truncated) continue; // cut-off answer — unmeasured, never scored (A1)
    if (r.queryType === 'branded') {
      brandedRuns++; if (foundByName(r)) brandedCited++;
      if (r.cited) { surfaced++; if (r.domainCited) domainCited++; }
    } else if (isModelPrior(r)) {
      // No live search — report as model-prior visibility, keep out of citation-win.
      modelPriorRuns++; if (r.cited) modelPriorCited++;
    } else {
      categoryRuns++; if (r.cited) { categoryCited++; brandCatRecs++; }
      for (const name of competitorsCited(r, effectiveCompetitors)) {
        competitorCatRecs++;
        competitorCounts[name] = (competitorCounts[name] || 0) + 1;
      }
      if (r.cited) { surfaced++; if (r.domainCited) domainCited++; }
    }
  }

  const topCompetitors = Object.entries(competitorCounts)
    .map(([name, count]) => ({ name, count, domain: meta.get(name)?.domain, seeded: !!meta.get(name)?.seeded }))
    .sort((a, b) => b.count - a.count || Number(b.seeded) - Number(a.seeded) || a.name.localeCompare(b.name));

  const brandedRetrievabilityPct = pct(brandedCited, brandedRuns);
  const categoryRecommendationWinPct = pct(categoryCited, categoryRuns);
  const ownedCitationRatePct = surfaced ? pct(domainCited, surfaced) : null;
  const competitiveSharePct =
    brandCatRecs + competitorCatRecs ? pct(brandCatRecs, brandCatRecs + competitorCatRecs) : null;
  const modelPriorVisibilityPct = modelPriorRuns ? pct(modelPriorCited, modelPriorRuns) : null;

  const who = client.brand || normalizeDomain(client.domain) || 'your brand';
  const plainSummary = buildPlainSummary({
    who,
    brandedRetrievabilityPct,
    categoryRecommendationWinPct,
    ownedCitationRatePct,
    topCompetitor: topCompetitors[0] || null,
    hasCategory: categoryRuns > 0,
    hasBranded: brandedRuns > 0,
    brandedRuns,
    categoryRuns,
  });

  return {
    brandedRetrievabilityPct,
    categoryRecommendationWinPct,
    ownedCitationRatePct,
    competitiveSharePct,
    modelPriorVisibilityPct,
    modelPriorRuns,
    ownedCitationN: surfaced,
    competitiveShareN: brandCatRecs + competitorCatRecs,
    topCompetitors,
    competitorsAutoDetected,
    brandedRuns,
    categoryRuns,
    categoryCited,
    erroredRuns,
    plainSummary,
  };
}

/** Turn the numbers into two or three plain sentences a non-expert understands.
 *  Grounded templating only — states nothing the runs didn't measure. */
function buildPlainSummary(s: {
  who: string;
  brandedRetrievabilityPct: number;
  categoryRecommendationWinPct: number;
  ownedCitationRatePct: number | null;
  topCompetitor: { name: string; count: number } | null;
  hasCategory: boolean;
  hasBranded: boolean;
  brandedRuns: number;
  categoryRuns: number;
}): string {
  // At small N the numbers are directional, not settled — hedge the language and
  // show the N so the summary never over-claims certainty (WO-QA-003 A3).
  const lowN = (n: number) => n > 0 && n < 3;
  const nNote = (n: number) => (lowN(n) ? ` — early signal, N=${n}` : '');
  const parts: string[] = [];
  if (s.hasBranded) {
    const b = s.brandedRetrievabilityPct;
    const strong = lowN(s.brandedRuns) ? 'appears to find' : 'reliably finds';
    const knows = b >= 80 ? strong : b >= 40 ? 'sometimes finds' : 'often cannot find';
    parts.push(`When buyers ask about ${s.who} by name, AI ${knows} it (${b}%${nNote(s.brandedRuns)}).`);
  }
  if (s.hasCategory) {
    const c = s.categoryRecommendationWinPct;
    let line = `On unbranded buyer questions, AI recommends ${s.who} ${c}% of the time`;
    if (c === 0) line = `On unbranded buyer questions, AI does not yet recommend ${s.who} (0%)`;
    if (s.topCompetitor && s.topCompetitor.count > 0) {
      line += ` — when it doesn't, ${s.topCompetitor.name} wins most often (${s.topCompetitor.count}×)`;
    }
    parts.push(line + nNote(s.categoryRuns) + '.');
  }
  if (s.ownedCitationRatePct !== null) {
    parts.push(`When ${s.who} is mentioned, its own site is cited as the source ${s.ownedCitationRatePct}% of the time.`);
  }
  return parts.join(' ');
}
