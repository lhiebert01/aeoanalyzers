// Server-side LLM generation with provider fallback (Gemini → OpenAI → Anthropic).
//
// WHY THIS EXISTS: the analysis logic in src/services/geminiService.ts used to
// call the Gemini SDK DIRECTLY FROM THE BROWSER using a VITE_-inlined key. That
// shipped the key in the client bundle — the exact vector that got the sibling
// GCP project suspended (a harvested Gemini key). This route moves the only
// key-bearing call server-side (keys live in server-only env vars, never in the
// bundle) AND adds resilience: if Gemini is unconfigured/suspended/rate-limited,
// the request falls back to OpenAI, then Anthropic, so the app is never left
// "high and dry" by one provider going down.
//
// Contract: POST { prompt: string, schema: object } -> { text, provider, model }.
// `schema` is the Gemini-style responseSchema the client already builds; the
// Gemini path uses it verbatim, and the OpenAI/Anthropic paths rely on the
// prompt (which fully describes the JSON shape) + JSON-only output. The client's
// tolerant safeJsonParse() handles minor formatting differences between providers.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { GoogleGenAI } from '@google/genai';
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { isPaidRequest, analysesUsedIfCapped, incrementUsageCount } from './_lib/entitlement.js';
import { isSiteAnalysisSchema, freeLimitReached } from '../src/lib/usageCount.js';
import { analysesAllowance, analysesLimitMessage, allowanceWindowStart } from '../src/lib/sweepCaps.js';
import { redactFixFields, markGated } from '../src/lib/fixGating.js';
import { LLM_GEMINI_MODELS } from './_lib/ai-models.js';
import { looksLikeShopifyToken, requireSession, getShop, countSince, db, ShopifyHttpError } from './_lib/shopify.js';
import { checkAllowance, SHOP_PLANS, TRIAL_RULES, type ShopStanding, type ShopPlan } from '../src/lib/shopifyPlans.js';

// Gemini models in priority order — single source in ./_lib/ai-models.ts.
const GEMINI_MODELS = LLM_GEMINI_MODELS;
// Reuse the sweep's already-validated model env vars when present, so this route
// uses model IDs known to work on this account.
const OPENAI_MODEL = process.env.LLM_OPENAI_MODEL || process.env.SWEEP_OPENAI_MODEL || 'gpt-4o';
const ANTHROPIC_MODEL = process.env.LLM_ANTHROPIC_MODEL || process.env.SWEEP_CLAUDE_MODEL || 'claude-sonnet-5';
const MAX_OUTPUT_TOKENS = 32768;

// A Gemini per-model failure is retryable (try the next model / next provider)
// on capacity/rate errors. But auth/quota/suspension errors ALSO must fall
// through to the next PROVIDER (that is the whole point of this route), so at the
// provider level we fall through on ANY Gemini failure, not just capacity ones.
async function tryGemini(prompt: string, schema: any): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const ai = new GoogleGenAI({ apiKey });
  let lastErr: any;
  for (const model of GEMINI_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: schema,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
        },
      });
      if (response.text) {
        console.log(`[llm-generate] served by Gemini ${model}`);
        return response.text;
      }
    } catch (err: any) {
      lastErr = err;
      const status = err?.status || err?.code || err?.httpStatusCode;
      // Capacity/rate → try the next Gemini model. Any other error (auth, quota,
      // suspended key, bad request) → stop trying Gemini and let the caller fall
      // through to the next provider.
      const capacity =
        status === 503 || status === 429 || status === 'UNAVAILABLE' ||
        /503|429|high demand|quota|exhausted|RESOURCE_EXHAUSTED/i.test(err?.message || '');
      if (capacity) continue;
      break;
    }
  }
  console.warn('[llm-generate] Gemini unavailable:', lastErr?.message || 'no output');
  return null;
}

async function tryOpenAI(prompt: string): Promise<string | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  const client = new OpenAI({ apiKey });
  // Retry once on a transient 5xx/429 — OpenAI intermittently returns a 500
  // "server had an error" that succeeds on a second attempt.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await client.chat.completions.create({
        model: OPENAI_MODEL,
        max_tokens: 8192,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'You are a JSON API. Respond with a single valid JSON object only — no markdown fences, no prose. Follow every field and rule described in the user message exactly.' },
          { role: 'user', content: prompt },
        ],
      });
      const text = resp.choices?.[0]?.message?.content;
      if (text) {
        console.log(`[llm-generate] served by OpenAI ${OPENAI_MODEL}`);
        return text;
      }
      return null;
    } catch (err: any) {
      const status = err?.status || err?.statusCode;
      if (attempt === 0 && (status >= 500 || status === 429)) continue; // transient — retry once
      console.warn('[llm-generate] OpenAI fallback failed:', err?.message);
      return null;
    }
  }
  return null;
}

