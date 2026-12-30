// WO-AEO-SHOPIFY-001 Parts B and C: the server for the Shopify embedded app.
//
// Every call carries the App Bridge session token (Authorization: Bearer). POST { action, ... }.
//   session    first open and every reload: exchanges the session token for an expiring offline
//              token (Shopify-managed installation), refreshes the store's name and plan, returns
//              where the store stands and what it has used this period.
//   products   the home page and top five product pages to audit (or more, up to the plan).
//   page       fetches one of the store's OWN storefront pages for the audit (never another site).
//   audit-save stores one page's AEO score and reasons.
//   history    the audits, change log and citation checks so far.
//   proposals  the structured data the store could publish, built from its own data, with what the
//              theme already publishes.
//   publish / unpublish   writes or removes one approved block (owner approval = this call).
//   plans / subscribe     the two plans, and Shopify's approval page for one of them.
//   check      a citation check, inside the plan's monthly cap.
// Costs never leave this route (cost is never exported).
import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  requireSession, offlineToken, adminGraphql, db, countSince, ShopifyHttpError, type ShopRow,
} from './_lib/shopify.js';
import {
  standing, checkAllowance, periodStart, SHOP_PLANS, SUBSCRIPTION_NAME, TRIAL_DAYS,
  type ShopStanding, type SubscriptionInfo, type PaidShopPlan,
} from '../src/lib/shopifyPlans.js';
import {
  productJsonLd, organizationJsonLd, extractFaq, faqJsonLd, existingJsonLdTypes, socialLinks,
  scriptSafeJson, type ShopifyProduct, type ShopInfo,
} from '../src/lib/shopifyJsonLd.js';
import { COST_SCALE } from '../src/lib/costEstimate.js';
import { sweepCapUsd } from '../src/lib/sweepCaps.js';
import runSweep from './run-sweep.js';
import { waitUntil } from '@vercel/functions';
import { leanStoreHtml } from '../src/lib/shopifyHtml.js';
import { applyNoOutcomeWording } from '../src/lib/outcomeWording.js';

export const config = { maxDuration: 300 };

// A plainly named crawler. Shopify's storefront bot check challenges agents that start with
// "Mozilla/5.0" but cannot run JavaScript, so we never pose as a browser.
const UA = 'AEOAnalyzers/1.0 (+https://aeoanalyzers.com)';

interface Ctx { shop: string; userId: string | null; token: string; row: ShopRow; st: ShopStanding; sub: SubscriptionInfo | null }

const SHOP_QUERY = `query {
  shop { id name url primaryDomain { url host } currencyCode plan { partnerDevelopment } metafield(namespace: "$app:aeo", key: "organization") { id } metafields(namespace: "$app:aeo", first: 250) { nodes { key } } }
  currentAppInstallation { id activeSubscriptions { id name status trialDays createdAt test } }
}`;

async function context(req: VercelRequest): Promise<Ctx & { info: any }> {
  const { shop, userId, idToken } = requireSession(req.headers);
  const { token, row } = await offlineToken(shop, idToken);
  const data = await adminGraphql(shop, token, SHOP_QUERY);
  const subs: SubscriptionInfo[] = data.currentAppInstallation?.activeSubscriptions || [];
  const st = standing(subs);
  const sub = subs.find((s: any) => String(s.status).toUpperCase() === 'ACTIVE') || null;
  await db(`shopify_shops?shop=eq.${encodeURIComponent(shop)}`, {
    method: 'PATCH', prefer: 'return=minimal',
    body: {
      shop_name: data.shop?.name || null, primary_domain: data.shop?.primaryDomain?.host || null,
      plan: st.plan, in_trial: st.inTrial, period_start: periodStart(st, sub?.createdAt).toISOString(), subscription_id: (sub as any)?.id || null, subscription_status: sub?.status || null,
      updated_at: new Date().toISOString(),
    },
  });
  return { shop, userId, token, row, st, sub, info: data.shop };
}

/** A development store: on our own list (SHOPIFY_NO_TRIAL_SHOPS), or marked as a development store by
 *  Shopify itself (shop.plan.partnerDevelopment). A real merchant's store is neither. Only such a store
 *  may start a plan without the trial, and that start is always a test charge. */
export function isDevStore(shop: string, info: any, list = process.env.SHOPIFY_NO_TRIAL_SHOPS || ''): boolean {
  return list.split(',').map((x) => x.trim()).filter(Boolean).includes(shop) || info?.plan?.partnerDevelopment === true;
}

