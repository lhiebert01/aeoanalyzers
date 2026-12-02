#!/usr/bin/env python3
"""WO-AEO-DECEMBER-MEASURE-001: the December 2026 post in the Honest-Zero ledger series.

Written from the stored December 1, 2026 runs only. Every figure in the text is computed here from
docs/baselines/*.json with the rules of scripts/build-evidence.py and asserted, so a changed baseline
fails the build instead of shipping a stale sentence. The page chrome (site bar, breadcrumb, hero,
share card, previous/next) is added by scripts/build-blog-chrome.mjs from docs/images/blog-pages-2026-11.json.

    python3 scripts/build-december-post.py
"""
import html, json, re

BASE = 'docs/baselines'
SLUG = 'december-2026-ledger'
PATH = f'/blog/{SLUG}'
SITE = 'https://aeoanalyzers.com'
NOV_F, DEC_F = 'aeoanalyzers-2026-11-01.json', 'aeoanalyzers-2026-12-01.json'
D1_NOV, D1_DEC = 'aeoanalyzers-d1-2026-11-01.json', 'aeoanalyzers-d1-2026-12-01.json'
MONTHS = [('August', 'aeoanalyzers-SERIES-ANCHOR-2026-08-01.json'), ('September', 'aeoanalyzers-2026-09-01.json'),
          ('October', 'aeoanalyzers-2026-10-08.json'), ('November', NOV_F), ('December', DEC_F)]
NOT_FOUND = re.compile(
    r"(could ?n'?t find|couldn.t find|unable to find|no (?:specific )?(?:website|information|results?)"
    r" (?:specifically )?(?:at|about|for)|don'?t have (?:any )?(?:specific )?information"
    r"|(?:do not|don'?t|does not|doesn'?t) (?:contain|include|mention|have) (?:any )?(?:specific )?information (?:about|on|for))", re.I)
EL = {'openai': 'ChatGPT', 'claude': 'Claude', 'perplexity': 'Perplexity', 'gemini': 'Gemini'}
Q_MONITOR = 'how to monitor if my brand appears in ChatGPT and Claude responses'
Q_TRACK = 'how to track and analyze brand mentions across AI answer engines'


def load(f): return json.load(open(f'{BASE}/{f}', encoding='utf-8'))
def runs(f, kind): return [r for r in load(f)['runs'] if r['queryType'] == kind]
def found(r): return bool(r.get('domainCited')) and not NOT_FOUND.search(r.get('transcript') or '')
def ours_as_source(r): return any('aeoanalyzers.com' in (s if isinstance(s, str) else '') for s in r.get('sources') or [])
esc = lambda s: html.escape(s, quote=True)

# ---------------------------------------------------------------- figures, recomputed and asserted
by_month = []
for name, f in MONTHS:
    b, c = runs(f, 'branded'), runs(f, 'category')
    by_month.append((name, round(100 * sum(map(found, b)) / len(b)), len(b), sum(1 for r in c if r.get('domainCited')), len(c)))
assert [m[1] for m in by_month] == [55, 80, 88, 78, 90], by_month
assert all(m[2] == 40 and m[3] == 0 and m[4] == 200 for m in by_month), by_month
dec_b, dec_c, nov_b, nov_c = runs(DEC_F, 'branded'), runs(DEC_F, 'category'), runs(NOV_F, 'branded'), runs(NOV_F, 'category')
dec_found, nov_found = sum(map(found, dec_b)), sum(map(found, nov_b))
assert (dec_found, nov_found) == (36, 31)
assert not any((r.get('transcript') or '').startswith('[error') or r.get('truncated') for r in load(DEC_F)['runs'])
assert sum(1 for r in dec_c if 'aeoanalyzers' in (r.get('transcript') or '').lower()) == 0
per_engine = [(EL[e], sum(found(r) for r in dec_b if r['engine'] == e), sum(found(r) for r in nov_b if r['engine'] == e)) for e in ('openai', 'claude', 'perplexity', 'gemini')]
assert per_engine == [('ChatGPT', 6, 1), ('Claude', 10, 10), ('Perplexity', 10, 10), ('Gemini', 10, 10)], per_engine
acc = load(DEC_F)['accuracyWhenNamed']; assert (acc['accurate'], acc['named']) == (32, 40)
retired_dec = sum(1 for r in dec_b if r['engine'] == 'claude' and 'ai simulation engine' in (r.get('transcript') or '').lower())
assert retired_dec == 8
def qfig(rs, q):
    qq = [r for r in rs if r['query'] == q]
    return sum(1 for r in qq if r.get('domainCited')), len(qq), sum(map(ours_as_source, qq))
