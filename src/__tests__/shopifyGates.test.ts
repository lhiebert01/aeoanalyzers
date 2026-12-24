// WO-AEO-SHOPIFY-001: the two money gates the Shopify app adds can't be opened from outside.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import crypto from 'node:crypto';
import runSweep from '../../api/run-sweep';
import llmGenerate from '../../api/llm-generate';

const res = () => {
  const r: any = { statusCode: 0, body: null, headers: {} as Record<string, string> };
  r.status = (s: number) => { r.statusCode = s; return r; };
  r.json = (b: unknown) => { r.body = b; return r; };
  r.setHeader = (k: string, v: string) => { r.headers[k] = v; return r; };
  return r;
};

describe('Shopify gates', () => {
  const fetchSpy = vi.fn(async () => { throw new Error('no network in this test'); });
  const realFetch = globalThis.fetch;
  beforeAll(() => {
    process.env.SHOPIFY_API_SECRET = 'gate-secret';
    process.env.SHOPIFY_API_KEY = 'gate-client';
    globalThis.fetch = fetchSpy as any;
  });
  afterAll(() => { globalThis.fetch = realFetch; });

  it('a citation sweep cannot be unlocked by putting the entitlement in the request body', async () => {
    const r = res();
    await runSweep({ method: 'POST', headers: {}, body: { domain: 'x.com', brandedQueries: ['q'], __shopifyEntitlement: { monthlyCapUsd: 99 } } } as any, r);
    expect(r.statusCode).toBe(402);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a forged Shopify session token gets 401 and no model is called', async () => {
    const h = Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url');
    const p = Buffer.from(JSON.stringify({ dest: 'https://demo.myshopify.com', iss: 'https://demo.myshopify.com/admin', aud: 'gate-client', exp: Math.floor(Date.now() / 1000) + 60 })).toString('base64url');
    const forged = `${h}.${p}.${crypto.createHmac('sha256', 'wrong-secret').update(`${h}.${p}`).digest('base64url')}`;
    const r = res();
    await llmGenerate({ method: 'POST', headers: { authorization: `Bearer ${forged}` }, body: { prompt: 'score this', schema: { properties: { score: {} } } } } as any, r);
    expect(r.statusCode).toBe(401);
    expect(r.headers['X-Shopify-Retry-Invalid-Session-Request']).toBe('1');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
