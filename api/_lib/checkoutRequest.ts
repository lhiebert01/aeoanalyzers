// FLAG 14 (founder ruling, Dec 25 2026): the checkout endpoint rejects empty or malformed requests
// before it touches Stripe. Before this, an empty POST opened a real live Checkout session.
// Pure and import-free so it can be tested directly.

export const CHECKOUT_PLANS = ['report', 'pro', 'business'] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

export type CheckoutCheck = { ok: true } | { ok: false; error: string };

/** Validates the body for the checkout branch (no action) and the portal branch (action: 'portal').
 *  The signed audit branch is checked separately by its own HMAC. */
export function checkCheckoutRequest(body: unknown): CheckoutCheck {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Invalid request.' };
  const b = body as Record<string, unknown>;
  const email = typeof b.email === 'string' ? b.email.trim() : '';
  const userId = typeof b.userId === 'string' ? b.userId.trim() : '';
  if (!email || email.length > 254 || !EMAIL.test(email)) return { ok: false, error: 'Invalid request: email.' };
  if (!UUID.test(userId)) return { ok: false, error: 'Invalid request: user.' };
  if (b.action === 'portal') return { ok: true };
  if (b.action !== undefined) return { ok: false, error: 'Invalid request: action.' };
  if (typeof b.planId !== 'string' || !(CHECKOUT_PLANS as readonly string[]).includes(b.planId)) return { ok: false, error: 'Invalid request: plan.' };
  if (b.promoCode !== undefined && b.promoCode !== null && typeof b.promoCode !== 'string') return { ok: false, error: 'Invalid request: promo code.' };
  return { ok: true };
}
