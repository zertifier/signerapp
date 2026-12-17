// scripts/check-dist.mjs (§4.6 of docs/RESTORE-SPEC.md): each list fires on a fixture dist/ folder,
// the vendor-* split holds, and the server configuration's upstreams are banned dynamically.
// Fixtures are written to a temporary folder and deleted.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  checkDist, dynamicBans, dynamicHostBans, dynamicPathBans, containsPathBan, FORBIDDEN_IN_BUNDLE, FORBIDDEN_IN_APP_CODE, ONCE_IN_APP_CODE, REQUIRED_IN_BUNDLE, STORAGE_KEYS
} from '../scripts/check-dist.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'signerapp-check-dist-'));
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const CLEAN_HTML = '<!doctype html><html><head><script type="module" crossorigin src="/assets/index-a.js"></script></head><body><div id="root"></div></body></html>';
let n = 0;

/** A dist/ folder with the given assets, a server config folder and an endpoints.json. */
function fixture({ assets = {}, html = CLEAN_HTML, serverConfig = { public: {}, private: {} }, configD = {}, endpoints = { notaries: [], clearingHouses: [] } } = {}) {
  const root = path.join(TMP, `f${n++}`);
  fs.mkdirSync(path.join(root, 'dist', 'assets'), { recursive: true });
  fs.mkdirSync(path.join(root, 'api', 'config.d'), { recursive: true });
  fs.writeFileSync(path.join(root, 'dist', 'index.html'), html);
  for (const [name, text] of Object.entries({ 'index-a.js': 'console.log(1)', 'vendor-b.js': 'export{}', ...assets })) {
    fs.writeFileSync(path.join(root, 'dist', 'assets', name), text);
  }
  if (serverConfig) fs.writeFileSync(path.join(root, 'api', 'server-config.json'), JSON.stringify(serverConfig));
  for (const [name, doc] of Object.entries(configD)) fs.writeFileSync(path.join(root, 'api', 'config.d', name), JSON.stringify(doc));
  fs.writeFileSync(path.join(root, 'endpoints.json'), JSON.stringify(endpoints));
  return {
    dist: path.join(root, 'dist'),
    options: { serverConfigDir: path.join(root, 'api'), endpointsFile: path.join(root, 'endpoints.json'), requireStrings: false }
  };
}
const run = (f, extra = {}) => checkDist(f.dist, { ...f.options, ...extra });

test('a clean build passes', () => {
  assert.deepEqual(run(fixture()), []);
});

test('FORBIDDEN_IN_BUNDLE fires in app and vendor chunks, stylesheets and index.html', () => {
  for (const s of FORBIDDEN_IN_BUNDLE) {
    for (const file of ['index-a.js', 'vendor-b.js', 'index-c.css']) {
      const problems = run(fixture({ assets: { [file]: `x=${JSON.stringify(s)}` } }));
      assert.ok(problems.some(p => p.startsWith(file) && p.includes(s)), `${s} in ${file}: ${problems}`);
    }
  }
  const html = CLEAN_HTML.replace('</body>', '<p>100% safe</p></body>');
  assert.ok(run(fixture({ html })).some(p => p.startsWith('index.html')));
});

test('FORBIDDEN_IN_APP_CODE fires in the app chunks only, never in vendor-*', () => {
  for (const s of FORBIDDEN_IN_APP_CODE) {
    assert.ok(run(fixture({ assets: { 'index-a.js': `x;${s}` } })).some(p => p.includes('(app code)') && p.includes(s)), s);
    assert.ok(run(fixture({ assets: { 'rolldown-runtime-x.js': s } })).some(p => p.includes(s)), `${s} in another non-vendor chunk`);
    assert.deepEqual(run(fixture({ assets: { 'vendor-b.js': s } })), [], `${s} is allowed in vendor-*`);
  }
});

