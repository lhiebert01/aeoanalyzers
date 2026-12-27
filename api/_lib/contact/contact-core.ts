// Shared contact-form core. WO-PORTFOLIO-CONTACT-FORMS-001.
// No dependencies. Runs in Node 18+, Vercel Edge, Cloudflare Workers and Pages Functions.
// Copy this file and solicitation-rules.ts into each app. Do not import across repos.
//
// Privacy: nothing here logs message contents or puts IP addresses anywhere.
// hashVisitor() turns an IP into a salted hash for rate limiting only.

import {
  SOLICITATION_RULES,
  SOLICITATION_THRESHOLD,
  COMPANY_SENTENCE_RULE,
  PUBLICATIONS,
  STRICT_SUFFIXES,
  LOOKALIKE_DOMAIN_TOKENS,
} from './solicitation-rules.js';

export const FORM_NOTE =
  'We welcome customer questions, partnerships, editorial interviews, podcasts and speaking invitations. We do not purchase placements, guest posts, backlinks or sponsored features.';

export const LIMITS = {
  nameMin: 2,
  nameMax: 100,
  emailMax: 254,
  companyMax: 200,
  messageMin: 20,
  messageMax: 5000,
};

export const HELP = {
  nameRequired: 'Please enter your name.',
  nameShort: 'Please enter your full name (at least 2 characters).',
  nameLong: 'Please keep your name under 100 characters.',
  emailRequired: 'Please enter your email address so we can reply.',
  emailInvalid: 'Please enter a valid email address, like name@example.com.',
  companyLong: 'Please keep the company name under 200 characters.',
  messageRequired: 'Please write a message.',
  messageShort: 'Please tell us a little more (at least 20 characters).',
  messageLong: 'Please keep your message under 5,000 characters.',
};

export type ContactInput = {
  name?: unknown;
  email?: unknown;
  company?: unknown;
  message?: unknown;
};

export type CleanContact = { name: string; email: string; company: string; message: string };

export type ValidationResult =
  | { ok: true; value: CleanContact; errors: Record<string, string> }
  | { ok: false; value: CleanContact; errors: Record<string, string> };

// Strip control characters (keeps newlines and tabs in the message only).
function clean(v: unknown, multiline: boolean): string {
  if (typeof v !== 'string') return '';
  const s = multiline
    ? v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    : v.replace(/[\u0000-\u001f\u007f]/g, ' ');
  return s.trim();
}

// Practical email check: one @, a dot in the domain, a 2+ letter ending, no spaces.
const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[a-z]{2,}$/i;

export function validate(input: ContactInput): ValidationResult {
  const value: CleanContact = {
    name: clean(input.name, false),
    email: clean(input.email, false).toLowerCase(),
    company: clean(input.company, false),
    message: clean(input.message, true),
  };
  const errors: Record<string, string> = {};

  if (!value.name) errors.name = HELP.nameRequired;
  else if (value.name.length < LIMITS.nameMin) errors.name = HELP.nameShort;
  else if (value.name.length > LIMITS.nameMax) errors.name = HELP.nameLong;

  if (!value.email) errors.email = HELP.emailRequired;
  else if (value.email.length > LIMITS.emailMax || !EMAIL_RE.test(value.email)) errors.email = HELP.emailInvalid;

  if (value.company.length > LIMITS.companyMax) errors.company = HELP.companyLong;

  if (!value.message) errors.message = HELP.messageRequired;
  else if (value.message.length < LIMITS.messageMin) errors.message = HELP.messageShort;
  else if (value.message.length > LIMITS.messageMax) errors.message = HELP.messageLong;

  return Object.keys(errors).length ? { ok: false, value, errors } : { ok: true, value, errors };
}

// The honeypot field is any string the form hides from people. Filled means a bot.
export function isHoneypotFilled(v: unknown): boolean {
  return typeof v === 'string' && v.trim().length > 0;
}

export type TurnstileResult = 'valid' | 'invalid' | 'unreachable';

export const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

