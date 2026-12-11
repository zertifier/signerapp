// The app <-> backend contract: every request the app's api.js can send is served by nginx
// (website/deploy/nginx.conf) and the PHP script it routes to, and by the dev middleware, with
// the same method, parameters and body type; endpoints.json is the only list of notaries and
// Clearing Houses (app, dev middleware and PHP all read that one file). No network access.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { execFileSync } from 'node:child_process';

const read = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const NGINX = read('../../website/deploy/nginx.conf');
const DOCKERFILE = read('../../website/Dockerfile');
const ENDPOINTS = JSON.parse(read('../endpoints.json'));
const php = (route) => read(`../../website/signerapp-api/${route}.php`);

const SET = 'https://zertifier.com/credentials/1/';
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

/** `location = /signerapp/api/<route> { ... }` blocks of nginx.conf. */
function nginxApiLocations() {
  const out = {};
  for (const m of NGINX.matchAll(/location = \/signerapp\/api\/(\w+) \{([^}]*)\}/g)) {
    out[m[1]] = {
      script: /SCRIPT_FILENAME (\S+);/.exec(m[2])?.[1],
      pool: /fastcgi_pass (\S+);/.exec(m[2])?.[1],
      maxBody: /client_max_body_size (\d+)k;/.exec(m[2])?.[1] * 1024,
      limits: [...m[2].matchAll(/limit_conn \w+ (\d+);/g)].map(x => Number(x[1]))
    };
  }
  return out;
}

test('the app only calls /signerapp/api/{notary,resolve,compliance}, and nginx routes exactly those to their PHP scripts', () => {
  const routes = [...new Set(calls().map(c => c.route))].sort();
  assert.ok(calls().every(c => c.path.startsWith(`${api.API_BASE}/`) && !/^https?:/.test(c.url)), 'relative /signerapp/api URLs only');
  assert.deepEqual(routes, ['compliance', 'notary', 'resolve']);
  const locations = nginxApiLocations();
  assert.deepEqual(Object.keys(locations).sort(), routes, 'nginx serves exactly the routes the app uses');
  for (const route of routes) {
    assert.equal(locations[route].script, `/srv/signerapp-api/${route}.php`);
    assert.equal(locations[route].pool, '127.0.0.1:9001', `${route} runs in the signerapp pool`);
  }
  // Everything else under /signerapp/api/ is a JSON 404, never a file or the site.
  assert.match(NGINX, /location \^~ \/signerapp\/api\/ \{\s*default_type application\/json;\s*return 404/);
  // The Dockerfile puts every script the routes name where nginx looks for it.
  assert.match(DOCKERFILE, /COPY website\/signerapp-api\/\*\.php website\/contact\/net\.php signerapp\/endpoints\.json \/srv\/signerapp-api\//);
});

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
  for (const [route, loc] of Object.entries(nginxApiLocations())) {
    assert.ok(loc.limits.length > 0, `${route} has a limit_conn`);
    assert.ok(MAX_CONCURRENT_REQUESTS <= Math.min(...loc.limits), `${route}: app sends ${MAX_CONCURRENT_REQUESTS} at once, nginx allows ${Math.min(...loc.limits)}`);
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
  // App, dev middleware (through vite.config.js) and PHP read that file.
  assert.match(read('../src/context/AppContext.jsx'), /import ENDPOINTS from '\.\.\/\.\.\/endpoints\.json'/);
  const vite = read('../vite.config.js');
  assert.match(vite, /import endpoints from '\.\/endpoints\.json'/);
  assert.match(vite, /signerappApiPlugin\(\{ endpoints \}\)/);
  assert.match(php('lib'), /file_get_contents\(__DIR__ \. '\/endpoints\.json'\)/);
  // No endpoint is written anywhere else.
  const sources = [
    ...['notary', 'resolve', 'compliance', 'lib'].map(f => [`${f}.php`, php(f)]),
    ['dev/signerapp-api.mjs', read('../dev/signerapp-api.mjs')],
    ['nginx.conf', NGINX],
    ...fs.readdirSync(new URL('../src/', import.meta.url), { recursive: true })
      .filter(f => /\.(js|jsx)$/.test(f)).map(f => [f, read(`../src/${f}`)])
  ];
  for (const e of [...ENDPOINTS.notaries, ...ENDPOINTS.clearingHouses]) {
    const host = new URL(e.endpoint).host;
    for (const [name, text] of sources) assert.ok(!text.includes(host), `${name} names ${host}: take it from endpoints.json`);
  }
  // Display details are keyed by the ids of endpoints.json.
  const ids = new Set([...ENDPOINTS.notaries, ...ENDPOINTS.clearingHouses].map(e => e.id));
  const details = /const ENDPOINT_DETAILS = \{([\s\S]*?)\n\};/.exec(read('../src/context/AppContext.jsx'))[1];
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