test('Josep\'s login signature (D7, 2026-12-14): "Hello Gaia-x" and personal_sign once each, together in one app chunk', () => {
  assert.deepEqual(ONCE_IN_APP_CODE, ['Hello Gaia-x', 'personal_sign']);
  const login = 'r({method:"personal_sign",params:[h(u("Hello Gaia-x")),a]})';
  // His login in one app chunk (src/vault/chainKey.js), ethers' personal_sign in vendor-*: allowed.
  assert.deepEqual(run(fixture({ assets: { 'index-a.js': login, 'vendor-b.js': 'personal_sign' } })), []);
  // A second use anywhere, in another chunk, in vendor-*, CSS or index.html: refused.
  assert.ok(run(fixture({ assets: { 'index-a.js': login + ';personal_sign' } })).some(p => p.includes('"personal_sign" appears 2 times')));
  assert.ok(run(fixture({ assets: { 'index-a.js': login, 'keys-b.js': '"Hello Gaia-x"' } })).some(p => p.includes('"Hello Gaia-x" appears 2 times')));
  assert.ok(run(fixture({ assets: { 'index-a.js': 'personal_sign', 'keys-b.js': '"Hello Gaia-x"' } })).some(p => p.includes('different chunks')));
  assert.ok(run(fixture({ assets: { 'vendor-b.js': '"Hello Gaia-x"' } })).some(p => p.startsWith('vendor-b.js') && p.includes('Hello Gaia-x')));
  assert.ok(run(fixture({ assets: { 'index-c.css': '/* Hello Gaia-x */' } })).some(p => p.startsWith('index-c.css')));
  const html = CLEAN_HTML.replace('</body>', '<p>Hello Gaia-x</p></body>');
  assert.ok(run(fixture({ html })).some(p => p.startsWith('index.html') && p.includes('Hello Gaia-x')));
  // eth_sign and signMessage( stay banned in app code.
  for (const s of ['"eth_sign"', 'signMessage(']) assert.ok(FORBIDDEN_IN_APP_CODE.includes(s), s);
});

test('the /specs page may quote "Hello Gaia-x" as often as SPECS.md does, in its own chunk only', () => {
  const login = 'r({method:"personal_sign",params:[h(u("Hello Gaia-x")),a]})';
  const doc = path.join(TMP, 'SPECS-fixture.md');
  fs.writeFileSync(doc, 'signs "Hello Gaia-x" once');
  const docSources = [{ chunk: /^specs-[\w-]+\.js$/, source: doc }];
  const specsChunk = 'x="signs \\"Hello Gaia-x\\" once"';
  assert.deepEqual(run(fixture({ assets: { 'index-a.js': login, 'specs-c.js': specsChunk } }), { docSources }), []);
  // One more than SPECS.md, the same text in another chunk, or no SPECS.md: refused.
  assert.ok(run(fixture({ assets: { 'index-a.js': login, 'specs-c.js': specsChunk + ';"Hello Gaia-x"' } }), { docSources }).some(p => p.includes('"Hello Gaia-x" appears 2 times')));
  assert.ok(run(fixture({ assets: { 'index-a.js': login, 'other-c.js': specsChunk } }), { docSources }).some(p => p.includes('"Hello Gaia-x" appears 2 times')));
  assert.ok(run(fixture({ assets: { 'index-a.js': login, 'specs-c.js': specsChunk } }), { docSources: [{ ...docSources[0], source: doc + '.missing' }] }).some(p => p.includes('"Hello Gaia-x" appears 2 times')));
  // personal_sign is not in SPECS.md, so the specs chunk may not name it.
  assert.ok(run(fixture({ assets: { 'index-a.js': login, 'specs-c.js': 'personal_sign' } }), { docSources }).some(p => p.includes('"personal_sign" appears 2 times')));
});

test('removed storage keys are banned as string literals, not as the patterns that delete them', () => {
  for (const [key, scope] of STORAGE_KEYS) {
    for (const q of ['"', "'", '`']) {
      assert.ok(run(fixture({ assets: { 'index-a.js': `localStorage.getItem(${q}${key}x${q})` } })).some(p => p.includes(key)), `${q}${key}`);
    }
    assert.deepEqual(run(fixture({ assets: { 'index-a.js': `const L=[/^${key}/]` } })), [], `/^${key}/ stays allowed`);
    const inVendor = run(fixture({ assets: { 'vendor-b.js': `"${key}"` } }));
    assert.equal(inVendor.length > 0, scope === 'bundle', `${key} in vendor-*`);
  }
});

