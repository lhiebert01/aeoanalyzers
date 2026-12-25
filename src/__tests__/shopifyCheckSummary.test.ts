import { describe, it, expect } from 'vitest';
import { summarizeCheck, checkMarkdown, type SummaryRun } from '../lib/shopifyCheckSummary';

const run = (o: Partial<SummaryRun>): SummaryRun => ({ engine: 'claude', query: 'q', queryType: 'branded', transcript: 'An answer.', sources: [], ...o });

describe('summarizeCheck', () => {
  it('does not call a name mix-up a find: the name used without the site is reported separately', () => {
    const s = summarizeCheck([
      run({ engine: 'perplexity', cited: true, domainCited: false }),
      run({ engine: 'claude', cited: false }),
    ]);
    expect(s.lines[0]).toBe('Asked about your store by name, no engine pointed to your site in the 2 answers that could be measured.');
    expect(s.lines[1]).toMatch(/^In 1 of those answers, an engine used your store's name/);
  });
  it('counts a find only when the answer points to the store site', () => {
    const s = summarizeCheck([run({ engine: 'gemini', cited: true, domainCited: true }), run({ engine: 'claude' })]);
    expect(s.lines[0]).toBe('Asked about your store by name, Gemini found it and pointed to your site in 1 of 2 answers.');
  });
  it('keeps failed, cut off and no-search answers out of the counts and lists them', () => {
    const s = summarizeCheck([
      run({ errored: true, transcript: '[error: timeout]' }),
      run({ queryType: 'category', grounding: 'model-prior' }),
      run({ queryType: 'category', truncated: true }),
      run({ queryType: 'category', grounding: 'search-grounded', sources: ['https://www.evo.com/a', 'https://evo.com/b', 'https://rei.com/c'] }),
    ]);
    expect(s.lines).toContain('For buyer questions, no engine recommended your store in the 1 answer that used a web search.');
    expect(s.lines.at(-1)).toBe('Not counted: 1 failed call, 1 buyer answer given without a web search and 1 answer cut off.');
    expect(s.topSources).toEqual([{ host: 'evo.com', answers: 1 }, { host: 'rei.com', answers: 1 }]);
  });
  it('leaves the store itself and redirect hosts out of the source list', () => {
    const s = summarizeCheck([run({ queryType: 'category', sources: ['https://shop.example.com/x', 'https://vertexaisearch.cloud.google.com/r', 'https://a.com'] })], 'shop.example.com');
    expect(s.topSources).toEqual([{ host: 'a.com', answers: 1 }]);
  });
});

describe('checkMarkdown', () => {
  it('carries every answer and its sources and no dollar figure', () => {
    const md = checkMarkdown('Test Store', 'Dec 25, 2026', 3, [run({ transcript: 'Hello', sources: ['https://a.com'] })]);
    expect(md).toContain('### Claude: q');
    expect(md).toContain('- https://a.com');
    expect(md).not.toMatch(/\$\s?\d/);
  });
});
