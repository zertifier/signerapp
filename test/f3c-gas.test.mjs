// F3c: the gas request client (src/api/gasRequest.js), docs/RESTORE-SPEC.md §3.6, D21, N-G1..N-G3.
// fetch is mocked: nothing leaves the process. The server side is test/php/gas_test.php.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { requestGas, GAS_REQUEST_URL } from '../src/api/gasRequest.js';

const FORM = { name: 'Anna Puig', email: 'anna@example.org', address: '0x91b7377a0000000000000000000000000000a9e8', reason: 'per signar', consent: true };

function mockFetch(handler) {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return handler(calls.length, url, init);
  };
  return { calls, restore: () => { globalThis.fetch = real; } };
}
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

test('N-G3: no consent tick, nothing is sent', async () => {
  const m = mockFetch(() => json(200, { sent: true }));
  try {
    for (const consent of [false, 'true', undefined, 1]) {
      await assert.rejects(requestGas({ ...FORM, consent }), /consent/);
    }
    await assert.rejects(requestGas({ ...FORM, address: '0x12' }), /40 hex digits/);
    await assert.rejects(requestGas({ ...FORM, reason: ' ' }), /required/);
    // Too long is refused here as on the server (which never cuts a field).
    await assert.rejects(requestGas({ ...FORM, name: 'n'.repeat(101) }), /name may be at most 100/);
    await assert.rejects(requestGas({ ...FORM, reason: 'r'.repeat(1001) }), /reason may be at most 1000/);
    await assert.rejects(requestGas({ ...FORM, email: `${'a'.repeat(250)}@example.org` }), /at most 254/);
    await assert.rejects(requestGas({ ...FORM, address: `${FORM.address}f` }), /40 hex digits/);
    assert.equal(m.calls.length, 0);
  } finally {
    m.restore();
  }
});

test('a sent request: same-origin POST of exactly the five fields, {sent: true}', async () => {
  const m = mockFetch(() => json(200, { sent: true }));
  try {
    assert.deepEqual(await requestGas({ ...FORM, extra: 'dropped' }), { sent: true });
    assert.equal(m.calls[0].url, GAS_REQUEST_URL);
    assert.equal(GAS_REQUEST_URL, '/signerapp/api/gas-request');
    assert.equal(m.calls[0].init.method, 'POST');
    assert.equal(m.calls[0].init.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(m.calls[0].init.body), { name: FORM.name, email: FORM.email, address: FORM.address, reason: FORM.reason, consent: true });
  } finally {
    m.restore();
  }
});

test('N-G1: not configured (503) or mail failure (502): {sent: false, mailto, status} for the mailto: fallback', async () => {
  const answers = [
    json(503, { error: 'gas requests are not configured on this server', mailto: 'gas@example.org' }),
    json(503, { error: 'gas requests are not configured on this server', mailto: null }),
    json(502, { error: 'the request could not be sent, write to us instead', mailto: 'gas@example.org' })
  ];
  const m = mockFetch((n) => answers[n - 1]);
  try {
    assert.deepEqual(await requestGas(FORM), { sent: false, mailto: 'gas@example.org', status: 503 });
    assert.deepEqual(await requestGas(FORM), { sent: false, mailto: null, status: 503 });
    assert.deepEqual(await requestGas(FORM), { sent: false, mailto: 'gas@example.org', status: 502 });
  } finally {
    m.restore();
  }
});

test('N-G2: the hourly limit (429, Retry-After 3600) is reported, not retried; other errors carry the server message', async () => {
  const answers = [
    json(429, { error: 'too many gas requests, try again later' }, { 'retry-after': '3600' }),
    json(400, { error: 'that e-mail address does not look right' })
  ];
  const m = mockFetch((n) => answers[n - 1]);
  try {
    await assert.rejects(requestGas(FORM), (err) => err.status === 429 && /^Rate limited: too many gas requests/.test(err.message));
    await assert.rejects(requestGas(FORM), (err) => err.status === 400 && err.message === 'that e-mail address does not look right');
    assert.equal(m.calls.length, 2);
  } finally {
    m.restore();
  }
});

test('one request at a time (nginx gives gas requests one worker per visitor)', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let inFlight = 0;
  let most = 0;
  const m = mockFetch(async () => {
    inFlight++;
    most = Math.max(most, inFlight);
    await gate;
    inFlight--;
    return json(200, { sent: true });
  });
  try {
    const both = Promise.all([requestGas(FORM), requestGas(FORM)]);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(m.calls.length, 1, 'the second waits');
    release();
    assert.deepEqual(await both, [{ sent: true }, { sent: true }]);
    assert.equal(most, 1);
  } finally {
    m.restore();
  }
});

test('the server config ships with the gas form off and no address in it (J24)', () => {
  const cfg = JSON.parse(fs.readFileSync(new URL('../../website/signerapp-api/config.d/gas.json', import.meta.url), 'utf8'));
  assert.equal(cfg.public.features.gasRequest, false);
  assert.equal(cfg.public.gasRequest.mailto, null);
  const php = fs.readFileSync(new URL('../../website/contact/gas-request.php', import.meta.url), 'utf8');
  assert.match(php, /env\('GAS_REQUEST_TO'\)/, 'recipient from the gas-request pool environment only');
});
