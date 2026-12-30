// Dec 30 2026: the app URL is answered on the server (Shopify automated check "Immediately
// authenticates after install"). Outside the admin with a shop: 302 to the app in the admin.
// Inside the admin with a valid session token: exchanged on the server before the page is sent.
import { describe, it, expect, beforeAll } from 'vitest';
import crypto from 'node:crypto';
import { route } from '../../api/shopify-app';

const KEY = 'test-client-id', SECRET = 'test-secret';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
function jwt(shop: string, secret = SECRET, exp = Math.floor(Date.now() / 1000) + 60) {
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64({ iss: `https://${shop}/admin`, dest: `https://${shop}`, aud: KEY, sub: '42', exp, nbf: exp - 120 });
  const s = crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${s}`;
}

describe('the app URL after install', () => {
  beforeAll(() => { process.env.SHOPIFY_API_KEY = KEY; process.env.SHOPIFY_API_SECRET = SECRET; delete process.env.SHOPIFY_APP_HANDLE; });

  it('outside the admin with a shop: redirects into the admin at once', () => {
    expect(route({ shop: 'checker-store.myshopify.com', hmac: 'x', host: 'abc', timestamp: '1' }))
      .toEqual({ redirect: 'https://admin.shopify.com/store/checker-store/apps/aeo-analyzers' });
    expect(route({ shop: ['checker-store.myshopify.com'], embedded: '0' }).redirect).toContain('/store/checker-store/apps/aeo-analyzers');
  });
  it('inside the admin with a valid session token: exchanges on the server for that store', () => {
    const t = jwt('aeo-review-proof.myshopify.com');
    expect(route({ embedded: '1', shop: 'aeo-review-proof.myshopify.com', id_token: t })).toEqual({ exchange: { shop: 'aeo-review-proof.myshopify.com', idToken: t } });
  });
  it('a forged, expired or other-store token is not exchanged; the page still loads', () => {
    expect(route({ embedded: '1', shop: 'a.myshopify.com', id_token: jwt('a.myshopify.com', 'wrong') })).toEqual({});
    expect(route({ embedded: '1', shop: 'a.myshopify.com', id_token: jwt('a.myshopify.com', SECRET, 1000) })).toEqual({});
    expect(route({ embedded: '1', shop: 'a.myshopify.com', id_token: jwt('b.myshopify.com') })).toEqual({});
  });
  it('the admin iframe without a token, and plain visits, get the page as before', () => {
    expect(route({ embedded: '1', shop: 'a.myshopify.com', host: 'abc' })).toEqual({});
    expect(route({})).toEqual({});
    expect(route({ shop: 'https://evil.example/x' })).toEqual({});
    expect(route({ shop: 'evil.example' })).toEqual({});
  });
});

describe('only the app page is served', () => {
  it('accepts the built page and refuses a login page or an empty body', async () => {
    const { isAppPage } = await import('../../api/shopify-app');
    const { readFileSync } = await import('node:fs');
    expect(isAppPage(readFileSync('shopify.html', 'utf8'))).toBe(true);
    expect(isAppPage('<!DOCTYPE html><html data-dpl-id="x"><head><title>Login</title></head></html>')).toBe(false);
    expect(isAppPage('')).toBe(false);
  });
});
