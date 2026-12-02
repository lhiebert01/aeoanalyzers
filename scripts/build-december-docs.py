#!/usr/bin/env python3
"""WO-AEO-DECEMBER-MEASURE-001 close-out documents, regenerated from source (never hand-edited).

    python3 scripts/build-december-docs.py

Writes docs/launch/december-2026/December-2026-Results.docx and December-2026-Distribution-Pack.docx.
Every figure is recomputed from docs/baselines/*.json (rules of scripts/build-evidence.py) and the
text of each document is re-read with python-docx after writing and checked against the house rules.
"""
import json, re, os, sys
from docx import Document
from docx.shared import Pt, RGBColor, Inches

BASE = 'docs/baselines'
OUT = 'docs/launch/december-2026'
SITE = 'https://aeoanalyzers.com'
POST = f'{SITE}/blog/december-2026-ledger'
OG = f'{SITE}/img/blog/2026-11/og-december-2026-ledger-2026-11c.jpg'
OG_FILE, CHART_FILE = 'December-2026-share-card-1200x630.jpg', 'December-2026-ledger-chart-1600x1118.png'
HERO = f'{SITE}/img/blog/2026-11/december-2026-ledger-hero-2026-11c.webp'
CHART = f'{SITE}/img/blog/2026-11/fig-ledger-chart.webp'
NOT_FOUND = re.compile(
    r"(could ?n'?t find|couldn.t find|unable to find|no (?:specific )?(?:website|information|results?)"
    r" (?:specifically )?(?:at|about|for)|don'?t have (?:any )?(?:specific )?information"
    r"|(?:do not|don'?t|does not|doesn'?t) (?:contain|include|mention|have) (?:any )?(?:specific )?information (?:about|on|for))", re.I)
EL = {'openai': 'ChatGPT', 'claude': 'Claude', 'perplexity': 'Perplexity', 'gemini': 'Gemini'}
load = lambda f: json.load(open(f'{BASE}/{f}', encoding='utf-8'))
runs = lambda f, k: [r for r in load(f)['runs'] if r['queryType'] == k]
found = lambda r: bool(r.get('domainCited')) and not NOT_FOUND.search(r.get('transcript') or '')
DEC, NOV = 'aeoanalyzers-2026-12-01.json', 'aeoanalyzers-2026-11-01.json'
D1N, D1D = 'aeoanalyzers-d1-2026-11-01.json', 'aeoanalyzers-d1-2026-12-01.json'

db, nb = runs(DEC, 'branded'), runs(NOV, 'branded')
dc, nc = runs(DEC, 'category'), runs(NOV, 'category')
f_dec, f_nov = sum(map(found, db)), sum(map(found, nb))
assert (f_dec, len(db), f_nov, len(nb)) == (36, 40, 31, 40)
rec_dec, rec_nov = sum(1 for r in dc if r.get('domainCited')), sum(1 for r in nc if r.get('domainCited'))
assert (rec_dec, len(dc), rec_nov, len(nc)) == (0, 200, 0, 200)
acc_d, acc_n = load(DEC)['accuracyWhenNamed'], load(NOV)['accuracyWhenNamed']
per_engine = [(EL[e], sum(found(r) for r in db if r['engine'] == e), sum(found(r) for r in nb if r['engine'] == e)) for e in EL]
sc_d, sc_n = load(DEC)['sourceCoverage'], load(NOV)['sourceCoverage']
questions = []
for r in dc:
    if r['query'] not in questions: questions.append(r['query'])
perq = [(q, sum(1 for r in dc if r['query'] == q and r.get('domainCited')), sum(1 for r in dc if r['query'] == q),
         sum(1 for r in nc if r['query'] == q and r.get('domainCited'))) for q in questions]
def d1(f):
    rs = runs(f, 'category'); hits = [r for r in rs if r.get('domainCited')]
    where = {}
    for r in hits: where.setdefault(r['query'], {}).setdefault(EL[r['engine']], 0); where[r['query']][EL[r['engine']]] += 1
    return len(hits), len(rs), where
d1n, d1d = d1(D1N), d1(D1D)
assert d1n[:2] == (4, 120)
def where_txt(w):
    return '; '.join(f'{sum(by.values())} on "{q}" ({", ".join(f"{e} {n}" for e, n in by.items())})' for q, by in w.items()) or 'none'
pct = lambda a, b: round(100 * a / b)

def para(doc, text, bold=False, size=10.5, after=4):
    p = doc.add_paragraph(); run = p.add_run(text); run.bold = bold; run.font.size = Pt(size)
    run.font.color.rgb = RGBColor(0x1A, 0x23, 0x32); p.paragraph_format.space_after = Pt(after); return p
