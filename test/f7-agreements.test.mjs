// F7: agreements pinning (D17 of docs/RESTORE-SPEC.md).
//
// The published docx is read from agreements/ and Josep's REGENAG-X text from `git show 186fe93`
// (b4290ec in the EMPOWER-X website repository). Without the docx (the Docker `signer` stage copies
// no agreements/, §0.3) the tests that need it are skipped with a diagnostic, and without git or
// that commit (a shallow clone) the REGENAG-X verbatim checks are reported as skipped, not passed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  readZip, extractDocx, buildPinned, serialize, regenagTermsFromGit, regenagTermsFromSource,
  sha256Hex, DEFAULT_DOCX, DEFAULT_OUT, REGENAG_NOTICE
} from '../scripts/pin-agreements.mjs';
import {
  fetchAndVerify, getAgreement, agreementText, isAgreementPath, AgreementError, AGREEMENT_CHANGED, AGREEMENT_SPACES,
  MAX_AGREEMENT_BYTES
} from '../src/services/agreements.js';
import { FORBIDDEN_IN_BUNDLE, dynamicBans, dynamicHostBans, namesHost } from '../scripts/check-dist.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLISHED_SHA256 = 'b9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72';
const DOCX_URL = '/agreements/Participation_Agreement_EMPOWER-X_EN.docx';

const HAVE_DOCX = fs.existsSync(DEFAULT_DOCX);
const NO_DOCX = !HAVE_DOCX && `needs the full repo: ${path.relative(path.join(HERE, '..'), DEFAULT_DOCX)} is missing`;
const docxBytes = HAVE_DOCX ? fs.readFileSync(DEFAULT_DOCX) : Buffer.alloc(0);
const GIT_REGENAG = regenagTermsFromGit();
const NO_GIT = GIT_REGENAG === null && 'git or commit 186fe93 unavailable: REGENAG-X verbatim check skipped';
const pinnedText = fs.readFileSync(DEFAULT_OUT, 'utf8');
const pinned = JSON.parse(pinnedText);

/** A fetch stub serving `body` with `status`, recording its calls. */
function fakeFetch(body, status = 200) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    return { status, ok: status >= 200 && status < 300, arrayBuffer: async () => new Uint8Array(body).buffer };
  };
  return { impl, calls };
}

/** A fetch returning a real WHATWG Response (streamed body, real headers), recording its calls. */
function responseFetch(makeResponse) {
  const calls = [];
  const impl = async (url, init) => { calls.push({ url, init }); return makeResponse(); };
  return { impl, calls };
}

test('the repo docx is the published agreement and the JSON pins it', { skip: NO_DOCX }, () => {
  assert.equal(sha256Hex(docxBytes), PUBLISHED_SHA256);
  const e = pinned.spaces['empower-x'];
  assert.equal(e.sha256, PUBLISHED_SHA256);
  assert.equal(e.url, DOCX_URL);
  assert.equal(e.published, true);
  assert.equal(e.bytes, docxBytes.length);
  assert.equal(e.title, 'Participation Agreement – EMPOWER-X Data Space');
  assert.ok(e.paragraphs.length > 50);
  assert.equal(e.paragraphStyles.length, e.paragraphs.length);
  assert.ok(e.paragraphs.includes('PARTICIPATION AGREEMENT TO THE EMPOWER-X DATA SPACE'));
  // List markers come from numbering.xml: decimal, lowerLetter and bullet lists, restarting per list.
  assert.ok(e.paragraphs.some(p => p.startsWith('1. EMPOWER-X is a sectoral data space')));
  assert.ok(e.paragraphs.some(p => p.startsWith('a) the specific rules of EMPOWER-X')));
  assert.ok(e.paragraphs.includes('1. Negotiation between the parties for 30 days.'));
  assert.ok(e.paragraphs.includes('• Email: [ ]'));
  // His inline "LEGAL SUITE V2.0" EMPOWER-X text is not what is pinned (J4).
  assert.ok(!e.paragraphs.some(p => p.includes('ADHESION CONTRACT FOR THE EMPOWER-X DATA SPACE')));
});

