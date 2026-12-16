// SignerApp smoke, INT-B extension (docs/RESTORE-SPEC.md §7.4, §8.1 "Harness smoke", gates G-CSP and
// G-RPC of §10.2). Runs against a live site: the SignerApp's own image (signerapp/Dockerfile, the
// only one that serves the app and its relay: the harness with HARNESS_IMAGE=signerapp, BASE_URL
// http://127.0.0.1:28480, `docker run`, or https://signerapp.zertifier.com), or the website image
// (empower-x.io), where only the redirects to the new domain and the /signerapp/api 404 are left.
//
//   SMOKE_IMAGE=signerapp BASE_URL=... node test/smoke.mjs   the SignerApp's image (HARNESS_IMAGE=signerapp
//                                                            works too): the base smoke, then the checks below
//   BASE_URL=http://127.0.0.1:28480 node test/smoke.mjs     the website image: the base smoke (its pages,
//                                                            the redirects to https://signerapp.zertifier.com/)
//                                                            and every /signerapp/api route a JSON 404
//   node test/smoke.mjs --self-check                         only the expectations vs the repository files (no server)
//
// First runs test/harness/smoke.mjs (site, app files, HEAD relays; SMOKE_SKIP_BASE=1 skips it), then:
//   - expectations vs repository files (test/smoke/expect.mjs selfCheck(): nginx.conf headers and routes,
//     relay scripts' method/origin/limit calls, relay vectors), so the smoke cannot drift silently;
//   - CSP and Permissions-Policy exactly as §4.3 on the app (/, /index.html, a hashed asset) and on
//     the redirects and every API answer; frame-ancestors 'none' + X-Frame-Options DENY on the app;
//   - every /signerapp/api route (all exact nginx locations): its one method (405 + Allow for every
//     other method, HEAD included, before the origin check), its origin answers (403 for cross-site,
//     same-site, navigation, non-fetch destinations, a foreign/"null"/other-port Origin; a browser's
//     same-origin request accepted), JSON + one Cache-Control + the site's security headers on each answer;
//   - rate-limit answers: nginx's per-visitor concurrent-request limit of every route (the number read
//     from nginx.conf: one below it is served, at it the next request gets nginx's JSON 429 with
//     Retry-After: 1 and no-store), using requests held before their body so no PHP worker or upstream
//     is used; and lib.php's own limits where they are counted before any upstream request
//     (config 60/min, rpc 120/min, publish 5/10 min when on): JSON 429 with Retry-After = window.
//     The PHP limits run by default only against a 127.x BASE_URL (fresh visitor per run through
//     X-Forwarded-For, which the harness honours); SMOKE_RATE_LIMITS=1 forces them, =0 skips them;
//   - /config: 200 with exactly `Cache-Control: max-age=60`, its errors (403, 405, 429) no-store, the
//     five feature flags as booleans, no private section and no private upstream string in the body;
//   - publish 501 when off (N-U U1; the password of the request never echoed, U8), mydid 501 when off,
//     gas-request 503 {error, mailto} when not configured;
//   - an rpc deny matrix (N-RPC, G-RPC): non-allowlisted contract and selector, disallowed methods,
//     eth_getLogs on a non-allowlisted address / span 50 001 / before deployBlock, batch of 21, a bad call
//     inside a batch, sendRawTransaction to a non-allowlisted target, contract creation, another chain's
//     transaction, a legacy transaction, on an unknown chain / chain 1 / a read-only chain, batched; a
//     body over 64 KiB (nginx 413); no answer names an RPC upstream;
//   - every case of test/fixtures/relay-vectors/*.json through the real nginx + PHP (the vectors never
//     reach an upstream; files whose answer depends on a feature that is on are skipped);
//   - with SMOKE_LIVE=1 or HARNESS_ANVIL=1 one accepted rpc call (eth_chainId) through the upstream.
// Sends nothing to a notary, Clearing House, VAT service, mydid, provider node or mail server.
// Not covered here (they need an upstream request per slot): the PHP limits of verify, vat, probe,
// mydid, notary, resolve, compliance and gas-request (PHP tests and test/rate-limit.test.mjs cover them).
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  APP_HEADERS, SITE_HEADERS, ROUTES, METHODS, CROSS_ORIGIN, BUSY, PHP_LIMITED, PUBLISH_OFF, MYDID_OFF, PHP_LIMITS, IMAGE, CONFS,
  selfCheck, apiLocations, privateStrings, rpcUpstreams, vectors, rawTx
} from './smoke/expect.mjs';
import { client, visitor, sleep } from './smoke/http.mjs';

