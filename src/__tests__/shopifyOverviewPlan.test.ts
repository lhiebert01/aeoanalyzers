// Shopify Overview (Dec 28 2026 freeze exception) and the shared audit fixes. Renders the real components.
import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('../shopify/api', () => ({ call: vi.fn(), idToken: vi.fn(), toast: vi.fn() }));
vi.mock('../services/geminiService', () => ({ analyzeWebsite: vi.fn(), setLlmAuth: vi.fn() }));

const { Overview, usageWindow, nextStep } = await import('../shopify/ShopifyApp');
const { isDevStore, themeOnly } = await import('../../api/shopify');
const { scoreRows } = await import('../lib/scoreRows');
const { neutralTone, HARSH } = await import('../lib/neutralTone');
const { existingJsonLdTypes } = await import('../lib/shopifyJsonLd');

const rules = { label: '', pagesPerPeriod: 0, checksPerPeriod: 0, canPublish: false };
const base = (standing: any, extra: any = {}) => ({
  shop: 'quillfen-snow-goods.myshopify.com', name: 'Quillfen Snow Goods', url: 'https://quillfen-snow-goods.myshopify.com',
  standing, usage: { since: '2026-12-28T00:00:00Z', pages: 2, checks: 1, pagesCap: 25, checksCap: 4 },
  plans: { starter: { label: 'Starter', priceUsd: 1, pagesPerPeriod: 25, checksPerPeriod: 4 }, growth: { label: 'Growth', priceUsd: 2, pagesPerPeriod: 100, checksPerPeriod: 12 } },
  trialDays: 7, apiKey: 'k', embedHandle: 'aeo-structured-data', noTrialTest: false, ...extra,
});
const html = (standing: any, extra: any = {}, plansOpen = false) =>
  renderToStaticMarkup(React.createElement(Overview as any, { s: base(standing, extra), onPlan: () => {}, plansOpen }));
const text = (h: string) => h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const TRIAL = { plan: 'growth', inTrial: true, trialEndsAt: '2027-01-04T15:00:00Z', rules };
const PAID = { plan: 'starter', inTrial: false, trialEndsAt: null, rules: { ...rules, canPublish: true } };
const NONE = { plan: 'none', inTrial: false, trialEndsAt: null, rules };

describe('Overview: plan status and plans', () => {
  it('trial: status lines first, usage directly under them', () => {
    const t = text(html(TRIAL));
    expect(t).toContain('You are subscribed to the Growth plan.');
    expect(t).toMatch(/Your free trial runs until [^.]*2027/);
    const between = t.slice(t.indexOf('You are subscribed'), t.indexOf('Audited pages'));
    expect(between).not.toMatch(/Start here|How it works|Change plan/);
  });
  it('subscribed: price cards hidden behind a Change plan link', () => {
    for (const st of [TRIAL, PAID]) {
      const t = text(html(st));
      expect(t).toContain('Change plan');
      expect(t).not.toMatch(/USD a month|Choose Starter|Choose Growth|Your current plan/);
    }
  });
  it('expanded: the merchant\u2019s own card is marked at the top and on its button', () => {
    const h = html(PAID, {}, true);
    const t = text(h);
    expect((t.match(/Your current plan/g) || []).length).toBe(2);
    const current = h.slice(h.lastIndexOf('<', h.indexOf('class="card current"')));
    expect(text(current).trim().startsWith('Your current plan Starter')).toBe(true);
    expect(t).toContain('Choose Growth');
    expect(t).toContain('Hide plans');
  });
  it('no plan: the picker screen is unchanged', () => {
    const t = text(html(NONE));
    expect(t).toContain('Choose a plan to begin');
    expect(t).toContain('Choose Starter');
    expect(t).not.toMatch(/You are subscribed|Change plan|Start here|Your current plan/);
  });
});

describe('Overview: Start here', () => {
  it('one next step, in order: audit, then check, then structured data', () => {
    const st: any = { standing: PAID };
    expect(nextStep({ ...st, progress: { audited: false, checked: false, published: false } }).label).toBe('Run your audit');
    expect(nextStep({ ...st, progress: { audited: true, checked: false, published: false } }).label).toBe('Run a citation check');
    expect(nextStep({ ...st, progress: { audited: true, checked: true, published: false } }).label).toBe('Review structured data');
    expect(nextStep({ ...st }).tab).toBe('audit');
    expect(nextStep({ ...st, progress: { audited: true, checked: true, published: false } }).tab).toBe('data');
    expect(nextStep({ standing: TRIAL as any, progress: { audited: true, checked: false, published: false } }).note).toBe('Citation checks begin when your paid plan starts.');
  });
  it('renders as a card with one primary button', () => {
    const h = html(PAID, { progress: { audited: true, checked: false, published: false } });
    expect(text(h)).toContain('Start here');
    expect(h).toMatch(/<button class="btn big">Run a citation check<\/button>/);
  });
});

