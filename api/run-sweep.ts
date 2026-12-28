// WO-1 — Tested Citation Sweeps: run a query panel across answer engines.
//
// POST body:
//   { domain, brand?, brandedQueries[], categoryQueries[], competitors[],
//     engines?, runsPerQuery?, persist?, userId? }
//
// For each engine × query × run (N=3 default), asks the engine WITH web search
// enabled, scores the answer with the grounded (LLM-free) citation detector, and
// rolls the runs up into the three-layer answer model (retrievability = branded
// cite-rate, citation win = category cite-rate) + a "cited instead" competitor
// list, with a per-sweep cost estimate. Every score is backed by a stored
// transcript (returned, and persisted when a Supabase service key is present).

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { ENGINE_ADAPTERS, MissingKeyError, configuredEngines, panelEngines, type Engine } from './_lib/engines.js';
import { withLocation, type PanelVersion } from '../src/lib/panel.js';
import {
  scoreRun,
  aggregateSweep,
  isTruncatedText,
  type SweepRunResult,
  type Competitor,
  type QueryType,
} from '../src/lib/citationSweep.js';
import { SCORING_VERSION } from '../src/lib/sweepDisclosure.js';
import { accuracyWhenNamed } from '../src/lib/fidelity.js';
import { extractTruthRecord, withSiteRecord, withIdentity, type TruthRecord } from '../src/lib/truthRecord.js';
import { COST_SCALE } from '../src/lib/costEstimate.js';
import { CostGuard, NOT_ASKED, RETRIED_MARK, PLAN_PANEL, allowanceWindowStart, PLAN_SWEEPS, effectiveSweepCapUsd, monthlyCostCapUsd, sweepCapUsd, type PaidTier } from '../src/lib/sweepCaps.js';
import { auditFactDensity, type FactDensityAudit } from '../src/lib/factDensity.js';
import { planSweep } from '../src/lib/sweepPlan.js';
import { alertSweepEngineFail } from './_lib/engineAlert.js';

// Vercel Fluid Compute allows long runs; a full sweep is many sequential calls.
export const config = { maxDuration: 300 };

const ALL_ENGINES: Engine[] = ['claude', 'openai', 'perplexity', 'gemini', 'grok'];

const ADMIN_EMAILS = ['lindsay.hiebert@gmail.com', 'liindsay.hiebert@gmail.com'];
// WO-AEO-TIER-LEAK-007, founder ruling Sep 8 2026, stated three times and once
// against the work order's own §2.3, which argued for keeping a teaser:
// "unless users pay for the sweep, no sweep functionality should work" and
// "no, not a teaser sweep." There is deliberately NO flag here to turn one back
// on. The quickCheck branches further down are now unreachable; they are left in
// place rather than ripped out in the same commit as the wall, because deleting
// them touches the scoring path and this change must not.
const PAYWALL_MESSAGE =
  'A Citation Sweep asks the real answer engines your buyers\' questions and stores every answer. ' +
  'It is a paid feature — start a Day Pass or a plan to run one.';
// Monthly sweep quota per tier — the real-money spend guardrail. A size-capped
// sweep MEASURED at ~$1.34 COGS (Haiku + economical engines, max_searches 3), so
// gross margin stays ≥75% even at max usage: Day Pass ~79%, Pro ~75%, Business ~84%.
const MONTHLY_QUOTA: Record<string, number> = { admin: 100000, ...PLAN_SWEEPS };
// One paid sweep is bounded by total query-runs (queries × runs) so it both fits
// the serverless timeout (at concurrency 8) AND has predictable cost/margin.
const MAX_QUERY_RUNS_PER_SWEEP = 15;
const MAX_RUNS_PER_SWEEP = 3;
// Hard wall-clock guard (the real 504 fix): the TOTAL engine calls = engines ×
// queries × runsPerQuery. This must finish within maxDuration=300s. Sized for
// ~concurrency 12 × ~7 waves × ≤30s/call ≈ well under 300s. Applies to EVERY
// non-quick sweep — including admin, which previously skipped all caps and 504'd.
const SWEEP_TASK_BUDGET = Number(process.env.SWEEP_TASK_BUDGET || 84);
const SWEEP_CALL_TIMEOUT_MS = Number(process.env.SWEEP_CALL_TIMEOUT_MS || 30000);

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Resolve the caller's access level. Sweeps spend real money, so:
 *  - Paid (Pro/Business/Day Pass) or admin → FULL sweep (all engines, N up to 5,
 *    competitors, transcripts, persisted), subject to a per-tier monthly quota.
 *  - Free / unauthenticated → REFUSED with 402. No engine call, no cost.
 *
 *  It used to downgrade a free caller to a near-zero-cost quick check (Gemini
 *  only, 1 branded + 1 category, N=1, not persisted) — a teaser rather than a
 *  wall. That teaser was the leak: reaching it meant a free account had already
 *  been handed the drafted competitor set and the twelve-question buyer panel,
 *  which is the expensive half of this product. WO-AEO-TIER-LEAK-007. */
