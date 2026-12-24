// WO-AEO-SHOPIFY-001: server helpers for the Shopify embedded app.
//
// Secrets live only in env (repo rule): SHOPIFY_API_KEY (the app's client id, public),
// SHOPIFY_API_SECRET (client secret), SHOPIFY_TOKEN_KEY (32 bytes, base64, encrypts stored tokens).
import crypto from 'node:crypto';

export const SHOPIFY_API_VERSION = process.env.SHOPIFY_API_VERSION || '2026-10';
const SHOP_RE = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

export class ShopifyHttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function isShopDomain(s: unknown): s is string {
  return typeof s === 'string' && SHOP_RE.test(s);
}

const b64url = (b: Buffer) => b.toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/** Verify an App Bridge session token (a JWT signed HS256 with the app's client secret).
 *  Returns the store and the staff user id, or null when anything does not check out. */
export function verifySessionToken(token: string, now = Date.now()): { shop: string; userId: string | null } | null {
  const secret = process.env.SHOPIFY_API_SECRET;
  const apiKey = process.env.SHOPIFY_API_KEY;
  if (!secret || !apiKey || !token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (header.alg !== 'HS256') return null;
    const expected = b64url(crypto.createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest());
    const a = Buffer.from(expected), b = Buffer.from(parts[2]);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const p = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const t = Math.floor(now / 1000), leeway = 10;
    if (typeof p.exp !== 'number' || p.exp + leeway < t) return null;
    if (typeof p.nbf === 'number' && p.nbf - leeway > t) return null;
    const aud = Array.isArray(p.aud) ? p.aud : [p.aud];
    if (!aud.includes(apiKey)) return null;
    const shop = new URL(String(p.dest)).hostname;
    if (!isShopDomain(shop)) return null;
    if (new URL(String(p.iss)).hostname !== shop) return null;
    return { shop, userId: p.sub ? String(p.sub) : null };
  } catch {
    return null;
  }
}

/** Bearer token from the request, verified. Throws 401 otherwise. */
export function requireSession(headers: Record<string, unknown>): { shop: string; userId: string | null; idToken: string } {
  const auth = String(headers['authorization'] || '');
  const idToken = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const s = verifySessionToken(idToken);
  if (!s) throw new ShopifyHttpError(401, 'Your Shopify session could not be verified. Reload the app from your Shopify admin.');
  return { ...s, idToken };
}

/** Looks like a Shopify session token (so other routes can tell it from a Supabase token). */
export function looksLikeShopifyToken(token: string): boolean {
  try {
    const p = JSON.parse(Buffer.from(token.split('.')[1] || '', 'base64url').toString('utf8'));
    return typeof p.dest === 'string' && /\.myshopify\.com$/.test(new URL(p.dest).hostname);
  } catch {
    return false;
  }
}

// ── Token storage (AES-256-GCM) ──
function key(): Buffer {
  const k = Buffer.from(process.env.SHOPIFY_TOKEN_KEY || '', 'base64');
  if (k.length !== 32) throw new ShopifyHttpError(503, 'The app is not fully configured yet. Please try again later.');
  return k;
}
export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
}
export function decrypt(blob: string): string {
  const [v, iv, tag, enc] = blob.split(':');
  if (v !== 'v1') throw new Error('unknown token format');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(enc, 'base64')), d.final()]).toString('utf8');
}

