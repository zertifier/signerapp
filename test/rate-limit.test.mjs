// The app's side of the backend limits (src/services/rateLimit.js): never more than two requests
// in flight, a short 429 retried as Retry-After says (three tries at most), a long one reported.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  apiFetch, createApiFetch, createLimiter, hostedFileStatus, mapWithConcurrency, retryAfterMs, MAX_CONCURRENT_REQUESTS
} from '../src/services/rateLimit.js';
import { relayFetch } from '../src/api/rpc.js';

const response = (status, retryAfter) => ({ status, headers: { get: (h) => (h.toLowerCase() === 'retry-after' ? retryAfter ?? null : null) } });
const tick = () => new Promise(resolve => setTimeout(resolve, 1));

test('the limiter never runs more than two at once', async () => {
  const run = createLimiter(MAX_CONCURRENT_REQUESTS);
  let active = 0;
  let peak = 0;
  await Promise.all(Array.from({ length: 6 }, () => run(async () => {
    active++;
    peak = Math.max(peak, active);
    await tick();
    active--;
  })));
  assert.equal(MAX_CONCURRENT_REQUESTS, 2);
  assert.equal(peak, 2);
});

test('six published-file checks run two at a time, and a newer check stops an older one', async () => {
  let active = 0;
  let peak = 0;
  const seen = [];
  await mapWithConcurrency(['a', 'b', 'c', 'd', 'e', 'f'], 2, async (x) => {
    active++;
    peak = Math.max(peak, active);
    seen.push(x);
    await tick();
    active--;
  });
  assert.equal(peak, 2);
  assert.deepEqual(seen, ['a', 'b', 'c', 'd', 'e', 'f']);

  let cancelled = false;
  const started = [];
  await mapWithConcurrency(['a', 'b', 'c', 'd'], 2, async (x) => {
    started.push(x);
    await tick();
    cancelled = true; // a newer check started while these two were running
  }, () => cancelled);
  assert.deepEqual(started, ['a', 'b']);
});

test('a 429 is retried after its Retry-After, at most three tries in all', async () => {
  const waits = [];
  const answers = [response(429, '1'), response(429, '2'), response(200)];
  let calls = 0;
  const apiFetch = createApiFetch({ fetchImpl: async () => answers[calls++], sleep: async (ms) => { waits.push(ms); } });
  assert.equal((await apiFetch('/x')).status, 200);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [1000, 2000]);

  calls = 0;
  const always429 = createApiFetch({ fetchImpl: async () => { calls++; return response(429, '1'); }, sleep: async () => {} });
  assert.equal((await always429('/x')).status, 429);
  assert.equal(calls, 3);

  // PHP's per-10-minutes limit says Retry-After: 600: not waited for, reported at once.
  calls = 0;
  const longWait = createApiFetch({ fetchImpl: async () => { calls++; return response(429, '600'); }, sleep: async () => assert.fail('must not wait') });
  assert.equal((await longWait('/x')).status, 429);
  assert.equal(calls, 1);

  // No Retry-After: one second.
  waits.length = 0;
  calls = 0;
  const noHeader = createApiFetch({ fetchImpl: async () => (calls++ ? response(200) : response(429)), sleep: async (ms) => { waits.push(ms); } });
  assert.equal((await noHeader('/x')).status, 200);
  assert.deepEqual(waits, [1000]);
});

test('requests through createApiFetch are never more than two in flight', async () => {
  let active = 0;
  let peak = 0;
  const apiFetch = createApiFetch({
    fetchImpl: async () => {
      active++;
      peak = Math.max(peak, active);
      await tick();
      active--;
      return response(200);
    }
  });
  await Promise.all(Array.from({ length: 6 }, (_, i) => apiFetch(`/f${i}`)));
  assert.equal(peak, 2);
});

