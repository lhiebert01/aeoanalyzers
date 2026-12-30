// WO-AEO-SHOPIFY-001 Part B1: Shopify webhooks, including the three mandatory privacy topics.
//
//  - customers/data_request, customers/redact: the app never asks for customer or order data
//    (scopes read_products and read_content only), so there is no customer data to send or erase.
//    Both are acknowledged with 200 and logged.
//  - shop/redact (48 hours after uninstall): every row held for the store is deleted, including
//    its citation sweeps and their stored answers.
//  - app/uninstalled: the store's access tokens are erased at once; the rest waits for shop/redact.
//  - app_subscriptions/update: the cached plan is refreshed (access is still decided from the live
//    subscription each time the app opens; this cache only keeps the change log tidy).
// An invalid HMAC gets 401, as Shopify requires.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { verifyWebhookHmac, isShopDomain, db, eraseShop } from './_lib/shopify.js';
import { planFromSubscriptionName } from '../src/lib/shopifyPlans.js';

export const config = { api: { bodyParser: false } };

async function rawBody(req: VercelRequest): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of req as any) chunks.push(typeof c === 'string' ? Buffer.from(c) : c);
  return Buffer.concat(chunks);
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const raw = await rawBody(req);
  const hmac = req.headers['x-shopify-hmac-sha256'] as string | undefined;
  if (!verifyWebhookHmac(raw, hmac)) {
    console.log(`[shopify-webhooks] ${String(req.headers['x-shopify-topic'] || '-')}: invalid HMAC, 401`);
    return res.status(401).json({ error: 'invalid hmac' });
  }

  const topic = String(req.headers['x-shopify-topic'] || '');
  const shop = String(req.headers['x-shopify-shop-domain'] || '');
  if (!isShopDomain(shop)) return res.status(200).json({ ok: true, ignored: 'no shop' });
  let payload: any = {};
  try { payload = JSON.parse(raw.toString('utf8') || '{}'); } catch { /* acknowledged below */ }

  try {
    switch (topic) {
      case 'customers/data_request':
      case 'customers/redact':
        console.log(`[shopify-webhooks] ${topic} for ${shop}: no customer data is held by this app`);
        break;
      case 'shop/redact':
        await eraseShop(shop);
        console.log(`[shopify-webhooks] shop/redact: erased all data for ${shop}`);
        break;
      case 'app/uninstalled':
        await db(`shopify_shops?shop=eq.${encodeURIComponent(shop)}`, {
          method: 'PATCH', prefer: 'return=minimal',
          body: { access_token_enc: null, refresh_token_enc: null, token_expires_at: null, uninstalled_at: new Date().toISOString(), updated_at: new Date().toISOString() },
        });
        break;
      case 'app_subscriptions/update': {
        const s = payload?.app_subscription || {};
        const plan = String(s.status || '').toUpperCase() === 'ACTIVE' ? planFromSubscriptionName(s.name) || 'none' : 'none';
        await db(`shopify_shops?shop=eq.${encodeURIComponent(shop)}`, {
          method: 'PATCH', prefer: 'return=minimal',
          body: { plan, subscription_id: s.admin_graphql_api_id || null, subscription_status: s.status || null, updated_at: new Date().toISOString() },
        });
        break;
      }
      default:
        break;
    }
    return res.status(200).json({ ok: true });
  } catch (e: any) {
    // A non-2xx makes Shopify retry, which is what a failed erase needs.
    console.error(`[shopify-webhooks] ${topic} for ${shop} failed:`, e?.message);
    return res.status(500).json({ error: 'retry' });
  }
}