mon_dec, mon_nov, trk_dec, trk_nov = qfig(dec_c, Q_MONITOR), qfig(nov_c, Q_MONITOR), qfig(dec_c, Q_TRACK), qfig(nov_c, Q_TRACK)
assert (mon_dec, mon_nov, trk_dec, trk_nov) == ((0, 20, 0), (0, 20, 0), (0, 20, 0), (0, 20, 0))
sc_dec, sc_nov = load(DEC_F)['sourceCoverage'], load(NOV_F)['sourceCoverage']
assert (sc_dec['named'], sc_dec['recurringPages'], sc_dec['couldNotRead']) == (0, 40, 2)
assert (sc_nov['named'], sc_nov['recurringPages'], sc_nov['couldNotRead']) == (0, 40, 4)
def hosts(rs):
    h = set()
    for r in rs:
        for s in r.get('sources') or []:
            m = re.match(r'https?://(?:www\.)?([^/]+)', s if isinstance(s, str) else '')
            if m: h.add(m.group(1).lower())
    return len(h)
hosts_dec, hosts_nov = hosts(dec_c), hosts(nov_c)
assert (hosts_dec, hosts_nov) == (275, 256)
panel_tools_dec = sum(1 for r in dec_c if r.get('citedCompetitors'))
assert panel_tools_dec == 158

# WO-AEO-DECEMBER-FINDING-002: what the listings did. Our own listing pages, from the Record.
OUR_LISTINGS = re.compile(r"sourceforge\.net/software/(product|compare)/AEO-Analyzers|g2\.com/(sellers/pigenai|products/aeo-analyzers)|alternativeto\.net/software/aeo-analyzers|wikidata\.org/wiki/Q14173|crunchbase\.com/organization/pigenai|linkedin\.com/company/aeoanalyzers|einpresswire\.com/article/958918797|github\.com/(amplifying-ai|tentenco|elmohq|luka2chat)/", re.I)
cat_cites_listing = sum(1 for r in dec_c if any(OUR_LISTINGS.search(s) for s in r.get('sources') or []))
rec_rows_listing = [r['url'] for r in sc_dec['rows'] if OUR_LISTINGS.search(r['url'])]
by_cites_listing = [r for r in dec_b if any(OUR_LISTINGS.search(s) for s in r.get('sources') or [])]
assert (cat_cites_listing, rec_rows_listing, len(by_cites_listing)) == (0, [], 10), (cat_cites_listing, rec_rows_listing, len(by_cites_listing))
assert {r['engine'] for r in by_cites_listing} == {'perplexity'}
g2_cat = sum(1 for r in dec_c if any('g2.com/categories/' in s for s in r.get('sources') or []))
assert g2_cat == 11, g2_cat
# Differentiator series d1
def d1(f):
    rs = runs(f, 'category')
    assert not any((r.get('transcript') or '').startswith('[error') for r in rs)
    hits = [r for r in rs if r.get('domainCited')]
    where = {}
    for r in hits: where.setdefault(r['query'], {}).setdefault(EL[r['engine']], 0); where[r['query']][EL[r['engine']]] += 1
    return len(hits), len(rs), where
d1n, d1d = d1(D1_NOV), d1(D1_DEC)
assert d1n[:2] == (4, 120)
total_cat = sum(m[4] for m in by_month)

