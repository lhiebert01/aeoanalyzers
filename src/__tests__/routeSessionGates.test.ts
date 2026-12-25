import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { ownsDomain, isAdmin } from '../../api/_lib/sessionUser';

const src = (f: string) => readFileSync(f, 'utf8');
const me = { id: '0b6f1c2e-3d4a-4b5c-8d9e-0f1a2b3c4d5e', email: 'owner@example.com' };

describe('FLAG 17 session gates', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('each customer-data route checks the session before reading or writing', () => {
    for (const f of ['api/bot-stats.ts', 'api/pick-rate.ts', 'api/action-plan.ts', 'api/drift-check.ts']) {
      const s = src(f);
      const gate = s.indexOf("sessionUser(req.headers['authorization'])");
      expect(gate, f).toBeGreaterThan(-1);
      expect(gate, f).toBeLessThan(s.indexOf('rest/v1/'));
    }
    for (const f of ['api/bot-stats.ts', 'api/pick-rate.ts', 'api/drift-check.ts']) expect(src(f)).toContain('ownsDomain(who, domain)');
  });

  it('nothing trusts a user ID sent in the request body or query', () => {
    for (const f of ['api/action-plan.ts', 'api/drift-check.ts']) {
      expect(src(f)).not.toMatch(/body\.userId|query\.userId/);
      expect(src(f)).toContain('user_id: who.id');
    }
    expect(src('api/action-plan.ts')).toContain('plan.user_id !== who.id');
    expect(src('api/action-plan.ts')).toContain('delete p.generation_cost_usd');
  });

  it('checkout checks the session and the matching account before Stripe', () => {
    const s = src('api/create-checkout-session.ts');
    const branch = s.slice(s.indexOf('// --- Checkout branch'));
    expect(branch.indexOf('sameUser(buyer, userId, email)')).toBeGreaterThan(-1);
    expect(branch.indexOf('sameUser(buyer, userId, email)')).toBeLessThan(branch.indexOf('new Stripe('));
  });

  it('drift-check is kept out of deploys', () => {
    expect(src('.vercelignore').split('\n').map((l) => l.trim())).toContain('api/drift-check.ts');
  });

  it('ownsDomain: admin yes, no session no, otherwise only with a sweep of that domain', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://x.supabase.co'); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'svc');
    expect(isAdmin({ id: 'a', email: 'Lindsay.Hiebert@gmail.com' })).toBe(true);
    expect(await ownsDomain(null, 'example.com')).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })));
    expect(await ownsDomain(me, 'example.com')).toBe(false);
    const f = vi.fn(async () => new Response('[{"id":"s1"}]', { status: 200 })); vi.stubGlobal('fetch', f);
    expect(await ownsDomain(me, 'www.example.com')).toBe(true);
    expect(String((f.mock.calls[0] as any[])[0])).toContain(`user_id=eq.${me.id}`);
  });
});