test('the committed JSON is what the script produces now (no drift)', { skip: NO_DOCX }, (t) => {
  // Without git the REGENAG-X text comes from the JSON itself: only the EMPOWER-X part is then
  // checked for drift, and the REGENAG-X verbatim check below is skipped (not passed).
  if (NO_GIT) t.diagnostic(`${NO_GIT}; REGENAG-X text taken from the JSON, only EMPOWER-X checked for drift`);
  const doc = buildPinned({
    docxBytes,
    docxName: path.basename(DEFAULT_DOCX),
    regenagText: GIT_REGENAG ?? pinned.spaces['regenag-x'].text
  });
  assert.equal(serialize(doc), pinnedText);
});

test('the --check mode of the script passes on the committed JSON', { skip: NO_DOCX }, () => {
  const out = execFileSync(process.execPath, [path.join(HERE, '../scripts/pin-agreements.mjs'), '--check'], { encoding: 'utf8' });
  assert.match(out, /is up to date/);
});

test('REGENAG-X is his b4 text verbatim, unpublished, hashed over the exact UTF-8 text', (t) => {
  const r = pinned.spaces['regenag-x'];
  assert.equal(r.published, false);
  assert.equal(r.url, null);
  assert.equal(r.notice, REGENAG_NOTICE);
  assert.equal(r.sha256, sha256Hex(Buffer.from(r.text, 'utf8')));
  assert.equal(r.paragraphs.join('\n\n'), r.text);
  assert.ok(r.text.startsWith('ADHESION CONTRACT FOR THE REGENAG-X DATA SPACE\n\nBETWEEN:'));
  assert.ok(r.text.includes('1.\tREGENAG-X is a sector-specific data space demonstrator'), 'tabs kept verbatim');
  if (NO_GIT) return t.skip(NO_GIT);
  assert.equal(r.text, GIT_REGENAG);
});

test('regenagTermsFromSource refuses template literals it cannot copy verbatim', () => {
  const src = (terms) => `export const DATA_SPACES = [{ id: 'regenag-x', terms: \`${terms}\` }];`;
  assert.equal(regenagTermsFromSource(src('A\n\tB')), 'A\n\tB');
  assert.throws(() => regenagTermsFromSource(src('A ${x}')), /escapes/);
  assert.throws(() => regenagTermsFromSource(src('A \\n')), /escapes/);
  assert.throws(() => regenagTermsFromSource("id: 'empower-x'"), /not found/);
});

test('fetchAndVerify(empower-x) fetches same-origin and accepts the published bytes', { skip: NO_DOCX }, async () => {
  const { impl, calls } = fakeFetch(docxBytes);
  const r = await fetchAndVerify('empower-x', { fetchImpl: impl });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, DOCX_URL);
  // D17/I5: a plain GET, same-origin credentials only, never cached, and a redirect is an error
  // (the real fetch then rejects instead of following it to another path or host).
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(r.space, 'empower-x');
  assert.equal(r.sha256, PUBLISHED_SHA256);
  assert.equal(r.published, true);
  assert.equal(r.url, DOCX_URL);
  assert.ok(r.title && Array.isArray(r.paragraphs) && r.paragraphs.length);
  assert.ok(!Number.isNaN(Date.parse(r.verifiedAt)));
  // Case-insensitive space id (his DATA_SPACES ids are lowercase; the sidebar shows upper case).
  assert.equal((await fetchAndVerify('EMPOWER-X', { fetchImpl: fakeFetch(docxBytes).impl })).space, 'empower-x');
  // The same through a real Response (streamed body, Content-Length header).
  const real = responseFetch(() => new Response(docxBytes, { status: 200, headers: { 'content-length': String(docxBytes.length) } }));
  assert.equal((await fetchAndVerify('empower-x', { fetchImpl: real.impl })).sha256, PUBLISHED_SHA256);
});