test('Retry-After values and hosted file states', () => {
  assert.equal(retryAfterMs('1'), 1000);
  assert.equal(retryAfterMs(''), null);
  assert.equal(retryAfterMs('soon'), null);
  assert.equal(retryAfterMs(new Date(10_000).toUTCString(), 4_000), 6_000);
  assert.equal(hostedFileStatus({ status: 200 }), 'found');
  assert.equal(hostedFileStatus({ status: 404 }), 'missing');
  assert.equal(hostedFileStatus({ status: 429 }), 'rate-limited');
  assert.equal(hostedFileStatus({ status: 502 }), 'error');
  assert.equal(hostedFileStatus(null), 'error');
});

test('every backend call goes through the limiter; the hosted-file check is pooled', () => {
  const api = fs.readFileSync(new URL('../src/services/api.js', import.meta.url), 'utf8');
  assert.doesNotMatch(api.replace(/globalThis\.fetch/g, ''), /[^.\w]fetch\(/, 'api.js must call apiFetch, not fetch');
  const view = fs.readFileSync(new URL('../src/components/DidCredentialsView.jsx', import.meta.url), 'utf8');
  // The folder name is typed again (OD2, his selector in DomainSelector): the check runs once the set's
  // URL (domain, folder or certificate) stays the same for HOSTING_CHECK_DEBOUNCE_MS, one URL at a time.
  assert.match(view, /setTimeout\(\(\) => checkHosting\(baseUrl\), HOSTING_CHECK_DEBOUNCE_MS\)/);
  assert.match(view, /runs\.current\+\+; \/\/ stop the check of the previous set/);
  assert.match(view, /mapWithConcurrency\(CREDENTIAL_FILES, MAX_CONCURRENT_REQUESTS/);
  assert.doesNotMatch(view, /Promise\.all\(CREDENTIAL_FILES/);
});

test('one app-wide limiter: api.js, verify.js and rpc.js share the apiFetch of rateLimit.js (F3a §2, F3b §6)', async () => {
  assert.equal(relayFetch, apiFetch, 'rpc.js relayFetch (also config.js) is the shared instance');
  for (const file of ['services/api.js', 'api/verify.js', 'api/rpc.js', 'api/config.js']) {
    const text = fs.readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /createApiFetch\(/, `${file} must use the shared apiFetch, not its own limiter`);
  }
  assert.match(fs.readFileSync(new URL('../src/services/api.js', import.meta.url), 'utf8'), /import \{[^}]*\bapiFetch\b[^}]*\} from '\.\/rateLimit\.js'/);
  assert.match(fs.readFileSync(new URL('../src/api/verify.js', import.meta.url), 'utf8'), /import \{[^}]*\bapiFetch\b[^}]*\} from '\.\.\/services\/rateLimit\.js'/);
  // publish and gas requests keep their own one-at-a-time limiter (their own nginx pools).
  for (const file of ['api/publish.js', 'api/gasRequest.js']) {
    const text = fs.readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    assert.match(text, /createApiFetch\(\{ max: 1 \}\)/, `${file} keeps its own max-1 limiter`);
  }
  // The shared instance itself holds at most two in flight, whoever calls it.
  const realFetch = globalThis.fetch;
  let active = 0;
  let peak = 0;
  globalThis.fetch = async () => {
    active++;
    peak = Math.max(peak, active);
    await tick();
    active--;
    return response(200);
  };
  try {
    await Promise.all([...Array.from({ length: 3 }, () => apiFetch('/signerapp/api/resolve')), ...Array.from({ length: 3 }, () => relayFetch('/signerapp/api/rpc'))]);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(peak, MAX_CONCURRENT_REQUESTS);
});

test('confetti runs on the main thread only (the CSP blocks blob: workers)', () => {
  const src = new URL('../src/', import.meta.url);
  const files = fs.readdirSync(src, { recursive: true }).filter(f => /\.(jsx?|mjs)$/.test(f));
  for (const f of files) {
    const text = fs.readFileSync(new URL(f, src), 'utf8');
    if (f.endsWith('confetti.js')) {
      assert.match(text, /confetti\.create\(null, \{ useWorker: false/);
    } else {
      assert.doesNotMatch(text, /canvas-confetti/, `${f} must use services/confetti.js`);
    }
  }
});
