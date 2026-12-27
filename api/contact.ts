// Contact form → founder's inbox, via Resend (same pattern as the sibling apps).
// Env: RESEND_API_KEY (required), CONTACT_FROM (verified branded sender), CONTACT_TO,
//      TURNSTILE_SECRET_KEY, RATE_LIMIT_SALT, VITE_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (rate limit).
// Submissions are not stored: they are delivered to the inbox and nothing else.
// Protection (WO-PORTFOLIO-CONTACT-FORMS-001): honeypot, server-side validation, 5 per hour
// per visitor (salted IP hash in Postgres), Cloudflare Turnstile verified on the server,
// "[Solicitation]" / "[Check sender]" labels and a source line. Message contents are never logged.
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { guardSubmission, supabaseStore, clientIp, labelsForLog, MAX_BODY_BYTES } from './_lib/contact/guard.js';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const line = (v: unknown, max = 80) => (typeof v === 'string' ? v.replace(/[\r\n]+/g, ' ').trim().slice(0, max) : '');

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  let body: Record<string, unknown>;
  try {
    const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
    if (raw.length > MAX_BODY_BYTES) return res.status(413).json({ error: 'That message is too long.' });
    const parsed = JSON.parse(raw || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('shape');
    body = parsed;
  } catch {
    return res.status(400).json({ error: 'Please try again.' });
  }
  // The old form's honeypot name stays recognised for any cached copy of the page.
  if (typeof body.company_website === 'string' && body.company_website.trim()) body.website = body.company_website;

  const outcome = await guardSubmission(
    { body, ip: clientIp(req.headers), messageField: 'message' },
    {
      store: supabaseStore(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY),
      secret: process.env.TURNSTILE_SECRET_KEY,
      salt: process.env.RATE_LIMIT_SALT,
    },
  );
  if (outcome.kind === 'silent') return res.status(200).json({ ok: true });
  if (outcome.kind === 'reject') return res.status(outcome.status).json(outcome.payload);

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'Contact is temporarily unavailable. Please try again shortly.' });
  }
  const from = process.env.CONTACT_FROM || 'AEOAnalyzers <forms@aeoanalyzers.com>';
  const to = process.env.CONTACT_TO || 'lindsay.hiebert@gmail.com';

  const { name, email, company, message } = outcome.value;
  const topic = line(body.topic);
  const subject = outcome.subject(`AEOAnalyzers contact: ${name}${company ? ' · ' + company : ''}`);
  const text = `New AEOAnalyzers contact${topic ? ` (${topic})` : ''}\n\nName: ${name}\nEmail: ${email}\nCompany: ${company || 'Not given'}\n\n${message}\n\n${outcome.sourceLine}`;
  const html = `<h2 style="margin:0 0 12px">New AEOAnalyzers contact${topic ? ` (${esc(topic)})` : ''}</h2>
<p style="margin:0 0 12px"><strong>Name:</strong> ${esc(name)}<br>
<strong>Email:</strong> ${esc(email)}<br>
<strong>Company:</strong> ${esc(company) || 'Not given'}</p>
<p style="white-space:pre-wrap;margin:0 0 12px">${esc(message)}</p>
<p style="white-space:pre-wrap;margin:0;color:#3f3f46;font-size:13px">${esc(outcome.sourceLine)}</p>`;

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, reply_to: email, subject, text, html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!r.ok) {
      console.error('[contact] resend failed', r.status);
      return res.status(502).json({ error: 'Could not send right now. Please try again shortly.' });
    }
    console.log(`[contact] sent labels=${labelsForLog(outcome.flags)}`);
    return res.status(200).json({ ok: true });
  } catch {
    console.error('[contact] send error');
    return res.status(500).json({ error: 'Could not send right now. Please try again shortly.' });
  }
}
