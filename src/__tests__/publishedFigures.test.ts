import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** THE PUBLICATION GATE.
 *
 *  /blog/i-scored-zero tells readers, in its own corrections block, that "a publication
 *  gate now blocks any measured figure that cannot be recomputed from [the stored
 *  transcripts] at publish time." This file is that gate. Until it existed the claim was
 *  aspirational, and the first thing it would have caught was our own mistake:
 *
 *  The ledger was published at 82% branded for September, taken from the stored
 *  `domainCited` flag. That flag is the PRE-correction value. One Claude run is stored as
 *  a hit while its own answer reads "I couldn't find information specifically about
 *  aeoanalyzers.com" — a search that ran, failed, and said so. Under the corrected rule
 *  that is a miss, the month is 32/40, and the corrections block three sections above the
 *  ledger already said 80%. The page contradicted itself.
 *
 *  So: recompute every published figure from the stored runs, applying the corrected
 *  rule, and fail if the page disagrees. Never trust a stored score field. */

const root = (rel: string) => resolve(__dirname, '..', '..', rel);
const load = (f: string) => JSON.parse(readFileSync(root(`docs/baselines/${f}`), 'utf8'));

/** An engine that ran a search, did not find the site, and said so is a MISS — even if
 *  the stored flag counted it. WO-AEO-SWEEP-INTEGRITY-002 Lane A2. */
const NOT_FOUND =
  /(could ?n'?t find|couldn.t find|unable to find|no (?:specific )?(?:website|information|results?) (?:specifically )?(?:at|about|for)|don'?t have (?:any )?(?:specific )?information|(?:do not|don'?t|does not|doesn'?t) (?:contain|include|mention|have) (?:any )?(?:specific )?information (?:about|on|for))/i;

type Run = { queryType: string; domainCited?: boolean; transcript?: string };

function brandedPct(file: string) {
  const runs: Run[] = load(file).runs.filter((r: Run) => r.queryType === 'branded');
  const hits = runs.filter(r => r.domainCited && !NOT_FOUND.test(r.transcript ?? ''));
  return { pct: Math.round((100 * hits.length) / runs.length), n: runs.length };
}

function categoryPct(file: string) {
  const runs: Run[] = load(file).runs.filter((r: Run) => r.queryType === 'category');
  const hits = runs.filter(r => r.domainCited);
  return { pct: Math.round((100 * hits.length) / runs.length), n: runs.length };
}

const AUG = 'aeoanalyzers-SERIES-ANCHOR-2026-08-01.json';
const SEP = 'aeoanalyzers-2026-09-01.json';
const page = readFileSync(root('public/blog/i-scored-zero/index.html'), 'utf8');
/** The ledger table now lives on its own canonical page; Part 1 keeps the summary cards
 *  and links to it. Both are generated from the same figures by scripts/build-evidence.py,
 *  so both are checked. */
const ledger = readFileSync(root('public/evidence/index.html'), 'utf8');

