// Expected answers for test/smoke.mjs (docs/RESTORE-SPEC.md §4.2, §4.3, §7.4, §8.2 N-RPC/N-U/N-CSP).
// Pure: reads only repository files (signerapp/deploy/nginx.conf, the SignerApp's image, and
// website/deploy/nginx.conf, empower-x.io's, which only redirects to it now;
// website/signerapp-api/*.php, website/contact/gas-request.php, config.d/*.json,
// test/fixtures/relay-vectors/*.json), never the
// network. selfCheck() proves that what the smoke expects is what those files say, so a change in
// nginx.conf or a relay script that the smoke does not know about fails `node test/smoke.mjs --self-check`
// instead of passing unnoticed.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const read = (...p) => readFileSync(join(ROOT, ...p), 'utf8');

/**
 * The image the smoke talks to: 'website' (website/Dockerfile, the default) or 'signerapp'
 * (signerapp/Dockerfile, the SignerApp's own stack), from SMOKE_IMAGE, else HARNESS_IMAGE.
 * Only the signerapp image serves the app and its relay (https://signerapp.zertifier.com/); the
 * website image redirects every /signerapp* address there and answers /signerapp/api/* with a JSON
 * 404. selfCheck() checks both configs for that.
 */
export const IMAGE = (process.env.SMOKE_IMAGE || process.env.HARNESS_IMAGE || 'website') === 'signerapp' ? 'signerapp' : 'website';
export const CONFS = { website: ['website', 'deploy', 'nginx.conf'], signerapp: ['signerapp', 'deploy', 'nginx.conf'] };

// §4.3 / D32, exactly. The app is never framed and is the only page on the origin allowed WebAuthn.
export const APP_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
export const APP_PP = 'camera=(), microphone=(), geolocation=(), publickey-credentials-create=(self), publickey-credentials-get=(self), payment=(), usb=(), serial=(), hid=(), bluetooth=()';
// The website's headers (HEAD's CSP unchanged; Permissions-Policy denies WebAuthn), also on every API answer
// and redirect of the signerapp image.
export const SITE_CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-src https://www.youtube-nocookie.com; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self' mailto:";
export const SITE_PP = 'camera=(), microphone=(), geolocation=(), publickey-credentials-create=(), publickey-credentials-get=()';
export const SITE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'SAMEORIGIN',
  'permissions-policy': SITE_PP,
  'content-security-policy': SITE_CSP
};
export const APP_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': APP_PP,
  'content-security-policy': APP_CSP,
  // D32: the app is opened in its own browsing context group, so a website page keeps no handle to it.
  'cross-origin-opener-policy': 'same-origin'
};

export const CROSS_ORIGIN = 'cross-origin requests are not allowed';
export const BUSY = { error: 'too many requests at once, try again in a moment' }; // nginx @signerapi_busy
export const PHP_LIMITED = 'too many requests, try again in a few minutes'; // lib.php rate_limit(), per visitor
export const PUBLISH_OFF = 'publishing is not enabled on this server';
export const UPLOADER_OFF = 'publishing to zertifier.com is not enabled on this server';
export const MYDID_OFF = 'DID creation on mydid.info is not enabled on this server';
export const GAS_OFF = 'gas requests are not configured on this server';
export const VP = 'eyJhbGciOiJFUzI1NiJ9.e30.c2ln';
// Where empower-x.io sends every old address of the app.
export const NEW_HOME = 'https://signerapp.zertifier.com/';

/**
 * Every /signerapp/api route (§4.2 plus HEAD's three), its one method, the script nginx hands it to,
 * and a request that passes the method and origin checks but never reaches an upstream (bad input,
 * or a feature that is off); `accepted(cfg)` gives the answer expected for it.
 */
