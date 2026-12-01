// WO-AEO-EXECREPORT-001 (minimal generator, green-lit 2026-07-31) — turns a sweep
// into a review-ready Citation Sweep Report + a draft outreach email.
//
// CONSTITUTIONAL RULES (do not relax):
//  1. Numbers are NEVER authored by the model. Every metric/table here is computed
//     from the sweep JSON and injected; the LLM fills ONLY prose slots (headline,
//     findings prose, recommendations). buildNarrativePrompt() feeds the model the
//     computed numbers as read-only context and asks for prose back.
//  2. Nothing auto-sends. buildOutreachEmail() returns a DRAFT the admin copies into
//     their own mail client after the human review gate.
//  3. Voice: plain-English executive, good-news-first, consequences-not-directives,
//     no superlatives, N shown, out-of-segment framed as out-of-segment, POSSE-only,
//     zero gray-hat. containsGrayHat() is the deterministic backstop on any draft.
//  4. The COURTESY variant is watermarked on every page and summarizes (never links)
//     transcripts; the PAID variant is clean.
//
// Prose in defaultNarrative()/email is PLACEHOLDER — final wording is refined in a
// later template session; the mechanics + slots are what ship now.

import {
  sweepScorecard, aggregateSweep, scoreRun, detectCompetitors, normalizeDomain, confidenceLabel, brandedPctOrNull, NOT_MEASURED_THIS_SWEEP,
  type SweepRunResult, type Competitor, type SweepScorecard, type SweepSummary,
} from './citationSweep';
import { avgPawc } from './pawc';
import { summarizeFidelity, accuracyWhenNamed, type FidelitySummary, type AccuracyWhenNamed } from './fidelity';
import { extractBeliefs, beliefsMarkdown, flaggedWrongValues, flaggedSiteValues, type BeliefRow } from './beliefs';
import { describeDenominator, type Denominator } from './sweepDisclosure';
import { stripCost, sanitizeCustomerExport } from './customerSafe';
import { panelOf, panelDisclosure, testConditionsLines } from './panel';
import { detectEntityLinkingFailures, type EntityLinkingReport } from './entityLinking';
import { aggregateAuthorityGap, type AuthorityGapReport } from './authorityGap';
import { tierForDomain, TIER_LABEL, type AttainabilityTier } from './authorityTiers';
import { segmentBreakdown, winnableSegment, segmentSummaryNote, SEGMENT_LABEL, type SegmentStat } from './querySegment';
import { buildSweepActionAgenda } from './sweepActions';
import { auditFactDensity, compareFactDensity, type FactDensityAudit } from './factDensity';
import { withIdentity, type TruthRecord } from './truthRecord';

export type ReportVariant = 'paid' | 'courtesy';

const ENGINE_LABEL: Record<string, string> = {
  claude: 'Claude', openai: 'ChatGPT', perplexity: 'Perplexity', gemini: 'Gemini', grok: 'Grok',
};