test('dynamic bans: every URL origin and e-mail of server-config.json and config.d/*.json, endpoints.json hosts excepted', () => {
  const f = fixture({
    serverConfig: { public: { gasRequest: { mailto: 'gas@example.org' } }, private: {} },
    configD: {
      'chains.json': { public: { chains: { 100: { explorer: 'https://explorer.example' } } }, private: { rpcUpstreams: { 100: ['https://rpc.example:8545/path'] } } },
      'verify.json': { private: { nodes: ['https://notary.example/v2', 'https://bf.example/api'] } }
    },
    endpoints: { notaries: [{ id: 'n', endpoint: 'https://notary.example/v2' }], clearingHouses: [] }
  });
  assert.deepEqual(dynamicBans(f.options.serverConfigDir, f.options.endpointsFile),
    ['gas@example.org', 'https://bf.example', 'https://explorer.example', 'https://rpc.example:8545']);
  for (const s of ['https://rpc.example:8545', 'https://bf.example/api', 'mailto:gas@example.org', 'https://explorer.example/tx/']) {
    assert.ok(run({ ...f, dist: fixture({ assets: { 'vendor-b.js': `"${s}"` } }).dist }).some(p => p.includes('server configuration')), s);
  }
  assert.deepEqual(run({ ...f, dist: fixture({ assets: { 'index-a.js': '"https://notary.example/v2"' } }).dist }), []);
});

test('dynamic bans: the host names of banned origins are banned bare too (other schemes, //host, concatenation)', () => {
  const f = fixture({
    configD: {
      'chains.json': { private: { rpcUpstreams: { 100: ['https://rpc.example:8545', 'https://notary.example:8443'] } } },
      'verify.json': { private: { nodes: ['https://bf.example/api'] } }
    },
    endpoints: { notaries: [{ id: 'n', endpoint: 'https://notary.example/v2' }], clearingHouses: [] }
  });
  // notary.example is an endpoints.json host: its name may appear, only the other origin is banned.
  assert.deepEqual(dynamicHostBans(f.options.serverConfigDir, f.options.endpointsFile), ['bf.example', 'rpc.example']);
  const withAsset = (text) => run({ ...f, dist: fixture({ assets: { 'index-a.js': text } }).dist });
  for (const text of ['"rpc.example"', '"wss://rpc.example/ws"', '"//bf.example/api"', '"https://"+"rpc.example"', '`${p}://BF.EXAMPLE`']) {
    assert.ok(withAsset(text).some(p => p.includes('names the host')), text);
  }
  for (const text of ['"node.rpc.example.org"', '"xrpc.example"', '"rpc.examples"', '"https://notary.example/v2"', '"notary.example"']) {
    assert.deepEqual(withAsset(text), [], text);
  }
  assert.ok(withAsset('"https://notary.example:8443"').some(p => p.includes('server configuration')), 'the other origin of an allowed host stays banned');
});

test('dynamic path bans: a server-only URL on an origin allowed only by endpoints.json is banned at origin + path level (no query)', () => {
  const DISPATCHER = 'https://circularsolution.services/gxdch/compliance-dispatcher/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE';
  const f = fixture({
    serverConfig: { public: { site: 'https://empower-x.io/signerapp/api/x' }, private: {} },
    configD: {
      'verify.json': { private: { verify: {
        basicFunctions: [{ endpoint: 'https://circularsolution.services/gxdch/basic-functions/v3/' }],
        trustAnchorRegistries: [{ endpoint: 'https://circularsolution.services/gxdch/registry/v2?x=1' }],
        parent: 'https://circularsolution.services/gxdch',
        same: DISPATCHER,
        bare: 'https://circularsolution.services',
        other: 'https://bf.example/api'
      } } }
    },
    endpoints: { notaries: [], clearingHouses: [{ id: 'dsp-circular-v3', kind: 'dispatcher', endpoint: DISPATCHER }] }
  });
  assert.deepEqual(dynamicPathBans(f.options.serverConfigDir, f.options.endpointsFile), [
    'https://circularsolution.services/gxdch', 'https://circularsolution.services/gxdch/basic-functions/v3', 'https://circularsolution.services/gxdch/registry/v2'
  ], 'no query or trailing slash; not the endpoint itself, a bare origin, an own origin or a banned origin');
  const withAsset = (text) => run({ ...f, dist: fixture({ assets: { 'index-a.js': text } }).dist });
  assert.deepEqual(withAsset(`fetch(${JSON.stringify(DISPATCHER)})`), [], 'the dispatcher endpoint may be bundled');
  for (const text of [
    '"https://circularsolution.services/gxdch/basic-functions/v3"',
    '"https://circularsolution.services/gxdch/basic-functions/v3/api/jwt/compliance-verification"',
    '"https://circularsolution.services/gxdch/registry/v2?x=1"',
    '"https://circularsolution.services/gxdch"'
  ]) {
    assert.ok(withAsset(text).some(p => p.includes('server-only URL beside an endpoints.json endpoint')), text);
  }
  assert.ok(withAsset(`${JSON.stringify(DISPATCHER)};"https://circularsolution.services/gxdch/basic-functions/v3"`).length > 0, 'one allowed occurrence does not hide another');
  assert.equal(containsPathBan(`a ${DISPATCHER} b`, 'https://circularsolution.services/gxdch', [DISPATCHER]), false);
  assert.equal(containsPathBan('https://circularsolution.services/gxdch/x', 'https://circularsolution.services/gxdch', [DISPATCHER]), true);
});