async function resolveAccess(req: VercelRequest): Promise<{ userId: string | null; tier: string; quickCheck: boolean; spentThisMonthUsd?: number; monthlyCapUsd?: number }> {
  const supaUrl = process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anon = process.env.VITE_SUPABASE_ANON_KEY;
  // WO-AEO-TIER-LEAK-007 — the wall, and it is here rather than in the interface.
  // A gate written for a button is not a gate; anyone with the URL still has the
  // endpoint. This refuses before a single engine call is made, so a free caller
  // costs nothing and receives nothing.
  const FREE = (): never => { throw new HttpError(402, PAYWALL_MESSAGE); };

  // WO-AEO-SHOPIFY-001: a citation check from the Shopify app. api/shopify.ts has already
  // verified the store's session token, its active paid plan and its monthly check count, and it
  // calls this handler in the same process. The entitlement rides on the request object itself,
  // which no HTTP header or body can set, so it cannot be sent from outside. The spend ceiling
  // still applies: the plan's money cap for the month, less what its checks have cost.
  const shopifyEnt = (req as any).__shopifyEntitlement;
  if (shopifyEnt && typeof shopifyEnt.monthlyCapUsd === 'number' && shopifyEnt.monthlyCapUsd > 0) {
    const spent = Number(shopifyEnt.spentThisMonthUsd) || 0;
    if (spent >= shopifyEnt.monthlyCapUsd) throw new HttpError(429, 'Monthly allowance reached for your plan. Nothing was run.');
    return { userId: null, tier: 'shopify', quickCheck: false, spentThisMonthUsd: spent, monthlyCapUsd: shopifyEnt.monthlyCapUsd };
  }

  // Admin/service bypass (cron, internal testing).
  const adminToken = process.env.ADMIN_SWEEP_TOKEN;
  if (adminToken && req.headers['x-admin-token'] === adminToken) return { userId: null, tier: 'admin', quickCheck: false };

  const authHeader = String(req.headers['authorization'] || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  if (!token || !supaUrl || !anon || !serviceKey) return FREE(); // no session → refused

  // Verify the Supabase JWT; an invalid/expired token just gets the free teaser.
  const ures = await fetch(`${supaUrl}/auth/v1/user`, { headers: { apikey: anon, Authorization: `Bearer ${token}` } });
  if (!ures.ok) return FREE();
  const u: any = await ures.json();
  const userId: string = u.id;
  const email = String(u.email || '').toLowerCase();
  if (ADMIN_EMAILS.includes(email)) return { userId, tier: 'admin', quickCheck: false };

  // Look up the user's plan (service role).
  const H = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
  const rowRes = await fetch(`${supaUrl}/rest/v1/users?id=eq.${userId}&select=subscription_status,report_pass_until`, { headers: H });
  const [row] = rowRes.ok ? await rowRes.json() : [null];
  const sub = row?.subscription_status || 'free';
  const dayPassActive = row?.report_pass_until && new Date(row.report_pass_until) > new Date();
  let tier: string | null = null;
  if (sub === 'Business' || sub === 'Pro') tier = sub;
  else if (dayPassActive) tier = 'daypass';
  if (!tier) return FREE(); // signed-in free user → refused (WO-007)

  // Paid: enforce the plan's sweep quota (this is the only hard error). The window is the
  // plan's own: Pro and Business count from the 1st of the month, a Day Pass from the start of
  // its 24 hours (it used to count the month, so a second pass in one month got no sweeps).
  const windowStart = allowanceWindowStart(tier, row?.report_pass_until)!;
  const isPass = tier === 'daypass';
  // Count this window's sweeps AND sum what they cost (stored scaled by COST_SCALE).
  // Fails CLOSED: if the count can't be read, no paid sweep starts (the cap is a money control).
  const cntRes = await fetch(
    `${supaUrl}/rest/v1/citation_sweeps?user_id=eq.${userId}&created_at=gte.${windowStart.toISOString()}&select=total_cost_usd`,
    { headers: H }
  );
  if (!cntRes.ok) throw new HttpError(503, 'Could not check your monthly sweep allowance. No sweep was used — please try again shortly.');
  const rowsThisMonth: Array<{ total_cost_usd: number | null }> = await cntRes.json();
  const used = rowsThisMonth.length;
  const spentThisMonthUsd = rowsThisMonth.reduce((a, r) => a + (Number(r.total_cost_usd) || 0), 0) / COST_SCALE;
  const quota = MONTHLY_QUOTA[tier] ?? 0;
  if (used >= quota) throw new HttpError(429, isPass
    ? `You have used the ${quota} sweeps included in your Day Pass.`
    : `Monthly sweep limit reached for your plan (${quota} sweeps). Upgrade or wait for next month.`);
  const monthlyCapUsd = monthlyCostCapUsd(tier as PaidTier);
  if (spentThisMonthUsd >= monthlyCapUsd) throw new HttpError(429, isPass
    ? 'You have used the sweep allowance included in your Day Pass.'
    : 'Monthly sweep allowance reached for your plan. Upgrade or wait for next month.');

  return { userId, tier, quickCheck: false, spentThisMonthUsd, monthlyCapUsd };
}

interface Task {
  engine: Engine;
  query: string;
  queryType: QueryType;
  runIndex: number;
}

/** Run async tasks with a bounded concurrency pool (avoids provider rate limits
 *  and serverless memory spikes while keeping the wall-clock down). */
async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) break;
      results[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return results;
}

