// Sweep-engine failure alert (founder decisions, 14 Oct 2026). When any answer from an engine
// fails in a sweep (dead or expired key, exhausted prepaid balance, rate limit, outage), log ONE
// loud, greppable "[SWEEP-ENGINE-FAIL]" line and email the founder through Resend, the same sender
// as api/contact.ts. One email, then that engine is silent for 24 hours; tracked per engine, so a
// second engine failing is never masked by the first. State lives in the running instance, so a
// cold start can send again sooner. The email is best-effort: a Resend failure never fails a sweep.
// Env: RESEND_API_KEY (required to mail), CONTACT_FROM (verified sender), ALERT_TO (optional).

export const ENGINE_FAIL_QUIET_MS = 24 * 60 * 60 * 1000;
const SEND_TIMEOUT_MS = 4000;
const lastAlert = new Map<string, number>();

/** Test hook: forget the quiet periods. */
export function resetEngineFailAlerts(): void { lastAlert.clear(); }

/** What happened after the one retry, and where the sweep came from (Dec 28 2026). The alert is
 *  sent after the retry, so it reports the outcome: answers the retry rescued are counted, and only
 *  answers that failed again are excluded and shown under Not counted. */
export interface EngineFailOutcome {
  /** Answers still failed after the retry. Omitted when no retry ran (too little time left). */
  stillFailed?: number;
  /** Where the sweep came from, e.g. "a test citation check on a Shopify development store". */
  where?: string;
}

/** Returns true when an alert went out (log line written; email attempted if a key is set). */
export async function alertSweepEngineFail(engine: string, failed: number, total: number, sample: string, now = Date.now(), outcome: EngineFailOutcome = {}): Promise<boolean> {
  const last = lastAlert.get(engine);
  if (last !== undefined && now - last < ENGINE_FAIL_QUIET_MS) return false;
  lastAlert.set(engine, now);
  const retried = typeof outcome.stillFailed === 'number';
  const lost = retried ? outcome.stillFailed! : failed;
  const rescued = failed - lost;
  const all = lost >= total;
  const where = outcome.where || 'a customer Citation Sweep';
  console.error(
    `[SWEEP-ENGINE-FAIL] engine=${engine} — ${failed} of ${total} answers failed` +
      (retried ? `, ${rescued} recovered on retry, ${lost} still failed` : '') +
      `${all ? ' (reported as UNAVAILABLE, NOT a real 0%)' : lost ? ' (excluded from scores)' : ' (all counted)'}. Where: ${where}. Sample: ${sample}`,
  );

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) { console.error('[SWEEP-ENGINE-FAIL] no RESEND_API_KEY — alert logged, not emailed'); return true; }
  const from = process.env.CONTACT_FROM || 'AEOAnalyzers <forms@aeoanalyzers.com>';
  const to = process.env.ALERT_TO || 'lindsay.hiebert@gmail.com';
  const timeout = /timed out/i.test(sample);
  const outcomeLine = !retried
    ? `They were not asked again, so they are excluded from scores and shown under "Not counted".\n\n`
    : lost === 0
      ? `All ${failed} succeeded when asked once more, so every answer is counted. Nothing is excluded.\n\n`
      : `${rescued} succeeded when asked once more and are counted. ${lost} failed again: they are excluded from scores and shown under "Not counted".\n\n`;
  const subject = `[SWEEP-ENGINE-FAIL] ${engine}: ${failed} of ${total} answers failed` +
    (retried ? (lost === 0 ? ' (all recovered on retry)' : ` (${lost} still failed after retry)`) : '');
  const text =
    `${failed} of ${total} ${engine} answers failed on the first try in ${where}.\n` +
    (all
      ? `Every answer failed, so it shows "Service unavailable" for ${engine}; it is excluded from scores, not counted as 0%.\n\n`
      : outcomeLine) +
    (timeout
      ? `The error is a timeout: the engine was slow to answer. A key, balance or limit problem shows as a 401, 402, 403 or 429 error instead.\n\n`
      : `Check the ${engine} account: API key, prepaid balance / auto top-up, monthly spending limit, rate limits.\n\n`) +
    `Error sample:\n${sample}\n\n` +
    `No further ${engine} alerts for 24 hours.`;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, subject, text }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    if (!r.ok) console.error('[SWEEP-ENGINE-FAIL] alert email failed', r.status, await r.text().catch(() => ''));
  } catch (err: any) {
    console.error('[SWEEP-ENGINE-FAIL] alert email error', err?.message || err);
  }
  return true;
}