test('isAgreementPath accepts one file under /agreements/ and nothing else', () => {
  assert.equal(isAgreementPath(DOCX_URL), true);
  assert.equal(isAgreementPath(pinned.spaces['empower-x'].url), true);
  for (const url of [
    `https://empower-x.io${DOCX_URL}`, `http://localhost${DOCX_URL}`, `//evil.example${DOCX_URL}`, '//agreements/x.docx',
    '/agreements/../x', '/agreements/..', '/agreements/.', '/agreements/.hidden', '/agreements/', '/agreements',
    '/agreements/a/b.docx', '/agreements/%2e%2e/x', '/agreements/a.docx?x=1', '/agreements/a.docx#x',
    '/agreements\\a.docx', '/signerapp/api/config', '/signerapp/agreements/a.docx', 'agreements/a.docx',
    ` ${DOCX_URL}`, `${DOCX_URL}\n`, '', null, undefined, 42, { toString: () => DOCX_URL }
  ]) {
    assert.equal(isAgreementPath(url), false, `accepted ${JSON.stringify(String(url))}`);
  }
});

test('fetchAndVerify refuses a body over 4 MiB without buffering it', { skip: NO_DOCX }, async () => {
  const over = MAX_AGREEMENT_BYTES + 1;
  // No headers/stream (stub): the size check after the read.
  await assert.rejects(fetchAndVerify('empower-x', { fetchImpl: fakeFetch(Buffer.alloc(over)).impl }),
    (err) => err instanceof AgreementError && err.code === 'changed' && err.message === AGREEMENT_CHANGED);
  // A declared Content-Length over the cap: refused before the body is read.
  let read = false;
  const declared = async () => ({
    status: 200,
    headers: new Headers({ 'content-length': String(over) }),
    body: { getReader() { read = true; throw new Error('body read'); } },
    arrayBuffer: async () => { read = true; throw new Error('body read'); }
  });
  await assert.rejects(fetchAndVerify('empower-x', { fetchImpl: declared }), { code: 'changed', message: AGREEMENT_CHANGED });
  assert.equal(read, false);
  // No Content-Length, endless stream: cancelled once past the cap, not read to the end.
  let pulled = 0;
  let cancelled = false;
  const CHUNK = 64 * 1024;
  const endless = () => new Response(new ReadableStream({
    pull(c) { pulled += CHUNK; c.enqueue(new Uint8Array(CHUNK)); },
    cancel() { cancelled = true; }
  }, { highWaterMark: 0 }), { status: 200 });
  await assert.rejects(fetchAndVerify('empower-x', { fetchImpl: responseFetch(endless).impl }), { code: 'changed', message: AGREEMENT_CHANGED });
  assert.ok(cancelled, 'stream cancelled');
  assert.ok(pulled <= MAX_AGREEMENT_BYTES + 2 * CHUNK, `pulled ${pulled} bytes`);
  // Exactly the cap is read (and then fails only on the hash).
  const atCap = () => new Response(new Uint8Array(MAX_AGREEMENT_BYTES), { status: 200 });
  await assert.rejects(fetchAndVerify('empower-x', { fetchImpl: responseFetch(atCap).impl }), { code: 'changed' });
});

test('fetchAndVerify refuses tampered bytes: "agreement changed: cannot sign"', { skip: NO_DOCX }, async () => {
  const tampered = Buffer.from(docxBytes);
  tampered[tampered.length >> 1] ^= 0x01;
  await assert.rejects(fetchAndVerify('empower-x', { fetchImpl: fakeFetch(tampered).impl }),
    (err) => err instanceof AgreementError && err.code === 'changed' && err.message === AGREEMENT_CHANGED);
  // A truncated file, an HTML fallback page and an empty body are changes too.
  for (const body of [docxBytes.subarray(0, 100), Buffer.from('<!doctype html><html></html>'), Buffer.alloc(0)]) {
    await assert.rejects(fetchAndVerify('empower-x', { fetchImpl: fakeFetch(body).impl }), { message: AGREEMENT_CHANGED });
  }
});