async function tryAnthropic(prompt: string): Promise<string | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  try {
    const client = new Anthropic({ apiKey });
    // NOTE: no assistant-message prefill — newer Claude models (claude-sonnet-5)
    // reject it ("does not support assistant message prefill"). The system prompt
    // asks for JSON-only, and the caller's tolerant safeJsonParse strips any stray
    // prose/fences, so a prefill isn't needed to get clean JSON.
    const resp: any = await client.messages.create({
      model: ANTHROPIC_MODEL,
      max_tokens: 16384,
      system: 'You are a JSON API. Respond with a single valid JSON object only — no markdown fences, no prose, no preamble. Start your response with "{". Follow every field and rule described in the user message exactly.',
      messages: [
        { role: 'user', content: prompt },
      ],
    });
    const body = (resp.content || [])
      .filter((b: any) => b.type === 'text')
      .map((b: any) => b.text)
      .join('');
    if (body) {
      console.log(`[llm-generate] served by Anthropic ${ANTHROPIC_MODEL}`);
      return body;
    }
  } catch (err: any) {
    console.warn('[llm-generate] Anthropic fallback failed:', err?.message);
  }
  return null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const prompt: string = body.prompt;
  const schema: any = body.schema;
  // WO-AEO-TIER-LEAK-007 §2.1. The sweep's setup calls come through this same
  // proxy, and the redaction below only knows the ANALYZER's fix fields — so a
  // drafted competitor set and a twelve-question buyer panel passed through it
  // whole. They are the expensive half of the product. `purpose` names the caller
  // so this route can refuse the sweep's calls outright for a non-paying user.
  const purpose: string = typeof body.purpose === 'string' ? body.purpose : '';
  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ error: 'prompt is required' });
  }

  // WO-AEO-SHOPIFY-001: a page audit from the Shopify app carries the store's App Bridge session
  // token, not a Supabase one. The store's plan caps audited pages per period (hard cap), and
  // the free trial gets the score and reasons without the paid fix fields.
  const bearer = String(req.headers['authorization'] || '').replace(/^Bearer\s+/, '');
  if (bearer && looksLikeShopifyToken(bearer)) return shopifyAudit(req, res, prompt, schema, purpose);

  try {
    // Sweep setup is refused BEFORE generating, not redacted afterwards: a free
    // caller must not cost us the inference either. Fails CLOSED — an
    // indeterminate entitlement gets no sweep config — because the free path here
    // is a refusal, so nobody legitimate is locked out of anything they paid for.
    if (purpose === 'sweep-config') {
      const gate = await isPaidRequest(req);
      if (!gate.paid) {
        return res.status(402).json({
          error: 'A Citation Sweep is a paid feature. Start a Day Pass or a plan to run one.',
        });
      }
    }

    // Resolve entitlement in parallel with generation (no added latency).
    const entP = isPaidRequest(req);

    // Analyses are capped per account by tier: free 3 ever, Day Pass 25 in its 24 hours,
    // Pro 100 and Business 200 a month (founder decisions 14 Oct 2026). Checked BEFORE
    // generating so a capped account costs nothing. Admin is exempt.
    if (purpose !== 'sweep-config') {
      const ent0 = await entP;
      if (ent0.userId && !ent0.admin) {
        // Free accounts are capped on users.usage_count, which only this server writes
        // (founder ruling, Nov 21 2026); every tier is also capped on saved analyses in its window.
        if (freeLimitReached(ent0.tier, ent0.usageCount, analysesAllowance('free'))) {
          return res.status(429).json({ error: analysesLimitMessage('free') });
        }
        const used = await analysesUsedIfCapped(ent0.userId, analysesAllowance(ent0.tier), allowanceWindowStart(ent0.tier, ent0.passUntil));
        if (used !== null) {
          return res.status(429).json({ error: analysesLimitMessage(ent0.tier) });
        }
      }
    }

    // Provider order: Gemini (cheapest, resumes automatically when GCP is
    // restored) → OpenAI → Anthropic. Each returns null when its key is missing
    // or it fails, so the chain degrades cleanly to whatever is configured.
    let text = await tryGemini(prompt, schema);
    let provider = 'gemini';
    if (!text) { text = await tryOpenAI(prompt); provider = 'openai'; }
    if (!text) { text = await tryAnthropic(prompt); provider = 'anthropic'; }

    if (!text) {
      return res.status(503).json({
        error: 'No LLM provider is available. Set GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY.',
      });
    }

    const ent = await entP;

    // REQUIRE SIGN-IN: an anonymous caller cannot use the analysis proxy — guests
    // get the "sign in for your complimentary AEO score" prompt in the UI, and this
    // closes the open-proxy abuse vector server-side. Only block when we've
    // CONCLUSIVELY resolved an anonymous, non-admin caller (fail-open on an
    // indeterminate result so a signed-in user is never locked out during an outage).
    if (ent.determined && !ent.userId && !ent.paid) {
      return res.status(401).json({ error: 'Sign in for your complimentary AEO score.' });
    }

    // PAYWALL (server-side): strip the paid "fix" fields for non-entitled callers
    // so a free user cannot read them from the network response — a UI blur is not
    // a control. Paid callers (verified Supabase JWT, same as run-sweep) get the
    // full object. Fail-open when entitlement is indeterminate so a paying
    // customer is never stripped during a transient Supabase outage.
    // markGated AFTER redaction, and unconditionally for a non-entitled caller:
    // the client reads this marker to skip the LOCAL schema generator, which runs
    // in the browser and would otherwise rebuild the paste-ready JSON-LD we just
    // stripped. "Something was removed" is the wrong condition for that; "this
    // caller is not entitled" is the right one.
    if (!ent.paid && ent.determined) text = markGated(redactFixFields(text));

    // Count the analysis on the server: one per site scored (the call whose schema asks for a
    // score), for signed-in non-admin callers. The browser cannot write usage_count.
    if (purpose !== 'sweep-config' && ent.userId && !ent.admin && isSiteAnalysisSchema(schema)) {
      await incrementUsageCount(ent.userId);
    }

    return res.status(200).json({ text, provider });
  } catch (err: any) {
    console.error('[llm-generate] fatal:', err?.message);
    return res.status(500).json({ error: 'LLM generation failed', detail: err?.message });
  }
}

