// Compares the app's output with resign.mjs, the verified script that produced Zertifier's set 1.
// Needs that script and its unsigned input folder, which are not part of this repo:
//   RESIGN_DIR=/path/to/credentials-1-unsigned npm test
// resign.mjs itself fetches deltaDAO's public did.json to check the notary credential.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { generateDidDocument } from '../src/services/crypto.js';
import { credentialSetLocation, credentialSetFiles, decodeJwt, signCredentialSet, verifyNotaryCredential } from '../src/services/credentialSet.js';
import { FIXTURES, fixture, makeThrowawayCert } from './helpers.mjs';

const RESIGN_DIR = process.env.RESIGN_DIR;
const skip = !RESIGN_DIR || !fs.existsSync(path.join(RESIGN_DIR || '', 'resign.mjs'))
  ? 'set RESIGN_DIR to the credentials-1-unsigned folder that holds resign.mjs'
  : false;

test('same credentials as resign.mjs for the same key, certificate and notary credential', { skip }, async () => {
  const location = credentialSetLocation('zertifier.com', 1);
  const cert = makeThrowawayCert({ curve: 'P-384' });
  after(() => cert.cleanup());

  // resign.mjs refuses a key that does not match did.json, so give it the did.json the app builds.
  const didDocument = generateDidDocument(location.did, null, cert.certPem);
  const didFile = path.join(cert.dir, 'did.json');
  fs.writeFileSync(didFile, JSON.stringify(didDocument, null, 2));
  const outDir = path.join(cert.dir, 'out');
  const notaryFile = path.join(FIXTURES, 'notary-vatid-set1.jwt');
  execFileSync(process.execPath, [
    path.join(RESIGN_DIR, 'resign.mjs'),
    '--key', cert.keyFile, '--vatid', notaryFile, '--did-json', didFile, '--in', RESIGN_DIR, '--out', outDir
  ], { stdio: 'pipe' });
  const ref = (name) => decodeJwt(fs.readFileSync(path.join(outDir, `${name}.jwt`), 'utf8'));

  const notaryDidDoc = JSON.parse(fixture('deltadao-notary-did.json'));
  const notary = await verifyNotaryCredential(fixture('notary-vatid-set1.jwt'), {
    notaryDid: 'did:web:www.delta-dao.com:notary:v2',
    vcId: location.notaryVcId,
    subjectId: location.notarySubjectId,
    type: 'vat-id',
    value: 'ESB05303755'
  }, { resolveDidDocument: async () => notaryDidDoc, now: new Date('2026-12-11T12:00:00Z') });
  const app = await signCredentialSet({
    location, privateKeyPem: cert.keyPem, certPem: cert.certPem,
    orgName: 'ZERTIFIER SL', countryCode: 'ES', notary, months: 6
  });

  // Known, intended differences, normalised before comparing:
  // 1. Ids: resign.mjs keeps the DID-fragment ids of its input (#legal-person, ...); the app uses the
  //    file URLs (.../legalPerson.jwt and #cs), like the set a Clearing House accepted on 2026-11-30.
  // 2. validFrom: the app backdates it 2 minutes (clock skew); resign.mjs uses "now".
  // 3. Dates: the app drops milliseconds (rounding validUntil down, so it never exceeds a limit).
  const ids = {
    [`${location.did}#legal-person`]: `${location.baseUrl}legalPerson.jwt`,
    [`${location.did}#legal-person-cs`]: `${location.baseUrl}legalPerson.jwt#cs`,
    [`${location.did}#terms-and-conditions`]: `${location.baseUrl}termsAndConditions.jwt`,
    [`${location.did}#terms-and-conditions-cs`]: `${location.baseUrl}termsAndConditions.jwt#cs`
  };
  const normalise = (payload) => {
    const copy = JSON.parse(JSON.stringify(payload));
    copy.validFrom = copy.validUntil = '<date>';
    if (copy.id) copy.id = ids[copy.id] || copy.id;
    if (copy.credentialSubject?.id) copy.credentialSubject.id = ids[copy.credentialSubject.id] || copy.credentialSubject.id;
    for (const vc of copy.verifiableCredential || []) {
      const jwt = vc.id.replace('data:application/vc+jwt,', '');
      vc.id = jwt === notary.jwt ? 'notary JWT, unchanged' : `JWT issued by ${decodeJwt(jwt).payload.issuer}`;
    }
    return copy;
  };

  for (const name of ['legalPerson', 'termsAndConditions', 'verifiablePresentation']) {
    const mine = decodeJwt(app[name].jwt);
    const theirs = ref(name);
    assert.deepEqual(mine.header, theirs.header, `${name} header`);
    assert.deepEqual(normalise(mine.payload), normalise(theirs.payload), `${name} payload`);
    assert.equal(mine.payload.validUntil, theirs.payload.validUntil.replace(/\.\d{3}Z$/, 'Z'), `${name} validUntil`);
    const skew = Date.parse(theirs.payload.validFrom) - Date.parse(mine.payload.validFrom);
    assert.ok(skew >= 119_000 && skew < 180_000, `${name} validFrom is ${skew} ms before resign.mjs's`);
  }
  assert.equal(fs.readFileSync(path.join(outDir, 'legalRegistrationNumber.jwt'), 'utf8'), notary.jwt);

  // 4. The .json copies: resign.mjs adds a "_jwt" helper object; the app writes the payload only.
  const files = credentialSetFiles({
    did: location.did, didDocument: app.didDocument, certPem: app.certPem,
    jwts: Object.fromEntries(['legalPerson', 'termsAndConditions', 'legalRegistrationNumber', 'verifiablePresentation'].map(n => [n, app[n].jwt]))
  });
  for (const name of ['legalPerson', 'termsAndConditions', 'legalRegistrationNumber', 'verifiablePresentation']) {
    const { _jwt, ...theirs } = JSON.parse(fs.readFileSync(path.join(outDir, `${name}.json`), 'utf8'));
    assert.ok(_jwt, `resign.mjs's ${name}.json has _jwt`);
    const mine = JSON.parse(files.find(f => f.name === `${name}.json`).content);
    assert.deepEqual(Object.keys(mine).sort(), Object.keys(theirs).sort(), `${name}.json keys`);
  }
});