/** Everything a report needs, computed from the sweep — the model sees this, never invents it. */
export interface ExecReportData {
  brand: string;
  domain: string;
  sweepDate: string;               // caller-stamped ISO date (no Date.now in lib code)
  scorecard: SweepScorecard;
  summary: SweepSummary;
  fidelity: FidelitySummary | null;
  /** WO-AEO-PRODUCT-FIXES-003 §4.3: what each N is counted out of. */
  denominator: Denominator;
  /** WO-004: described accurately when named — beneath retrievability. null = no site snapshot. */
  accuracy: AccuracyWhenNamed | null;
  /** Lane B: every factual claim the branded answers made, counted (agreement, not truth). */
  beliefs: BeliefRow[];
  brandedAnswers: number;
  entityLinking: EntityLinkingReport | null;
  authority: AuthorityGapReport;
  /** Category win broken down by buyer segment (C3) — so an out-of-segment 0% reads
   *  as out-of-segment, not failure. */
  segments: SegmentStat[];
  /** The exact unbranded questions where the brand was NOT cited — the content
   *  agenda in the closing "What to do" section (UX-CLARITY-001). */
  losingCategoryQuestions: string[];
  /** Position-Adjusted Word Count (E1) — when cited, how much of the answer you
   *  own, vs competitors. Shares are 0–1 (fraction of the position-weighted answer).
   *  Framed as the Princeton GEO metric, never as a guarantee. */
  pawc: {
    clientAvgShare: number;
    clientAnswers: number;
    competitors: { name: string; avgShare: number }[];
  };
  /** Fact-density audit of the client's own page (E2) — null when no page HTML given. */
  factDensity: FactDensityAudit | null;
  /** Study-backed "why the cited pages win" gaps vs competitor pages (E2). */
  competitiveGaps: string[];
  runCount: number;
  /** The worst defensible gap — drives the subject line + Finding 3 (WO 1.2). */
  headline: {
    /** null when the sweep scored no by-name answers (N=0): not measured, never 0%. */
    brandedPct: number | null;
    categoryWinPct: number;
    ownedCitationPct: number | null;
    topCompetitor: { name: string; count: number } | null;
    entityCollisions: string[];
    driftedCount: number;
  };
}

/** Assemble the full report data from scored sweep runs. Deterministic; reuses the
 *  same cores the live dashboard does, so a report matches what the customer sees. */
export function assembleReportData(input: {
  brand: string;
  domain: string;
  sweepDate: string;
  runs: SweepRunResult[];
  competitors: Competitor[];
  truth?: TruthRecord | null;
  /** The client's own page HTML (for the E2 fact-density audit). */
  pageHtml?: string;
  /** Competitor pages the engines cite, for the competitive fact-density gap (E2). */
  competitorPages?: { label: string; html: string }[];
}): ExecReportData {
  const { brand, domain, sweepDate, competitors } = input;
  // The site's own domain (and category, when the caller has one) let fidelity catch namesakes.
  const truth = withIdentity(input.truth, domain, (input as { category?: string | null }).category || null);
  // WO-004 Part B: never receive a cost figure.
  input = { ...input, runs: stripCost({ runs: input.runs }).runs };
  const client = { domain, brand: brand || undefined };
  // Ensure runs are scored (cited/domainCited/citedCompetitors set) before the
  // fidelity pass reads r.cited — production runs arrive scored, but be robust.
  const runs = input.runs.map((r) => (typeof r.cited === 'boolean' ? r : scoreRun(r, client, competitors)));
  const scorecard = sweepScorecard(runs, client, competitors);
  const summary = aggregateSweep(runs, client, competitors);
  const branded = runs.filter((r) => r.queryType === 'branded');
  const fidelity = truth ? summarizeFidelity(branded, truth) : null;
  const beliefs = extractBeliefs(branded, brand || truth?.brandName || undefined, flaggedWrongValues(fidelity), flaggedSiteValues(fidelity));
  const entityLinking = detectEntityLinkingFailures(branded, client, truth);
  const authority = aggregateAuthorityGap(runs, domain);
  const segments = segmentBreakdown(runs);

  // E1 (PAWC): over the grounded category answers, how much of the answer the
  // client vs. each competitor actually owns (position-weighted). Zero API spend.
  const groundedCat = runs.filter((r) => r.queryType === 'category' && !r.truncated && r.grounding !== 'model-prior' && r.grounding !== 'indeterminate');
  const catTranscripts = groundedCat.map((r) => r.transcript || '');
  const clientDomain = normalizeDomain(domain);
  const clientToken = (brand || '').toLowerCase();
  const clientMatch = (s: string) => {
    const l = s.toLowerCase();
    return (!!clientDomain && l.includes(clientDomain)) || (clientToken.length >= 3 && l.includes(clientToken));
  };
  const clientPawc = avgPawc(catTranscripts, clientMatch);
  const effComp = (competitors || []).filter((c) => c && c.name).length ? competitors : detectCompetitors(runs, client);
  const compPawc = effComp
    .map((c) => {
      const cDomain = c.domain ? normalizeDomain(c.domain) : '';
      const m = (s: string) => { const l = s.toLowerCase(); return (!!cDomain && l.includes(cDomain)) || l.includes(c.name.toLowerCase()); };
      return { name: c.name, avgShare: avgPawc(catTranscripts, m).avgShare };
    })
    .filter((c) => c.avgShare > 0)
    .sort((a, b) => b.avgShare - a.avgShare)
    .slice(0, 5);

  // E2: fact-density audit of the client's page + the competitive gap vs cited pages.
  const factDensity = input.pageHtml ? auditFactDensity(input.pageHtml) : null;
  const competitiveGaps = factDensity && input.competitorPages
    ? input.competitorPages.map((cp) => compareFactDensity(factDensity, auditFactDensity(cp.html), cp.label)).filter((g): g is string => !!g)
    : [];

  return {
    brand, domain, sweepDate, scorecard, summary, fidelity, beliefs, brandedAnswers: branded.length, entityLinking, authority, segments,
    accuracy: accuracyWhenNamed(branded, truth),
    denominator: describeDenominator(runs, summary.engines.length, runs.length ? Math.max(...runs.map((r) => r.runIndex ?? 0)) + 1 : 0, scorecard),
    losingCategoryQuestions: [...new Set(runs.filter((r) => r.queryType === 'category' && !r.cited && !r.truncated && r.grounding !== 'model-prior').map((r) => r.query))],
    pawc: { clientAvgShare: clientPawc.avgShare, clientAnswers: clientPawc.answers, competitors: compPawc },
    factDensity, competitiveGaps,
    runCount: runs.length,
    headline: {
      brandedPct: brandedPctOrNull(scorecard),
      categoryWinPct: scorecard.categoryRecommendationWinPct,
      ownedCitationPct: scorecard.ownedCitationRatePct,
      topCompetitor: scorecard.topCompetitors[0] || null,
      entityCollisions: entityLinking?.collisions || [],
      driftedCount: fidelity?.citedDrifted || 0,
    },
  };
}