describe('the ledger matches what the stored transcripts actually say', () => {
  it('recomputes September branded under the CORRECTED rule, not the stored flag', () => {
    const { pct, n } = brandedPct(SEP);
    expect(pct).toBe(80);           // 32/40 — the stored flag says 33/40
    expect(n).toBe(40);
  });

  it('recomputes August branded (the restated anchor)', () => {
    expect(brandedPct(AUG)).toEqual({ pct: 55, n: 40 });
  });

  it('recomputes both category figures', () => {
    expect(categoryPct(AUG)).toEqual({ pct: 0, n: 200 });
    expect(categoryPct(SEP)).toEqual({ pct: 0, n: 200 });
  });

  // The summary cards always show the LATEST month (December from 1 Dec 2026); earlier rows stay in the table.
  it('publishes the recomputed latest-month figure on BOTH surfaces', () => {
    const { pct } = brandedPct('aeoanalyzers-2026-12-01.json');
    const prev = brandedPct('aeoanalyzers-2026-11-01.json').pct;
    expect(page,   'Part 1 summary card').toContain(`<div class="num">${pct}%</div>`);
    expect(ledger, '/evidence summary card').toContain(`<div class="num">${pct}%</div>`);
    // Green ("up") only when the latest month actually rose; a fall is shown plainly.
    expect(ledger, '/evidence table row').toContain(`<span class="fig ${pct > prev ? 'up' : 'flat'}">${pct}%</span>`);
  });

  it('publishes the recomputed August figure in the ledger table', () => {
    expect(ledger).toContain(`<span class="fig flat">${brandedPct(AUG).pct}%</span>`);
  });

  /** One canonical page, many entry points. A surface that quotes a figure and offers no
   *  way to the current one is how a stale number outlives its correction. */
  it('every surface that quotes a figure links to the ledger', () => {
    for (const p of ['public/blog/index.html', 'public/blog/i-scored-zero/index.html',
                     'public/blog/reading-isnt-citing/index.html',
                     'public/blog/how-it-works/index.html',
                     'public/blog/what-you-actually-get/index.html',
                     'public/best-aeo-tools/index.html',
                     'public/aeo-buyers-standard/index.html']) {
      expect(readFileSync(root(p), 'utf8'), `${p} does not link to /evidence`)
        .toContain('href="/evidence"');
    }
  });

  it('the ledger declares itself a Dataset with both measures and their N', () => {
    expect(ledger).toContain('"@type": "Dataset"');
    const L = 'aeoanalyzers-2026-12-01.json';
    expect(ledger).toContain(`"value": ${brandedPct(L).pct}`);
    expect(ledger).toContain(`N=${brandedPct(L).n}`);
    expect(ledger).toContain(`N=${categoryPct(L).n}`);
  });

  it('states the month-over-month move as the arithmetic actually gives it', () => {
    // From October the summary states each month's figure rather than one delta.
    const L = 'aeoanalyzers-2026-12-01.json';
    expect(page).toContain(`Found by name: ${brandedPct(L).pct}% in December, ${brandedPct('aeoanalyzers-2026-11-01.json').pct}% in November, ${brandedPct('aeoanalyzers-2026-10-08.json').pct}% in October, ${brandedPct(SEP).pct}% in September, ${brandedPct(AUG).pct}% in August.`);
    expect(page).not.toContain('rose 27 points');   // the figure we nearly shipped
  });

  it('never states a branded figure the transcripts cannot produce', () => {
    // 82% was the pre-correction number. It may appear ONLY where the page is
    // explaining that it was corrected — never as a live figure in the ledger.
    for (const src of [page, ledger]) {
      expect(src).not.toMatch(/<div class="num">82%<\/div>/);
      expect(src).not.toMatch(/<span class="fig[^"]*">82%<\/span>/);
    }
  });

  it('prints N beside every published figure — a number without its N is uncheckable', () => {
    expect(page).toContain('N=40');
    expect(page).toContain('N=200');
  });
});

/** The crawler window. Part 1's corrections block retracts "thirty days to July 31" —
 *  the telemetry did not exist before July 22, so the window was ten days and the crawl
 *  RATE is about three times what we first published. Part 2's prose was corrected in
 *  seven places; its stat tile was missed and still said "30 days", on the same page.
 *  A retracted figure may appear only where a page is quoting its own retraction. */
describe('the retracted crawler window does not survive anywhere as a live figure', () => {
  const pages = ['public/blog/reading-isnt-citing/index.html',
                 'public/blog/how-it-works/index.html'];

  it('never states a thirty-day window on a page that is not retracting it', () => {
    for (const p of pages) {
      const src = readFileSync(root(p), 'utf8');
      expect(src, `${p} still claims the retracted 30-day crawler window`)
        .not.toMatch(/(30|thirty) days to July 31/i);
    }
  });

  it('Part 1 keeps the phrase ONLY inside the corrections block', () => {
    const src = readFileSync(root('public/blog/i-scored-zero/index.html'), 'utf8');
    const corrections = src.slice(src.indexOf('id="corrections"'));
    expect(src.match(/thirty days to July 31/g) || []).toHaveLength(1);
    expect(corrections).toContain('thirty days to July 31');
  });
});

