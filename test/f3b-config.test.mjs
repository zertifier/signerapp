// F3b: the relay sections of the server configuration (website/signerapp-api/config.d/{verify,vat,
// mydid,probe,ocean}.json, docs/RESTORE-SPEC.md §4.1, §4.2). Every upstream is an https URL that
// lives only there (I7: check-dist bans its origin and host from the bundle), public parts name
// nodes by id and name only, and every probe path pattern is anchored and compiles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadServerConfig } from '../dev/signerapp-api.mjs';
import { dynamicBans, dynamicHostBans } from '../scripts/check-dist.mjs';

const dir = new URL('../../website/signerapp-api/config.d/', import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(`${name}.json`, dir), 'utf8'));
const URL_RE = /https?:\/\/[^\s"]+/g;
const urlsIn = (value) => JSON.stringify(value).match(URL_RE) || [];
const config = loadServerConfig();

test('each F3b section is an object with public and private parts', () => {
  for (const name of ['verify', 'vat', 'mydid', 'probe', 'ocean']) {
    const doc = read(name);
    assert.equal(typeof doc.public, 'object', `${name}.json public`);
    assert.equal(typeof doc.private, 'object', `${name}.json private`);
  }
});

test('every upstream is plain https without credentials, port or query (I6)', () => {
  const p = config.private;
  const upstreams = [
    ...p.verify.basicFunctions.map(n => n.endpoint), ...p.verify.trustAnchorRegistries.map(n => n.endpoint), p.verify.trustedIssuers.endpoint,
    p.vat.vies, p.vat.fallback, p.mydid.endpoint, ...p.probe.providerNodes.map(n => n.base), ...p.ocean.oceanNodes.map(n => n.base)
  ];
  for (const u of upstreams) {
    const url = new URL(u);
    assert.equal(url.protocol, 'https:', u);
    assert.equal(url.port, '', u);
    assert.equal(url.username + url.password + url.search + url.hash, '', u);
  }
  for (const n of [...p.probe.providerNodes, ...p.ocean.oceanNodes]) assert.equal(new URL(n.base).pathname, '/', `${n.id}: a node base has no path`);
});

test('allowlists: five Basic Functions v3 nodes (Circular first; accredited per the Gaia-X registry, Lab staging) and five Trust Anchor registries v2, unique ids', () => {
  const v = config.private.verify;
  assert.deepEqual(v.basicFunctions.map(n => [n.id, n.accredited]), [
    ['bf-circular-v3', true], ['bf-cloudcarib-v3', true], ['bf-ade-v3', true], ['bf-pfalzkom-v3', true], ['bf-lab-v3', false]
  ]);
  assert.deepEqual(v.trustAnchorRegistries.map(n => n.id), ['reg-lab-v2', 'reg-pfalzkom-v2', 'reg-circular-v2', 'reg-tsystems-v2', 'reg-deltadao-v2']);
  for (const n of [...v.trustAnchorRegistries, v.trustedIssuers]) assert.match(n.name, / v2$/, `${n.id}: registries are labelled v2`);
  for (const list of [v.basicFunctions, v.trustAnchorRegistries, config.private.probe.providerNodes, config.private.ocean.oceanNodes]) {
    assert.equal(new Set(list.map(n => n.id)).size, list.length);
  }
});

test('public parts: node ids and names only; the one URL is the Ocean portal the page opens in a new tab', () => {
  for (const name of ['verify', 'vat', 'mydid', 'probe']) assert.deepEqual(urlsIn(read(name).public), [], `${name}.json public`);
  assert.deepEqual(urlsIn(read('ocean').public), ['https://portal.empower-x.io']);
  const pub = config.private.probe.providerNodes.map(({ id, name }) => ({ id, name }));
  assert.deepEqual(config.public.probe.providerNodes, pub, 'public provider nodes mirror the private list');
  assert.equal(config.public.features.mydid, false, 'mydid stays off by default (D23)');
});

test('probe path patterns: anchored, compile, and refuse what they must', () => {
  for (const node of config.private.probe.providerNodes) {
    assert.ok(node.paths.length > 0);
    for (const re of node.paths) {
      assert.ok(re.startsWith('^') && re.endsWith('$'), re);
      assert.doesNotThrow(() => new RegExp(re));
    }
    const allowed = (path) => node.paths.some(re => new RegExp(re).test(path));
    assert.ok(allowed('/'));
    const did = `did:op:${'a'.repeat(64)}`;
    const init = `/api/services/initialize?documentId=${did}&serviceId=${'b'.repeat(64)}&consumerAddress=0x${'C'.repeat(40)}&fileIndex=0`;
    assert.ok(allowed(init));
    assert.ok(allowed(`/api/aquarius/assets/ddo/${did}`));
    // Only what the D24 test needs: nothing that returns dataset bytes or takes free-form queries.
    for (const bad of ['/admin', '/api/services/nonce/../x', '/api/services/nonce?userAddress=0xabc', '/api/services/download?documentId=x',
      `/api/services/download?documentId=${did}&serviceId=${'b'.repeat(64)}&consumerAddress=0x${'C'.repeat(40)}&fileIndex=0`,
      '/api/services/computeResult?jobId=x', `${init}&signature=0x12`, `${init}&x`, init.replace('fileIndex=0', 'fileIndex=a'),
      '/api/aquarius/assets/ddo/did:op:x', '/directCommand']) {
      assert.ok(!allowed(bad), bad);
    }
  }
});

test('the F3b upstreams are banned from the bundle by check-dist (I7)', () => {
  const bans = dynamicBans();
  const hosts = dynamicHostBans();
  for (const origin of ['https://basic-functions.lab.gaia-x.eu', 'https://registry.lab.gaia-x.eu', 'https://ec.europa.eu', 'https://api.vatcomply.com', 'https://mydid.info', 'https://node.empower-x.io', 'https://portal.empower-x.io']) {
    assert.ok(bans.includes(origin), origin);
    assert.ok(hosts.includes(new URL(origin).hostname), new URL(origin).hostname);
  }
});
