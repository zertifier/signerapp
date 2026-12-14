// N-M3 (§8.2, parity C4, D23): a DID returned by mydid whose did.json key differs from the loaded
// certificate's is shown as "not matching" and is not saved; only a matching one is shown as the
// alternative DID. The match step is src/api/mydid.js matchMydidDid(), used by
// CertificateManagementView's handleCreateMydid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { matchMydidDid } from '../src/api/mydid.js';
import { samePublicKey } from '../src/services/crypto.js';

const jwkOf = () => {
  const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return publicKey.export({ format: 'jwk' });
};
const CERT = jwkOf();
const OTHER = jwkOf();
const DID = 'did:web:mydid.example:abc';
const docWith = (...jwks) => ({ id: DID, verificationMethod: jwks.map((publicKeyJwk, i) => ({ id: `${DID}#k${i}`, type: 'JsonWebKey2020', controller: DID, publicKeyJwk })) });

test('N-M3: did.json key ≠ certificate key → "mismatch"; same key → "match"; unreadable → "unchecked"', async () => {
  const resolved = [];
  const resolveWith = (doc) => async (did) => { resolved.push(did); return doc; };

  const mismatch = await matchMydidDid(DID, CERT, { resolveDidDocument: resolveWith(docWith(OTHER)), samePublicKey });
  assert.deepEqual(mismatch, { match: 'mismatch', detail: "Its did.json does not carry this certificate's public key." });
  assert.deepEqual(resolved, [DID]);

  const match = await matchMydidDid(DID, CERT, { resolveDidDocument: resolveWith(docWith(OTHER, { ...CERT })), samePublicKey });
  assert.equal(match.match, 'match');

  assert.equal((await matchMydidDid(DID, CERT, { resolveDidDocument: resolveWith({}), samePublicKey })).match, 'mismatch');
  const unreadable = await matchMydidDid(DID, CERT, { resolveDidDocument: async () => { throw new Error('HTTP 404'); }, samePublicKey });
  assert.deepEqual(unreadable, { match: 'unchecked', detail: 'Its did.json could not be checked (HTTP 404).' });
  // Not a did:web, or no certificate key: nothing is resolved, never a match.
  resolved.length = 0;
  assert.equal((await matchMydidDid('did:key:z6Mk', CERT, { resolveDidDocument: resolveWith(docWith(CERT)), samePublicKey })).match, 'unchecked');
  assert.equal((await matchMydidDid(DID, null, { resolveDidDocument: resolveWith(docWith(CERT)), samePublicKey })).match, 'unchecked');
  assert.deepEqual(resolved, []);
});

test('N-M3: the card labels a non-matching DID "not matching this certificate, not used" and saves nothing', () => {
  const src = fs.readFileSync(new URL('../src/components/CertificateManagementView.jsx', import.meta.url), 'utf8');
  assert.match(src, /mydidResult\.result\.match === 'match' \? 'Alternative DID \(not usable for Gaia-X signing\):' : 'DID returned \(not matching this certificate, not used\):'/);
  const start = src.indexOf('const handleCreateMydid');
  const body = src.slice(start, src.indexOf('\n  };', start));
  assert.match(body, /matchMydidDid\(answer\.did, x509Cert\?\.publicKeyJwk \?\? null, \{ resolveDidDocument, samePublicKey \}\)/);
  // The answer goes only into the card's own state: no slice setter, no persistence, no storage.
  const calls = [...body.matchAll(/\b(set[A-Z]\w*|handle\w+|persist\w*|save\w*|localStorage|sessionStorage)\s*[.(]/g)].map(m => m[1]);
  assert.deepEqual([...new Set(calls)], ['setMydid']);
});
