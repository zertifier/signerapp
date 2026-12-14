// Regression: Zertifier's published set 1 (signed outside the app, with ids like
// did:web:zertifier.com:credentials:1#legal-person) and the genuine compliance credential the
// deltaDAO Clearing House issued for it on 2026-12-14. The Clearing House lists each credential
// under the credential's own id, so the binding must not assume URL-shaped ids.
// Set 1 is in the legacy layout (https://zertifier.com/credentials/1/), which stays readable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkComplianceBinding, decodeJwt, locationFromDid } from '../src/services/credentialSet.js';

const dir = new URL('./fixtures/set1/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, dir), 'utf8').trim();
const credentials = Object.fromEntries(['legalPerson', 'termsAndConditions', 'legalRegistrationNumber', 'verifiablePresentation'].map(n => [n, read(`${n}.jwt`)]));
const compliance = decodeJwt(read('compliance.jwt'));
const clearingHouses = JSON.parse(fs.readFileSync(new URL('../endpoints.json', import.meta.url), 'utf8')).clearingHouses;
const location = locationFromDid('did:web:zertifier.com:credentials:1');
const now = new Date('2026-12-15T00:00:00Z');

test('set 1: the deltaDAO compliance credential binds to the published set', () => {
  assert.equal(location.legacy, true);
  assert.equal(location.complianceVcId, 'https://zertifier.com/credentials/1/compliance.jwt');
  const ch = checkComplianceBinding(compliance, { location, clearingHouses, credentials, now });
  assert.equal(ch.id, 'ch-deltadao-v2');
});

test('set 1: a changed legal person no longer matches the digest', () => {
  const [h, , s] = credentials.legalPerson.split('.');
  const p = decodeJwt(credentials.legalPerson).payload;
  const tampered = `${h}.${Buffer.from(JSON.stringify({ ...p, validUntil: '2027-01-01T00:00:00Z' })).toString('base64url')}.${s}`;
  assert.throws(() => checkComplianceBinding(compliance, { location, clearingHouses, credentials: { ...credentials, legalPerson: tampered }, now }), /digestSRI/);
});
