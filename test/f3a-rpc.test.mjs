// F3a: the dev mirror of /signerapp/api/rpc (dev/api/rpc.mjs) against the same vectors as rpc.php and
// lib-rlp.php (test/fixtures/relay-vectors/rpc.json): the accept/deny matrix, the RLP vectors produced
// with ethers, upstream failover and scrubbing, and the HTTP behaviour through the dev router with a
// fake upstream (no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { createSignerappApi } from '../dev/signerapp-api.mjs';
import { checkRequest, RpcRefused, decodeType2Tx, RlpError, forward, parseUpstream, scrubText, txHash } from '../dev/api/rpc.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/relay-vectors/rpc.json', import.meta.url), 'utf8'));
const endpoints = JSON.parse(fs.readFileSync(new URL('../endpoints.json', import.meta.url), 'utf8'));

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const patch = (base, p = {}) => {
  const out = { ...base };
  for (const [k, v] of Object.entries(p)) out[k] = isObject(v) && isObject(out[k]) ? patch(out[k], v) : v;
  return out;
};

for (const c of fixture.matrix.cases) {
  test(`matrix: ${c.name}`, () => {
    const pub = patch(fixture.matrix.public, c.patch);
    let req;
    try {
      req = checkRequest(c.body, pub, fixture.matrix.allowlist);
    } catch (e) {
      assert.ok(e instanceof RpcRefused, e.message);
      assert.equal(e.status, c.expect.status, e.message);
      assert.equal(e.message, c.expect.error);
      return;
    }
    assert.equal(c.expect.status, 200, 'accepted');
    assert.equal(req.send, c.expect.send ?? false);
    assert.equal(req.batch, Array.isArray(c.body));
  });
}

for (const v of fixture.rlp.valid) {
  test(`rlp decodes: ${v.name}`, () => assert.deepEqual(decodeType2Tx(v.raw), v.expect));
}
for (const v of fixture.rlp.invalid) {
  test(`rlp refuses: ${v.name}`, () => assert.throws(() => decodeType2Tx(v.raw), (e) => e instanceof RlpError && e.message === v.error));
}
test('rlp: lengths beyond the input, 5-byte lengths and deep nesting are refused', () => {
  for (const raw of ['0x02bbffffffff', '0x02fbffffffff', '0x02b9ffff00']) assert.throws(() => decodeType2Tx(raw), /truncated/);
  assert.throws(() => decodeType2Tx('0x02ff0100000000000000'), /RLP length truncated or too large/);
  assert.throws(() => decodeType2Tx('0x02c6c5c4c3c2c1c0'), /RLP nested too deeply/);
  assert.throws(() => decodeType2Tx(`0x02${'00'.repeat(64 * 1024)}`), /raw transaction too large/);
});

const single = { chain: 100, batch: false, send: false, calls: [{ method: 'eth_chainId', params: [] }] };
const ok = (body) => ({ status: 200, type: 'application/json', body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) });

test('forward: failover over transport errors, non-200 and unusable answers', async () => {
  const seen = [];
  const fetch = async ({ method, url, maxBytes, timeoutMs, body }) => {
    seen.push(url);
    assert.equal(method, 'POST');
    assert.equal(maxBytes, 2 * 1024 * 1024);
    assert.ok(timeoutMs <= 12_000);
    assert.deepEqual(JSON.parse(body), { jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] });
    if (url.includes('a.')) throw new Error('connect failed');
    if (url.includes('b.')) return { status: 429, type: 'application/json', body: Buffer.from('{}') };
    if (url.includes('c.')) return ok({ jsonrpc: '2.0', id: 9, result: '0x1' });
    return ok({ jsonrpc: '2.0', id: 1, result: '0x64' });
  };
  const ups = ['https://a.example', 'https://b.example', 'https://c.example', 'https://d.example'];
  assert.deepEqual(await forward(single, ups, fetch), { result: '0x64' });
  assert.deepEqual(seen, ups);
});

test('forward: a batch is answered in request order; all failing is a fixed 502', async () => {
  const req = { chain: 100, batch: true, send: false, calls: [{ method: 'eth_chainId', params: [] }, { method: 'eth_blockNumber', params: [] }] };
  const fetch = async () => ok([{ jsonrpc: '2.0', id: 2, result: '0x10' }, { jsonrpc: '2.0', id: 1, error: { code: 3, message: 'execution reverted', data: '0x08c379a0' } }]);
  assert.deepEqual(await forward(req, ['https://a.example'], fetch), [
    { rpcError: { code: 3, message: 'execution reverted', data: '0x08c379a0' } }, { result: '0x10' }
  ]);
  await assert.rejects(forward(req, ['https://a.example'], async () => { throw new Error('x'); }), (e) => e.status === 502 && e.message === 'upstream request failed');
  assert.equal(parseUpstream('[{"jsonrpc":"2.0","id":1,"result":1},{"jsonrpc":"2.0","id":1,"result":1}]', 2, true, []), null, 'duplicate ids');
});

