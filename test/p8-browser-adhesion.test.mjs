// Browser mode of the Data Spaces view ("browser now, chain later", 2026-12-15;
// src/services/browserAdhesion.js, src/persistence/browserAdhesionStore.js). No network: real
// vc+jwt signed with throwaway P-256 certificates (openssl, deleted after the run), the issuers'
// did.json / cert.pem served by a stub resolver as the resolve relay would.
//   - browser mode only while the registry (or the space on it) is not live;
//   - participant signs -> Pending; Authority (a credentials DID on zertifier.com) imports,
//     approves / rejects with its own key -> status + approval VC; the participant imports it back;
//   - a non-Authority cannot approve; imports of tampered / foreign JWTs are refused with a reason.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildAdhesionVc, buildApprovalVc, credentialFileUrl, locationFromDid } from '../src/services/credentialSet.js';
import { buildDidWeb, createVcJwtWith, generateDidDocument } from '../src/services/crypto.js';
import { signerFromPem } from '../src/services/signer.js';
import { getAgreement } from '../src/services/agreements.js';
import { makeKeyResolver } from '../src/services/adhesionChecks.js';
import {
  BROWSER_AUTHORITY, addEntry, browserApprovalGate, browserModeOf, browserParticipantGate, checkBrowserRequest,
  decideEntry, isBrowserAuthority, jwtSha256, requestFromStored, requestIdOf, verifyImportedAdhesion, verifyImportedApproval, withdrawEntry
} from '../src/services/browserAdhesion.js';
import {
  BROWSER_ADHESION_PREFIX, browserAdhesionWriter, readBrowserAdhesions, removeBrowserAdhesions, writeBrowserAdhesions
} from '../src/persistence/browserAdhesionStore.js';
import { makeThrowawayCert } from './helpers.mjs';

const EMPOWER = getAgreement('empower-x');
const REGENAG = getAgreement('regenag-x');
const ALICE = '0xa11ce00000000000000000000000000000000001';
const ALICE_DID = buildDidWeb('alice.example.test');
const MALLORY_DID = buildDidWeb('mallory.example.test');
// Zertifier's credentials in a numbered folder (any folder of zertifier.com is the Authority).
const AUTHORITY_DID = buildDidWeb('zertifier.com', '10');
const ORIGIN = 'https://empower-x.io';

const certs = {
  alice: makeThrowawayCert({ curve: 'P-256', sans: 'DNS:alice.example.test' }),
  aliceOther: makeThrowawayCert({ curve: 'P-256', sans: 'DNS:alice.example.test' }),
  mallory: makeThrowawayCert({ curve: 'P-256', sans: 'DNS:mallory.example.test' }),
  zertifier: makeThrowawayCert({ curve: 'P-256', sans: 'DNS:zertifier.com' })
};
after(() => { for (const c of Object.values(certs)) c.cleanup(); });

const PUBLISHED = { [ALICE_DID]: certs.alice.certPem, [MALLORY_DID]: certs.mallory.certPem, [AUTHORITY_DID]: certs.zertifier.certPem };
const resolveKey = makeKeyResolver({
  resolveDidDocument: async (did) => {
    if (!PUBLISHED[did]) throw new Error(`${did}: HTTP 404`);
    return generateDidDocument(did, null, PUBLISHED[did]);
  },
  fetchText: async (url) => {
    const did = Object.keys(PUBLISHED).find(d => credentialFileUrl(locationFromDid(d), 'cert.pem') === url);
    if (!did) throw new Error(`${url}: HTTP 404`);
    return PUBLISHED[did];
  }
});