def d1_sentence(h, n, where, when):
    if not h:
        return f'{when}: 0 of {n} answers recommended us.'
    parts = [f'{sum(by.values())} on &ldquo;{esc(q)}&rdquo; ({", ".join(f"{e} {k}" for e, k in sorted(by.items(), key=lambda x: -x[1]))})' for q, by in where.items()]
    return f'{when}: {h} of {n} answers recommended us, ' + '; '.join(parts) + '.'

# ---------------------------------------------------------------- the page
TITLE = 'Found by name more often in December. Recommended to buyers: still zero.'
DOC_TITLE = 'December Ledger: Found by Name 90%, Recommended 0 of 200'
DESC = (f'December 1, 2026: found by name {by_month[-1][1]}% of 40 answers, up from {by_month[-2][1]}%; '
        f'recommended to category buyers in 0 of 200, as every month.')
assert len(DOC_TITLE) <= 65 and 50 <= len(DESC) <= 160, (len(DOC_TITLE), len(DESC))

lead = (f'Recommended to buyers did not move in December: the engines recommended us in 0 of 200 category answers, the same as '
        f'every month since August. What did change is how often they find us when asked by name: {by_month[-1][1]}% of 40 answers, '
        f'up from {by_month[-2][1]}% of 40 in November. The engine that moved was ChatGPT: it returned our site {per_engine[0][1]} times '
        f'in 10, against {per_engine[0][2]} in 10 in November. One month is one reading, so this post reports it and the ledger keeps the series.')
engine_rows = ''.join(f'<tr><td>{e}</td><td>{d} of 10</td><td>{n} of 10</td></tr>' for e, d, n in per_engine)
import collections
_cited = collections.Counter(s.split('?')[0] for r in runs(D1_DEC, 'category') if r.get('domainCited') for s in r.get('sources') or [] if 'aeoanalyzers.com' in s)
assert dict(_cited) == {'https://aeoanalyzers.com/': 5, 'https://aeoanalyzers.com/diagnose-dropped-out-of-perplexity-citations': 5}, _cited
assert d1d[:2] == (14, 120), d1d
d1_html = (f'<p>{d1_sentence(*d1n, "November 1st, 2026")} {d1_sentence(*d1d, "December 1st, 2026")} No run was stored between those two dates.</p>\n'
           '      <p>The Perplexity answers cited our own pages as sources: the home page in five of them, and in the other five '
           '<a class="ilink" href="/diagnose-dropped-out-of-perplexity-citations">the answer page on dropping out of Perplexity citations</a>, '
           'published November 1st, 2026. This set was written around our strengths, which is exactly why it stays out of the main figures. '
           'It shows which questions the engines already connect to us; the main set shows that the broad category questions do not yet.</p>')

