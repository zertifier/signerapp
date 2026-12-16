// Checks a running site (the harness, or the real image) the way the browser and the
// SignerApp use it. Usage: BASE_URL=http://127.0.0.1:28480 node signerapp/test/harness/smoke.mjs
// SMOKE_IMAGE=signerapp (or HARNESS_IMAGE=signerapp): the target is the SignerApp's own site
// (signerapp/Dockerfile: the harness in that mode, `docker run`, or https://signerapp.zertifier.com),
// which serves nothing but the app and the EMPOWER-X policy files it uses: / and /index.html are the
// app, every other built file sits at its own path, the old /signerapp and /signerapp/app/ addresses
// redirect to /, www.<domain> to https://<domain>/... (checked with made-up Host headers on a
// loopback BASE_URL, and at https://www.<domain> on the live domain), and anything else is a 404
// (no fallback to the app's HTML). Then the relay checks below.
// Without it (the website image, empower-x.io): its pages and contact form, and the SignerApp is
// gone from it: every /signerapp* address of the app redirects to https://signerapp.zertifier.com/
// and /signerapp/api/* is a JSON 404; no app file and no relay check.
// Sends no request to a notary or Clearing House (every compliance case fails validation first): the only outside request is one
// resolve of deltaDAO's notary did.json (skip it with SMOKE_NO_RESOLVE=1), plus one live VAT check with SMOKE_LIVE=1.
// The resolve checks of private addresses answer 400 with HARNESS_ANVIL=1 too: the test switch admits only the
// loopback literals of the server configuration (lib.php vetted_ip(), I13).
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import http from 'node:http';

