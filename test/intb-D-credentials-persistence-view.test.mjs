// INT-B worker D (credentials + persistence): the Credentials page's ZIP and PublishModal list carry
// the wallet's signed Service Offering files (D18, P9 -> P3b); web3/ stays ZIP-only (D26); Josep's
// "Delete fullchain.pem from Blockchain" goes through slices.chain.storage.deletePem() (C6, §3.2);
// PublishModal's read-back marks the set published through the gaiax slice (P6, D27).
// The ZIP is built with the same calls as DidCredentialsView's setFiles()/zipFilesOf() (the view's
// source is checked to make exactly those calls). Throwaway keys only; nothing goes on a network.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';

register('./fixtures/f1/slice-loader.mjs', import.meta.url);

const fx = await import('./f5-fixtures.mjs');
const { credentialSetFiles } = await import('../src/services/credentialSet.js');
const { generateZipBlob, generateDidDocument } = await import('../src/services/crypto.js');
const { publishableFiles } = await import('../src/api/publish.js');
const { offeringExtraFiles } = await import('../src/context/slices/serviceOffering.js');

after(fx.cleanup);

const view = fs.readFileSync(new URL('../src/components/DidCredentialsView.jsx', import.meta.url), 'utf8');

// The file names of a stored (uncompressed) ZIP, from its local headers.
async function zipNames(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const dv = new DataView(bytes.buffer);
  const names = [];
  let at = 0;
  while (at + 30 <= bytes.length && dv.getUint32(at, true) === 0x04034b50) {
    const size = dv.getUint32(at + 18, true);
    const n = dv.getUint16(at + 26, true);
    const e = dv.getUint16(at + 28, true);
    names.push(new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + n)));
    at += 30 + n + e + size;
  }
  return names;
}

// The view's setFiles() for the fixtures' set, with the Service Offering slice's extraFiles.
const soSlice = { extraFiles: offeringExtraFiles({ 'weather-api': { vc: fx.soVc, vp: fx.soVp, compliance: fx.soCompliance } }) };
const setFiles = (slices) => credentialSetFiles({
  did: fx.location.did,
  didDocument: generateDidDocument(fx.location.did, null, fx.own.certPem),
  certPem: fx.own.certPem,
  jwts: {
    legalPerson: fx.set.legalPerson.jwt,
    termsAndConditions: fx.set.termsAndConditions.jwt,
    legalRegistrationNumber: fx.set.legalRegistrationNumber.jwt,
    verifiablePresentation: fx.set.verifiablePresentation.jwt,
    compliance: null
  },
  clearingHouses: fx.clearingHouses,
  extraFiles: slices?.so?.extraFiles ?? []
});
const SO_FILES = ['serviceOffering-weather-api.jwt', 'serviceOffering-weather-api.vp.jwt', 'serviceOffering-weather-api.compliance.jwt'];

test('D18: setFiles() passes the Service Offering slice\'s extraFiles (the view\'s call, checked in its source)', () => {
  const setFilesSource = view.split('const setFiles = () => credentialSetFiles({')[1]?.split('});')[0] || '';
  assert.match(setFilesSource, /extraFiles: \[\s*\.\.\.\(slices\?\.so\?\.extraFiles \?\? \[\]\),/);
  // D16: and the wallet's signed adhesions (adhesion-<space>.jwt; test/intb-review3.test.mjs).
  assert.match(setFilesSource, /\.\.\.adhesionExtraFiles\(slices\?\.persist\?\.adhesions, \{ did: didWeb \}\)/);
  // The ZIP and PublishModal both start from setFiles(); web3/ is added to the ZIP only.
  assert.match(view, /const zipFilesOf = \(\) => \{\n\s+const files = setFiles\(\);/);
  assert.match(view, /if \(!showPublish\) return \[\];\n\s+try \{\n\s+return setFiles\(\);/);
});

test('D18: a ZIP built on the Credentials page lists the wallet\'s signed offering files; web3/ stays ZIP-only', async () => {
  const files = setFiles({ so: soSlice });
  // zipFilesOf(): the set's files, then the did:pkh variants under web3/.
  const zip = [...files, { name: 'web3/legalPerson.web3.json', content: '{}\n' }, { name: 'web3/README.txt', content: 'x' }];
  const names = await zipNames(generateZipBlob(zip));
  for (const n of [...SO_FILES, 'did.json', 'cert.pem', 'verifiablePresentation.jwt', 'README.txt', 'web3/legalPerson.web3.json']) {
    assert.ok(names.includes(n), `in the ZIP: ${n}`);
  }
  const readme = files.find(f => f.name === 'README.txt').content;
  for (const n of SO_FILES) assert.ok(readme.includes(n), `README names ${n}`);

  // PublishModal's list (publishableFiles of setFiles()): the offering files, never web3/.
  const { files: upload } = publishableFiles(files);
  for (const n of SO_FILES) assert.ok(upload.some(f => f.name === n), `published: ${n}`);
  assert.equal(upload.find(f => f.name === SO_FILES[0]).text, fx.soVc, 'the signed bytes, unchanged');
  assert.ok(!upload.some(f => f.name.startsWith('web3/')));

  // No Service Offering slice (or no signed offering): the set alone, as before.
  const plain = setFiles({});
  assert.ok(!plain.some(f => f.name.startsWith('serviceOffering-')));
});

test('C6: "Delete from Blockchain" uses slices.chain.storage.deletePem(); the view builds no CredentialsStorage tx', () => {
  const handler = view.split('const handleDeletePem = async () => {')[1]?.split('\n  };')[0] || '';
  assert.match(handler, /await chainSlice\.storage\.deletePem\(\);/);
  assert.match(handler, /window\.confirm\(/, 'his confirmation stays');
  assert.doesNotMatch(view, /setPemTx|credentialsStorage\.forChain|from '\.\.\/contracts'/);
  assert.doesNotMatch(view, /chainConfig/);
});

test('P6: PublishModal\'s onPublished marks the set published (gaiax slice) and re-checks the hosting', () => {
  // Both publish modals call handlePublished (it also asks for the automatic pre-flight).
  assert.equal(view.match(/onPublished=\{handlePublished\}/g)?.length, 2);
  const handler = view.split('const handlePublished = (result) => {')[1]?.split('\n  };')[0] || '';
  assert.match(handler, /markCredentialSetPublished\?\.\(result\);/);
  assert.match(handler, /if \(location\) checkHosting\(location\.baseUrl\);/);
  assert.match(view, /\n\s+markCredentialSetPublished,\n/, 'read from useApp()');
});