BODY = f"""    <div class="posteyebrow">AEO Analyzers &middot; The Honest-Zero ledger</div>
    <h1 class="posttitle">{esc(TITLE)}</h1>
    <div class="postbody">
      <p class="postlead">{lead}</p>
      <p class="postmeta">Lindsay Hiebert, PIGENAI LLC &middot; December 1, 2026 &middot; 5-minute read</p>
      <div class="stattiles"><div class="stat"><span class="v">{by_month[-1][1]}%</span><span class="k">found by name, December ({dec_found} of 40)</span></div><div class="stat"><span class="v">0 of {total_cat:,}</span><span class="k">recommended to category buyers, August to December</span></div><div class="stat"><span class="v">0 of {sc_dec['recurringPages']}</span><span class="k">most-read category pages that name us</span></div></div>
      <h2 class="posth2">Found by name, engine by engine</h2>
      <p>Every month we ask four AI answer engines the same twelve questions about our own product, five times each, with web search on, and keep every answer. Two questions use our name. On those two, the engines returned our site in {by_month[0][1]}% of answers in {by_month[0][0]} (restated; the ledger explains why), then {', '.join(f'{p}% in {m}' for m, p, *_ in by_month[1:])}, 40 answers each month.</p>
      <div class="tablewrap"><table class="data"><thead><tr><th scope="col">Engine</th><th scope="col">December 1st, 2026</th><th scope="col">November 1st, 2026</th></tr></thead><tbody>{engine_rows}</tbody></table></div>
      <p>ChatGPT moved the most, from {per_engine[0][2]} of 10 to {per_engine[0][1]} of 10. Claude, Perplexity and Gemini returned the site in all ten of their answers both months.</p>
      <p>Described accurately when named: {acc['accurate']} of {acc['named']}. Claude still described the product with a name the site retired on October 15th, 2026 in {retired_dec} of its 10 answers, against 10 of 10 in November. Since November 22nd, 2026 the accuracy check also confirms that an answer describes this product and not another with the same name; every earlier month was re-scored under it and none changed.</p>
      <h2 class="posth2">The two questions we wrote pages for</h2>
      <p>In November we published answer-first pages for two of the ten category questions in the panel. December is the first measurement since. The engines recommended us in {mon_dec[0]} of {mon_dec[1]} answers to &ldquo;{esc(Q_MONITOR)}&rdquo; ({mon_nov[0]} of {mon_nov[1]} in November) and in {trk_dec[0]} of {trk_dec[1]} answers to &ldquo;{esc(Q_TRACK)}&rdquo; ({trk_nov[0]} of {trk_nov[1]} in November). None of those {mon_dec[1] + trk_dec[1]} answers cited one of our pages as a source.</p>
      <h2 class="posth2">Where a recommendation comes from</h2>
      <p>An engine answering a category question searches, reads a handful of pages and builds its answer from them. So again this month we fetched the {sc_dec['recurringPages']} pages the engines read most often for our category questions and checked each one for our name. None of the {sc_dec['recurringPages']} names us, the same as November&rsquo;s 0 of {sc_nov['recurringPages']}. Two could not be read this month, against four in November.</p>
      <p>The engines drew on {hosts_dec} distinct sites across the 200 category answers, against {hosts_nov} in November. The engines name other tools often. At least one of the three tools in the panel&rsquo;s own comparison questions appears in {panel_tools_dec} of the 200 answers.</p>
      <h2 class="posth2">What the listings did, and what they did not</h2>
      <p>Between October 15th and December 1st, 2026 we did the off-site work commonly recommended for a new product. We created Wikidata items for the product and the company, listed the product on AlternativeTo and SourceForge and the company on Crunchbase, claimed a G2 profile, created a LinkedIn company page, asked four curated GitHub lists to add us, and published a press release that names the product. Each listing was done by hand, and each took the founder between one and two hours or more.</p>
      <p>Here is what we can measure. None of those listing pages is among the {sc_dec['recurringPages']} pages the engines read most for our ten category questions, none of the 200 category answers cited one of them, and none of the 200 category answers recommended us. The count is 0 of {total_cat:,} since August.</p>
      <p>The same listings do show up on a different question. Asked about AEO Analyzers by name, the engines found us {dec_found} of 40 times in December, and {len(by_cites_listing)} of those 40 answers, all from Perplexity, cited our SourceForge or G2 page as a source. In our data, listings show up when an engine is asked who we are. They have not led an engine to recommend us.</p>
      <p>We are publishing this because it is the question the product answers for a customer: before you spend the hours, see which sites the engines read for your questions.</p>
      <h2 class="posth2">The second question set</h2>
      <p>Since November 1st, 2026 we also ask a separate set of six questions built around what this product does differently. It is reported on its own and never mixed into the figures above.</p>
      {d1_html}
      <h2 class="posth2">What we did in November</h2>
      <p>From our Record, with dates:</p>
      <ul>
        <li>November 1st, 2026, after that day&rsquo;s measurement: answer-first pages published for our page-one search questions; the SourceForge listing page created; the G2 profile claimed.</li>
        <li>November 21st, 2026: every page footer links to the PIGENAI LLC hub and its full list of apps.</li>
        <li>November 26th, 2026: a press page, a contact page and a real Citation Sweep example page published, with the overview video.</li>
        <li>December 1st, 2026: the PIGENAI portfolio press release, live before this measurement.</li>
      </ul>
      <p>Dates show timing, not cause.</p>
      <h2 class="posth2">Where the work is in December</h2>
      <p>No further directory listings will be added. The G2 profile will be completed, because review-site category pages are among the pages the engines read: G2&rsquo;s category pages were cited in {g2_cat} of December&rsquo;s 200 category answers.</p>
      <p>The same twelve questions run again in January, on the same four engines, five runs each. Every month so far, with the stored answers behind each figure, is on <a class="ilink" href="/evidence">the ledger</a>.</p>
    </div>
    <p class="samplenote"><em>AEO Analyzers (aeoanalyzers.com) was created and is solely maintained by Lindsay Hiebert, founder of PIGENAI LLC. It is unaffiliated with any similarly named browser extension, plugin, or tool.</em></p>
"""