/** Reject if a single engine call hangs, so one stuck provider can't hold a
 *  concurrency slot for the whole function budget — a top cause of sweep 504s.
 *  A timed-out call is recorded as an UNAVAILABLE run, not a silent drop. */
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

// ── Per-engine 429/5xx retry with jittered backoff (WO-AEO-SWEEP-MEMORY-001) ──
// A transient rate-limit or 5xx must NOT be scored as a real "not cited". Retry the
// failed engine call a bounded number of times, honoring Retry-After when the adapter
// surfaces it, otherwise exponential backoff with jitter. Every wait is gated by a
// global sweep DEADLINE so retries can never push the function past maxDuration — when
// the budget is gone, the run is returned as errored and the UI badges it (never a hang).
const SWEEP_MAX_RETRIES = Number(process.env.SWEEP_MAX_RETRIES || 2);
const RETRY_BACKOFF_CAP_MS = Number(process.env.SWEEP_RETRY_CAP_MS || 6000);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
function statusFromError(err: any): number {
  if (typeof err?.status === 'number') return err.status;
  const m = /\b(429|500|502|503|504)\b/.exec(String(err?.message || ''));
  return m ? Number(m[1]) : 0;
}
function isRetryable(err: any): boolean {
  const s = statusFromError(err);
  if (s === 429 || (s >= 500 && s < 600)) return true;
  return /timed out|ETIMEDOUT|ECONNRESET|EAI_AGAIN|fetch failed|socket hang up|network/i.test(String(err?.message || ''));
}
async function callWithRetry<T>(fn: () => Promise<T>, deadline: number): Promise<T> {
  let attempt = 0;
  for (;;) {
    try {
      return await fn();
    } catch (err: any) {
      if (attempt >= SWEEP_MAX_RETRIES || !isRetryable(err)) throw err;
      const backoff = Math.min(500 * 2 ** attempt, RETRY_BACKOFF_CAP_MS);
      const jittered = backoff / 2 + Math.random() * (backoff / 2);
      const wait =
        typeof err?.retryAfterMs === 'number' && err.retryAfterMs >= 0
          ? Math.min(err.retryAfterMs, RETRY_BACKOFF_CAP_MS)
          : jittered;
      // Deadline guard: if a wait + one more attempt can't finish in budget, give up now
      // and let the errored run be badged. This is what guarantees no hang (constraint).
      if (Date.now() + wait + SWEEP_CALL_TIMEOUT_MS > deadline) throw err;
      await sleep(wait);
      attempt++;
    }
  }
}

/** Per-engine in-flight cap layered on top of the global pool. Perplexity's low rate
 *  limit was the 429 source (56/60 runs at concurrency 4), so it gets a small cap while
 *  the other engines keep the global concurrency. */
function makeEngineLimiter(caps: Partial<Record<Engine, number>>) {
  const active: Record<string, number> = {};
  const waiters: Record<string, Array<() => void>> = {};
  return async function run<T>(engine: Engine, fn: () => Promise<T>): Promise<T> {
    const cap = caps[engine];
    if (!cap) return fn();
    active[engine] = active[engine] || 0;
    waiters[engine] = waiters[engine] || [];
    if (active[engine] >= cap) await new Promise<void>((res) => waiters[engine].push(res));
    active[engine]++;
    try {
      return await fn();
    } finally {
      active[engine]--;
      waiters[engine].shift()?.();
    }
  };
}

/** Pre-flight: confirm the domain actually resolves before a paid sweep spends
 *  money/quota on a typo. Any HTTP response (even 403) means the host exists;
 *  only a DNS/connection failure (throw on both attempts) means "unreachable". */
