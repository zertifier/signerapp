// F3a: the browser clients src/api/{config,rpc}.js (§3.6), the config slice's value, and the dev
// mirror of /signerapp/api/config (dev/api/config.mjs). fetch is replaced by a recorder: every
// request must be same-origin under /signerapp/api/ (I5).
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { rpc, rpcBatch, RpcError } from '../src/api/rpc.js';
import { getConfig, clearConfigCache, normalizeConfig } from '../src/api/config.js';
import { configSliceValue } from '../src/context/slices/config.js';
import { createSignerappApi, loadServerConfig } from '../dev/signerapp-api.mjs';
import { publicView } from '../dev/api/config.mjs';

const realFetch = globalThis.fetch;
let requests;
const answer = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const mock = (fn) => {
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url, ...init, body: init.body === undefined ? undefined : JSON.parse(init.body) });
    return fn(url, init);
  };
};
beforeEach(() => { requests = []; clearConfigCache(); });
afterEach(() => { globalThis.fetch = realFetch; });

test('rpc posts {chain, method, params} to /signerapp/api/rpc and returns the result', async () => {
  mock(() => answer(200, { result: '0x64' }));
  assert.equal(await rpc(100, 'eth_chainId', []), '0x64');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/signerapp/api/rpc');
  assert.equal(requests[0].method, 'POST');
  assert.equal(requests[0].headers['Content-Type'], 'application/json');
  assert.equal(requests[0].credentials, 'same-origin');
  assert.deepEqual(requests[0].body, { chain: 100, method: 'eth_chainId', params: [] });
  assert.equal(await rpc(100, 'eth_getTransactionReceipt', ['0x' + 'ab'.repeat(32)]).then(() => 'ok'), 'ok');
});

test('rpc: a null result is a result (pending receipt)', async () => {
  mock(() => answer(200, { result: null }));
  assert.equal(await rpc(100, 'eth_getTransactionReceipt', ['0x' + 'ab'.repeat(32)]), null);
});

test('rpc: a JSON-RPC error becomes RpcError with code and data', async () => {
  mock(() => answer(200, { rpcError: { code: 3, message: 'execution reverted', data: '0x08c379a0' } }));
  await assert.rejects(rpc(100, 'eth_call', [{ to: '0x' + '11'.repeat(20), data: '0x11111111' }]), (e) =>
    e instanceof RpcError && e.message === 'execution reverted' && e.code === 3 && e.data === '0x08c379a0' && e.status === 200);
});

test('rpc: a relay refusal becomes RpcError with the HTTP status and message', async () => {
  mock(() => answer(403, { error: 'contract or function not allowed' }));
  await assert.rejects(rpc(100, 'eth_call', [{ to: '0x' + '11'.repeat(20), data: '0x12345678' }]), (e) =>
    e instanceof RpcError && e.status === 403 && e.message === 'contract or function not allowed' && e.code === null);
  mock(() => new Response('<html>bad gateway</html>', { status: 502 }));
  await assert.rejects(rpc(100, 'eth_chainId', []), (e) => e.status === 502 && /HTTP 502/.test(e.message));
  mock(() => { throw new TypeError('network down'); });
  await assert.rejects(rpc(100, 'eth_chainId', []), (e) => e instanceof RpcError && e.status === 0);
  mock(() => answer(200, { something: 'else' }));
  await assert.rejects(rpc(100, 'eth_chainId', []), /unreadable/);
});

test('rpc: bad arguments are refused before any request', async () => {
  mock(() => answer(200, { result: null }));
  await assert.rejects(rpc('100', 'eth_chainId', []), RpcError);
  await assert.rejects(rpc(100, '', []), RpcError);
  await assert.rejects(rpc(100, 'eth_chainId', {}), RpcError);
  assert.equal(requests.length, 0);
});