describe('development store box', () => {
  const SENT = 'The free trial covers the audit only. To test citation checks and publishing now, start the Starter plan without the trial. This is a test charge and nothing is billed.';
  it('shown on a development store in trial, titled, with the sentence and the named button', () => {
    const t = text(html(TRIAL, { noTrialTest: true }));
    expect(t).toContain('For testing on a development store');
    expect(t).toContain(SENT);
    expect(t).toContain('Start Starter now, without the trial');
  });
  it('shown on the no-plan screen of a development store; hidden once paid; never on a real store', () => {
    expect(text(html(NONE, { noTrialTest: true }))).toContain('Start Starter now, without the trial');
    expect(text(html(PAID, { noTrialTest: true }, true))).not.toContain('without the trial');
    expect(text(html(TRIAL, { noTrialTest: false }, true))).not.toContain('For testing on a development store');
    expect(text(html(NONE, { noTrialTest: false }))).not.toContain('without the trial');
  });
  it('the server check: Shopify\u2019s development flag or our list; never a real merchant store', () => {
    expect(isDevStore('reviewer-store.myshopify.com', { plan: { partnerDevelopment: true } }, '')).toBe(true);
    expect(isDevStore('quillfen-snow-goods.myshopify.com', { plan: { partnerDevelopment: false } }, 'aeo-analyzers-test-store.myshopify.com, quillfen-snow-goods.myshopify.com')).toBe(true);
    expect(isDevStore('real-merchant.myshopify.com', { plan: { partnerDevelopment: false } }, 'quillfen-snow-goods.myshopify.com')).toBe(false);
    expect(isDevStore('real-merchant.myshopify.com', {}, '')).toBe(false);
    expect(isDevStore('real-merchant.myshopify.com', { plan: { partnerDevelopment: 'true' } }, '')).toBe(false);
    expect(isDevStore('', null, ',,')).toBe(false);
  });
});

describe('usage dates a merchant understands', () => {
  it('calendar month shows the 1st as a date, never the evening before, and says when it resets', () => {
    const w = usageWindow({ inTrial: false, trialEndsAt: null }, '2026-12-01T00:00:00.000Z');
    expect(w.label).toMatch(/^this month \(since December 1, 2026\)$/);
    expect(w.reset).toBe('Allowances reset on the 1st of each month.');
  });
  it('first paid month after a trial, and the trial itself', () => {
    expect(usageWindow({ inTrial: false, trialEndsAt: '2026-12-17T12:00:00Z' }, '2026-12-17T12:00:00Z').label).toMatch(/^since your paid plan began on December 1[67], 2026$/);
    const t = usageWindow({ inTrial: true, trialEndsAt: '2027-01-04T00:00:00Z' }, '2026-12-28T12:00:00Z');
    expect(t.label).toMatch(/^in your free trial \(since December 2[78], 2026\)$/);
    expect(t.reset).toBeNull();
  });
});

describe('score table rows (shared by the Shopify app and aeoanalyzers.com)', () => {
  it('always the same four rows as the headline, on the 0 to 100 scale, whatever the model named its criteria', () => {
    const a = scoreRows({ scoreBreakdown: { entity: 40, density: 55, clarity: 70, structure: 62 }, criteria: [
      { name: 'Schema markup', feedback: 'No Product schema.' }, { name: 'Heading hierarchy', feedback: 'One H1.' },
      { name: 'Answer directness', feedback: 'Answers are clear.' }, { name: 'Factual density', feedback: 'Few specifics.' },
    ] });
    const b = scoreRows({ scoreBreakdown: { entity: 40, density: 55, clarity: 70, structure: 62 }, criteria: [
      { name: 'Brand identity', feedback: 'Name is consistent.' }, { name: 'Something else', feedback: 'Use clear headings.' },
      { name: 'Trust signals', feedback: 'Reviews are not shown.' }, { name: 'Content depth', feedback: 'Short descriptions.' }, { name: 'FAQ', feedback: 'No FAQ.' },
    ] });
    for (const rows of [a, b]) expect(rows.map((r) => r.label)).toEqual(['Entity', 'Content density', 'Clarity', 'Structure']);
    expect(a.map((r) => r.score)).toEqual([40, 55, 70, 62]);
    expect(a[0].notes).toEqual(['No Product schema.']);
    expect(a[3].notes).toEqual(['One H1.']);
    expect(b[3].notes).toEqual(['Use clear headings.']);
    // every note lands somewhere, none twice
    expect(b.flatMap((r) => r.notes).length).toBe(5);
  });
  it('no breakdown: rows still present, marked not scored', () => {
    expect(scoreRows({ criteria: [] }).map((r) => r.score)).toEqual([null, null, null, null]);
  });
});

