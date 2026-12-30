// No Why cell is ever empty (Dec 29 2026, after-launch item 21 brought forward before submission).
// Criterion names and notes below are copied from Quillfen Snow Goods audits on record.
import { describe, it, expect } from 'vitest';
import { scoreRows, NO_NOTE } from '../lib/scoreRows';

// Home page, Dec 29 2026 22:35 UTC (4:35 PM Central): Structure 55 showed an empty Why cell.
const HOME_435 = {
  scoreBreakdown: { entity: 65, density: 45, clarity: 50, structure: 55 },
  criteria: [
    { name: 'Entity Identity & Schema', feedback: 'Organization and WebSite JSON-LD structures are present.' },
    { name: 'Factual Density & Specs', feedback: 'Exact pricing figures ($600.00 to $785.95) are displayed.' },
    { name: 'Content Structure & Clarity', feedback: 'Section headings organize the main catalog sections.' },
    { name: 'Citation Readiness', feedback: 'Product titles and prices provide clear reference points.' },
  ],
};

// The Videographer Snowboard, Dec 29 2026 22:35 UTC: no criterion is about clarity.
const VIDEOGRAPHER_435 = {
  scoreBreakdown: { entity: 55, density: 15, clarity: 20, structure: 40 },
  criteria: [
    { name: 'Structured Data (Schema.org)', feedback: 'Product and Organization JSON-LD scripts are detected on the page.' },
    { name: 'Semantic HTML & Page Structure', feedback: 'The page uses standard heading elements (H1, H2, H3) for product titles.' },
    { name: 'Content Density & Technical Specs', feedback: 'The content contains price ($885.95) and image alt text.' },
    { name: 'OpenGraph & Meta Data', feedback: 'OpenGraph tags present title, price amount, currency, and image links correctly.' },
  ],
};

const byLabel = (rows: ReturnType<typeof scoreRows>) => Object.fromEntries(rows.map((r) => [r.label, r.notes]));

describe('score table: no empty Why cell', () => {
  it('a note whose name names two parts goes under both ("Content Structure & Clarity")', () => {
    const r = byLabel(scoreRows(HOME_435));
    expect(r.Structure).toEqual(['Section headings organize the main catalog sections.']);
    expect(r.Clarity).toContain('Section headings organize the main catalog sections.');
  });

  it('a scored part with no note says so, in a plain line', () => {
    const r = byLabel(scoreRows(VIDEOGRAPHER_435));
    expect(r.Clarity).toEqual([NO_NOTE]);
    expect(NO_NOTE).toBe('No separate note for this part in this run.');
  });

  it('"Structured Data" is the Entity part, not page structure', () => {
    const r = byLabel(scoreRows(VIDEOGRAPHER_435));
    expect(r.Entity).toContain('Product and Organization JSON-LD scripts are detected on the page.');
    expect(r.Structure).toEqual(['The page uses standard heading elements (H1, H2, H3) for product titles.']);
  });

  it('every scored row has a Why on both real runs; scores are unchanged', () => {
    for (const a of [HOME_435, VIDEOGRAPHER_435]) {
      const rows = scoreRows(a);
      for (const row of rows) expect(row.notes.length).toBeGreaterThan(0);
      expect(rows.map((x) => x.score)).toEqual([a.scoreBreakdown.entity, a.scoreBreakdown.density, a.scoreBreakdown.clarity, a.scoreBreakdown.structure]);
    }
  });

  it('a part with no score gets no made-up line', () => {
    const rows = scoreRows({ scoreBreakdown: { entity: 60 }, criteria: [] });
    expect(rows[0].notes).toEqual([NO_NOTE]);
    expect(rows.slice(1).every((r) => r.score === null && r.notes.length === 0)).toBe(true);
  });
});
