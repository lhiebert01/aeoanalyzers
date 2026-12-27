/**
 * Server-side protection for the AEO Analyzers contact form
 * (WO-PORTFOLIO-CONTACT-FORMS-001). Same implementation as SanctumShield's lib/contact/guard.ts.
 *
 * Order: size, honeypot, validation, rate limit, Turnstile, labels, source line.
 * Nothing here logs a name, email address or message, and no IP address leaves this file:
 * only a salted hash is used, as a rate-limit key that expires within the hour.
 */
import {
  validate,
  isHoneypotFilled,
  verifyTurnstile,
  classify,
  prefixSubject,
  buildSourceLine,
  hashVisitor,
  RATE_LIMIT,
  LIMITS,
  type CleanContact,
} from "./contact-core.js";

// AEO Analyzers publishes no support email address, so the held message points to a later retry.
export const HELD_MESSAGE =
  "Thank you for writing. We have received several messages from you in the last hour, so we are holding this one. Please try again in an hour.";
export const SITE_HOSTNAMES = ["aeoanalyzers.com"];
export const HONEYPOT_FIELD = "website";
export const MAX_BODY_BYTES = 20_000;

export type GuardStore = {
  /** Returns the visit count for this key in the current window, or throws if the store is down. */
  hit(key: string, windowSeconds: number): Promise<number>;
};

export type GuardDeps = {
  store: GuardStore | null;
  fetchImpl?: typeof fetch;
  secret?: string;
  salt?: string;
  log?: (msg: string) => void;
};

export type GuardInput = {
  body: Record<string, unknown>;
  ip: string;
  /** Free text used as the message (the forms call it "notes"). */
  messageField?: string;
  /** Structured forms (connector, pledge) keep the free text optional. */
  messageRequired?: boolean;
};

export type GuardOutcome =
  | { kind: "reject"; status: number; payload: Record<string, unknown> }
  | { kind: "silent" } // honeypot: answer as if sent, send nothing
  | {
      kind: "send";
      value: CleanContact;
      flags: { unverified: boolean; solicitation: boolean; checkSender: boolean };
      sourceLine: string;
      subject: (base: string) => string;
    };

function str(v: unknown, max = 2048): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

export async function guardSubmission(input: GuardInput, deps: GuardDeps): Promise<GuardOutcome> {
  const log = deps.log ?? ((m: string) => console.log(m));
  const b = input.body;

  if (isHoneypotFilled(b[HONEYPOT_FIELD])) {
    log("[contact] honeypot");
    return { kind: "silent" };
  }

  const messageField = input.messageField ?? "message";
  const v = validate({ name: b.name, email: b.email, company: b.company, message: b[messageField] });
  const errors = { ...v.errors };
  // Optional free text: only the upper length limit applies.
  if (input.messageRequired === false && v.value.message.length <= LIMITS.messageMax) delete errors.message;
  if (Object.keys(errors).length) {
    return {
      kind: "reject",
      status: 400,
      payload: { error: Object.values(errors).join(" "), errors },
    };
  }

  const key = "contact_rate:" + (await hashVisitor(input.ip, deps.salt || "aeo-contact"));
  if (deps.store) {
    try {
      const n = await deps.store.hit(key, RATE_LIMIT.windowSeconds);
      if (n > RATE_LIMIT.max) {
        log("[contact] rate limited");
        return { kind: "reject", status: 429, payload: { error: HELD_MESSAGE, code: "rate_limited" } };
      }
    } catch {
      // Losing an inquiry is worse than one extra email: deliver and log.
      log("[contact] rate-limit store unavailable; delivering");
    }
  } else {
    log("[contact] rate-limit store not configured; delivering");
  }

  const t = await verifyTurnstile(b.turnstileToken, deps.secret, input.ip || null, deps.fetchImpl ?? fetch, {
    expectedHostnames: SITE_HOSTNAMES,
  });
  if (t === "invalid") {
    log("[contact] turnstile invalid");
    return {
      kind: "reject",
      status: 403,
      payload: {
        error: "Please complete the check above the button and try again. If it does not load, reload the page.",
        code: "turnstile",
      },
    };
  }
  if (t === "unreachable") log("[contact] turnstile unreachable or not configured; labelled [Unverified]");

  const c = classify(v.value);
  const flags = { unverified: t === "unreachable", solicitation: c.solicitation, checkSender: c.checkSender };
  const sourceLine = buildSourceLine({ referrer: str(b.referrer), landing: str(b.landing), url: str(b.page) });
  return { kind: "send", value: v.value, flags, sourceLine, subject: (base) => prefixSubject(base, flags) };
}

/** Supabase store: public.contact_rate_hit (service role only). Returns 1 when allowed, max+1 when held. */
export function supabaseStore(url: string | undefined, serviceKey: string | undefined, fetchImpl: typeof fetch = fetch): GuardStore | null {
  if (!url || !serviceKey) return null;
  return {
    async hit(key, windowSeconds) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 4000);
      try {
        const r = await fetchImpl(`${url}/rest/v1/rpc/contact_rate_hit`, {
          method: "POST",
          headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ p_key: key, p_max: RATE_LIMIT.max, p_window_seconds: windowSeconds }),
          signal: ctrl.signal,
        });
        if (!r.ok) throw new Error("rate store " + r.status);
        const allowed = await r.json();
        if (typeof allowed !== "boolean") throw new Error("rate store shape");
        return allowed ? 1 : RATE_LIMIT.max + 1;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

export function clientIp(headers: Record<string, string | string[] | undefined>): string {
  const xf = headers["x-forwarded-for"];
  const first = (Array.isArray(xf) ? xf[0] : xf || "").split(",")[0].trim();
  const real = headers["x-real-ip"];
  return first || (Array.isArray(real) ? real[0] : real) || "";
}

export function labelsForLog(flags: { unverified: boolean; solicitation: boolean; checkSender: boolean }): string {
  const l = [flags.unverified && "unverified", flags.solicitation && "solicitation", flags.checkSender && "check-sender"].filter(Boolean);
  return l.length ? l.join(",") : "none";
}