async function domainResolves(domain: string): Promise<boolean> {
  const base = /^https?:\/\//.test(domain) ? domain : `https://${domain}`;
  const try1 = async (u: string, ms: number) => {
    await fetch(u, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(ms), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AEOAnalyzers/1.0)' } });
    return true;
  };
  try { return await try1(base, 8000); }
  catch { try { return await try1(base.replace(/^https:/, 'http:'), 6000); } catch { return false; } }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // Access gate FIRST — this endpoint spends real money per call. Free/unauthed
  // callers are downgraded to a near-zero-cost quick check (not rejected).
  let access: { userId: string | null; tier: string; quickCheck: boolean; spentThisMonthUsd?: number; monthlyCapUsd?: number };
  try {
    access = await resolveAccess(req);
  } catch (e: any) {
    if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
    // An unexpected failure resolving entitlement must NOT hand out a sweep. This
    // endpoint spends money per call, so it fails CLOSED — the opposite of
    // llm-generate, which fails open to protect a paying customer during an outage.
    return res.status(503).json({ error: 'Could not verify your plan. Try again shortly.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const domain: string = (body.domain || '').trim();
    const brand: string | undefined = body.brand?.trim() || undefined;
    let brandedQueries: string[] = (body.brandedQueries || []).filter(Boolean);
    let categoryQueries: string[] = (body.categoryQueries || []).filter(Boolean);
    const competitors: Competitor[] = (body.competitors || []).filter((c: any) => c?.name);
    // WO-AEO-REPORT-POLISH-001 G2: domains the owner confirmed are theirs (config memory).
    const ownedDomains: string[] = Array.isArray(body.ownedDomains) ? body.ownedDomains.map((d: unknown) => String(d || '').toLowerCase().replace(/^www\./, '').trim()).filter(Boolean) : [];
    const category: string = (body.category || '').trim(); // WO-INTEGRITY-002 A1: persisted for the pin/rebuild
    // WO-AEO-POSITION-AND-PANEL-006: which panel (v1.1 = series of record; v1.2 = + Grok) and which
    // country is named INSIDE each category question. Both are recorded on the stored summary.
    // Pricing decision 13 Oct 2026: the plan decides the panel. Day Pass runs four engines
    // (v1.1) whatever is asked; Pro and Business run five (v1.2) unless the caller asks for
    // v1.1 to compare against an older v1.1 series. Admin chooses freely.
    const tierPanel = (PLAN_PANEL as Record<string, PanelVersion>)[access.tier];
    const panelVersion: PanelVersion =
      access.tier === 'daypass' ? 'v1.1'
      : tierPanel ? (body.panel === 'v1.1' ? 'v1.1' : tierPanel)
      : body.panel === 'v1.2' ? 'v1.2' : 'v1.1';
    const location: string | null = typeof body.location === 'string' && body.location.trim() ? body.location.trim().slice(0, 60) : null;
    categoryQueries = categoryQueries.map((q: string) => withLocation(q, location));
    let runsPerQuery: number = Math.max(1, Math.min(5, body.runsPerQuery || 3));
    let persist: boolean = body.persist !== false;
    // Attribute persistence to the authenticated user (not a client-supplied id).
    const userId: string | undefined = access.userId || undefined;

    if (!domain) return res.status(400).json({ error: 'domain is required' });
    if (!brandedQueries.length && !categoryQueries.length) {
      return res.status(400).json({ error: 'at least one branded or category query is required' });
    }

    // Free quick check: Gemini-only, 1 branded + 1 category, N=1, no persist.
    if (access.quickCheck) {
      brandedQueries = brandedQueries.slice(0, 1);
      categoryQueries = categoryQueries.slice(0, 1);
      runsPerQuery = 1;
      persist = false;
    }

    // A v1.2 sweep without Grok would be a v1.1 sweep wearing the wrong label. Refuse it.
    if (panelVersion === 'v1.2' && !process.env.XAI_API_KEY) return res.status(400).json({ error: 'Panel v1.2 needs the Grok engine, which is not configured. Run panel v1.1.' });
    const configured = access.quickCheck ? configuredEngines() : panelEngines(panelVersion);
    const requested: Engine[] = access.quickCheck
      ? (['gemini'] as Engine[])
      : (body.engines?.length ? body.engines : configured).filter((e: Engine) => ALL_ENGINES.includes(e));
    const engines = requested.filter((e) => configured.includes(e));
    const skippedEngines = requested.filter((e) => !configured.includes(e));

    if (!engines.length) {
      return res.status(400).json({
        error: 'no configured engines to run',
        detail: 'Set ANTHROPIC_API_KEY / OPENAI_API_KEY / PERPLEXITY_API_KEY / GEMINI_API_KEY in the environment.',
        configured,
      });
    }

    // Size the sweep to fit maxDuration: TOTAL engine calls = engines × queries ×
    // runsPerQuery. Trim runs first (keep query breadth), then queries — so a big
    // set completes as a broad sample instead of 504-ing. Paid keeps its cost cap;
    // admin is bounded by time only (no monthly quota, but still finite).
    if (!access.quickCheck) {
      // WO-INTEGRITY-002 B1(b): single source of the reps/breadth rule (shared with the UI).
      const totalQueries = brandedQueries.length + categoryQueries.length;
      const plan = planSweep(totalQueries, engines.length, {
        admin: access.tier === 'admin',
        requestedReps: runsPerQuery,
        taskBudget: SWEEP_TASK_BUDGET,
      });
      runsPerQuery = plan.reps;
      brandedQueries = brandedQueries.slice(0, plan.queriesRun);
      const remaining = Math.max(0, plan.queriesRun - brandedQueries.length);
      categoryQueries = categoryQueries.slice(0, remaining);
    }

    // Pre-flight for PAID sweeps: a domain that doesn't resolve is almost always
    // a typo — reject BEFORE spending a sweep or counting quota ("No sweep used").
    if (!access.quickCheck) {
      const ok = await domainResolves(domain);
      if (!ok) return res.status(400).json({ error: `We couldn't reach "${domain}" — please check the spelling. No sweep was used.` });
    }

    // Build the full task matrix.
    const tasks: Task[] = [];
    for (const engine of engines) {
      for (const query of brandedQueries)
        for (let r = 0; r < runsPerQuery; r++) tasks.push({ engine, query, queryType: 'branded', runIndex: r });
      for (const query of categoryQueries)
        for (let r = 0; r < runsPerQuery; r++) tasks.push({ engine, query, queryType: 'category', runIndex: r });
    }

    const CONCURRENCY = Number(process.env.SWEEP_CONCURRENCY || 12);
    // Global sweep deadline: leave headroom under maxDuration (300s) so retries can
    // never push us into a 504. When the budget is gone, remaining failures are badged,
    // not retried (constraint: the badge is the fallback, never a hang).
    const deadline = Date.now() + Number(process.env.SWEEP_BUDGET_MS || 270_000);
    // Perplexity's low rate limit was the 429 source — cap its in-flight calls while the
    // other engines keep the global concurrency.
    // Grok is capped too: each in-flight Grok call reserves its worst case ($0.90), so a
    // dozen at once would hold more than the whole sweep ceiling.
    const engineLimiter = makeEngineLimiter({
      perplexity: Number(process.env.SWEEP_PERPLEXITY_CONCURRENCY || 2),
      grok: Number(process.env.SWEEP_GROK_CONCURRENCY || 4),
    });
    // Hard spend ceiling, in true provider dollars, enforced BEFORE each call: $1.50 on
    // v1.1, $6.00 on v1.2, never more than what is left of the plan's monthly allowance.
    // The reservation is taken once the engine has a free slot; near the ceiling a call
    // waits for in-flight calls to settle. A call that still cannot fit is never made; it is
    // recorded as an errored run (excluded from every score and badged), so a capped sweep
    // is visibly partial, never a fake zero.
    const capUsd = access.monthlyCapUsd != null
      ? effectiveSweepCapUsd(panelVersion, access.monthlyCapUsd, access.spentThisMonthUsd || 0)
      : sweepCapUsd(panelVersion);
    const guard = new CostGuard(capUsd);
    const askOne = async (t: (typeof tasks)[number]): Promise<SweepRunResult> => {
      const base: SweepRunResult = {
        engine: t.engine, query: t.query, queryType: t.queryType, runIndex: t.runIndex,
        transcript: '', sources: [], costUsd: 0,
      };
      let reservation: number | null = null;
      let booked = false;
      try {
        const answer = await engineLimiter(t.engine, async () => {
          reservation = await guard.reserveWhenAffordable(t.engine);
          if (reservation === null) return null;
          return callWithRetry(
            () => withTimeout(ENGINE_ADAPTERS[t.engine](t.query), SWEEP_CALL_TIMEOUT_MS, `${t.engine}:${t.queryType}`),
            deadline,
          );
        });
        if (answer === null || reservation === null) {
          return scoreRun({ ...base, errored: true, transcript: NOT_ASKED }, { domain, brand }, competitors);
        }
        // Mark cut-off answers so scoring excludes them: trust the engine's own
        // finish_reason (answer.truncated), and fall back to a text heuristic for
        // engines/paths that don't report it (WO-QA-003 A1).
        guard.settle(t.engine, reservation, answer.costUsd || 0); booked = true;
        const truncated = !!answer.truncated || isTruncatedText(answer.transcript);
        // Classify grounding: did the engine actually search, or answer from weights
        // (model-prior)? Model-prior runs are kept out of citation-win (WO-QA-003 A2).
        const grounding: SweepRunResult['grounding'] = answer.searchInvoked ? 'search-grounded' : 'model-prior';
        return scoreRun({ ...base, ...answer, truncated, grounding }, { domain, brand }, competitors);
      } catch (err: any) {
        // The call FAILED after bounded retries (429/5xx/timeout/missing key). Record an
        // ERRORED run — excluded from every score and badged, never counted as a real
        // "not cited" (WO-AEO-SWEEP-MEMORY-001).
        if (!booked && reservation !== null) guard.settle(t.engine, reservation, 0);
        return scoreRun(
          { ...base, errored: true, transcript: `[error: ${err?.message || err}]` },
          { domain, brand },
          competitors
        );
      }
    };
    const runs: SweepRunResult[] = await pool(tasks, CONCURRENCY, askOne);
    // Founder decision 15 Oct 2026: on a paid sweep an answer that failed (rate limit, timeout,
    // 5xx) is asked once more, after the rest of the sweep has finished and the engine has had a
    // breather, before it is excluded. Calls the spend ceiling declined are not retried, and
    // nothing starts when too little of the time budget is left to finish it.
    const failedIdx = runs.map((r, i) => (r.errored && r.transcript !== NOT_ASKED ? i : -1)).filter((i) => i >= 0);
    // WO-010 C: the alert fires on the FIRST failure, before the retry, so a partial outage is
    // visible even when the retry rescues every answer. Founder decision 14 Oct: one or more
    // failed answers emails once, then that engine is quiet for 24 hours.
    // Dec 28 2026: the alert is still sent for every first failure (so a partial outage is visible
    // even when the retry rescues every answer), but AFTER the retry, so it reports the outcome:
    // rescued answers are counted; only answers that failed again are excluded and badged.
    const firstErrors = new Map(failedIdx.map((i) => [i, (runs[i].transcript || '').slice(0, 200)]));
    let retried = false;
    if (failedIdx.length && deadline - Date.now() > SWEEP_CALL_TIMEOUT_MS + 5_000) {
      await sleep(Number(process.env.SWEEP_RETRY_BACKOFF_MS || 3000)); // back-off before the one retry
      const again = await pool(failedIdx, CONCURRENCY, (i) => askOne(tasks[i]));
      // A run that fails again says so in its stored transcript, so a saved view can say "after retry".
      failedIdx.forEach((i, k) => { runs[i] = again[k].errored && again[k].transcript !== NOT_ASKED ? { ...again[k], transcript: again[k].transcript.replace(/\]\s*$/, ` ${RETRIED_MARK}]`) } : again[k]; });
      retried = true;
    }
    const where = access.tier === 'shopify'
      ? ((req as any).__shopifyEntitlement?.devStore ? 'a test citation check on a Shopify development store' : 'a Shopify citation check')
      : access.tier === 'admin' ? 'an admin test Citation Sweep' : 'a customer Citation Sweep';
    for (const eng of [...new Set(failedIdx.map((i) => tasks[i].engine))]) {
      const engFailed = failedIdx.filter((i) => tasks[i].engine === eng);
      const engTotal = runs.filter((r) => r.engine === eng).length;
      const stillFailed = engFailed.filter((i) => runs[i].errored).length;
      await alertSweepEngineFail(eng, engFailed.length, engTotal, firstErrors.get(engFailed[0]) || '', Date.now(), retried ? { stillFailed, where } : { where });
    }

    const summary = aggregateSweep(runs, { domain, brand }, competitors);
    // WO-015: a separate question series (the differentiator questions) is never compared with the
    // main series; the Record and "Moving first" compare like with like.
    const series = body.series === 'differentiator' ? 'differentiator' : 'main';
    (summary as any).panel = { version: panelVersion, engines, location, series };
    if (guard.skipped) {
      console.warn(`[run-sweep] spend ceiling reached: ${guard.skipped} call(s) not made (ceiling $${capUsd.toFixed(2)}, tier ${access.tier})`);
      (summary as any).spendCeilingReached = { callsNotMade: guard.skipped };
    }

    // Flag engines whose runs ALL errored (dead/expired key, 401, missing config)
    // so a BROKEN engine is never reported as a real "0% retrievability". A run is
    // an error when the adapter threw and we stored the "[error: …]" sentinel
    // transcript. Surfaced as engine.errored + logged for alerting. This is the
    // "$0.000 cost / 0-of-6 masquerading as a real zero" case.
    for (const eng of summary.engines || []) {
      const engRuns = runs.filter((r) => r.engine === eng.engine);
      const erroredRuns = engRuns.filter((r) => /^\[error:/.test(r.transcript || ''));
      if (engRuns.length > 0 && erroredRuns.length === engRuns.length) {
        (eng as any).errored = true;
        (eng as any).status = 'unavailable'; // UI renders "Service unavailable", not 0%
        (eng as any).errorSample = (erroredRuns[0].transcript || '').slice(0, 200);
      }
    }

    // Cost obfuscation (founder ruling, Sep 7 2026). Provider token cost is
    // internal, and it changes with models and pricing. Every cost that leaves
    // this function — persisted to Supabase, returned in JSON, rendered in the
    // admin UI — is scaled by COST_SCALE, so no real provider price is stored or
    // transmitted anywhere. Applied ONCE, here, before persist and before the
    // response, so the saved number and the shown number are the same number.
    // Divide a displayed or stored figure by COST_SCALE for true dollars.
    // NOTE: sweeps stored before Sep 7 2026 hold TRUE cost — do not compare a
    // pre-Sep-7 row to a later one without scaling the older row by COST_SCALE.
    // Imported, not redeclared — a second copy of this constant is how the pre-run
    // estimate and the post-run actual ended up in different currencies.
    for (const r of runs) r.costUsd = (r.costUsd || 0) * COST_SCALE;
    summary.totalCostUsd *= COST_SCALE;
    for (const e of summary.engines) e.costUsd = (e.costUsd || 0) * COST_SCALE;

    let persisted = false;
    let sweepId: string | null = null;
    if (persist) {
      try {
        // WO-AEO-MOBILE-HISTORY-001: capture a compact point-in-time snapshot of the
        // client's own site (TruthRecord + content-depth audit) so a SAVED sweep can
        // recompute every point-in-time layer the as-run screen shows — fidelity/drift,
        // entity-linking collisions, content depth — with NO raw HTML stored. Best-effort:
        // a failed/slow fetch must never affect the sweep — it just omits the snapshot.
        const snapshot0 = await fetchSiteSnapshot(domain);
        // Nov 22 2026: the snapshot carries the site's own domain and category, so fidelity can tell
        // an answer about a namesake (another product with the same name) from one about you.
        const snapshot = snapshot0 ? { ...snapshot0, truth: withIdentity(snapshot0.truth, domain, category || null) } : snapshot0;
        // WO-004: accuracy-when-named counts travel with the stored summary so History can show them.
        const awn = snapshot ? accuracyWhenNamed(runs.filter((r) => r.queryType === 'branded'), snapshot.truth) : null;
        const storedSummary = awn ? { ...summary, accuracyWhenNamed: { accurate: awn.accurate, named: awn.named } } : summary;
        sweepId = await persistSweep({
          domain, brand, userId, summary: storedSummary, runs, fullResult: snapshot,
          // WO-INTEGRITY-002 A1: persist the entered config so the rebuild re-scores against it.
          category, competitors, brandedQueries, categoryQueries, ownedDomains,
        });
        persisted = !!sweepId;
      } catch {
        persisted = false; // never fail the sweep on a persistence error
      }
    }

    // Free quick check: a grounded, single-engine PROVISIONAL read + upgrade CTA.
    let provisional: { score: number; label: string; message: string } | null = null;
    let upgrade: string | null = null;
    if (access.quickCheck) {
      const g = summary.engines.find((e) => e.engine === 'gemini');
      const brandedCited = !!g && g.brandedCited > 0;
      const catCited = !!g && g.categoryCited > 0;
      const score = (brandedCited ? 60 : 20) + (catCited ? 30 : 0); // 20 / 50 / 80 / 90
      const label = score >= 80 ? 'Strong initial signal' : score >= 50 ? 'Retrievable — low citation win' : 'Weak initial signal';
      provisional = {
        score,
        label,
        message:
          `Initial results (Gemini only) suggest: ${brandedCited ? 'AI can retrieve your brand' : 'AI struggles to retrieve your brand'}` +
          `${catCited ? ', and already cites you for a category query.' : ', but does not yet cite you for category queries.'}` +
          ' This is a provisional read from a single engine on one query each.',
      };
      upgrade =
        'To run a complete sweep — Claude, ChatGPT, Perplexity and Gemini, multiple runs per query, competitor "cited instead" displacement, and full stored transcripts — start a Day Pass or subscribe.';
    }

    // Belt and braces on top of COST_SCALE: a customer gets no cost figure at
    // all, not even a scaled one. The UI hides every cost surface behind the
    // admin flag, but hiding in the DOM still ships the number in the JSON.
    const adminView = access.tier === 'admin';
    const outSummary = adminView
      ? summary
      : { ...summary, totalCostUsd: 0, engines: summary.engines.map((e) => ({ ...e, costUsd: 0 })) };
    const outRuns = adminView ? runs : runs.map((r) => ({ ...r, costUsd: 0 }));

    return res.status(200).json({
      domain,
      brand: brand || null,
      runsPerQuery,
      engines,
      skippedEngines,
      configured,
      tier: access.tier,
      quickCheck: access.quickCheck,
      provisional,
      upgrade,
      summary: outSummary,
      runs: outRuns, // full transcripts for drill-down
      persisted,
      sweepId, // WO-012 B8: the app runs Source coverage on it as soon as the sweep is back
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'sweep failed' });
  }
}

/** Persist a sweep + its runs to Supabase via REST (service role). Best-effort:
 *  returns false if the service key or tables are absent. */
async function persistSweep(input: {
  domain: string;
  brand?: string;
  userId?: string;
  summary: any;
  runs: SweepRunResult[];
  fullResult?: Record<string, unknown> | null;
  ownedDomains?: string[];
  category?: string;
  competitors?: Competitor[];
  brandedQueries?: string[];
  categoryQueries?: string[];
}): Promise<string | null> {
  const url = process.env.VITE_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  };

  // Base columns that exist regardless of migration state.
  const baseRow = {
    user_id: input.userId || null,
    domain: input.domain,
    brand: input.brand || null,
    summary: input.summary,
    total_cost_usd: input.summary.totalCostUsd,
    total_runs: input.summary.totalRuns,
  };
  const insertSweep = (body: Record<string, unknown>) =>
    fetch(`${url}/rest/v1/citation_sweeps`, { method: 'POST', headers, body: JSON.stringify(body) });

  // Additive columns from later migrations; each layer falls back so a missing migration
  // never loses core retention (WO-AEO-MOBILE-HISTORY-001 full_result; WO-INTEGRITY-002 config).
  const configCols = {
    category: input.category || null,
    competitors: input.competitors ?? null,
    branded_queries: input.brandedQueries ?? null,
    category_queries: input.categoryQueries ?? null,
    owned_domains: input.ownedDomains?.length ? input.ownedDomains : null,
    // WO-AEO-PRODUCT-FIXES-003 §4.2: the rules this summary was scored under.
    scoring_version: SCORING_VERSION,
  };
  let sweepRes = await insertSweep({ ...baseRow, full_result: input.fullResult ?? null, ...configCols });
  if (!sweepRes.ok) {
    // config columns (migration 20260903) absent → retry with just full_result …
    sweepRes = await insertSweep({ ...baseRow, full_result: input.fullResult ?? null });
    if (!sweepRes.ok && input.fullResult) sweepRes = await insertSweep(baseRow); // … then bare
  }
  if (!sweepRes.ok) return null;
  const [sweep] = await sweepRes.json();
  const sweepId = sweep?.id;
  if (!sweepId) return null;

  const rows = input.runs.map((r) => ({
    sweep_id: sweepId,
    engine: r.engine,
    query: r.query,
    query_type: r.queryType,
    run_index: r.runIndex,
    cited: !!r.cited,
    cited_competitors: r.citedCompetitors || [],
    sources: r.sources,
    transcript: r.transcript,
    cost_usd: r.costUsd,
    // WO-AEO-SWEEP-MEMORY-001: persist the measurement flags so a saved sweep re-derives
    // the SAME scores as the live run (errored via transcript sentinel; truncated +
    // grounding here). Errored runs are also flagged for clarity.
    truncated: r.truncated ?? false,
    grounding: r.grounding ?? null,
  }));
  const insertRows = (body: unknown) =>
    fetch(`${url}/rest/v1/sweep_results`, { method: 'POST', headers: { ...headers, Prefer: 'return=minimal' }, body: JSON.stringify(body) });
  // Fail-safe: try WITH the new flag columns; if the 20260902 run-flags migration isn't
  // applied yet, PostgREST 400s on the unknown keys — fall back to the base columns so
  // the runs (transcripts/citations) are never lost to migration timing. The saved-view
  // recompute then treats absent flags as not-truncated/grounded (back-compat).
  let rowsRes = await insertRows(rows);
  if (!rowsRes.ok) {
    const bare = rows.map(({ truncated, grounding, ...base }) => base);
    rowsRes = await insertRows(bare);
  }
  return rowsRes.ok ? String(sweepId) : null;
}

/** WO-AEO-MOBILE-HISTORY-001: fetch the client's own site once and extract the compact,
 *  point-in-time layers a SAVED sweep needs to reproduce the as-run screen + report —
 *  the TruthRecord (drives fidelity/drift + entity-linking collisions) and the
 *  content-depth audit. Best-effort and strictly bounded — mirrors the plain HTTP fetch
 *  in api/fetch-site (no headless browser). Any failure/timeout returns null; the sweep
 *  is unaffected and the saved view degrades to a labeled "not captured" note. */
async function fetchSiteSnapshot(
  domain: string,
): Promise<{ truth: TruthRecord; factDensity: FactDensityAudit } | null> {
  try {
    const raw = (domain || '').trim();
    if (!raw) return null;
    const base = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    let origin: string;
    try { origin = new URL(base).origin; } catch { return null; }

    const UA =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36';
    const get = async (u: string, ms: number): Promise<string | null> => {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), ms);
      try {
        const r = await fetch(u, {
          signal: ctrl.signal,
          headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
        });
        return r.ok ? await r.text() : null;
      } catch {
        return null;
      } finally {
        clearTimeout(t);
      }
    };

    const html = await get(base, 8000);
    if (!html) return null;
    // WO-010 A: the pricing page too, so a quoted price can be checked against what the site
    // publishes. A site without /pricing simply has no price check.
    const [llmsTxt, pricingHtml] = await Promise.all([get(`${origin}/llms.txt`, 4000), get(`${origin}/pricing`, 4000)]);
    const truth = withSiteRecord(extractTruthRecord(html, llmsTxt, pricingHtml), domain, new Date()) as TruthRecord;
    return { truth, factDensity: auditFactDensity(html) };
  } catch {
    return null;
  }
}