/** What appSubscriptionCreate is sent. A development store (isDevStore: Shopify's flag, or our
 *  per-store list SHOPIFY_NO_TRIAL_SHOPS) always gets a test charge; any other store gets a real
 *  charge. Only a development store may skip the trial. */
export function subscriptionArgs(plan: PaidShopPlan, shop: string, info: any, skipTrial: boolean, firstAt?: number, now = Date.now(), list?: string) {
  const dev = isDevStore(shop, info, list);
  const usedDays = firstAt ? Math.floor((now - firstAt) / 86_400_000) : 0;
  const trialDays = dev && skipTrial ? 0 : firstAt ? Math.max(0, TRIAL_DAYS - usedDays) : TRIAL_DAYS;
  return {
    name: SUBSCRIPTION_NAME[plan], trialDays, test: dev,
    lineItems: [{ plan: { appRecurringPricingDetails: { price: { amount: SHOP_PLANS[plan].priceUsd, currencyCode: 'USD' }, interval: 'EVERY_30_DAYS' } } }],
  };
}

/** The page without this app's own blocks (data-aeo-analyzers), so "the theme already publishes this
 *  type" never counts a block the app itself printed. */
export const themeOnly = (html: string) => html.replace(/<script\b[^>]*\bdata-aeo-analyzers=[^>]*>[\s\S]*?<\/script>/gi, '');

/** 'on' if any published block was seen on the storefront; 'off' if published blocks were checked and
 *  none was there; 'unknown' when nothing published could be checked. */
export function embedState(seen: boolean[]): 'on' | 'off' | 'unknown' {
  return seen.some(Boolean) ? 'on' : seen.length ? 'off' : 'unknown';
}

const storeUrl = (info: any) => String(info?.primaryDomain?.url || info?.url || '').replace(/\/+$/, '');

/** The page belongs to this store: its primary domain or its myshopify domain. */
function ownPage(url: string, info: any, shop: string): URL {
  let u: URL;
  try { u = new URL(url); } catch { throw new ShopifyHttpError(400, 'That is not a web address.'); }
  const hosts = new Set([shop, info?.primaryDomain?.host].filter(Boolean).map((h: string) => h.toLowerCase()));
  if (u.protocol !== 'https:' || !hosts.has(u.hostname.toLowerCase())) throw new ShopifyHttpError(400, 'The app only reads pages on your own store.');
  return u;
}

/** Fetch one of the store's own pages. A password-protected store (every development store, and
 *  stores before launch) is opened with the storefront password the owner types in the app; the
 *  password is used for this request only and never stored. */