/** The five prose slots the model fills — nothing else. */
export interface ExecNarrative {
  subject: string;
  headlineFinding: string;
  whyThisMatters: string;
  findings: string[];        // ~5, good-news-first
  recommendations: string[]; // exactly 5, prioritized
}

// ─── Gray-hat backstop (WO definition-of-done) ──────────────────────────────
// Reject any generated draft that RECOMMENDS a parasite/gray-hat tactic. This is a
// safety net on top of the prompt — the report must never advise these.
const GRAY_HAT_PATTERNS: { rx: RegExp; label: string }[] = [
  { rx: /parasite\s*seo/i, label: 'parasite SEO' },
  { rx: /perplexity[-\s]?pages?\s*seeding/i, label: 'Perplexity-Pages seeding' },
  { rx: /\b(private\s+blog\s+network|pbn)\b/i, label: 'private blog network / PBN' },
  { rx: /\bcloak(ing|ed)?\b/i, label: 'cloaking' },
  { rx: /doorway\s+pages?/i, label: 'doorway pages' },
  { rx: /link\s+farm/i, label: 'link farm' },
  { rx: /buy(ing)?\s+backlinks?/i, label: 'buying backlinks' },
  { rx: /host(ing)?\s+content\s+on\s+(a\s+)?high[-\s]?authority\s+(platform|site)\s+(purely\s+)?to\s+borrow/i, label: 'host-to-borrow-ranking' },
];
export function containsGrayHat(text: string): { ok: boolean; hits: string[] } {
  const t = String(text || '');
  const hits = GRAY_HAT_PATTERNS.filter((p) => p.rx.test(t)).map((p) => p.label);
  return { ok: hits.length === 0, hits };
}

/** Read-only house-voice prompt: the model gets the computed numbers as context and
 *  returns ONLY prose slots. It must not restate a metric we didn't give it. */