let passed = 0, failed = 0;
const notes = [];
function check(ok, what, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail && !ok ? `  (${detail})` : ''}`);
  return ok;
}
const section = (t) => console.log(`\n# ${t}`);
const skip = (what, why) => { notes.push(`${what}: ${why}`); console.log(`skip ${what} (${why})`); };
function finish() {
  if (notes.length) console.log(`\nskipped:\n${notes.map(n => `  - ${n}`).join('\n')}`);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

section('expectations vs repository files');
for (const [ok, what, detail] of selfCheck()) check(ok, what, detail);
if (process.argv.includes('--self-check')) finish();

const BASE = (process.env.BASE_URL || '').replace(/\/$/, '');
if (!BASE) { console.error('set BASE_URL (or run with --self-check)'); process.exit(2); }
console.log(`\ntarget image: ${IMAGE} (limits read from ${CONFS[IMAGE].join('/')})`);
const U = new URL(BASE);
const LOOPBACK = /^127\./.test(U.hostname);
const RATE_LIMITS = (process.env.SMOKE_RATE_LIMITS ?? (LOOPBACK ? '1' : '0')) === '1';
const STALL_MS = Number(process.env.SMOKE_STALL_MS || (LOOPBACK ? 250 : 800));

if (process.env.SMOKE_SKIP_BASE !== '1') {
  section('base smoke (test/harness/smoke.mjs)');
  const base = spawnSync(process.execPath, [fileURLToPath(new URL('./harness/smoke.mjs', import.meta.url))], { stdio: 'inherit', env: process.env });
  check(base.status === 0, 'test/harness/smoke.mjs passed', `exit ${base.status}`);
}

const { request, hold } = client(BASE);
const ME = visitor(); // this run's visitor for everything but the limit checks

if (IMAGE === 'website') {
  // empower-x.io no longer serves the SignerApp (2026-12-16): every route of its old relay is a
  // JSON 404 for its own method, with the site's headers; nothing reaches PHP.
  section('website image: the SignerApp and its relay are gone (https://signerapp.zertifier.com/)');
  for (const route of ROUTES) {
    const r = await request(`/signerapp/api/${route.probe.path}`, { method: route.method, from: ME,
      ...(route.method === 'POST' ? { headers: { 'Content-Type': route.probe.type ?? 'application/json' }, body: route.probe.body ?? '{}' } : {}) });
    const bad = Object.entries(SITE_HEADERS).filter(([k, v]) => r.h.get(k) !== v).map(([k]) => k).join(' ');
    check(r.status === 404 && r.json?.error === 'not found' && r.h.get('cache-control') === 'no-store' && !bad,
      `${route.method} /signerapp/api/${route.name} -> 404 {"error":"not found"}, no-store, site headers`, `${r.status} ${r.body.trim().slice(0, 80)} ${bad}`);
  }
  for (const p of ['/signerapp', '/signerapp/app/', '/es/signerapp.html']) {
    const r = await request(p, { from: ME });
    check(r.status === 301 && r.h.get('location') === 'https://signerapp.zertifier.com/', `GET ${p} -> 301 https://signerapp.zertifier.com/`, `${r.status} ${r.h.get('location')}`);
  }
  finish();
}
const api = (name, opts = {}) => request(`/signerapp/api/${name}`, { from: ME, ...opts });
const ct = (r) => (r.h.get('content-type') || '').split(';')[0];
const UPSTREAMS = rpcUpstreams();
const PRIVATE = privateStrings();

/** What is wrong with the headers of an API answer ('' when nothing). */
function apiHeaders(r, cache = 'no-store', { json = true } = {}) {
  const bad = [];
  if (json && ct(r) !== 'application/json') bad.push(`content-type ${r.h.get('content-type')}`);
  if (r.h.get('cache-control') !== cache) bad.push(`cache-control ${r.h.get('cache-control')}`);
  for (const [k, v] of Object.entries(SITE_HEADERS)) if (r.h.get(k) !== v) bad.push(`${k} ${r.h.get(k)}`);
  if (r.h.has('access-control-allow-origin')) bad.push(`access-control-allow-origin ${r.h.get('access-control-allow-origin')}`);
  return bad.join('; ');
}
/** What is wrong with an answer against {status (number or list), error?, mailto?, keys?, cache?}. */
function answer(r, exp) {
  const bad = [];
  const statuses = [].concat(exp.status);
  if (!statuses.includes(r.status)) bad.push(`status ${r.status}`);
  if (exp.error !== undefined && r.json?.error !== exp.error) bad.push(`error ${JSON.stringify(r.json?.error)}`);
  if ('mailto' in exp && r.json?.mailto !== exp.mailto) bad.push(`mailto ${JSON.stringify(r.json?.mailto)}`);
  if (exp.keys && JSON.stringify(Object.keys(r.json || {}).sort()) !== JSON.stringify([...exp.keys].sort())) bad.push(`keys ${Object.keys(r.json || {})}`);
  const h = apiHeaders(r, exp.cache ?? (r.status === 200 && exp.cache200 ? exp.cache200 : 'no-store'), { json: exp.json !== false });
  if (h) bad.push(h);
  return bad.join('; ');
}
const show = (r, bad) => `${bad} | ${r.status} ${r.body.trim().slice(0, 120)}`;

// ---- /config: the public configuration and its cache headers -------------------------------------
section('/signerapp/api/config');
let cfg = { features: {}, chains: {}, defaultChainId: 100, gasRequest: { mailto: null } };
{
  const r = await api('config');
  let bad = answer(r, { status: 200, cache: 'max-age=60' });
  check(!bad, 'GET config -> 200 JSON with exactly one Cache-Control: max-age=60 and the site headers', show(r, bad));
  if (r.json && typeof r.json === 'object') cfg = r.json;
  const flags = ['publish', 'gasRequest', 'mydid', 'deviceVault', 'ens'];
  check(flags.every(f => typeof cfg.features?.[f] === 'boolean'), 'config: the five feature flags are booleans', JSON.stringify(cfg.features));
  check(cfg.gasRequest && (cfg.gasRequest.mailto === null || typeof cfg.gasRequest.mailto === 'string'), 'config: gasRequest.mailto is a string or null');
  check(!('private' in (r.json || {})) && !/rpcUpstreams/.test(r.body), 'config: no private section');
  const leaked = PRIVATE.filter(s => r.body.includes(s));
  check(leaked.length === 0, 'config: no private upstream URL or e-mail in the body (I7)', leaked.join(' '));
  for (const [what, opts, status] of [
    ['cross-site GET config -> 403 no-store', { headers: { 'Sec-Fetch-Site': 'cross-site' } }, 403],
    ['POST config -> 405 no-store', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }, 405]
  ]) {
    const e = await api('config', opts);
    bad = answer(e, { status });
    check(!bad, what, show(e, bad));
  }
}
const DEF = cfg.defaultChainId ?? 100;

