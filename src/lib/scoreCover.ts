// WO-AEO-REPORT-POLISH-001 Lane C — the AEO Score report's cover inputs, from the stored
// AnalysisResult only. Same CoverInput shape as the Sweep (lib/reportCover.ts) so the two
// reports look like siblings. Every number here traces to a field on the result.
import type { AnalysisResult } from '../services/geminiService';
import { scoreMeaning, weakestDimension, DIMENSION_LABEL, scoreTier, recommendedLine, type CoverInput } from './reportCover';

/** WO-012 A: the domain's latest Citation Sweep, for page one ("Recommended by engines").
 *  Dec 1 2026: `series` names the question set (no marker = the main set). When the domain has
 *  both sets, the main set is the headline and `differentiator` carries the second set's figure. */
export interface LatestSweepFigure {
  cited: number; n: number; engines: number; at: string;
  series?: 'main' | 'differentiator';
  differentiator?: LatestSweepFigure | null;
}

export const QUESTION_SET_LABEL = {
  main: 'Main question set',
  differentiator: 'Second question set (differentiator questions)',
} as const;

type StoredSweepRow = { summary?: any; created_at: string };
const seriesOfSummary = (summary: any): 'main' | 'differentiator' => (summary?.panel?.series === 'differentiator' ? 'differentiator' : 'main');
function figureOf(row: StoredSweepRow): LatestSweepFigure | null {
  const engines: any[] = Array.isArray(row?.summary?.engines) ? row.summary.engines : [];
  const n = engines.reduce((a, e) => a + (Number(e.categoryRuns) || 0), 0);
  const cited = engines.reduce((a, e) => a + (Number(e.categoryCited) || 0), 0);
  return n ? { cited, n, engines: engines.length, at: row.created_at, series: seriesOfSummary(row.summary) } : null;
}

/** From stored sweeps (newest first): the latest MAIN-set sweep is the headline; the latest
 *  differentiator sweep rides along as the second set. With only one set, that set leads. */
export function latestSweepFromRows(rows: StoredSweepRow[]): LatestSweepFigure | null {
  const pick = (series: 'main' | 'differentiator') => {
    for (const r of rows || []) if (seriesOfSummary(r?.summary) === series) { const f = figureOf(r); if (f) return f; }
    return null;
  };
  const main = pick('main'), diff = pick('differentiator');
  if (main) return diff ? { ...main, differentiator: diff } : main;
  return diff;
}

const setLine = (f: LatestSweepFigure) =>
  `${QUESTION_SET_LABEL[f.series === 'differentiator' ? 'differentiator' : 'main']}: ${recommendedLine(f.cited, f.n, f.engines, f.at)}`;

const WEIGHT: Record<'entity' | 'density' | 'clarity' | 'structure', string> = { entity: '30% of score', density: '30% of score', clarity: '20% of score', structure: '20% of score' };

export function buildScoreCover(result: AnalysisResult, analyzedUrl: string, preparedBy: string, date: string, latestSweep?: LatestSweepFigure | null): CoverInput {
  const domain = (() => { try { return new URL(analyzedUrl.startsWith('http') ? analyzedUrl : `https://${analyzedUrl}`).hostname; } catch { return analyzedUrl; } })();
  const weak = weakestDimension(result.scoreBreakdown);
  const weakestCriterion = [...result.criteria].sort((a, b) => a.score - b.score)[0] || null;
  const critical = !!result.crawlerAccess?.criticalBlock;
  const headlines = [
    { plain: 'How citable your site is', precise: `AEO Score — ${scoreTier(result.score)} range`, value: `${result.score}/100`, note: critical ? 'capped: a citation-critical crawler is blocked' : undefined },
    { plain: 'Chance a page like this gets cited', precise: 'Citation Readiness — technical estimate, not a measured rate', value: `${result.citationProbability}%` },
    weak
      ? { plain: 'Weakest dimension', precise: DIMENSION_LABEL[weak.key], value: `${weak.value}/100`, note: WEIGHT[weak.key] }
      : { plain: 'Weakest criterion', precise: weakestCriterion?.name || '—', value: weakestCriterion ? `${weakestCriterion.score}/10` : '—' },
  ];
  const b = result.scoreBreakdown;
  const bars = b
    ? (['entity', 'density', 'clarity', 'structure'] as const).map((k) => ({ label: DIMENSION_LABEL[k], pct: b[k], detail: WEIGHT[k] }))
    : [];
  const meaning = scoreMeaning({ score: result.score, citationProbability: result.citationProbability, breakdown: b, crawlerCriticalBlock: critical, weakestCriterion });
  // The first three actions the report already computes: the three weakest criteria, which
  // "Top 3 Priorities" and "Implementation Instructions" expand.
  const firstThree = [...result.criteria].sort((a, c) => a.score - c.score).slice(0, 3).map((c) => ({ what: c.name, section: 'Top 3 Priorities' }));
  if (critical) firstThree.unshift({ what: 'Unblock the citation-critical AI crawlers at the site root', section: 'AI Crawler Access' });
  return {
    split: {
      readiness: { score: typeof result.score === 'number' ? result.score : null },
      recommended: latestSweep && latestSweep.n
        ? {
          pct: Math.round((100 * latestSweep.cited) / latestSweep.n),
          line: setLine(latestSweep),
          secondSet: latestSweep.series !== 'differentiator' && latestSweep.differentiator && latestSweep.differentiator.n
            ? `${setLine({ ...latestSweep.differentiator, series: 'differentiator' })}. Reported on its own line and kept separate from the main figure.`
            : null,
        }
        : { pct: null, line: '' },
    },
    title: 'AEO Analysis Report',
    brand: null,
    domain,
    date,
    preparedBy,
    headlines,
    barsTitle: 'The four dimensions of the score',
    bars,
    meaning,
    firstThree: firstThree.slice(0, 3),
    pointer: 'Appendix A carries the paste-ready schema; every recommendation in full follows the summary.',
  };
}