test('upstream errors never name the upstream (N-RPC)', () => {
  const ups = ['https://node-a.example/key123'];
  const out = parseUpstream(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32005, message: 'rate limited by https://node-a.example/key123 (NODE-A.example)\n', data: 'see https://node-a.example for plans' } }), 1, false, ups);
  assert.deepEqual(out, { rpcError: { code: -32005, message: 'rate limited by upstream (upstream)?', data: 'see upstream for plans' } });
  assert.equal(scrubText('x'.repeat(700), ups).length, 512);
});

// ---- eth_sendRawTransaction answers after a failover, and the time budget (as rpc_test.php) ----

const raw0 = fixture.rlp.valid[0].raw;
const hash0 = fixture.rlp.valid[0].hash;
const sendReq = { chain: 100, batch: false, send: true, calls: [{ method: 'eth_sendRawTransaction', params: [raw0] }] };
const rpcAnswer = (one) => ok({ jsonrpc: '2.0', id: 1, ...one });

test('txHash is the transaction hash ethers computes', () => {
  for (const v of fixture.rlp.valid) assert.equal(txHash(v.raw), v.hash, v.name);
});

test('sendRaw: "already known" from an upstream is success with the transaction hash', async () => {
  for (const message of ['already known', 'AlreadyKnown', 'ALREADY_EXISTS: already known', 'Transaction with the same hash was already imported.']) {
    assert.deepEqual(await forward(sendReq, ['https://a.example'], async () => rpcAnswer({ error: { code: -32000, message } })), { result: hash0 }, message);
  }
});

test('sendRaw: after a failed attempt, an error from a node that has the transaction is success', async () => {
  const seen = [];
  const fetch = async ({ url, body }) => {
    const call = JSON.parse(body);
    seen.push(`${url} ${call.method}`);
    if (url === 'https://a.example') throw new Error('timed out');
    if (call.method === 'eth_getTransactionByHash') {
      assert.deepEqual(call.params, [hash0]);
      return rpcAnswer({ result: { hash: hash0, blockNumber: null } });
    }
    return rpcAnswer({ error: { code: -32000, message: 'nonce too low' } });
  };
  assert.deepEqual(await forward(sendReq, ['https://a.example', 'https://b.example'], fetch), { result: hash0 });
  assert.deepEqual(seen, ['https://a.example eth_sendRawTransaction', 'https://b.example eth_sendRawTransaction', 'https://b.example eth_getTransactionByHash']);
});

test('sendRaw: an error stays an error when the node lacks the transaction, or when no attempt failed', async () => {
  let calls = 0;
  const fetch = async ({ url, body }) => {
    calls++;
    if (url === 'https://a.example') return { status: 502, type: 'text/html', body: Buffer.from('bad gateway') };
    return JSON.parse(body).method === 'eth_getTransactionByHash'
      ? rpcAnswer({ result: null })
      : rpcAnswer({ error: { code: -32000, message: 'nonce too low' } });
  };
  assert.equal((await forward(sendReq, ['https://a.example', 'https://b.example'], fetch)).rpcError.message, 'nonce too low');
  assert.equal(calls, 3);
  calls = 0;
  assert.equal((await forward(sendReq, ['https://b.example'], fetch)).rpcError.message, 'nonce too low');
  assert.equal(calls, 1, 'no lookup when the first upstream answered');
});

test('the time budget counts every attempt (name lookups included) and stays below nginx\'s 30 s', async () => {
  let clock = 1_000_000;
  const timeouts = [];
  const fetch = async ({ timeoutMs }) => {
    timeouts.push(timeoutMs);
    clock += timeoutMs + 4000; // the whole timeout plus 4 s of name lookup
    throw new Error('timed out');
  };
  await assert.rejects(forward(single, ['https://a.example', 'https://b.example', 'https://c.example', 'https://d.example'], fetch, () => clock), (e) => e.status === 502);
  assert.deepEqual(timeouts, [12_000, 4000]);
  assert.ok(clock - 1_000_000 <= 25_000);
});