test('rpcBatch: one request, results in order; at most 20 calls; the first error throws with its index', async () => {
  mock(() => answer(200, [{ result: '0x64' }, { result: '0x10' }]));
  assert.deepEqual(await rpcBatch(100, [{ method: 'eth_chainId' }, { method: 'eth_blockNumber', params: [] }]), ['0x64', '0x10']);
  assert.deepEqual(requests[0].body, [{ chain: 100, method: 'eth_chainId', params: [] }, { chain: 100, method: 'eth_blockNumber', params: [] }]);
  assert.deepEqual(await rpcBatch(100, []), []);
  assert.equal(requests.length, 1, 'an empty batch sends nothing');
  await assert.rejects(rpcBatch(100, Array.from({ length: 21 }, () => ({ method: 'eth_chainId' }))), /at most 20/);
  mock(() => answer(200, [{ result: '0x64' }, { rpcError: { code: -32000, message: 'header not found' } }]));
  await assert.rejects(rpcBatch(100, [{ method: 'eth_chainId' }, { method: 'eth_blockNumber' }]), (e) => e.index === 1 && e.message === 'header not found');
  mock(() => answer(200, [{ result: '0x64' }]));
  await assert.rejects(rpcBatch(100, [{ method: 'eth_chainId' }, { method: 'eth_blockNumber' }]), /unreadable/);
});

test('rpcBatch: a null or non-object element is an RpcError, and nothing is sent', async () => {
  mock(() => answer(200, [{ result: '0x64' }, { result: '0x10' }]));
  for (const bad of [null, undefined, 'eth_chainId', 7]) {
    await assert.rejects(rpcBatch(100, [{ method: 'eth_chainId' }, bad]), (e) => e instanceof RpcError && /method/.test(e.message));
  }
  assert.equal(requests.length, 0);
});

const served = publicView(loadServerConfig().public);

test('getConfig: GET /signerapp/api/config once per tab; normalised', async () => {
  mock(() => answer(200, served));
  const a = await getConfig();
  const b = await getConfig();
  assert.equal(a, b, 'cached');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/signerapp/api/config');
  assert.equal(requests[0].method, 'GET');
  assert.equal(a.defaultChainId, 100);
  assert.equal(a.chains[100].contracts.credentialsStorage, '0x0289b43Ca55247BE0DB4205F0dF20EE628357617');
  assert.equal(a.chains[100].contracts.dataSpaceDao, null);
  assert.equal(a.chains[100].chainParams.chainId, '0x64');
  assert.deepEqual(Object.keys(a.features).sort(), ['deviceVault', 'ens', 'gasRequest', 'mydid', 'publish', 'uploader']);
  assert.equal(a.features.uploader, false, 'the dev mirror never holds the uploader key');
  assert.deepEqual(a.uploader, { hosts: ['zertifier.com'] });
  assert.ok(Object.isFrozen(a));
});

test('getConfig: a failed load is not cached and is retried', async () => {
  mock(() => answer(500, { error: 'internal error' }));
  await assert.rejects(getConfig(), (e) => e.status === 500 && /internal error/.test(e.message));
  mock(() => answer(200, served));
  assert.equal((await getConfig()).defaultChainId, 100);
});

test('normalizeConfig: flags are booleans, malformed addresses are null, odd chain ids are dropped', () => {
  const c = normalizeConfig({
    features: { publish: 'yes', ens: true },
    chains: { 100: { contracts: { usdc: 'not an address', credentialsStorage: '0x' + 'ab'.repeat(20) }, deployBlock: -1 }, abc: {} },
    gasRequest: { mailto: '' }, extra: 1
  });
  assert.deepEqual(c.features, { publish: false, gasRequest: false, mydid: false, deviceVault: false, ens: true, uploader: false });
  assert.equal(c.chains[100].contracts.usdc, null);
  assert.equal(c.chains[100].contracts.credentialsStorage, '0x' + 'ab'.repeat(20));
  assert.equal(c.chains[100].contracts.dataSpaceRegistry, null);
  assert.equal(c.chains[100].deployBlock, null);
  assert.deepEqual(Object.keys(c.chains), ['100']);
  assert.equal(c.gasRequest.mailto, null);
  assert.equal(c.publish.sftp, false);
  assert.deepEqual(c.uploader, { hosts: [] });
  assert.deepEqual(normalizeConfig({ uploader: { hosts: ['zertifier.com', 'Bad Host', 7, '*.x.example'], url: 'kept out' } }).uploader, { hosts: ['zertifier.com'] });
  assert.equal(c.extra, 1, 'unknown fields kept');
});