// ── Supabase (service role) ──
function supa() {
  const url = process.env.VITE_SUPABASE_URL, k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !k) throw new ShopifyHttpError(503, 'Storage is not available. Please try again shortly.');
  return { url, H: { apikey: k, Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' } };
}
export async function db(path: string, init: { method?: string; body?: unknown; prefer?: string } = {}): Promise<any> {
  const { url, H } = supa();
  const r = await fetch(`${url}/rest/v1/${path}`, {
    method: init.method || 'GET',
    headers: { ...H, ...(init.prefer ? { Prefer: init.prefer } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new ShopifyHttpError(503, `Storage error (${r.status}). Nothing was changed.`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
export async function countSince(shop: string, kind: 'page_audit' | 'citation_check', since: Date): Promise<number> {
  const { url, H } = supa();
  const r = await fetch(`${url}/rest/v1/shopify_usage?shop=eq.${encodeURIComponent(shop)}&kind=eq.${kind}&created_at=gte.${since.toISOString()}&select=id`, {
    headers: { ...H, Prefer: 'count=exact', Range: '0-0' }, signal: AbortSignal.timeout(10_000),
  });
  // Fails closed: the cap is a money control, so an unreadable count runs nothing.
  if (!r.ok) throw new ShopifyHttpError(503, 'Could not check your monthly allowance. Nothing was run.');
  return Number((r.headers.get('content-range') || '0-0/0').split('/')[1] || 0);
}

export interface ShopRow {
  shop: string; shop_name: string | null; primary_domain: string | null;
  access_token_enc: string | null; refresh_token_enc: string | null; token_expires_at: string | null;
  plan: string; in_trial: boolean; period_start: string | null; subscription_id: string | null; subscription_status: string | null;
  installed_at: string; uninstalled_at: string | null;
}
export async function getShop(shop: string): Promise<ShopRow | null> {
  const rows = await db(`shopify_shops?shop=eq.${encodeURIComponent(shop)}&select=*`);
  return rows?.[0] || null;
}

// ── Token exchange (Shopify-managed installation) ──
async function exchange(body: Record<string, string>, shop: string) {
  const r = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ client_id: process.env.SHOPIFY_API_KEY, client_secret: process.env.SHOPIFY_API_SECRET, ...body }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new ShopifyHttpError(r.status === 400 || r.status === 401 ? 401 : 502, 'Shopify did not accept the sign-in. Reload the app from your Shopify admin.');
  return r.json() as Promise<{ access_token: string; scope?: string; expires_in?: number; refresh_token?: string }>;
}

async function storeTokens(shop: string, t: { access_token: string; scope?: string; expires_in?: number; refresh_token?: string }) {
  const expires = t.expires_in ? new Date(Date.now() + t.expires_in * 1000).toISOString() : null;
  await db(`shopify_shops?on_conflict=shop`, {
    method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
    body: [{
      shop, access_token_enc: encrypt(t.access_token), refresh_token_enc: t.refresh_token ? encrypt(t.refresh_token) : null,
      token_expires_at: expires, scope: t.scope || null, uninstalled_at: null, updated_at: new Date().toISOString(),
    }],
  });
}

/** An offline access token for the store: the stored one while it is valid, a refreshed one when
 *  it has expired, or a new one from the session token (first open, or after a reinstall). */
export async function offlineToken(shop: string, idToken: string): Promise<{ token: string; row: ShopRow; fresh: boolean }> {
  let row = await getShop(shop);
  const valid = row?.access_token_enc && !row.uninstalled_at &&
    (!row.token_expires_at || new Date(row.token_expires_at).getTime() > Date.now() + 60_000);
  if (row && valid) return { token: decrypt(row.access_token_enc!), row, fresh: false };
  let t;
  if (row?.refresh_token_enc && !row.uninstalled_at) {
    try { t = await exchange({ grant_type: 'refresh_token', refresh_token: decrypt(row.refresh_token_enc) }, shop); } catch { t = null; }
  }
  if (!t) {
    t = await exchange({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      subject_token: idToken,
      subject_token_type: 'urn:ietf:params:oauth:token-type:id_token',
      requested_token_type: 'urn:shopify:params:oauth:token-type:offline-access-token',
      expiring: '1',
    }, shop);
  }
  const reinstall = !!row?.uninstalled_at;
  await storeTokens(shop, t);
  row = await getShop(shop);
  return { token: t.access_token, row: row!, fresh: !valid || reinstall };
}

export async function adminGraphql<T = any>(shop: string, token: string, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const r = await fetch(`https://${shop}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) throw new ShopifyHttpError(502, `Shopify returned ${r.status}. Nothing was changed.`);
  const j: any = await r.json();
  if (j.errors?.length) throw new ShopifyHttpError(502, `Shopify: ${j.errors[0].message}`);
  return j.data as T;
}

/** Webhook HMAC: base64 HMAC-SHA256 of the raw body with the client secret. */
export function verifyWebhookHmac(rawBody: Buffer, hmacHeader: string | undefined): boolean {
  const secret = process.env.SHOPIFY_API_SECRET;
  if (!secret || !hmacHeader) return false;
  const digest = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');
  const a = Buffer.from(digest), b = Buffer.from(hmacHeader);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Erase everything held for a store (shop/redact), including its citation sweeps. */
export async function eraseShop(shop: string): Promise<void> {
  const checks: Array<{ sweep_id: string | null }> = await db(`shopify_checks?shop=eq.${encodeURIComponent(shop)}&select=sweep_id`);
  const ids = checks.map((c) => c.sweep_id).filter(Boolean) as string[];
  if (ids.length) {
    const list = ids.map((i) => `"${i}"`).join(',');
    await db(`sweep_results?sweep_id=in.(${list})`, { method: 'DELETE', prefer: 'return=minimal' });
    await db(`citation_sweeps?id=in.(${list})`, { method: 'DELETE', prefer: 'return=minimal' });
  }
  await db(`shopify_shops?shop=eq.${encodeURIComponent(shop)}`, { method: 'DELETE', prefer: 'return=minimal' }); // cascades
}
