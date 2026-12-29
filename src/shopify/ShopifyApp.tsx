// WO-AEO-SHOPIFY-001: the Shopify embedded app.
//
// Five views: Overview (plan and what is left this period), Audit (AEO score with reasons for the
// home page and top products), Structured data (preview, approve, publish, remove), Citation
// check (real answers from the answer engines, every answer kept with its sources) and Changes
// (the dated log). Every count is shown with its sample size; no percentage stands alone.
import { useEffect, useMemo, useState } from 'react';
import { analyzeWebsite, setLlmAuth, type AnalysisResult } from '../services/geminiService';
import { storeRecommendation, splitStoreWide } from '../lib/shopifyHtml';
import { draftQuestions, type CatalogItem } from '../lib/shopifyQuestions';
import { scoreRows } from '../lib/scoreRows';
import { sourceLabel, firstSources } from '../lib/sourceDisplay';
import { foundByName, isModelPrior } from '../lib/citationSweep';
import { summarizeCheck, checkMarkdown, byNameOutcome } from '../lib/shopifyCheckSummary';
import { call, idToken, toast } from './api';

type View = 'overview' | 'audit' | 'data' | 'check' | 'changes';
interface Session {
  shop: string; name: string; url: string;
  standing: { plan: 'starter' | 'growth' | 'none'; inTrial: boolean; trialEndsAt: string | null; rules: { label: string; pagesPerPeriod: number; checksPerPeriod: number; canPublish: boolean } };
  usage: { since: string; pages: number; checks: number; pagesCap: number; checksCap: number };
  plans: Record<'starter' | 'growth', { label: string; priceUsd: number; pagesPerPeriod: number; checksPerPeriod: number }>;
  trialDays: number; apiKey: string; embedHandle: string; noTrialTest?: boolean;
  progress?: { audited: boolean; checked: boolean; published: boolean };
}
interface PageRow { url: string; type: string; title: string; handle?: string; productType?: string }
interface AuditRow { url: string; title: string; type: string; status: 'waiting' | 'running' | 'done' | 'error'; result?: AnalysisResult; error?: string }

const ENGINE: Record<string, string> = { openai: 'ChatGPT', claude: 'Claude', perplexity: 'Perplexity', gemini: 'Gemini', grok: 'Grok' };
const fmtDate = (s: string) => new Date(s).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

