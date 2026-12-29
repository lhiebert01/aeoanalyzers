// Dec 29 2026 defect: publishing a Product block failed with "Access denied for metafieldsSet".
// The app asks Shopify only for read scopes, and Shopify lets an app write a metafield on a product
// or page only with write access to that product or page. Only the shop-owned Organization block
// worked. These tests tie the three places that must agree: the scopes in shopify.app.toml, the
// owner and key the server writes, and the key the theme block reads.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { blockMetafield } from '../../api/shopify';

const root = resolve(__dirname, '../..');
const toml = readFileSync(resolve(root, 'shopify/shopify.app.toml'), 'utf8');
const liquid = readFileSync(resolve(root, 'shopify/extensions/aeo-structured-data/blocks/aeo-structured-data.liquid'), 'utf8');
const server = readFileSync(resolve(root, 'api/shopify.ts'), 'utf8');
const scopes = (toml.match(/^\s*scopes\s*=\s*"([^"]*)"/m)?.[1] || '').split(',').map((x) => x.trim()).filter(Boolean);

const SHOP = 'gid://shopify/Shop/111';
const ITEMS: Record<string, { gid: string; writeScope: string }> = {
  product: { gid: 'gid://shopify/Product/222', writeScope: 'write_products' },
  faq: { gid: 'gid://shopify/Page/333', writeScope: 'write_content' },
};

describe('structured data is written only where the app has access', () => {
  it('the app still asks for read scopes only', () => {
    expect(scopes.length).toBeGreaterThan(0);
    expect(scopes.filter((s) => s.startsWith('write_'))).toEqual([]);
  });

  for (const [kind, { gid, writeScope }] of Object.entries(ITEMS)) {
    it(`${kind} blocks are owned by the shop unless the app holds ${writeScope}`, () => {
      const mf = blockMetafield(SHOP, kind, gid);
      if (!scopes.includes(writeScope)) expect(mf.ownerId).toBe(SHOP);
      expect(mf.key).toBe(`${kind}_${gid.split('/').pop()}`);
    });
  }

  it('the Organization block keeps its key on the shop', () => {
    expect(blockMetafield(SHOP, 'organization', SHOP)).toEqual({ ownerId: SHOP, key: 'organization' });
  });

  it('refuses an unknown kind or an id without a number', () => {
    expect(() => blockMetafield(SHOP, 'collection', 'gid://shopify/Collection/1')).toThrow();
    expect(() => blockMetafield(SHOP, 'product', 'gid://shopify/Product/abc')).toThrow();
  });

  it('every write and removal goes through blockMetafield', () => {
    const calls = [...server.matchAll(/await (setMetafield|deleteMetafield)\(c, ([^,]+),/g)].map((m) => m[2].trim());
    expect(calls.length).toBe(2);
    for (const owner of calls) expect(owner).toBe('mf.ownerId');
  });

  it('the theme block reads the same keys from the shop, never from the product or page', () => {
    expect(liquid).not.toMatch(/(product|page)\.metafields/);
    expect(liquid).toMatch(/'product_'\s*\|\s*append:\s*product\.id/);
    expect(liquid).toMatch(/'faq_'\s*\|\s*append:\s*page\.id/);
    expect((liquid.match(/shop\.metafields\['\$app:aeo'\]\[aeo_key\]\.value/g) || []).length).toBe(2);
  });
});