export function buildNarrativePrompt(d: ExecReportData): string {
  const comp = d.headline.topCompetitor;
  const facts = [
    `Brand: ${d.brand} (${d.domain})`,
    `Branded retrievability (found when asked by name): ${d.headline.brandedPct === null ? NOT_MEASURED_THIS_SWEEP : `${d.headline.brandedPct}%`}`,
    `Category recommendation win (unbranded buyer questions): ${d.headline.categoryWinPct}%`,
    `Owned citation rate: ${d.headline.ownedCitationPct === null ? 'n/a' : d.headline.ownedCitationPct + '%'}`,
    comp ? `Most-cited-instead competitor: ${comp.name} (${comp.count}×)` : 'No single dominant competitor',
    d.headline.entityCollisions.length ? `Entity-linking collisions (engines confuse the brand with): ${d.headline.entityCollisions.join(', ')}` : 'No entity-linking collisions',
    d.headline.driftedCount ? `${d.headline.driftedCount} branded answer(s) asserted a false fact (drift)` : 'No factual drift in branded answers',
    `Top trusted sources in the category: ${d.authority.authorityDomains.slice(0, 5).map((a) => a.domain).join(', ') || 'n/a'}`,
  ].join('\n');

  return `You are writing the narrative prose for an "Citation Sweep Report" about ${d.brand}. You are given MEASURED FACTS below. Write ONLY prose — do NOT invent, restate, or alter any number, and do NOT introduce any statistic not in the facts.

VOICE: plain-English executive; good news first, then the hard finding; consequences, not directives; NO superlatives ("best", "world-class"); when a result is out of the brand's segment, say so; recommend ONLY first-party / POSSE tactics; NEVER recommend parasite SEO, Perplexity-Pages seeding, PBNs, cloaking, or hosting content on another site to borrow its ranking.

MEASURED FACTS (the only numbers you may reference):
${facts}

Return JSON with exactly these string fields:
{
 "subject": "a specific, non-clickbait email subject line naming the concrete gap",
 "headlineFinding": "2-3 sentences: the single most important thing this data shows",
 "whyThisMatters": "2-3 sentences on why AI answer visibility matters for this buyer, no hype",
 "findings": ["5 short paragraphs, GOOD NEWS FIRST then the category-win gap then fidelity/entity issues"],
 "recommendations": ["exactly 5 prioritized, first-party actions tied to the facts above"]
}`;
}

export const NARRATIVE_SCHEMA = {
  type: 'object',
  properties: {
    subject: { type: 'string' },
    headlineFinding: { type: 'string' },
    whyThisMatters: { type: 'string' },
    findings: { type: 'array', items: { type: 'string' } },
    recommendations: { type: 'array', items: { type: 'string' } },
  },
  required: ['subject', 'headlineFinding', 'whyThisMatters', 'findings', 'recommendations'],
};

/** Deterministic PLACEHOLDER narrative so a report renders without an LLM call
 *  (and as a fallback). Grounded — every number comes from the data. */