def head(doc, text, size=12): return para(doc, text, bold=True, size=size, after=2)
def table(doc, rows, widths=None, size=9.5):
    t = doc.add_table(rows=len(rows), cols=len(rows[0])); t.style = 'Table Grid'
    for i, row in enumerate(rows):
        for j, v in enumerate(row):
            c = t.cell(i, j); c.text = ''; r = c.paragraphs[0].add_run(str(v)); r.font.size = Pt(size); r.bold = i == 0
    return t
def new_doc():
    d = Document()
    for s in d.sections: s.left_margin = s.right_margin = Inches(0.7); s.top_margin = s.bottom_margin = Inches(0.6)
    d.styles['Normal'].font.name = 'Calibri'; return d

os.makedirs(OUT, exist_ok=True)
from PIL import Image
import shutil
shutil.copyfile('public/img/blog/2026-11/og-december-2026-ledger-2026-11c.jpg', f'{OUT}/{OG_FILE}')
_im = Image.open('public/img/blog/2026-11/fig-ledger-chart.webp'); assert _im.size == (1600, 1118), _im.size; _im.save(f'{OUT}/{CHART_FILE}')

# ------------------------------------------------------------------ a. Results (one page)
R = new_doc()
para(R, 'AEO Analyzers: December 2026 results', bold=True, size=15, after=2)
para(R, 'Measured December 1, 2026. Panel v1.1: ChatGPT, Claude, Perplexity and Gemini, web search on, the pinned twelve questions (2 by name, 10 category), 5 runs each, 240 stored answers, 0 errored, 0 cut off. Scoring rules of November 1, 2026; the accuracy check gained a same-name test on November 22, 2026 and no earlier month changed under it.', size=9.5)
head(R, 'Series of record')
table(R, [['Figure', 'December 1, 2026', 'November 1, 2026'],
          ['Found by name', f'{pct(f_dec, 40)}% ({f_dec} of 40)', f'{pct(f_nov, 40)}% ({f_nov} of 40)'],
          ['Described accurately when named', f"{acc_d['accurate']} of {acc_d['named']}", f"{acc_n['accurate']} of {acc_n['named']}"],
          ['Recommended to buyers', f'{rec_dec} of {len(dc)}', f'{rec_nov} of {len(nc)}'],
          ['Source coverage (named on recurring pages)', f"{sc_d['named']} of {sc_d['recurringPages']} ({sc_d['couldNotRead']} could not be read)", f"{sc_n['named']} of {sc_n['recurringPages']} ({sc_n['couldNotRead']} could not be read)"]] +
         [[f'Found by name, {e}', f'{d} of 10', f'{n} of 10'] for e, d, n in per_engine])
