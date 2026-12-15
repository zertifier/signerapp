// OD2 (docs/RESTORE-SPEC.md, 2026-12-15): a Gaia-X Danube credential set lives at
//   https://<domain>/.well-known/danube/<org>/<sub>/  with DID did:web:<domain>:.well-known:danube:<org>:<sub>
// (Josep's layout with docs/ replaced by .well-known/). The model layer only: crypto.js and
// credentialSet.js. No network, no keys.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDidWeb,
  extractOrgSlugFromDomain,
  normalizeCredentialSub,
  credentialSubIndex,
  CREDENTIAL_SUB_MAX_INDEX,
  parseCredentialsDid,
  isCredentialsDid,
  parseLegacyCredentialsDid,
  didWebToDocumentUrl,
  didWebToBaseUrl
} from '../src/services/crypto.js';
import {
  credentialSetLocation,
  legacyCredentialSetLocation,
  locationFromDid,
  locationFromBaseUrl,
  credentialFileUrl
} from '../src/services/credentialSet.js';

test('the exact example: zertifier.com, main', () => {
  const loc = credentialSetLocation('zertifier.com', 'main');
  assert.equal(loc.did, 'did:web:zertifier.com:.well-known:danube:zertifier:main');
  assert.equal(loc.kid, 'did:web:zertifier.com:.well-known:danube:zertifier:main#X509-JWK');
  assert.equal(loc.baseUrl, 'https://zertifier.com/.well-known/danube/zertifier/main/');
  assert.equal(loc.didJsonUrl, 'https://zertifier.com/.well-known/danube/zertifier/main/did.json');
  assert.equal(loc.notaryVcId, 'https://zertifier.com/.well-known/danube/zertifier/main/legalRegistrationNumber.jwt');
  assert.equal(loc.notarySubjectId, 'https://zertifier.com/.well-known/danube/zertifier/main/legalRegistrationNumber.jwt#cs');
  assert.equal(loc.presentationUrl, 'https://zertifier.com/.well-known/danube/zertifier/main/verifiablePresentation.jwt');
  assert.equal(loc.complianceVcId, 'https://zertifier.com/.well-known/danube/zertifier/main/compliance.jwt');
  assert.deepEqual([loc.domain, loc.org, loc.sub, loc.legacy], ['zertifier.com', 'zertifier', 'main', false]);
  // did:web resolution (':' -> '/', then '/did.json') lands on the set's did.json.
  assert.equal(didWebToDocumentUrl(loc.did), loc.didJsonUrl);
  assert.equal(didWebToBaseUrl(loc.did), loc.baseUrl);
  // The default folder is main.
  assert.deepEqual(credentialSetLocation('zertifier.com'), loc);
});

test('<org> is derived from the domain (Josep\'s extractOrgSlugFromDomain)', () => {
  const cases = {
    'zertifier.com': 'zertifier',
    'empower-x.io': 'empower-x',
    'www.empower-x.io': 'empower-x',
    'WWW.Zertifier.COM': 'zertifier',
    'api.sub.example.org': 'example',
    'https://zertifier.com/path': 'zertifier',
    localhost: 'localhost',
    '': 'org',
    '...': 'org'
  };
  for (const [domain, org] of Object.entries(cases)) assert.equal(extractOrgSlugFromDomain(domain), org, domain);
  assert.equal(buildDidWeb('www.empower-x.io', '2'), 'did:web:www.empower-x.io:.well-known:danube:empower-x:2');
  assert.equal(credentialSetLocation('empower-x.io').baseUrl, 'https://empower-x.io/.well-known/danube/empower-x/main/');
});

test('<sub>: main (0), 1..100, or a custom name [a-z0-9_-]{1,32}; anything else is refused', () => {
  for (const [given, sub] of [
    [undefined, 'main'], [null, 'main'], [0, 'main'], ['0', 'main'], ['main', 'main'], ['MAIN', 'main'], [' 7 ', '7'],
    ['1', '1'], [1, '1'], ['100', '100'], ['101', '101'], ['Lab_2-b', 'lab_2-b'], ['x'.repeat(32), 'x'.repeat(32)]
  ]) {
    assert.equal(normalizeCredentialSub(given), sub, String(given));
  }
  for (const bad of ['', '   ', '.', '..', '/', 'a/b', '../main', 'a.b', 'a b', 'x'.repeat(33), 'ñ', '%2e', {}, [], true]) {
    assert.equal(normalizeCredentialSub(bad), '', JSON.stringify(bad));
    assert.equal(buildDidWeb('zertifier.com', bad), '', JSON.stringify(bad));
    assert.throws(() => credentialSetLocation('zertifier.com', bad), /Credential folder refused/, JSON.stringify(bad));
  }
  // The selector's numbering: main is #0, #1..#100 are numbers, the rest are custom names.
  assert.equal(CREDENTIAL_SUB_MAX_INDEX, 100);
  assert.deepEqual(['main', '0', '1', '100', '101', '007', 'lab', ''].map(credentialSubIndex), [0, 0, 1, 100, null, null, null, null]);
  assert.equal(buildDidWeb('zertifier.com', '101'), 'did:web:zertifier.com:.well-known:danube:zertifier:101');
  assert.equal(buildDidWeb('zertifier.com', 0), 'did:web:zertifier.com:.well-known:danube:zertifier:main');
});