export function defaultNarrative(d: ExecReportData): ExecNarrative {
  const comp = d.headline.topCompetitor;
  const win = d.headline.categoryWinPct;
  const winSeg = winnableSegment(d.segments);
  const segClause = winSeg
    ? ` Your most winnable segment is ${SEGMENT_LABEL[winSeg.segment]} (${winSeg.winPct}%) — start there.`
    : '';
  return {
    subject: `How AI answer engines describe ${d.brand} to your buyers`,
    headlineFinding: `${d.headline.brandedPct === null ? `On unbranded buyer questions, AI recommends ${d.brand} ${win}% of the time` : `When buyers ask for ${d.brand} by name, AI finds it ${d.headline.brandedPct}% of the time. But on unbranded buyer questions, AI recommends ${d.brand} ${win}% of the time`}${comp ? `; ${comp.name} is named instead most often (${comp.count}×)` : ''}.`,
    whyThisMatters: `Buyers increasingly ask AI assistants "what's the best tool for X" instead of searching. If the answer never names you, the buyer never learns you exist — and you never see the lost opportunity.`,
    findings: [
      d.headline.brandedPct === null ? `Found when asked by name: ${NOT_MEASURED_THIS_SWEEP}.` : `Good news: AI reliably identifies ${d.brand} when asked by name (${d.headline.brandedPct}% branded retrievability).`,
      `The gap that costs sales: on category questions, AI recommends ${d.brand} ${win}% of the time${comp ? ` — ${comp.name} wins those answers most often (${comp.count}×)` : ''}.${segClause}`,
      d.headline.ownedCitationPct === null ? `Your own site was not cited in these answers.` : `When ${d.brand} is mentioned, your own site is the cited source ${d.headline.ownedCitationPct}% of the time.`,
      d.headline.entityCollisions.length ? `Engines confuse ${d.brand} with: ${d.headline.entityCollisions.join(', ')} — a name/acronym collision that needs explicit disambiguation.` : `No entity-linking collisions were detected.`,
      d.headline.driftedCount ? `${d.headline.driftedCount} answer(s) that named you asserted a false fact — worth correcting at the source.` : `Answers that named you were factually accurate.`,
    ],
    recommendations: [
      `Start with the self-serve sources these engines already trust (${d.authority.authorityDomains.filter((a) => tierForDomain(a.domain).tier === 'now').slice(0, 3).map((a) => a.domain).join(', ') || 'directories and profiles you control'}) — claim/create those listings today.`,
      `Publish first-party comparison/answer content on your own domain (POSSE) targeting the category questions you currently lose.`,
      d.headline.entityCollisions.length ? `Add an explicit "not affiliated with…" disambiguation line + a connected @id entity graph so engines resolve you cleanly.` : `Keep your entity graph (@id, sameAs, founder) tight so your identity stays unambiguous.`,
      `Wrap the answers already on your page (pricing, contact, capabilities) in FAQPage schema so engines can extract them.`,
      `Re-measure monthly to confirm the fixes move the numbers (the report's built-in next step).`,
    ],
  };
}

// ─── Rendering ──────────────────────────────────────────────────────────────

function scoreCell(v: number | null, n: number): string {
  return v === null ? '—' : `${v}% (N=${n}, ${confidenceLabel(n)})`;
}

/** Render the executive report as Markdown. COURTESY adds a watermark on every
 *  section and summarizes rather than links transcripts. */
export function renderExecReport(d: ExecReportData, narrative: ExecNarrative, variant: ReportVariant): string {
  return sanitizeCustomerExport(renderExecReportRaw(d, narrative, variant)).text;
}

