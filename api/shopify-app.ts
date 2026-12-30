// The Shopify app URL (https://aeoanalyzers.com/shopify), served through this function instead of
// as a static file, so the first request after install is answered on the server (Dec 30 2026,
// Shopify automated check "Immediately authenticates after install").
//
//  - Opened outside the admin with a shop (for example right after install): 302 to the app inside
//    the Shopify admin, where Shopify signs the merchant in.
//  - Opened inside the admin with a session token in the address (id_token): the store's access
//    token is obtained on the server before the page is sent, so authentication does not wait
//    for the page's script. A failure here is logged and the page still loads; the page's own
//    first request repeats the exchange, as before.
//  - Every other request: the same page as before.
// Logs carry the shop and the outcome only, never a token.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isShopDomain, verifySessionToken, offlineToken } from './_lib/shopify.js';

const APP_HANDLE = () => process.env.SHOPIFY_APP_HANDLE || 'aeo-analyzers';

/** Where a request for the app URL goes: to the admin, or the page (with an optional server exchange). */
export function route(q: Record<string, unknown>): { redirect?: string; exchange?: { shop: string; idToken: string } } {
  const one = (v: unknown) => (Array.isArray(v) ? v[0] : v);
  const shop = String(one(q.shop) || '');
  const embedded = String(one(q.embedded) || '') === '1';
  if (isShopDomain(shop) && !embedded) {
    return { redirect: `https://admin.shopify.com/store/${shop.replace(/\.myshopify\.com$/, '')}/apps/${APP_HANDLE()}` };
  }
  const idToken = String(one(q.id_token) || '');
  if (embedded && idToken) {
    const s = verifySessionToken(idToken);
    if (s && (!shop || s.shop === shop)) return { exchange: { shop: s.shop, idToken } };
  }
  return {};
}

let page: string | null = null;
/** The built page (dist/shopify.html, bundled with this function), or the same file from this
 *  deployment. Anything that is not the app page is refused, never served. */
async function html(req: VercelRequest): Promise<string> {
  if (page) return page;
  let t = '';
  try { t = readFileSync(join(process.cwd(), 'dist', 'shopify.html'), 'utf8'); } catch { /* fall back below */ }
  if (!isAppPage(t)) {
    const r = await fetch(`https://${req.headers.host || 'aeoanalyzers.com'}/shopify.html`, { redirect: 'manual', signal: AbortSignal.timeout(8_000) });
    t = r.status === 200 ? await r.text() : '';
  }
  if (!isAppPage(t)) throw new Error('the app page was not found');
  page = t;
  return page;
}
export const isAppPage = (t: string) => t.includes('name="shopify-api-key"') && t.includes('app-bridge.js');

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Content-Security-Policy', 'frame-ancestors https://admin.shopify.com https://*.myshopify.com');
  const q = (req.query || {}) as Record<string, unknown>;
  const r = route(q);
  const shop = String((Array.isArray(q.shop) ? q.shop[0] : q.shop) || '-');
  if (r.redirect) {
    console.log(`[shopify-app] ${shop} outside the admin: 302 to the app in the admin`);
    res.setHeader('Location', r.redirect);
    return res.status(302).end();
  }
  if (r.exchange) {
    try {
      const t = await offlineToken(r.exchange.shop, r.exchange.idToken);
      console.log(`[shopify-app] ${r.exchange.shop} in the admin: access token ${t.fresh ? 'obtained' : 'already held'}`);
    } catch (e: any) {
      console.log(`[shopify-app] ${r.exchange.shop} in the admin: token exchange failed (${e?.status || ''} ${e?.message || e}); the page retries`);
    }
  } else {
    console.log(`[shopify-app] ${shop} page${q.embedded ? ' (embedded, no session token)' : ''}`);
  }
  try {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(await html(req));
  } catch (e: any) {
    console.log(`[shopify-app] page could not be loaded: ${e?.message || e}`);
    return res.status(502).send('AEO Analyzers could not load. Reload the app from your Shopify admin.');
  }
}
