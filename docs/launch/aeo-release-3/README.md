# EIN Release 3: AEO Analyzers. The record of this announcement

Internal record. Nothing under `docs/` is served by aeoanalyzers.com: a request for any `docs/` path returns the home page, not the file (checked December 2, 2026). The GitHub repository itself is public, so these files can be read there.

## As submitted

Submitted to EIN Presswire on **November 26, 2026**. Published by EIN Presswire on **Tuesday, December 8, 2026** (scheduled 09:00 am Eastern).

The canonical record is the submitted package: `final-submitted/START-HERE-EIN-Release-3-AEO-Analyzers-FINAL.zip`, unpacked beside it in `final-submitted/EIN-Release-3-AEO-Analyzers-FINAL/`.

| Field | As submitted |
|---|---|
| Title | AEO Analyzers Expands AI Visibility Measurement to Five Answer Engines |
| Summary | Website diagnostics identify improvements while Citation Sweeps record how AI engines describe, recommend and cite businesses in tested answers. |
| Body | `final-submitted/EIN-Release-3-AEO-Analyzers-FINAL/2-EIN-Body-Text.txt` (569 words; EIN adds the dateline) |
| Quote | "Businesses deserve to see the evidence before deciding what to change or where to spend their marketing budget." Lindsay Hiebert, CISSP, Founder and CEO, PIGENAI LLC |
| Keyword link 1 | answer engine optimization platform: https://aeoanalyzers.com |
| Keyword link 2 | free AEO Score: https://aeoanalyzers.com/aeo-checker |
| Keyword link 3 | sixteen PIGENAI applications: https://pigenai.com/ai-demo/ |
| Video | https://youtu.be/yTujm_lTNJE ("When Buyers Ask AI, Does It Name You? \| AEO Analyzers", uploaded November 26, 2026, 2 minutes 25 seconds) |
| Images | 3-Image-1-Primary-Hero.png (primary), 4-Image-2-Score-and-Sweep.png, 5-Image-3-Workflow.png; captions and alt text in 1-EIN-Form-Copy-Paste.docx |
| Embedded website | https://aeoanalyzers.com (the signed-out home page allows framing by einpresswire.com only) |
| Distribution, as EIN shows it | Business and Economy; Technology; Retail; IT Industry; Media, Advertising and PR. Country: United States. (The form sheet also lists United Kingdom; EIN's status shows United States.) |
| Contact | saved contact Lindsay Hiebert / PIGENAI LLC; phone and email not shown |

**Word-for-word check, December 2, 2026:** the live release post at https://aeoanalyzers.com/blog/aeo-analyzers-five-engines matches `2-EIN-Body-Text.txt` exactly, 569 words, quote marks included (the post adds the dateline "KANSAS CITY, MO, UNITED STATES, December 8, 2026.").

**Published on EIN Presswire, December 8, 2026:** https://www.einpresswire.com/article/959296405/aeo-analyzers-expands-ai-visibility-measurement-to-five-answer-engines . The link is on the "Latest release" entry on /press and at the end of the release post as "Also published on EIN Presswire" (`EIN_URL` in `scripts/build-release-3-pages.py`).

## Work order and approval

- **Work orders received:** WO-AEO-EIN-READY-001 **v1.2** (November 25, 2026). It states that it replaces v1.0 and v1.1 in full; v1.0 and v1.1 were never delivered to this session as files. The order itself is kept out of the repository under the standing rule (a copy is in the gitignored `private/r3/`).
- **Corrections replies:** November 26, 2026 (release body v4, five corrections accepted) and the same day with the re-recorded video (corrections v3).
- **GREEN LIGHT:** given November 26, 2026 on commit `8f419d2`, deployment `dpl_3PF1fy2jceX1UyNgBYWXNFiLMWny`. The video swap that followed (old video deleted from YouTube) is commit `5db5126`, deployment `dpl_9ZCGFPSFVykvLWrPJn8q6GXm5rjB`.

## Every page created or changed for this release

| Page | URL | Commit |
|---|---|---|
| Release post (body word for word, dateline, NewsArticle and VideoObject data, video transcript) | https://aeoanalyzers.com/blog/aeo-analyzers-five-engines | `9687793` created; `8f419d2` body v4; `5db5126` new video and transcript |
| Founder post (BlogPosting and VideoObject data) | https://aeoanalyzers.com/blog/being-found-is-not-being-recommended | `9687793`; `8f419d2` video; `5db5126` new video |
| Press page (latest release, video, image downloads, five screenshots, media contact) | https://aeoanalyzers.com/press | `9687793`; `8f419d2`; `5db5126` |
| Citation Sweep example (a real stored sweep, no price in the answer shown, limits note) | https://aeoanalyzers.com/citation-sweep-example | `9687793`; `8f419d2` |
| Contact page | https://aeoanalyzers.com/contact | `9687793` |
| Home page: wording (item 2a), overview video, VideoObject data, EIN-only framing | https://aeoanalyzers.com/ | `9687793`; `8f419d2`; `5db5126` |
| Footer on every page (PIGENAI LLC, Kansas City, Privacy, Terms, Press, Contact) | every page | `9687793` |
| Privacy and Terms (name PIGENAI LLC; operator, data flow, providers) | https://aeoanalyzers.com/privacy, https://aeoanalyzers.com/terms | `9687793` |
| /best-aeo-tools and /blog/how-it-works (sub-score and timing wording) | https://aeoanalyzers.com/best-aeo-tools, https://aeoanalyzers.com/blog/how-it-works | `8f419d2`; how-it-works retitled "The Quick Tour" in `e92548c` |
| Sitemap (new URLs and dates) | https://aeoanalyzers.com/sitemap.xml | `9687793`; `8f419d2` |
| llms.txt and llms-full.txt | https://aeoanalyzers.com/llms.txt | `9687793`; `8f419d2` |
| Blog index "Press and announcements" section | https://aeoanalyzers.com/blog/ | `9687793` |

Pages are generated by `scripts/build-release-3-pages.py` (release post, founder post, /press, /contact, /citation-sweep-example). The footer comes from `scripts/build-blog-chrome.mjs`. Home page wording before and after: `homepage-wording-2a.json`. Claims checked against code and production: `claims-register.md`.

## Where each claim from the release appears

Change these together in one change set if a claim changes. The EIN wire copy cannot change once distributed.

**Five answer engines** ("Pro and Business ask five answer engines: ChatGPT, Claude, Perplexity, Gemini and Grok. The no-subscription Day Pass asks four.")
- Single source `src/data/engines.json`; lint L-ENGINE-1 (`scripts/lint-engine-count.ts`) runs first in every build
- `src/components/MarketingLanding.tsx` (home page)
- `public/blog/aeo-analyzers-five-engines/` (from the release body), `public/about/`, `public/best-aeo-tools/`, `public/guides/directory-listings/`
- `public/blog/are-you-the-answer-ai-gives/`, `how-it-works/`, `i-scored-zero/`, `what-you-actually-get/`, `why-ai-doesnt-mention-you/`, `public/blog/index.html`, `public/blog/feed.xml`
- `public/llms.txt`, `public/llms-full.txt`; generators `scripts/build-static-pages.py`, `scripts/build-evidence.py`

**The AEO Score** (structure, content density, clarity and entity signals; a score, sub-scores and gaps; diagnostic, not a measurement of recommendations)
- `src/components/MarketingLanding.tsx`, `src/components/AeoChecker.tsx` (/aeo-checker)
- `public/blog/aeo-analyzers-five-engines/`, `public/blog/being-found-is-not-being-recommended/`, `public/press/`, `public/best-aeo-tools/`, `public/methodology/`, `public/blog/how-it-works/`

**Citation Sweeps** (retrievability, fidelity, citation win; repeat sweeps compare dated observations)
- `src/components/MarketingLanding.tsx` (sections, FAQ and its FAQPage data), `src/components/UserGuideDashboard.tsx` (/guide), `src/components/PersonasAndFAQ.tsx`, `src/components/PressKit.tsx`
- `public/blog/aeo-analyzers-five-engines/`, `public/blog/being-found-is-not-being-recommended/`, `public/best-aeo-tools/`, `public/methodology/`

**Stored transcripts** (every answer kept, with its sources)
- `src/components/MarketingLanding.tsx` (banner and sections), `public/blog/aeo-analyzers-five-engines/`, `public/competitive-prompt-benchmarking/`, `public/citation-sweep-example/`, `public/press/`

## Where the materials live

| What | Where |
|---|---|
| Submitted package (canonical) | `final-submitted/` (zip and unpacked) |
| Release body used by the site build | `assets/Release-3-AEO-Analyzers-Body.md` (same text as the submitted body) |
| Founder post source | `assets/Founder-Blog-Being-Found-Is-Not-Being-Recommended.md` |
| Video | https://youtu.be/yTujm_lTNJE; spoken words `assets/Video-Captions-AS-SPOKEN.txt`; thumbnail `final-submitted/.../6-YouTube-Thumbnail.png` |
| Deck the video was recorded from | `assets/AEO-Analyzers-Launch-Overview-v3.pptx` |
| Release images | `final-submitted/.../3-, 4-, 5-*.png`; LinkedIn card `7-LinkedIn-Card.png`; web copies in `public/press/release-3/`; the transcript concept card `assets/AEO-Analyzers-Transcript-Concept-1600x900.png` (on /press only) |
| Product screenshots (1920 by 1080, cost hidden) | `screenshots/` with `MANIFEST.json`; web copies in `public/press/release-3/screenshots/` |
| Demonstration data | `demo-sweep-2026-10-13.json` (baseline of record `docs/baselines/aeoanalyzers-panel-v1.2-day0-2026-10-13.json`) |
| Open follow-up | `KNOWN-GAP-fidelity-prices.md` |
| Word-for-word check script | `check-word-for-word.py` |
| Earlier versions | `superseded/`: form sheet v3, form sheet v4 (identical to the submitted sheet), deck v2 and its PDF (the deck behind the retired video 990LJW3q6UU), and a duplicate of body v4 |
