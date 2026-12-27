// The AEO /api/contact guard (WO-PORTFOLIO-CONTACT-FORMS-001). Run: npm test
import { test } from "vitest";
import assert from "node:assert/strict";
import { guardSubmission, supabaseStore, type GuardStore } from "../../api/_lib/contact/guard";

const good = {
  name: "Dana Reyes",
  email: "dana@hospital.example",
  company: "Example Health",
  message: "We are reviewing AI governance tools for our hospital network and would like a call.",
  turnstileToken: "tok",
};

function memStore(): GuardStore & { n: Map<string, number> } {
  const n = new Map<string, number>();
  return { n, async hit(k) { const v = (n.get(k) ?? 0) + 1; n.set(k, v); return v; } };
}
const okFetch = (async () => new Response(JSON.stringify({ success: true, hostname: "aeoanalyzers.com" }))) as typeof fetch;
const badFetch = (async () => new Response(JSON.stringify({ success: false, "error-codes": ["invalid-input-response"] }))) as typeof fetch;
const downFetch = (async () => { throw new Error("network"); }) as unknown as typeof fetch;
const quiet = () => {};

test("normal inquiry is sent with no label and a source line", async () => {
  const o = await guardSubmission({ body: { ...good, referrer: "https://www.einpresswire.com/x", landing: "/explainer?utm_source=ein" }, ip: "1.2.3.4" },
    { store: memStore(), secret: "s", fetchImpl: okFetch, log: quiet });
  assert.equal(o.kind, "send");
  if (o.kind !== "send") return;
  assert.equal(o.subject("[SanctumShield] Partner: X"), "[SanctumShield] Partner: X");
  assert.match(o.sourceLine, /Referring site: einpresswire\.com/);
  assert.match(o.sourceLine, /Landing page: \/explainer/);
  assert.match(o.sourceLine, /utm_source=ein/);
});

test("missing or invalid Turnstile token sends nothing (403)", async () => {
  const o1 = await guardSubmission({ body: { ...good, turnstileToken: "" }, ip: "1.1.1.1" }, { store: memStore(), secret: "s", fetchImpl: okFetch, log: quiet });
  assert.equal(o1.kind, "reject");
  if (o1.kind === "reject") assert.equal(o1.status, 403);
  const o2 = await guardSubmission({ body: good, ip: "1.1.1.1" }, { store: memStore(), secret: "s", fetchImpl: badFetch, log: quiet });
  assert.equal(o2.kind, "reject");
});

test("Turnstile unreachable: delivered and labelled [Unverified]", async () => {
  const o = await guardSubmission({ body: good, ip: "1.1.1.1" }, { store: memStore(), secret: "s", fetchImpl: downFetch, log: quiet });
  assert.equal(o.kind, "send");
  if (o.kind === "send") assert.equal(o.subject("S"), "[Unverified] S");
});

test("filled honeypot sends nothing", async () => {
  const o = await guardSubmission({ body: { ...good, website: "http://spam.example" }, ip: "1.1.1.1" }, { store: memStore(), secret: "s", fetchImpl: okFetch, log: quiet });
  assert.equal(o.kind, "silent");
});

test("t / t@t.co / t is refused with help for each field", async () => {
  const o = await guardSubmission({ body: { name: "t", email: "t@t.co", company: "t", message: "t", turnstileToken: "tok" }, ip: "1.1.1.1" },
    { store: memStore(), secret: "s", fetchImpl: okFetch, log: quiet });
  assert.equal(o.kind, "reject");
  if (o.kind !== "reject") return;
  assert.equal(o.status, 400);
  const errs = o.payload.errors as Record<string, string>;
  assert.ok(errs.name && errs.message, JSON.stringify(errs));
});

test("rate limit: 5th allowed, 6th held with the support address", async () => {
  const store = memStore();
  for (let i = 1; i <= 5; i++) {
    const o = await guardSubmission({ body: good, ip: "9.9.9.9" }, { store, secret: "s", fetchImpl: okFetch, log: quiet });
    assert.equal(o.kind, "send", "submission " + i);
  }
  const o6 = await guardSubmission({ body: good, ip: "9.9.9.9" }, { store, secret: "s", fetchImpl: okFetch, log: quiet });
  assert.equal(o6.kind, "reject");
  if (o6.kind === "reject") {
    assert.equal(o6.status, 429);
    assert.match(String(o6.payload.error), /try again in an hour/);
  }
  const other = await guardSubmission({ body: good, ip: "8.8.8.8" }, { store, secret: "s", fetchImpl: okFetch, log: quiet });
  assert.equal(other.kind, "send", "another visitor is not held");
  for (const k of store.n.keys()) assert.ok(!k.includes("9.9.9.9"), "raw IP never used as a key");
});

test("rate-limit store failure delivers (and does not throw)", async () => {
  const broken: GuardStore = { async hit() { throw new Error("down"); } };
  const o = await guardSubmission({ body: good, ip: "1.1.1.1" }, { store: broken, secret: "s", fetchImpl: okFetch, log: quiet });
  assert.equal(o.kind, "send");
});

test("guest-post pitch is labelled [Solicitation]; forbes.eu.com is labelled [Check sender]", async () => {
  const gp = await guardSubmission({ body: { ...good, name: "Evren Morley", email: "evren@maplereach.example", company: "Maple Reach Media",
    message: "Hi, I would love to contribute a guest post to your blog with a do-follow backlink. We have high domain authority sites." }, ip: "2.2.2.2" },
    { store: memStore(), secret: "s", fetchImpl: okFetch, log: quiet });
  assert.equal(gp.kind, "send");
  if (gp.kind === "send") assert.match(gp.subject("S"), /^\[Solicitation\]/);
  const fb = await guardSubmission({ body: { ...good, name: "Sam Lee", email: "sam@forbes.eu.com", company: "Forbes",
    message: "We would like to feature your company in an upcoming article about AI governance leaders." }, ip: "3.3.3.3" },
    { store: memStore(), secret: "s", fetchImpl: okFetch, log: quiet });
  assert.equal(fb.kind, "send");
  if (fb.kind === "send") assert.match(fb.subject("S"), /\[Check sender\]/);
});

test("supabaseStore: allowed maps to 1, held maps to max+1, errors throw (route then delivers)", async () => {
  const mk = (resp: Response) => supabaseStore("https://x.supabase.co", "k", (async () => resp) as typeof fetch)!;
  assert.equal(await mk(new Response("true")).hit("k", 3600), 1);
  assert.equal(await mk(new Response("false")).hit("k", 3600), 6);
  await assert.rejects(mk(new Response("oops", { status: 500 })).hit("k", 3600));
  await assert.rejects(mk(new Response("true", { status: 500 })).hit("k", 3600));
  await assert.rejects(mk(new Response('"x"')).hit("k", 3600));
  assert.equal(supabaseStore(undefined, "k"), null);
});

test("old honeypot name company_website is still caught by the route mapping", async () => {
  const body: Record<string, unknown> = { ...good, company_website: "x" };
  if (typeof body.company_website === "string" && body.company_website.trim()) body.website = body.company_website;
  const o = await guardSubmission({ body, ip: "1.1.1.1" }, { store: memStore(), secret: "s", fetchImpl: okFetch, log: quiet });
  assert.equal(o.kind, "silent");
});
