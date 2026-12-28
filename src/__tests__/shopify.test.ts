// WO-AEO-SHOPIFY-001: plans, caps, grounded structured data and session tokens.
import { describe, it, expect, beforeAll } from 'vitest';
import crypto from 'node:crypto';
import { standing, checkAllowance, periodStart, planFromSubscriptionName, SHOP_PLANS, TRIAL_PAGES } from '../lib/shopifyPlans';
import { scriptSafeJson, productJsonLd, organizationJsonLd, extractFaq, faqJsonLd, existingJsonLdTypes, validGtin, socialLinks, type ShopifyProduct } from '../lib/shopifyJsonLd';
import { verifySessionToken, verifyWebhookHmac, encrypt, decrypt, looksLikeShopifyToken } from '../../api/_lib/shopify';

const NOW = new Date('2026-12-24T12:00:00Z');
const sub = (o: Partial<{ name: string; status: string; trialDays: number; createdAt: string; test: boolean }> = {}) =>
  [{ name: 'AEO Analyzers Starter', status: 'ACTIVE', trialDays: 7, createdAt: '2026-12-22T12:00:00Z', test: true, ...o }];

describe('Shopify plans (Part C)', () => {
  it('has the two prices and caps the work order sets', () => {
    expect(SHOP_PLANS.starter).toMatchObject({ priceUsd: 49, pagesPerPeriod: 15, checksPerPeriod: 3 });
    expect(SHOP_PLANS.growth).toMatchObject({ priceUsd: 129, pagesPerPeriod: 50, checksPerPeriod: 8 });
  });
  it('reads the plan from the subscription name, billing API or managed pricing', () => {
    expect(planFromSubscriptionName('AEO Analyzers Growth')).toBe('growth');
    expect(planFromSubscriptionName('Starter')).toBe('starter');
    expect(planFromSubscriptionName('Something else')).toBeNull();
  });
  it('no active subscription means no plan, and nothing runs', () => {
    const s = standing([], NOW);
    expect(s.plan).toBe('none');
    expect(checkAllowance(s, 'page_audit', 0).allowed).toBe(false);
    expect(standing(sub({ status: 'CANCELLED' }), NOW).plan).toBe('none');
  });
  it('the trial is the audit only: six pages, no checks, no publishing', () => {
    const s = standing(sub(), NOW);
    expect(s.inTrial).toBe(true);
    expect(checkAllowance(s, 'page_audit', 0, TRIAL_PAGES).allowed).toBe(true);
    expect(checkAllowance(s, 'page_audit', TRIAL_PAGES, 1).allowed).toBe(false);
    expect(checkAllowance(s, 'citation_check', 0).allowed).toBe(false);
    expect(checkAllowance(s, 'publish').allowed).toBe(false);
  });
  it('after the trial the paid caps apply, at the cap, under and over', () => {
    const s = standing(sub({ createdAt: '2026-12-01T00:00:00Z' }), NOW);
    expect(s.inTrial).toBe(false);
    expect(checkAllowance(s, 'publish').allowed).toBe(true);
    expect(checkAllowance(s, 'citation_check', 2).allowed).toBe(true); // 3rd of 3
    expect(checkAllowance(s, 'citation_check', 3).allowed).toBe(false); // 4th of 3
    expect(checkAllowance(s, 'page_audit', 14).allowed).toBe(true);
    expect(checkAllowance(s, 'page_audit', 15).allowed).toBe(false);
    const g = standing(sub({ name: 'AEO Analyzers Growth', createdAt: '2026-11-01T00:00:00Z' }), NOW);
    expect(checkAllowance(g, 'citation_check', 7).allowed).toBe(true);
    expect(checkAllowance(g, 'citation_check', 8).allowed).toBe(false);
    expect(checkAllowance(g, 'page_audit', 50).allowed).toBe(false);
  });
  it('trial audits never use up the first paid month', () => {
    const s = standing(sub({ createdAt: '2026-12-10T00:00:00Z' }), NOW); // trial ended Dec 17
    expect(periodStart(s, '2026-12-10T00:00:00Z', NOW).toISOString()).toBe('2026-12-17T00:00:00.000Z');
    const later = standing(sub({ createdAt: '2026-10-10T00:00:00Z' }), NOW);
    expect(periodStart(later, '2026-10-10T00:00:00Z', NOW).toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });
});

const shop = { name: 'Lantern Goods', url: 'https://lanterngoods.example' };
const product: ShopifyProduct = {
  id: 'gid://shopify/Product/1', handle: 'brass-lantern', title: 'Brass Lantern', description: 'A  brass lantern.\n',
  vendor: 'Lantern Goods', images: ['https://cdn.example/l.jpg'], currency: 'USD', onlineStoreUrl: null,
  variants: [{ price: '45.5', sku: 'BL-1', barcode: '036000291452', availableForSale: true }],
};

describe('Structured data is built only from the store\'s own data (Part B4)', () => {
  it('Product carries what the store entered and nothing invented', () => {
    const ld = productJsonLd(product, shop)!;
    expect(ld).toMatchObject({ '@type': 'Product', name: 'Brass Lantern', description: 'A brass lantern.', sku: 'BL-1', gtin: '036000291452' });
    expect((ld.offers as any).price).toBe('45.50');
    expect((ld.offers as any).availability).toBe('https://schema.org/InStock');
    const text = JSON.stringify(ld);
    for (const k of ['aggregateRating', 'review', 'ratingValue', 'itemCondition']) expect(text).not.toContain(k);
  });
  it('leaves out an empty field and an invalid barcode instead of guessing', () => {
    const ld = productJsonLd({ ...product, vendor: '', description: '', variants: [{ price: '10', barcode: 'ABC123', sku: '' }] }, shop)!;
    expect(ld.brand).toBeUndefined();
    expect(ld.description).toBeUndefined();
    expect(ld.gtin).toBeUndefined();
    expect((ld.offers as any).availability).toBeUndefined();
    expect(validGtin('036000291453')).toBeNull(); // bad check digit
    expect(validGtin('4006381333931')).toBe('4006381333931');
  });
  it('Organization has the store name and address, and only https social links', () => {
    const ld = organizationJsonLd({ ...shop, sameAs: ['https://instagram.com/lanterngoods', 'http://x.com/a'] });
    expect(ld).toMatchObject({ '@type': 'Organization', name: 'Lantern Goods', url: 'https://lanterngoods.example' });
    expect(ld.sameAs).toEqual(['https://instagram.com/lanterngoods']);
  });
  it('FAQ comes only from questions already on the page', () => {
    const html = '<h2>Shipping</h2><p>Fast.</p><h3>Do you ship to Canada?</h3><p>Yes, in 5 days.</p><details><summary>Can I return it?</summary><p>Within 30 days.</p></details>';
    const pairs = extractFaq(html);
    expect(pairs.map((p) => p.question)).toEqual(['Do you ship to Canada?', 'Can I return it?']);
    expect(pairs[0].answer).toBe('Yes, in 5 days.');
    expect(faqJsonLd([], 'https://x')).toBeNull();
    expect(extractFaq('<h2>About us</h2><p>We make lanterns.</p>')).toEqual([]);
  });
  it('sees the theme\'s own markup so it never adds a competing copy', () => {
    const html = '<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Product"},{"@type":["Organization","Brand"]}]}</script>';
    expect([...existingJsonLdTypes(html)].sort()).toEqual(['Brand', 'Organization', 'Product']);
  });
  it('no store value can close the script tag, and the JSON reads back the same', () => {
    const v = { name: 'Lamp </script><img src=x onerror=alert(1)> & co' };
    const out = scriptSafeJson(v);
    expect(out).not.toMatch(/[<>&]/);
    expect(JSON.parse(out)).toEqual(v);
  });
  it('finds profile links, not share buttons', () => {
    const html = '<a href="https://www.instagram.com/lanterngoods/">i</a><a href="https://www.facebook.com/sharer/sharer.php?u=x">s</a>';
    expect(socialLinks(html)).toEqual(['https://www.instagram.com/lanterngoods']);
  });
});

describe('Session tokens, webhooks and stored tokens (Parts B1, F2)', () => {
  const SECRET = 'test-secret', KEY = 'test-client-id';
  beforeAll(() => {
    process.env.SHOPIFY_API_SECRET = SECRET;
    process.env.SHOPIFY_API_KEY = KEY;
    process.env.SHOPIFY_TOKEN_KEY = crypto.randomBytes(32).toString('base64');
  });
  const sign = (payload: Record<string, unknown>, secret = SECRET) => {
    const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${h}.${p}.${crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url')}`;
  };
  const t = Math.floor(Date.now() / 1000);
  const good = { iss: 'https://demo.myshopify.com/admin', dest: 'https://demo.myshopify.com', aud: KEY, sub: '42', exp: t + 60, nbf: t - 5 };
  it('accepts a valid token and names the store', () => {
    expect(verifySessionToken(sign(good))).toEqual({ shop: 'demo.myshopify.com', userId: '42' });
    expect(looksLikeShopifyToken(sign(good))).toBe(true);
  });
  it('refuses a wrong signature, an expired token, another app, or a mismatched store', () => {
    expect(verifySessionToken(sign(good, 'other'))).toBeNull();
    expect(verifySessionToken(sign({ ...good, exp: t - 60 }))).toBeNull();
    expect(verifySessionToken(sign({ ...good, aud: 'other-app' }))).toBeNull();
    expect(verifySessionToken(sign({ ...good, iss: 'https://evil.myshopify.com/admin' }))).toBeNull();
    expect(verifySessionToken(sign({ ...good, dest: 'https://evil.example' }))).toBeNull();
  });
  it('checks the webhook HMAC', () => {
    const body = Buffer.from('{"shop_domain":"demo.myshopify.com"}');
    const h = crypto.createHmac('sha256', SECRET).update(body).digest('base64');
    expect(verifyWebhookHmac(body, h)).toBe(true);
    expect(verifyWebhookHmac(body, h.replace(/.$/, h.endsWith('A') ? 'B' : 'A'))).toBe(false);
    expect(verifyWebhookHmac(body, undefined)).toBe(false);
  });
  it('stores access tokens encrypted, never in the clear', () => {
    const blob = encrypt('shpat_secret');
    expect(blob).not.toContain('shpat_secret');
    expect(decrypt(blob)).toBe('shpat_secret');
  });
});