/** SITEMAP FRESHNESS.
 *
 *  lastmod is the only signal in a sitemap that asks a crawler to come back. A page that
 *  is edited while its lastmod stays put is telling Google and Bing that nothing changed —
 *  which suppresses the re-crawl of the very edit you just made. Five URLs carried no
 *  lastmod at all, and four more kept a 7 September date through edits made on the 22nd.
 *
 *  A sitemap is a discovery hint, not an indexing instruction, and resubmitting it changes
 *  nothing. Keeping lastmod honest is the part that actually does work. */
describe('the sitemap does not tell crawlers a changed page is unchanged', () => {
  const xml = readFileSync(root('public/sitemap.xml'), 'utf8');
  const entries = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(m => {
    const block = m[1];
    const path = /<loc>https:\/\/aeoanalyzers\.com(.*?)<\/loc>/.exec(block)![1] || '/';
    const lastmod = /<lastmod>(.*?)<\/lastmod>/.exec(block)?.[1] ?? null;
    return { path, lastmod };
  });

  it('declares at least one URL and gives every one of them a lastmod', () => {
    expect(entries.length).toBeGreaterThan(0);
    for (const e of entries) {
      expect(e.lastmod, `${e.path} has no <lastmod> — crawlers get no reason to return`)
        .toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('lists every prerendered blog post that exists on disk', () => {
    const { readdirSync, existsSync } = require('node:fs') as typeof import('node:fs');
    for (const slug of readdirSync(root('public/blog'))) {
      if (!existsSync(root(`public/blog/${slug}/index.html`))) continue;
      // A review-gated draft is noindex on purpose, and the sitemap guard FORBIDS listing a
      // noindex page — so this rule applies only to indexable posts.
      if (/<meta\s+name=["']robots["']\s+content=["'][^"']*noindex/i.test(readFileSync(root(`public/blog/${slug}/index.html`), 'utf8'))) continue;
      expect(entries.some(e => e.path === `/blog/${slug}`),
        `/blog/${slug} exists but is not in the sitemap`).toBe(true);
    }
  });

  it('never dates a page EARLIER than its own last commit', () => {
    const { execFileSync } = require('node:child_process') as typeof import('node:child_process');
    for (const e of entries) {
      const file = e.path === '/' ? null
        : root(`public${e.path.replace(/\/$/, '')}/index.html`);
      if (!file) continue;
      let committed: string;
      try {
        committed = execFileSync('git', ['log', '-1', '--format=%cs', '--', file],
          { encoding: 'utf8' }).trim();
      } catch { continue; }
      if (!committed) continue;
      expect(e.lastmod! >= committed,
        `${e.path}: sitemap says ${e.lastmod} but the page was last committed ${committed} — ` +
        `a crawler is being told a changed page is unchanged`).toBe(true);
    }
  });
});

/** THE CRAWLER COUNT. bot_hits classifies by User-Agent alone; scanners call themselves
 *  GPTBot while asking for /.aws/credentials. "At least 265" recounted to 36 fetches of a
 *  page that exists. The evidence is docs/baselines/aeoanalyzers-crawlers-2026-07-22to31.json
 *  (no IPs, no PII). Every published crawler figure must recompute from it, and 265 may
 *  survive only in a sentence that says it was wrong. */
describe('the crawler count recomputes from the stored July snapshot', () => {
  const snap = JSON.parse(readFileSync(root('docs/baselines/aeoanalyzers-crawlers-2026-07-22to31.json'), 'utf8'));
  const rows: { bot: string; tier: string }[] = snap.pageFetchRows;
  const N = rows.length, live = rows.filter(r => r.tier === 'live').length,
        gpt = rows.filter(r => r.bot === 'GPTBot').length;

  it('snapshot: 36 page fetches of 271 logged, 11 GPTBot, 10 live', () => {
    expect([snap.pageFetches, snap.loggedHits, N, gpt, live]).toEqual([36, 271, 36, 11, 10]);
  });

  it('both posts publish the recomputed count in the tile, and the retitled Part 2 carries no 265 claim', () => {
    for (const p of ['public/blog/reading-isnt-citing/index.html', 'public/blog/i-scored-zero/index.html']) {
      expect(readFileSync(root(p), 'utf8')).toContain(`<div class="num">${N}</div>`);
    }
    const p2 = readFileSync(root('public/blog/reading-isnt-citing/index.html'), 'utf8');
    for (const field of ['<title>', 'og:title', 'twitter:title', '"headline"', '<h1']) {
      const line = p2.split('\n').find(l => l.includes(field)) ?? '';
      expect(line, `${field} still carries 265`).not.toContain('265');
    }
    expect(p2).toContain(`GPTBot alone accounted for ${gpt} of them.`);
    expect(p2).not.toMatch(/one visit in sixteen/);
  });

  it('265 appears on a live surface only in a sentence that retracts it', () => {
    for (const p of ['public/blog/reading-isnt-citing/index.html', 'public/blog/i-scored-zero/index.html',
                     'public/blog/how-it-works/index.html', 'public/blog/index.html', 'public/llms.txt',
                     'public/evidence/index.html']) {
      for (const line of readFileSync(root(p), 'utf8').split('\n')) {
        if (!line.includes('265')) continue;
        expect(line, `${p}: bare 265 → ${line.trim().slice(0, 120)}`)
          .toMatch(/first (published|said)|correction|scanner|superseded|became 36|not 265|wrong/i);
      }
    }
  });
});

/** WO-AEO-BRANDED-ACCURACY-004 Part C — October, recomputed from its stored transcripts. */
describe('October 2026 row', () => {
  const OCT = 'aeoanalyzers-2026-10-08.json';
  it('branded 88% of 40 and category 0% of 200, recomputed under the corrected rule', () => {
    expect(brandedPct(OCT)).toEqual({ pct: 88, n: 40 });
    expect(categoryPct(OCT)).toEqual({ pct: 0, n: 200 });
  });
  it('the ledger renders exactly those figures, and the summaries point at October', () => {
    expect(ledger).toMatch(/October 2026<\/td>\s*<td[^>]*><span class="fig flat">88%<\/span><span class="nn">N=40<\/span><\/td>/);
    expect(ledger).toMatch(/<span class="fig flat">100%<\/span><span class="nn">40 of 40 named<\/span>/);
    // From 1 Dec 2026 the summaries point at December (90% of 40).
    expect(readFileSync(root('public/blog/index.html'), 'utf8')).toContain('<span class="ls-n good">90%</span>');
    expect(page).toContain('<span class="ls-n good">90%</span>');
    expect(ledger).toMatch(/November 2026<\/td>\s*<td[^>]*><span class="fig flat">78%<\/span><span class="nn">N=40<\/span><\/td>/);
  });
  it('accuracy-when-named on the page recomputes from transcripts + stored site facts, for every month', async () => {
    const { accuracyWhenNamed } = await import('../lib/fidelity');
    const { scoreRun } = await import('../lib/citationSweep');
    const client = { domain: 'aeoanalyzers.com', brand: 'AEO Analyzers' };
    const comps = [{ name: 'Profound' }, { name: 'Otterly AI' }, { name: 'Peec AI' }];
    for (const [f, truthKey, shown] of [[AUG, 'truthForAccuracy', '40 of 40'], [SEP, 'truthForAccuracy', '31 of 32'], [OCT, 'truth', '40 of 40'], ['aeoanalyzers-2026-11-01.json', 'truth', '30 of 40'], ['aeoanalyzers-2026-12-01.json', 'truth', '32 of 40']] as const) {
      const d = load(f);
      const a = accuracyWhenNamed(d.runs.map((r: any) => scoreRun(r, client, comps)).filter((r: any) => r.queryType === 'branded'), d[truthKey])!;
      expect(`${a.accurate} of ${a.named}`).toBe(shown);
      expect(ledger).toContain(`<span class="nn">${shown} named</span>`);
    }
  });
  it('a retired product name counts in any letter case (scoring rules 2026-11-01)', async () => {
    const { sitePublishedIssues } = await import('../lib/fidelity');
    const truth: any = { brandName: 'AEO Analyzers', founders: [], sameAs: [], facts: [], retiredNames: ['AI Simulation Engine'] };
    expect(sitePublishedIssues('AEO Analyzers is an AI simulation engine.', truth).map((i) => i.type)).toEqual(['retired_name']);
    expect(sitePublishedIssues('AEO Analyzers is an AI Simulation Engine.', truth).map((i) => i.type)).toEqual(['retired_name']);
    expect(sitePublishedIssues('AEO Analyzers measures answer engines.', truth)).toEqual([]);
  });
  it('December 2026 row: 90% of 40 found by name, 0% of 200 recommended, under the same rules', () => {
    const DEC = 'aeoanalyzers-2026-12-01.json';
    expect(brandedPct(DEC)).toEqual({ pct: 90, n: 40 });
    expect(categoryPct(DEC)).toEqual({ pct: 0, n: 200 });
    expect(ledger).toMatch(/December 2026<\/td>\s*<td[^>]*><span class="fig up">90%<\/span><span class="nn">N=40<\/span><\/td>/);
    const post = readFileSync(root('public/blog/december-2026-ledger/index.html'), 'utf8');
    expect(post).toContain('90% of 40 answers');
    expect(post).toContain('0 of 200 category answers');
    expect(ledger).toContain('href="/blog/december-2026-ledger"');
  });
  it('the differentiator series is reported apart and never pooled into the ledger figures', () => {
    const d1 = ['aeoanalyzers-d1-2026-11-01.json', 'aeoanalyzers-d1-2026-12-01.json'];
    for (const f of d1) {
      const d = load(f);
      expect(d.series).toBe('differentiator');
      expect(d.runs.filter((r: Run) => r.queryType === 'branded')).toHaveLength(0);
      const c = categoryPct(f);
      expect(c.n).toBe(120);
      const hits = d.runs.filter((r: Run) => r.domainCited).length;
      expect(ledger).toContain(`<span class="fig flat">${hits} of 120</span>`);
    }
    // The main-series summary cards carry the main series only.
    expect(ledger).toContain(`<div class="num">${brandedPct('aeoanalyzers-2026-12-01.json').pct}%</div>`);
    expect(ledger).toContain('id="differentiator-series"');
  });
  it('the listings finding is stated only as far as the stored answers support it', () => {
    const post = readFileSync(root('public/blog/december-2026-ledger/index.html'), 'utf8');
    expect(post).toContain('What the listings did, and what they did not');
    expect(post).toContain('The count is 0 of 1,000 since August.');
    const DEC = load('aeoanalyzers-2026-12-01.json');
    const ours = /sourceforge\.net\/software\/(product|compare)\/AEO-Analyzers|g2\.com\/(sellers\/pigenai|products\/aeo-analyzers)|alternativeto\.net\/software\/aeo-analyzers|wikidata\.org\/wiki\/Q14173|crunchbase\.com\/organization\/pigenai|linkedin\.com\/company\/aeoanalyzers/i;
    const cat = DEC.runs.filter((r: any) => r.queryType === 'category');
    expect(cat.filter((r: any) => (r.sources || []).some((u: string) => ours.test(u)))).toHaveLength(0);
    expect(DEC.sourceCoverage.rows.filter((r: any) => ours.test(r.url))).toHaveLength(0);
    for (const d of ['October 15th, 2026', 'November 1st, 2026', 'December 1st, 2026']) expect(ledger).toContain(`<b>${d}</b>`);
    expect(ledger).toContain('id="listings"');
  });
  it('no committed baseline carries a cost figure (the repo is public)', () => {
    const { readdirSync } = require('node:fs') as typeof import('node:fs');
    for (const f of readdirSync(root('docs/baselines')).filter((x: string) => x.endsWith('.json'))) {
      expect(readFileSync(root(`docs/baselines/${f}`), 'utf8'), f).not.toMatch(/"[A-Za-z]*[Cc]ost[A-Za-z]*":\s*(?:0\.\d*[1-9]|[1-9])/);
    }
  });
});
