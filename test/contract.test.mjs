// The app <-> backend contract: every request the app's api.js can send is served by nginx
// (signerapp/deploy/nginx.conf of the SignerApp's own image, the only one that serves the app and its
// relay: website/deploy/nginx.conf only redirects to it and answers /signerapp/api/* with a JSON
// 404, checked at the end) and the PHP script it routes to, and by the dev middleware, with
// the same method, parameters and body type; endpoints.json is the only list of notaries and
// Clearing Houses (app, dev middleware and PHP all read that one file). No network access.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { execFileSync } from 'node:child_process';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const NGINX = read('../deploy/nginx.conf');
const DOCKERFILE = read('../Dockerfile');
const SITE_NGINX = read('../../website/deploy/nginx.conf');
const SITE_DOCKERFILE = read('../../website/Dockerfile');
// The image that serves the SignerApp (docker-compose.signerapp.yml, https://signerapp.zertifier.com).
const IMAGES = [
  { name: 'signerapp', nginx: NGINX, docker: DOCKERFILE }
];
const ENDPOINTS = JSON.parse(read('../endpoints.json'));
const php = (route) => read(`../../website/signerapp-api/${route}.php`);

const SET = 'https://zertifier.com/.well-known/';
const VP = 'eyJhbGciOiJFUzM4NCJ9.e30.c2ln';
const recorded = [];
let api;

before(async () => {
  // Record what the app's own api.js sends; nothing leaves the process.
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    recorded.push({ url: String(input), method: init.method || 'GET', headers: { ...(init.headers || {}) }, body: init.body ?? null });
    return new Response('{"id":"did:web:www.delta-dao.com:notary:v2"}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    api = await import('../src/services/api.js');
    await api.requestNotaryCredential({
      notaryId: 'notary-deltadao-v2', type: 'vat-id', value: 'ESB05303755',
      vcId: `${SET}legalRegistrationNumber.jwt`, subjectId: `${SET}legalRegistrationNumber.jwt#cs`
    });
    await api.submitToClearingHouse({ chId: 'ch-deltadao-v2', vcid: `${SET}compliance.jwt`, vpJwt: VP });
    await api.resolvePublic(`${SET}did.json`);
    await api.fetchPublicText(`${SET}cert.pem`);
    await api.resolveDidDocument('did:web:www.delta-dao.com:notary:v2');
  } finally {
    globalThis.fetch = realFetch;
  }
});