test('normalizeConfig: probe.providerNodes keeps only { id, name } string pairs (F3b §5, P10)', () => {
  assert.deepEqual(normalizeConfig({}).probe, { providerNodes: [] });
  assert.deepEqual(normalizeConfig({ probe: 'x' }).probe, { providerNodes: [] });
  assert.deepEqual(normalizeConfig({ probe: { providerNodes: {} } }).probe, { providerNodes: [] });
  const c = normalizeConfig({ probe: { providerNodes: [
    { id: 'empower-x', name: 'EMPOWER-X Ocean node', base: 'https://node.example', paths: ['^/$'] },
    { id: 'no-name' },
    { id: 7, name: 'numeric id' },
    { id: '', name: 'empty id' },
    null, 'empower-x', ['a']
  ] } });
  assert.deepEqual(c.probe, { providerNodes: [{ id: 'empower-x', name: 'EMPOWER-X Ocean node' }, { id: 'no-name', name: 'no-name' }] });
  // DataProviderView reads it through the slice's config.
  assert.deepEqual(configSliceValue({ config: c, loaded: true }).config.probe.providerNodes.map(n => n.id), ['empower-x', 'no-name']);
  // The served configuration (config.d/probe.json, public part) arrives with its node.
  assert.deepEqual(normalizeConfig(served).probe.providerNodes.map(n => n.id), ['empower-x']);
});

test('config slice value: safe empty values before the configuration loads, its fields after', () => {
  const empty = configSliceValue();
  assert.equal(empty.loaded, false);
  assert.deepEqual(empty.features, { publish: false, gasRequest: false, mydid: false, deviceVault: false, ens: false, uploader: false });
  assert.deepEqual(empty.uploader, { hosts: [] });
  assert.deepEqual(empty.chains, {});
  assert.equal(empty.defaultChainId, 100);
  assert.equal(empty.gasRequest.mailto, null);
  assert.equal(typeof empty.reload, 'function');
  const config = normalizeConfig(served);
  const full = configSliceValue({ config, loaded: true });
  assert.equal(full.config, config);
  assert.equal(full.chains[100].name, 'Gnosis');
  assert.equal(full.dedicatedOrigin, null);
  assert.deepEqual(full.spaces, config.spaces);
  const failed = configSliceValue({ loaded: true, error: 'down' });
  assert.equal(failed.error, 'down');
  assert.equal(failed.features.publish, false);
});

test('dev mirror: GET /config serves the public part only, with max-age=60', async () => {
  const endpoints = JSON.parse(fs.readFileSync(new URL('../endpoints.json', import.meta.url), 'utf8'));
  const serverConfig = loadServerConfig();
  const mw = createSignerappApi({ endpoints, serverConfig, fetch: async () => { throw new Error('no upstream'); } });
  const server = http.createServer((req, res) => mw(req, res, () => { res.statusCode = 418; res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const res = await realFetch(`http://127.0.0.1:${server.address().port}/signerapp/api/config`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'max-age=60');
    const text = await res.text();
    assert.ok(!text.includes('rpcUpstreams'));
    for (const url of Object.values(serverConfig.private.rpcUpstreams || {}).flat()) {
      if (!JSON.stringify(serverConfig.public).includes(url)) assert.ok(!text.includes(url), `${url} not served`);
    }
    const c = JSON.parse(text);
    assert.equal(c.chains['100'].chainParams.chainId, '0x64');
    for (const f of ['publish', 'gasRequest', 'mydid', 'deviceVault', 'ens', 'uploader']) assert.equal(typeof c.features[f], 'boolean');
  } finally {
    server.close();
  }
});