test('fetchAndVerify reports an unavailable agreement and never signs-off on it', { skip: NO_DOCX }, async () => {
  await assert.rejects(fetchAndVerify('empower-x', { fetchImpl: fakeFetch(docxBytes, 404).impl }),
    (err) => err.code === 'unavailable' && /HTTP 404/.test(err.message));
  await assert.rejects(fetchAndVerify('empower-x', { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }),
    (err) => err.code === 'unavailable' && /Failed to fetch/.test(err.message));
  // A redirect is not followed: with redirect:'error' (asserted above) the real fetch rejects, which
  // is 'unavailable'; a 3xx that still reached us (opaque or a stub) is not 200 either.
  await assert.rejects(fetchAndVerify('empower-x', { fetchImpl: async () => { throw new TypeError('fetch failed: redirect mode is set to error'); } }),
    (err) => err.code === 'unavailable' && /redirect/.test(err.message));
  await assert.rejects(fetchAndVerify('empower-x', { fetchImpl: fakeFetch(docxBytes, 302).impl }), { code: 'unavailable' });
  // A stream that fails mid-read is unavailable, not a signable agreement.
  const broken = () => new Response(new ReadableStream({ pull(c) { c.error(new Error('connection reset')); } }), { status: 200 });
  await assert.rejects(fetchAndVerify('empower-x', { fetchImpl: responseFetch(broken).impl }),
    (err) => err.code === 'unavailable' && /connection reset/.test(err.message));
});

test('fetchAndVerify(regenag-x) fetches nothing and returns the unpublished text', async () => {
  const { impl, calls } = fakeFetch(Buffer.alloc(0));
  const r = await fetchAndVerify('regenag-x', { fetchImpl: impl });
  assert.equal(calls.length, 0);
  assert.equal(r.published, false);
  assert.equal(r.url, null);
  assert.equal(r.sha256, pinned.spaces['regenag-x'].sha256);
  assert.equal(agreementText(r), pinned.spaces['regenag-x'].text);
});

test('unknown spaces are refused', async () => {
  for (const s of ['', 'gaia-x', '__proto__', 'constructor', null, undefined]) {
    assert.equal(getAgreement(s), null);
    await assert.rejects(fetchAndVerify(s, { fetchImpl: fakeFetch(docxBytes).impl }), { code: 'unknown-space' });
  }
  assert.deepEqual([...AGREEMENT_SPACES].sort(), ['empower-x', 'regenag-x']);
});

test('getAgreement returns copies: the pinned data cannot be changed by a caller', { skip: NO_DOCX }, async () => {
  const a = getAgreement('empower-x');
  a.sha256 = sha256Hex(Buffer.from('other'));
  a.paragraphs.push('injected');
  const b = getAgreement('empower-x');
  assert.equal(b.sha256, PUBLISHED_SHA256);
  assert.ok(!b.paragraphs.includes('injected'));
  await fetchAndVerify('empower-x', { fetchImpl: fakeFetch(docxBytes).impl });
});

test('readZip refuses a corrupted entry (CRC) and a non-ZIP', { skip: NO_DOCX }, () => {
  assert.ok(readZip(docxBytes).has('word/document.xml'));
  assert.throws(() => readZip(Buffer.from('not a zip')), /end of central directory/);
  // Build a stored (method 0) one-entry ZIP, then flip a data byte.
  const name = Buffer.from('word/document.xml');
  const data = Buffer.from('<w:document><w:body><w:p><w:r><w:t>Hi &amp; bye</w:t></w:r></w:p></w:body></w:document>');
  const crc = zlib.crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6);
  cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(data.length, 24);
  cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(0, 42);
  const cdOffset = local.length + name.length + data.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length + name.length, 12); eocd.writeUInt32LE(cdOffset, 16);
  const zip = Buffer.concat([local, name, data, cd, name, eocd]);
  assert.deepEqual(extractDocx(zip).paragraphs, ['Hi & bye']);
  const bad = Buffer.from(zip);
  bad[local.length + name.length + 5] ^= 0x20;
  assert.throws(() => readZip(bad), /CRC mismatch/);
});

test('the pinned JSON can be bundled: no string check-dist bans', () => {
  for (const s of FORBIDDEN_IN_BUNDLE) assert.ok(!pinnedText.includes(s), `contains "${s}"`);
  for (const s of dynamicBans()) assert.ok(!pinnedText.includes(s), `contains server-only "${s}"`);
  for (const h of dynamicHostBans()) assert.ok(!namesHost(pinnedText, h), `names server-only host "${h}"`);
  assert.ok(!/PRIVATE KEY/.test(pinnedText));
});
