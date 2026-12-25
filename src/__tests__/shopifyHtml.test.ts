import { describe, it, expect } from 'vitest';
import { leanStoreHtml, storeRecommendation, splitStoreWide } from '../lib/shopifyHtml';

describe('leanStoreHtml', () => {
  it('drops scripts, styles and svg but keeps JSON-LD and body markup', () => {
    const html = '<head><script>var a=1</script><style>.x{}</style><script type="application/ld+json">{"@type":"Product"}</script></head><body><main><h1>Board</h1><svg><path/></svg><p>Text</p></main></body>';
    const out = leanStoreHtml(html);
    expect(out).not.toContain('var a=1');
    expect(out).not.toContain('.x{}');
    expect(out).not.toContain('<svg');
    expect(out).toContain('"@type":"Product"');
    expect(out).toContain('<h1>Board</h1>');
    expect(out).toContain('<p>Text</p>');
  });
});

describe('storeRecommendation', () => {
  it('removes the llms.txt study note and editorial schema advice', () => {
    expect(storeRecommendation('Optional, and labelled honestly: **no evidence**')).toBeNull();
    expect(storeRecommendation('Implement NewsArticle or Article schema with author.')).toBeNull();
  });
  it('keeps product advice and strips markdown', () => {
    expect(storeRecommendation('Populate the Product `description` with **real** specs.')).toBe('Populate the Product description with real specs.');
  });
});

describe('splitStoreWide', () => {
  it('moves advice seen on two or more pages to the store list', () => {
    const r = splitStoreWide([['a', 'b'], ['a', 'c'], ['d']]);
    expect(r.storeWide).toEqual(['a']);
    expect(r.perPage).toEqual([['b'], ['c'], ['d']]);
  });
  it('keeps advice seen on one page with that page', () => {
    expect(splitStoreWide([['x'], ['y']]).storeWide).toEqual([]);
  });
});

import { pluralNoun } from '../lib/shopifyHtml';
describe('pluralNoun', () => {
  it('makes drafted questions read naturally', () => {
    expect(pluralNoun('Snowboard')).toBe('snowboards');
    expect(pluralNoun('accessories')).toBe('accessories');
    expect(pluralNoun('Accessory')).toBe('accessories');
    expect(pluralNoun('Watch')).toBe('watches');
    expect(pluralNoun('Toy')).toBe('toys');
  });
});
