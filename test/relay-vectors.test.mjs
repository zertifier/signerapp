// Shared relay vectors (docs/RESTORE-SPEC.md §4.7, §8.1): every case of
// test/fixtures/relay-vectors/*.json is sent to the dev mirror (dev/signerapp-api.mjs) and to the
// PHP endpoints (served by `php -S` over a copy assembled by test/php/run.php --assemble, with
// nginx.conf's exact routes), and both must answer the same way. Owner: INT-A; the vector files
// belong to F3a/F3b/F3c (one per endpoint) and to INT-A (int-routes.json).
//
// A vector file: { "cases": [ { "name", "method", "path" (with query), "headers"?, "body"? (string,
//   or an object sent as JSON), "expect": { "status", "jsonKeys"? (exact top-level keys),
//   "json"? (these fields, deep-equal), "headers"? (lowercase name → value) } } ] }
// Cases must not reach an upstream: the dev mirror's upstream fetch fails the test if called, and
// the PHP copy runs without SIGNERAPP_TEST_PRIVATE_UPSTREAMS.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createSignerappApi } from '../dev/signerapp-api.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VECTORS = path.join(HERE, 'fixtures', 'relay-vectors');
const files = fs.existsSync(VECTORS) ? fs.readdirSync(VECTORS).filter(f => f.endsWith('.json')).sort() : [];
const hasPhp = (() => {
  try {
    execFileSync('php', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

let tmp, php, phpBase, dev, devBase;
const upstreamCalls = [];

const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

before(async () => {
  const endpoints = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'endpoints.json'), 'utf8'));
  const mw = createSignerappApi({
    endpoints,
    fetch: async (req) => { upstreamCalls.push(req.url); throw new Error(`vector reached an upstream: ${req.url}`); }
  });
  dev = http.createServer((req, res) => mw(req, res, () => { res.statusCode = 418; res.end(); }));
  await new Promise(resolve => dev.listen(0, '127.0.0.1', resolve));
  devBase = `http://127.0.0.1:${dev.address().port}`;

  if (!hasPhp) return;
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'signerapp-vectors-'));
  execFileSync('php', [path.join(HERE, 'php', 'run.php'), '--assemble', tmp]);
  const port = await freePort();
  const env = { ...process.env, TMPDIR: path.join(tmp, 'tmp') };
  delete env.SIGNERAPP_TEST_PRIVATE_UPSTREAMS;
  delete env.UPLOADER_API_KEY; // publish-uploader stays off, as in the default configuration
  php = spawn('php', ['-S', `127.0.0.1:${port}`, path.join(tmp, 'router.php')], { cwd: tmp, env, stdio: 'ignore' });
  phpBase = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(`${phpBase}/signerapp/api/other`);
      break;
    } catch {
      await new Promise(r => setTimeout(r, 100));
    }
  }
});

after(() => {
  dev?.close();
  php?.kill();
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

async function send(base, c) {
  const headers = { ...(c.headers || {}) };
  let body;
  if (c.body !== undefined) {
    body = typeof c.body === 'string' ? c.body : JSON.stringify(c.body);
    if (typeof c.body !== 'string' && !Object.keys(headers).some(h => h.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(base + c.path, { method: c.method, headers, body });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON: checked below when the case expects JSON
  }
  return { status: res.status, headers: res.headers, text, json };
}

function check(where, r, expect) {
  assert.equal(r.status, expect.status, `${where}: status (${r.text.slice(0, 200)})`);
  if (expect.jsonKeys) {
    assert.ok(r.json && typeof r.json === 'object', `${where}: JSON body`);
    assert.deepEqual(Object.keys(r.json).sort(), [...expect.jsonKeys].sort(), `${where}: keys`);
  }
  if (expect.json) {
    for (const [k, v] of Object.entries(expect.json)) assert.deepEqual(r.json?.[k], v, `${where}: ${k}`);
  }
  for (const [k, v] of Object.entries(expect.headers || {})) assert.equal(r.headers.get(k), v, `${where}: header ${k}`);
}

test('there are vector files', () => {
  assert.ok(files.length > 0, 'test/fixtures/relay-vectors/*.json');
});

for (const file of files) {
  const { cases = [] } = JSON.parse(fs.readFileSync(path.join(VECTORS, file), 'utf8'));
  for (const c of cases) {
    test(`${file}: ${c.name}`, async (t) => {
      const fromDev = await send(devBase, c);
      check('dev mirror', fromDev, c.expect);
      if (!hasPhp) {
        t.diagnostic('php not installed: PHP side skipped');
        return;
      }
      const fromPhp = await send(phpBase, c);
      check('PHP', fromPhp, c.expect);
      assert.deepEqual(upstreamCalls, [], 'no upstream request');
    });
  }
}
