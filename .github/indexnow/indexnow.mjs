#!/usr/bin/env node
// IndexNow ping after a production deploy (WO-PORTFOLIO-SEARCH-CONSOLE-001).
//
// Sends only URLs that are new or changed since the last successful run, so engines are told
// about real changes and nothing else. "Changed" means the page's visible text changed: each
// sitemap URL is fetched, scripts, styles and tags are stripped, and the remaining text is
// hashed. The hashes are kept between runs in .indexnow-snapshot/ (the workflow stores it as an artifact).
// On the very first run for a host every URL is new to IndexNow, so all are sent once.
//
// Config (environment):
//   INDEXNOW_SITES     host=sitemapUrl[|sitemapUrl...][;host2=...]
//   INDEXNOW_KEY_FILE  repo path of the key file served at the site root (<key>.txt)
//   INDEXNOW_BASELINE  "1" to record a first snapshot without sending (host already pinged before)
// Exits non-zero when IndexNow does not accept a submission, so a failed ping is visible.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename } from 'node:path';

const KEY = basename(process.env.INDEXNOW_KEY_FILE || '', '.txt');
if (!/^[a-f0-9]{32}$/.test(KEY)) { console.error('indexnow: INDEXNOW_KEY_FILE must name a <32 hex>.txt file'); process.exit(1); }
const SITES = (process.env.INDEXNOW_SITES || '').split(';').filter(Boolean).map((s) => {
  const [host, maps] = s.split('=');
  return { host: host.trim(), sitemaps: maps.split('|').map((m) => m.trim()) };
});
const UA = { 'User-Agent': 'PIGENAI-IndexNow/1.0 (+https://pigenai.com)' };
const T = (ms) => AbortSignal.timeout(ms);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function text(url) {
  const r = await fetch(url, { headers: UA, signal: T(30000), redirect: 'follow' });
  if (!r.ok) throw new Error(`${url} -> HTTP ${r.status}`);
  return r.text();
}
async function sitemapUrls(url, depth = 0) {
  const xml = await text(url);
  const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  if (/<sitemapindex/i.test(xml) && depth < 2) return (await Promise.all(locs.map((l) => sitemapUrls(l, depth + 1)))).flat();
  // Page URLs only: skip image/video locs listed inside <image:image> blocks.
  return [...xml.matchAll(/<url>\s*<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
}
const visible = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
  .replace(/<title>([\s\S]*?)<\/title>/i, ' $1 ')
  .replace(/<meta[^>]+name="description"[^>]+content="([^"]*)"[^>]*>/i, ' $1 ')
  .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

async function waitForKey(host) {
  for (let i = 0; i < 20; i++) {
    try { if ((await text(`https://${host}/${KEY}.txt`)).trim() === KEY) return; } catch {}
    await sleep(15000);
  }
  throw new Error(`key file not served at https://${host}/ after 5 minutes`);
}

let failed = false;
mkdirSync('.indexnow-snapshot', { recursive: true });
for (const { host, sitemaps } of SITES) {
  const snapPath = `.indexnow-snapshot/${host}.json`;
  const had = existsSync(snapPath);
  const prev = had ? JSON.parse(readFileSync(snapPath, 'utf8')) : {};
  await waitForKey(host);
  const urls = [...new Set((await Promise.all(sitemaps.map((s) => sitemapUrls(s)))).flat())].filter((u) => new URL(u).host === host);
  const next = {}; const changed = [];
  for (let i = 0; i < urls.length; i += 6) {
    await Promise.all(urls.slice(i, i + 6).map(async (u) => {
      try {
        const h = createHash('sha256').update(visible(await text(u))).digest('hex');
        next[u] = h;
        if (prev[u] !== h) changed.push(u);
      } catch (e) { if (prev[u]) next[u] = prev[u]; console.log(`indexnow: skipped ${u} (${e.message})`); }
    }));
  }
  if (!had && process.env.INDEXNOW_BASELINE === '1') {
    writeFileSync(snapPath, JSON.stringify(next));
    console.log(`indexnow: ${host}: baseline of ${urls.length} URLs recorded, nothing sent`);
    continue;
  }
  if (!changed.length) { writeFileSync(snapPath, JSON.stringify(next)); console.log(`indexnow: ${host}: ${urls.length} URLs, none new or changed, nothing sent`); continue; }
  let ok = true;
  for (let i = 0; i < changed.length; i += 10000) {
    const urlList = changed.slice(i, i + 10000);
    const res = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST', signal: T(30000),
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host, key: KEY, keyLocation: `https://${host}/${KEY}.txt`, urlList }),
    });
    const accepted = res.status === 200 || res.status === 202;
    console.log(`indexnow: ${host}: HTTP ${res.status} ${accepted ? 'accepted' : 'NOT accepted'} for ${urlList.length} ${had ? 'new or changed' : 'first-submission'} URL(s) of ${urls.length}`);
    urlList.forEach((u) => console.log(`  ${u}`));
    if (!accepted) { ok = false; console.log(await res.text().catch(() => '')); }
  }
  // Only a fully accepted run moves the snapshot forward, so rejected URLs are retried next deploy.
  if (ok) writeFileSync(snapPath, JSON.stringify(next)); else failed = true;
}
process.exit(failed ? 1 : 0);
