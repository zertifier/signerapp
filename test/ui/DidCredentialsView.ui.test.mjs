// P3b: Josep's Credentials Management page (b4290ec layout) on HEAD's logic, first render (SSR, no
// effect runs: nothing is fetched or signed). Run with `npm run test:ui`. Throwaway keys only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import React from 'react';
import { Wallet } from 'ethers/wallet';
import * as ui from './.out/entry.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const DCV = components['DidCredentialsView.jsx'].default;
const Web3Tab = components['credentials/Web3Tab.jsx'].default;

const b64u = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
function jwtOf(payload, iss = 'did:web:acme.example') {
  const input = `${b64u({ alg: 'ES256', typ: 'vc+jwt', iss, kid: `${iss}#X509-JWK` })}.${b64u(payload)}`;
  return `${input}.${crypto.sign('sha256', Buffer.from(input), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
const vc = (type, file, iss) => {
  const payload = {
    '@context': ['https://www.w3.org/ns/credentials/v2'], type: ['VerifiableCredential', type],
    id: `https://acme.example/.well-known/${file}`, issuer: iss || 'did:web:acme.example',
    validFrom: '2026-12-01T00:00:00Z', validUntil: '2027-06-01T00:00:00Z', credentialSubject: { id: 'urn:x' }
  };
  const jwt = jwtOf(payload, iss);
  return { ...payload, _jwt: { jwt, header: { iss: iss || 'did:web:acme.example' }, payload } };
};

const slicesWith = (features = {}) => ({
  config: { features: { publish: false, mydid: false, ...features }, defaultChainId: 100, config: null },
  chain: { contracts: {}, chainId: 100 },
  persist: {},
  vault: {}
});
const signed = (features) => ({
  didWeb: 'did:web:acme.example', certDomain: 'acme.example', certDomains: ['acme.example'],
  x509Cert: { content: '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n', filename: 'fullchain.pem', isEvSsl: true },
  activeSigningKey: { alg: 'ES256', source: 'tab' },
  isCredentialsSigned: true,
  legalPersonVC: vc('gx:LegalPerson', 'legalPerson.jwt'),
  issuerTermsVC: vc('gx:Issuer', 'termsAndConditions.jwt'),
  notaryVC: vc('gx:VatID', 'legalRegistrationNumber.jwt', 'did:web:registration.lab.gaia-x.eu:v2'),
  presentationVP: vc('VerifiablePresentation', 'verifiablePresentation.jwt'),
  credentialSetInfo: { did: 'did:web:acme.example', validity: { validFrom: '2026-12-01T00:00:00Z', validUntil: '2027-06-01T00:00:00Z' } },
  slices: slicesWith(features)
});

test("his layout: banner, terms, notary and Clearing House cards, credential cards and the tabs", () => {
  const text = textOf(renderWithApp(h(DCV, {}), signed()));
  for (const label of [
    'Credentials Management', 'Credential Set to Publish (domain of your certificate)', 'Gaia-X Terms & Conditions',
    'Ask the notary and sign the credential set', 'Submit the published presentation to a GXDCH for compliance checking',
    'LegalPerson Verifiable Credential', 'Signed Verifiable Presentation (VP)', 'Web3 (did:pkh)',
    'On-chain registration (GaiaXCredentialRegistry)', 'private key loaded for this tab'
  ]) assert.ok(text.includes(label), `label: ${label}`);
  assert.doesNotMatch(text, /mydid\.info|Approved|Conformant/);
});

test('D20: the publish button is hidden when features.publish is off (the ZIP stays)', () => {
  const text = textOf(renderWithApp(h(DCV, {}), signed({ publish: false })));
  assert.ok(!text.includes('Publish to your server'), 'no publish button');
  assert.ok(text.includes("Download (.zip)"), "the ZIP stays");
});

test('D20: the publish button shows when features.publish is on, for a signed set of did:web:<domain>', () => {
  const on = textOf(renderWithApp(h(DCV, {}), signed({ publish: true })));
  assert.ok(on.includes('Publish to your server (FTPS / SFTP)'));
  const unsigned = textOf(renderWithApp(h(DCV, {}), { ...signed({ publish: true }), isCredentialsSigned: false }));
  assert.ok(!unsigned.includes('Publish to your server'), 'nothing to publish before signing');
});

test('the vault key is named as such, not as a key loaded for this tab (F1)', () => {
  const text = textOf(renderWithApp(h(DCV, {}), { ...signed(), activeSigningKey: { alg: 'ES256', source: 'vault' } }));
  assert.ok(text.includes('ES256 key from the vault'));
  assert.ok(!text.includes('private key loaded for this tab'));
});

test('D26 web3 badge: the did:pkh variants as P3b signs them read "Web3 signed — not Gaia-X compliance material"', async () => {
  const { signWeb3VariantsWith } = await import('../../src/context/slices/gaiaxExtras.js');
  const wallet = Wallet.createRandom();
  const account = { kind: 'software', address: wallet.address, signTypedData: (d, t, v) => wallet.signTypedData(d, t, v), getChainId: async () => 100 };
  const s = signed();
  const variants = await signWeb3VariantsWith({
    account,
    jwts: { legalPerson: s.legalPersonVC._jwt.jwt, termsAndConditions: s.issuerTermsVC._jwt.jwt, verifiablePresentation: s.presentationVP._jwt.jwt }
  });
  const html = renderWithApp(h(Web3Tab, {
    activeTab: 'web3', walletAddress: wallet.address, hasSignedSet: true, variants, zipHasWeb3: true,
    onSign() {}, onVerify() {}, onView() {}
  }), {});
  const text = textOf(html);
  assert.ok(text.includes('Web3 signed — not Gaia-X compliance material'));
  assert.equal(text.split('Web3 signed — not Gaia-X compliance material').length - 1 >= 3, true, 'every variant card carries the badge');
  assert.ok(text.includes(`did:pkh:eip155:100:${wallet.address}`));
  assert.ok(text.includes('web3/'), 'the ZIP keeps them apart');
});
