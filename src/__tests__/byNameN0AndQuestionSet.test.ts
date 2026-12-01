import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { scoreRun, aggregateSweep, sweepScorecard, brandedPctOrNull, NOT_MEASURED_THIS_SWEEP, type SweepRunResult } from '../lib/citationSweep';
import { buildSweepReport } from '../lib/sweepReport';
import { buildSweepActionAgenda } from '../lib/sweepActions';
import { assembleReportData, renderExecReport, defaultNarrative } from '../lib/execReport';
import { buildCover } from '../lib/reportCover';
import { buildScoreCover, latestSweepFromRows, QUESTION_SET_LABEL } from '../lib/scoreCover';

/** Dec 1 2026 — a sweep with no by-name questions (the Nov 1 differentiator run) and the
 *  AEO Score cover naming the question set its "Recommended by engines" figure comes from. */
const d = JSON.parse(readFileSync('docs/baselines/aeoanalyzers-2026-09-01.json', 'utf8'));
const client = { domain: 'aeoanalyzers.com', brand: 'AEO Analyzers' };
const comps = [{ name: 'Profound', domain: 'tryprofound.com' }];
const allRuns: SweepRunResult[] = d.runs.map((r: any) => scoreRun(r, client, comps));
const mk = (runs: SweepRunResult[]): any => ({ domain: 'aeoanalyzers.com', brand: 'AEO Analyzers', runsPerQuery: 5, engines: ['claude', 'openai', 'perplexity', 'gemini'], skippedEngines: [], configured: ['claude', 'openai', 'perplexity', 'gemini'], summary: aggregateSweep(runs, client, comps), runs, persisted: true, generatedAt: '2026-11-01T12:00:00Z', tier: 'paid' });
const base = { competitors: comps, fidelity: null, entityLinking: null, authority: null, bots: null, truth: null, pageFactDensity: null, ownedDomains: [], isAdmin: false, savedView: true };
const categoryOnly = allRuns.filter((r) => r.queryType === 'category');

describe('by-name N=0: not measured in this sweep, never 0%', () => {
  it('a sweep with zero by-name runs says "not measured in this sweep" and drops the struggle paragraph', () => {
    expect(categoryOnly.length).toBeGreaterThan(0);
    const md = buildSweepReport({ ...base, result: mk(categoryOnly) });
    expect(md).toContain(NOT_MEASURED_THIS_SWEEP);
    expect(md).toContain(`| **Found when asked by name** — branded retrievability | ${NOT_MEASURED_THIS_SWEEP} |`);
    expect(md).not.toMatch(/even by name/);
    expect(md).not.toMatch(/\*\*0\/0\*\* \(0%\)/);
    expect(md).toContain(`- Found when asked by name (branded retrievability): ${NOT_MEASURED_THIS_SWEEP}`);
    expect(md).not.toMatch(/Found when asked by name\W+0%/);
    expect(md).not.toMatch(/by name, engines cited 0 sources/);
    expect(md).not.toMatch(/can't reliably find you by name/);
  });

  it('the action agenda has no by-name action when N=0 (screen and export pass null)', () => {
    const sc = sweepScorecard(categoryOnly, client, comps);
    expect(sc.brandedRuns).toBe(0);
    const agenda = buildSweepActionAgenda({ brandedRetrievabilityPct: brandedPctOrNull(sc), categoryWinPct: sc.categoryRecommendationWinPct, hasFidelityOrCollision: false, collisions: [], losingCategoryQuestions: [], doNowAuthorities: [], domain: 'aeoanalyzers.com' }).join('\n');
    expect(agenda).not.toMatch(/can't reliably find you by name/);
  });

  it('the executive report prints "not measured in this sweep" for by-name, not 0%', () => {
    const data = assembleReportData({ domain: 'aeoanalyzers.com', brand: 'AEO Analyzers', sweepDate: '2026-11-01', runs: categoryOnly, competitors: comps });
    expect(data.headline.brandedPct).toBeNull();
    const md = renderExecReport(data, defaultNarrative(data), 'paid');
    expect(md).toContain(`| Found when asked by name | ${NOT_MEASURED_THIS_SWEEP} |`);
    expect(md).not.toMatch(/can't reliably find you by name/);
    expect(md).not.toMatch(/by name[^\n]*\b0% /);
  });

  it('a sweep WITH by-name questions still renders the percentage', () => {
    const md = buildSweepReport({ ...base, result: mk(allRuns) });
    expect(md).toMatch(/\| \*\*Found when asked by name\*\* — branded retrievability \| \*\*\d+%\*\* \(N=\d+/);
  });
});

describe('AEO Score cover names its question set', () => {
  const eng = (cited: number, runs: number) => Array.from({ length: 4 }, (_, i) => ({ engine: `e${i}`, categoryCited: i === 0 ? cited : 0, categoryRuns: runs / 4 }));
  const mainRow = { created_at: '2026-11-01T10:00:00Z', summary: { engines: eng(0, 200), panel: { version: 'v1.2' } } };
  const diffRow = { created_at: '2026-11-01T14:00:00Z', summary: { engines: eng(4, 120), panel: { version: 'v1.2', series: 'differentiator' } } };
  const r: any = { score: 72, citationProbability: 40, criteria: [{ name: 'Schema', score: 3 }], scoreBreakdown: { entity: 70, density: 60, clarity: 80, structure: 75 } };

  it('with both sets: the headline is the main set and the differentiator gets its own labeled line', () => {
    const latest = latestSweepFromRows([diffRow, mainRow]); // newest first: differentiator is newer
    const md = buildCover(buildScoreCover(r, 'https://aeoanalyzers.com', 'AEO Analyzers', 'December 1, 2026', latest)).join('\n');
    expect(md).toContain('**0%**');
    expect(md).not.toContain('**3%**');
    expect(md).toContain(`${QUESTION_SET_LABEL.main}: 0 of 200 category answers, four engines, November 1st`);
    expect(md).toContain('Second question set (differentiator questions): 4 of 120 category answers, four engines, November 1st');
  });

  it('with only the differentiator set: it leads, named as the second question set', () => {
    const latest = latestSweepFromRows([diffRow]);
    const md = buildCover(buildScoreCover(r, 'https://aeoanalyzers.com', 'AEO Analyzers', 'December 1, 2026', latest)).join('\n');
    expect(md).toContain('**3%**');
    expect(md).toContain('Second question set (differentiator questions): 4 of 120 category answers, four engines, November 1st');
    expect(md).not.toContain(QUESTION_SET_LABEL.main);
  });

  it('with only the main set: it is named and no second line is printed', () => {
    const md = buildCover(buildScoreCover(r, 'https://aeoanalyzers.com', 'AEO Analyzers', 'December 1, 2026', latestSweepFromRows([mainRow]))).join('\n');
    expect(md).toContain(`${QUESTION_SET_LABEL.main}: 0 of 200 category answers`);
    expect(md).not.toContain('Second question set');
  });
});