# Chassis: the November post (same section, same styles); its WO-016 blocks are re-added by the chrome step.
src = open('public/blog/found-not-recommended/index.html', encoding='utf-8').read()
head_end = src.index('<script type="application/ld+json">')
style = src[src.index('<style>'):src.index('</style>') + 8]
style = re.sub(r'/\*wo016\*/[\s\S]*?/\*/wo016\*/', '', style)
style = style.replace('</style>', '.tablewrap{overflow-x:auto;margin:6px 0 18px}table.data{width:100%;border-collapse:collapse;font-size:15px}table.data th,table.data td{border:1px solid var(--hair);padding:8px 12px;text-align:left}table.data th{background:var(--panel)}\n</style>')
bar_start, bar_end = src.index('<body>'), src.index('<div class="wrap">')
bar = re.sub(r'<!--wo016:header-->([\s\S]*?)<!--/wo016:header-->', r'\1', src[bar_start:bar_end])
foot = src[src.index('<footer class="sitefoot">'):]
LD = {'@context': 'https://schema.org', '@graph': [{
    '@type': 'BlogPosting', 'headline': TITLE, 'description': DESC, 'datePublished': '2026-12-01', 'dateModified': '2026-12-01',
    'author': {'@type': 'Person', '@id': 'https://pigenai.com/#lindsay', 'name': 'Lindsay Hiebert'},
    'publisher': {'@type': 'Organization', '@id': 'https://pigenai.com/#org', 'name': 'PIGENAI LLC', 'url': 'https://pigenai.com',
                  'logo': {'@type': 'ImageObject', 'url': f'{SITE}/aeo-analyzers-logo-512.png', 'width': 512, 'height': 512}},
    'mainEntityOfPage': {'@type': 'WebPage', '@id': f'{SITE}{PATH}'}, 'isPartOf': {'@type': 'Dataset', 'url': f'{SITE}/evidence'}}]}
page = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<title>{esc(DOC_TITLE)}</title>
<meta name="description" content="{esc(DESC)}">
<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="{SITE}{PATH}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="AEO Analyzers">
<meta property="og:title" content="{esc(TITLE)}">
<meta property="og:description" content="{esc(DESC)}">
<meta property="og:url" content="{SITE}{PATH}">
<meta property="article:published_time" content="2026-12-01">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@Lindsay_Hiebert">
<meta name="twitter:creator" content="@Lindsay_Hiebert">
<meta name="twitter:title" content="{esc(TITLE)}">
<meta name="twitter:description" content="{esc(DESC)}">
<meta name="theme-color" content="#08343B">
<script type="application/ld+json">{json.dumps(LD, ensure_ascii=False)}</script>
{style}
<link rel="alternate" type="application/rss+xml" title="AEO Analyzers Blog" href="{SITE}/blog/feed.xml">
</head>
{bar}<div class="wrap">
  <article class="post">
{BODY}  </article>
</div>
{foot}"""
import os
os.makedirs(f'public{PATH}', exist_ok=True)
open(f'public{PATH}/index.html', 'w', encoding='utf-8').write(page)
print(f'wrote public{PATH}/index.html: found by name {by_month[-1][1]}% (N=40), recommended 0 of 200, d1 {d1d[0]} of {d1d[1]}')