test('round trip: domain and sub -> DID -> location -> base URL -> location', () => {
  for (const domain of ['zertifier.com', 'www.empower-x.io', 'a.b.example.co.uk']) {
    for (const sub of ['main', '1', '42', '100', '101', 'custom_name-1']) {
      const did = buildDidWeb(domain, sub);
      const parsed = parseCredentialsDid(did);
      assert.deepEqual(parsed, { domain, org: extractOrgSlugFromDomain(domain), sub }, did);
      assert.ok(isCredentialsDid(did));
      assert.equal(parseLegacyCredentialsDid(did), null);
      const loc = locationFromDid(did);
      assert.deepEqual(loc, credentialSetLocation(domain, sub));
      assert.equal(loc.baseUrl, `https://${domain}/.well-known/danube/${parsed.org}/${sub}/`);
      assert.deepEqual(locationFromBaseUrl(loc.baseUrl), loc);
      assert.equal(didWebToDocumentUrl(did), loc.didJsonUrl);
    }
  }
});

test('parseCredentialsDid accepts exactly the canonical shape', () => {
  for (const did of [
    'did:web:zertifier.com', // the withdrawn one-set-per-domain DID
    'did:web:zertifier.com:.well-known',
    'did:web:zertifier.com:.well-known:danube:zertifier',
    'did:web:zertifier.com:.well-known:danube:zertifier:main:extra',
    'did:web:zertifier.com:.well-known:danube:other:main', // org not derived from the domain
    'did:web:zertifier.com:.well-known:danube:zertifier:0', // not normalised
    'did:web:zertifier.com:.well-known:danube:zertifier:MAIN',
    'did:web:zertifier.com:.well-known:danube:zertifier:..',
    'did:web:zertifier.com:.well-known:danube:zertifier:a%2Fb',
    'did:web:zertifier.com:.well-known:danube:zertifier:' + 'x'.repeat(33),
    'did:web:Zertifier.com:.well-known:danube:zertifier:main',
    'did:web:zertifier.com%3A8443:.well-known:danube:zertifier:main',
    'did:web:zertifier.com:docs:danube:zertifier:main', // Josep's docs/ path
    'did:web:zertifier.com:well-known:danube:zertifier:main',
    'did:web:zertifier.com:credentials:1',
    ' did:web:zertifier.com:.well-known:danube:zertifier:main',
    null, undefined, 42, ''
  ]) {
    assert.equal(parseCredentialsDid(did), null, String(did));
    assert.equal(isCredentialsDid(did), false, String(did));
  }
  assert.throws(() => locationFromDid('did:web:zertifier.com'), /Not a credential set DID/);
});

test('didWebToDocumentUrl keeps the .well-known segment and refuses traversal', () => {
  assert.equal(didWebToDocumentUrl('did:web:zertifier.com:.well-known:danube:zertifier:7'), 'https://zertifier.com/.well-known/danube/zertifier/7/did.json');
  // Unchanged for the DIDs the app resolves besides its own.
  assert.equal(didWebToDocumentUrl('did:web:zertifier.com:credentials:1'), 'https://zertifier.com/credentials/1/did.json');
  assert.equal(didWebToDocumentUrl('did:web:www.delta-dao.com:notary:v2'), 'https://www.delta-dao.com/notary/v2/did.json');
  assert.equal(didWebToDocumentUrl('did:web:compliance.example'), 'https://compliance.example/.well-known/did.json');
  assert.equal(didWebToDocumentUrl('did:web:localhost%3A8443:x'), 'https://localhost:8443/x/did.json');
  for (const did of [
    'did:web:zertifier.com:..:x', 'did:web:zertifier.com:.:x', 'did:web:zertifier.com::x', 'did:web:zertifier.com:x:',
    'did:web:zertifier.com:%2e%2e:x', 'did:web:zertifier.com:a%2Fb', 'did:web:zertifier.com:a%5Cb', 'did:web:zertifier.com:a%3Fb',
    'did:web:zertifier.com:a%23b', 'did:web:zertifier.com:a%20b', 'did:web:zertifier.com:a%00b', 'did:web:zertifier.com:%E0%A4%A',
    'did:web:zertifier.com%2Fevil.example:x', 'did:web:evil.example%40zertifier.com', 'did:web:', 'did:web:..', 'did:key:z6Mk', ''
  ]) {
    assert.equal(didWebToDocumentUrl(did), '', did);
  }
  assert.throws(() => didWebToBaseUrl('did:web:zertifier.com:..:x'), /Not a did:web/);
});