const BASE = (process.env.BASE_URL || '').replace(/\/$/, '');
const SIGNERAPP_IMAGE = (process.env.SMOKE_IMAGE || process.env.HARNESS_IMAGE || 'website') === 'signerapp';
if (!BASE) { console.error('set BASE_URL'); process.exit(2); }
const DIST = fileURLToPath(new URL('../../dist/', import.meta.url));
// Where empower-x.io sends every old address of the app.
const NEW_HOME = 'https://signerapp.zertifier.com/';
// The app's headers (docs/RESTORE-SPEC.md §4.3, D32): never framed, the only page allowed WebAuthn.
const APP_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'SAMEORIGIN',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), publickey-credentials-create=(), publickey-credentials-get=()'
};
const APP_SECURITY = {
  ...SECURITY,
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), publickey-credentials-create=(self), publickey-credentials-get=(self), payment=(), usb=(), serial=(), hid=(), bluetooth=()',
  'cross-origin-opener-policy': 'same-origin'
};
let failed = 0, passed = 0;
function check(ok, what, detail = '') {
  if (ok) passed++; else failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `  (${detail})` : ''}`);
}
async function get(path, init = {}) {
  const res = await fetch(BASE + path, { redirect: 'manual', ...init });
  const body = await res.text();
  return { status: res.status, h: res.headers, body };
}
const ct = (r) => (r.h.get('content-type') || '').split(';')[0];
const isSiteCsp = (r) => /fonts\.googleapis\.com/.test(r.h.get('content-security-policy') || '');
const hasSecurity = (r) => Object.entries(SECURITY).every(([k, v]) => r.h.get(k) === v);
const hasAppSecurity = (r) => Object.entries(APP_SECURITY).every(([k, v]) => r.h.get(k) === v);
const index = readFileSync(join(DIST, 'index.html'), 'utf8');
const isApp = (r) => r.status === 200 && ct(r) === 'text/html' && r.body === index && r.h.get('content-security-policy') === APP_CSP
  && hasAppSecurity(r) && r.h.get('cache-control') === 'no-cache';

// Site
let r = await get('/healthz');
check(r.status === 200 && r.body === 'ok\n', 'GET /healthz', r.status);
if (!SIGNERAPP_IMAGE) {
  r = await get('/');
  check(r.status === 200 && ct(r) === 'text/html' && isSiteCsp(r) && hasSecurity(r), 'GET / site page with site CSP', r.status);
  r = await get('/join');
  check(r.status === 200 && ct(r) === 'text/html' && isSiteCsp(r) && hasSecurity(r) && r.body.includes(`href="${NEW_HOME}"`),
    `GET /join: site page whose "Open SignerApp" buttons link ${NEW_HOME}`, r.status);
  // The contact form still runs in this image's PHP-FPM pool: a GET is its status answer, a POST
  // without the required fields is refused before any mail.
  r = await get('/contact-handler.php');
  check(r.status === 200 && ct(r) === 'application/json' && JSON.parse(r.body).success === true && r.h.get('cache-control')?.includes('no-store'),
    'GET /contact-handler.php: answered by PHP-FPM (contact pool), no-store', `${r.status} ${r.body.trim().slice(0, 80)}`);
  r = await get('/contact-handler.php', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: 'name=&email=' });
  check(r.status === 422 && ct(r) === 'application/json' && JSON.parse(r.body).success === false,
    'POST /contact-handler.php without the required fields -> 422 JSON (no mail sent)', `${r.status} ${r.body.trim().slice(0, 80)}`);
} else {
  // The SignerApp's own domain: / and /index.html are the app.
  for (const p of ['/', '/index.html']) {
    r = await get(p);
    check(isApp(r), `GET ${p}: the built index.html, app CSP, app security headers, no-cache`, `${r.status} ${r.h.get('cache-control')}`);
  }
  // It serves nothing else: no website page, and no fallback to the app's HTML (the app has no
  // path routes).
  for (const p of ['/join', '/signerappx', '/ca/signerapp', '/signerapp/apix', '/signerapp/x', '/x/y', '/files/', '/50x.html', '/assets/']) {
    r = await get(p);
    check(r.status === 404 && r.body !== index, `GET ${p} -> 404 (signerapp image: nothing but the app, no fallback)`, r.status);
  }
}
// The app's old addresses. On the SignerApp's own domain they lead to / (relative, so it stays on
// https and the domain); on empower-x.io, in every language, to the app's own site.
const OLD_PAGES = SIGNERAPP_IMAGE
  ? ['/signerapp', '/signerapp/', '/signerapp.html', '/signerapp/app', '/signerapp/app/', '/signerapp/app/x/y', '/signerapp/app/assets/index-old.js']
  : ['/signerapp', '/signerapp/', '/signerapp.html', '/ca/signerapp', '/es/signerapp', '/ca/signerapp/', '/ca/signerapp.html', '/es/signerapp.html',
      '/signerapp/app', '/signerapp/app/', '/signerapp/app/x', '/signerapp/app/x/y?z=1', '/signerapp/app/assets/index-old.js'];
const OLD_TARGET = SIGNERAPP_IMAGE ? '/' : NEW_HOME;
for (const p of OLD_PAGES) {
  r = await get(p);
  check(r.status === 301 && r.h.get('location') === OLD_TARGET && hasSecurity(r),
    `GET ${p} -> 301 ${OLD_TARGET} with the site headers`, `${r.status} ${r.h.get('location')}`);
}
// fetch() ignores a Host header, so these go through node:http.
const withHost = (path, host, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const u = new URL(`${BASE}${path}`);
  const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: { ...headers, Host: host } }, (res) => {
    let text = '';
    res.setEncoding('utf8');
    res.on('data', (d) => { text += d; });
    res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location, body: text }));
  });
  req.on('error', reject);
  req.end(body);
});
if (!SIGNERAPP_IMAGE) {
  const www = await withHost('/join?x=1', 'www.empower-x.io');
  check(www.status === 301 && www.location === 'https://empower-x.io/join?x=1', 'www.empower-x.io -> 301 https://empower-x.io/…', `${www.status} ${www.location}`);
  const old = await withHost('/signerapp/app/', 'empower-x.io');
  check(old.status === 301 && old.location === NEW_HOME, `Host empower-x.io: /signerapp/app/ -> 301 ${NEW_HOME}`, `${old.status} ${old.location}`);
} else if (/^(127\.|\[::1\]$|localhost$)/.test(new URL(BASE).hostname)) {
  // The container itself (the harness, `docker run`): any Host reaches it, so made-up names show
  // the domain is not written in the config: www.<any domain> goes to https://<that domain>, path
  // and query kept.
  for (const [path, host, want] of [
    ['/x?y=1', 'www.example.test', 'https://example.test/x?y=1'],
    ['/', 'www.signerapp.zertifier.com', 'https://signerapp.zertifier.com/']
  ]) {
    const www = await withHost(path, host);
    check(www.status === 301 && www.location === want, `Host ${host}: ${path} -> 301 ${want}`, `${www.status} ${www.location}`);
  }
  // The domain itself (any other name) gets the app at /, and relative redirects.
  for (const host of ['signerapp.zertifier.com', 'example.test']) {
    const apex = await withHost('/', host);
    check(apex.status === 200 && apex.body === index, `Host ${host}: / -> 200 the app`, apex.status);
    const old = await withHost('/signerapp/app/', host);
    check(old.status === 301 && old.location === '/', `Host ${host}: /signerapp/app/ -> 301 / (relative, same domain)`, `${old.status} ${old.location}`);
  }
  // The relay takes the app's own requests on the new domain: a browser's same-origin POST from
  // https://signerapp.zertifier.com reaches rpc.php (its 400 for an empty body, not the 403 of the
  // origin check); the same request from the old origin, empower-x.io, is refused.
  const relay = (origin) => withHost('/signerapp/api/rpc', 'signerapp.zertifier.com', {
    method: 'POST', body: '{}',
    headers: { 'Content-Type': 'application/json', Origin: origin, 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty' }
  });
  let rr = await relay('https://signerapp.zertifier.com');
  check(rr.status === 400 && /chain must be a chain id number/.test(rr.body),
    'Host signerapp.zertifier.com: POST /signerapp/api/rpc with Origin https://signerapp.zertifier.com is accepted (rpc.php answers 400 for {})', `${rr.status} ${rr.body.trim()}`);
  rr = await relay('https://empower-x.io');
  check(rr.status === 403, 'Host signerapp.zertifier.com: the same POST with Origin https://empower-x.io -> 403', `${rr.status} ${rr.body.trim()}`);
} else {
  // The live domain, behind nginx-proxy, which routes only the stack's own names: ask
  // https://www.<domain> itself (its certificate covers www too, SIGNERAPP_HOSTS).
  const apex = new URL(BASE).host.replace(/^www\./i, '');
  const want = `https://${apex}/x?y=1`;
  const res = await fetch(`https://www.${apex}/x?y=1`, { redirect: 'manual' }).catch(e => ({ status: String(e.cause?.code || e.message), headers: new Headers() }));
  check(res.status === 301 && res.headers.get('location') === want, `https://www.${apex}/x?y=1 -> 301 ${want}`, `${res.status} ${res.headers.get('location')}`);
}
{
  // The EMPOWER-X ODRL policy files the app links (Data Provider) and fetches same-origin (Service
  // Offering designer): both images serve them at the same paths, byte for byte the repository's,
  // readable by any site.
  const POLICIES = fileURLToPath(new URL('../../../CONTEXT/empowerx-machine-readable/policies/', import.meta.url));
  for (const [p, file, type] of [
    // application/json: try_files serves the .odrl.json file, whose extension sets the type (the
    // location's default_type application/ld+json never applies, on empower-x.io either).
    ...['open', 'participants', 'restricted', 'compute-to-data'].map(n => [`/policies/${n}`, `${n}.odrl.json`, 'application/json']),
    ['/files/policies/policy-mapping.json', 'policy-mapping.json', 'application/json'],
    ['/files/policies/open.odrl.json', 'open.odrl.json', 'application/json']
  ]) {
    r = await get(p);
    check(r.status === 200 && ct(r) === type && r.body === readFileSync(join(POLICIES, file), 'utf8')
      && r.h.get('access-control-allow-origin') === '*' && isSiteCsp(r) && hasSecurity(r),
    `GET ${p}: ${file}, ${type}, CORS *, site headers`, `${r.status} ${ct(r)} ${r.h.get('access-control-allow-origin')}`);
  }
  for (const p of ['/policies/other', '/files/policies/missing.json', ...(SIGNERAPP_IMAGE ? ['/files/rulebook/rulebook-index.json'] : [])]) {
    r = await get(p);
    check(r.status === 404, `GET ${p} -> 404${SIGNERAPP_IMAGE ? ' (signerapp image: only the policy files)' : ''}`, r.status);
  }
}

