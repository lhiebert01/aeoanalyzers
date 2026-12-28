// The per-page score table, built one way for the Shopify app and aeoanalyzers.com (Dec 28 2026).
// Always the same four rows as the headline breakdown, on the same 0 to 100 scale. The model's own
// criteria (free-form names, 0 to 10) are kept only as the notes under the row they belong to.
// Display only: the stored result, priorities, roadmap and reports still read `criteria` as before.
// Must stay import-free and LLM-free.

export const SCORE_ROWS = [
  { key: 'entity', label: 'Entity', re: /entit|schema|structured data|json-?ld|open ?graph|identity|brand|organi[sz]ation|markup|meta/i },
  { key: 'density', label: 'Content density', re: /densit|fact|statistic|data point|number|specific|detail|depth|citab|evidence|proof|hook/i },
  { key: 'clarity', label: 'Clarity', re: /clarit|answer|direct|readab|question|faq|intent|concise|plain|summar/i },
  { key: 'structure', label: 'Structure', re: /structur|heading|semantic|html|hierarch|layout|chunk|section|list|format/i },
] as const;

export type ScoreRowKey = (typeof SCORE_ROWS)[number]['key'];
export interface ScoreRow { key: ScoreRowKey; label: string; score: number | null; notes: string[] }

interface Input {
  scoreBreakdown?: Partial<Record<ScoreRowKey, number>> | null;
  criteria?: Array<{ name?: string; feedback?: string }> | null;
}

/** Four rows, always in this order. A model criterion goes under the first row its name matches;
 *  one that matches none is placed by its feedback text, and otherwise under Clarity. */
export function scoreRows(r: Input): ScoreRow[] {
  const rows: ScoreRow[] = SCORE_ROWS.map((d) => {
    const v = r.scoreBreakdown?.[d.key];
    return { key: d.key, label: d.label, score: typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : null, notes: [] };
  });
  for (const c of r.criteria || []) {
    const note = String(c?.feedback || '').trim();
    if (!note) continue;
    const name = String(c?.name || '');
    let i = SCORE_ROWS.findIndex((d) => d.re.test(name));
    if (i < 0) i = SCORE_ROWS.findIndex((d) => d.re.test(note));
    if (i < 0) i = 2;
    rows[i].notes.push(note);
  }
  return rows;
}