const dayLocal = (s: string) => new Date(s).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
const dayUtc = (s: string) => new Date(s).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** What the usage counts cover, in words a merchant reads. The window itself (periodStart) is unchanged:
 *  the trial counts from the subscription; the first paid month from the day the trial ended; after
 *  that, the calendar month, which starts on the 1st (UTC, so it is shown as a UTC date, never as
 *  the evening before in the merchant's time zone). */
export function usageWindow(st: { inTrial: boolean; trialEndsAt: string | null }, since: string): { label: string; reset: string | null } {
  if (st.inTrial) return { label: `in your free trial (since ${dayLocal(since)})`, reset: null };
  if (st.trialEndsAt && Date.parse(st.trialEndsAt) === Date.parse(since)) {
    return { label: `since your paid plan began on ${dayLocal(since)}`, reset: 'Allowances reset on the 1st of each month.' };
  }
  return { label: `this month (since ${dayUtc(since)})`, reset: 'Allowances reset on the 1st of each month.' };
}

const CSS = `
:root{--ink:#1a1a1a;--muted:#3d3d3d;--line:#d4d4d4;--bg:#f1f1f1;--card:#fff;--accent:#1f5199;--ok:#0b5d1e;--warn:#7a4b00;--bad:#8e1f0b}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
.wrap{max-width:1040px;margin:0 auto;padding:16px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:16px;margin:0 0 8px}h3{font-size:14px;margin:12px 0 4px}
.sub{color:var(--muted);margin:0 0 16px}
.tabs{display:flex;flex-wrap:wrap;gap:4px;margin:0 0 16px;border-bottom:1px solid var(--line)}
.tabs button{background:none;border:0;border-bottom:3px solid transparent;padding:8px 12px;font:inherit;color:var(--muted);cursor:pointer}
.tabs button[aria-current=page]{color:var(--ink);border-bottom-color:var(--accent);font-weight:600}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px;margin:0 0 12px}
.row{display:flex;gap:12px;flex-wrap:wrap;align-items:center}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.btn{background:var(--accent);color:#fff;border:0;border-radius:8px;padding:8px 14px;font:inherit;font-weight:600;cursor:pointer}
.btn.secondary{background:#fff;color:var(--ink);border:1px solid #8a8a8a}
.btn:disabled{background:#c9c9c9;color:#1a1a1a;cursor:not-allowed}
.pill{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600;background:#e4e4e4;color:var(--ink)}
.pill.ok{background:#d5f0db;color:var(--ok)}.pill.warn{background:#ffe8c2;color:var(--warn)}.pill.bad{background:#fde0d9;color:var(--bad)}
.score{font-size:32px;font-weight:700}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:8px;border-bottom:1px solid var(--line);vertical-align:top}th{font-size:12px;color:var(--muted)}
pre{background:#f6f6f6;border:1px solid var(--line);border-radius:8px;padding:12px;overflow:auto;max-height:280px;font-size:12px}
.note{color:var(--muted);font-size:13px}
.status{background:#eef3fb;border-left:4px solid var(--accent);border-radius:8px;padding:10px 14px}.status p{margin:0;font-size:16px;font-weight:600;color:var(--ink)}.status p+p{margin-top:4px}
.devtest{margin:16px 0 4px;border:2px dashed var(--warn);background:#fff6e5;border-radius:10px;padding:14px 16px}.devtest h3{margin:0 0 6px;font-size:15px;color:var(--ink)}.devtest p{margin:0 0 12px;color:var(--ink)}
.linkbtn{background:none;border:0;padding:0;font:inherit;font-weight:600;color:var(--accent);text-decoration:underline;cursor:pointer}
.card.notice{background:#fff6e5;border-color:var(--warn)}.card.notice p{margin:0;color:var(--ink)}
.card.setup{border:2px solid var(--accent)}.card.setup p{color:var(--ink)}.card.setup ol{margin:8px 0 14px}
a.btn{display:inline-block;text-decoration:none}
.card.start{border-left:4px solid var(--accent)}
.btn.big{font-size:15px;padding:11px 20px;box-shadow:0 1px 3px rgba(0,0,0,.25)}
.card.current{border:2px solid var(--accent)}.current-label{color:var(--accent);font-weight:700;font-size:13px;margin:0 0 6px}
.err{color:var(--bad);font-weight:600}
.pwrow{display:flex;gap:8px;align-items:center}.pwrow input{flex:1}
.progress{margin-top:12px}.progress .bar{height:6px;background:#dfe3e8;border-radius:3px;overflow:hidden}.progress .bar span{display:block;height:100%;width:35%;background:var(--accent);border-radius:3px;animation:slide 1.6s ease-in-out infinite}@keyframes slide{0%{transform:translateX(-100%)}100%{transform:translateX(290%)}}@media (prefers-reduced-motion:reduce){.progress .bar span{animation:none;width:100%;opacity:.5}}
input[type=text],input[type=password],textarea{width:100%;font:inherit;padding:8px;border:1px solid #8a8a8a;border-radius:8px;color:var(--ink);background:#fff}
label{font-weight:600;display:block;margin:8px 0 4px}
details summary{cursor:pointer;font-weight:600}
`;

export function ShopifyApp() {
  const [view, setView] = useState<View>('overview');
  const [s, setS] = useState<Session | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [embed, setEmbed] = useState<'on' | 'off' | 'unknown' | undefined>(undefined);
  // A tab, once opened, stays mounted (hidden) so a running audit or citation check keeps its
  // progress and result when the merchant looks at another tab.
  const [seen, setSeen] = useState<Set<View>>(new Set(['overview']));
  const [running, setRunning] = useState<Partial<Record<View, boolean>>>({});
  const go = (v: View) => { setView(v); setSeen((x) => new Set(x).add(v)); };
  const runningFor = (v: View) => (on: boolean) => setRunning((r) => ({ ...r, [v]: on }));

  const load = () => call<Session>('session').then(setS).catch((e) => setErr(e.message));
  useEffect(() => {
    setLlmAuth(async () => ({ token: await idToken() }));
    load();
  }, []);

  if (err) return <Shell><div className="card"><p className="err">{err}</p></div></Shell>;
  if (!s) return <Shell><div className="card"><p>Loading your store…</p></div></Shell>;

  const st = s.standing;
  return (
    <Shell>
      <h1>AEO Analyzers</h1>
      <nav className="tabs" aria-label="Sections">
        {([['overview', 'Overview'], ['audit', 'Audit'], ['data', 'Structured data'], ['check', 'Citation check'], ['changes', 'Changes']] as [View, string][]).map(([v, l]) => (
          <button key={v} aria-current={view === v ? 'page' : undefined} onClick={() => go(v)}>{l}{running[v] ? ' (running)' : ''}</button>
        ))}
      </nav>
      {st.plan === 'none' && view !== 'overview' ? <PlanPicker s={s} /> : null}
      {view === 'overview' && <Overview s={s} onPlan={load} go={go} embed={embed} />}
      {Object.entries(running).some(([v, on]) => on && v !== view) && <p className="note" role="status">{running.check && view !== 'check' ? 'Your citation check is still running. ' : ''}{running.audit && view !== 'audit' ? 'Your audit is still running. ' : ''}Switching tabs does not stop it, and its results will be on its tab.</p>}
      {seen.has('audit') && st.plan !== 'none' && <div hidden={view !== 'audit'}><Audit s={s} password={password} setPassword={setPassword} onDone={load} onRunning={runningFor('audit')} /></div>}
      {seen.has('data') && st.plan !== 'none' && <div hidden={view !== 'data'}><StructuredData s={s} password={password} visible={view === 'data'} onEmbed={setEmbed} /></div>}
      {seen.has('check') && st.plan !== 'none' && <div hidden={view !== 'check'}><Check s={s} onDone={load} onRunning={runningFor('check')} /></div>}
      {view === 'changes' && <Changes />}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <><style>{CSS}</style><main className="wrap">{children}</main></>;
}

export function Overview({ s, onPlan, go = () => {}, plansOpen = false, embed }: { s: Session; onPlan: () => void; go?: (v: 'audit' | 'check' | 'data') => void; plansOpen?: boolean; embed?: 'on' | 'off' | 'unknown' }) {
  const st = s.standing, u = s.usage;
  const [showPlans, setShowPlans] = useState(plansOpen);
  if (st.plan === 'none') return <><WhatItDoes /><PlanPicker s={s} /></>;
  const win = usageWindow(st, u.since);
  const next = nextStep(s);
  return (
    <>
      <WhatItDoes />
      <div className="card">
        <div className="status" role="status">
          <p>You are subscribed to the {s.plans[st.plan].label} plan.</p>
          {st.inTrial && st.trialEndsAt && <p>Your free trial runs until {fmtDate(st.trialEndsAt)}.</p>}
        </div>
        <div className="grid" style={{ marginTop: 12 }}>
          <div><div className="note">Audited pages {win.label}</div><div className="score">{u.pages} of {u.pagesCap}</div></div>
          <div><div className="note">Citation checks {win.label}</div><div className="score">{u.checks} of {u.checksCap}</div></div>
          <div><div className="note">Publishing structured data</div><div className="score" style={{ fontSize: 20 }}>{st.rules.canPublish ? 'Available' : 'Starts after the trial'}</div></div>
        </div>
        {win.reset && <p className="note">{win.reset}</p>}
        {st.inTrial && <p className="note">The free trial covers the audit of your home page and top five product pages. Citation checks and publishing begin when your paid plan starts.</p>}
      </div>
      <div className="card start">
        <h2>Start here</h2>
        <p>{next.why}</p>
        <button className="btn big" onClick={() => go(next.tab)}>{next.label}</button>
        {next.note && <p className="note" style={{ marginTop: 8 }}>{next.note}</p>}
      </div>
      <DevTestBox s={s} />
      <ThemeSwitch s={s} state={embed} />
      <div className="card">
        <h2>Keeping track</h2>
        <p>The Changes tab records what was published and when, so the next citation check can be read against it.</p>
      </div>
      <div className="card" style={{ marginTop: 32 }}>
        <button className="linkbtn" aria-expanded={showPlans} aria-controls="plan-cards" onClick={() => setShowPlans((x) => !x)}>{showPlans ? 'Hide plans' : 'Change plan'}</button>
        {showPlans && <div id="plan-cards" style={{ marginTop: 12 }}><PlanButtons s={s} onDone={onPlan} devTest={false} /></div>}
      </div>
    </>
  );
}

/** The one next step on the Overview, from what the store has done: audit, then check, then publish. */
export function nextStep(s: Pick<Session, 'progress' | 'standing'>): { tab: 'audit' | 'check' | 'data'; label: string; why: string; note: string | null } {
  const p = s.progress || { audited: false, checked: false, published: false };
  if (!p.audited) return { tab: 'audit', label: 'Run your audit', why: 'Score your home page and top products, with the reasons behind each score.', note: null };
  if (!p.checked) return { tab: 'check', label: 'Run a citation check', why: 'Ask the answer engines your buyers\u2019 questions and see whether your store is named.', note: s.standing.inTrial ? 'Citation checks begin when your paid plan starts.' : null };
  return { tab: 'data', label: 'Review structured data', why: 'Review the Product, Organization and FAQ structured data built from your store, and publish the blocks you approve.', note: s.standing.rules.canPublish ? null : 'Publishing begins when your paid plan starts.' };
}

/** Development stores only (noTrialTest), and only before a paid plan with no trial. */
function DevTestBox({ s }: { s: Session }) {
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState<string | null>(null);
  if (!s.noTrialTest || !(s.standing.plan === 'none' || s.standing.inTrial)) return null;
  const start = async () => {
    setBusy(true); setE(null);
    try {
      const { confirmationUrl } = await call<{ confirmationUrl: string }>('subscribe', { plan: 'starter', trial: false });
      window.open(confirmationUrl, '_top');
    } catch (x: any) { setE(x.message); setBusy(false); }
  };
  return (
    <section className="devtest" aria-labelledby="devtest-title">
      <h3 id="devtest-title">For testing on a development store</h3>
      <p>The free trial covers the audit only. To test citation checks and publishing now, start the Starter plan without the trial. This is a test charge and nothing is billed.</p>
      <button className="btn big" disabled={busy} onClick={start}>{busy ? 'Opening Shopify\u2026' : 'Start Starter now, without the trial'}</button>
      {e && <p className="err">{e}</p>}
    </section>
  );
}

/** The one-time theme switch (the app embed), on the Overview and at the top of the Structured data tab.
 *  The state comes from the storefront itself (no extra permission): known only once a published block
 *  could be looked for on a page the app can read. */
export function ThemeSwitch({ s, state }: { s: Pick<Session, 'shop' | 'apiKey' | 'embedHandle'>; state?: 'on' | 'off' | 'unknown' }) {
  const href = `https://${s.shop}/admin/themes/current/editor?context=apps&template=index&activateAppId=${s.apiKey}/${s.embedHandle}`;
  const on = state === 'on';
  return (
    <section className="card setup" aria-labelledby="setup-title">
      <div className="row">
        <h2 id="setup-title" style={{ margin: 0 }}>One-time setup: allow AEO Analyzers to show on your storefront</h2>
        {on && <span className="pill ok">On</span>}
        {state === 'off' && <span className="pill warn">Not on yet</span>}
      </div>
      <p>Shopify does not let any app add anything to your public pages until you switch it on in your theme. Publish means you approve a block. This switch means the app may place your approved blocks on your pages. Both must be on, or nothing reaches your storefront.</p>
      {!on && <p className="note">Already switched it on? You can ignore this card.</p>}
      {!on && (
        <>
          <ol>
            <li>Press the button below. Shopify&apos;s theme editor opens on App embeds.</li>
            <li>Turn on the switch beside AEO structured data.</li>
            <li>Press Save at the top right. When Save turns grey, it is saved.</li>
          </ol>
          <a className="btn big" href={href} target="_top">Open my theme and turn it on</a>
        </>
      )}
      {on && <p className="note">Your approved blocks were found on your storefront. To change it later, <a href={href} target="_top">open the theme editor</a>.</p>}
      {state === 'off' && <p className="note" style={{ marginTop: 8 }}>A block you published was not found on your storefront. If you just switched it on and saved, it can take a few minutes to appear.</p>}
      {state === 'unknown' && <p className="note" style={{ marginTop: 8 }}>The app can tell whether it is on once a block is published and your storefront can be read.</p>}
    </section>
  );
}

/** The top card on the Overview: what the app does, in three steps. No promised outcomes. */
export function WhatItDoes() {
  return (
    <section className="card" aria-labelledby="what-title">
      <h2 id="what-title">What AEO Analyzers does for your store</h2>
      <ol>
        <li><strong>Audit.</strong> Scores how ready your pages are for AI answer engines to read, and tells you what to change.</li>
        <li><strong>Citation check.</strong> Asks five answer engines your buyers&apos; questions and shows whether they name your store, and which sources they cite.</li>
        <li><strong>Publish.</strong> Places structured data on your storefront for you, one block at a time, built only from what your store already says.</li>
      </ol>
      <p style={{ margin: 0 }}>You stay in control. Nothing is published until you approve it, and you switch the app on in your theme once.</p>
    </section>
  );
}

function PlanPicker({ s }: { s: Session }) {
  return (
    <div className="card">
      <h2>Choose a plan to begin</h2>
      <p>Both plans start with a {s.trialDays}-day free trial. The trial covers the audit of your home page and top five product pages. Citation checks and publishing begin when the paid plan starts. You can change or cancel at any time from this page.</p>
      <PlanButtons s={s} />
    </div>
  );
}

function PlanButtons({ s, onDone, devTest = true }: { s: Session; onDone?: () => void; devTest?: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [e, setE] = useState<string | null>(null);
  const choose = async (plan: 'starter' | 'growth', trial = true) => {
    setBusy(plan); setE(null);
    try {
      const { confirmationUrl } = await call<{ confirmationUrl: string }>('subscribe', trial ? { plan } : { plan, trial: false });
      window.open(confirmationUrl, '_top');
    } catch (x: any) { setE(x.message); setBusy(null); onDone?.(); }
  };
  return (
    <>
      <div className="grid">
        {(['starter', 'growth'] as const).map((k) => {
          const p = s.plans[k];
          const current = s.standing.plan === k;
          return (
            <div key={k} className={current ? 'card current' : 'card'} style={{ margin: 0 }}>
              {current && <div className="current-label">Your current plan</div>}
              <h3 style={{ marginTop: 0 }}>{p.label}</h3>
              <div className="score" style={{ fontSize: 24 }}>{p.priceUsd} USD a month</div>
              <ul>
                <li>{p.pagesPerPeriod} audited pages a month</li>
                <li>{p.checksPerPeriod} citation checks a month (Starter and Growth checks both ask five answer engines)</li>
                <li>Product, Organization and FAQ structured data, published on your approval</li>
                <li>{s.trialDays}-day free trial (the audit)</li>
              </ul>
              <button className="btn" disabled={!!busy || current} onClick={() => choose(k)}>{current ? 'Your current plan' : busy === k ? 'Opening Shopify…' : `Choose ${p.label}`}</button>
            </div>
          );
        })}
      </div>
      {devTest && <DevTestBox s={s} />}
      {e && <p className="err">{e}</p>}
      <p className="note">Charges are made by Shopify and appear on your Shopify bill. Monthly caps are hard limits: nothing runs past them.</p>
      <p className="note">After you approve a plan in Shopify, it can take a few seconds to show here. If you still see your old plan, reload the app.</p>
    </>
  );
}

function Audit({ s, password, setPassword, onDone, onRunning }: { s: Session; password: string; setPassword: (p: string) => void; onDone: () => void; onRunning: (on: boolean) => void }) {
  const [showPw, setShowPw] = useState(false);
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [need, setNeed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { onRunning(busy); }, [busy]);
  const [e, setE] = useState<string | null>(null);
  const left = s.usage.pagesCap - s.usage.pages;

  const run = async () => {
    setBusy(true); setE(null);
    try {
      const { pages } = await call<{ pages: PageRow[] }>('products', { count: 5 });
      const todo = pages.slice(0, Math.max(0, left));
      if (!todo.length) { setE('There are no audited pages left in this period.'); setBusy(false); return; }
      const list: AuditRow[] = todo.map((p) => ({ url: p.url, title: p.title, type: p.type, status: 'waiting' }));
      setRows(list);
      // Score up to three pages at a time. The first page runs alone so a locked store stops at once.
      let stop = false;
      const one = async (i: number) => {
        if (stop) return;
        const p = list[i];
        setRows((r) => r.map((x, k) => (k === i ? { ...x, status: 'running' } : x)));
        try {
          const page = await call<{ url: string; html: string; robotsTxt?: string; llmsTxtFound?: boolean }>('page', { url: p.url, password: password.trim() || undefined });
          setLlmAuth(async () => ({ token: await idToken(), page: p.url }));
          const result = await analyzeWebsite(page.url, page.html, { robotsTxt: page.robotsTxt, llmsTxtFound: page.llmsTxtFound });
          await call('audit-save', { url: p.url, type: p.type, result });
          setRows((r) => r.map((x, k) => (k === i ? { ...x, status: 'done', result } : x)));
        } catch (x: any) {
          if (x.status === 423) { stop = true; setNeed(true); setRows((r) => r.map((y) => (y.status === 'done' ? y : { ...y, status: 'error', error: 'Store is password protected' }))); return; }
          if (x.status === 429) stop = true;
          setRows((r) => r.map((y, k) => (k === i ? { ...y, status: 'error', error: x.message } : y)));
        }
      };
      await one(0);
      let next = 1;
      await Promise.all(Array.from({ length: 3 }, async () => { while (!stop && next < list.length) await one(next++); }));
    } catch (x: any) { setE(x.message); }
    setBusy(false); onDone();
  };

  return (
    <>
      <div className="card">
        <h2>Audit your home page and top products</h2>
        <p>Each page gets an AEO score from 0 to 100 with the reasons behind it. The score describes how ready the page is for answer engines to read; it is a diagnosis of the page, not a measure of whether engines recommend you. The citation check measures that.</p>
        <p className="note">Top products are your published products, most recently updated first. This run uses up to {Math.min(6, left)} of your {left} audited pages left in this period. The score comes from one model per page (Google Gemini, with fallbacks), so a page can score a few points differently from one run to the next.</p>
        {need && (
          <div>
            <label htmlFor="pw">Storefront password</label>
            <div className="pwrow">
              <input id="pw" type={showPw ? 'text' : 'password'} value={password} onChange={(ev) => setPassword(ev.target.value)} autoComplete="off" spellCheck={false} />
              <button type="button" className="btn secondary" aria-controls="pw" aria-pressed={showPw} onClick={() => setShowPw((v) => !v)}>{showPw ? 'Hide' : 'Show'}</button>
            </div>
            <p className="note">Your store is password protected (every development store is, and so are stores before launch). This is your Shopify storefront password, not an AEO Analyzers password. It is sent with this audit only and is never stored. You can see or change it in <a href="shopify://admin/online_store/preferences" target="_top">Online Store, Preferences</a>.</p>
          </div>
        )}
        <button className="btn" disabled={busy || left <= 0} onClick={run}>{busy ? `Auditing: ${rows.filter((r) => r.status === 'done' || r.status === 'error').length} of ${rows.length || '…'} pages done` : 'Run the audit'}</button>
        {e && <p className="err">{e}</p>}
      </div>
      {(() => {
        // Advice that repeats across pages is about the whole store: show it once, above the pages.
        const done = rows.filter((r) => r.status === 'done' && r.result);
        if (s.standing.inTrial || done.length < 2 || busy) return null;
        const { storeWide } = splitStoreWide(done.map((r) => cleanRecs(r.result!)));
        return storeWide.length ? <div className="card"><h3 style={{ marginTop: 0 }}>For the whole store</h3><ul>{storeWide.map((x, i) => <li key={i}>{x}</li>)}</ul></div> : null;
      })()}
      {rows.map((r) => (
        <div className="card" key={r.url}>
          <div className="row"><h3 style={{ margin: 0 }}>{r.title}</h3><span className="note">{r.url}</span></div>
          {r.status === 'waiting' && <p className="note">Waiting</p>}
          {r.status === 'running' && <p className="note">Reading the page and scoring it…</p>}
          {r.status === 'error' && <p className="err">{r.error}</p>}
          {r.status === 'done' && r.result && <AuditResult r={r.result} trial={s.standing.inTrial} hide={busy ? [] : storeWideOf(rows)} />}
        </div>
      ))}
    </>
  );
}

function cleanRecs(r: AnalysisResult): string[] {
  return (r.recommendations || []).map(storeRecommendation).filter((x): x is string => !!x);
}

function storeWideOf(rows: { status: string; result?: AnalysisResult }[]): string[] {
  const done = rows.filter((r) => r.status === 'done' && r.result);
  return done.length < 2 ? [] : splitStoreWide(done.map((r) => cleanRecs(r.result!))).storeWide;
}

function AuditResult({ r, trial, hide }: { r: AnalysisResult; trial: boolean; hide: string[] }) {
  const b = r.scoreBreakdown;
  const recs = cleanRecs(r).filter((x) => !hide.includes(x));
  return (
    <>
      <div className="row"><div className="score">{r.score}</div><div className="note">AEO score out of 100</div></div>
      {b && <p className="note">Entity {b.entity} · Content density {b.density} · Clarity {b.clarity} · Structure {b.structure}</p>}
      <p>{r.summary}</p>
      <table>
        <thead><tr><th>What was checked</th><th>Score (out of 100)</th><th>Why</th></tr></thead>
        <tbody>{scoreRows(r).map((row) => (
          <tr key={row.key}>
            <td>{row.label}</td>
            <td>{row.score === null ? 'Not scored' : row.score}</td>
            <td>{row.notes.length > 1 ? <ul style={{ margin: 0, paddingLeft: 18 }}>{row.notes.map((n, i) => <li key={i}>{n}</li>)}</ul> : row.notes[0] || ''}</td>
          </tr>
        ))}</tbody>
      </table>
      {trial
        ? <p className="note">Recommended fixes for this page are included once your paid plan starts.</p>
        : recs.length ? <><h3>What to change on this page</h3><ul>{recs.map((x, i) => <li key={i}>{x}</li>)}</ul></> : null}
    </>
  );
}

interface Proposal { kind: 'organization' | 'product' | 'faq'; target: string; title: string; jsonld: Record<string, unknown>; themeHas: boolean | null; published: boolean }

function StructuredData({ s, password, visible = true, onEmbed }: { s: Session; password: string; visible?: boolean; onEmbed?: (x: 'on' | 'off' | 'unknown') => void }) {
  const [list, setList] = useState<Proposal[] | null>(null);
  const [locked, setLocked] = useState(false);
  const [embed, setEmbed] = useState<'on' | 'off' | 'unknown'>('unknown');
  const [loadedWith, setLoadedWith] = useState<string | null>(null);
  const [canPublish, setCanPublish] = useState<boolean | null>(null); // null until the store's plan is known
  const [e, setE] = useState<string | null>(null);
  const [blockErr, setBlockErr] = useState<{ id: string; msg: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [approved, setApproved] = useState<Record<string, boolean>>({});
  const load = () => {
    const pw = password.trim();
    setLoadedWith(pw);
    return call<{ proposals: Proposal[]; canPublish: boolean; locked?: boolean; embed?: 'on' | 'off' | 'unknown' }>('proposals', { password: pw || undefined })
      .then((d) => { setList(d.proposals); setCanPublish(d.canPublish); setLocked(!!d.locked); setEmbed(d.embed || 'unknown'); onEmbed?.(d.embed || 'unknown'); }).catch((x) => setE(x.message));
  };
  // Load when the tab is first shown, and again whenever it is shown with a different storefront
  // password, so what the theme already publishes is checked with the password typed on the Audit tab.
  useEffect(() => { if (visible && loadedWith !== password.trim()) load(); }, [visible, password]);
  const act = async (p: Proposal, action: 'publish' | 'unpublish') => {
    const id = `${p.kind}:${p.target}`;
    setBusy(id); setE(null); setBlockErr(null);
    try {
      await call(action, { kind: p.kind, target: p.target, password: password.trim() || undefined });
      toast(action === 'publish' ? 'Published' : 'Removed');
      setApproved((a) => ({ ...a, [id]: false }));
      await load();
    } catch (x: any) { setBlockErr({ id, msg: x.message }); }
    setBusy(null);
  };
  return (
    <>
      <ThemeSwitch s={s} state={list ? embed : undefined} />
      <div className="card">
        <h2>Structured data from your own store</h2>
        <p>Each block below is built only from what your store already says: product titles, descriptions, prices, availability, images, SKUs and barcodes from your products; your store name, address, logo and the social profiles your home page links to; and questions and answers already on your pages. Nothing is made up. A field your store leaves empty is left out.</p>
        <p className="note">Where your theme already publishes a type, the app says so. Publishing a second copy of the same type is usually not needed.</p>
        {canPublish === false && <p className="note"><strong>Publishing starts when your paid plan begins.</strong> You can preview every block now.</p>}
        {e && <p className="err">{e}</p>}
      </div>
      {!list && !e && <div className="card"><p>Building the blocks from your store…</p></div>}
      {list && locked && (
        <div className="card notice" role="status">
          <p><strong>Your storefront is password protected, so the app could not check which structured data your theme already publishes.</strong> Type your storefront password on the Audit tab, then come back to this tab and the list is checked again.</p>
        </div>
      )}
      {list && !list.length && <div className="card"><p>No blocks could be built yet. Add a published product to your store and come back.</p></div>}
      {list?.map((p) => {
        const id = `${p.kind}:${p.target}`;
        return (
          <div className="card" key={id}>
            <div className="row">
              <h3 style={{ margin: 0 }}>{p.title}</h3>
              {p.published ? <span className="pill ok">Published by this app</span> : <span className="pill">Not published</span>}
              {p.themeHas === true && <span className="pill warn">Your theme already publishes this type</span>}
              {p.themeHas === false && <span className="pill">Missing from this page</span>}
              {p.themeHas === null && p.kind !== 'faq' && <span className="pill">Theme not checked</span>}
            </div>
            {p.themeHas === true && <p className="note">Your theme already prints {p.kind === 'organization' ? 'Organization' : 'Product'} structured data on this page, so publishing this block adds a second one beside it. Answer engines can read both. If the two state different facts, an engine may use either, so compare the preview below with what your theme shows, and publish only if this block adds something the theme&apos;s does not.</p>}
            <details style={{ marginTop: 8 }}><summary>Preview the exact JSON-LD</summary><pre>{JSON.stringify(p.jsonld, null, 2)}</pre></details>
            {p.published
              ? <button className="btn secondary" disabled={busy === id} onClick={() => act(p, 'unpublish')}>{busy === id ? 'Removing…' : 'Remove from my store'}</button>
              : (
                <div>
                  <label style={{ fontWeight: 400 }}><input type="checkbox" checked={!!approved[id]} onChange={(ev) => setApproved((a) => ({ ...a, [id]: ev.target.checked }))} disabled={!canPublish} /> I have reviewed this block and approve publishing it on my store.</label>
                  <button className="btn" disabled={!canPublish || !approved[id] || busy === id} onClick={() => act(p, 'publish')}>{busy === id ? 'Publishing…' : 'Publish'}</button>
                </div>
              )}
            {blockErr?.id === id && <p className="err" role="alert">{blockErr.msg}</p>}
          </div>
        );
      })}
    </>
  );
}

interface CheckResult { engines: string[]; runsPerQuery: number; summary: { engines: Array<{ engine: string; brandedRuns: number; brandedCited: number; categoryRuns: number; categoryCited: number; erroredRuns: number; modelPriorRuns?: number; truncatedRuns?: number; insufficientValid: boolean }> }; runs: Array<{ engine: string; query: string; queryType: string; cited?: boolean; domainCited?: boolean; siteNotFound?: boolean; errored?: boolean; truncated?: boolean; grounding?: string; transcript: string; sources: string[] }>; generatedAt: string }

function Check({ s, onDone, onRunning }: { s: Session; onDone: () => void; onRunning: (on: boolean) => void }) {
  const [types, setTypes] = useState<string[]>([]);
  const [branded, setBranded] = useState('');
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [e, setE] = useState<string | null>(null);
  const [res, setRes] = useState<CheckResult | null>(null);
  const [started, setStarted] = useState<number | null>(null);
  useEffect(() => { onRunning(busy); }, [busy]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [busy]);
  useEffect(() => {
    call<{ pages: PageRow[]; productTypes?: string[]; catalog?: CatalogItem[] }>('products', { count: 20 }).then((d) => {
      const t = [...new Set((d.productTypes || []).filter(Boolean))].slice(0, 3);
      setTypes(t);
      const q = draftQuestions(s.name, d.catalog || (d.productTypes || []).map((productType) => ({ productType })));
      setBranded(q.branded.join('\n'));
      setCategory(q.category.join('\n'));
    }).catch(() => { setBranded(`What is ${s.name}?`); });
  }, []);
  const lines = (t: string) => t.split('\n').map((x) => x.trim()).filter(Boolean);
  const [finishedAt, setFinishedAt] = useState<string | null>(null);
  type Status = { id?: string; status: 'none' | 'running' | 'done' | 'failed'; result?: CheckResult; error?: string; startedAt?: string; finishedAt?: string };
  // Ask the server for the check's state every 5 seconds until it is done or failed.
  const follow = async (id?: string) => {
    for (;;) {
      let st: Status;
      try { st = await call<Status>('check-status', id ? { id } : {}); }
      catch { await new Promise((r) => setTimeout(r, 5000)); continue; } // a dropped poll is retried
      if (st.status === 'running') {
        if (st.startedAt) setStarted(new Date(st.startedAt).getTime());
        setBusy(true); id = st.id;
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }
      setBusy(false);
      if (st.status === 'done' && st.result) { setRes(st.result); setFinishedAt(st.finishedAt || null); }
      if (st.status === 'failed') setE(st.error || 'The check did not finish. It was not counted.');
      onDone();
      return;
    }
  };
  // On opening the tab, pick up a check that is running or show the last one.
  useEffect(() => { follow(); }, []);
  const run = async () => {
    setBusy(true); setE(null); setRes(null); setFinishedAt(null); setStarted(Date.now()); setNow(Date.now());
    try {
      const r = await call<{ id: string; startedAt?: string }>('check', { brandedQueries: lines(branded).slice(0, 2), categoryQueries: lines(category).slice(0, 3) });
      onDone(); // the check is counted when it starts
      await follow(r.id);
    } catch (x: any) { setE(x.message); setBusy(false); }
  };
  const allowed = !s.standing.inTrial && s.usage.checks < s.usage.checksCap;
  return (
    <>
      <div className="card">
        <h2>Citation check</h2>
        <p>On Starter and Growth, a citation check asks five answer engines (ChatGPT, Claude, Perplexity, Gemini and Grok) real questions, with web search on, several times each. It reports three things separately: whether each engine finds your store when asked by name, whether it recommends your store when a buyer asks about your kind of product, and whether it cites your own site. Every answer is kept with its sources so you can read it yourself.</p>
        {s.standing.inTrial && <p className="note"><strong>Citation checks begin when your paid plan starts.</strong></p>}
        <p className="note">{s.usage.checks} of {s.usage.checksCap} checks used this period. A check takes a few minutes.</p>
        <label htmlFor="b">Questions about your store by name (up to 2, one per line)</label>
        <textarea id="b" rows={2} value={branded} onChange={(ev) => setBranded(ev.target.value)} />
        <label htmlFor="c">Questions a buyer might ask about your kind of product (up to 3, one per line)</label>
        <textarea id="c" rows={3} placeholder="Write how a buyer would ask, naming what you sell, for example: Where can I buy snowboard accessories online?" value={category} onChange={(ev) => setCategory(ev.target.value)} />
        {types.length > 0 && <p className="note">Drafted from your product types: {types.join(', ')}. Edit them to match how your buyers ask.</p>}
        <button className="btn" disabled={!allowed || busy} onClick={run}>{busy ? 'Check running…' : 'Run the check'}</button>
        {busy && started && (() => {
          const sec = Math.max(0, Math.floor((now - started) / 1000));
          const q = lines(branded).slice(0, 2).length + lines(category).slice(0, 3).length;
          return (
            <div className="progress" role="status" aria-live="polite">
              <div className="bar"><span /></div>
              <p><strong>Running: {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')} so far.</strong> Each engine answers your {q} questions 3 times with web search on, and every answer is read for your store and its sources. This usually takes 2 to 5 minutes. It keeps running if you switch tabs, reload, or close the app, and the results appear here when the last engine answers.</p>
            </div>
          );
        })()}
        {e && <p className="err">{e}</p>}
      </div>
      {res && finishedAt && <p className="note">Results from your check that finished {new Date(finishedAt).toLocaleString()}.</p>}
      {res && <CheckView r={res} store={s.name} storeUrl={s.url} />}
    </>
  );
}

const ORDER = ['openai', 'claude', 'perplexity', 'gemini', 'grok'];

type Run = CheckResult['runs'][number];
type EngineRow = CheckResult['summary']['engines'][number];

/** One label per answer, on the same rules as the table, so the two never disagree. */
function runLabel(x: Run): string {
  if (x.errored || /^\s*\[error:/i.test(x.transcript || '')) return 'call failed, not counted';
  if (x.truncated) return 'answer was cut off, not counted';
  if (x.queryType === 'branded') {
    const o = byNameOutcome(x);
    if (o === 'found') return 'finds your store and points to your site';
    return o === 'name-wrong' ? 'uses the name but does not point to your site' : 'does not find your store';
  }
  if (isModelPrior(x as any)) return 'answered without a web search, not counted';
  return x.cited ? 'recommends your store' : 'does not recommend your store';
}

function notCounted(e: EngineRow): string {
  const parts = [
    e.erroredRuns ? `${e.erroredRuns} failed ${e.erroredRuns === 1 ? 'call' : 'calls'}` : '',
    e.modelPriorRuns ? `${e.modelPriorRuns} without a web search` : '',
    e.truncatedRuns ? `${e.truncatedRuns} cut off` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : 'None';
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function CheckView({ r, store, storeUrl }: { r: CheckResult; store: string; storeUrl: string }) {
  const storeHost = (() => { try { return new URL(storeUrl).hostname; } catch { return undefined; } })();
  const sum = useMemo(() => summarizeCheck(r.runs, storeHost), [r, storeHost]);
  const own = useMemo(() => {
    const m: Record<string, { n: number; k: number }> = {};
    for (const x of r.runs) { if (x.errored) continue; const e = (m[x.engine] ||= { n: 0, k: 0 }); e.n++; if (x.domainCited) e.k++; }
    return m;
  }, [r]);
  return (
    <>
      <div className="card">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0 }}>Summary</h2>
          <button className="btn secondary" onClick={() => download(`citation-check-${r.generatedAt.slice(0, 10)}.md`, checkMarkdown(store, fmtDate(r.generatedAt), r.runsPerQuery, r.runs, storeHost))}>Download results</button>
        </div>
        <ul>{sum.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        {sum.topSources.length > 0 && <>
          <h3>Sites the engines cited most for buyer questions</h3>
          <p className="note">These are the sources engines read when they answered your buyer questions, counted once per answer.</p>
          <ul>{sum.topSources.map((t) => <li key={t.host}>{t.host}: {t.answers} {t.answers === 1 ? 'answer' : 'answers'}</li>)}</ul>
        </>}
        <p className="note">The download is a text file with this summary and every answer with its sources. Your latest result also stays here when you come back to this tab.</p>
      </div>
      <div className="card">
        <h2>Results, {fmtDate(r.generatedAt)}</h2>
        <p className="note">Each question was asked {r.runsPerQuery} times per engine. Counts show answers out of the answers that could be measured. "Found when asked by name" counts an answer only when it points to your store's own site: an answer can use your store's name and still describe something else. Buyer questions count only answers where the engine searched the web. Failed calls, answers given without a web search, and answers that were cut off are left out and listed under Not counted.</p>
        <table>
          <thead><tr><th>Engine</th><th>Found when asked by name</th><th>Recommended for buyer questions</th><th>Your own site cited</th><th>Not counted</th></tr></thead>
          <tbody>{[...r.summary.engines].sort((a, b) => ORDER.indexOf(a.engine) - ORDER.indexOf(b.engine)).map((e) => (
            <tr key={e.engine}>
              <td>{ENGINE[e.engine] || e.engine}</td>
              <td>{e.insufficientValid ? 'No valid answers' : `${e.brandedCited} of ${e.brandedRuns}`}</td>
              <td>{e.insufficientValid ? 'No valid answers' : `${e.categoryCited} of ${e.categoryRuns}`}</td>
              <td>{own[e.engine] ? `${own[e.engine].k} of ${own[e.engine].n}` : 'None'}</td>
              <td>{notCounted(e)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="card">
        <h2>Every answer, as the engine gave it</h2>
        {r.runs.map((x, i) => (
          <details key={i} style={{ margin: '6px 0' }}>
            <summary>{ENGINE[x.engine] || x.engine}: {x.query} ({runLabel(x)})</summary>
            <pre style={{ whiteSpace: 'pre-wrap' }}>{x.transcript}</pre>
            {x.sources?.length ? <><div className="note">Sources the engine cited</div><ul>{firstSources(x.sources).shown.map((u) => <li key={u}><a href={u} target="_blank" rel="noreferrer noopener">{sourceLabel(u)}</a></li>)}</ul>{firstSources(x.sources).more > 0 && <p className="note">and {firstSources(x.sources).more} more</p>}</> : <p className="note">No sources listed.</p>}
          </details>
        ))}
      </div>
    </>
  );
}

function Changes() {
  const [d, setD] = useState<any>(null);
  const [e, setE] = useState<string | null>(null);
  useEffect(() => { call('history').then(setD).catch((x) => setE(x.message)); }, []);
  if (e) return <div className="card"><p className="err">{e}</p></div>;
  if (!d) return <div className="card"><p>Loading…</p></div>;
  return (
    <>
      <div className="card">
        <h2>What changed, and when</h2>
        {!d.changes.length ? <p>Nothing has been published yet.</p> : (
          <table><thead><tr><th>When</th><th>What</th><th>Item</th><th>Change</th></tr></thead>
            <tbody>{d.changes.map((c: any, i: number) => <tr key={i}><td>{fmtDate(c.created_at)}</td><td>{c.kind === 'organization' ? 'Organization' : c.kind === 'product' ? 'Product' : 'FAQ'}</td><td>{c.target}</td><td>{c.action === 'published' ? 'Published' : 'Removed'}</td></tr>)}</tbody></table>
        )}
      </div>
      <div className="card">
        <h2>Audits</h2>
        {!d.audits.length ? <p>No pages audited yet.</p> : (
          <table><thead><tr><th>When</th><th>Page</th><th>Score</th></tr></thead>
            <tbody>{d.audits.map((a: any, i: number) => <tr key={i}><td>{fmtDate(a.created_at)}</td><td>{a.url}</td><td>{a.score}</td></tr>)}</tbody></table>
        )}
      </div>
      <div className="card">
        <h2>Citation checks</h2>
        {!d.checks.length ? <p>No checks run yet.</p> : <ul>{d.checks.map((c: any, i: number) => <li key={i}>{fmtDate(c.created_at)}</li>)}</ul>}
      </div>
    </>
  );
}