const signWith = async (cert, payload) => createVcJwtWith({ signer: await signerFromPem(cert.keyPem), certPem: cert.certPem, payload });
const adhesionOf = (domain, { space = 'empower-x', agreement = EMPOWER, address = ALICE, sha } = {}) => buildAdhesionVc({
  domain, space, agreement: { url: agreement.url || '/signerapp/app/', sha256: sha || agreement.sha256, title: agreement.title },
  form: { spaceName: space.toUpperCase(), walletAddress: address, orgName: 'Alice SL' }, did: buildDidWeb(domain), origin: ORIGIN
});
const decisionOf = (req, decision, { authorityDid = AUTHORITY_DID } = {}) => buildApprovalVc({
  authorityDid, space: req.spaceName, requestId: req.id, applicantDid: req.participantDid,
  adhesionSha256: req.adhesionSha256, decision, spaceDisplayName: 'EMPOWER-X'
});

function memoryStorage() {
  const data = new Map();
  return {
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); }
  };
}

test('browser mode is chosen only while the registry, or the space on it, is not live', () => {
  const ready = { configReady: true };
  assert.equal(browserModeOf({ ...ready, registryConfigured: false, chainSpace: null }), true, 'registry missing (live /config today)');
  assert.equal(browserModeOf({ ...ready, registryConfigured: true, chainSpace: { configured: false, enabled: false } }), true, 'space not configured');
  assert.equal(browserModeOf({ ...ready, registryConfigured: true, chainSpace: { configured: true, enabled: false } }), true, 'space disabled');
  assert.equal(browserModeOf({ ...ready, registryConfigured: true, chainSpace: { configured: true, enabled: true } }), false, 'live: the on-chain flow');
  assert.equal(browserModeOf({ ...ready, registryConfigured: true, chainSpace: null }), false, 'still reading the registry: on-chain view ("Reading …")');
  // Review F3: until /config is read (or when it failed) every contract is null, so a missing
  // registry says nothing: not browser mode (a deployed registry would look missing meanwhile).
  assert.equal(browserModeOf({ configReady: false, registryConfigured: false, chainSpace: null }), false, '/config loading or failed');
  assert.equal(browserModeOf({ registryConfigured: false, chainSpace: null }), false, 'configReady must be said');
});

test('the Governance Authority in browser mode is a credentials DID on zertifier.com (ZERTIFIER SL), any folder', () => {
  assert.deepEqual({ ...BROWSER_AUTHORITY }, { name: 'ZERTIFIER SL', domain: 'zertifier.com' });
  assert.equal(isBrowserAuthority(AUTHORITY_DID), true);
  assert.equal(isBrowserAuthority(buildDidWeb('zertifier.com')), true);
  assert.equal(isBrowserAuthority(ALICE_DID), false);
  assert.equal(isBrowserAuthority('did:web:zertifier.com:credentials:1'), false, 'the legacy read-only set does not sign');
  assert.equal(isBrowserAuthority('did:web:13b6741095839bc702d464af5d1b62272273c01e.zertifier.com'), false, 'not his hard-coded DID');
  assert.equal(isBrowserAuthority(buildDidWeb('zertifier.com.evil.test')), false);
  assert.equal(isBrowserAuthority(null), false);
});