test('locationFromBaseUrl: the set folder of the domain\'s own <org>, or a legacy folder; nothing else', () => {
  assert.equal(locationFromBaseUrl('https://zertifier.com/.well-known/danube/zertifier/12').sub, '12');
  assert.equal(locationFromBaseUrl('https://zertifier.com/credentials/1/').legacy, true);
  for (const [url, why] of [
    ['https://zertifier.com/.well-known/danube/empower-x/main/', /folder of zertifier\.com is danube\/zertifier\//],
    ['https://zertifier.com/.well-known/danube/zertifier/0/', /not a credential folder/],
    ['https://zertifier.com/.well-known/danube/zertifier/MAIN/', /not a credential folder/],
    ['https://zertifier.com/.well-known/danube/zertifier/../', /not a credential folder/],
    ['https://Zertifier.com/.well-known/danube/zertifier/main/', /lower-case DNS name/],
    ['https://zertifier.com:8443/.well-known/danube/zertifier/main/', /lower-case DNS name/],
    ['https://zertifier.com/.well-known/', /Not the URL of a credential set/],
    ['https://zertifier.com/.well-known/danube/zertifier/main/did.json', /Not the URL of a credential set/],
    ['https://zertifier.com/.well-known/danube/zertifier/main/x/', /Not the URL of a credential set/],
    ['https://zertifier.com/docs/danube/zertifier/main/', /Not the URL of a credential set/],
    ['http://zertifier.com/.well-known/danube/zertifier/main/', /Not the URL of a credential set/],
    ['https://zertifier.com/.well-known/danube/zertifier/main/?x=1', /Not the URL of a credential set/],
    ['', /Not the URL of a credential set/]
  ]) {
    assert.throws(() => locationFromBaseUrl(url), why, url);
  }
});

test('credentialFileUrl: one plain file name in the set\'s folder', () => {
  const loc = credentialSetLocation('zertifier.com', '3');
  assert.equal(credentialFileUrl(loc, 'serviceOffering-api.vp.jwt'), 'https://zertifier.com/.well-known/danube/zertifier/3/serviceOffering-api.vp.jwt');
  assert.equal(credentialFileUrl(legacyCredentialSetLocation('zertifier.com', 1), 'did.json'), 'https://zertifier.com/credentials/1/did.json');
  for (const name of ['', '../did.json', 'a/b.jwt', '.hidden', 'a..jwt', 'x?y', 'x#y', null]) {
    assert.throws(() => credentialFileUrl(loc, name), /Not a file name of the set/, String(name));
  }
  assert.throws(() => credentialFileUrl(null, 'did.json'), /No credential set location/);
});

test('adhesion of a set in folder 7: id and issuer in that folder (review: DataSpaceAdhesionView passes the set location)', async () => {
  const { buildAdhesionVc } = await import('../src/services/credentialSet.js');
  const fs = await import('node:fs');
  const location = credentialSetLocation('zertifier.com', '7');
  const agreement = { url: 'https://empower-x.io/agreements/a.docx', sha256: 'b9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72' };
  const vc = buildAdhesionVc({ location, space: 'empower-x', agreement, form: {}, did: buildDidWeb('zertifier.com', '7') });
  assert.equal(vc.id, 'https://zertifier.com/.well-known/danube/zertifier/7/adhesion-empower-x.jwt');
  assert.equal(vc.issuer, 'did:web:zertifier.com:.well-known:danube:zertifier:7');
  assert.equal(vc.credentialSubject['gx:participantDid'], 'did:web:zertifier.com:.well-known:danube:zertifier:7');
  // The view signs with the set's own location (any folder), not the bare domain (which means main).
  const src = fs.readFileSync(new URL('../src/components/DataSpaceAdhesionView.jsx', import.meta.url), 'utf8');
  const call = /buildAdhesionVc\(\{([\s\S]*?)\}\);/.exec(src)?.[1] || '';
  assert.match(call, /location: credentialLocation,/);
  assert.doesNotMatch(call, /domain:/);
});

test('changing folder with a signed, unpublished set asks first (review: DidCredentialsView)', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/components/DidCredentialsView.jsx', import.meta.url), 'utf8');
  assert.match(src, /onSubChange=\{setCredentialSubpath \? chooseFolder : undefined\}/);
  const fn = /const chooseFolder = \(sub\) => \{([\s\S]*?)\n {2}\};/.exec(src)?.[1] || '';
  assert.match(fn, /isCredentialsSigned && !credentialSetInfo\?\.published/);
  assert.match(fn, /window\.confirm\(/);
  assert.match(fn, /return '';/);
});