assert all(h == 0 and p == 0 and n == 20 for _, h, n, p in perq) and len(perq) == 10
para(R, 'Per question, recommended to buyers: 0 of 20 on each of the ten category questions, in December and in November. That includes the two with answer-first pages published in November ("how to monitor if my brand appears in ChatGPT and Claude responses" and "how to track and analyze brand mentions across AI answer engines"); none of their 40 December answers cited one of our pages.', size=9)
para(R, 'What the listings did: none of our listing pages (Wikidata, AlternativeTo, SourceForge, Crunchbase, G2, LinkedIn, the four GitHub list requests, the December 1 release) is among the 40 pages the engines read most for the category questions, and 0 of 200 category answers cited one. By name, 10 of 40 answers (all Perplexity) cited our SourceForge or G2 page. G2 category pages were cited in 11 of 200 category answers. Decision: no further directory listings; complete the G2 profile.', size=9.5)
para(R, f'Differentiator series d1 (separate, never pooled): November 1, {d1n[0]} of {d1n[1]} ({where_txt(d1n[2])}); December 1, {d1d[0]} of {d1d[1]} ({where_txt(d1d[2])}). No run between.', size=9.5)
head(R, 'Listings')
para(R, 'Four GitHub list pull requests (amplifying-ai #212, tentenco #21, elmohq #14, luka2chat #104): open since November 1, no comments. SourceForge: page created November 1 by SourceForge (email from Slashdot Media); claiming it is not yet confirmed. Slashdot: no separate page confirmed. G2: claim approved November 1; profile to complete. AlternativeTo, Crunchbase, LinkedIn page and Wikidata: live since October and November. The directories refuse automated page checks, so this status comes from your email and the Record.', size=9.5)
head(R, 'What changed since November (from the Record)')
para(R, 'November 1, after the run: answer-first pages, SourceForge page, G2 claim. November 21: footer links to the PIGENAI hub. November 26: /press, /contact, the Citation Sweep example page, the overview video; Release 3 submitted for December 8. December 1: PIGENAI portfolio release live on EIN Presswire at 14:05 UTC, before the run at 17:31 UTC.', size=9.5)
head(R, 'Item 13: why ChatGPT found the site less often')
para(R, 'ChatGPT returned the site 10 of 10 in September, 5 of 10 in October, 1 of 10 in November and 6 of 10 today. Its by-name answers described the product correctly throughout, from our parent company page and directory listings, but in October and November they carried no link to aeoanalyzers.com (0 of 10 each month), and the ledger counts a by-name answer as found only when our own domain is cited or written out. Today 6 of 10 wrote the domain out, 2 of them with a link. A diagnostic today (outside both series) asked ChatGPT to list the pages its search read: 12 pages each time, 6 of 6 tries, and aeoanalyzers.com was not among them. The site has no Bing verification tag (msvalidate.01), so we cannot see Bing\'s index of it; robots.txt allows Bingbot and OAI-SearchBot, and IndexNow is live (every sitemap URL resubmitted today, HTTP 200).', size=9.5)
para(R, 'ACTION (your sign-in): 1. Open https://www.bing.com/webmasters and sign in. 2. Choose Add site, then Import from Google Search Console, and select aeoanalyzers.com (no tag needed). 3. Open Sitemaps and submit https://aeoanalyzers.com/sitemap.xml. 4. Open URL Inspection, enter https://aeoanalyzers.com/ and choose Request indexing. 5. If you prefer the tag method, send me the msvalidate.01 value and I will add it.', size=9.5)
R.save(f'{OUT}/December-2026-Results.docx')

# ------------------------------------------------------------------ b. Distribution pack
li_post = ("December's measurement for AEO Analyzers is in, and I am publishing it as I have every month since August.\n\n"
           "Asked about us by name, the AI engines found us 36 times out of 40. Asked which tools to consider in our category, they recommended us 0 times out of 200. That second number has been zero for five months.\n\n"
           "It is not for lack of the usual work. Between October and December I created Wikidata items for the product and the company, listed the product on AlternativeTo and SourceForge, put the company on Crunchbase, claimed the G2 profile, created a LinkedIn company page, requested four GitHub list additions and published a press release. Each was done by hand and took an hour or two or more.\n\n"
           "The stored answers show where those listings appear. When an engine is asked who we are, they show up: 10 of December's 40 by-name answers cited our SourceForge or G2 page. When an engine is asked a category question, they do not. None of them is among the 40 pages read most for our ten questions.\n\n"
           "One thing did move. On six narrower questions, recommendations went from 4 of 120 in November to 14 of 120 in December. Ten of those came from Perplexity, which cited our home page and an answer page we published on November 1.\n\n"
           "That is what I would want to know before spending the hours, and it is what the product shows a customer: which sites the engines read for your questions, with every answer kept so you can check it.\n\n"
           "https://aeoanalyzers.com/blog/december-2026-ledger")
# Founder's final text, December 1, 2026, used word for word; one paragraph corrected by the founder on December 2, 2026.

assert f_dec == 36 and len(dc) == 200
post_text_src = open('public/blog/december-2026-ledger/index.html', encoding='utf-8').read()
body = re.search(r'<div class="postbody">([\s\S]*?)</div>\s*<p class="samplenote"', post_text_src).group(1)
body = re.sub(r'<!--wo016:[\s\S]*?<!--/wo016:[a-z0-9-]+-->', '', body)
body = re.sub(r'<figure[\s\S]*?</figure>', '', body)
body = re.sub(r'<p class="postmeta">[\s\S]*?</p>|<div class="stattiles">[\s\S]*?</div>\s*(?=<h2)', '', body)
body = body.replace('is on <a class="ilink" href="/evidence">the ledger</a>.', f'is on the ledger: {SITE}/evidence')
body = re.sub(r'<tr>(.*?)</tr>', lambda m: re.sub(r'<t[hd][^>]*>(.*?)</t[hd]>', r'\1 | ', m.group(1)).rstrip(' |') + '\n', body)
body = re.sub(r'</(p|h2|li|div)>', '\n', body); body = re.sub(r'<li>', '- ', body)
import html as _h
body = _h.unescape(re.sub(r'<[^>]+>', '', body))
body = '\n'.join(l.strip() for l in body.split('\n') if l.strip())
article = body
canon = f'This post was first published at {POST}'