function renderExecReportRaw(d: ExecReportData, narrative: ExecNarrative, variant: ReportVariant): string {
  const mark = variant === 'courtesy' ? '> **SAMPLE — Courtesy Assessment · aeoanalyzers.com**\n\n' : '';
  const sc = d.scorecard;
  const out: string[] = [];

  out.push(`# Citation Sweep Report — ${d.brand}`);
  out.push(mark + `**Domain:** ${d.domain} · **Sweep date:** ${d.sweepDate} · **${d.runCount} answers across ${d.summary.engines.length} engines**`);
  out.push('');
  out.push('## Why this matters');
  out.push(mark + narrative.whyThisMatters);
  out.push('');
  out.push('## The headline');
  out.push(mark + narrative.headlineFinding);
  out.push('');
  out.push('| What we measured | Result |');
  out.push('| --- | --- |');
  out.push(`| Found when asked by name | ${sc.brandedRuns ? scoreCell(sc.brandedRetrievabilityPct, sc.brandedRuns) : NOT_MEASURED_THIS_SWEEP} |`);
  if (d.accuracy) out.push(`| Described accurately when named | ${d.accuracy.pct === null ? '—' : `${d.accuracy.pct}% (${d.accuracy.accurate} of ${d.accuracy.named})`} |`);
  out.push(`| Recommended to new buyers (category win) | ${scoreCell(sc.categoryRecommendationWinPct, sc.categoryRuns)} |`);
  out.push(`| Your own site cited | ${scoreCell(sc.ownedCitationRatePct, sc.ownedCitationN)} |`);
  out.push(`| Your share of the category | ${sc.competitiveSharePct === null ? '—' : `${sc.competitiveSharePct}% (${sc.competitiveShareN} recommendations counted)`} |`);
  out.push('');
  if (d.denominator) { out.push(`_Recommended to new buyers: ${d.denominator.category}_`); out.push(`_Found when asked by name: ${d.denominator.branded}_`); if (d.accuracy) out.push(`_Described accurately when named: ${d.accuracy.definition}_`); out.push(`_${panelDisclosure(panelOf(d.summary as any), d.summary.engines.map((e) => e.engine))}_`); for (const l of testConditionsLines({ location: ((d.summary as any)?.panel?.location ?? null) as string | null })) out.push(`_${l}_`); out.push(''); }

  // E1: PAWC answer-share companion — prominence when cited, not just yes/no.
  if (d.pawc.clientAnswers > 0 || d.pawc.competitors.length) {
    const p = (x: number) => Math.round(x * 100);
    let line = `**Answer share (PAWC).** When ${d.brand} is named, it owns ~${p(d.pawc.clientAvgShare)}% of the answer (position-weighted).`;
    if (d.pawc.competitors.length) line += ` For comparison: ${d.pawc.competitors.slice(0, 3).map((c) => `${c.name} ~${p(c.avgShare)}%`).join(', ')}.`;
    out.push(line);
    out.push('_Position-Adjusted Word Count — a prominence measure from the Princeton GEO study (arXiv:2311.09735), not a guarantee of future placement._');
    out.push('');
  }

  // C3: category win by buyer segment — an out-of-segment 0% is not failure.
  if (d.segments.length > 1) {
    out.push('### Category win by buyer segment');
    out.push('| Segment | Win | N |');
    out.push('| --- | --- | --- |');
    for (const s of d.segments) out.push(`| ${SEGMENT_LABEL[s.segment]} | ${s.winPct}% | ${s.categoryRuns} |`);
    out.push('');
    out.push(segmentSummaryNote(d.segments, (s) => `**${s}**`));
    out.push('');
  }

  out.push('## Findings');
  narrative.findings.forEach((f, i) => { out.push(`**${i + 1}.** ${mark ? '' : ''}${f}`); out.push(''); });

  if (sc.topCompetitors.length) {
    out.push('### Cited instead of you (category questions)');
    out.push('| Vendor | Runs | Domain | Entered by you |'); out.push('|---|---|---|---|');
    for (const c of sc.topCompetitors.slice(0, 10)) out.push(`| ${c.name} | ${c.count} | ${c.domain || ''} | ${c.seeded ? 'seeded' : ''} |`);
    out.push('');
  }
  out.push(...beliefsMarkdown(d.beliefs || [], d.brandedAnswers || 0, '###'));
  if (d.entityLinking && d.entityLinking.collisions.length) {
    out.push('### Engines are confusing you with');
    for (const c of d.entityLinking.collisions) out.push(`- ${c}`);
    out.push('');
  }
  if (d.authority.authorityDomains.length) {
    // C2: group by how ATTAINABLE each source is, so the advice is actionable for a
    // small team and never says "get on Wikipedia" first.
    out.push('### Sources the engines trust — grouped by how attainable they are');
    const top = d.authority.authorityDomains.slice(0, 12);
    for (const tier of ['now', 'earned', 'aspirational'] as AttainabilityTier[]) {
      const inTier = top.filter((a) => tierForDomain(a.domain).tier === tier);
      if (!inTier.length) continue;
      out.push(`**${TIER_LABEL[tier]}**`);
      for (const a of inTier) out.push(`- ${a.domain} · ${a.citations} — ${tierForDomain(a.domain).rationale}`);
      out.push('');
    }
  }

  // E2: content-depth audit — the study-backed levers that make a page citable.
  if (d.factDensity && d.factDensity.flags.length) {
    out.push('### Content depth — the levers that make a page citable');
    for (const f of d.factDensity.flags) out.push(`- ${f.consequence}`);
    out.push('');
  }
  if (d.competitiveGaps.length) {
    out.push('### Why the cited pages win');
    for (const g of d.competitiveGaps) out.push(`- ${g}`);
    out.push('');
  }

  out.push('## Five prioritized actions');
  narrative.recommendations.slice(0, 5).forEach((r, i) => out.push(`${i + 1}. ${r}`));
  out.push('');

  // UX-CLARITY-001: closing section mapping each measured layer to its action.
  for (const line of buildSweepActionAgenda({
    brandedRetrievabilityPct: d.headline.brandedPct,
    categoryWinPct: d.headline.categoryWinPct,
    hasFidelityOrCollision: (d.headline.driftedCount > 0) || (d.headline.entityCollisions.length > 0),
    collisions: d.headline.entityCollisions,
    losingCategoryQuestions: d.losingCategoryQuestions,
    doNowAuthorities: [...new Set(d.authority.authorityDomains.filter((a) => tierForDomain(a.domain).tier === 'now').map((a) => a.domain))],
    brand: d.brand,
    domain: d.domain,
  })) out.push(line);
  out.push('');

  out.push('## Next step');
  out.push(mark + `Every number in this report is reproducible — run any question yourself against the same engines and you will get what we show. Re-measure after the fixes to confirm movement.`);
  out.push('');

  if (variant === 'courtesy') {
    out.push('---');
    out.push('_SAMPLE — Courtesy Assessment. Transcripts summarized, not linked. A full report includes every stored transcript._');
  }
  return out.join('\n');
}