if (!SIGNERAPP_IMAGE) {
  // empower-x.io: the SignerApp's backend is gone too. Every /signerapp/api/ path, the old routes
  // included and whatever the method, is a JSON 404 that no cache keeps; nothing reaches PHP.
  for (const [p, init] of [
    ['config', {}], ['rpc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }],
    ['gas-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }],
    ['compliance?ch=x&vcid=https%3A%2F%2Fexample.com%2F1', { method: 'POST', headers: { 'Content-Type': 'application/vp+jwt' }, body: 'x' }],
    ['notary', {}], ['resolve', {}], ['publish-uploader', { method: 'POST', body: '{}' }], ['other', {}], ['', {}]
  ]) {
    r = await get(`/signerapp/api/${p}`, init);
    let json = null;
    try { json = JSON.parse(r.body); } catch { /* reported below */ }
    check(r.status === 404 && ct(r) === 'application/json' && json?.error === 'not found' && r.h.get('cache-control') === 'no-store' && hasSecurity(r),
      `${init.method || 'GET'} /signerapp/api/${p} -> 404 {"error":"not found"}, no-store (the SignerApp left empower-x.io)`, `${r.status} ${ct(r)} ${r.body.trim().slice(0, 60)}`);
  }
  // Nor is any app file here.
  r = await get('/zertifier-z.png');
  check(r.status === 404, 'GET /zertifier-z.png -> 404 (no app file on empower-x.io)', r.status);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

// App: every file of dist/ at its own path under / (index.html is checked above)
const TYPES = { js: 'application/javascript', css: 'text/css', woff: 'font/woff', woff2: 'font/woff2', svg: 'image/svg+xml',
  png: 'image/png', ico: 'image/x-icon', html: 'text/html', json: 'application/json', txt: 'text/plain', webmanifest: 'application/manifest+json' };
function* files(dir, rel = '') {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) yield* files(join(dir, e.name), `${rel}${e.name}/`);
    else yield `${rel}${e.name}`;
  }
}
let assets = 0;
for (const f of files(DIST)) {
  if (f === 'index.html') continue;
  const res = await fetch(`${BASE}/${f}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const want = TYPES[f.split('.').pop()];
  const okType = !want || (res.headers.get('content-type') || '').split(';')[0] === want;
  const same = buf.equals(readFileSync(join(DIST, f)));
  const cache = f.startsWith('assets/') ? 'public, max-age=31536000, immutable' : null;
  const ok = res.status === 200 && okType && same && res.headers.get('content-security-policy') === APP_CSP
    && hasAppSecurity({ h: res.headers }) && (!cache || res.headers.get('cache-control') === cache);
  assets++;
  if (!ok) check(false, `GET /${f}`, `${res.status} ${res.headers.get('content-type')} same=${same} cache=${res.headers.get('cache-control')}`);
  else passed++;
}
console.log(`ok   ${assets} app files: 200, byte-identical, right Content-Type, app CSP, security headers, immutable cache for assets/`);
r = await get('/assets/missing-0000.js');
check(r.status === 404 && r.body !== index && !/immutable/.test(r.h.get('cache-control') || ''),
  'missing hashed asset is a 404, not the app, and not cached as immutable', `${r.status} ${r.h.get('cache-control')}`);

// API: bad input never reaches an upstream
const api = (p, init) => get(`/signerapp/api/${p}`, init);
const jsonErr = (res, status) => res.status === status && ct(res) === 'application/json' && res.h.get('cache-control') === 'no-store';
const BAD = [
  ['resolve', 400], ['resolve?url=http%3A%2F%2Fexample.com%2Fa.json', 400], ['resolve?url=https%3A%2F%2Fexample.com%2Fa.html', 400],
  ['resolve?url=https%3A%2F%2F127.0.0.1%2Fa.json', 400], ['resolve?url=https%3A%2F%2F%5B%3A%3A1%5D%2Fa.json', 400],
  ['resolve?url=https%3A%2F%2F169.254.169.254%2Fa.json', 400], ['resolve?url=https%3A%2F%2Fexample.com%3A8443%2Fa.json', 400],
  ['resolve?url=https%3A%2F%2Fu%3Ap%40example.com%2Fa.json', 400],
  ['notary', 400], ['notary?notary=nope&type=vat-id&value=X&vcId=https%3A%2F%2Fexample.com%2F1&subjectId=https%3A%2F%2Fexample.com%2F2', 400],
  ['notary?notary=notary-deltadao-v2&type=tax-id&value=X&vcId=https%3A%2F%2Fexample.com%2F1&subjectId=https%3A%2F%2Fexample.com%2F2', 400],
  ['notary?notary=notary-deltadao-v2&type=vat-id&value=%2F..%2F&vcId=https%3A%2F%2Fexample.com%2F1&subjectId=https%3A%2F%2Fexample.com%2F2', 400],
  ['notary?notary=notary-deltadao-v2&type=vat-id&value=ESB05303755&vcId=http%3A%2F%2Fexample.com%2F1&subjectId=https%3A%2F%2Fexample.com%2F2', 400],
  ['other', 404]
];
for (const [p, s] of BAD) { r = await api(p); check(jsonErr(r, s), `GET /signerapp/api/${p} -> ${s}`, `${r.status} ${r.body.trim()}`); }
r = await api('notary?notary=notary-deltadao-v2', { method: 'POST' });
check(jsonErr(r, 405), 'POST /signerapp/api/notary -> 405', `${r.status} ${r.body.trim()}`);
const vp = 'eyJhbGciOiJFUzI1NiJ9.e30.c2ln';
const post = (q, type = 'application/vp+jwt', body = vp) => api(`compliance?${q}`, { method: 'POST', headers: { 'Content-Type': type }, body });
r = await post('ch=nope&vcid=https%3A%2F%2Fexample.com%2F1');
check(jsonErr(r, 400) && /unknown Clearing House/.test(r.body), 'POST compliance with unknown ch -> 400', `${r.status} ${r.body.trim()}`);
r = await post('ch=ch-deltadao-v2&vcid=http%3A%2F%2Fexample.com%2F1');
check(jsonErr(r, 400), 'POST compliance with http vcid -> 400', `${r.status} ${r.body.trim()}`);
r = await post('ch=ch-deltadao-v2&vcid=https%3A%2F%2Fexample.com%2F1', 'application/json');
check(jsonErr(r, 415), 'POST compliance as application/json -> 415', `${r.status} ${r.body.trim()}`);
r = await post('ch=ch-deltadao-v2&vcid=https%3A%2F%2Fexample.com%2F1', 'application/vp+jwt', 'not a jwt');
check(jsonErr(r, 400), 'POST compliance with a non-JWT body -> 400', `${r.status} ${r.body.trim()}`);
r = await api('compliance?ch=ch-deltadao-v2&vcid=https%3A%2F%2Fexample.com%2F1');
check(jsonErr(r, 405), 'GET compliance -> 405', `${r.status} ${r.body.trim()}`);

// The restore's endpoints (§4.2): each is an exact route to its own script. Whatever the script
// does with the request (501 while it is a wave-0 stub, 4xx on an empty body once implemented),
// the answer is JSON with no-store (config: max-age=60 for its 200, set by config.php and passed
// through by nginx; no-store for its errors) and the site's security headers; a wrong method is
// 405 and a cross-site request 403 (I6). gas-request runs in the gas-request pool (9000): its script lives only
// in /srv/contact, so any JSON answer from it shows the route reaches that pool.
const NEW_ROUTES = [
  ['config', 'GET'], ['rpc', 'POST'], ['verify', 'POST'], ['vat', 'POST'], ['mydid', 'POST'],
  ['probe', 'POST'], ['publish', 'POST'], ['publish-uploader', 'POST'], ['gas-request', 'POST']
];
for (const [route, method] of NEW_ROUTES) {
  const init = method === 'POST' ? { method, headers: { 'Content-Type': 'application/json' }, body: '{}' } : { method };
  r = await api(route, init);
  const cache = route === 'config' && r.status === 200 ? 'max-age=60' : 'no-store';
  check(r.status !== 404 && ![500, 502, 504].includes(r.status) && ct(r) === 'application/json' && r.h.get('cache-control') === cache && hasSecurity(r),
    `${method} /signerapp/api/${route}: answered by its script as JSON, ${cache} (one Cache-Control), security headers`,
    `${r.status} ${r.h.get('cache-control')} ${r.body.trim().slice(0, 80)}`);
  const wrong = method === 'GET' ? 'POST' : 'GET';
  r = await api(route, { method: wrong });
  check(jsonErr(r, 405) && r.h.get('allow') === method, `${wrong} /signerapp/api/${route} -> 405 (Allow: ${method})`, `${r.status} ${r.body.trim()}`);
  r = await api(route, { ...init, headers: { ...(init.headers || {}), 'Sec-Fetch-Site': 'cross-site' } });
  check(jsonErr(r, 403), `cross-site ${method} /signerapp/api/${route} -> 403`, `${r.status} ${r.body.trim()}`);
}
// F3b (.cr/F3b.md §4): each relay answers 4xx on bad input before any upstream request; one live
// VAT check (VIES, else vatcomply) only with SMOKE_LIVE=1.
for (const [route, body, status] of [
  ['verify', { op: 'nope' }, 400], ['verify', { op: 'bf-did', did: 'did:key:x' }, 400],
  ['vat', { countryCode: 'es', number: 'B05303755' }, 400], ['probe', { op: 'endpoint', node: 'nope', path: '/' }, 400],
  ['probe', { op: 'ddo', did: 'did:web:x' }, 400]
]) {
  r = await api(route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  check(jsonErr(r, status), `POST ${route} ${JSON.stringify(body)} -> ${status}`, `${r.status} ${r.body.trim()}`);
}
r = await api('mydid', { method: 'POST', headers: { 'Content-Type': 'application/x-pem-file', 'X-Consent': 'mydid-upload' }, body: 'x' });
check(jsonErr(r, 501), 'POST mydid while features.mydid=false -> 501', `${r.status} ${r.body.trim()}`);
if (process.env.SMOKE_LIVE === '1') {
  r = await api('vat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"countryCode":"ES","number":"B05303755"}' });
  const v = (() => { try { return JSON.parse(r.body); } catch { return {}; } })();
  check(r.status === 200 && typeof v.valid === 'boolean' && ['vies', 'vatcomply'].includes(v.source), 'live VAT check (SMOKE_LIVE=1)', `${r.status} ${r.body.trim()}`);
}
r = await api('gas-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
check(/gas/i.test(r.body) || 'mailto' in (() => { try { return JSON.parse(r.body); } catch { return {}; } })(),
  'POST /signerapp/api/gas-request is answered by /srv/contact/gas-request.php (pool 9000)', `${r.status} ${r.body.trim()}`);

if (!process.env.SMOKE_NO_RESOLVE) {
  const url = 'https://www.delta-dao.com/notary/v2/.well-known/did.json';
  r = await api(`resolve?url=${encodeURIComponent(url)}`);
  let doc = null;
  try { doc = JSON.parse(r.body); } catch { /* reported below */ }
  check(r.status === 200 && doc?.id === 'did:web:www.delta-dao.com:notary:v2' && Array.isArray(doc?.verificationMethod)
    && r.h.get('content-security-policy')?.includes('sandbox') && /attachment/.test(r.h.get('content-disposition') || '')
    && r.h.get('cache-control') === 'no-store',
    `resolve ${url}`, `${r.status} ${ct(r)} id=${doc?.id} keys=${doc?.verificationMethod?.length}`);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
