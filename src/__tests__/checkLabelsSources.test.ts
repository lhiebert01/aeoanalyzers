// Dec 28 2026: one rule for by-name labels, and how sources are shown and counted (both products).
// The answer texts are real by-name answers from the Quillfen Snow Goods check of Dec 28 2026.
import { describe, it, expect } from 'vitest';
import { byNameOutcome, summarizeCheck, STATES_NOT_FOUND } from '../lib/shopifyCheckSummary';
import { sourceLabel, firstSources, chunkAddress, grokCited, isGoogleRedirect } from '../lib/sourceDisplay';

const run = (transcript: string, cited = true, extra: any = {}) => ({ engine: 'gemini', query: 'Is Quillfen Snow Goods a good place to buy snowboards?', queryType: 'branded', cited, domainCited: false, transcript, sources: [], ...extra });

describe('by-name labels: one rule', () => {
  const notFound = [
    'Quillfen Snow Goods is not a real or recognized retailer for snowboarding equipment. For buying snowboards, reputable online retailers include Evo (evo.com).',
    'There is no real-world brand or product line called "Quillfen Snow Goods." The name "Quillfen" primarily refers to an educational YouTube channel.',
    '"Quillfen Snow Goods" is not an established or recognized snowboard retailer.',
    'No company, product, or brand called Quillfen Snow Goods appears in web search results. The closest match is NORDBLANC\u2019s QUILL jacket.',
    'No, Quillfen Snow Goods is not a real shop\u2014it is a synthetic outdoor-gear example created for a marketing analytics demo.',
    'I wouldn\u2019t recommend **Quillfen Snow Goods**: I found no credible independent reviews, established retailer profile, or verifiable reputation for it.',
    '\u201cQuillfen Snow Goods\u201d does not appear to be a verifiable public company, product, or website.',
    'Quillfen Snow Goods is not a recognized brand or company. However, "Quillfen" is associated with various entities.',
    'I couldn\'t find any reviews or information about Quillfen Snow Goods.',
  ];
  it('says it cannot find the store, then names a near match: "does not find your store"', () => {
    for (const t of notFound) expect([t.slice(0, 50), byNameOutcome(run(t))]).toEqual([t.slice(0, 50), 'not-found']);
  });
  it('states what the store is and gets it wrong: "uses the name"', () => {
    expect(byNameOutcome(run('Quillfen Snow Goods is a fictional company featured in the "Candlewright: Incident Room" forensic simulation game.'))).toBe('name-wrong');
    expect(STATES_NOT_FOUND.test('Quillfen Snow Goods is a fictional brand featured in a game.')).toBe(false);
  });
  it('found stays found; not cited stays not found', () => {
    expect(byNameOutcome(run('Quillfen Snow Goods sells snowboards at quillfen-snow-goods.myshopify.com.', true, { domainCited: true }))).toBe('found');
    expect(byNameOutcome(run('Try Evo or REI.', false))).toBe('not-found');
  });
  it('the summary line counts with the same rule', () => {
    const runs = [...notFound.map((t) => run(t)), run('Quillfen Snow Goods is a fictional company featured in a game.')];
    const line = summarizeCheck(runs as any).lines.find((l) => /used your store's name/.test(l)) || '';
    expect(line).toMatch(/^In 1 of those answers/);
  });
});

describe('sources: readable, cited only, counted as shown', () => {
  const R = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/AUZIYQF' + 'x'.repeat(200);
  it('a Gemini chunk stores the real address: resolved target, else the domain title, else the redirect', () => {
    expect(chunkAddress(R, 'rei.com', 'https://www.rei.com/c/snowboards')).toBe('https://www.rei.com/c/snowboards');
    expect(chunkAddress(R, 'rei.com', null)).toBe('https://rei.com/');
    expect(chunkAddress(R, 'Snowboards | REI', null)).toBe(R);
    expect(chunkAddress(R, 'rei.com', R)).toBe('https://rei.com/');
  });
  it('a saved redirect is shown as a short label, never the long address', () => {
    expect(isGoogleRedirect(R)).toBe(true);
    expect(sourceLabel(R)).toBe('A Google search result (Google hid the address)');
    expect(sourceLabel('https://www.evo.com/shop/snowboard/snowboards')).toBe('evo.com/shop/snowboard/snowboards');
  });
  it('Grok: only the sources the answer cites; with none inline, the first 10 consulted', () => {
    const consulted = Array.from({ length: 80 }, (_, i) => `https://site${i}.example/`);
    expect(grokCited(['https://evo.com/', 'https://evo.com/'], consulted)).toEqual(['https://evo.com/']);
    expect(grokCited([], consulted)).toEqual(consulted.slice(0, 10));
  });
  it('first 10 shown with how many more; the cited-sites count uses the same 10', () => {
    const many = Array.from({ length: 60 }, (_, i) => `https://site${i}.example/page`);
    expect(firstSources(many)).toEqual({ shown: many.slice(0, 10), more: 50 });
    const s = summarizeCheck([{ engine: 'grok', query: 'Where can I buy snowboards online?', queryType: 'category', cited: false, transcript: 'Try Evo.', sources: many, grounding: 'search-grounded' } as any]);
    expect(s.topSources.length).toBe(5);
    expect(s.topSources.every((t) => /^site[0-9]\.example$/.test(t.host))).toBe(true);
  });
});
