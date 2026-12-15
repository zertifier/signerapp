// The dev mirror of POST /signerapp/api/compliance (dev/signerapp-api.mjs, twin of
// website/signerapp-api/compliance.php + lib-compliance.php): Danube v3 Compliance Dispatchers get
// ?vcid=&complianceLevel= and Accept: application/vc+jwt, GXDCH v2 (Loire) Clearing Houses ?vcid=
// only; a timeout (ours or the upstream's 504) is a JSON 504 that says "timed out". The upstream is
// a stub: nothing here leaves the machine. test/php/compliance_test.php checks the PHP side.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  createSignerappApi, complianceRequest, complianceTimeoutMessage, complianceGatewayTimeoutMessage, COMPLIANCE_TIMEOUT_MS, UpstreamError
} from '../dev/signerapp-api.mjs';

const endpoints = JSON.parse(fs.readFileSync(new URL('../endpoints.json', import.meta.url), 'utf8'));
const VCID = 'https://zertifier.com/.well-known/danube/zertifier/main/compliance.jwt';
const VCID_ENC = encodeURIComponent(VCID);
const servers = [];
after(() => servers.forEach(s => s.close()));

async function serve(upstream, eps = endpoints) {
  const calls = [];
  const api = createSignerappApi({ endpoints: eps, fetch: async (req) => { calls.push(req); return upstream(req); } });
  const server = http.createServer((req, res) => api(req, res, () => { res.statusCode = 418; res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  const submit = async (ch, vp = 'h.p.s') => {
    const res = await fetch(`${base}/signerapp/api/compliance?${new URLSearchParams({ ch, vcid: VCID })}`, {
      method: 'POST', headers: { 'Content-Type': 'application/vp+jwt' }, body: vp
    });
    return { status: res.status, type: res.headers.get('content-type'), text: await res.text() };
  };
  return { calls, submit };
}

const hasPhp = (() => {
  try {
    execFileSync('php', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

test('dispatchers: POST <endpoint>?vcid=&complianceLevel=standard-compliance, vp+jwt, Accept application/vc+jwt, 80 s', async () => {
  const jwt = 'eyJhbGciOiJQUzI1NiJ9.eyJpc3MiOiJ4In0.c2ln';
  const { calls, submit } = await serve(async () => ({ status: 201, type: 'application/vc+jwt', body: Buffer.from(jwt) }));
  for (const id of ['dsp-circular-v3', 'dsp-ade-v3']) {
    const ch = endpoints.clearingHouses.find(c => c.id === id);
    const r = await submit(id, 'eyJh.eyJi.c2ln');
    assert.deepEqual(r, { status: 201, type: 'application/vc+jwt', text: jwt }, id);
    const call = calls.at(-1);
    assert.equal(call.method, 'POST');
    assert.equal(call.url, `${ch.endpoint}?vcid=${VCID_ENC}&complianceLevel=standard-compliance`);
    assert.match(call.url, /\/api\/ecosystem-compliance\/GX_LOIRE_COMPLIANCE\?/);
    assert.deepEqual(call.headers, { 'Content-Type': 'application/vp+jwt', Accept: 'application/vc+jwt' });
    assert.equal(call.body, 'eyJh.eyJi.c2ln');
    assert.equal(call.timeoutMs, 80_000);
  }
  assert.equal(COMPLIANCE_TIMEOUT_MS, 80_000);
});

test('GXDCH v2 (Loire) Clearing Houses: ?vcid= only, no complianceLevel, the old Accept', async () => {
  const { calls, submit } = await serve(async () => ({ status: 201, type: 'application/vc+jwt', body: Buffer.from('a.b.c') }));
  for (const ch of endpoints.clearingHouses.filter(c => c.kind === 'gxdch')) {
    assert.equal((await submit(ch.id)).status, 201);
    assert.equal(calls.at(-1).url, `${ch.endpoint}?vcid=${VCID_ENC}`);
    assert.deepEqual(calls.at(-1).headers, { 'Content-Type': 'application/vp+jwt', Accept: 'application/vc+jwt, application/json;q=0.5' });
  }
  assert.equal(calls.length, 3);
});

test('unknown ids (CloudCarib, Pfalzkom, a URL, a notary) are 400 and reach no upstream', async () => {
  const { calls, submit } = await serve(async () => { throw new Error('must not be called'); });
  for (const id of ['elsewhere', 'dsp-cloudcarib-v3', 'dsp-pfalzkom-v3', 'https://circularsolution.services/gxdch/compliance-dispatcher/v3', 'notary-deltadao-v2']) {
    const r = await submit(id);
    assert.equal(r.status, 400, id);
    assert.deepEqual(JSON.parse(r.text), { error: 'unknown Clearing House' });
  }
  assert.equal(calls.length, 0);
});

test('a JSON error of the dispatcher keeps its status and body', async () => {
  const error = { statusCode: 409, message: ['The participant credential is not valid'], error: 'Conflict' };
  const { submit } = await serve(async () => ({ status: 409, type: 'application/json', body: Buffer.from(JSON.stringify(error)) }));
  const r = await submit('dsp-circular-v3');
  assert.equal(r.status, 409);
  assert.equal(r.type, 'application/json');
  assert.deepEqual(JSON.parse(r.text), error);
});

test('timeouts: ours (fetchPinned timedOut) and the upstream\'s 504 are JSON 504s that say "timed out"; other failures stay 502', async () => {
  const ch = endpoints.clearingHouses.find(c => c.id === 'dsp-circular-v3');
  let answer;
  const { submit } = await serve(async () => answer());

  answer = () => { throw new UpstreamError('upstream request failed', 502, true); };
  let r = await submit('dsp-circular-v3');
  assert.equal(r.status, 504);
  assert.equal(r.type, 'application/json; charset=utf-8');
  assert.deepEqual(JSON.parse(r.text), { error: complianceTimeoutMessage(ch) });
  assert.equal(complianceTimeoutMessage(ch), 'Circular Solution Services · Compliance Dispatcher v3 timed out: no answer within 80 s. Compliance Dispatchers usually answer in 15 to 30 s; try again, or choose another one.');
  // A GXDCH v2 engine was not measured: no dispatcher timing claim for it.
  const v2 = endpoints.clearingHouses.find(c => c.id === 'ch-deltadao-v2');
  assert.equal(complianceTimeoutMessage(v2), 'deltaDAO Clearing House timed out: no answer within 80 s. Try again, or choose another Clearing House.');
  answer = () => { throw new UpstreamError('upstream request failed', 502, true); };
  r = await submit('ch-deltadao-v2');
  assert.deepEqual([r.status, JSON.parse(r.text)], [504, { error: complianceTimeoutMessage(v2) }]);

  answer = () => ({ status: 504, type: 'text/html', body: Buffer.from('<html>504 Gateway Time-out</html>') });
  r = await submit('dsp-circular-v3');
  assert.equal(r.status, 504);
  assert.deepEqual(JSON.parse(r.text), { error: complianceGatewayTimeoutMessage(ch) });
  assert.match(JSON.parse(r.text).error, /^Circular Solution Services · Compliance Dispatcher v3 timed out: its gateway answered 504/);

  answer = () => { throw new UpstreamError('upstream request failed'); };
  r = await submit('dsp-circular-v3');
  assert.deepEqual([r.status, JSON.parse(r.text)], [502, { error: 'upstream request failed' }]);
});

test('an entry that does not fit the rules is a 500, never guessed at, and costs no upstream request', async () => {
  const broken = {
    ...endpoints,
    clearingHouses: [{ id: 'dsp-broken', name: 'Broken', kind: 'dispatcher', endpoint: 'https://d.example/v3/api/ecosystem-compliance/GX_LOIRE_COMPLIANCE' }]
  };
  const { calls, submit } = await serve(async () => { throw new Error('must not be called'); }, broken);
  const r = await submit('dsp-broken');
  assert.deepEqual([r.status, JSON.parse(r.text)], [500, { error: 'this Clearing House is not configured correctly' }]);
  assert.equal(calls.length, 0);
  const d = { kind: 'dispatcher', endpoint: 'https://d.example/v3/x', complianceLevel: 'standard-compliance' };
  assert.ok(complianceRequest(d, VCID));
  for (const bad of [{ ...d, kind: 'notary' }, { ...d, complianceLevel: 'x&y=1' }, { ...d, endpoint: 'http://d.example/v3/x' },
    { ...d, endpoint: 'https://d.example/v3/x?complianceLevel=x' }, { ...d, endpoint: 'https://d.example:8443/v3/x' }, { kind: 'dispatcher', complianceLevel: 'standard-compliance' }]) {
    assert.equal(complianceRequest(bad, VCID), null, JSON.stringify(bad));
  }
});

test('the dev mirror builds the same request as lib-compliance.php for every entry and a few odd ones', { skip: !hasPhp && 'php not installed' }, () => {
  // The PHP files as the image has them (run.php --assemble: lib.php next to net.php and endpoints.json).
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'signerapp-compliance-'));
  try {
    execFileSync('php', [new URL('./php/run.php', import.meta.url).pathname, '--assemble', tmp]);
    const lib = path.join(tmp, 'srv', 'signerapp-api');
    const odd = [
      { id: 'old', endpoint: 'https://ch.example/compliance/v2/api/credential-offers/standard-compliance' },
      { id: 'bad', kind: 'dispatcher', endpoint: 'https://d.example/v3/x', complianceLevel: 'label' },
      { id: 'no-endpoint', kind: 'gxdch' }
    ];
    const entries = [...endpoints.clearingHouses, ...odd];
    const vcids = [VCID, "https://a.example/c d!'()*~.jwt"];
    const script = [
      `require ${JSON.stringify(path.join(lib, 'lib.php'))};`,
      `require ${JSON.stringify(path.join(lib, 'lib-compliance.php'))};`,
      '$in = json_decode(stream_get_contents(STDIN), true);',
      "$out = []; foreach ($in['entries'] as $ch) { foreach ($in['vcids'] as $v) { $out[] = compliance_request($ch, $v); } }",
      "foreach ($in['entries'] as $ch) { $out[] = compliance_timeout_message($ch); } $out[] = compliance_gateway_timeout_message(['id' => 'x', 'name' => '']);",
      'echo json_encode($out, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);'
    ].join('\n');
    const fromPhp = JSON.parse(execFileSync('php', ['-r', script], { input: JSON.stringify({ entries, vcids }), env: { PATH: process.env.PATH } }).toString());
    const fromDev = [];
    for (const ch of entries) {
      for (const v of vcids) {
        const r = complianceRequest(ch, v);
        fromDev.push(r && { url: r.url, headers: Object.entries(r.headers).map(([k, x]) => `${k}: ${x}`) });
      }
    }
    // The timeout message of every entry (a dispatcher's names the dispatcher timing, a v2 engine's does not).
    for (const ch of entries) fromDev.push(complianceTimeoutMessage(ch));
    fromDev.push(complianceGatewayTimeoutMessage({ id: 'x', name: '' }));
    assert.deepEqual(fromDev, fromPhp);
    assert.equal(fromPhp.filter(x => x === null).length, 4, 'the bad entry and the one without endpoint, for both vcids');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