async function generate(prompt: string, schema: any): Promise<string | null> {
  return (await tryGemini(prompt, schema)) || (await tryOpenAI(prompt)) || (await tryAnthropic(prompt));
}

async function shopifyAudit(req: VercelRequest, res: VercelResponse, prompt: string, schema: any, purpose: string) {
  let reserved: string | null = null;
  try {
    const { shop } = requireSession(req.headers);
    const row = await getShop(shop);
    if (!row || row.uninstalled_at) throw new ShopifyHttpError(401, 'Open the app from your Shopify admin first.');
    if (purpose === 'sweep-config') return res.status(400).json({ error: 'Not available here.' });
    const plan = (row.plan || 'none') as ShopPlan;
    const st: ShopStanding = { plan, inTrial: !!row.in_trial, trialEndsAt: null, rules: row.in_trial ? TRIAL_RULES : SHOP_PLANS[plan], test: false };
    const since = row.period_start ? new Date(row.period_start) : new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
    if (isSiteAnalysisSchema(schema)) {
      const used = await countSince(shop, 'page_audit', since);
      const allow = checkAllowance(st, 'page_audit', used);
      if (!allow.allowed) return res.status(429).json({ error: allow.reason });
      // Count the page before generating, so parallel audits cannot pass the cap together.
      const [u] = await db('shopify_usage', { method: 'POST', prefer: 'return=representation', body: { shop, kind: 'page_audit', ref: String(req.headers['x-aeo-page'] || '').slice(0, 500) || null } });
      reserved = u?.id || null;
      if (await countSince(shop, 'page_audit', since) > st.rules.pagesPerPeriod) {
        await db(`shopify_usage?id=eq.${reserved}`, { method: 'DELETE', prefer: 'return=minimal' });
        return res.status(429).json({ error: checkAllowance(st, 'page_audit', st.rules.pagesPerPeriod).reason });
      }
    } else {
      // The second half of one page audit: allowed only right after a counted page.
      const recent = await countSince(shop, 'page_audit', new Date(Date.now() - 10 * 60_000));
      if (!recent || plan === 'none') return res.status(429).json({ error: 'Start the audit from the app.' });
    }
    let text = await generate(prompt, schema);
    if (!text) {
      if (reserved) await db(`shopify_usage?id=eq.${reserved}`, { method: 'DELETE', prefer: 'return=minimal' });
      return res.status(503).json({ error: 'The analysis service is busy. Nothing was counted. Please try again in a few minutes.' });
    }
    if (st.inTrial) text = markGated(redactFixFields(text)); // the trial is the audit only
    return res.status(200).json({ text, provider: 'shopify' });
  } catch (e: any) {
    if (reserved) await db(`shopify_usage?id=eq.${reserved}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => null);
    if (e instanceof ShopifyHttpError) {
      if (e.status === 401) res.setHeader('X-Shopify-Retry-Invalid-Session-Request', '1');
      return res.status(e.status).json({ error: e.message });
    }
    console.error('[llm-generate] shopify audit failed:', e?.message);
    return res.status(500).json({ error: 'The audit failed. Nothing was counted.' });
  }
}