// Verify a Turnstile token on the server.
//   'valid'       the token is good: send normally.
//   'invalid'     missing, expired, reused or forged: refuse, send nothing.
//   'unreachable' Cloudflare could not be asked (network error, timeout, 5xx,
//                 internal-error) or no secret is configured: accept and label
//                 "[Unverified]" so an outage never loses an inquiry. Log it.
export async function verifyTurnstile(
  token: unknown,
  secret: string | undefined,
  ip?: string | null,
  fetchImpl: typeof fetch = fetch,
  opts: { timeoutMs?: number; expectedHostnames?: string[] } = {},
): Promise<TurnstileResult> {
  if (!secret) return 'unreachable';
  if (typeof token !== 'string' || !token.trim() || token.length > 2048) return 'invalid';
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set('remoteip', ip);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 5000);
  try {
    const res = await fetchImpl(SITEVERIFY_URL, { method: 'POST', body, signal: ctrl.signal });
    if (res.status >= 500) return 'unreachable';
    const data = (await res.json().catch(() => null)) as
      | { success?: boolean; hostname?: string; 'error-codes'?: string[] }
      | null;
    if (!data) return 'unreachable';
    if (data.success === true) {
      if (opts.expectedHostnames?.length && data.hostname) {
        const h = data.hostname.toLowerCase();
        const ok = opts.expectedHostnames.some((e) => h === e || h.endsWith('.' + e));
        if (!ok) return 'invalid';
      }
      return 'valid';
    }
    const codes = data['error-codes'] ?? [];
    if (codes.includes('internal-error')) return 'unreachable';
    return 'invalid';
  } catch {
    return 'unreachable';
  } finally {
    clearTimeout(timer);
  }
}

export type Classification = { solicitation: boolean; checkSender: boolean; signals: string[] };

const COMPILED = SOLICITATION_RULES.map((r) => ({ ...r, re: new RegExp(r.pattern, 'i') }));

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9.\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function emailDomain(email: string): string {
  const at = email.lastIndexOf('@');
  return at >= 0 ? email.slice(at + 1).toLowerCase().trim() : '';
}

function domainIsOwn(domain: string, own: string[]): boolean {
  return own.some((d) => domain === d || domain.endsWith('.' + d));
}

function companyNamesPublication(company: string): { name: string; domains: string[] } | null {
  const c = normalize(company);
  if (!c) return null;
  const padded = ' ' + c + ' ';
  for (const p of PUBLICATIONS) {
    for (const a of p.aliases) {
      const alias = normalize(a);
      if (p.strict) {
        if (c === alias) return p;
        for (const suf of STRICT_SUFFIXES) if (c === alias + ' ' + suf) return p;
      } else if (padded.includes(' ' + alias + ' ')) {
        return p;
      }
    }
  }
  return null;
}

export function classify(input: { name?: string; email?: string; company?: string; message?: string }): Classification {
  const name = input.name ?? '';
  const company = input.company ?? '';
  const message = input.message ?? '';
  const email = (input.email ?? '').toLowerCase();
  const text = [name, company, message].join('\n');

  const signals: string[] = [];
  let score = 0;
  for (const r of COMPILED) {
    if (r.re.test(text)) {
      signals.push(r.id);
      score += r.weight;
    }
  }
  const words = company.trim() ? company.trim().split(/\s+/).length : 0;
  if (company.length >= COMPANY_SENTENCE_RULE.minChars || words >= COMPANY_SENTENCE_RULE.minWords) {
    signals.push(COMPANY_SENTENCE_RULE.id);
    score += COMPANY_SENTENCE_RULE.weight;
  }

  const domain = emailDomain(email);
  let checkSender = false;
  const pub = companyNamesPublication(company);
  if (pub && domain && !domainIsOwn(domain, pub.domains)) {
    checkSender = true;
    signals.push('check_sender_company');
  }
  if (!checkSender && domain) {
    const labels = domain.split('.');
    for (const t of LOOKALIKE_DOMAIN_TOKENS) {
      const own = PUBLICATIONS.find((p) => p.name === t.publication)?.domains ?? [];
      if (labels.some((l) => l === t.token || l.startsWith(t.token) || l.endsWith(t.token) || l.split('-').includes(t.token)) && !domainIsOwn(domain, own)) {
        checkSender = true;
        signals.push('check_sender_domain');
        break;
      }
    }
  }

  return { solicitation: score >= SOLICITATION_THRESHOLD, checkSender, signals };
}

