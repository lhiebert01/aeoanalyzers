// Overview plan card wording (Dec 28 2026 freeze exception, wording and layout only).
// Renders the real Overview component in the three states Lindsay asked for.
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('../shopify/api', () => ({ call: vi.fn(), idToken: vi.fn(), toast: vi.fn() }));
vi.mock('../services/geminiService', () => ({ analyzeWebsite: vi.fn(), setLlmAuth: vi.fn() }));

const { Overview, usageWindow } = await import('../shopify/ShopifyApp');
const { isDevStore } = await import('../../api/shopify');

const rules = { label: '', pagesPerPeriod: 0, checksPerPeriod: 0, canPublish: false };
const base = (standing: any) => ({
  shop: 'quillfen-snow-goods.myshopify.com', name: 'Quillfen Snow Goods', url: 'https://quillfen-snow-goods.myshopify.com',
  standing, usage: { since: '2026-12-28T00:00:00Z', pages: 2, checks: 1, pagesCap: 25, checksCap: 4 },
  plans: { starter: { label: 'Starter', priceUsd: 1, pagesPerPeriod: 25, checksPerPeriod: 4 }, growth: { label: 'Growth', priceUsd: 2, pagesPerPeriod: 100, checksPerPeriod: 12 } },
  trialDays: 7, apiKey: 'k', embedHandle: 'aeo-structured-data', noTrialTest: false,
});
const html = (standing: any, dev = false) => renderToStaticMarkup(React.createElement(Overview as any, { s: { ...base(standing), noTrialTest: dev }, onPlan: () => {} }));
const text = (h: string) => h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('Overview plan card', () => {
  it('Growth in trial: subscribed line, trial line, usage right under it, current plan marked', () => {
    const h = html({ plan: 'growth', inTrial: true, trialEndsAt: '2027-01-04T15:00:00Z', rules });
    const t = text(h);
    expect(t).toContain('You are subscribed to the Growth plan.');
    expect(t).toMatch(/Your free trial runs until [^.]*2027/);
    // usage numbers come directly after the status block, before anything else in the card
    expect(t.indexOf('Your free trial runs until')).toBeLessThan(t.indexOf('Audited pages'));
    expect(t.slice(t.indexOf('2027'), t.indexOf('Audited pages'))).not.toMatch(/How it works|Manage your plan/);
    expect(t).toContain('Manage your plan');
    expect(t).toContain('To change plans, choose one below.');
    expect(t).not.toContain('Change plan<');
    expect(h).not.toContain('>Change plan<');
    // "Your current plan" twice for Growth (label + button), and only on the Growth card
    const growthCard = h.slice(h.lastIndexOf('<div class="card current"'));
    expect(growthCard).toContain('Growth');
    expect((t.match(/Your current plan/g) || []).length).toBe(2);
    expect(t).toContain('Choose Starter');
  });

  it('Starter paid: subscribed line, no trial line, Starter marked current', () => {
    const t = text(html({ plan: 'starter', inTrial: false, trialEndsAt: null, rules: { ...rules, canPublish: true } }));
    expect(t).toContain('You are subscribed to the Starter plan.');
    expect(t).not.toContain('free trial runs until');
    expect((t.match(/Your current plan/g) || []).length).toBe(2);
    expect(t).toContain('Choose Growth');
    expect(t).not.toContain('Choose Starter');
  });

  it('No plan yet: the picker screen is unchanged', () => {
    const t = text(html({ plan: 'none', inTrial: false, trialEndsAt: null, rules }));
    expect(t).toContain('Choose a plan to begin');
    expect(t).not.toContain('You are subscribed');
    expect(t).not.toContain('Manage your plan');
    expect(t).not.toContain('Your current plan');
  });

  it('testing box: shown on a development store in trial, titled, with the sentence and the named button', () => {
    const t = text(html({ plan: 'growth', inTrial: true, trialEndsAt: '2027-01-04T15:00:00Z', rules }, true));
    expect(t).toContain('For testing on a development store');
    expect(t).toContain('The free trial covers the audit only. To test citation checks and publishing now, start the Starter plan without the trial. This is a test charge and nothing is billed.');
    expect(t).toContain('Start Starter now, without the trial');
  });

  it('testing box: hidden once the store is on a paid plan with no trial, and never on a real store', () => {
    expect(text(html({ plan: 'starter', inTrial: false, trialEndsAt: null, rules }, true))).not.toContain('without the trial');
    expect(text(html({ plan: 'growth', inTrial: false, trialEndsAt: '2026-12-20T00:00:00Z', rules }, true))).not.toContain('without the trial');
    expect(text(html({ plan: 'growth', inTrial: true, trialEndsAt: '2027-01-04T15:00:00Z', rules }, false))).not.toContain('For testing on a development store');
  });
});

describe('usage dates a merchant understands', () => {
  it('calendar month shows the 1st as a date, never the evening before, and says when it resets', () => {
    const w = usageWindow({ inTrial: false, trialEndsAt: null }, '2026-12-01T00:00:00.000Z');
    expect(w.label).toMatch(/^this month \(since December 1, 2026\)$/);
    expect(w.label).not.toMatch(/November|PM|AM/);
    expect(w.reset).toBe('Allowances reset on the 1st of each month.');
  });
  it('first paid month after a trial says when the paid plan began; the trial says trial', () => {
    expect(usageWindow({ inTrial: false, trialEndsAt: '2026-12-17T12:00:00Z' }, '2026-12-17T12:00:00Z').label).toMatch(/^since your paid plan began on December 1[67], 2026$/);
    const t = usageWindow({ inTrial: true, trialEndsAt: '2027-01-04T00:00:00Z' }, '2026-12-28T12:00:00Z');
    expect(t.label).toMatch(/^in your free trial \(since December 2[78], 2026\)$/);
    expect(t.reset).toBeNull();
  });
});

describe('who may start without the trial', () => {
  it('a store Shopify marks as a development store, or one on our list; never a real merchant store', () => {
    expect(isDevStore('reviewer-store.myshopify.com', { plan: { partnerDevelopment: true } }, '')).toBe(true);
    expect(isDevStore('quillfen-snow-goods.myshopify.com', { plan: { partnerDevelopment: false } }, 'aeo-analyzers-test-store.myshopify.com, quillfen-snow-goods.myshopify.com')).toBe(true);
    expect(isDevStore('real-merchant.myshopify.com', { plan: { partnerDevelopment: false } }, 'quillfen-snow-goods.myshopify.com')).toBe(false);
    expect(isDevStore('real-merchant.myshopify.com', {}, '')).toBe(false);
    expect(isDevStore('real-merchant.myshopify.com', { plan: { partnerDevelopment: 'true' } }, '')).toBe(false);
    expect(isDevStore('', null, ',,')).toBe(false);
  });
});