test("the repository's server configuration bans Circular's and ADE's Basic Functions and registry URLs, not their dispatchers", () => {
  const bans = dynamicPathBans();
  for (const s of ['https://circularsolution.services/gxdch/basic-functions/v3', 'https://circularsolution.services/gxdch/registry/v2', 'https://aerospace-digital-exchange.eu/basic-functions/v3']) {
    assert.ok(bans.includes(s), s);
  }
  const endpoints = JSON.parse(fs.readFileSync(new URL('../endpoints.json', import.meta.url), 'utf8'));
  for (const ch of endpoints.clearingHouses) assert.ok(!bans.some(b => containsPathBan(ch.endpoint, b, [ch.endpoint])), ch.id);
});

test('without the server configuration the build fails (the dynamic bans cannot be checked)', () => {
  assert.ok(run(fixture({ serverConfig: null })).some(p => /server configuration not found/.test(p)));
});

test('REQUIRED_IN_BUNDLE is checked by default (wave 3); only these fixtures turn it off', () => {
  const f = fixture();
  assert.deepEqual(run(f), []);
  assert.equal(run(f, { requireStrings: true }).length, REQUIRED_IN_BUNDLE.length);
  const { requireStrings, ...defaults } = f.options;
  assert.equal(requireStrings, false);
  assert.equal(checkDist(f.dist, defaults).filter(p => p.startsWith('the bundle lacks')).length, REQUIRED_IN_BUNDLE.length,
    'without the option every required string is checked');
  const all = fixture({ assets: { 'index-a.js': REQUIRED_IN_BUNDLE.map(s => JSON.stringify(s)).join(';') } });
  assert.deepEqual(run(all, { requireStrings: true }), []);
});

test('index.html: inline and third-party scripts are refused', () => {
  assert.ok(run(fixture({ html: CLEAN_HTML.replace('</head>', '<script>alert(1)</script></head>') })).includes('inline <script>'));
  assert.ok(run(fixture({ html: CLEAN_HTML.replace('</head>', '<script src="https://cdn.example/x.js"></script></head>') })).some(p => p.startsWith('external')));
});

test("the repository's server configuration bans the Gnosis RPC and explorer hosts from the bundle", () => {
  const bans = dynamicBans();
  for (const s of ['https://rpc.gnosischain.com', 'https://gnosis-rpc.publicnode.com', 'https://gnosisscan.io']) assert.ok(bans.includes(s), s);
  const hosts = dynamicHostBans();
  for (const s of ['rpc.gnosischain.com', 'gnosis-rpc.publicnode.com', 'gnosisscan.io']) assert.ok(hosts.includes(s), s);
});

test('the built dist/ passes the check', { skip: !fs.existsSync(new URL('../dist/index.html', import.meta.url)) && 'no dist/ (run npm run build)' }, () => {
  assert.deepEqual(checkDist(new URL('../dist', import.meta.url).pathname), []);
});

test('containsPathBan: a server-only URL is caught whatever the case of its host', () => {
  const DSP = 'https://circularsolution.services/gxdch/compliance-dispatcher/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE';
  const BAN = 'https://circularsolution.services/gxdch/basic-functions/v3';
  assert.equal(containsPathBan('x https://CircularSolution.services/gxdch/basic-functions/v3 y', BAN, [DSP]), true);
  assert.equal(containsPathBan(`x ${DSP.replace('circularsolution', 'CircularSolution')} y`, 'https://circularsolution.services/gxdch', [DSP]), false);
});
