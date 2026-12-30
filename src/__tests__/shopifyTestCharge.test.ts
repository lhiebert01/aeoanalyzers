// Dec 29 2026: a development store (Shopify's flag or our per-store list) always gets a test charge;
// any other store gets a real charge. Replaces the global SHOPIFY_BILLING_TEST switch.
import { describe, it, expect, vi } from 'vitest';

vi.mock('../shopify/api', () => ({ call: vi.fn(), idToken: vi.fn(), toast: vi.fn() }));
const { subscriptionArgs } = await import('../../api/shopify');

const DAY = 86_400_000;
const now = Date.parse('2026-12-30T06:00:00Z');
const LIST = 'aeo-analyzers-test-store.myshopify.com, quillfen-snow-goods.myshopify.com';

describe('test charge only for development stores', () => {
  it('a real store gets a real charge, even with the old global switch still set', () => {
    process.env.SHOPIFY_BILLING_TEST = '1';
    try {
      const a = subscriptionArgs('starter', 'real-merchant.myshopify.com', { plan: { partnerDevelopment: false } }, false, undefined, now, '');
      expect(a.test).toBe(false);
      expect(a.trialDays).toBe(7);
    } finally { delete process.env.SHOPIFY_BILLING_TEST; }
  });
  it('a real store cannot skip the trial', () => {
    const a = subscriptionArgs('growth', 'real-merchant.myshopify.com', {}, true, undefined, now, '');
    expect(a).toMatchObject({ test: false, trialDays: 7 });
  });
  it('a store Shopify marks as a development store gets a test charge, with or without the trial', () => {
    const info = { plan: { partnerDevelopment: true } };
    expect(subscriptionArgs('starter', 'new-dev.myshopify.com', info, true, undefined, now, '')).toMatchObject({ test: true, trialDays: 0 });
    expect(subscriptionArgs('starter', 'new-dev.myshopify.com', info, false, undefined, now, '')).toMatchObject({ test: true, trialDays: 7 });
  });
  it('a store on our per-store list gets the test charge and the no-trial start (reviewer path)', () => {
    const a = subscriptionArgs('starter', 'reviewer-real.myshopify.com', { plan: { partnerDevelopment: false } }, true, undefined, now, `${LIST}, reviewer-real.myshopify.com`);
    expect(a).toMatchObject({ test: true, trialDays: 0 });
    expect(subscriptionArgs('starter', 'reviewer-real.myshopify.com', {}, true, undefined, now, LIST)).toMatchObject({ test: false, trialDays: 7 });
  });
  it('Quillfen and the Test Store stay test charges', () => {
    for (const s of LIST.split(', ')) expect(subscriptionArgs('growth', s, {}, false, now - 3 * DAY, now, LIST).test).toBe(true);
  });
  it('prices, trial rule and names are unchanged', () => {
    const s = subscriptionArgs('starter', 'x.myshopify.com', {}, false, now - 3 * DAY, now, '');
    expect(s.name).toBe('AEO Analyzers Starter');
    expect(s.trialDays).toBe(4);
    expect(s.lineItems[0].plan.appRecurringPricingDetails).toEqual({ price: { amount: 49, currencyCode: 'USD' }, interval: 'EVERY_30_DAYS' });
    expect(subscriptionArgs('growth', 'x.myshopify.com', {}, false, now - 9 * DAY, now, '').trialDays).toBe(0);
    expect(subscriptionArgs('growth', 'x.myshopify.com', {}, false, undefined, now, '').lineItems[0].plan.appRecurringPricingDetails.price.amount).toBe(129);
  });
});
