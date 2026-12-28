// WO-AEO-SHOPIFY-001: plain summary of a citation check, built only from its own counts and
// sources. No model writes it, so it can state nothing the check did not record. Import-free
// apart from the shared scoring rules, so the table, the labels and the summary never disagree.
import { foundByName, isModelPrior } from './citationSweep';
import { firstSources, isGoogleRedirect, sourceLabel } from './sourceDisplay';

export interface SummaryRun {
  engine: string; query: string; queryType: string; cited?: boolean; domainCited?: boolean; siteNotFound?: boolean;
  errored?: boolean; truncated?: boolean; grounding?: string; transcript: string; sources?: string[];
}

const NAMES: Record<string, string> = { openai: 'ChatGPT', claude: 'Claude', perplexity: 'Perplexity', gemini: 'Gemini', grok: 'Grok' };
const nameOf = (e: string) => NAMES[e] || e;
const failed = (r: SummaryRun) => r.errored === true || /^\s*\[error:/i.test(r.transcript || '');

function host(u: string): string | null {
  try {
    const h = new URL(u).hostname.replace(/^www\./, '').toLowerCase();
    return /(^|\.)vertexaisearch\.cloud\.google\.com$/.test(h) ? null : h; // a redirect host, not a source
  } catch { return null; }
}

/** Dec 28 2026 ruling: an answer to a by-name question that says the store cannot be found, is not
 *  real, or does not exist is "does not find your store", even when it then names a near match.
 *  "Uses the name" is kept for an answer that states what the store is and gets it wrong. */
export const STATES_NOT_FOUND = /(could ?n[\u2019']?t find|couldn.t find|could not find|unable to (?:find|locate|verify)|can(?:no|[\u2019']?)t find|no (?:specific |credible |real(?:-world)? |verifiable )?(?:information|results?|reviews?|record|listing|company|product|brand|business|retailer|shop|store|website)s?\b[^.]{0,80}?\b(?:appears?|surfaced|found|exists?|called|named|by that name)|(?:does not|doesn[\u2019']?t|did not|didn[\u2019']?t) (?:appear|seem|exist|show up)|(?:is|was) not (?:a |an )?(?:real|recognized|recognised|established|verifiable|known|registered|legitimate)|not (?:a |an )?(?:real|recognized|verifiable|established)[- ](?:world )?(?:company|brand|retailer|shop|store|business|product)|no (?:such|real) (?:company|brand|retailer|shop|store|business|product)|doesn[\u2019']?t have (?:any )?information|(?:do not|don[\u2019']?t) have (?:any )?(?:specific )?information|found no (?:credible|information|results?|record|evidence))/i;

/** One rule for the by-name labels and the summary line. */
export function byNameOutcome(r: SummaryRun): 'found' | 'not-found' | 'name-wrong' {
  if (foundByName(r)) return 'found';
  if (r.siteNotFound || STATES_NOT_FOUND.test(r.transcript || '')) return 'not-found';
  return r.cited ? 'name-wrong' : 'not-found';
}

const pl = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function list(xs: string[]): string {
  return xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

export interface CheckSummary {
  lines: string[];
  topSources: Array<{ host: string; answers: number }>;
}

export function summarizeCheck(runs: SummaryRun[], storeHost?: string): CheckSummary {
  const ok = runs.filter((r) => !failed(r) && !r.truncated);
  const branded = ok.filter((r) => r.queryType === 'branded');
  const buyer = ok.filter((r) => r.queryType !== 'branded' && !isModelPrior(r as any));
  const found = branded.filter((r) => foundByName(r));
  const nameOnly = branded.filter((r) => byNameOutcome(r) === 'name-wrong');
  const recommended = buyer.filter((r) => r.cited);
  const ownSite = ok.filter((r) => r.domainCited);
  const engines = (xs: SummaryRun[]) => [...new Set(xs.map((r) => nameOf(r.engine)))];

  const lines: string[] = [];
  lines.push(found.length
    ? `Asked about your store by name, ${list(engines(found))} found it and pointed to your site in ${found.length} of ${pl(branded.length, 'answer', 'answers')}.`
    : `Asked about your store by name, no engine pointed to your site in the ${pl(branded.length, 'answer', 'answers')} that could be measured.`);
  if (nameOnly.length) lines.push(`In ${nameOnly.length} of those answers, an engine used your store's name but described something else or pointed to another site. Open those answers below to read what each engine said.`);
  lines.push(recommended.length
    ? `For buyer questions, ${list(engines(recommended))} recommended your store in ${recommended.length} of ${pl(buyer.length, 'answer', 'answers')} that used a web search.`
    : `For buyer questions, no engine recommended your store in the ${pl(buyer.length, 'answer', 'answers')} that used a web search.`);
  lines.push(`Your own site was cited as a source in ${ownSite.length} of ${pl(ok.length, 'answer', 'answers')}.`);

  const nc = { failed: runs.filter(failed).length, cut: runs.filter((r) => !failed(r) && r.truncated).length, noSearch: runs.filter((r) => !failed(r) && !r.truncated && r.queryType !== 'branded' && isModelPrior(r as any)).length };
  const ncParts = [nc.failed ? pl(nc.failed, 'failed call', 'failed calls') : '', nc.noSearch ? `${pl(nc.noSearch, 'buyer answer', 'buyer answers')} given without a web search` : '', nc.cut ? `${pl(nc.cut, 'answer', 'answers')} cut off` : ''].filter(Boolean);
  if (ncParts.length) lines.push(`Not counted: ${list(ncParts)}.`);

  // Which sites the engines leaned on for buyer questions: counted once per answer.
  const tally = new Map<string, number>();
  const own = storeHost ? storeHost.replace(/^www\./, '').toLowerCase() : '';
  for (const r of buyer) {
    for (const h of new Set(firstSources(r.sources).shown.map(host).filter((x): x is string => !!x && x !== own))) tally.set(h, (tally.get(h) || 0) + 1);
  }
  const topSources = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([h, n]) => ({ host: h, answers: n }));
  return { lines, topSources };
}

/** The whole check as Markdown, for the Download button. Never carries a cost. */
export function checkMarkdown(store: string, when: string, runsPerQuery: number, runs: SummaryRun[], storeHost?: string): string {
  const s = summarizeCheck(runs, storeHost);
  const out: string[] = [`# Citation check for ${store}`, '', `Run ${when}. Each question was asked ${runsPerQuery} times per engine, with web search on.`, '', '## Summary', '', ...s.lines.map((l) => `- ${l}`), ''];
  if (s.topSources.length) out.push('## Sites the engines cited most for buyer questions', '', ...s.topSources.map((t) => `- ${t.host}: ${pl(t.answers, 'answer', 'answers')}`), '');
  out.push('## Every answer', '');
  for (const r of runs) {
    out.push(`### ${nameOf(r.engine)}: ${r.query}`, '', (r.transcript || '').trim() || '(no answer)', '');
    if (r.sources?.length) {
      const f = firstSources(r.sources);
      out.push('Sources:', ...f.shown.map((u) => `- ${isGoogleRedirect(u) ? sourceLabel(u) : u}`), ...(f.more ? [`- and ${f.more} more`] : []), '');
    }
  }
  return out.join('\n');
}