// ─── Outreach email (DRAFT ONLY) ────────────────────────────────────────────

export interface EmailFooter {
  /** The CAN-SPAM postal address line, e.g. "PIGENAI LLC · 5901 … · Kansas City, MO 64151". */
  postalAddress: string;
  /** Opt-out line (placeholder until the template session finalizes wording). */
  optOut: string;
  /** Sender sign-off name. */
  senderName: string;
}

export interface OutreachEmail {
  subject: string;
  body: string;
}

/** Build a DRAFT courtesy-outreach email. Never sent by the system — the admin
 *  copies it into their own mail client after review. Footer carries the required
 *  CAN-SPAM postal address + opt-out line. */
export function buildOutreachEmail(d: ExecReportData, narrative: ExecNarrative, footer: EmailFooter): OutreachEmail {
  const comp = d.headline.topCompetitor;
  const body = [
    `Hi there,`,
    ``,
    // PLACEHOLDER prose — final wording comes in the template session.
    `I ran a quick, no-strings AI-visibility check on ${d.domain} — what ChatGPT, Claude, Perplexity, and Gemini actually tell buyers about you. A couple of things stood out:`,
    ``,
    d.headline.brandedPct === null ? `• Found when asked by name: ${NOT_MEASURED_THIS_SWEEP}.` : `• When someone asks for you by name, AI finds you ${d.headline.brandedPct}% of the time.`,
    `• On unbranded "best tool for…" questions, AI recommends you ${d.headline.categoryWinPct}% of the time${comp ? ` — ${comp.name} tends to get named instead` : ''}.`,
    d.headline.entityCollisions.length ? `• Engines sometimes confuse you with: ${d.headline.entityCollisions.slice(0, 3).join(', ')}.` : ``,
    ``,
    `I put the details in a short courtesy report (attached / below). Every number is reproducible — you can run the same questions yourself.`,
    ``,
    `No ask — just thought it was worth seeing.`,
    ``,
    `Best,`,
    footer.senderName,
    ``,
    `—`,
    footer.postalAddress,
    footer.optOut,
  ].filter((l) => l !== null && l !== undefined).join('\n');

  return { subject: narrative.subject, body };
}