// "[Unverified] [Solicitation] [Check sender]" in that order, or "" when none apply.
export function buildSubjectPrefix(flags: { unverified?: boolean; solicitation?: boolean; checkSender?: boolean }): string {
  const parts: string[] = [];
  if (flags.unverified) parts.push('[Unverified]');
  if (flags.solicitation) parts.push('[Solicitation]');
  if (flags.checkSender) parts.push('[Check sender]');
  return parts.join(' ');
}

// Safe for an email header: one line, no CR or LF, capped length.
export function headerSafe(s: string, max = 200): string {
  return s.replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

export function prefixSubject(subject: string, flags: { unverified?: boolean; solicitation?: boolean; checkSender?: boolean }): string {
  const p = buildSubjectPrefix(flags);
  return headerSafe(p ? p + ' ' + subject : subject);
}

const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
export const NOT_AVAILABLE = 'Not available';

function str(u: unknown): string {
  return typeof u === 'string' && u.length <= 2048 ? u.trim() : '';
}

// Parsed by hand (not with URL) so the JavaScript and Python versions agree exactly.
function splitPage(u: unknown): { path: string; tags: string[] } | null {
  const s = str(u);
  let rest = '';
  const abs = /^https?:\/\/[^\/?#]+/i.exec(s);
  if (abs) rest = s.slice(abs[0].length) || '/';
  else if (s.startsWith('/')) rest = s;
  else return null;
  const hashAt = rest.indexOf('#');
  const hash = hashAt >= 0 ? rest.slice(hashAt + 1) : '';
  const beforeHash = hashAt >= 0 ? rest.slice(0, hashAt) : rest;
  const qAt = beforeHash.indexOf('?');
  const rawPath = qAt >= 0 ? beforeHash.slice(0, qAt) : beforeHash;
  const query = qAt >= 0 ? beforeHash.slice(qAt + 1) : '';
  let path = rawPath.replace(/[^A-Za-z0-9\/._~-]/g, '').slice(0, 200) || '/';
  if (/^[A-Za-z0-9_-]{1,40}$/.test(hash)) path += '#' + hash;
  const tags: string[] = [];
  for (const k of UTM_KEYS) {
    for (const pair of query.split('&')) {
      const eq = pair.indexOf('=');
      if (eq < 0 || pair.slice(0, eq) !== k) continue;
      const v = pair.slice(eq + 1).replace(/[^A-Za-z0-9._~-]/g, '').slice(0, 100);
      if (v) tags.push(k + '=' + v);
      break;
    }
  }
  return { path, tags };
}

function referrerDomainOf(u: unknown): string {
  const m = /^https?:\/\/([^\/?#:@]+)(:\d+)?([\/?#]|$)/i.exec(str(u));
  if (!m) return '';
  const host = m[1].toLowerCase().replace(/^www\./, '');
  return /^[a-z0-9.-]{1,100}$/.test(host) ? host : '';
}

export type SourceInfo = { referrerDomain: string; landingPage: string; campaign: string };

// referrer: document.referrer as sent by the browser (only the domain is kept)
// landing:  the page the visitor first landed on, as a URL or a path (query used only for utm_*)
// url:      the page the form was submitted from (used when landing is missing)
export function buildSource(input: { referrer?: unknown; landing?: unknown; url?: unknown }): SourceInfo {
  const land = splitPage(input.landing);
  const page = splitPage(input.url);
  const landingPage = land ? land.path : page ? page.path : '';
  const tags = land && land.tags.length ? land.tags : page ? page.tags : [];
  return { referrerDomain: referrerDomainOf(input.referrer), landingPage, campaign: tags.join(', ') };
}

// Plain-text lines for the email body.
export function buildSourceLine(input: { referrer?: unknown; landing?: unknown; url?: unknown }): string {
  const s = buildSource(input);
  return [
    'Referring site: ' + (s.referrerDomain || NOT_AVAILABLE),
    'Landing page: ' + (s.landingPage || NOT_AVAILABLE),
    'Campaign tags: ' + (s.campaign || NOT_AVAILABLE),
  ].join('\n');
}

// Salted SHA-256 of the visitor IP, for rate-limit keys only. Never store the raw IP.
export async function hashVisitor(ip: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(salt + ':' + (ip || 'unknown'));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

export const RATE_LIMIT = { max: 5, windowSeconds: 3600 };

export function rateLimitMessage(supportEmail: string): string {
  return 'Thank you for writing. We have received several messages from you in the last hour, so we are holding this one. Please try again later, or email ' + supportEmail + ' directly.';
}
