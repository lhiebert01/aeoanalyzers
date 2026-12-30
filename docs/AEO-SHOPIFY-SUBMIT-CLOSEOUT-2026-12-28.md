---
title: "AEO Analyzers for Shopify: submission close-out"
subtitle: "WO-AEO-SHOPIFY-SUBMIT-001 Rev B · December 28, 2026 · for one approval pass, then Submit"
---

# 1. Every item

Deploy for this order: commit ae4fe43, deployment dpl_86o1dAVfenH4MB89GyvJ3amMYEMM (READY). Earlier deploys today count as done under decision 4: 48ec5fc, 2f6b725, 7e3980b and 2b832bd.

| Item | Status | How I checked |
|---|---|---|
| A1 Plan status, trial date, plans behind Change plan, Your current plan, usage dates | Done (68d37c6, 48ec5fc) | Rendered tests for no plan, trial and paid (src/__tests__/shopifyOverviewPlan.test.ts); the live app bundle carries every string. You saw paid Starter on Quillfen. |
| A2 Start here card | Done (48ec5fc) | Tests for each step in order: Run your audit, Run a citation check, Review structured data; each button opens its tab. |
| A3 What AEO Analyzers does card | Done (7e3980b) | "How it works" was folded into a short "Keeping track" card. Step links left out (decision 3). |
| A4 Development store button | Done (68d37c6) | Shown only when Shopify marks the store as a development store (its partnerDevelopment flag) or it is on our test list. Tests prove a real store never sees it. The server also refuses a no-trial plan for any other store and always marks it a test charge. Hidden once the plan is paid. |
| A5 Setup card | Done, line added in this deploy | "Already switched it on? You can ignore this card." shows until the card reads On. On or Not on yet is read from the storefront with the permissions the app has. Reading the switch itself is after-launch item 20. |
| B1 Organization block on the home page | Yours (Rev B) | Open Structured data with the storefront password typed on the Audit tab, and tell me whether the card shows On and the Organization block shows the second-copy note. |
| B2 Second copy beside the theme's | Done, wording changed in this deploy | Yes, it is a second copy. Answer engines can read both; the only risk is two blocks stating different facts. The note now says so and asks the merchant to compare the preview with the theme's block. Remove the Quillfen copy after the screenshots and the video (decision 2). |
| C1 to C3 Audit table and wording | Done (48ec5fc) | Shared code: one table for both products, out of 100, and neutral wording applied to every audit. Your single-page Quillfen audit and one aeoanalyzers.com page confirm it live. |
| D1 Web search | Done in this deploy | ChatGPT's call now requires the search; Claude and Gemini are asked once more when an answer comes back without one. A live call to each engine on December 28: ChatGPT searched with the search required; Gemini's first answer had no search, the retry did. Measured cost per check: after your next check. |
| D2 One label rule | Done (2b832bd) | Tested on nine real by-name answers from your check. The summary line counts with the same rule. |
| D3 Gemini sources | Done (2b832bd) | A live Gemini answer stored six real site addresses and no redirects. They count in "Sites the engines cited most". |
| D4 Grok sources | Done (2b832bd) | Only the sources the answer cites are kept. On some by-name answers Grok cites 60 or more inline, so every list shows the first 10 with "and N more", and the cited-sites count uses those same 10. |
| D5 "Keeps running" sentence | True, no change | The check runs as a server job: the request returns at once, the app asks for its state every 5 seconds, and reopening the tab picks up a running check. Your check ran on the server from 21:01:52 to 21:05:53 UTC. I could not reload it myself; please reload once during your next check. If a check ever passes the server's 5-minute limit it is marked failed, not counted, and the screen says so. |
| D6 "3 of 5 engines have answered" | After launch (item 19) | Needs per-engine progress recorded while the check runs. |
| D7 Grok cost | In chat, not in this file | Options and a recommendation are in Flags. |
| D8 Grok alert email | Fixed in this deploy | The results screen was right. The alert went out before the one retry, and both answers succeeded on the retry. The alert now waits for the retry and says how many recovered, which are excluded, whether it was a timeout, and whether the check was a test on a development store. Your error was a timeout only: the Grok key, balance and limits need nothing. |
| E Shared code | Done | See section 1a. |
| F1 Requirements | See sections 6 and 6a | Shopify's AI pre-check: 34 likely passing, 0 likely failing, 1 needs review (the IP allowlist, which only the Dev Dashboard can show). Nothing needed fixing. |
| F2 Privacy v3 | Wording in section 2 | Published only after your yes. |
| F3 Listing text | Section 3 | Lengths within Shopify's limits; no promised outcomes; no prices. |
| F4 Screenshots | Shot list in section 4 | You take them; I resize them to 1600 by 900. |
| F5 Screencast | Script in section 4 | Shopify requires one. You record it. |
| F6 Reviewer instructions | Section 5 | Covers every point you named. |
| Pricing (your exception, December 28) | Done in this deploy | Starter 49 USD a month, Growth 129 USD a month; allowances, five engines and the 7-day trial unchanged. Changed in src/lib/shopifyPlans.ts (the price Shopify's billing charges and the plan cards show) and in its test, src/__tests__/shopify.test.ts. The listing text, privacy v3 and reviewer instructions name no price, so nothing changed there. The aeoanalyzers.com prices are untouched. The listing's own pricing section is filled in by you (step 8). |
| Quillfen on the old 29 USD test charge | No action needed | Shopify keeps an existing subscription at the price it was approved at. Quillfen stays on Starter with every allowance, and nothing is billed on a development store. New installs, including the reviewer's, are charged 49 or 129 USD. To see the new price on Shopify's charge page anyway: Overview, Change plan, choose Growth and approve the test charge, then Change plan, choose Starter and approve again. |
| G After-launch list | Done | Items 10 to 20 added to AFTER-LAUNCH-LIST-2026-12-25.md. The first job after submission is still WO-AEO-STRATEGY-SUMMARY-001 Rev A. |

# 1a. Shared with aeoanalyzers.com

* Audit score table (C1, C2): shared. Both products use one table. The web reports, roadmap and Word file still use the model's own rows (after-launch item 9).
* Audit wording (C3): shared. Both products change together.
* Web search (D1): shared. Web sweeps now require ChatGPT's search and retry Claude and Gemini too.
* Labels (D2): Shopify only. The web product has no "uses the name" label.
* Gemini and Grok sources (D3, D4): shared. Both products store and show them the same way.
* Grok alert (D8): shared. Web sweep alerts get the same fix.
* Running screen and progress line (D5, D6): Shopify only.

# 2. Privacy version 3, for your approval

[What changed from version 2: a line on the storefront password; a line on structured data the merchant publishes; and the date, December 28, 2026. The password line was corrected in the follow-up (section 9, item 3) and waits for your yes before publishing.]

## AEO Analyzers for Shopify

**What the app can read.** The app asks Shopify for two permissions: reading products and reading store content. It doesn't ask for customers, orders or payment details, and it never sees them.

**Your storefront password.** If your store is password protected, you can type its storefront password in the app so it can read your pages. The app sends it only to your own store, and only to open the pages you ask it to read. It stays in the open app page until you close or reload the app, so you don't have to type it again for each page. It is never saved: not in our database, not in our logs and not in your browser's storage.

**What we store, and why.**

* Your store's Shopify address, name, plan and the access token Shopify issues to the app, so the app can work for you.
* A count of the pages you audit and the citation checks you run, so your plan's monthly limits can be applied.
* Your audit scores and advice, so you can see them again.
* Each citation check: the questions you asked, the answers the engines gave and the sources they cited, so you can read and download the results.
* A log of structured data you publish or remove, with the date of each change.

**Structured data you publish.** When you approve a block, the app saves it in your store as app data. It appears on your storefront only while the AEO structured data switch is on in your theme. You can remove any block in the app at any time.

**How long we keep it.** We keep it while the app is installed. When you uninstall, we erase the store's access tokens at once. Shopify then sends us an erase request 48 hours later, and we delete everything we hold for your store, including stored answers.

**Who processes it.** Your store's public pages are scored by a language model, either Google Gemini, OpenAI or Anthropic. Your check questions are sent to the answer engines in your plan: ChatGPT (OpenAI), Claude (Anthropic), Perplexity, Gemini (Google) and Grok (xAI). We store the answers they return. Our database and hosting are provided by Supabase and Vercel.

**Training.** We do not use your store's data to train any model. The business terms of OpenAI (ChatGPT), Anthropic (Claude) and Perplexity say they don't train their models on content sent through their APIs. Google's terms say the same for paid Gemini API use. We have not confirmed xAI's terms for Grok, so we make no statement about how xAI uses what Grok is sent.

[Note, xAI: still not confirmed. If you read xAI's API terms and tell me they say xAI doesn't train on API content, I replace that sentence before publishing.]

**Email and reviews.** We don't email merchants without consent, and we don't offer anything in exchange for reviews.

**Billing.** All charges are made by Shopify and appear on your Shopify bill. We never see your payment details.

**Requests.** Shopify forwards data requests and erase requests to us, and we answer them. The app holds no customer data, so a customer request has nothing to return or erase.

# 3. Listing text

Shopify's limits are in brackets. Every field is within its limit.

**App name** (30 characters): AEO Analyzers

**App introduction** (100 characters, 85 used):
See whether AI assistants name your store, and publish the structured data they read.

**App details** (500 characters, 489 used):
Shoppers now ask AI assistants where to buy. AEO Analyzers asks ChatGPT, Claude, Perplexity, Gemini and Grok the questions your buyers ask, records whether each answer names your store, and shows the sites and pages each engine cites. It audits your home page and top products, then drafts Product, Organization and FAQ structured data from what your store already says, for you to approve before anything is published. One app, inside your Shopify admin, with no tools to stitch together.

**Feature list** (80 characters each):
1. Ask five AI answer engines your buyers' questions and see if your store is named
2. See which sites and pages the engines cite in each answer
3. Audit your home page and top products for what AI assistants can read
4. Publish Product, Organization and FAQ page structured data once you approve it
5. Read and download every answer, with the sources behind it

# 4. Screenshots and the screencast

**Save your screenshots in:** C:\Users\Linds\Downloads\_FROM-AGENTS\aeo-analyzers\shopify\screenshots\raw\
I resize them into C:\Users\Linds\Downloads\_FROM-AGENTS\aeo-analyzers\shopify\screenshots\1600x900\

**Before every shot:** use Quillfen Snow Goods. On the Audit tab, press Hide on the storefront password, or leave the field empty. Do not open Change plan, because it shows prices. Capture only the page below the browser's address bar, with no taskbar or desktop showing (Windows: press Windows + Shift + S and drag a box). Make the browser window wide, about 1600 pixels if you can.

**The app icon** is ready: C:\Users\Linds\Downloads\_FROM-AGENTS\aeo-analyzers\shopify\AEO-ANALYZERS-APP-ICON-1200.png (1200 by 1200, no text).

**Shot list** (Shopify asks for 3 to 6, at 1600 by 900):

1. Overview tab, top of the page: the card "What AEO Analyzers does for your store", the plan status and the Start here card. Change plan stays closed.
2. Audit tab after an audit: the headline score and the table with Entity, Content density, Clarity and Structure, out of 100. The password field is hidden or empty.
3. Citation check tab after a check: the summary lines and the table for the five engines.
4. Citation check tab: one answer opened, showing its label and "Sources the engine cited".
5. Structured data tab: the setup card showing On, and one block with its preview open.
6. Changes tab: the list of what was published and when.

**Screencast script** (Shopify requires one; aim for 2 to 3 minutes, in English). Record with the Snipping Tool (Windows + Shift + R) or the Xbox Game Bar (Windows + Alt + R). Do not open Change plan and do not show the password.

1. Show the store admin, open Apps, open AEO Analyzers. Say: "AEO Analyzers runs inside the Shopify admin. This is a development store."
2. Overview. Say: "The Overview shows what the app does, the plan, and one next step. On a development store, a box offers the Starter plan without the trial, as a test charge."
3. Audit tab. Type the storefront password in its field without pressing Show, and run the audit. Say: "The audit scores the home page and top products for how ready they are for AI answer engines, with the reasons behind each score."
4. Citation check tab. Show the last result; do not run a new check. Open one answer to show its label and "Sources the engine cited". Say: "The check asks five answer engines the buyers' questions, three times each, and shows whether they name the store and which sources they cite. On a password-protected development store every count is zero, and some engines say the store does not exist. That is the expected result."
5. Structured data tab. Show the setup card reading On; leave the theme switch as it is. Tick the approval box on one product block and press Publish, then open its preview. Say: "Nothing is published until the merchant approves it. The theme switch is turned on once, in the theme editor, and on this store it is already on."
6. Changes tab. Say: "Every change is recorded with its date, so the next check can be read against it."

# 5. Reviewer instructions

Paste this into the testing instructions field when you submit. Type the storefront password only in that field, where the line asks for it.

1. Install AEO Analyzers on a development store from its App Store listing page (or from the install link Shopify gives reviewers), approve the permissions, and open it from Apps in the store admin.
2. On the Overview tab, find the box titled "For testing on a development store" and click "Start Starter now, without the trial". Approve the test charge. Nothing is billed. This box appears only on development stores. On a real store, both plans start with a 7-day free trial that covers the audit, and citation checks and publishing begin when the paid plan starts.
3. Audit tab: click the audit button to score the home page and top products. If the storefront is password protected, type the storefront password in the field on the Audit tab.
4. Citation check tab: keep the drafted buyer questions and click the button. It takes 2 to 5 minutes. You can leave the tab and come back. A development store is password protected, so the answer engines cannot read it: every count will be zero, and some engines will say the store does not exist. This is the expected result on a development store.
5. Structured data tab: on one product, tick the approval box and click Publish. Then, in the card "One-time setup: allow AEO Analyzers to show on your storefront", press "Open my theme and turn it on". Shopify's theme editor opens on App embeds. Turn on the switch beside AEO structured data and press Save. The card shows "On" once the published block is found on the storefront.
6. Changes tab: it lists what was published and when.

If your store is not a development store: the free trial covers the audit, and the citation check and publishing start with a paid plan. Write to us through https://aeoanalyzers.com/contact with your store's address, and we mark it as a test store the same business day. The box in step 2 then appears, and the plan starts as a test charge. Nothing is billed.

A demo store with the app installed: quillfen-snow-goods.myshopify.com. Storefront password: (type it here when you submit).

# 6. Shopify's requirements for a public app

Read December 28, 2026 from shopify.dev (App Store requirements, best practices, submit for review).

| Requirement | Result |
|---|---|
| Embedded, latest App Bridge loaded first | Pass |
| GraphQL Admin API only | Pass |
| Expiring offline access tokens | Pass |
| IP allowlist enforced in the Dev Dashboard | Pass (you enforced it December 24: AWS us-east-1, where our servers run) |
| Valid TLS certificate | Pass |
| Only needed permissions (read products, read content) | Pass |
| Installs from Shopify, OAuth at once, then opens the app | Pass |
| Shopify Billing for all charges; plan change without support | Pass |
| Trial terms accurate (7 days) | Pass. Shopify recommends 14 days; that is advice, not a rule. |
| Compliance webhooks (data request, customer erase, shop erase) | Pass |
| Storefront network declaration (allowed sources) | Pass |
| No error pages or blocking bugs during review | Pass on our tests; your review pass confirms |
| Privacy policy link | Needs you: publish privacy v3, then enter https://aeoanalyzers.com/privacy in the listing |
| Demo screencast | Needs you: record it (section 4) |
| Test instructions and storefront password | Needs you: paste section 5 and type the password in that field |
| Emergency developer contact (email and phone) | Needs you, in the Partner account |
| App icon 1200 by 1200, no text | Ready (section 4) |
| 3 to 6 screenshots at 1600 by 900, no prices, no browser chrome | Needs you (section 4) |
| App name 30 characters or fewer | Pass (13) |
| Introduction 100, details 500, features 80 each | Pass (85, 489, longest 80) |
| No stats, guarantees, reviews or prices in listing text or images | Pass |
| Automated checks on the review page | Shopify runs them when you open the review page |
| Storefront speed (Lighthouse) | Pass by design: the embed prints only a small inline block and loads nothing. Not measured. |
| Submission fee | None named in Shopify's pages. If one appears, stop and send me a screenshot. |

# 6a. Shopify's AI pre-check (App Store self-review)

What I ran: Shopify's own self-review prompt, from Shopify's public AI Toolkit (skills/shopify/references/app-store-review.md, last changed December 1, 2026). As the prompt requires, the live requirement list was fetched with the Shopify CLI (shopify doc fetch, CLI 5.2.9) on December 28, 2026. Each requirement was checked against this codebase. Nothing was installed, and no code was sent to Shopify.

**Summary**

* Likely passing: 34
* Likely failing: 0
* Needs review: 1
* Groups skipped: 9

Note from Shopify's prompt: the self-review covers only the requirements Shopify selected as checkable from code. Shopify still reviews these and others after you submit.

**Needs review**

**3.1.3 Configure and enforce an IP allowlist.** Why this needs attention: the allowlist lives in the Dev Dashboard, so code cannot prove it; Shopify's prompt says never to pass it from code alone. What was detected: the server calls the GraphQL Admin API with the store's own token, so an allowlist is required. Your policy was set to Enforced on December 24 (AWS EC2, us-east-1, where our Vercel functions run). What you do: Dev Dashboard, Settings, IP allowlist, Manage, and check that Enforce IP allowlist is on. What I did: nothing to build; it is a check in step 13 of your submit steps.

**Likely passing, with the evidence** (one line each)

* 1.1.1 Session tokens: App Bridge script tag loaded first (shopify.html); session token verified on the server; no cookies or local storage in the app.
* 1.1.2, 1.1.7, 1.1.9, 1.1.10, 1.1.15, 1.1.16: no checkout, payment, cart, shipping, refund or lending code.
* 1.1.3 Themes: no theme install or download; no Themes or Asset API calls.
* 1.1.4 Factual only: engine answers are shown as returned; structured data is built only from the store's own data (claims-safety guard); no fake reviews or sales notices.
* 1.1.6, 1.1.8, 1.1.13, 1.1.14: no marketplace, outside POS, product copying or agency matching.
* 1.2.1 Billing API (appSubscriptionCreate). 1.2.2 A declined charge returns to the app, which reads the live subscription and shows the plan choice again; a reinstall asks for approval again. 1.2.3 Change plan in the app, no support needed.
* 2.2.1 Admin GraphQL API used. 2.2.3 Latest App Bridge from Shopify's CDN; no old @shopify/app-bridge package. 2.2.4 GraphQL only, no REST Admin calls. 2.2.6, 2.2.7: no admin extensions and no Max modal.
* 2.3.1 No field asks for a myshopify.com address. 2.3.2 to 2.3.4: Shopify-managed install, then token exchange on first open; a reinstall updates the stored token in place.
* 3.1.1 HTTPS only (Vercel).
* 3.2.1 to 3.2.5: none of these permissions are requested (read_products and read_content only).
* 5.1.1 Theme changes only through the theme app extension. 5.1.3 Setup steps and a deep link to the theme editor's App embeds (the One-time setup card). 5.1.5 No customer data collected.

**Skipped groups**

* 5.2 Payment: no payment extension.
* 5.3 Payment facilitator: opt-in only.
* 5.4 Purchase option: no subscription or payment-mandate permissions.
* 5.5 Product sourcing: opt-in only.
* 5.6 Checkout customization: no checkout extension.
* 5.7 Sales channel: no channel extension.
* 5.8 Post purchase: no post-purchase extension.
* 5.9 Mobile app builders: opt-in only.
* 5.10 Donation: opt-in only.

**If you want the copy from your Partner Dashboard as well** (it is the same self-review, but Shopify may show a newer prompt there):

1. Open the Partner Dashboard and click Apps.
2. Click AEO Analyzers, then Distribution, then Manage submission.
3. Find the AI self-review command and click Copy.
4. Paste it into this chat. I run it and report any difference.

# 7. Your steps to submit

Why: Shopify reviews only what is in the listing and the review form, so each field below must be filled before Submit for review appears.

1. Tell me yes or no on privacy v3. I publish it and tell you when it is live.
2. Take the six screenshots in section 4 and save them in the raw folder. Tell me when they are saved, and I resize them.
3. Record the screencast in section 4 and upload it as an unlisted video. Keep its link.
4. On Quillfen, press Remove from my store on the Organization block. Do this after steps 2 and 3.
5. Open the Dev Dashboard, open AEO Analyzers, then Distribution, then the App Store listing.
6. Enter the listing text from section 3, field by field.
7. Upload the icon and the six resized screenshots, with alt text for each.
8. In the listing's pricing section, enter two monthly plans with a 7-day free trial: Starter, 49 USD a month, 15 audited pages and 3 citation checks a month; Growth, 129 USD a month, 50 audited pages and 8 citation checks a month. This is the only place a price appears.
9. Enter https://aeoanalyzers.com/privacy as the privacy policy link.
10. Open the review page. Paste section 5 into the testing instructions, then type the storefront password where the last line asks for it.
11. Paste the screencast link.
12. Check the emergency developer contact (email and phone) is filled in the Partner account.
13. In the Dev Dashboard, open Settings, then IP allowlist, then Manage, and check that Enforce IP allowlist is on.
14. Let the automated checks finish. If any fails, send me a screenshot.
15. Press Submit for review.
16. If Shopify asks for a fee or a card at any step, stop and send me a screenshot before paying.

# 8. Flags

1. **Grok model.** Switch Grok from grok-4.7 to grok-4.3, a setting with no code change? On one by-name question it cost about a quarter as much and gave a similar answer. It changes the Grok series on web sweeps from that date, which the reports would note. Recommended default: yes, after one comparison check.
2. **Privacy v3.** Publish it as written? Recommended default: yes. Answered December 28: yes, published (section 10).
3. **xAI training sentence.** Keep "We have not confirmed xAI's terms for Grok" until you read them? Recommended default: yes.
4. **Free trial length.** Keep 7 days (Shopify suggests 14 but does not require it)? Recommended default: yes, keep 7.
5. **App icon.** Use the chip mark icon made today? Recommended default: yes.
6. **llms.txt.** Build it after launch, at low priority? Recommended default: yes.
7. **Address line.** Change "APT 301" to "Suite 301" where it appears? Recommended default: yes.

Your answers, December 28: 1 not now (after you submit, one comparison check; switch after the January 1 web sweep, with the new series noted in the reports); 2 yes, once the corrected password line in section 2 is approved; 3 keep; 4 keep 7 days; 5 yes; 6 yes, after launch; 7 yes, Suite 301.

# 9. Follow-up, December 28

## Item 1. Listing fields not in section 3

Shopify's pages state no character limit for these fields; the form shows its own counter. Each line below is short, names no outcome and carries no price outside the pricing section.

**Screenshot alt text**

Final set, December 29 (files 01-overview, 02-audit, 03-citation-questions, 04-citation-results, 05-product-block, 06-structured-data; the Changes tab picture is not used):

1. Overview tab of AEO Analyzers in the Shopify admin, with what the app does, the plan status and the next step
2. Audit of a store home page with its score out of 100 and four parts: entity, content density, clarity and structure
3. Citation check tab with the buyer questions the app asks five AI answer engines
4. Citation check tab with the table of results for five AI answer engines
5. Structured data tab with a product block published by the app and its JSON-LD preview
6. Structured data tab with the theme setup card reading On and the blocks built from the store

**Search terms** (up to five, whole words, one idea each): AI search · structured data · schema markup · answer engine · SEO audit

**App card subtitle:** See whether AI assistants name your store and what they read

**Category:** primary tag Store design > Site optimization > SEO. Secondary tag: Store management > Operations > Analytics. Changing a tag later needs an appeal, so this is the pair to choose now. Under structured features, tick only the features the app does, such as structured data or schema markup and an SEO audit. Leave the rest unticked.

**Support email:** support@pigenai.com. Decided December 29: the catch-all Email Routing rule on pigenai.com forwards every address there to your Gmail, so it works today. support@aeoanalyzers.com is not used (section 11).

**Support page:** https://aeoanalyzers.com/contact (live; the form sends to your inbox).

**Pricing section** (the one place prices appear; Shopify shows the price from the plan you set):

* Starter. Features: Audit up to 15 pages a month · 3 citation checks a month, each asking ChatGPT, Claude, Perplexity, Gemini and Grok · Publish Product, Organization and FAQ page structured data once you approve it · Read and download every answer and its sources. Additional charges: none. 7-day free trial: the trial covers the audit of up to 6 pages; citation checks and publishing start when the paid plan begins.
* Growth. Features: Audit up to 50 pages a month · 8 citation checks a month, each asking ChatGPT, Claude, Perplexity, Gemini and Grok · Publish Product, Organization and FAQ page structured data once you approve it · Read and download every answer and its sources. Additional charges: none. Same 7-day free trial.

## Item 2. FAQ structured data

Confirmed: the app drafts FAQ blocks today, for store pages (Online Store, Pages). A page qualifies when it writes questions as headings or expandable rows ending in a question mark, each followed by its answer. The block repeats only those questions and answers. The theme block prints it on that page. A test covers both a page with questions and one without. FAQ stays in the listing; feature 4 now says "FAQ page structured data" so nobody expects FAQ blocks on products. Your check: if Quillfen has no such page, the Structured data tab shows no FAQ row, and a reviewer sees none. That is fine. If you want one to show, add a page with two or three questions as headings, and an FAQ row appears.

## Item 3. Storefront password

* Database: not kept. No table has a column for it, and no saved row contains the word.
* Server logs: not kept. The app writes no request content to its logs. A test log from December 25 named the store and Shopify's cookie names, not the password, and that line is gone from the code.
* Browser storage: not kept. The app uses no local storage, session storage or cookies of its own for it.
* Why the field still showed it: the app holds what you type in memory, in the open app page, so you don't retype it for each page audited or for the Structured data tab, which uses it too. Closing or reloading the app clears it. If Chrome offered it after a reload, that is Chrome's own password manager, outside the app.
* Correction: "used for that one request" was not true as written. The app sends the password with each page it reads while it is open. Section 2 has the corrected line. Privacy v3 is not published until you say yes to that line.

## Item 4. Reviewer on a store not marked as a development store

What they see: the Overview offers Starter and Growth with a 7-day free trial. The no-trial box does not appear. During the trial the audit works on up to 6 pages. The citation check and publishing say they start when the paid plan begins. They are blocked for the 7 days unless the reviewer accepts a real charge.

Smallest fix, not built: no code. If a reviewer writes in, I add their store to the test-store list in the hosting settings and redeploy, about 10 minutes. After that the no-trial box appears and the plan starts as a test charge. A code change that guesses reviewer stores from Shopify's plan name is small too, about 6 lines and a test, but the plan names Shopify uses for those stores aren't published, so I recommend against it. The reviewer instructions now carry the line telling them what to do. Shopify's reviewers normally install on a development store, where the box already appears.

## Item 5. Screencast

Steps 4 and 5 in section 4 now match Quillfen as it stands. They show the last citation result, publish one product block and show the card reading On. The theme switch is never turned off.

## Item 6. Contact form leftovers

* The prospect-data test now accepts addresses under reserved test endings (.example, .test, .invalid, .localhost). No real person can hold one. It also accepts a reviewed list of fixture addresses on real domains, which the contact guard tests need, such as a lookalike of a news site. The one fixture that used a real-looking person's name at a real newsroom now uses a role address. I checked it still catches a real-looking address by adding one; the test failed, and passed again once it was removed.
* The contact_rate migration now grants the server role select, insert and delete. That matches what is live, and anon and signed-in users still get nothing. npm run check:grants passes, including the live check.
* The form works: three messages were sent through it on December 27. Today it turns away a message without the human check, and the rate limit answered live. Send one real message from https://aeoanalyzers.com/contact if you want to see one arrive.

## Flag 8

**Support mailbox.** Create support@aeoanalyzers.com forwarding to your inbox before you submit? Recommended default: yes. If no, use press@aeoanalyzers.com in the support email field.

# 10. December 28, evening

## Privacy v3 is live

The section "AEO Analyzers for Shopify" is on https://aeoanalyzers.com/privacy with the corrected storefront password line, and the page reads "Last updated: December 28, 2026". Deploy dpl_Dmf9KRwUwdPkhPkLHoTQEG1xrtod from commit 40e4628, READY. Checked from outside: the live page has the new section and the corrected line, and the old "one request" wording is gone. Every api/ route gave its usual response, and IndexNow accepted /privacy (HTTP 200).

## support@aeoanalyzers.com

Not set up yet. It needs one step from you first. The domain has no mail servers at all, so it receives no mail today. That includes press@aeoanalyzers.com, which the site and the press releases publish. A forwarding address needs a forwarding service. The free plan of ImprovMX forwards without creating a mailbox and keeps your Gmail address out of public DNS.

1. Go to https://improvmx.com and sign up with the Gmail address the contact form sends to.
2. Add the domain aeoanalyzers.com.
3. Add the alias support, forwarding to that Gmail address. Add press the same way, so press@ starts receiving too.
4. Tell me it is done. Do not change any DNS yourself.

Then I add ImprovMX's two mail records and its SPF line in Vercel DNS. Resend keeps sending from its own subdomain, so the contact form and alerts are not affected. I send one test message to support@ and confirm it reaches your inbox.

## The second Quillfen check (finished 5:17 PM)

**Gemini: 5 of the 9 buyer answers had no web search.** Over all 15 answers, 7 had none: 5 of 9 buyer answers and 2 of 6 by-name answers. Gemini decides for itself whether to use Google Search, and its API has no setting that requires it. The retry ran: I asked Gemini the same buyer question 6 times through the deployed code, and every unsearched answer was asked once more. Gemini searched on 1 of the 6, and the other 5 declined again. These answers are labeled "answered from memory" and are kept out of the citation score, so the result stays honest. This is not a defect, and nothing changes.

**Grok: 2 failed calls on "What is Quillfen Snow Goods?".** Both were timeouts at the 30-second limit. Grok runs many searches on a name it cannot find: the one answer that finished cited 76 sources. The retry ran after the rest of the check, and both calls timed out again. They are shown under "Not counted" and excluded from scores. Grok's key, balance and limits are fine. xAI's own top-up of the prepaid balance ran during the check, which is its normal reload.

**The alert email behaved as fixed.** One email arrived at 5:17 PM, after the retry. The subject was "[SWEEP-ENGINE-FAIL] grok: 2 of 15 answers failed (2 still failed after retry)". It says it was a test citation check on a Shopify development store, that 0 succeeded when asked once more and 2 are excluded, and that the error was a timeout.

**Not changed before you submit.** A longer Grok time limit, or the switch to grok-4.3 already planned after January 1, would likely end these timeouts. Neither is a defect fix, so both wait.

## Flag 9

**Grok time limit.** After you submit, raise the per-call limit for Grok only, from 30 to 60 seconds? The time limit is one setting for all engines today, so Grok alone needs a small code change, a few lines and a test. Recommended default: yes, at the same time as the comparison check.


# 11. December 29: product block publish defect, fixed

## Your answers, recorded

Flag 9: yes, after you submit and at the time of the comparison check, Grok alone goes to 60 seconds. support@ and press@: ImprovMX forwarding to the contact-form Gmail, steps sent in chat; I add the DNS records and send the test after you finish.

## The cause

The app asks Shopify only for read_products and read_content, and Shopify lets an app write its data onto a product or a page only with write access to that product or page. Organization worked because it is saved on the shop itself, which needs no write access; Product and FAQ blocks were saved on the product or page, so Shopify refused them.

## The fix, with the same two permissions

Every block is now saved on the shop as the app's own data, one entry per item: organization, product_ followed by the product number, and faq_ followed by the page number. The theme block reads the same entry on each product page and FAQ page. Remove from my store deletes the same entry. FAQ blocks had the same cause and are fixed in the same change. The install screen, the listing, privacy version 3 and the requirements check do not change: the privacy text says the app "saves it in your store as app data", which is still true.

Also fixed, a line or two each: the note "Publishing starts when your paid plan begins" no longer shows while the tab is loading, and a failed publish or removal now shows a plain message beside the block you pressed.

## Released

Server: commit c76d4bf, Vercel deployment dpl_5vE1ySwsz8QXSFun3Hi8CgyeTYN6, READY. Theme block: app version aeo-analyzers-4, released to users. Every api/ route gave its usual response after the deploy. Gate: typecheck clean, 1109 tests passed, build passed with 6 of 6 pages prerendered, grants check passed.

## Why the earlier checks missed it

Shopify enforces this permission only on its own servers, at the moment of a real write, and no earlier test made a real write to a product. The live test on Quillfen published the Organization block, which works, and no product block was published before the screencast. The AI pre-check reads the listing, the app settings and the requirements, not what happens when a button is pressed. The new test ties three things together: the permissions in the app settings, where the server saves each block, and where the theme block reads it. I broke the fix on purpose once and the test failed, as it should.

## Reviewer instructions and screencast

No step changes. The reviewer still publishes one product block and removes it, and the labels and buttons have the same names.

## Proof on Quillfen Snow Goods

Done December 29, on your word that the test was finished. All three records agree with what you saw.

* App change log (shopify_changes, quillfen-snow-goods): the-collection-snowboard-liquid, product block, published at 4:42:02 PM, removed at 4:42:33 PM and published again at 5:08:40 PM Central, each approved by the same store staff account. The two published entries carry the product's JSON-LD with its own address; the removal carries none. No other product entry since the fix.
* Server log: no failed write to Shopify from 3:00 PM to 6:00 PM Central. A refused write is logged under its own tag and none appears.
* Store's own data: "Published by this app" is not stored by the app. Each time the Structured data tab opens, the server asks Shopify for the app's entries on the shop and shows the label only when the product's entry is there. Your 5:09 PM capture shows that label beside a "Remove from my store" button, read from the store after the second publish. I could not run my own query on the store: the Shopify command-line account is not a staff member on Quillfen.

## Screencast

Recorded and uploaded as an unlisted video: https://youtu.be/5UE-21Recos. 13 minutes 41 seconds, narrated, all five tabs, the product block publishing at 12:38. Paste this link in the screencast field of the submission. Section 4's script and shot list stay as they are.

## Reviewer instructions after today's fixes

Section 5 is correct word for word. Every button and label it names is unchanged in the app: "For testing on a development store", "Start Starter now, without the trial", the approval box and Publish, "One-time setup: allow AEO Analyzers to show on your storefront", "Open my theme and turn it on" and "AEO structured data". Publishing a product block now works, and the card reads On once that published block is found on the product page.

## Demo store blocks

A reviewer does not need either block left published on Quillfen. Reviewers install on their own development store and publish there (section 5, step 5), and with the password they see only Quillfen's storefront, which keeps the theme's own structured data. Removing both matches your decision 2. One effect: with nothing published, Quillfen's setup card shows the note that it can tell once a block is published, instead of On. Publish any block again if you need On for a later recording.

## Audit row with a score and no Why text (item 21, done before submission)

The Why text and the score come from two different places. The score is one of the four fixed parts; the Why text comes from the model's own criteria, which have free names, and each criterion goes under the first part its name matches. On the 4:35 PM home page run the model named a criterion "Content Structure & Clarity". Clarity is checked before Structure, so the note went under Clarity and Structure was left empty. Of the 33 Shopify audits on record, 19 have at least one such empty row (17 Clarity, 2 Structure). The 5:20 PM home page run had all four filled. The same table is on aeoanalyzers.com.

Your answer, December 29 evening: yes, now, before you submit. Done as proposed, in the shared table code, so the Shopify Audit tab and aeoanalyzers.com changed together. A note whose name names two parts goes under both rows, and a scored part still without a note shows "No separate note for this part in this run." "Structured data" counts as the Entity part only, so it no longer reads as page structure. The table is built each time an audit is shown, so saved audits are covered without a new audit. The Word download has no Why column: its table lists the four scores, and every model note is printed under its own heading, so nothing there was empty. Scores, the four parts, the outcome wording check, the permissions, the listing text, the reviewer instructions and the privacy page are unchanged.

Quillfen's 30 saved audits: 19 had a row with a score and no Why text before, none after. Of those 19 rows, 14 now show the model's own note and 5 show the plain line. A new test uses real Quillfen headings, including "Content Structure & Clarity" and a run with no Clarity note; it failed with the old code and passes with the fix. Gate: typecheck clean, 1136 tests passed, build passed with 6 of 6 pages prerendered, grants check passed.

Released: commit f5918fa, Vercel deployment dpl_5gGs7DXEwSSiMWoyMjsfux3wdUiS, READY. The live shared code on aeoanalyzers.com and in the Shopify app carries the new rule, and every api/ route gave its usual response.

Proof on Quillfen: at 6:27 PM Central on December 29 you ran a new audit. The Home page card (score 46) showed a real explanation in all four rows, Entity, Content density, Clarity and Structure. No row was empty and none needed the plain line.

Correction to my check instruction: I wrote that reloading the Audit tab would show the saved 4:35 PM run. It does not. After a reload the Audit tab is empty until an audit is run; the saved audits are stored and listed on the Changes tab. This is after-launch item 22, not fixed now.

Listing picture 02: 02-audit.png in the final set now comes from the 6:27 PM Home page card. The other five pictures and the alt text are unchanged. When I next touch the screenshots\1600x900 folder, I take 02-audit.png from your newest AEO-Shopify-Listing-Screenshots-FINAL.zip and do not rebuild it.

Quillfen allowance: 15 of 15 audited pages had been used, so 0 were left. I removed the 15 December page-audit count entries again, after saving a copy. After: 15 audited pages left, and 1 citation check left, which stays unused.

## Audit allowance reset on Quillfen, for the screencast retake

Before: Starter plan, December period from December 1. 15 of 15 audited pages used, so 0 left. 2 of 3 citation checks used, so 1 left. I removed only the 15 December page-audit count entries for quillfen-snow-goods, after saving a copy. Plan limits, the code that enforces them and the citation check count are unchanged, and the audit results on the Audit tab are kept. After: 15 audited pages left and 1 citation check left, which stays unused.

## Audit wording: no promised or predicted outcomes

Fixed in the shared audit code, so the Shopify app and aeoanalyzers.com changed together: commit c685570, Vercel deployment dpl_46WuS7vwvM4MtxrhHW6guG2caiH5, READY. The scoring instructions now ask for what the page has, what it lacks and what to add, with "so that answer engines can ..." where a reason is needed. A check on the finished text rewrites any sentence that predicts an outcome, and removes it if it cannot be rewritten. It covers the summary, the Why text, What to change on this page and the checklist. It runs on every new audit, when a Shopify audit is saved, when saved Shopify audits are shown, and when a saved audit opens on aeoanalyzers.com, so the Word download is covered too. Scores and the four parts do not change. Of the 15 Quillfen audits on record, 22 fields had such wording before and none after. A new test checks real sentences before and after, and it failed when I switched the check off. No Quillfen audit or citation check was used.

Three lines from the Quillfen home page audit, before and after:

1. Before: "To become a primary Source of Truth for answer engines, the site can expand entity details by integrating Product schema for featured items, ..." After: "The site can expand entity details by integrating Product schema for featured items, ..."
2. Before: "Adding Product schema markup for featured snowboards on the homepage will help search engines parse inventory details directly." After: "Add Product schema markup for featured snowboards on the homepage so that answer engines can parse inventory details directly."
3. Before: "Adding technical specifications such as board length, flex rating, core material, and sidecut radius will increase citable data density." After: "Add technical specifications such as board length, flex rating, core material, and sidecut radius."

## support@ and press@ mail

DNS added in Vercel on December 29: MX mx1.improvmx.com (10) and mx2.improvmx.com (20), and the root SPF line for ImprovMX. Both are live at Vercel and at Google's public resolver. Test messages to support@, press@ and an address with no alias bounced at 3:29 PM Central with "Relay not permitted": ImprovMX did not yet have aeoanalyzers.com on an account. I test again once the ImprovMX sign-up is done.

## Proof records at 3:40 PM Central

The change log for quillfen-snow-goods has no product publish or removal since the fix went live. The last entries are the Organization removal and publish at 2:58 PM, before the fix.

## Mail decision, December 29 evening

ImprovMX is not used for aeoanalyzers.com: the free plan allows one domain, which bookmobile.app already uses, and ImprovMX refused aeoanalyzers.com. I removed the three records added today (the two ImprovMX mail server records and the root SPF line). The domain's DNS is back to this morning's nine records: the Google verification record, the three records the site sends mail through (resend._domainkey, and the send subdomain's SPF and mail server records), three CAA records and two Vercel address records. Fresh lookups at Vercel's name server, Google (8.8.8.8) and Cloudflare (1.1.1.1) show no mail server record for aeoanalyzers.com, and the only root TXT record is the Google verification. No more test messages are sent from your Gmail. The listing's support email is support@pigenai.com. Nothing in the Shopify app, the listing text, the reviewer instructions or the privacy page shows support@aeoanalyzers.com; only this close-out named it. After you submit, I propose moving the DNS for aeoanalyzers.com to your Cloudflare account so Email Routing can forward support@ and press@.

The proof records note above stands as a record of what the change log showed at 3:40 PM. The proof itself is filled in only when you say the test is done.

## Hold until Shopify approves (December 29 evening)

From now until Shopify approves the app, no change to the Shopify app or to the code it shares with aeoanalyzers.com, unless a Shopify reviewer asks for one or you say so. Reviewers test during that time. Waiting as well: the Grok comparison check and model switch, the Grok time limit (Flag 9), the Cloudflare DNS proposal for aeoanalyzers.com, WO-AEO-STRATEGY-SUMMARY-001 Rev A, and after-launch items 22 to 25 (the Audit tab keeping its last result, an audit download, a password field on the Structured data tab, and the guided path with a trustworthy before and after; findings and sizes are in the after-launch list). You fill in the listing form and press Submit yourself.

## Pricing method before submit (December 29 night)

**Recommendation: select Manual pricing (legacy).** The app already charges through the Billing API, and that works with no code change. The reviewer's no-trial test charge is possible only with manual pricing.

Answers to the pricing check:

1. **Who turned on Shopify App Pricing.** Not me. I have no access to the Partner Dashboard, and I never changed a pricing setting. Shopify's documentation says App Pricing is "the default for new public apps", so it was most likely on when the listing was created. I can't tell you the date. The shopify-test private plan at 0 USD is the test plan Shopify's documentation describes in the Private plans section. Nothing in the app's code names it or uses it.
2. **What a new charge does with App Pricing on.** Shopify's documentation says: "Once you opt in to Shopify App Pricing, you can't create new recurring application charges using the Billing API." It doesn't publish the exact error text. The app shows Shopify's refusal word for word as "Shopify: ..." in place of the approval page. That affects Starter, Growth and the development store no-trial test charge alike, so the reviewer's step 2 would fail. I could not run the real test myself. The Shopify command line tool refused both development stores ("you don't have access to this dev store"), and the stores' access keys can be read only by the live server. Server logs from the last 48 hours show no refused charge. The test below needs your clicks after you switch.
3. **A plan bought on Shopify's own plan page.** The app reads the store's active subscription in api/shopify.ts (the query at line 46, used at lines 53 to 55). src/lib/shopifyPlans.ts then turns the subscription name into Starter or Growth (planFromSubscriptionName) and sets the allowances (standing). A plan named "Starter" or "Growth" would get 15 pages and 3 checks, or 50 and 8. But Shopify's App Pricing pages say not to rely on that query for App Pricing plans, and they offer no way to skip the trial for one store. So under App Pricing the reviewer would sit in the 7-day trial with no citation check and no publishing. Fixing that is code, a deploy and a new test, during the hold.
4. **Recommendation: A, Manual pricing (legacy).**
* Your Settings page shows this option, described as "Define pricing plans in code with the Billing API, and host your own pricing page".
* It needs no code change. The live setting is already "Billing API".
* Under manual pricing the plans shown on the listing are only for display. The charge itself comes from the code.
* The Yearly default billing frequency belongs to App Pricing and no longer applies once you switch.
5. **Prices.** Unchanged: Starter 49 USD a month, Growth 129 USD a month, 7-day free trial on both, 15 pages and 3 checks on Starter, 50 and 8 on Growth, five engines on both.
6. **Code change.** None for the switch.

**One finding to decide before Submit.** The live setting that marks every charge as a test charge has been on since December 24, when I set it for testing. It has not been changed since. Left on, a real merchant who installs after approval would approve a test charge and never be billed. The fix is one line, so that development stores always get a test charge and real stores a real one, plus a test and one deploy, about 20 minutes. **Should I make it now, before Submit? Default: yes.** No: it waits until after approval, and merchants who install before it goes out are not billed.

**What to enter on the listing (Manual pricing).**

Plan 1:
* Display name: Starter
* Price: 49 USD, billed every month
* Free trial: 7 days
* Feature lines:
* 15 audited pages a month
* 3 citation checks a month, five answer engines
* Publish the structured data blocks you approve
* The free trial covers the audit of your home page and top five products

Plan 2:
* Display name: Growth
* Price: 129 USD, billed every month
* Free trial: 7 days
* Feature lines:
* 50 audited pages a month
* 8 citation checks a month, five answer engines
* Publish the structured data blocks you approve
* The free trial covers the audit of your home page and top five products

**Proof after you switch (your clicks, then I read the server log and the store records).**
1. On the AEO Analyzers Test Store, open the app, go to Change plan and choose Growth. Approve the test charge if Shopify shows one. This makes a brand new Billing API charge.
2. For a fresh install: in the Partner Dashboard, create a new development store, install AEO Analyzers on it, click "Start Starter now, without the trial", approve the test charge, then run one audit.
3. Tell me the time of each step. I report what Shopify returned from the server log and the store's subscription record.

The reviewer instructions need no change if the test passes.

## Test charge only for development stores (December 29 night, done before submission)

You said yes. Released as one change set and one deploy: commit 35dc610, deployment dpl_3GTFG8gC18fiS6Q6sNehcmKmSjCR, READY in production.

* A development store always gets a test charge. That is a store Shopify marks as a development store, or a store on our per-store test list (the hosting setting SHOPIFY_NO_TRIAL_SHOPS). Every other store gets a real charge.
* The global December 24 test setting is no longer read. The per-store list was already what made the reviewer path work, so the box "For testing on a development store" and the no-trial test charge behave as before for every store on it.
* Prices, the trial rule, allowances, wording and screens are unchanged.
* Gate: tsc 0, 1142 tests passed and 4 skipped, build 0, grants check 0. The 6 new tests failed against the old code and pass now. Every api route answered POST {} with its usual code.
* Quillfen Snow Goods and the AEO Analyzers Test Store are unaffected. Both stay on Starter, ACTIVE, and both are on the per-store list, so any new charge on them is still a test charge.

**Marking a store that is not a development store as a test store:**
1. Open vercel.com, project aeo-app1, Settings, Environment Variables.
2. Find SHOPIFY_NO_TRIAL_SHOPS and choose Edit. The value is hidden, so type the whole list again: aeo-analyzers-test-store.myshopify.com,quillfen-snow-goods.myshopify.com,THE-STORE.myshopify.com (the reviewer's store address, commas and no spaces).
3. Save.
4. Open Deployments, choose the top Production deployment, open its menu and choose Redeploy. A saved setting takes effect only after a redeploy.
5. When it shows Ready, ask the reviewer to reload the app. The box appears on the Overview tab.

You can also send me the store address and I do steps 1 to 5.

The reviewer instructions stay word for word as they are.

## Pricing method and billing proof (December 30, Central)

**Pricing method:** Manual pricing (legacy). Public plans on the listing:
* starter: 49 USD a month, 7-day trial
* growth: 129 USD a month, 7-day trial

The listing's feature lines are limited to 40 characters. They read "3 citation checks a month, 5 engines" (8 on growth), "Publish structured data you approve" and "Free trial covers a 6-page audit". The app's plan cards say the same at greater length. After-launch item 27 keeps the two in step.

**Release:** commit 35dc610, deployment dpl_3GTFG8gC18fiS6Q6sNehcmKmSjCR. Test charges go only to development stores.

**Development stores on record:**
* AEO Analyzers Test Store (aeo-analyzers-test-store.myshopify.com), on the per-store test list.
* Quillfen Snow Goods (quillfen-snow-goods.myshopify.com), on the per-store test list.
* AEO Review Proof (aeo-review-proof.myshopify.com), created December 30 at 12:28 AM. It is deliberately not on the per-store list. It proves the path a reviewer's store takes, recognised by Shopify's own development store mark.

**Proof, checked against the store records and the server log:**
* Test Store, 12:23 AM, Change plan to Growth: charge 76224266394. The 2-day trial is correct. The store's first plan began December 24, so the one-trial rule left 2 of the 7 days.
* Test Store, 12:25 AM, Starter without the trial: charge 76224299162. The record shows Starter, ACTIVE, subscription 76224299162, not in trial, updated 12:25 AM. The Growth charge before it was replaced, as expected.
* AEO Review Proof, installed 12:32 AM (record 12:32:30 AM).
* AEO Review Proof, 12:33 AM, Starter without the trial: charge 26216923220. The record shows Starter, ACTIVE, subscription 26216923220, not in trial.
* AEO Review Proof audit, 12:36 to 12:37 AM: 6 page audits counted, the home page and 5 products. The run without the password at 12:35 AM counted none. Home page 54 (Entity 55, Content density 50, Clarity 50, Structure 60). Products 42, 47, 54, 45, 44.
* Server log, 12:20 to 12:40 AM: no errors and no refused charge. Every audit call ran on the new deployment.

**Test charges:** all three were test charges. Shopify's approval page said so each time. The store records don't keep the test flag, so the server side rests on the code path. The "For testing on a development store" box and the test flag use the same check. The box appeared on both stores, so the same check marked each charge as a test.

**Where the records differ from your notes:**
* After the 12:36 AM audit the page count for AEO Review Proof is 6 of 15, not 0. The audit ran the home page and 5 products.
* The two lines on the install page match the two read-only permissions in the app's settings, read_products and read_content (blog contributors come with read_content). The settings ask for no other permission.

Shopify approval is pending. The hold is back on until Shopify approves, unless a reviewer asks for a change.