export const ROUTES = [
  { name: 'notary', method: 'GET', pool: '127.0.0.1:9001', script: '/srv/signerapp-api/notary.php',
    probe: { path: 'notary' }, accepted: () => ({ status: 400, error: 'unknown notary' }) },
  { name: 'resolve', method: 'GET', pool: '127.0.0.1:9001', script: '/srv/signerapp-api/resolve.php',
    probe: { path: 'resolve' }, accepted: () => ({ status: 400, error: 'url must be an https URL on port 443, without credentials' }) },
  { name: 'compliance', method: 'POST', pool: '127.0.0.1:9001', script: '/srv/signerapp-api/compliance.php',
    probe: { path: 'compliance?ch=nope&vcid=https%3A%2F%2Fexample.com%2F1', type: 'application/vp+jwt', body: VP },
    accepted: () => ({ status: 400, error: 'unknown Clearing House' }) },
  { name: 'config', method: 'GET', pool: '127.0.0.1:9001', script: '/srv/signerapp-api/config.php',
    probe: { path: 'config' }, accepted: () => ({ status: 200 }) },
  { name: 'rpc', method: 'POST', pool: '127.0.0.1:9001', script: '/srv/signerapp-api/rpc.php',
    probe: { path: 'rpc', body: '{}' }, accepted: () => ({ status: 400, error: 'chain must be a chain id number' }) },
  { name: 'verify', method: 'POST', pool: '127.0.0.1:9001', script: '/srv/signerapp-api/verify.php',
    probe: { path: 'verify', body: '{"op":"nope"}' }, accepted: () => ({ status: 400, error: 'unknown op' }) },
  { name: 'vat', method: 'POST', pool: '127.0.0.1:9001', script: '/srv/signerapp-api/vat.php',
    probe: { path: 'vat', body: '{"countryCode":"es","number":"B05303755"}' },
    accepted: () => ({ status: 400, error: 'countryCode must be two capital letters' }) },
  { name: 'mydid', method: 'POST', pool: '127.0.0.1:9001', script: '/srv/signerapp-api/mydid.php',
    probe: { path: 'mydid', type: 'application/x-pem-file', body: 'x' },
    // Off: 501 before anything else. On: this probe has no X-Consent header, so 428 (N-M M2).
    accepted: (cfg) => (cfg.features.mydid ? { status: 428 } : { status: 501, error: MYDID_OFF }) },
  { name: 'probe', method: 'POST', pool: '127.0.0.1:9001', script: '/srv/signerapp-api/probe.php',
    probe: { path: 'probe', body: '{"op":"nope"}' }, accepted: () => ({ status: 400, error: 'unknown op' }) },
  { name: 'publish', method: 'POST', pool: '127.0.0.1:9001', script: '/srv/signerapp-api/publish.php',
    probe: { path: 'publish', body: '{}' },
    // Off (default until G-PUBLISH): 501 (N-U U1). On: counted by its rate limit, then refused as bad input.
    accepted: (cfg) => (cfg.features.publish ? { status: 400 } : { status: 501, error: PUBLISH_OFF }) },
  { name: 'publish-uploader', method: 'POST', pool: '127.0.0.1:9001', script: '/srv/signerapp-api/publish-uploader.php',
    probe: { path: 'publish-uploader', body: '{}' },
    // Off without UPLOADER_API_KEY in the pool (§4.4b): 501. On: counted by its rate limit, then refused as bad input.
    accepted: (cfg) => (cfg.features.uploader ? { status: 400 } : { status: 501, error: UPLOADER_OFF }) },
  { name: 'gas-request', method: 'POST', pool: '127.0.0.1:9000', script: '/srv/contact/gas-request.php',
    probe: { path: 'gas-request', body: '{}' },
    // Off or GAS_REQUEST_TO unset: 503 {error, mailto} (N-G G1). On: this empty form is refused (400), no mail.
    accepted: (cfg) => (cfg.features.gasRequest ? { status: [400, 503] } : { status: 503, error: GAS_OFF, mailto: cfg.gasRequest?.mailto ?? null }) }
];
export const METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'];

