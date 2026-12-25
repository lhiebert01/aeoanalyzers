import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { sameUser, sessionUser } from '../../api/_lib/sessionUser';

const me = { id: '0b6f1c2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e', email: 'Owner@Example.com' };

describe('billing portal session check (FLAG 15)', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('acts only for the signed-in user and their own email', () => {
    expect(sameUser(me, me.id, 'owner@example.com')).toBe(true);
    expect(sameUser(null, me.id, me.email)).toBe(false);
    expect(sameUser(me, me.id, 'someone.else@example.com')).toBe(false);
    expect(sameUser(me, '11111111-2222-4333-8444-555555555555', me.email)).toBe(false);
    expect(sameUser(me, undefined, me.email)).toBe(false);
  });

  it('no token, or the public anon key, is no session and never reaches Supabase', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://x.supabase.co'); vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
    const f = vi.fn(); vi.stubGlobal('fetch', f);
    expect(await sessionUser(undefined)).toBeNull();
    expect(await sessionUser('Bearer anon')).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it('a token Supabase rejects is no session', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://x.supabase.co'); vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    expect(await sessionUser('Bearer forged')).toBeNull();
  });

  it('the portal branch checks the session before any Stripe call and looks up only the session email', () => {
    const src = readFileSync('api/create-checkout-session.ts', 'utf8');
    const portal = src.slice(src.indexOf("if (action === 'portal')"), src.indexOf('// --- Checkout branch'));
    const check = portal.indexOf('sameUser(signedIn, userId, email)');
    expect(portal.indexOf('sessionUser(req.headers')).toBeGreaterThan(-1);
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(portal.indexOf('new Stripe('));
    expect(portal).toContain('customers.list({ email: signedIn.email');
    expect(portal).not.toMatch(/customers\.list\(\{ email,/);
  });
});