function mergeCookies(jar: Map<string, string>, r: Response) {
  for (const c of r.headers.getSetCookie?.() || []) {
    const [pair] = c.split(';'); const i = pair.indexOf('=');
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
}
const cookieHeader = (jar: Map<string, string>) => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');

async function fetchStorePage(u: URL, password?: string): Promise<{ status: number; html: string; locked: boolean; blocked: boolean; robotsTxt?: string; llmsTxtFound: boolean }> {
  const headers: Record<string, string> = { 'User-Agent': UA, Accept: 'text/html' };
  const jar = new Map<string, string>();
  if (password) {
    // Shopify's storefront password form: read its one-time authenticity token, then post it back
    // with the password and the session cookie. The password is used for this request only.
    const g = await fetch(`${u.origin}/password`, { headers, redirect: 'follow', signal: AbortSignal.timeout(10_000) });
    mergeCookies(jar, g);
    const token = (await g.text()).match(/name="authenticity_token"\s+value="([^"]+)"/)?.[1] || '';
    const r = await fetch(`${u.origin}/password`, {
      method: 'POST', redirect: 'manual',
      // Classic form post. Verified Dec 25 2026: Shopify accepts the password only with
      // form_type=storefront_password; the XHR variant without it is rejected as a wrong password.
      headers: {
        ...headers, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Cookie: cookieHeader(jar),
        Origin: u.origin, Referer: `${u.origin}/password`,
      },
      body: new URLSearchParams({ form_type: 'storefront_password', utf8: '✓', authenticity_token: token, password }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    mergeCookies(jar, r);
  }
  if (jar.size) headers.Cookie = cookieHeader(jar);
  const r = await fetch(u.toString(), { headers, redirect: 'follow', signal: AbortSignal.timeout(12_000) });
  const html = await r.text();
  const blocked = r.status === 403 && /Verifying your connection/i.test(html);
  const locked = !blocked && (/\/password\b/.test(new URL(r.url).pathname) || /name="authenticity_token"[\s\S]{0,400}name="password"/.test(html) || /form_type["']?\s*(value=)?["']?storefront_password/.test(html));
  // Audit what is served: read the store's own robots.txt and llms.txt with the same session.
  const side = async (path: string) => {
    try {
      const x = await fetch(`${u.origin}${path}`, { headers, redirect: 'follow', signal: AbortSignal.timeout(8_000) });
      const t = await x.text();
      return x.ok && new URL(x.url).pathname === path && !/<html[\s>]/i.test(t.slice(0, 500)) ? t.slice(0, 100_000) : undefined;
    } catch { return undefined; }
  };
  const [robotsTxt, llms] = locked || blocked ? [undefined, undefined] : await Promise.all([side('/robots.txt'), side('/llms.txt')]);
  return { status: r.status, html: leanStoreHtml(html.slice(0, 2_000_000)), locked, blocked, robotsTxt, llmsTxtFound: !!llms };
}

const PRODUCTS_QUERY = `query($n: Int!, $q: String) {
  products(first: $n, sortKey: UPDATED_AT, reverse: true, query: $q) {
    nodes {
      id handle title description vendor productType onlineStoreUrl status isGiftCard
      category { name }
      media(first: 10) { nodes { ... on MediaImage { image { url } } } }
      variants(first: 100) { nodes { price sku barcode availableForSale } }
    }
  }
}`;

function toProduct(n: any, currency: string): ShopifyProduct & { published: boolean; category?: string } {
  return {
    published: false, category: n.category?.name || undefined,
    id: n.id, handle: n.handle, title: n.title, description: n.description, vendor: n.vendor, productType: n.productType,
    onlineStoreUrl: n.onlineStoreUrl, images: (n.media?.nodes || []).map((m: any) => m?.image?.url).filter(Boolean), currency,
    variants: (n.variants?.nodes || []).map((v: any) => ({ price: v.price, sku: v.sku, barcode: v.barcode, availableForSale: v.availableForSale })),
  };
}

/** The top products to audit. Without sales data (the app asks for no order access), "top" is the
 *  store's published products, most recently updated first. */
async function topProducts(c: Ctx, info: any, n: number): Promise<Array<ShopifyProduct & { published: boolean; category?: string }>> {
  // Gift cards are skipped: they carry nothing for an answer engine to read.
  const d = await adminGraphql(c.shop, c.token, PRODUCTS_QUERY, { n: Math.min(Math.max(n, 1) + 5, 50), q: 'status:active published_status:published' });
  return (d.products?.nodes || []).filter((p: any) => !p.isGiftCard).slice(0, n).map((p: any) => toProduct(p, info.currencyCode || 'USD'));
}

async function productByHandle(c: Ctx, info: any, handle: string): Promise<(ShopifyProduct & { published: boolean }) | null> {
  const d = await adminGraphql(c.shop, c.token, PRODUCTS_QUERY, { n: 1, q: `handle:${JSON.stringify(handle)}` });
  const n = d.products?.nodes?.[0];
  return n && n.handle === handle ? toProduct(n, info.currencyCode || 'USD') : null;
}

// ── Published structured data lives in app-owned metafields ($app:aeo), all on the SHOP. The app
//    asks only for read_products and read_content, and Shopify lets an app write a metafield on a
//    product or page only with write access to that product or page (Dec 29 2026 defect: "Access
//    denied for metafieldsSet"). A shop-owned app metafield needs no write scope, so each block is
//    one shop metafield keyed by what it describes: organization, product_<id>, faq_<page id>. Only
//    this app can read or write them. The theme app extension (shopify/extensions/aeo-structured-data)
//    prints each one on its own page by the same key; turning the app embed off, or removing the
//    app, stops the output.
export function blockMetafield(shopGid: string, kind: string, itemGid: string): { ownerId: string; key: string } {
  const num = String(itemGid).split('/').pop() || '';
  if (kind === 'organization') return { ownerId: shopGid, key: 'organization' };
  if ((kind === 'product' || kind === 'faq') && /^\d+$/.test(num)) return { ownerId: shopGid, key: `${kind}_${num}` };
  throw new ShopifyHttpError(400, 'Nothing to change.');
}

/** Keys of the blocks this app has published on the store, read with the shop. */
function publishedKeys(info: any): Set<string> {
  return new Set<string>((info.metafields?.nodes || []).map((n: any) => String(n.key)));
}

/** A failed publish or removal, said plainly. Shopify's own wording goes to the server log only. */
function plainShopifyError(x: any, what: 'published' | 'removed'): ShopifyHttpError {
  console.error('[SHOPIFY-METAFIELD]', what, x?.message);
  return new ShopifyHttpError(502, `Shopify did not accept the change, so nothing was ${what}. Please try again in a minute. If it happens again, write to us at aeoanalyzers.com/contact.`);
}

async function setMetafield(c: Ctx, ownerId: string, key: string, value: Record<string, unknown>) {
  const d = await adminGraphql(c.shop, c.token, `mutation($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { field message } } }`, {
    m: [{ ownerId, namespace: '$app:aeo', key, type: 'multi_line_text_field', value: scriptSafeJson(value) }],
  });
  const errs = d.metafieldsSet?.userErrors || [];
  if (errs.length) throw new ShopifyHttpError(502, `Shopify did not save the change: ${errs[0].message}`);
}

async function deleteMetafield(c: Ctx, ownerId: string, key: string) {
  const d = await adminGraphql(c.shop, c.token, `mutation($m: [MetafieldIdentifierInput!]!) { metafieldsDelete(metafields: $m) { userErrors { field message } } }`, {
    m: [{ ownerId, namespace: '$app:aeo', key }],
  });
  const errs = d.metafieldsDelete?.userErrors || [];
  if (errs.length) throw new ShopifyHttpError(502, `Shopify did not remove it: ${errs[0].message}`);
}

const PAGES_QUERY = `query($q: String) { pages(first: 20, query: $q) { nodes { id handle title body isPublished } } }`;

async function shopInfo(c: Ctx, info: any, password?: string): Promise<{ si: ShopInfo; homeHtml: string | null }> {
  const url = storeUrl(info);
  let homeHtml: string | null = null;
  try { const r = await fetchStorePage(new URL(url + '/'), password); homeHtml = r.locked ? null : r.html; } catch { homeHtml = null; }
  return { si: { name: info.name, url, logoUrl: null /* the Admin API exposes no store logo, so the block leaves it out */, sameAs: homeHtml ? socialLinks(homeHtml) : [] }, homeHtml };
}

/** Build one block from the store's own data, server side, with the id of what it belongs to.
 *  The browser never supplies the JSON. */
async function buildBlock(c: Ctx, info: any, kind: string, target: string, password?: string): Promise<{ itemId: string; ld: Record<string, unknown> | null } | null> {
  if (kind === 'organization') return { itemId: info.id, ld: organizationJsonLd((await shopInfo(c, info, password)).si) };
  if (kind === 'product') {
    const p = await productByHandle(c, info, target);
    return p ? { itemId: p.id, ld: productJsonLd(p, { name: info.name, url: storeUrl(info) }) } : null;
  }
  if (kind === 'faq') {
    const d = await adminGraphql(c.shop, c.token, PAGES_QUERY, { q: `handle:${JSON.stringify(target)}` });
    const pg = (d.pages?.nodes || []).find((x: any) => x.handle === target);
    if (!pg) return null;
    return { itemId: pg.id, ld: faqJsonLd(extractFaq(pg.body || ''), `${storeUrl(info)}/pages/${pg.handle}`) };
  }
  return null;
}

/** Has this store ever audited a page, run a citation check, published a block? Any failure reads as
 *  "not yet", which only changes the suggested next step on the Overview. */
async function progressOf(shop: string): Promise<{ audited: boolean; checked: boolean; published: boolean }> {
  const q = encodeURIComponent(shop);
  const any = (path: string) => db(path).then((r: any) => Array.isArray(r) && r.length > 0).catch(() => false);
  const [audited, checked, published] = await Promise.all([
    any(`shopify_audits?shop=eq.${q}&select=created_at&limit=1`),
    any(`shopify_checks?shop=eq.${q}&select=created_at&limit=1`),
    any(`shopify_changes?shop=eq.${q}&action=eq.published&select=created_at&limit=1`),
  ]);
  return { audited, checked, published };
}

async function usage(c: Ctx) {
  const since = periodStart(c.st, c.sub?.createdAt);
  const [pages, checks] = await Promise.all([countSince(c.shop, 'page_audit', since), countSince(c.shop, 'citation_check', since)]);
  return { since: since.toISOString(), pages, checks, pagesCap: c.st.rules.pagesPerPeriod, checksCap: c.st.rules.checksPerPeriod };
}

function body(req: VercelRequest): any {
  return typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
}

/** Run a citation sweep in this process through the same route the web app uses, with the store's
 *  plan as the entitlement. The entitlement rides on the request object, never on a header, so it
 *  cannot be sent from outside. */
async function runCheck(c: Ctx, info: any, input: { brandedQueries: string[]; categoryQueries: string[] }, spentUsd: number, capUsd: number) {
  const fakeReq: any = {
    method: 'POST', headers: {}, query: {},
    body: {
      domain: info.primaryDomain?.host || c.shop, brand: info.name, brandedQueries: input.brandedQueries,
      categoryQueries: input.categoryQueries, competitors: [], panel: SHOP_PLANS[c.st.plan].panel, runsPerQuery: 3, persist: true,
    },
    __shopifyEntitlement: { shop: c.shop, spentThisMonthUsd: spentUsd, monthlyCapUsd: capUsd, devStore: isDevStore(c.shop, info) },
  };
  let status = 200; let payload: any = null;
  const fakeRes: any = { status(s: number) { status = s; return this; }, json(p: any) { payload = p; return this; }, setHeader() { return this; } };
  await runSweep(fakeReq, fakeRes);
  return { status, payload };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const b = body(req);
  const action = String(b.action || '');
  try {
    const c = await context(req);
    const info = c.info;

    switch (action) {
      case 'session':
        return res.status(200).json({
          shop: c.shop, name: info.name, url: storeUrl(info), standing: c.st, usage: await usage(c),
          plans: { starter: SHOP_PLANS.starter, growth: SHOP_PLANS.growth }, trialDays: TRIAL_DAYS,
          apiKey: process.env.SHOPIFY_API_KEY, embedHandle: 'aeo-structured-data',
          // Development stores only (isDevStore): lets a test, or a Shopify reviewer, start a paid test
          // plan without the trial, so citation checks and publishing can be tested. False for real stores.
          noTrialTest: isDevStore(c.shop, info),
          // What the store has done so far, for the Overview's one next step. Read only.
          progress: await progressOf(c.shop),
        });

      case 'products': {
        const n = Math.min(Number(b.count) || 5, 20);
        const products = await topProducts(c, info, n);
        const base = storeUrl(info);
        return res.status(200).json({
          productTypes: [...new Set(products.map((p) => String(p.productType || '').trim()).filter(Boolean))],
          // Type and Shopify taxonomy category per product, for drafting specific buyer questions.
          catalog: products.map((p) => ({ productType: p.productType || null, category: p.category || null })),
          pages: [{ url: base + '/', type: 'home', title: 'Home page' }, ...products.map((p) => ({ url: p.onlineStoreUrl || `${base}/products/${p.handle}`, type: 'product', title: p.title, handle: p.handle }))],
        });
      }

      case 'page': {
        const u = ownPage(String(b.url || ''), info, c.shop);
        const r = await fetchStorePage(u, typeof b.password === 'string' && b.password.trim() ? b.password.trim() : undefined);
        if (r.blocked) return res.status(502).json({ error: 'Shopify asked for a browser check before showing this page, so the app could not read it. Try again in a few minutes.' });
        if (r.locked) return res.status(423).json({ error: 'Your store is password protected. Type the storefront password (Online Store, Preferences) so the app can read your pages. It is used for this audit only and never stored.' });
        if (r.status >= 400) return res.status(502).json({ error: `Your store returned ${r.status} for that page.` });
        return res.status(200).json({ url: u.toString(), html: r.html, robotsTxt: r.robotsTxt, llmsTxtFound: r.llmsTxtFound });
      }

      case 'audit-save': {
        const u = ownPage(String(b.url || ''), info, c.shop);
        const result = applyNoOutcomeWording(b.result || {});
        // Keep the score and the reasons only; no page HTML is stored.
        const slim = {
          score: Number(result.score) || 0, summary: String(result.summary || '').slice(0, 2000),
          scoreBreakdown: result.scoreBreakdown || null,
          criteria: Array.isArray(result.criteria) ? result.criteria.slice(0, 30).map((x: any) => ({ name: String(x.name || '').slice(0, 120), score: Number(x.score) || 0, feedback: String(x.feedback || '').slice(0, 800) })) : [],
          recommendations: c.st.inTrial ? [] : (Array.isArray(result.recommendations) ? result.recommendations.slice(0, 20).map((x: unknown) => String(x || '').slice(0, 800)) : []),
        };
        await db('shopify_audits', { method: 'POST', prefer: 'return=minimal', body: { shop: c.shop, url: u.toString(), page_type: String(b.type || 'page').slice(0, 20), score: slim.score, result: slim } });
        return res.status(200).json({ ok: true });
      }

      case 'history': {
        const [audits, changes, checks] = await Promise.all([
          db(`shopify_audits?shop=eq.${encodeURIComponent(c.shop)}&select=url,page_type,score,result,created_at&order=created_at.desc&limit=100`),
          db(`shopify_changes?shop=eq.${encodeURIComponent(c.shop)}&select=kind,target,action,created_at&order=created_at.desc&limit=200`),
          db(`shopify_checks?shop=eq.${encodeURIComponent(c.shop)}&select=sweep_id,created_at&order=created_at.desc&limit=50`),
        ]);
        // Audits saved before the Dec 29 2026 wording rule are re-checked on the way out.
        for (const a of Array.isArray(audits) ? audits : []) if (a?.result) applyNoOutcomeWording(a.result);
        return res.status(200).json({ audits, changes, checks, usage: await usage(c) });
      }

      case 'proposals': {
        const password = typeof b.password === 'string' ? b.password : undefined;
        const { si, homeHtml } = await shopInfo(c, info, password);
        const n = Math.max(1, Math.min(c.st.rules.pagesPerPeriod - 1, 49));
        const products = await topProducts(c, info, n);
        const out: any[] = [];
        const keys = publishedKeys(info);
        const homeTypes = homeHtml ? [...existingJsonLdTypes(themeOnly(homeHtml))] : null;
        // Is the app embed on? Only knowable on a page where a block is published and the page could be
        // read: the embed prints that block (data-aeo-analyzers) only when it is switched on.
        const embedSeen: boolean[] = [];
        if (homeHtml && info.metafield?.id) embedSeen.push(/data-aeo-analyzers=["']organization["']/.test(homeHtml));
        out.push({ kind: 'organization', target: 'home', title: 'Your store (Organization)', jsonld: organizationJsonLd(si), themeHas: homeTypes ? (homeTypes.includes('Organization') || homeTypes.includes('OnlineStore')) : null, published: !!info.metafield?.id });
        for (const p of products) {
          const ld = productJsonLd(p, si);
          if (!ld) continue;
          p.published = keys.has(blockMetafield(info.id, 'product', p.id).key);
          let types: string[] | null = null;
          try { const r = await fetchStorePage(new URL(String(ld.url)), password); types = r.locked ? null : [...existingJsonLdTypes(themeOnly(r.html))]; if (!r.locked && p.published) embedSeen.push(/data-aeo-analyzers=["']product["']/.test(r.html)); } catch { types = null; }
          out.push({ kind: 'product', target: p.handle, title: p.title, jsonld: ld, themeHas: types ? (types.includes('Product') || types.includes('ProductGroup')) : null, published: p.published });
        }
        const pagesData = await adminGraphql(c.shop, c.token, PAGES_QUERY, { q: 'published_status:published' }).catch(() => null);
        for (const pg of pagesData?.pages?.nodes || []) {
          const pairs = extractFaq(pg.body || '');
          if (!pairs.length) continue;
          const pageUrl = `${si.url}/pages/${pg.handle}`;
          out.push({ kind: 'faq', target: pg.handle, title: `${pg.title} (FAQ, ${pairs.length} questions)`, jsonld: faqJsonLd(pairs, pageUrl), themeHas: null, published: keys.has(blockMetafield(info.id, 'faq', pg.id).key) });
        }
        return res.status(200).json({ proposals: out, canPublish: checkAllowance(c.st, 'publish').allowed, locked: homeHtml === null, embed: embedState(embedSeen) });
      }

      case 'publish':
      case 'unpublish': {
        const kind = String(b.kind || ''), target = String(b.target || '').slice(0, 255);
        if (!['organization', 'product', 'faq'].includes(kind) || !target) return res.status(400).json({ error: 'Nothing to change.' });
        if (action === 'publish') {
          const allow = checkAllowance(c.st, 'publish');
          if (!allow.allowed) return res.status(402).json({ error: allow.reason });
        }
        const built = await buildBlock(c, info, kind, target, typeof b.password === 'string' ? b.password : undefined);
        if (!built) return res.status(404).json({ error: 'That item is no longer in your store. Nothing was changed.' });
        let ld: Record<string, unknown> | null = null;
        if (action === 'publish') {
          ld = built.ld;
          if (!ld) return res.status(422).json({ error: 'There is nothing from your store to build this from. Nothing was published.' });
          const mf = blockMetafield(info.id, kind, built.itemId);
          await setMetafield(c, mf.ownerId, mf.key, ld).catch((x) => { throw plainShopifyError(x, 'published'); });
        } else {
          const mf = blockMetafield(info.id, kind, built.itemId);
          await deleteMetafield(c, mf.ownerId, mf.key).catch((x) => { throw plainShopifyError(x, 'removed'); });
        }
        await db('shopify_changes', { method: 'POST', prefer: 'return=minimal', body: { shop: c.shop, kind, target, action: action === 'publish' ? 'published' : 'removed', jsonld: ld, approved_by: c.userId } });
        return res.status(200).json({ ok: true, jsonld: ld });
      }

      case 'subscribe': {
        const plan = String(b.plan) as PaidShopPlan;
        if (plan !== 'starter' && plan !== 'growth') return res.status(400).json({ error: 'Choose Starter or Growth.' });
        const handle = c.shop.replace(/\.myshopify\.com$/, '');
        if ((process.env.SHOPIFY_BILLING || 'api') === 'managed') {
          return res.status(200).json({ confirmationUrl: `https://admin.shopify.com/store/${handle}/charges/${process.env.SHOPIFY_APP_HANDLE || 'aeo-analyzers'}/pricing_plans` });
        }
        const returnUrl = `https://admin.shopify.com/store/${handle}/apps/${process.env.SHOPIFY_APP_HANDLE || 'aeo-analyzers'}`;
        // One trial per store: a store that subscribed before gets only the trial days it has left
        // (counted from its first subscription), so changing plan never resets or extends the trial.
        // A development store (isDevStore) can start without a trial, always as a test charge, so the
        // full test can publish on a paid test plan; it applies to no real merchant's store.
        const prior = await adminGraphql(c.shop, c.token, `query { currentAppInstallation { allSubscriptions(first: 25, sortKey: CREATED_AT) { nodes { createdAt } } } }`).catch(() => null);
        const firstAt = (prior?.currentAppInstallation?.allSubscriptions?.nodes || []).map((n: any) => Date.parse(n.createdAt)).filter(Number.isFinite).sort()[0];
        const d = await adminGraphql(c.shop, c.token, `mutation($name: String!, $returnUrl: URL!, $trialDays: Int, $test: Boolean, $lineItems: [AppSubscriptionLineItemInput!]!) {
          appSubscriptionCreate(name: $name, returnUrl: $returnUrl, trialDays: $trialDays, test: $test, lineItems: $lineItems, replacementBehavior: APPLY_IMMEDIATELY) {
            confirmationUrl userErrors { field message }
          } }`, { ...subscriptionArgs(plan, c.shop, c.info, b.trial === false, firstAt), returnUrl });
        const errs = d.appSubscriptionCreate?.userErrors || [];
        if (errs.length) return res.status(502).json({ error: `Shopify: ${errs[0].message}` });
        return res.status(200).json({ confirmationUrl: d.appSubscriptionCreate.confirmationUrl });
      }

      case 'check': {
        const brandedQueries: string[] = (Array.isArray(b.brandedQueries) ? b.brandedQueries : []).map((q: unknown) => String(q || '').trim().slice(0, 300)).filter(Boolean).slice(0, 2);
        const categoryQueries: string[] = (Array.isArray(b.categoryQueries) ? b.categoryQueries : []).map((q: unknown) => String(q || '').trim().slice(0, 300)).filter(Boolean).slice(0, 3);
        if (!brandedQueries.length && !categoryQueries.length) return res.status(400).json({ error: 'Add at least one question.' });
        const u = await usage(c);
        const allow = checkAllowance(c.st, 'citation_check', u.checks);
        if (!allow.allowed) return res.status(429).json({ error: allow.reason });
        // The money ceiling for the period: checks in the plan times the per-check cap of its panel.
        const panel = SHOP_PLANS[c.st.plan].panel || 'v1.2';
        const capUsd = c.st.rules.checksPerPeriod * sweepCapUsd(panel);
        const prior: Array<{ sweep_id: string | null }> = await db(`shopify_checks?shop=eq.${encodeURIComponent(c.shop)}&created_at=gte.${u.since}&select=sweep_id`);
        const ids = prior.map((p) => p.sweep_id).filter(Boolean);
        let spent = 0;
        if (ids.length) {
          const rows: Array<{ total_cost_usd: number | null }> = await db(`citation_sweeps?id=in.(${ids.map((i) => `"${i}"`).join(',')})&select=total_cost_usd`);
          spent = rows.reduce((a, r) => a + (Number(r.total_cost_usd) || 0), 0) / COST_SCALE;
        }
        // Count the check before it runs, so two checks started together cannot both pass the cap.
        const [usageRow] = await db('shopify_usage', { method: 'POST', prefer: 'return=representation', body: { shop: c.shop, kind: 'citation_check' } });
        const after = await countSince(c.shop, 'citation_check', new Date(u.since));
        if (after > c.st.rules.checksPerPeriod) {
          await db(`shopify_usage?id=eq.${usageRow.id}`, { method: 'DELETE', prefer: 'return=minimal' });
          return res.status(429).json({ error: checkAllowance(c.st, 'citation_check', c.st.rules.checksPerPeriod).reason || 'Try again.' });
        }
        // The check runs after this request returns (waitUntil), and the app asks for its state.
        // A reload, a tab change or closing the app cannot lose the result.
        const [row] = await db('shopify_checks', { method: 'POST', prefer: 'return=representation', body: { shop: c.shop, status: 'running', usage_id: usageRow.id } });
        waitUntil((async () => {
          try {
            const { status, payload } = await runCheck(c, info, { brandedQueries, categoryQueries }, spent, capUsd);
            if (status !== 200) {
              await db(`shopify_usage?id=eq.${usageRow.id}`, { method: 'DELETE', prefer: 'return=minimal' }); // a check that did not run is not counted
              await db(`shopify_checks?id=eq.${row.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'failed', error: String(payload?.error || 'The check did not run. Nothing was counted.').slice(0, 500), finished_at: new Date().toISOString() } });
              return;
            }
            // Cost is never exported or stored here: strip every cost field, whatever run-sweep returned.
            const summary = { ...payload.summary, totalCostUsd: undefined, engines: (payload.summary?.engines || []).map((e: any) => ({ ...e, costUsd: undefined })) };
            const runs = (payload.runs || []).map((r: any) => ({ engine: r.engine, query: r.query, queryType: r.queryType, runIndex: r.runIndex, cited: r.cited, domainCited: r.domainCited, siteNotFound: r.siteNotFound, errored: r.errored, transcript: r.transcript, sources: r.sources, grounding: r.grounding, truncated: r.truncated }));
            const result = { engines: payload.engines, runsPerQuery: payload.runsPerQuery, summary, runs, generatedAt: payload.generatedAt };
            await db(`shopify_checks?id=eq.${row.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'done', sweep_id: payload.sweepId || null, result, finished_at: new Date().toISOString() } });
            if (payload.sweepId) await db(`shopify_usage?id=eq.${usageRow.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { ref: payload.sweepId } });
          } catch (x: any) {
            console.error('[shopify] check failed', String(x?.message || x).slice(0, 300));
            await db(`shopify_usage?id=eq.${usageRow.id}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => {});
            await db(`shopify_checks?id=eq.${row.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'failed', error: 'The check stopped before it finished. Nothing was counted.', finished_at: new Date().toISOString() } }).catch(() => {});
          }
        })());
        return res.status(202).json({ id: row.id, status: 'running', startedAt: row.created_at });
      }

      case 'check-status': {
        // The latest check for this store (or one by id), with its state and, when done, its result.
        const q = b.id ? `&id=eq.${encodeURIComponent(String(b.id))}` : '';
        const [row] = await db(`shopify_checks?shop=eq.${encodeURIComponent(c.shop)}${q}&select=id,status,result,error,created_at,finished_at,usage_id&order=created_at.desc&limit=1`);
        if (!row) return res.status(200).json({ status: 'none' });
        // A check still marked running after the function limit has stopped: say so, and do not count it.
        if (row.status === 'running' && Date.now() - new Date(row.created_at).getTime() > 330_000) {
          if (row.usage_id) await db(`shopify_usage?id=eq.${row.usage_id}&ref=is.null`, { method: 'DELETE', prefer: 'return=minimal' });
          await db(`shopify_checks?id=eq.${row.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'failed', error: 'The check ran out of time before every engine answered. It was not counted. Try again, or ask fewer questions.', finished_at: new Date().toISOString() } });
          return res.status(200).json({ id: row.id, status: 'failed', error: 'The check ran out of time before every engine answered. It was not counted. Try again, or ask fewer questions.', startedAt: row.created_at });
        }
        if (row.status === 'done' && !row.result) return res.status(200).json({ status: 'none' }); // saved before results were kept
        return res.status(200).json({ id: row.id, status: row.status, result: row.result, error: row.error, startedAt: row.created_at, finishedAt: row.finished_at });
      }

      default:
        return res.status(400).json({ error: 'Unknown action.' });
    }
  } catch (e: any) {
    if (e instanceof ShopifyHttpError) {
      // App Bridge fetches a fresh session token and retries once when it sees this header.
      if (e.status === 401) res.setHeader('X-Shopify-Retry-Invalid-Session-Request', '1');
      return res.status(e.status).json({ error: e.message });
    }
    console.error('[shopify]', action, e?.message);
    return res.status(500).json({ error: 'Something went wrong. Nothing was changed.' });
  }
}