describe('neutral wording about the owner\u2019s store', () => {
  it('rewrites harsh phrases and keeps the substantiate guard and every number', () => {
    const t = neutralTone('The page suffers from severely thin content and marketing fluff. Only if you can substantiate it with real, verifiable data: add 3 reviews.');
    expect(t).not.toMatch(HARSH);
    expect(t).toContain('Only if you can substantiate it with real, verifiable data: add 3 reviews.');
    expect(t).toBe('The page has thin content and general wording. Only if you can substantiate it with real, verifiable data: add 3 reviews.');
    expect(neutralTone('Suffers from weak headings.')).toBe('Has weak headings.');
  });
});

describe('theme check ignores the app\u2019s own blocks', () => {
  it('a block the app printed is not counted as the theme\u2019s', () => {
    const page = '<script type="application/ld+json" data-aeo-analyzers="organization">{"@type":"Organization"}</script><script type="application/ld+json">{"@type":"ProductGroup"}</script>';
    expect([...existingJsonLdTypes(themeOnly(page))]).toEqual(['ProductGroup']);
  });
});

describe('one-time theme setup card', () => {
  const TITLE = 'One-time setup: allow AEO Analyzers to show on your storefront';
  const BODY = 'Shopify does not let any app add anything to your public pages until you switch it on in your theme. Publish means you approve a block. This switch means the app may place your approved blocks on your pages. Both must be on, or nothing reaches your storefront.';
  const STEPS = ['Press the button below. Shopify\u2019s theme editor opens on App embeds.', 'Turn on the switch beside AEO structured data.', 'Press Save at the top right. When Save turns grey, it is saved.'];
  const card = async (state?: any) => {
    const { ThemeSwitch } = await import('../shopify/ShopifyApp');
    return renderToStaticMarkup(React.createElement(ThemeSwitch as any, { s: { shop: 'quillfen-snow-goods.myshopify.com', apiKey: 'k', embedHandle: 'aeo-structured-data' }, state }));
  };
  const plain = (h: string) => text(h).replace(/&#x27;|&apos;|'/g, '\u2019');
  it('on the Overview: title, text, the three steps and the primary button', () => {
    const t = plain(html(PAID));
    expect(t).toContain(TITLE);
    expect(t).toContain(BODY);
    for (const x of STEPS) expect(t).toContain(x);
    expect(html(PAID)).toMatch(/<a class="btn big" href="https:\/\/quillfen-snow-goods\.myshopify\.com\/admin\/themes\/current\/editor\?context=apps[^"]*activateAppId=k\/aeo-structured-data" target="_top">Open my theme and turn it on<\/a>/);
    expect(t).not.toContain('open the theme editor with AEO structured data selected');
  });
  it('state: On hides the steps; Not on yet keeps them; unknown shows no state', async () => {
    const on = plain(await card('on'));
    expect(on).toContain(' On ');
    expect(on).not.toContain(STEPS[1]);
    expect(on).not.toContain('Open my theme and turn it on');
    const off = plain(await card('off'));
    expect(off).toContain('Not on yet');
    expect(off).toContain(STEPS[1]);
    const unk = plain(await card('unknown'));
    expect(unk).not.toMatch(/Not on yet| On /);
    expect(unk).toContain(STEPS[0]);
    // WO-SUBMIT-001 A5: the ignore line shows whenever the steps show, never once it reads On.
    expect(off).toContain('Already switched it on? You can ignore this card.');
    expect(unk).toContain('Already switched it on? You can ignore this card.');
    expect(on).not.toContain('You can ignore this card');
  });
  it('the server reads the state from the storefront only', async () => {
    const { embedState } = await import('../../api/shopify');
    expect(embedState([])).toBe('unknown');
    expect(embedState([false, false])).toBe('off');
    expect(embedState([false, true])).toBe('on');
  });
});

describe('What AEO Analyzers does for your store', () => {
  it('is the top card, then plan status, then Start here; no promised outcomes; How it works folded into Keeping track', () => {
    const t = text(html(PAID, { progress: { audited: false, checked: false, published: false } })).replace(/&#x27;|&apos;/g, "'");
    const iWhat = t.indexOf('What AEO Analyzers does for your store'), iStatus = t.indexOf('You are subscribed'), iStart = t.indexOf('Start here');
    expect(iWhat).toBeGreaterThan(-1);
    expect(iWhat).toBeLessThan(iStatus);
    expect(iStatus).toBeLessThan(iStart);
    expect(t).toContain('Audit. Scores how ready your pages are for AI answer engines to read, and tells you what to change.');
    expect(t).toContain("Citation check. Asks five answer engines your buyers' questions and shows whether they name your store, and which sources they cite.");
    expect(t).toContain('Publish. Places structured data on your storefront for you, one block at a time, built only from what your store already says.');
    expect(t).toContain('You stay in control. Nothing is published until you approve it, and you switch the app on in your theme once.');
    const card = t.slice(iWhat, iStatus);
    expect(card).not.toMatch(/improv|increas|get cited|guarantee/i);
    expect(t).not.toContain('How it works');
    expect(t).toContain('Keeping track');
  });
});