const calls = () => recorded.map(r => {
  const u = new URL(r.url, 'http://app.invalid');
  return { ...r, path: u.pathname, route: u.pathname.replace(/^\/signerapp\/api\//, ''), params: [...u.searchParams.keys()].sort(), search: u.search };
});

/** `location = /signerapp/api/<route> { ... }` blocks of an nginx.conf (default: the signerapp image's). */
function nginxApiLocations(nginx = NGINX) {
  const out = {};
  for (const m of nginx.matchAll(/location = \/signerapp\/api\/([\w-]+) \{([^}]*)\}/g)) {
    const body = /client_max_body_size (\d+)([km]);/.exec(m[2]);
    out[m[1]] = {
      script: /SCRIPT_FILENAME (\S+);/.exec(m[2])?.[1],
      pool: /fastcgi_pass (\S+);/.exec(m[2])?.[1],
      maxBody: body ? Number(body[1]) * (body[2] === 'm' ? 1024 * 1024 : 1024) : NaN,
      readTimeout: /fastcgi_read_timeout (\d+)s;/.exec(m[2])?.[1],
      limits: [...m[2].matchAll(/limit_conn \w+ (\d+);/g)].map(x => Number(x[1])),
      zones: Object.fromEntries([...m[2].matchAll(/limit_conn (\w+) (\d+);/g)].map(x => [x[1], Number(x[2])]))
    };
  }
  return out;
}

// HEAD's three routes (called by src/services/api.js) and those of the restore
// (docs/RESTORE-SPEC.md §4.2), with the pool and script nginx hands each one to.
const HEAD_ROUTES = ['compliance', 'notary', 'resolve'];
const NEW_ROUTES = ['config', 'gas-request', 'mydid', 'probe', 'publish', 'publish-uploader', 'rpc', 'vat', 'verify'];
const scriptOf = (route) => route === 'gas-request' ? '/srv/contact/gas-request.php' : `/srv/signerapp-api/${route}.php`;
const poolOf = (route) => route === 'gas-request' ? '127.0.0.1:9000' : '127.0.0.1:9001';
const repoFileOf = (route) => route === 'gas-request' ? '../../website/contact/gas-request.php' : `../../website/signerapp-api/${route}.php`;

for (const { name: image, nginx: NGINX, docker: DOCKERFILE } of IMAGES) {
test(`[${image} image] api.js only calls /signerapp/api/{notary,resolve,compliance}; nginx routes exactly the known routes to their PHP scripts and pools`, () => {
  const routes = [...new Set(calls().map(c => c.route))].sort();
  assert.ok(calls().every(c => c.path.startsWith(`${api.API_BASE}/`) && !/^https?:/.test(c.url)), 'relative /signerapp/api URLs only');
  assert.deepEqual(routes, HEAD_ROUTES);
  const locations = nginxApiLocations(NGINX);
  assert.deepEqual(Object.keys(locations).sort(), [...HEAD_ROUTES, ...NEW_ROUTES].sort(), 'nginx serves exactly the known routes');
  for (const route of [...HEAD_ROUTES, ...NEW_ROUTES]) {
    assert.equal(locations[route].script, scriptOf(route), `${route}: script`);
    assert.equal(locations[route].pool, poolOf(route), `${route}: pool`);
    assert.ok(fs.existsSync(new URL(repoFileOf(route), import.meta.url)), `${route}: ${repoFileOf(route)} exists`);
  }
  // Sizes of §4.3: publish and publish-uploader take 1 MiB, gas-request 8 KiB, the others 64 KiB.
  assert.equal(locations.publish.maxBody, 1024 * 1024);
  assert.equal(locations['publish-uploader'].maxBody, 1024 * 1024);
  assert.equal(locations['gas-request'].maxBody, 8 * 1024);
  for (const route of NEW_ROUTES.filter(r => !['publish', 'publish-uploader', 'gas-request'].includes(r))) assert.equal(locations[route].maxBody, 64 * 1024, route);
  // Everything else under /signerapp/api/ is a JSON 404, never a file or the site.
  assert.match(NGINX, /location \^~ \/signerapp\/api\/ \{\s*default_type application\/json;\s*return 404/);
  // The Dockerfile puts every script and config file the routes need where nginx and PHP look for them.
  assert.match(DOCKERFILE, /COPY website\/signerapp-api\/\*\.php website\/signerapp-api\/\*\.json website\/contact\/net\.php signerapp\/endpoints\.json \/srv\/signerapp-api\//);
  assert.match(DOCKERFILE, /COPY website\/signerapp-api\/config\.d \/srv\/signerapp-api\/config\.d/);
  assert.match(DOCKERFILE, /COPY website\/contact\/gas-request\.php[^\n]* \/srv\/contact\//);
  // gas-request.php includes mail.php, which includes net.php: both next to it.
  assert.match(DOCKERFILE, /COPY [^\n]*website\/contact\/mail\.php[^\n]* \/srv\/contact\//);
  assert.match(DOCKERFILE, /COPY [^\n]*website\/contact\/net\.php[^\n]* \/srv\/contact\//);
  assert.match(DOCKERFILE, /'php_admin_value\[post_max_size\] = 1M'/);
  // check-dist sees the same server configuration in the image build as locally.
  assert.match(DOCKERFILE, /COPY website\/signerapp-api\/server-config\.json \/src\/website\/signerapp-api\/\nCOPY website\/signerapp-api\/config\.d \/src\/website\/signerapp-api\/config\.d\nRUN npm run build/);
});

test(`[${image} image] nginx never waits longer than the PHP pool lets a request run: publish 55 s, compliance 85 s, pool 90 s`, () => {
  const pool = (name) => {
    const block = DOCKERFILE.slice(DOCKERFILE.indexOf(`'[${name}]'`));
    return block.slice(0, block.indexOf('\n    > '));
  };
  const terminate = Number(/'request_terminate_timeout = (\d+)s'/.exec(pool('signerapp'))?.[1]);
  assert.equal(terminate, 90, 'signerapp pool: request_terminate_timeout');
  const locations = nginxApiLocations(NGINX);
  // publish.php must finish (curl timeouts included) before nginx gives up, and nginx before the pool kills it.
  assert.equal(locations.publish.readTimeout, '55');
  assert.ok(Number(locations.publish.readTimeout) < terminate);
  // compliance.php: curl 80 s (lib-compliance.php) < nginx 85 s < pool 90 s < the page's 95 s (api.js).
  const curl = Number(/const COMPLIANCE_TIMEOUT = (\d+);/.exec(read('../../website/signerapp-api/lib-compliance.php'))?.[1]);
  const page = Number(/COMPLIANCE_TIMEOUT_MS = ([\d_]+)/.exec(read('../src/services/api.js'))?.[1].replace(/_/g, ''));
  assert.equal(locations.compliance.readTimeout, '85');
  assert.ok(curl === 80 && curl < Number(locations.compliance.readTimeout), `compliance curl ${curl}s`);
  assert.ok(Number(locations.compliance.readTimeout) < terminate && terminate * 1000 < page, `page waits ${page} ms`);
  // Every other route keeps its earlier limit: only compliance needed more.
  for (const [route, loc] of Object.entries(locations)) {
    if (route !== 'compliance') assert.ok(Number(loc.readTimeout) <= 60, `${route}: fastcgi_read_timeout ${loc.readTimeout}s`);
  }
  for (const [route, loc] of Object.entries(locations)) {
    if (loc.pool === '127.0.0.1:9001') assert.ok(Number(loc.readTimeout) <= terminate, `${route}: fastcgi_read_timeout ${loc.readTimeout}s > ${terminate}s`);
  }
  // The harness copies the pools (and so this limit) from signerapp/Dockerfile instead of writing its own.
  assert.match(read('harness/harness.sh'), /D=\$ROOT\/signerapp\/Dockerfile/);
});

test(`[${image} image] gas-request (its pool on 9000) can hold at most 2 of its 5 workers, 1 per visitor`, () => {
  const www = DOCKERFILE.slice(DOCKERFILE.indexOf("'[www]'"), DOCKERFILE.indexOf("'[signerapp]'"));
  const workers = Number(/'pm\.max_children = (\d+)'/.exec(www)?.[1]);
  assert.equal(workers, 5);
  const { zones } = nginxApiLocations(NGINX)['gas-request'];
  assert.equal(zones.gasreq, 1, 'per visitor');
  assert.equal(zones.gasreq_all, 2, 'all visitors together');
  assert.ok(zones.gasreq_all < workers, 'contact form, survey and healthcheck keep workers');
  assert.match(NGINX, /limit_conn_zone \$empx_visitor zone=gasreq:1m;/);
  assert.match(NGINX, /limit_conn_zone \$server_name zone=gasreq_all:256k;/);
});

test(`[${image} image] /signerapp/api/config alone may keep its own Cache-Control; every other API answer is no-store (§4.2)`, () => {
  const map = /map "\$uri\|\$sent_http_content_type\|\$sent_http_cache_control" \$empx_cache \{([\s\S]*?)\n\}/.exec(NGINX)?.[1];
  assert.ok(map, 'the $empx_cache map is keyed by uri, content type and the Cache-Control PHP sent');
  const rules = [...map.matchAll(/^\s*~(\S+)\s+"([^"]*)";/gm)].map(m => [new RegExp(m[1]), m[2]]);
  const value = (key) => (rules.find(([re]) => re.test(key)) || [null, 'public, max-age=3600'])[1];
  assert.equal(value('/signerapp/api/config|application/json; charset=utf-8|max-age=60'), '', 'config.php header passes through');
  assert.equal(value('/signerapp/api/config|application/json; charset=utf-8|'), 'no-store', 'config error without a header');
  assert.equal(value('/signerapp/api/config|application/json|'), 'no-store', "nginx's own 429");
  for (const route of [...HEAD_ROUTES, ...NEW_ROUTES].filter(r => r !== 'config')) {
    assert.equal(value(`/signerapp/api/${route}|application/json|max-age=60`), 'no-store', route);
  }
  assert.equal(value('/signerapp/api/configx|application/json|max-age=60'), 'no-store', 'exact route only');
  assert.equal(value('/index.html|text/html|'), 'no-cache', 'the site keeps its rules');
});
}

test('every new endpoint script checks the method and the origin first; gas-request includes mail.php and net.php only', () => {
  const methods = { config: 'GET', rpc: 'POST', verify: 'POST', vat: 'POST', mydid: 'POST', probe: 'POST', publish: 'POST', 'publish-uploader': 'POST' };
  for (const [route, method] of Object.entries(methods)) {
    const source = php(route);
    const m = source.indexOf(`require_method('${method}');`);
    const o = source.indexOf('require_same_origin();');
    assert.ok(m > 0 && o > m, `${route}.php: require_method('${method}') then require_same_origin()`);
  }
  const gas = read('../../website/contact/gas-request.php');
  assert.ok(!/^\s*(?:require|include)(?:_once)?\b[^;]*lib\.php/m.test(gas), 'gas-request.php never includes lib.php (rate_limit is declared differently there)');
  const includes = [...gas.matchAll(/^\s*(?:require|include)(?:_once)?\s+__DIR__\s*\.\s*'\/([^']+)'/gm)].map(x => x[1]);
  assert.ok(includes.every(f => ['mail.php', 'net.php'].includes(f)), `gas-request.php includes ${includes.join(', ')}`);
});

// I6 and the limits of §4.2: every relay script calls rate_limit() with its numbers, after the
// origin check. A todo while the script is still INT-A's stub; active as soon as its owner
// replaces it (the stub header goes), so no endpoint ships without its limits.
const RATE_LIMITS = {
  config: [[60, 60, 600]],
  rpc: [[120, 60, 2400], [400, 60, 2400], [10, 600, 200]],
  verify: [[20, 600, 200]],
  vat: [[10, 600, 100]],
  mydid: [[3, 3600, 30]],
  probe: [[20, 600, 200]],
  publish: [[5, 600, 30]],
  'publish-uploader': [[5, 600, 30]]
};
for (const [route, limits] of Object.entries(RATE_LIMITS)) {
  const source = php(route);
  const stub = source.includes('INT-A stub');
  test(`${route}.php calls rate_limit() with the §4.2 limits after require_same_origin() (I6)`, { todo: stub && `owner of ${route}.php (W1)` }, () => {
    const origin = source.indexOf('require_same_origin();');
    for (const [max, window, global] of limits) {
      const re = new RegExp(`rate_limit\\('[\\w-]+',\\s*${max},\\s*${window},\\s*${global}(?:,\\s*\\$\\w+)?\\)`);
      const at = source.search(re);
      assert.ok(at > origin && origin > 0, `${route}.php: rate_limit(<bucket>, ${max}, ${window}, ${global}) after require_same_origin()`);
    }
  });
}
test('gas-request.php calls mail.php rate_limit(\'gas\', 3, 3600) after its origin check (D21)', { todo: read('../../website/contact/gas-request.php').includes('INT-A stub') && 'F3c' }, () => {
  const gas = read('../../website/contact/gas-request.php');
  const at = gas.search(/rate_limit\('gas',\s*3,\s*3600\)/);
  assert.ok(at > 0 && at > gas.indexOf('gas_same_origin($_SERVER)'), "rate_limit('gas', 3, 3600) after the origin check");
});

for (const { name: image, nginx: NGINX, docker: DOCKERFILE } of IMAGES) {
test(`[${image} image] the app CSP and Permissions-Policy are those of §4.3; the website (and every other answer) denies WebAuthn (D32, G-ORIGIN)`, () => {
  // The app's two locations (/ and every built file) send the same headers.
  const app = /location = \/ \{([\s\S]*?)\n    \}/.exec(NGINX)[1];
  const files = /location \/ \{([\s\S]*?)\n    \}/.exec(NGINX)[1];
  const header = (block, name) => new RegExp(`add_header ${name} "([^"]*)" always;`).exec(block)?.[1];
  assert.equal(header(app, 'Content-Security-Policy'),
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  assert.equal(header(app, 'X-Frame-Options'), 'DENY');
  // frame-ancestors does not stop window.open(): COOP severs a website page's handle to the app (D32).
  assert.equal(header(app, 'Cross-Origin-Opener-Policy'), 'same-origin');
  assert.equal(header(app, 'Permissions-Policy'),
    'camera=(), microphone=(), geolocation=(), publickey-credentials-create=(self), publickey-credentials-get=(self), payment=(), usb=(), serial=(), hid=(), bluetooth=()');
  for (const name of ['Content-Security-Policy', 'X-Frame-Options', 'Cross-Origin-Opener-Policy', 'Permissions-Policy', 'X-Content-Type-Options', 'Referrer-Policy']) {
    assert.equal(header(files, name), header(app, name), `location / ${name}`);
  }
  // The server level: from server_name _ to its first location.
  const at = NGINX.indexOf('server_name _;');
  const server = NGINX.slice(at, at + NGINX.slice(at).search(/\n\s*location\s/));
  assert.equal(header(server, 'Permissions-Policy'),
    'camera=(), microphone=(), geolocation=(), publickey-credentials-create=(), publickey-credentials-get=()');
});

test(`[${image} image] the private-upstream test switch is set only by the harness (I13)`, () => {
  assert.ok(!DOCKERFILE.includes('SIGNERAPP_TEST_PRIVATE_UPSTREAMS'), 'Dockerfile');
  assert.ok(!NGINX.includes('SIGNERAPP_TEST_PRIVATE_UPSTREAMS'), 'nginx.conf');
  assert.match(php('lib'), /getenv\('SIGNERAPP_TEST_PRIVATE_UPSTREAMS'(?:,\s*true)?\) === '1'/);
  const harness = read('harness/harness.sh');
  assert.match(harness, /if \[ "\$\{HARNESS_ANVIL:-\}" = "1" \]; then TEST_ENV="env\[SIGNERAPP_TEST_PRIVATE_UPSTREAMS\] = 1"; fi/);
});
}

test('each request has the method, parameters and body type its PHP script reads', () => {
  for (const c of calls()) {
    const source = php(c.route);
    assert.equal(/require_method\('(\w+)'\)/.exec(source)?.[1], c.method, `${c.route}: method`);
    const phpParams = [...new Set([...source.matchAll(/query_param\('(\w+)'\)/g)].map(m => m[1]))].sort();
    assert.deepEqual(c.params, phpParams, `${c.route}: query parameters`);
    if (c.method === 'POST') {
      assert.match(source, new RegExp(`\\$type !== '${c.headers['Content-Type'].replace(/[+]/g, '\\+')}'`), `${c.route}: Content-Type`);
      assert.ok(Buffer.byteLength(c.body) <= nginxApiLocations()[c.route].maxBody);
    }
  }
});

test("the app's in-flight limit fits every nginx limit_conn on the API", async () => {
  const { MAX_CONCURRENT_REQUESTS } = await import('../src/services/rateLimit.js');
  // A gas request is one form submission (GasRequestModal disables its button while it is sent):
  // never more than one at a time, which is all nginx allows per visitor there.
  const appMax = (route) => (route === 'gas-request' ? 1 : MAX_CONCURRENT_REQUESTS);
  for (const { name: image, nginx } of IMAGES) {
    for (const [route, loc] of Object.entries(nginxApiLocations(nginx))) {
      assert.ok(loc.limits.length > 0, `${image}: ${route} has a limit_conn`);
      assert.ok(appMax(route) <= Math.min(...loc.limits), `${image}: ${route}: app sends ${appMax(route)} at once, nginx allows ${Math.min(...loc.limits)}`);
    }
  }
});

test('the dev middleware accepts exactly the requests the app sends and relays each once', async () => {
  const { createSignerappApi } = await import('../dev/signerapp-api.mjs');
  const upstream = [];
  const mw = createSignerappApi({
    endpoints: ENDPOINTS,
    fetch: async (req) => { upstream.push(req); return { status: 200, type: 'application/json', body: Buffer.from('{}') }; }
  });
  const server = http.createServer((req, res) => mw(req, res, () => { res.statusCode = 418; res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    for (const c of calls()) {
      const res = await fetch(`${base}${c.path}${c.search}`, { method: c.method, headers: c.headers, body: c.body ?? undefined });
      assert.equal(res.status, 200, `${c.method} ${c.path}: ${await res.text()}`);
    }
    assert.equal(upstream.length, calls().length);
    const notary = ENDPOINTS.notaries.find(n => n.id === 'notary-deltadao-v2');
    assert.ok(upstream[0].url.startsWith(`${notary.endpoint}/registration-numbers/vat-id/ESB05303755?`));
    const ch = ENDPOINTS.clearingHouses.find(n => n.id === 'ch-deltadao-v2');
    assert.equal(upstream[1].url, `${ch.endpoint}?vcid=${encodeURIComponent(`${SET}compliance.jwt`)}`);
    assert.equal(upstream[1].body, VP);
  } finally {
    server.close();
  }
});

test('endpoints.json is the single list of notaries and Clearing Houses for app, dev middleware and PHP', () => {
  const tracked = execFileSync('git', ['ls-files'], { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }).split('\n');
  assert.deepEqual(tracked.filter(f => /endpoints[^/]*\.json$/.test(f)), ['signerapp/endpoints.json']);
  // App (the gaiax slice of AppContext), dev middleware (through vite.config.js) and PHP read that file.
  assert.match(read('../src/context/slices/gaiax.js'), /import ENDPOINTS from '\.\.\/\.\.\/\.\.\/endpoints\.json'/);
  const vite = read('../vite.config.js');
  assert.match(vite, /import endpoints from '\.\/endpoints\.json'/);
  assert.match(vite, /signerappApiPlugin\(\{ endpoints \}\)/);
  assert.match(php('lib'), /file_get_contents\(__DIR__ \. '\/endpoints\.json'\)/);
  // No endpoint is written anywhere else.
  const sources = [
    ...fs.readdirSync(new URL('../../website/signerapp-api/', import.meta.url)).filter(f => f.endsWith('.php'))
      .map(f => [f, php(f.replace(/\.php$/, ''))]),
    ['dev/signerapp-api.mjs', read('../dev/signerapp-api.mjs')],
    ...fs.readdirSync(new URL('../dev/api/', import.meta.url)).map(f => [`dev/api/${f}`, read(`../dev/api/${f}`)]),
    ...IMAGES.map(({ name, nginx }) => [`${name} nginx.conf`, nginx]),
    ...fs.readdirSync(new URL('../src/', import.meta.url), { recursive: true })
      .filter(f => /\.(js|jsx)$/.test(f)).map(f => [f, read(`../src/${f}`)])
  ];
  for (const e of [...ENDPOINTS.notaries, ...ENDPOINTS.clearingHouses]) {
    const host = new URL(e.endpoint).host;
    for (const [name, text] of sources) assert.ok(!text.includes(host), `${name} names ${host}: take it from endpoints.json`);
  }
  // Display details are keyed by the ids of endpoints.json.
  const ids = new Set([...ENDPOINTS.notaries, ...ENDPOINTS.clearingHouses].map(e => e.id));
  const details = /const ENDPOINT_DETAILS = \{([\s\S]*?)\n\};/.exec(read('../src/context/slices/gaiax.js'))[1];
  for (const m of details.matchAll(/^\s*'([\w-]+)':/gm)) assert.ok(ids.has(m[1]), `ENDPOINT_DETAILS has ${m[1]}, which endpoints.json does not`);
});

test('the built bundle carries this endpoints.json and talks only to /signerapp/api', { skip: !fs.existsSync(new URL('../dist/index.html', import.meta.url)) && 'no dist/ (run npm run build)' }, () => {
  const dir = new URL('../dist/assets/', import.meta.url);
  const js = fs.readdirSync(dir).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(new URL(f, dir), 'utf8')).join('\n');
  for (const e of [...ENDPOINTS.notaries, ...ENDPOINTS.clearingHouses]) {
    assert.ok(js.includes(e.id) && js.includes(e.endpoint) && js.includes(e.did), `dist lacks ${e.id}: rebuild with npm run build`);
  }
  assert.ok(js.includes('"/signerapp/api"') || js.includes('`/signerapp/api`'), 'API_BASE is /signerapp/api');
  // fetch() is called by the module-preload polyfill (same-origin assets) and by the API limiter only.
  assert.equal((js.match(/\bfetch\(/g) || []).length, 2);
  assert.ok(!/XMLHttpRequest|sendBeacon|new WebSocket|new EventSource/.test(js));
});

test('[website image] empower-x.io serves no SignerApp: no relay route or pool, no app headers, /signerapp/api/* a JSON 404, the old addresses redirect to https://signerapp.zertifier.com/', () => {
  assert.deepEqual(nginxApiLocations(SITE_NGINX), {});
  assert.match(SITE_NGINX, /location \^~ \/signerapp\/api\/ \{\s*default_type application\/json;\s*return 404 '\{"error":"not found"\}\\n';\s*\}/);
  assert.doesNotMatch(SITE_NGINX, /127\.0\.0\.1:9001|\/srv\/signerapp-api|publickey-credentials-create=\(self\)|frame-ancestors 'none'/);
  for (const head of ['location = /signerapp/app {', 'location ^~ /signerapp/app/ {']) {
    assert.ok(SITE_NGINX.includes(`${head} return 301 https://signerapp.zertifier.com/; }`), head);
  }
  // The website pages never get WebAuthn (server level, D32).
  const at = SITE_NGINX.indexOf('server_name _;');
  const server = SITE_NGINX.slice(at, at + SITE_NGINX.slice(at).search(/\n\s*location\s/));
  assert.match(server, /add_header Permissions-Policy "camera=\(\), microphone=\(\), geolocation=\(\), publickey-credentials-create=\(\), publickey-credentials-get=\(\)" always;/);
  assert.doesNotMatch(SITE_DOCKERFILE, /\[signerapp\]|127\.0\.0\.1:9001|signerapp-api|gas-request|UPLOADER_API_KEY|SIGNERAPP_TEST_PRIVATE_UPSTREAMS/);
});
