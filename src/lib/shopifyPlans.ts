// WO-AEO-SHOPIFY-001 Part C: the Shopify-only plans. Import-free: the serverless routes, the
// embedded app and the tests all import this file.
//
// These plans exist only inside Shopify and are charged only through Shopify's own billing
// (Part F, rule 1). They do not change the plans or prices on aeoanalyzers.com.
//
//  - Seven-day free trial, given by Shopify on either plan: the audit only (the home page and the
//    top five product pages). No citation checks and no publishing until the paid period starts.
//  - Starter, 49 USD a month (from Dec 28 2026; was 29): 15 audited pages and 3 citation checks a month.
//  - Growth, 129 USD a month (from Dec 28 2026; was 79): 50 audited pages and 8 citation checks a month.
//  - Hard monthly caps on both: a page or check past the cap is refused before anything runs.

export type PaidShopPlan = 'starter' | 'growth';
export type ShopPlan = PaidShopPlan | 'none';

export interface PlanRules {
  label: string;
  priceUsd: number;
  pagesPerPeriod: number;
  checksPerPeriod: number;
  canPublish: boolean;
  /** The engine panel a citation check runs (see src/data/engines.json). */
  panel: 'v1.1' | 'v1.2' | null;
}

export const TRIAL_DAYS = 7;
/** The trial audits the home page and the top five product pages. */
export const TRIAL_PAGES = 6;

export const SHOP_PLANS: Record<ShopPlan, PlanRules> = {
  starter: { label: 'Starter', priceUsd: 49, pagesPerPeriod: 15, checksPerPeriod: 3, canPublish: true, panel: 'v1.2' },
  growth: { label: 'Growth', priceUsd: 129, pagesPerPeriod: 50, checksPerPeriod: 8, canPublish: true, panel: 'v1.2' },
  none: { label: 'No plan', priceUsd: 0, pagesPerPeriod: 0, checksPerPeriod: 0, canPublish: false, panel: null },
};

export const TRIAL_RULES: PlanRules = { label: 'Free trial', priceUsd: 0, pagesPerPeriod: TRIAL_PAGES, checksPerPeriod: 0, canPublish: false, panel: null };

/** The Shopify subscription name for each plan (Billing API). A managed-pricing plan named
 *  "Starter" or "Growth" is recognized too. */
export const SUBSCRIPTION_NAME: Record<PaidShopPlan, string> = {
  starter: 'AEO Analyzers Starter',
  growth: 'AEO Analyzers Growth',
};

export function planFromSubscriptionName(name: string | null | undefined): PaidShopPlan | null {
  const n = String(name || '').toLowerCase();
  if (/\bgrowth\b/.test(n)) return 'growth';
  if (/\bstarter\b/.test(n)) return 'starter';
  return null;
}

/** The fields of Shopify's AppSubscription this file reads. */
export interface SubscriptionInfo {
  name: string;
  status: string; // ACTIVE, PENDING, CANCELLED, DECLINED, EXPIRED, FROZEN
  trialDays?: number | null;
  createdAt?: string | null;
  test?: boolean | null;
}

export interface ShopStanding {
  plan: ShopPlan;
  inTrial: boolean;
  trialEndsAt: string | null;
  rules: PlanRules;
  test: boolean;
}

/** Where the store stands right now, from its active Shopify subscription. */
export function standing(subs: SubscriptionInfo[] | null | undefined, now = new Date()): ShopStanding {
  const sub = (subs || []).find((s) => String(s.status).toUpperCase() === 'ACTIVE' && planFromSubscriptionName(s.name));
  if (!sub) return { plan: 'none', inTrial: false, trialEndsAt: null, rules: SHOP_PLANS.none, test: false };
  const plan = planFromSubscriptionName(sub.name)!;
  const days = Number(sub.trialDays) || 0;
  const ends = days && sub.createdAt ? new Date(new Date(sub.createdAt).getTime() + days * 86_400_000) : null;
  const inTrial = !!ends && now < ends;
  return { plan, inTrial, trialEndsAt: ends ? ends.toISOString() : null, rules: inTrial ? TRIAL_RULES : SHOP_PLANS[plan], test: !!sub.test };
}

/** Where the count starts: the trial counts from its first day; a paid period counts from the 1st
 *  of the calendar month (UTC), the same window the web plans use, or from the end of the trial
 *  when that is later, so trial audits never use up the first paid month. */
export function periodStart(s: ShopStanding, subscriptionCreatedAt: string | null | undefined, now = new Date()): Date {
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  if (s.inTrial && subscriptionCreatedAt) return new Date(subscriptionCreatedAt);
  if (s.trialEndsAt && new Date(s.trialEndsAt) > month) return new Date(s.trialEndsAt);
  return month;
}

/** allowed, with what is left; or refused, with the reason the owner sees. */
export interface Allowance { allowed: boolean; left?: number; reason?: string }

/** The hard cap. `want` is how many units this request would use. */
export function checkAllowance(s: ShopStanding, kind: 'page_audit' | 'citation_check' | 'publish', used = 0, want = 1): Allowance {
  if (s.plan === 'none') return { allowed: false, reason: 'Choose Starter or Growth to begin. Both start with a seven-day free trial.' };
  if (kind === 'publish') {
    return s.rules.canPublish ? { allowed: true, left: Infinity } : { allowed: false, reason: 'Publishing fixes starts when your paid plan begins. The free trial covers the audit.' };
  }
  if (kind === 'citation_check' && s.inTrial) return { allowed: false, reason: 'Citation checks start when your paid plan begins. The free trial covers the audit.' };
  const cap = kind === 'page_audit' ? s.rules.pagesPerPeriod : s.rules.checksPerPeriod;
  if (used + want > cap) {
    return {
      allowed: false,
      reason: kind === 'page_audit'
        ? `This would pass the ${cap} audited pages ${s.inTrial ? 'in your free trial' : 'in your plan this month'}. Nothing was run.`
        : `You have used this month's ${cap} citation checks. Nothing was run. The count resets on the 1st.`,
    };
  }
  return { allowed: true, left: cap - used - want };
}