test('participant gate: a disabled sign button always names what is missing', () => {
  const base = { walletAddress: ALICE, spaceName: 'EMPOWER-X', agreementCheck: { status: 'ok' }, certLoaded: true, hasSigner: true, didWeb: ALICE_DID, activeRequest: null, consent: true };
  assert.deepEqual(browserParticipantGate(base), { ready: true, reason: null, identityMissing: false });
  const nothing = browserParticipantGate({ ...base, certLoaded: false, hasSigner: false, didWeb: '' });
  assert.equal(nothing.ready, false);
  assert.equal(nothing.identityMissing, true);
  assert.match(nothing.reason, /EV SSL certificate/);
  assert.match(nothing.reason, /private key/);
  assert.match(nothing.reason, /credentials DID/);
  assert.match(browserParticipantGate({ ...base, hasSigner: false }).reason, /^To sign, load the certificate's private key/);
  assert.match(browserParticipantGate({ ...base, didWeb: 'did:web:alice.example.test:credentials:1' }).reason, /is not one/);
  assert.match(browserParticipantGate({ ...base, consent: false }).reason, /Tick the notice/);
  assert.match(browserParticipantGate({ ...base, agreementCheck: { status: 'failed', error: 'agreement changed: cannot sign' } }).reason, /agreement changed/);
  assert.match(browserParticipantGate({ ...base, activeRequest: { status: 'Pending' } }).reason, /already pending/);
  assert.equal(browserParticipantGate({ ...base, activeRequest: { status: 'Rejected' } }).ready, true, 'may sign again after a rejection');
  assert.match(browserParticipantGate({ ...base, walletAddress: null }).reason, /Connect a wallet/);
});

test('sign -> Pending; the Authority imports, approves with its own key -> Approved + approval VC; the participant imports it back', async () => {
  // Participant (Alice's browser): signs; the request is Pending.
  const adhesionJwt = await signWith(certs.alice, adhesionOf('alice.example.test'));
  const aliceEntries = addEntry([], { source: 'own', adhesionJwt });
  const [mine] = aliceEntries.map(requestFromStored);
  assert.equal(mine.status, 'Pending');
  assert.equal(mine.source, 'own');
  assert.equal(mine.browser, true);
  assert.equal(mine.spaceName, 'empower-x');
  assert.equal(mine.participantDid, ALICE_DID);
  assert.equal(mine.participantAddress, ALICE);
  assert.equal(mine.id, requestIdOf(adhesionJwt));
  assert.match(mine.id, /^[1-9][0-9]*$/, 'a registry-shaped request id (approval-<space>-<id>.jwt)');
  assert.equal(mine.adhesionVC.payload.credentialSubject['gx:adhesionTermsHash'], EMPOWER.sha256);
  assert.equal(mine.adhesionVC.payload.credentialSubject['gx:signedByParticipant'], true);
  assert.equal(mine.adhesionVC.header.typ, 'vc+jwt');
  assert.throws(() => addEntry(aliceEntries, { source: 'own', adhesionJwt }), /already in this browser's list/);

  // Kept per wallet in this browser, read back from the JWTs.
  const storage = memoryStorage();
  assert.equal(writeBrowserAdhesions(ALICE, aliceEntries, storage), null);
  assert.deepEqual(readBrowserAdhesions(ALICE.toUpperCase().replace('0X', '0x'), storage), aliceEntries);
  assert.deepEqual(readBrowserAdhesions('0xb0b0000000000000000000000000000000000002', storage), [], 'another wallet sees nothing');
  assert.ok(storage.getItem(`${BROWSER_ADHESION_PREFIX}${ALICE}`));
  removeBrowserAdhesions({ allWallets: true }, storage);
  assert.equal(storage.length, 0);

  // Authority (Zertifier's browser): imports Alice's adhesion, verified against her did.json.
  const imported = await verifyImportedAdhesion(adhesionJwt, { spaceId: 'empower-x', agreement: EMPOWER, resolveKey });
  let zEntries = addEntry([], imported);
  const [req] = zEntries.map(requestFromStored);
  assert.equal(req.status, 'Pending');
  assert.equal(req.source, 'imported');
  assert.equal(req.id, mine.id, 'both browsers name the same request');
  const checked = await checkBrowserRequest(req, { agreement: EMPOWER, resolveKey });
  assert.equal(checked.adhesion.status, 'valid', checked.adhesion.error);

  const gate = browserApprovalGate({ didWeb: AUTHORITY_DID, certLoaded: true, hasSigner: true, request: req, adhesionCheck: checked.adhesion, agreement: EMPOWER });
  assert.equal(gate.decider, true);
  assert.equal(gate.canApprove, true);
  assert.equal(gate.canRemove, false, 'nothing is removed in browser mode');
  assert.equal(gate.applicantDid, ALICE_DID);

  const approvalJwt = await signWith(certs.zertifier, decisionOf(req, 'Approved'));
  zEntries = decideEntry(zEntries, req.id, { approvalJwt });
  const [approved] = zEntries.map(requestFromStored);
  assert.equal(approved.status, 'Approved');
  const subject = approved.govApprovalVC.payload.credentialSubject;
  assert.deepEqual(approved.govApprovalVC.payload.type, ['VerifiableCredential', 'gx:DataSpaceGovernanceApproval']);
  assert.equal(approved.govApprovalVC.payload.issuer, AUTHORITY_DID);
  assert.equal(subject['gx:participantDid'], ALICE_DID);
  assert.equal(subject['gx:adheresTo'], 'EMPOWER-X');
  assert.equal(subject['gx:associatedAdhesionContractVcId'], `https://alice.example.test/.well-known/danube/example/main/adhesion-empower-x.jwt`);
  assert.equal(subject['gx:adhesionContractHash'], jwtSha256(adhesionJwt));
  assert.equal(subject['gx:approvalStatus'], 'Approved');
  const both = await checkBrowserRequest(approved, { agreement: EMPOWER, resolveKey });
  assert.equal(both.approval.status, 'valid', both.approval.error);

  // Participant: imports the approval credential back.
  const back = await verifyImportedApproval(approvalJwt, { requests: [mine], agreementOf: getAgreement, resolveKey });
  assert.deepEqual(back, { id: mine.id, approvalJwt, status: 'Approved' });
  const [done] = decideEntry(aliceEntries, back.id, { approvalJwt: back.approvalJwt }).map(requestFromStored);
  assert.equal(done.status, 'Approved');
  assert.ok(done.decidedAt > 0);
});

test('reject -> Rejected with the Authority\'s co-signed credential and its reason', async () => {
  const adhesionJwt = await signWith(certs.alice, adhesionOf('alice.example.test', { space: 'regenag-x', agreement: REGENAG }));
  const entry = await verifyImportedAdhesion(adhesionJwt, { spaceId: 'regenag-x', agreement: REGENAG, resolveKey });
  const [req] = addEntry([], entry).map(requestFromStored);
  const rejectionJwt = await signWith(certs.zertifier, decisionOf(req, 'Rejected'));
  const [rejected] = decideEntry(addEntry([], entry), req.id, { approvalJwt: rejectionJwt, reason: 'incomplete registration' }).map(requestFromStored);
  assert.equal(rejected.status, 'Rejected');
  assert.equal(rejected.reason, 'incomplete registration');
  assert.equal(rejected.govApprovalVC.payload.credentialSubject['gx:approvalStatus'], 'Rejected');
  const back = await verifyImportedApproval(rejectionJwt, { requests: [req], agreementOf: getAgreement, resolveKey });
  assert.equal(back.status, 'Rejected');
  // The gate lets the participant sign again after a rejection.
  assert.equal(browserParticipantGate({ walletAddress: ALICE, spaceName: 'REGENAG-X', agreementCheck: { status: 'ok' }, certLoaded: true, hasSigner: true, didWeb: ALICE_DID, activeRequest: rejected, consent: true }).ready, true);
});

test('a non-Authority cannot approve: no decision buttons, and its "approval" is refused on import', async () => {
  const adhesionJwt = await signWith(certs.alice, adhesionOf('alice.example.test'));
  const [req] = addEntry([], { source: 'imported', adhesionJwt }).map(requestFromStored);
  const valid = { status: 'valid', did: ALICE_DID };
  for (const didWeb of [ALICE_DID, MALLORY_DID, '', 'did:web:zertifier.com:credentials:1']) {
    const gate = browserApprovalGate({ didWeb, certLoaded: true, hasSigner: true, request: req, adhesionCheck: valid, agreement: EMPOWER });
    assert.equal(gate.decider, false, didWeb);
    assert.equal(gate.canApprove, false, didWeb);
    assert.equal(gate.canReject, false, didWeb);
    assert.match(gate.reason, /Not Accredited \(Governance\): only ZERTIFIER SL's credentials/);
  }
  // The Authority's DID without its key or certificate: buttons there, approval refused with the reason.
  const noKey = browserApprovalGate({ didWeb: AUTHORITY_DID, certLoaded: true, hasSigner: false, request: req, adhesionCheck: valid, agreement: EMPOWER });
  assert.equal(noKey.decider, true);
  assert.equal(noKey.canApprove, false);
  assert.match(noKey.reason, /private key/);
  // An unverified / invalid adhesion is not approved, even by the Authority.
  assert.equal(browserApprovalGate({ didWeb: AUTHORITY_DID, certLoaded: true, hasSigner: true, request: req, adhesionCheck: { status: 'invalid', error: 'x' }, agreement: EMPOWER }).canApprove, false);

  // Mallory signs a perfectly valid gx:DataSpaceGovernanceApproval with her own key: not the Authority.
  const forged = await signWith(certs.mallory, decisionOf(req, 'Approved', { authorityDid: MALLORY_DID }));
  await assert.rejects(verifyImportedApproval(forged, { requests: [req], agreementOf: getAgreement, resolveKey }), /not by the Governance Authority ZERTIFIER SL/);
});

test('imports are verified: a tampered, foreign-key, wrong-space, wrong-terms or wrong-type JWT is refused with the reason', async () => {
  const adhesionJwt = await signWith(certs.alice, adhesionOf('alice.example.test'));
  const ctx = { spaceId: 'empower-x', agreement: EMPOWER, resolveKey };

  // Tampered: the payload changed after signing (another wallet address), signature kept.
  const [h, p, sig] = adhesionJwt.split('.');
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
  payload.credentialSubject['gx:participantAddress'] = '0xb0b0000000000000000000000000000000000002';
  const tampered = `${h}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.${sig}`;
  await assert.rejects(verifyImportedAdhesion(tampered, ctx), /does not verify: the signature does not verify/);

  // Foreign: signed with a key that is not the one Alice publishes in did.json / cert.pem.
  const foreign = await signWith(certs.aliceOther, adhesionOf('alice.example.test'));
  await assert.rejects(verifyImportedAdhesion(foreign, ctx), /does not verify/);

  // An issuer whose did.json is not published at all.
  const unknownCert = makeThrowawayCert({ curve: 'P-256', sans: 'DNS:nobody.example.test' });
  try {
    const unpublished = await signWith(unknownCert, adhesionOf('nobody.example.test'));
    await assert.rejects(verifyImportedAdhesion(unpublished, ctx), /could not be fetched/);
  } finally {
    unknownCert.cleanup();
  }

  // Another space, another agreement hash, another type, garbage, a duplicate.
  await assert.rejects(verifyImportedAdhesion(adhesionJwt, { ...ctx, spaceId: 'regenag-x', agreement: REGENAG }), /Signed for empower-x, not REGENAG-X/);
  const otherTerms = await signWith(certs.alice, adhesionOf('alice.example.test', { sha: 'ab'.repeat(32) }));
  await assert.rejects(verifyImportedAdhesion(otherTerms, ctx), /gx:adhesionTermsHash is not the SHA-256 of the EMPOWER-X agreement/);
  const req = requestFromStored({ source: 'own', adhesionJwt });
  const approval = await signWith(certs.zertifier, decisionOf(req, 'Approved'));
  await assert.rejects(verifyImportedAdhesion(approval, ctx), /Not a gx:DataSpaceAdhesionContract/);
  await assert.rejects(verifyImportedAdhesion('not a jwt', ctx), /Not an adhesion credential/);
  await assert.rejects(verifyImportedAdhesion('', ctx), /Paste the adhesion credential/);
  await assert.rejects(verifyImportedAdhesion(adhesionJwt, { ...ctx, list: [{ adhesionJwt }] }), /already in this browser's list/);
  assert.ok(await verifyImportedAdhesion(adhesionJwt, ctx), 'the genuine one passes');

  // The approval coming back: tampered, or naming an adhesion this browser does not hold.
  const [ah, ap, asig] = approval.split('.');
  const ap2 = JSON.parse(Buffer.from(ap, 'base64url').toString('utf8'));
  ap2.credentialSubject['gx:approvalStatus'] = 'Rejected';
  const flipped = `${ah}.${Buffer.from(JSON.stringify(ap2)).toString('base64url')}.${asig}`;
  await assert.rejects(verifyImportedApproval(flipped, { requests: [req], agreementOf: getAgreement, resolveKey }), /does not verify: the signature does not verify/);
  await assert.rejects(verifyImportedApproval(approval, { requests: [], agreementOf: getAgreement, resolveKey }), /not in this browser's list/);
  await assert.rejects(verifyImportedApproval(adhesionJwt, { requests: [req], agreementOf: getAgreement, resolveKey }), /Not a gx:DataSpaceGovernanceApproval/);

  // A stored entry whose approval was edited in storage: status from the JWT, and the badge says invalid.
  const edited = requestFromStored({ source: 'own', adhesionJwt, approvalJwt: flipped });
  assert.equal(edited.status, 'Rejected');
  assert.equal((await checkBrowserRequest(edited, { agreement: EMPOWER, resolveKey })).approval.status, 'invalid');
});

test('review F1: the participant withdraws his own pending request (nothing else ends it) and may sign again', async () => {
  const adhesionJwt = await signWith(certs.alice, adhesionOf('alice.example.test'));
  const own = addEntry([], { source: 'own', adhesionJwt });
  const [pending] = own.map(requestFromStored);
  const base = { walletAddress: ALICE, spaceName: 'EMPOWER-X', agreementCheck: { status: 'ok' }, certLoaded: true, hasSigner: true, didWeb: ALICE_DID, consent: true };
  const blocked = browserParticipantGate({ ...base, activeRequest: pending });
  assert.equal(blocked.ready, false);
  assert.match(blocked.reason, /already pending in this browser\. Wait for ZERTIFIER SL's approval credential, or withdraw the request/);
  assert.doesNotMatch(blocked.reason, /recorded/);

  const after = withdrawEntry(own, pending.id);
  assert.deepEqual(after, []);
  assert.deepEqual(own.map(e => e.adhesionJwt), [adhesionJwt], 'the list given is not changed');
  const latest = after.map(requestFromStored).at(-1) ?? null;
  assert.equal(browserParticipantGate({ ...base, activeRequest: latest }).ready, true, 'signs again once withdrawn');

  // Only an own, undecided request is withdrawn: the Authority's imported list and decided requests stay.
  assert.throws(() => withdrawEntry(addEntry([], { source: 'imported', adhesionJwt }), pending.id), /not your own pending request/);
  const approvalJwt = await signWith(certs.zertifier, decisionOf(pending, 'Approved'));
  assert.throws(() => withdrawEntry(decideEntry(own, pending.id, { approvalJwt }), pending.id), /not your own pending request/);
  assert.throws(() => withdrawEntry(own, '42'), /not in this browser's list/);
  // An approved request still blocks a second one.
  const [approved] = decideEntry(own, pending.id, { approvalJwt }).map(requestFromStored);
  assert.match(browserParticipantGate({ ...base, activeRequest: approved }).reason, /already approved/);
});

test('review F3: a pending or approved request on a deployed registry blocks browser-mode signing', () => {
  const base = { walletAddress: ALICE, spaceName: 'EMPOWER-X', agreementCheck: { status: 'ok' }, certLoaded: true, hasSigner: true, didWeb: ALICE_DID, activeRequest: null, consent: true };
  for (const status of ['Pending', 'Approved']) {
    const gate = browserParticipantGate({ ...base, chainRequest: { id: '7', status } });
    assert.equal(gate.ready, false, status);
    assert.match(gate.reason, new RegExp(`request #7 for EMPOWER-X is already ${status.toLowerCase()} on the DataSpaceRegistry`));
  }
  for (const status of ['Rejected', 'Removed']) assert.equal(browserParticipantGate({ ...base, chainRequest: { id: '7', status } }).ready, true, status);
});

test('review F2: writes apply to the list as it is when they run, so an import finishing late keeps a decision taken meanwhile', async () => {
  const storage = memoryStorage();
  const a = await signWith(certs.alice, adhesionOf('alice.example.test'));
  const b = await signWith(certs.alice, adhesionOf('alice.example.test', { space: 'regenag-x', agreement: REGENAG }));
  const write = browserAdhesionWriter(ALICE, storage);
  write(prev => addEntry(prev, { source: 'imported', adhesionJwt: a }));
  const [reqA] = readBrowserAdhesions(ALICE, storage).map(requestFromStored);

  // The import of B started here (its handler holds the list as it was), then A is approved...
  const staleList = readBrowserAdhesions(ALICE, storage);
  const approvalJwt = await signWith(certs.zertifier, decisionOf(reqA, 'Approved'));
  write(prev => decideEntry(prev, reqA.id, { approvalJwt }));
  // ...and B's import finishes: the update runs on the latest list, not on staleList.
  const { entries, error } = write(prev => addEntry(prev, { source: 'imported', adhesionJwt: b }));
  assert.equal(error, null);
  assert.equal(staleList.length, 1);
  const stored = readBrowserAdhesions(ALICE, storage).map(requestFromStored);
  assert.deepEqual(stored.map(r => r.status), ['Approved', 'Pending'], 'the approval of A is kept');
  assert.deepEqual(entries, readBrowserAdhesions(ALICE, storage));
  // A duplicate is refused before anything is written.
  assert.throws(() => write(prev => addEntry(prev, { source: 'imported', adhesionJwt: b })), /already in this browser's list/);
  assert.equal(readBrowserAdhesions(ALICE, storage).length, 2);
  // A browser that refuses to store: the next write still starts from the last list written.
  const refusing = { ...memoryStorage(), getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
  const w2 = browserAdhesionWriter(ALICE, refusing);
  assert.match(w2(prev => addEntry(prev, { source: 'own', adhesionJwt: a })).error, /did not keep the requests: QuotaExceededError/);
  assert.equal(w2(prev => addEntry(prev, { source: 'own', adhesionJwt: b })).entries.length, 2);
});

test('review SEC-1: an imported credential whose JOSE header typ is not vc+jwt is refused', async () => {
  const adhesionJwt = await signWith(certs.alice, adhesionOf('alice.example.test'));
  const req = requestFromStored({ source: 'own', adhesionJwt });
  const approvalJwt = await signWith(certs.zertifier, decisionOf(req, 'Approved'));
  const retyp = (jwt, typ) => {
    const [h, p, sig] = jwt.split('.');
    const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
    if (typ === undefined) delete header.typ; else header.typ = typ;
    return `${Buffer.from(JSON.stringify(header)).toString('base64url')}.${p}.${sig}`;
  };
  const ctx = { spaceId: 'empower-x', agreement: EMPOWER, resolveKey };
  await assert.rejects(verifyImportedAdhesion(retyp(adhesionJwt, 'JWT'), ctx), /header typ is "JWT", not "vc\+jwt"/);
  await assert.rejects(verifyImportedAdhesion(retyp(adhesionJwt, 'vp+jwt'), ctx), /header typ is "vp\+jwt", not "vc\+jwt"/);
  await assert.rejects(verifyImportedAdhesion(retyp(adhesionJwt, undefined), ctx), /header typ is missing/);
  await assert.rejects(verifyImportedApproval(retyp(approvalJwt, 'JWT'), { requests: [req], agreementOf: getAgreement, resolveKey }), /Not an approval credential: the JWT header typ is "JWT"/);
  assert.ok(await verifyImportedAdhesion(adhesionJwt, ctx), 'the genuine vc+jwt passes');
});