// ---- Headers: CSP and Permissions-Policy exactly as §4.3 ---------------------------------------
section('CSP and Permissions-Policy (§4.3, G-CSP)');
const appBad = (r) => Object.entries(APP_HEADERS).filter(([k, v]) => r.h.get(k) !== v).map(([k]) => `${k}: ${r.h.get(k)}`).join('; ');
const siteBad = (r) => Object.entries(SITE_HEADERS).filter(([k, v]) => r.h.get(k) !== v).map(([k]) => `${k}: ${r.h.get(k)}`).join('; ');
const frameAncestors = (r) => (r.h.get('content-security-policy') || '').split(';').map(s => s.trim()).filter(s => s.startsWith('frame-ancestors'));
{
  const index = await request('/');
  const asset = index.body.match(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/)?.[1];
  const pages = [['/', index], ['/index.html', await request('/index.html')]];
  if (asset) pages.push([asset, await request(asset)]);
  else check(false, 'the app index names a hashed asset under /assets/', index.status);
  for (const [p, r] of pages) {
    const bad = appBad(r);
    check(r.status === 200 && !bad, `GET ${p}: app CSP, Permissions-Policy (WebAuthn self only), X-Frame-Options DENY exactly`, `${r.status} ${bad}`);
    const fa = frameAncestors(r);
    check(fa.length === 1 && fa[0] === "frame-ancestors 'none'" && r.h.get('x-frame-options') === 'DENY',
      `GET ${p}: frame-ancestors 'none' (one directive) and X-Frame-Options DENY`, `${fa} ${r.h.get('x-frame-options')}`);
  }
  for (const p of ['/signerapp', '/signerapp/app/']) {
    // The old addresses only redirect to the app at /, with the site's headers.
    const r = await request(p);
    const bad = siteBad(r);
    check(r.status === 301 && r.h.get('location') === '/' && !bad,
      `GET ${p}: 301 /, website CSP and Permissions-Policy exactly`, `${r.status} ${r.h.get('location')} ${bad}`);
  }
  const r = await api('other');
  const bad = answer(r, { status: 404, error: 'not found' });
  check(!bad, 'GET /signerapp/api/other -> 404 JSON {"error":"not found"} with the site headers', show(r, bad));
}