// ---- through the dev router ----

async function withServer({ upstreams = ['https://a.example'], fetch }, fn) {
  const serverConfig = {
    public: { defaultChainId: 100, chains: { 100: { contracts: {}, deployBlock: null } }, features: {} },
    private: { rpcUpstreams: { 100: upstreams } }
  };
  const mw = createSignerappApi({ endpoints, fetch, serverConfig });
  const server = http.createServer((req, res) => mw(req, res, () => { res.statusCode = 418; res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    return await fn((body, headers = { 'Content-Type': 'application/json' }) => fetch_(base, body, headers));
  } finally {
    server.close();
  }
}
async function fetch_(base, body, headers) {
  const res = await fetch(`${base}/signerapp/api/rpc`, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: res.status, headers: res.headers, json: await res.json() };
}

test('dev router: an accepted read is forwarded and answered {result}', async () => {
  const calls = [];
  await withServer({ fetch: async (r) => { calls.push(r); return ok({ jsonrpc: '2.0', id: 1, result: '0x64' }); } }, async (post) => {
    const r = await post({ chain: 100, method: 'eth_chainId', params: [] });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { result: '0x64' });
    assert.equal(r.headers.get('cache-control'), 'no-store');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://a.example');
  });
});

test('dev router: refused requests never reach an upstream; 503 without upstreams; 502 hides the upstream', async () => {
  let called = 0;
  const fetch = async () => { called++; throw new Error('down'); };
  await withServer({ fetch }, async (post) => {
    let r = await post({ chain: 100, method: 'eth_accounts', params: [] });
    assert.deepEqual([r.status, r.json], [403, { error: 'method not allowed' }]);
    r = await post('{"chain":100}', { 'Content-Type': 'text/plain' });
    assert.equal(r.status, 415);
    r = await post(`{"pad":"${'a'.repeat(64 * 1024)}"}`);
    assert.deepEqual([r.status, r.json], [413, { error: 'request too large' }]);
    assert.equal(called, 0);
    r = await post({ chain: 100, method: 'eth_chainId', params: [] });
    assert.deepEqual([r.status, r.json], [502, { error: 'upstream request failed' }]);
  });
  await withServer({ upstreams: [], fetch }, async (post) => {
    const r = await post({ chain: 100, method: 'eth_chainId', params: [] });
    assert.deepEqual([r.status, r.json], [503, { error: 'no upstream is configured for this chain' }]);
  });
});

test('dev router: eth_sendRawTransaction is limited to 10 per visitor per 10 minutes, apart from reads', async () => {
  const raw = fixture.rlp.valid[0].raw; // a plain value transfer on chain 100
  await withServer({ upstreams: [], fetch: async () => { throw new Error('no upstream'); } }, async (post) => {
    for (let i = 1; i <= 10; i++) assert.equal((await post({ chain: 100, method: 'eth_sendRawTransaction', params: [raw] })).status, 503, `send ${i}`);
    const r = await post({ chain: 100, method: 'eth_sendRawTransaction', params: [raw] });
    assert.equal(r.status, 429);
    assert.equal(r.headers.get('retry-after'), '600');
    assert.equal((await post({ chain: 100, method: 'eth_chainId', params: [] })).status, 503, 'reads still pass');
  });
});

test('dev router: a batch is charged one slot per call (400 read calls per visitor per minute)', async () => {
  await withServer({ upstreams: [], fetch: async () => { throw new Error('no upstream'); } }, async (post) => {
    const batch = Array.from({ length: 20 }, () => ({ chain: 100, method: 'eth_chainId', params: [] }));
    for (let i = 1; i <= 20; i++) assert.equal((await post(batch)).status, 503, `batch ${i}`);
    const r = await post({ chain: 100, method: 'eth_chainId', params: [] });
    assert.equal(r.status, 429);
    assert.equal(r.headers.get('retry-after'), '60');
  });
});

test('dev router: refused requests count too (120 requests per visitor per minute)', async () => {
  await withServer({ fetch: async () => { throw new Error('never'); } }, async (post) => {
    for (let i = 1; i <= 120; i++) assert.equal((await post({ chain: 100, method: 'eth_accounts', params: [] })).status, 403, `request ${i}`);
    assert.equal((await post({ chain: 100, method: 'eth_accounts', params: [] })).status, 429);
    assert.equal((await post('{not json')).status, 429, 'malformed bodies are counted before parsing');
  });
});
