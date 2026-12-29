// Dec 29 2026 ruling: no audit text a merchant reads may promise or predict an outcome (both
// products). The model is told; this pins the deterministic check that runs on the finished text
// in applyAccuracyGuards, on Shopify audit save, and when a saved audit is opened.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { noOutcomeWording, applyNoOutcomeWording, OUTCOME_WORDING } from '../lib/outcomeWording';
import { applyAccuracyGuards, type AnalysisResult } from '../services/geminiService';
import { classifySiteType } from '../lib/brandType';

// Real sentences from audits on record (Quillfen Snow Goods, Dec 28 and 29 2026), one per pattern.
const BEFORE_AFTER: Array<[string, string]> = [
  ['To become a primary Source of Truth for answer engines, the site can expand entity details by integrating Product schema for featured items.',
    'The site can expand entity details by integrating Product schema for featured items.'],
  ['Adding Product schema markup for featured snowboards on the homepage will help search engines parse inventory details directly.',
    'Add Product schema markup for featured snowboards on the homepage so that answer engines can parse inventory details directly.'],
  ['Adding technical specifications such as board length, flex rating, core material, and sidecut radius will increase citable data density.',
    'Add technical specifications such as board length, flex rating, core material, and sidecut radius.'],
  ['Including explanatory text regarding intended terrain and riding styles will help AI engines answer buyer intent queries.',
    'Include explanatory text regarding intended terrain and riding styles so that answer engines can answer buyer intent queries.'],
  ['Basic structural markup and headings exist, but the page would benefit from structured HTML tables for specifications.',
    'Basic structural markup and headings exist. Add structured HTML tables for specifications.'],
  ['Include a structured HTML table of product specifications to improve citation readiness.',
    'Include a structured HTML table of product specifications for citation readiness.'],
  ["To become a primary 'Source of Truth' for AI answer engines, the page needs detailed technical specs.",
    'The page needs detailed technical specs.'],
  ['No brand story, designer notes, customer reviews, or material guarantees are provided.',
    'No brand story, designer notes, customer reviews, or material warranties are provided.'],
];

// Every phrase the ruling names, in a sentence the rewrites cannot fix: it must be dropped.
const MUST_NOT_SHOW = [
  'This will increase your traffic.', 'This will help you rank.', 'Schema will improve visibility.',
  'These changes improve trust.', 'A FAQ can boost citations.', 'We guarantee results.',
  'This ensures you are cited.', 'You will get cited more often.', 'The page becomes more likely to be cited.',
  'It becomes a source of truth.',
];

describe('audit text never promises or predicts an outcome', () => {
  for (const [before, after] of BEFORE_AFTER) {
    it(`rewrites: ${before.slice(0, 60)}...`, () => {
      expect(noOutcomeWording(before)).toBe(after);
      expect(OUTCOME_WORDING.test(noOutcomeWording(before))).toBe(false);
    });
  }

  for (const s of MUST_NOT_SHOW) {
    it(`never shows: ${s}`, () => {
      expect(OUTCOME_WORDING.test(s)).toBe(true); // the check knows the phrase
      const out = noOutcomeWording(`The page has a title. ${s}`);
      expect(OUTCOME_WORDING.test(out)).toBe(false);
      expect(out).toContain('The page has a title.');
    });
  }

  it('leaves neutral text, numbers and "so that answer engines can" untouched', () => {
    const t = 'The page lists 12 products. Add Product JSON-LD so that answer engines can read each price.';
    expect(noOutcomeWording(t)).toBe(t);
  });

  it('reaches the screen clean through applyAccuracyGuards, scores unchanged', () => {
    const result: AnalysisResult = {
      score: 51, citationProbability: 40,
      scoreBreakdown: { entity: 55, density: 40, clarity: 45, structure: 65 } as any,
      summary: BEFORE_AFTER[0][0] + ' ' + MUST_NOT_SHOW[0],
      criteria: [{ name: 'Entity', score: 5, feedback: BEFORE_AFTER[1][0] }, { name: 'Content density', score: 4, feedback: BEFORE_AFTER[2][0] }],
      recommendations: [BEFORE_AFTER[3][0], 'We guarantee results.', 'Add an FAQ section with five questions.'],
    };
    const g = applyAccuracyGuards(result, classifySiteType('<html><body><h1>Shop</h1></body></html>'));
    const shown = [g.summary, ...g.criteria.map((c) => c.feedback), ...g.recommendations].join('\n');
    expect(shown).not.toMatch(OUTCOME_WORDING);
    expect(g.score).toBe(51);
    expect(g.scoreBreakdown).toEqual({ entity: 55, density: 40, clarity: 45, structure: 65 });
    expect(g.criteria.map((c) => c.score)).toEqual([5, 4]);
    expect(g.recommendations).toContain('Add an FAQ section with five questions.');
    expect(g.recommendations).not.toContain('');
  });

  it('cleans the checklist and drops items left empty', () => {
    const r: any = { implementationChecklist: [{ action: 'We guarantee results.' }, { action: 'Adding FAQPage schema will improve engine parsing.' }] };
    applyNoOutcomeWording(r);
    expect(r.implementationChecklist.map((i: any) => i.action)).toEqual(['Add FAQPage schema.']);
  });

  it('runs on Shopify audit save, on Shopify history, and when a saved web audit opens', () => {
    const server = readFileSync(resolve(__dirname, '../../api/shopify.ts'), 'utf8');
    expect(server).toMatch(/const result = applyNoOutcomeWording\(b\.result/);
    expect(server).toMatch(/if \(a\?\.result\) applyNoOutcomeWording\(a\.result\)/);
    const app = readFileSync(resolve(__dirname, '../App.tsx'), 'utf8');
    expect(app).toMatch(/setResult\(applyNoOutcomeWording\(data\)\)/);
    const svc = readFileSync(resolve(__dirname, '../services/geminiService.ts'), 'utf8');
    expect(svc).toMatch(/NO PREDICTED OUTCOMES/);
  });
});