// ---- Every route: method and origin answers --------------------------------------------------
section('every /signerapp/api route: method and origin answers (I6)');
const SAME_ORIGIN = { Origin: U.origin, 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty' };
const REFUSED = [
  { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }, { 'Sec-Fetch-Mode': 'navigate' },
  { 'Sec-Fetch-Dest': 'document' }, { 'Sec-Fetch-Dest': 'image' }, { Origin: 'https://evil.example' }, { Origin: 'null' },
  { Origin: `${U.protocol}//${U.hostname}:1` }
];
/** The route's probe request (method and origin pass; never an upstream). */
function probe(route, { headers = {}, method = route.method, from = ME } = {}) {
  const p = route.probe;
  const h = { ...headers };
  let body;
  if (method !== 'GET' && method !== 'HEAD') {
    body = p.body ?? '{}';
    h['Content-Type'] ??= p.type ?? 'application/json';
  }
  return request(`/signerapp/api/${p.path}`, { method, headers: h, body, from });
}
for (const route of ROUTES) {
  const exp = { ...route.accepted(cfg), cache200: 'max-age=60' };
  let r = await probe(route);
  let bad = answer(r, exp);
  check(!bad, `${route.method} ${route.name} (bad input / feature off) -> ${[].concat(exp.status).join('|')}${exp.error ? ` "${exp.error}"` : ''}`, show(r, bad));
  r = await probe(route, { headers: SAME_ORIGIN });
  bad = answer(r, exp);
  check(!bad, `${route.method} ${route.name} with a browser's same-origin headers is served (not 403)`, show(r, bad));
  const refused = [];
  for (const headers of REFUSED) {
    r = await probe(route, { headers });
    bad = answer(r, { status: 403, error: CROSS_ORIGIN, keys: ['error'] });
    if (bad) refused.push(`${JSON.stringify(headers)}: ${show(r, bad)}`);
  }
  check(!refused.length, `${route.name}: 403 {"error":"${CROSS_ORIGIN}"} for ${REFUSED.length} cross-origin variants (Sec-Fetch-Site/Mode/Dest, Origin)`, refused.join(' || '));
  const wrong = [];
  for (const method of [...METHODS.filter(m => m !== route.method), 'HEAD']) {
    r = await probe(route, { method });
    bad = answer(r, method === 'HEAD' ? { status: 405, json: false } : { status: 405, error: `use ${route.method}`, keys: ['error'] });
    if (r.h.get('allow') !== route.method) bad += ` allow ${r.h.get('allow')}`;
    if (bad) wrong.push(`${method}: ${show(r, bad)}`);
  }
  check(!wrong.length, `${route.name}: every other method (and HEAD) -> 405 {"error":"use ${route.method}"}, Allow: ${route.method}`, wrong.join(' || '));
  const other = route.method === 'GET' ? 'POST' : 'GET';
  r = await probe(route, { method: other, headers: { 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' } });
  bad = answer(r, { status: 405, error: `use ${route.method}` });
  check(!bad, `${route.name}: a wrong method is refused before the origin check (405, not 403)`, show(r, bad));
}

// ---- Feature switches: publish 501 when off, mydid 501, gas-request 503 -------------------------
section('features that are off (N-U U1, U8; N-M; N-G G1)');
if (!cfg.features.publish) {
  const secret = `never-echo-${visitor().replace(/:/g, '')}`;
  const body = JSON.stringify({ protocol: 'ftps-explicit', host: 'example.invalid', port: 21, user: 'u', password: secret, remoteRoot: '', authzJws: 'a.b.c', files: [{ name: 'did.json', text: '{}' }] });
  const r = await api('publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  const bad = answer(r, { status: 501, error: PUBLISH_OFF, keys: ['error'] });
  check(!bad, `POST publish while features.publish=false -> 501 {"error":"${PUBLISH_OFF}"}`, show(r, bad));
  check(!r.body.includes(secret) && ![...r.h.values()].some(v => v.includes(secret)), 'publish: the request password is in no part of the answer (U8)');
} else skip('publish 501', 'features.publish is on here (G-PUBLISH passed?)');
if (!cfg.features.mydid) {
  const r = await api('mydid', { method: 'POST', headers: { 'Content-Type': 'application/x-pem-file', 'X-Consent': 'mydid-upload' }, body: '-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----\n' });
  const bad = answer(r, { status: 501, error: MYDID_OFF, keys: ['error'] });
  check(!bad, 'POST mydid with consent while features.mydid=false -> 501', show(r, bad));
} else skip('mydid 501', 'features.mydid is on here');
if (!cfg.features.gasRequest) {
  const r = await api('gas-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const bad = answer(r, { status: 503, keys: ['error', 'mailto'], mailto: cfg.gasRequest?.mailto ?? null });
  check(!bad, 'POST gas-request while not configured -> 503 {error, mailto = config gasRequest.mailto} (pool 9000)', show(r, bad));
} else skip('gas-request 503', 'features.gasRequest is on here (only the empty-form 400/503 above was sent)');

// ---- rpc deny matrix --------------------------------------------------------------------------
section('rpc deny matrix (N-RPC, G-RPC)');
const DEAD = '0x000000000000000000000000000000000000dEaD';
const chain = cfg.chains?.[DEF] ?? {};
const cs = chain.contracts?.credentialsStorage ?? null;
const deployBlock = Number.isInteger(chain.deployBlock) ? chain.deployBlock : null;
const hex = (n) => `0x${n.toString(16)}`;
const call = (method, params, c = DEF) => ({ chain: c, method, params });
const NOT_ALLOWED = 'contract or function not allowed';
const SPAN = 'eth_getLogs spans at most 50000 blocks';
const deadRaw = rawTx(NOT_ALLOWED);
const MATRIX = [
  ['eth_call to a contract not in the allowlist', call('eth_call', [{ to: DEAD, data: '0x12345678' }, 'latest']), 403, NOT_ALLOWED],
  ['eth_estimateGas of a call to a contract not in the allowlist', call('eth_estimateGas', [{ to: DEAD, data: '0x12345678' }]), 403, NOT_ALLOWED],
  ...['personal_sign', 'eth_sign', 'eth_signTypedData_v4', 'eth_sendTransaction', 'eth_accounts', 'eth_getStorageAt', 'eth_newFilter',
    'eth_subscribe', 'debug_traceTransaction', 'admin_nodeInfo', 'txpool_content', 'wallet_addEthereumChain']
    .map(m => [`method ${m}`, call(m, []), 403, 'method not allowed']),
  ['eth_getLogs without an address', call('eth_getLogs', [{ fromBlock: '0x1', toBlock: '0x2' }]), 403, 'eth_getLogs must name the contracts (address)'],
  ['eth_getLogs of a contract not in the allowlist', call('eth_getLogs', [{ address: DEAD, fromBlock: '0x1', toBlock: '0x2' }]), 403, 'contract not allowed'],
  ['batch of 21 calls', Array.from({ length: 21 }, () => call('eth_chainId', [])), 400, 'a batch holds at most 20 calls'],
  ['batch of 20 whose last call is personal_sign', [...Array.from({ length: 19 }, () => call('eth_chainId', [])), call('personal_sign', ['0x00', DEAD])], 403, 'method not allowed'],
  ['eth_sendRawTransaction to a contract not in the allowlist', call('eth_sendRawTransaction', [deadRaw]), 403, NOT_ALLOWED],
  ['eth_sendRawTransaction creating a contract', call('eth_sendRawTransaction', [rawTx('contract creation is not allowed')]), 403, 'contract creation is not allowed'],
  ['eth_sendRawTransaction of another chain\'s transaction', call('eth_sendRawTransaction', [rawTx('the transaction is for another chain')]), 400, 'the transaction is for another chain'],
  ['eth_sendRawTransaction of a legacy (type-0) transaction', call('eth_sendRawTransaction', [rawTx('only type-2 (EIP-1559) transactions are accepted')]), 400, 'only type-2 (EIP-1559) transactions are accepted'],
  ['eth_sendRawTransaction on an unknown chain (424242)', call('eth_sendRawTransaction', [deadRaw], 424242), 400, 'unknown chain'],
  ['eth_sendRawTransaction in a batch', [call('eth_chainId', []), call('eth_sendRawTransaction', [deadRaw])], 400, 'eth_sendRawTransaction cannot be batched']
];
if (cs) {
  const from = Math.max(deployBlock ?? 0, 1_000_000);
  MATRIX.push(
    ['eth_call to CredentialsStorage with a selector not in its allowlist', call('eth_call', [{ to: cs, data: '0xdeadbeef' }, 'latest']), 403, NOT_ALLOWED],
    ['eth_getLogs over 50 001 blocks (both ends count)', call('eth_getLogs', [{ address: cs, fromBlock: hex(from), toBlock: hex(from + 50000) }]), 400, SPAN],
    ['a batch holding an eth_getLogs over 50 001 blocks', [call('eth_chainId', []), call('eth_getLogs', [{ address: cs, fromBlock: hex(from), toBlock: hex(from + 50000) }])], 400, SPAN]
  );
  if (deployBlock > 0) {
    MATRIX.push(['eth_getLogs from before deployBlock', call('eth_getLogs', [{ address: cs, fromBlock: hex(deployBlock - 1), toBlock: hex(deployBlock) }]), 400, 'fromBlock is before the contracts were deployed']);
  } else skip('eth_getLogs before deployBlock', `deployBlock of chain ${DEF} is ${chain.deployBlock}`);
} else skip('allowlisted-contract cases (selector, span, deployBlock)', `chain ${DEF} has no credentialsStorage in /config`);
const CHAIN1 = 'chain 1 is relayed only for ENS lookups, when they are enabled';
if (cfg.chains?.['1']) {
  MATRIX.push(['eth_sendRawTransaction on chain 1', call('eth_sendRawTransaction', [deadRaw], 1), 403, CHAIN1],
    ['eth_getBalance on chain 1', call('eth_getBalance', [DEAD, 'latest'], 1), 403, CHAIN1]);
} else MATRIX.push(['eth_sendRawTransaction on chain 1 (not configured)', call('eth_sendRawTransaction', [deadRaw], 1), 400, 'unknown chain']);
for (const [id, c] of Object.entries(cfg.chains ?? {})) {
  if (Number(id) === DEF || id === '1' || c?.writes === true) continue;
  MATRIX.push([`eth_sendRawTransaction on read-only chain ${id}`, call('eth_sendRawTransaction', [deadRaw], Number(id)), 403, 'this chain is read-only'],
    [`eth_estimateGas on read-only chain ${id}`, call('eth_estimateGas', [{ to: DEAD, data: '0x' }], Number(id)), 403, 'this chain is read-only']);
}
if (DEF !== 100) skip('raw transaction vectors', `they are signed for chain 100, the default chain here is ${DEF}`);
for (const [what, body, status, error] of MATRIX) {
  if (DEF !== 100 && JSON.stringify(body).includes('eth_sendRawTransaction')) continue;
  const r = await api('rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let bad = answer(r, { status, error, keys: ['error'] });
  if (UPSTREAMS.some(s => r.body.includes(s))) bad += ' names an upstream';
  check(!bad, `rpc: ${what} -> ${status} "${error}"`, show(r, bad));
}
{
  const big = JSON.stringify(call('eth_call', [{ to: DEAD, data: `0x${'00'.repeat(33 * 1024)}` }, 'latest']));
  try {
    const r = await api('rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: big });
    const bad = answer(r, { status: 413, json: false });
    check(!bad, `rpc: a ${big.length}-byte body (over 64 KiB) -> 413 from nginx, no-store`, show(r, bad));
  } catch (e) {
    check(false, `rpc: a ${big.length}-byte body (over 64 KiB) -> 413 from nginx`, e.cause?.code || e.message);
  }
}

// ---- Relay vectors through the real nginx + PHP ----------------------------------------------------
section('relay vectors (test/fixtures/relay-vectors) through nginx');
const GATED = { 'publish.json': 'publish', 'mydid.json': 'mydid', 'gas-request.json': 'gasRequest' };
for (const [file, { cases = [] }] of Object.entries(vectors())) {
  if (GATED[file] && cfg.features[GATED[file]]) { skip(file, `features.${GATED[file]} is on here`); continue; }
  if (file === 'gas-request.json' && cfg.gasRequest?.mailto !== null) { skip(file, 'gasRequest.mailto is set here'); continue; }
  const bad = [];
  for (const c of cases) {
    const headers = { ...(c.headers || {}) };
    let body;
    if (c.body !== undefined) {
      body = typeof c.body === 'string' ? c.body : JSON.stringify(c.body);
      if (typeof c.body !== 'string' && !Object.keys(headers).some(h => h.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
    }
    const r = await request(c.path, { method: c.method, headers, body, from: ME });
    const e = c.expect;
    const why = [];
    if (r.status !== e.status) why.push(`status ${r.status}`);
    if (e.jsonKeys && JSON.stringify(Object.keys(r.json || {}).sort()) !== JSON.stringify([...e.jsonKeys].sort())) why.push(`keys ${Object.keys(r.json || {})}`);
    for (const [k, v] of Object.entries(e.json || {})) if (JSON.stringify(r.json?.[k]) !== JSON.stringify(v)) why.push(`${k} ${JSON.stringify(r.json?.[k])}`);
    for (const [k, v] of Object.entries(e.headers || {})) if (r.h.get(k) !== v) why.push(`${k}: ${r.h.get(k)}`);
    const h = apiHeaders(r);
    if (h) why.push(h);
    if (why.length) bad.push(`${c.name}: ${why.join('; ')}`);
  }
  check(!bad.length, `${file}: ${cases.length} cases answer as in the vectors, JSON, no-store, site headers`, bad.join(' || '));
}

// ---- Rate limits: nginx's concurrent-request limits ------------------------------------------------
section('rate limits: nginx concurrent requests per visitor (limit_conn, numbers from nginx.conf)');
const LOCS = Object.fromEntries(apiLocations().map(l => [l.name, l]));
for (const route of ROUTES) {
  const n = LOCS[route.name]?.perVisitor;
  if (!Number.isFinite(n)) { check(false, `${route.name}: per-visitor limit in nginx.conf`); continue; }
  const who = visitor();
  const held = [];
  try {
    for (let i = 0; i < n - 1; i++) held.push(await hold(`/signerapp/api/${route.probe.path}`, { method: route.method, from: who }));
    await sleep(STALL_MS);
    let r = await probe(route, { from: who });
    let bad = answer(r, { ...route.accepted(cfg), cache200: 'max-age=60' });
    check(!bad, `${route.name}: with ${n - 1} request(s) of the same visitor in flight the next one is served`, show(r, bad));
    held.push(await hold(`/signerapp/api/${route.probe.path}`, { method: route.method, from: who }));
    await sleep(STALL_MS);
    r = await probe(route, { from: who });
    bad = answer(r, { status: 429, error: BUSY.error, keys: ['error'] });
    if (r.h.get('retry-after') !== '1') bad += ` retry-after ${r.h.get('retry-after')}`;
    check(!bad, `${route.name}: with ${n} in flight the next one gets nginx's JSON 429, Retry-After: 1, no-store`, show(r, bad));
    const early = held.map(x => x.answered).filter(Boolean);
    check(!early.length, `${route.name}: the held requests were still waiting for their body`, early.join(', '));
  } catch (e) {
    check(false, `${route.name}: concurrent-request check`, e.message);
  } finally {
    held.forEach(x => x.close());
    await sleep(150);
  }
}

// ---- Rate limits: lib.php's own (counted before any upstream) ---------------------------------
section('rate limits: lib.php per visitor (config, rpc, publish and publish-uploader when on)');
if (!RATE_LIMITS) {
  skip('PHP rate limits', 'BASE_URL is not a 127.x harness (set SMOKE_RATE_LIMITS=1 to run them anyway: they use the tester\'s own budget there)');
} else {
  for (const [name, l] of Object.entries(PHP_LIMITS)) {
    const route = ROUTES.find(r => r.name === name);
    if (name === 'publish' && !cfg.features.publish) { skip('publish PHP limit', 'features.publish is off (501 comes before the limit)'); continue; }
    if (name === 'publish-uploader' && !cfg.features.uploader) { skip('publish-uploader PHP limit', 'features.uploader is off (no UPLOADER_API_KEY: 501 comes before the limit)'); continue; }
    const who = visitor();
    let early = null;
    for (let i = 0; i < l.max && !early; i++) {
      const r = await probe(route, { from: who });
      if (r.status === 429) early = `request ${i + 1}: ${r.body.trim()}`;
    }
    check(!early, `${name}: ${l.max} requests of one visitor within ${l.window} s are served`, early);
    let r = await probe(route, { from: who });
    let bad = answer(r, { status: 429, error: PHP_LIMITED, keys: ['error'] });
    if (r.h.get('retry-after') !== String(l.window)) bad += ` retry-after ${r.h.get('retry-after')}`;
    check(!bad, `${name}: request ${l.max + 1} -> 429 {"error":"${PHP_LIMITED}"}, Retry-After: ${l.window}, no-store`, show(r, bad));
    r = await probe(route, { from: visitor() });
    bad = answer(r, { ...route.accepted(cfg), cache200: 'max-age=60' });
    check(!bad, `${name}: another visitor is still served (the limit is per visitor; X-Forwarded-For honoured from the loopback proxy)`, show(r, bad));
  }
}

// ---- One accepted rpc call through the upstream (opt-in) -------------------------------------------
if (process.env.SMOKE_LIVE === '1' || process.env.HARNESS_ANVIL === '1') {
  section('rpc: one accepted call');
  const r = await api('rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(call('eth_chainId', [])) });
  const want = chain.chainParams?.chainId ?? hex(DEF);
  let bad = answer(r, { status: 200 });
  if (r.json?.result !== want) bad += ` result ${JSON.stringify(r.json?.result)}`;
  if (UPSTREAMS.some(s => r.body.includes(s))) bad += ' names an upstream';
  check(!bad, `rpc eth_chainId on chain ${DEF} -> 200 {result: "${want}"}, no upstream named`, show(r, bad));
} else skip('accepted rpc call', 'set SMOKE_LIVE=1 or HARNESS_ANVIL=1');

finish();