// lib.php rate_limit() buckets the smoke can exhaust without any upstream request: the slot is taken
// before validation (§4.2: config 60/min, rpc "every request 120/min, refused ones included", publish
// 5/10 min "before anything is parsed", only while features.publish is on). verify, vat, probe, mydid,
// notary, resolve, compliance and gas-request count only requests that passed validation and then go
// upstream (or to SMTP), so their PHP limits cannot be reached by a smoke that sends nothing outside.
export const PHP_LIMITS = {
  config: { file: 'website/signerapp-api/config.php', call: "rate_limit('config', 60, 60, 600)", max: 60, window: 60 },
  rpc: { file: 'website/signerapp-api/rpc.php', call: "rate_limit('rpc', 120, 60, 2400)", max: 120, window: 60 },
  publish: { file: 'website/signerapp-api/publish.php', call: "rate_limit('publish', 5, 600, 30)", max: 5, window: 600 },
  'publish-uploader': { file: 'website/signerapp-api/publish-uploader.php', call: "rate_limit('publish-uploader', 5, 600, 30)", max: 5, window: 600 }
};

/** The nginx.conf text of an image (default: the one the smoke talks to) with comments removed. */
export function nginxConf(image = IMAGE) {
  return read(...CONFS[image]).replace(/#[^\n]*/g, '');
}

/** The body of the block that starts with `head` (balanced braces), or null. */
export function block(conf, head) {
  const at = conf.indexOf(head);
  if (at < 0) return null;
  let i = conf.indexOf('{', at), depth = 0;
  for (let j = i; j < conf.length; j++) {
    if (conf[j] === '{') depth++;
    else if (conf[j] === '}' && --depth === 0) return conf.slice(i + 1, j);
  }
  return null;
}

/** add_header values of a block's own level (nested blocks removed). */
export function addHeaders(body) {
  let flat = '', depth = 0;
  for (const ch of body) {
    if (ch === '{') depth++;
    if (depth === 0) flat += ch;
    if (ch === '}') depth--;
  }
  const out = {};
  for (const m of flat.matchAll(/add_header\s+([\w-]+)\s+"([^"]*)"\s+always;/g)) out[m[1].toLowerCase()] = m[2];
  return out;
}

/** Which limit_conn zones count per visitor ($empx_visitor) and which for everyone ($server_name). */
export function connZones(conf) {
  const zones = {};
  for (const m of conf.matchAll(/limit_conn_zone\s+\$(\w+)\s+zone=(\w+):/g)) zones[m[2]] = m[1] === 'server_name' ? 'all' : 'visitor';
  return zones;
}

/**
 * Every `location = /signerapp/api/<name>` of nginx.conf (default: the signerapp image's, the only
 * one that has any): {name, pool, script, maxBody, perVisitor, global}
 * where perVisitor/global are the smallest concurrent-request limits that apply to one visitor / to everyone.
 */
export function apiLocations(conf = nginxConf('signerapp')) {
  const zones = connZones(conf);
  const out = [];
  for (const m of conf.matchAll(/location\s*=\s*\/signerapp\/api\/([\w-]+)\s*\{/g)) {
    const body = block(conf, m[0]);
    const limits = [...body.matchAll(/limit_conn\s+(\w+)\s+(\d+);/g)].map(([, z, n]) => ({ kind: zones[z], n: Number(n) }));
    const min = (kind) => Math.min(...limits.filter(l => l.kind === kind).map(l => l.n));
    out.push({
      name: m[1],
      pool: body.match(/fastcgi_pass\s+([^;]+);/)?.[1],
      script: body.match(/SCRIPT_FILENAME\s+([^;]+);/)?.[1],
      maxBody: body.match(/client_max_body_size\s+([^;]+);/)?.[1],
      status: body.match(/limit_conn_status\s+(\d+);/)?.[1],
      busy: /error_page\s+429\s+=\s+@signerapi_busy;/.test(body),
      perVisitor: min('visitor'),
      global: min('all')
    });
  }
  return out;
}

/** The private (never public) strings of the server configuration that must never appear in an answer. */
export function privateStrings() {
  const dir = join(ROOT, 'website', 'signerapp-api', 'config.d');
  const docs = [JSON.parse(read('website', 'signerapp-api', 'server-config.json'))];
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) docs.push(JSON.parse(readFileSync(join(dir, f), 'utf8')));
  const pub = JSON.stringify(docs.map(d => d.public ?? {}));
  const strings = new Set();
  const walk = (v) => {
    if (typeof v === 'string') { if (/^https?:\/\//.test(v) || /@/.test(v)) strings.add(v); }
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  docs.forEach(d => walk(d.private ?? {}));
  // A URL that is also public on purpose (the wallet's EIP-3085 rpcUrls) is not a leak.
  return [...strings].filter(s => !pub.includes(JSON.stringify(s)));
}

/** The rpcUpstreams URLs (N-RPC "upstream URL never echoed"). */
export function rpcUpstreams() {
  const chains = JSON.parse(read('website', 'signerapp-api', 'config.d', 'chains.json'));
  return Object.values(chains.private?.rpcUpstreams ?? {}).flat().filter(s => typeof s === 'string');
}

/** Relay vector files (test/fixtures/relay-vectors), by file name. */
export function vectors() {
  const dir = join(ROOT, 'signerapp', 'test', 'fixtures', 'relay-vectors');
  const out = {};
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) out[f] = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  return out;
}

/** The raw transaction of the rpc.json HTTP case refused with `error`. */
export function rawTx(error) {
  const c = vectors()['rpc.json'].cases.find(c => c.body?.method === 'eth_sendRawTransaction' && !Array.isArray(c.body) && c.expect?.json?.error === error);
  if (!c) throw new Error(`rpc.json has no eth_sendRawTransaction case refused with "${error}"`);
  return c.body.params[0];
}

/**
 * The smoke's expectations against the repository files. Returns [ok, what, detail] rows.
 */
export function selfCheck() {
  const rows = [];
  const add = (ok, what, detail = '') => rows.push([Boolean(ok), what, detail]);
  for (const image of Object.keys(CONFS)) {
    const name = CONFS[image].join('/');
    const conf = nginxConf(image);
    // The main server block runs from its server_name to the end of the file (it is the last block).
    const at = conf.indexOf('server_name _;');
    const server = at < 0 ? '' : conf.slice(at);
    const site = addHeaders(server);
    add(site['content-security-policy'] === SITE_CSP, `${name}: server-level CSP is the website's one the smoke expects (frame-ancestors 'self', HEAD)`);
    add(site['permissions-policy'] === SITE_PP, `${name}: server-level Permissions-Policy denies publickey-credentials (§4.3)`);
    add(site['x-frame-options'] === 'SAMEORIGIN', `${name}: server-level X-Frame-Options SAMEORIGIN`);
    add(!/SIGNERAPP_TEST_PRIVATE_UPSTREAMS/.test(read(...CONFS[image])), `${name} never sets the test switch (I13)`);
    const locs = apiLocations(conf);
    if (image === 'website') {
      // empower-x.io: no app, no relay; the old addresses redirect to the new domain.
      add(locs.length === 0 && !conf.includes('fastcgi_pass 127.0.0.1:9001'), `${name}: no /signerapp/api/ route and no signerapp pool`, locs.map(l => l.name).join(' '));
      add(!conf.includes(APP_CSP) && !conf.includes('publickey-credentials-create=(self)'), `${name}: no app CSP, no page allowed WebAuthn`);
      add(/location \^~ \/signerapp\/api\/ \{\s*default_type application\/json;\s*return 404 '\{"error":"not found"\}\\n';\s*\}/.test(conf), `${name}: /signerapp/api/* is a JSON 404`);
      for (const head of ['location = /signerapp/app {', 'location ^~ /signerapp/app/ {']) {
        add((block(conf, head) ?? '').trim() === `return 301 ${NEW_HOME};`, `${name}: ${head} return 301 ${NEW_HOME}; }`);
      }
      const re = /location ~ (\S+) \{\s*return 301 (\S+);\s*\}/.exec(conf);
      const old = re && new RegExp(re[1]);
      add(re?.[2] === NEW_HOME && ['/signerapp', '/signerapp/', '/signerapp.html', '/ca/signerapp', '/es/signerapp.html'].every(p => old.test(p)),
        `${name}: the old information page, in every language, redirects to ${NEW_HOME}`);
      continue;
    }
    // The signerapp image: the app at / (and every built file under it), with its own headers.
    for (const head of ['location = / {', 'location / {']) {
      const app = addHeaders(block(server, head) ?? '');
      add(app['content-security-policy'] === APP_CSP, `${name}: ${head} app CSP equals §4.3 (frame-ancestors 'none')`, app['content-security-policy']);
      add(app['permissions-policy'] === APP_PP, `${name}: ${head} app Permissions-Policy equals §4.3`, app['permissions-policy']);
      add(app['x-frame-options'] === 'DENY', `${name}: ${head} app X-Frame-Options DENY`);
      add(app['cross-origin-opener-policy'] === 'same-origin', `${name}: ${head} Cross-Origin-Opener-Policy same-origin`);
    }
    add(/try_files \/index\.html =404;/.test(block(server, 'location = / {') ?? '') && /try_files \$uri =404;/.test(block(server, 'location / {') ?? ''),
      `${name}: / serves index.html, every other path only an existing file (no fallback)`);
    const names = locs.map(l => l.name).sort();
    add(JSON.stringify(names) === JSON.stringify(ROUTES.map(r => r.name).sort()),
      `every exact /signerapp/api/ location of ${name} is a route the smoke covers, and no other`, names.join(' '));
    for (const r of ROUTES) {
      const l = locs.find(x => x.name === r.name);
      add(l && l.pool === r.pool && l.script === r.script && l.status === '429' && l.busy && Number.isFinite(l.perVisitor) && Number.isFinite(l.global),
        `${name}: ${r.name} -> ${r.pool} ${r.script}, per-visitor and global connection limits, JSON 429`, l ? `${l.pool} ${l.script} ${l.perVisitor}/${l.global}` : 'missing');
    }
  }
  for (const r of ROUTES) {
    const file = r.name === 'gas-request' ? ['website', 'contact', 'gas-request.php'] : ['website', 'signerapp-api', `${r.name}.php`];
    const src = read(...file);
    const method = r.name === 'gas-request'
      ? src.includes(`!== '${r.method}'`) && src.includes(`'Allow: ${r.method}'`) && /gas_same_origin\(\$_SERVER\)/.test(src)
      : src.includes(`require_method('${r.method}');`) && src.includes('require_same_origin();');
    add(method, `${file.join('/')}: ${r.method} only (405 + Allow), same-origin check (403)`);
  }
  for (const l of Object.values(PHP_LIMITS)) add(read(...l.file.split('/')).includes(l.call), `${l.file}: ${l.call}`);
  for (const f of ['publish.php', 'mydid.php', 'publish-uploader.php']) {
    const src = read('website', 'signerapp-api', f);
    const msg = f === 'publish.php' ? PUBLISH_OFF : f === 'mydid.php' ? MYDID_OFF : UPLOADER_OFF;
    add(src.includes(`json_error(501, '${msg}')`), `${f}: 501 "${msg}" while its feature is off`);
  }
  add(read('website', 'contact', 'gas-request.php').includes(`'error' => '${GAS_OFF}'`), `gas-request.php: 503 "${GAS_OFF}"`);
  const rpc = read('website', 'signerapp-api', 'rpc.php');
  add(/const RPC_MAX_BATCH = 20;/.test(rpc) && /const RPC_MAX_LOG_SPAN = 50000;/.test(rpc), 'rpc.php: batch <= 20, eth_getLogs span <= 50 000 (§4.2)');
  for (const e of ['contract or function not allowed', 'the transaction is for another chain', 'contract creation is not allowed', 'only type-2 (EIP-1559) transactions are accepted']) {
    let ok = true;
    try { rawTx(e); } catch { ok = false; }
    add(ok, `relay vector: a raw transaction refused with "${e}"`);
  }
  add(privateStrings().length > 0 && rpcUpstreams().length > 0, 'server configuration has private upstreams to look for in answers', `${privateStrings().length} strings`);
  return rows;
}