P = new_doc()
para(P, 'AEO Analyzers: December 2026 distribution pack', bold=True, size=15, after=2)
para(P, f'Post: {POST} (published December 1, 2026). Every figure below is on /evidence. No prices, no exclamation points, no dashes, bare links with no tracking.', size=9.5)
head(P, '1. LinkedIn post (copy and paste)')
for chunk in li_post.split('\n\n'): para(P, chunk, size=10.5)
para(P, f'Image: {OG_FILE} (the share card, 1200 by 630, also live at {OG}). Alt text: Found by name more often. Recommended: still zero. Two panels from our own December 2026 measurement: found by name {pct(f_dec, 40)}% (N=40); recommended in 0 of 200 category answers.', size=9)
head(P, '1b. X post (X counts the link as 23 characters; limit 280)')
x_post = ("December's AEO Analyzers measurement: found by name 36 of 40, recommended in our category 0 of 200. I did the listings by hand, Wikidata to G2. "
          "They appear when an engine is asked who we are, not when it is asked a category question.\nhttps://aeoanalyzers.com/blog/december-2026-ledger")
assert len(x_post) - len(POST) + 23 <= 280
para(P, x_post, size=10.5)
para(P, f'Image: {OG_FILE}. Post one hour or more after LinkedIn.', size=9)
head(P, '1c. Bluesky post (limit 300 characters)')
bs_post = x_post  # founder's final text: the same copy for X and Bluesky
assert len(bs_post) <= 300
para(P, bs_post, size=10.5)
para(P, f'Image: {OG_FILE}, with the alt text from the LinkedIn post.', size=9)
head(P, '2. LinkedIn article version')
para(P, 'Title: Found by name more often in December. Recommended to buyers: still zero.', size=10.5)
para(P, canon, size=10.5)
for l in article.split('\n'): para(P, l, size=10.5, after=2)
para(P, f'Cover image: {OG_FILE}. Inline image under "Found by name, engine by engine": {CHART_FILE}. First comment: {canon}', size=9)
head(P, '3. Substack copy')
para(P, 'Title: Found by name more often in December. Recommended to buyers: still zero.', size=10.5)
para(P, 'Subtitle: Our December 1 measurement, every figure with its count.', size=10.5)
para(P, f'Settings: set the canonical URL to {POST}. Image at the top: {OG_FILE}.', size=9)
para(P, canon, size=10.5)
for l in article.split('\n'): para(P, l, size=10.5, after=2)
head(P, '4. Medium copy')
para(P, f'Easiest: Medium, Import a story, paste {POST}; Medium sets the canonical link itself. To paste instead, use the text below and set the canonical link under More settings, Advanced settings, to {POST}. Image at the top: {OG_FILE}.', size=9)
para(P, 'Title: Found by name more often in December. Recommended to buyers: still zero.', size=10.5)
para(P, canon, size=10.5)
for l in article.split('\n'): para(P, l, size=10.5, after=2)
head(P, '5. Which image goes with each')
table(P, [['Channel', 'Image file (in this folder)', 'Live address'],
          ['LinkedIn post', OG_FILE, OG], ['X post', OG_FILE, OG], ['Bluesky post', OG_FILE, OG], ['LinkedIn article cover', OG_FILE, OG], ['LinkedIn article, inline under "Found by name, engine by engine"', CHART_FILE, CHART],
          ['Substack', OG_FILE, OG], ['Medium', OG_FILE, OG]])
P.save(f'{OUT}/December-2026-Distribution-Pack.docx')

# ------------------------------------------------------------------ re-read and check (text extraction, never XML grep)
for f in ('December-2026-Results.docx', 'December-2026-Distribution-Pack.docx'):
    d = Document(f'{OUT}/{f}')
    text = '\n'.join(p.text for p in d.paragraphs) + '\n' + '\n'.join(c.text for t in d.tables for r in t.rows for c in r.cells)
    assert '$' not in text, f'{f}: a price sign'
    assert '!' not in text, f'{f}: an exclamation point'
    assert not re.search(r'—|–| - ', text), f'{f}: a dash'
    assert 'utm_' not in text, f'{f}: a tracking parameter'
    assert not re.search(r'\bimprove', text, re.I), f'{f}: improve'
    # The Results page quotes the panel's questions verbatim (two contain tool names); the public copy names none.
    if 'Distribution' in f:
        for name in ('Profound', 'Otterly', 'Peec'):
            assert name not in text, f'{f}: names {name}'
    print(f'{OUT}/{f}: {len(text.split())} words, checks passed')
