// Shared contact-form core vectors (WO-PORTFOLIO-CONTACT-FORMS-001). Run: npm test
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  validate, classify, buildSubjectPrefix, buildSourceLine, isHoneypotFilled,
  verifyTurnstile, hashVisitor, prefixSubject, headerSafe, FORM_NOTE,
} from '../../api/_lib/contact/contact-core';

const here = dirname(fileURLToPath(import.meta.url));
const V = JSON.parse(readFileSync(join(here, 'contact-vectors.json'), 'utf8'));

for (const v of V.classify) {
  test('classify ' + v.id, () => {
    const c = classify(v.input);
    assert.equal(c.solicitation, v.expect.solicitation, 'solicitation ' + JSON.stringify(c.signals));
    assert.equal(c.checkSender, v.expect.checkSender, 'checkSender ' + JSON.stringify(c.signals));
    assert.equal(buildSubjectPrefix(c), v.expect.prefix);
  });
}

for (const v of V.validate) {
  test('validate ' + v.id, () => {
    const input = { ...v.input };
    if (input.message === 'LONG5001') input.message = 'a'.repeat(5001);
    const r = validate(input);
    assert.equal(r.ok, v.expect.ok);
    assert.deepEqual(Object.keys(r.errors).sort(), v.expect.errorFields);
  });
}

for (const v of V.source) {
  test('source ' + v.id, () => assert.equal(buildSourceLine(v.input), v.expect));
}

for (const v of V.prefix) {
  test('prefix ' + v.id, () => assert.equal(buildSubjectPrefix(v.input), v.expect));
}

test('honeypot', () => {
  assert.equal(isHoneypotFilled(''), false);
  assert.equal(isHoneypotFilled('   '), false);
  assert.equal(isHoneypotFilled(undefined), false);
  assert.equal(isHoneypotFilled('http://spam.example'), true);
});

test('header safety strips CR/LF', () => {
  assert.equal(headerSafe('Hi\r\nBcc: x@y.z'), 'Hi Bcc: x@y.z');
  assert.equal(prefixSubject('New message\nX', { solicitation: true }), '[Solicitation] New message X');
});

test('form note text is exact', () => {
  assert.equal(FORM_NOTE, 'We welcome customer questions, partnerships, editorial interviews, podcasts and speaking invitations. We do not purchase placements, guest posts, backlinks or sponsored features.');
});

function fakeFetch(behaviour: 'ok' | 'bad' | 'internal' | 'throw' | '500' | 'hang' | 'otherhost') {
  return (async (_url: string, init: RequestInit) => {
    if (behaviour === 'throw') throw new Error('network');
    if (behaviour === 'hang') {
      return new Promise((_res, rej) => init.signal?.addEventListener('abort', () => rej(new Error('aborted'))));
    }
    const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
    if (behaviour === '500') return json({}, 503);
    if (behaviour === 'ok') return json({ success: true, hostname: 'pigenai.com' });
    if (behaviour === 'otherhost') return json({ success: true, hostname: 'evil.example' });
    if (behaviour === 'internal') return json({ success: false, 'error-codes': ['internal-error'] });
    return json({ success: false, 'error-codes': ['invalid-input-response'] });
  }) as unknown as typeof fetch;
}

test('turnstile outcomes', async () => {
  assert.equal(await verifyTurnstile('tok', 's', null, fakeFetch('ok')), 'valid');
  assert.equal(await verifyTurnstile('tok', 's', null, fakeFetch('bad')), 'invalid');
  assert.equal(await verifyTurnstile('', 's', null, fakeFetch('ok')), 'invalid');
  assert.equal(await verifyTurnstile(undefined, 's', null, fakeFetch('ok')), 'invalid');
  assert.equal(await verifyTurnstile('tok', 's', null, fakeFetch('internal')), 'unreachable');
  assert.equal(await verifyTurnstile('tok', 's', null, fakeFetch('throw')), 'unreachable');
  assert.equal(await verifyTurnstile('tok', 's', null, fakeFetch('500')), 'unreachable');
  assert.equal(await verifyTurnstile('tok', undefined, null, fakeFetch('ok')), 'unreachable');
  assert.equal(await verifyTurnstile('tok', 's', null, fakeFetch('hang'), { timeoutMs: 50 }), 'unreachable');
  assert.equal(await verifyTurnstile('tok', 's', null, fakeFetch('otherhost'), { expectedHostnames: ['pigenai.com'] }), 'invalid');
  assert.equal(await verifyTurnstile('tok', 's', null, fakeFetch('ok'), { expectedHostnames: ['pigenai.com'] }), 'valid');
});

test('hashVisitor is salted, stable, and hides the IP', async () => {
  const a = await hashVisitor('203.0.113.9', 'salt1');
  assert.equal(a, await hashVisitor('203.0.113.9', 'salt1'));
  assert.notEqual(a, await hashVisitor('203.0.113.9', 'salt2'));
  assert.equal(a.length, 32);
});
