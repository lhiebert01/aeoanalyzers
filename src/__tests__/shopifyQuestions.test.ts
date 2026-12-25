import { describe, it, expect } from 'vitest';
import { draftQuestions, mainCategory, typePhrases, isGeneric, pluralPhrase, singularPhrase } from '../lib/shopifyQuestions';

const devStore = [
  { productType: 'snowboard' }, { productType: 'snowboard' }, { productType: 'snowboard' },
  { productType: 'accessories' }, { productType: 'giftcard' }, { productType: 'Gift Card' },
];

describe('shopify buyer question drafting', () => {
  it('pairs a generic type with the main category in natural plural form', () => {
    const q = draftQuestions('Test Store', devStore);
    expect(q.category).toEqual([
      'Where can I buy snowboards online?',
      'Where can I buy snowboard accessories online?',
      'What are the best snowboard brands?',
    ]);
    expect(q.branded[1]).toBe('Is Test Store a good place to buy snowboards?');
  });

  it('never drafts a question from a lone generic word', () => {
    const q = draftQuestions('Shop', [{ productType: 'Accessories' }, { productType: 'Products' }]);
    expect(q.category).toEqual([]);
    expect(q.branded[1]).toBe('Is Shop a good place to shop?');
    for (const line of [...q.category, ...q.branded]) expect(line).not.toMatch(/buy (accessories|products)\b/);
  });

  it('falls back to the Shopify taxonomy category when product types are generic', () => {
    expect(mainCategory([{ productType: 'Accessories', category: 'Snowboards' }, { productType: '', category: 'Snowboards' }])).toBe('snowboard');
    expect(typePhrases([{ productType: 'Accessories', category: 'Snowboards' }], 'snowboard')).toEqual(['snowboard accessories']);
  });

  it('picks the most common specific type as the main category', () => {
    expect(mainCategory([{ productType: 'Candle' }, { productType: 'Wax Melts' }, { productType: 'candles' }])).toBe('candle');
  });

  it('plural and singular phrases', () => {
    expect(pluralPhrase('Snowboard')).toBe('snowboards');
    expect(pluralPhrase('snowboard binding')).toBe('snowboard bindings');
    expect(pluralPhrase('accessory')).toBe('accessories');
    expect(pluralPhrase('glass')).toBe('glasses');
    expect(pluralPhrase('boots')).toBe('boots');
    expect(singularPhrase('accessories')).toBe('accessory');
    expect(singularPhrase('snowboards')).toBe('snowboard');
    expect(isGeneric('Gift Sets')).toBe(true);
    expect(isGeneric('wax melts')).toBe(false);
  });
});
