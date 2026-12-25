import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkCheckoutRequest } from '../../api/_lib/checkoutRequest';

const good = { planId: 'pro', userId: '0b6f1c2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e', email: 'buyer@example.com' };

describe('checkout request guard (FLAG 14)', () => {
  it('rejects empty and malformed bodies', () => {
    for (const b of [undefined, null, {}, [], 'x', { ...good, email: '' }, { ...good, email: 'not-an-email' }, { ...good, userId: '' }, { ...good, userId: 'abc' },
      { ...good, planId: undefined }, { ...good, planId: 'free' }, { ...good, planId: 7 }, { ...good, promoCode: 5 }, { ...good, action: 'refund' },
      { action: 'portal' }, { action: 'portal', email: 'buyer@example.com' }]) {
      expect(checkCheckoutRequest(b).ok).toBe(false);
    }
  });
  it('accepts the requests the app sends', () => {
    expect(checkCheckoutRequest(good).ok).toBe(true);
    expect(checkCheckoutRequest({ ...good, planId: 'report', promoCode: 'SAVE10' }).ok).toBe(true);
    expect(checkCheckoutRequest({ ...good, planId: 'business', promoCode: undefined }).ok).toBe(true);
    expect(checkCheckoutRequest({ action: 'portal', userId: good.userId, email: good.email }).ok).toBe(true);
  });
  it('the route runs the guard before any Stripe call outside the signed audit', () => {
    const src = readFileSync('api/create-checkout-session.ts', 'utf8');
    const guard = src.indexOf('checkCheckoutRequest(req.body)');
    expect(guard).toBeGreaterThan(src.indexOf("if (action === 'stripe-audit')"));
    expect(guard).toBeLessThan(src.indexOf("if (action === 'portal')"));
    expect(src.slice(guard)).toMatch(/if \(valid\.ok === false\) return res\.status\(400\)/);
  });
});
