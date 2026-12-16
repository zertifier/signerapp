// End-to-end chain flow of docs/RESTORE-SPEC.md §7.4 against the harness with a local chain: the
// app's own modules (src/wallet, src/vault, src/contracts, src/api, src/services and the chain/vault
// slices without React), a software wallet per actor (his keystore files, throwaway keys made here),
// every app request through the real nginx + PHP relay to anvil, no browser. Skipped unless BASE_URL
// is set:
//
//   export PATH="$HOME/.foundry/bin:$PATH"
//   HARNESS_IMAGE=signerapp HARNESS_ANVIL=1 npm run harness -- start
//   BASE_URL=http://127.0.0.1:28480 node --test test/e2e-chain.mjs
//   HARNESS_IMAGE=signerapp npm run harness -- stop
//
// Steps: 1 config → 2 keystore wallets funded by anvil → 3 his setKey (AES-256-GCM, Vault Key), getKey,
// recover, his code opens it, setPem/getPem, delete →
// 4 adhesion request with a signed JWT → 5 Authority approval with the approval VC → 6 DAO token
// minted → 7 poll create + vote + results → 8 Admission proposal in the Dao-mode space executed →
// 9 removal + the burn rule (kept while in another space, burned on leaving the last) → 10 GaiaX
// registries register/delete → 11 USDC (mock) transfer → 12 the relay refuses a non-allowlisted
// contract (read, estimate and a signed raw transaction).
//
// Actors: A (applicant, applicant.localhost), U (EMPOWER-X Authority, the authorityDid of the
// local deployment, authority.localhost), B (member, member.localhost). Each is its own visitor
// (see test/e2e-chain/bench.mjs). The operator's part goes straight to anvil: funding, making U the
// EMPOWER-X authority (configureSpace is owner-only: the Safe's job in production, never in the
// relay's allowlist), USDC from the deployer, and evm_increaseTime to close votes.
// The chain state persists between runs on the same harness: every run makes new wallets and new
// visitor addresses. A run takes about 5-9 minutes: each actor is paced under the relay's
// 120-requests-per-minute visitor limit (bench.mjs RELAY_BUDGET), which the app's own reloads
// (22 relay requests each) and transactions (7 each) would otherwise pass within seconds.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import nodeCrypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatEther } from 'ethers/utils';
import { getAddress } from 'ethers/address';
import { Interface } from 'ethers/abi';

import { routeAppFetch, anvil, encode, publishedSites, visitorAddress, ZERO } from './e2e-chain/bench.mjs';

const BASE_URL = (process.env.BASE_URL || '').replace(/\/$/, '');
const HERE = path.dirname(fileURLToPath(import.meta.url));
// The SignerApp image's harness (HARNESS_IMAGE=signerapp): the only one with the relay.
const DEPLOYMENT = path.join(HERE, 'harness', 'run-signerapp', 'anvil', 'contracts.json');
const ANVIL_URL = process.env.ANVIL_URL || (BASE_URL ? `http://127.0.0.1:${Number(new URL(BASE_URL).port || 80) + 2000}` : '');
// The https origin the app is served from in production; the harness serves http, and the adhesion
// VC makes a same-origin agreement path absolute only against an https origin (credentialSet.js).
const SITE_ORIGIN = 'https://signer.empower-x.localhost';
const APP_PATH = '/'; // import.meta.env.BASE_URL of the build (DataSpaceAdhesionView agreementUrlOf)
const NOT_ALLOWLISTED = '0x00000000000000000000000000000000DeaDBeef';
const XDAI = 10n * 10n ** 18n;

const lower = (a) => String(a).toLowerCase();
const skip = !BASE_URL && 'set BASE_URL (harness started with HARNESS_ANVIL=1) to run';

// Shared state of the steps (they run in order; a failed step skips the ones after it).
const S = {};
let broken = null;
function step(name, fn) {
  test(name, { skip }, async (t) => {
    if (broken) {
      t.skip(`after the failure of "${broken}"`);
      return;
    }
    try {
      await fn(t);
    } catch (err) {
      broken = name;
      throw err;
    }
  });
}

let M; // the app modules, imported once fetch() is routed
let route;
let chain;
let sites;
const confirmations = [];
let unregisterPresenter = () => {};
let expectedFrom = null;

before(async () => {
  if (skip) return;
  route = routeAppFetch(BASE_URL);
  chain = anvil(ANVIL_URL, route.realFetch);
  sites = publishedSites();
  M = {
    config: await import('../src/api/config.js'),
    rpc: await import('../src/api/rpc.js'),
    softWallet: await import('../src/wallet/softWallet.js'),
    chainKey: await import('../src/vault/chainKey.js'),
    b4: await import('./fixtures/b4/crypto-b4-vault.mjs'),
    txConfirm: await import('../src/wallet/txConfirm.js'),
    txFlow: await import('../src/wallet/txFlow.js'),
    vault: await import('../src/context/slices/vault.js'),
    contracts: await import('../src/contracts/index.js'),
    agreements: await import('../src/services/agreements.js'),
    checks: await import('../src/services/adhesionChecks.js'),
    credentialSet: await import('../src/services/credentialSet.js'),
    crypto: await import('../src/services/crypto.js'),
    app: await import('./e2e-chain/app.mjs'),
    daoAbi: (await import('../src/contracts/abis/DataSpaceDao.json', { with: { type: 'json' } })).default,
    registryAbi: (await import('../src/contracts/abis/DataSpaceRegistry.json', { with: { type: 'json' } })).default,
    erc20Abi: (await import('../src/contracts/abis/ERC20.json', { with: { type: 'json' } })).default
  };
  // TxConfirmModal: what runTx shows is checked, then confirmed (the user's click).
  unregisterPresenter = M.txConfirm.setTxConfirmPresenter(async (details) => {
    confirmations.push(details);
    assert.equal(details.chainId, 100);
    assert.equal(details.chainName, 'Gnosis');
    assert.equal(lower(details.from), lower(expectedFrom), 'the modal shows the acting wallet');
    assert.equal(details.accountKind, 'software');
    assert.ok(details.decoded, `${details.fn}: the call is decoded from the data`);
    assert.ok(BigInt(details.gasLimit) > 0n && BigInt(details.maxFeePerGas) > 0n);
    return true;
  });
});

after(() => {
  if (skip) return;
  unregisterPresenter();
  M?.softWallet.lock();
  for (const actor of [S.A, S.U, S.B]) actor?.cleanup();
  route?.restore();
});

/** Logs `actor` in (keystore), makes it the visitor, and returns the chain slice for its session. */
async function as(actor) {
  await M.app.loginAs(actor);
  route.setVisitor(actor.visitor);
  expectedFrom = actor.address;
  return M.app.chainApp(S.config, M.app.sessionOf(actor));
}

const resolveKey = () => M.checks.makeKeyResolver({ resolveDidDocument: sites.resolveDidDocument, fetchText: sites.fetchText });

/** His "Sign with my Gaia-X Identity and Request Access" (DataSpaceAdhesionView handleSignAdhesion). */
async function requestAdhesion(app, actor, signer, spaceId) {
  const entry = await M.agreements.fetchAndVerify(spaceId);
  const space = app.data.adhesionSpaces[spaceId];
  const name = M.checks.DATA_SPACE_LIST.find((s) => s.id === spaceId).name;
  const gate = M.checks.participantGate({
    walletAddress: actor.address, registryConfigured: true, space, spaceName: name,
    agreement: M.agreements.getAgreement(spaceId), agreementCheck: { status: 'ok' },
    certLoaded: true, hasSigner: true, didWeb: actor.did,
    activeRequest: M.checks.latestRequestOf(app.data.adhesionRequests, spaceId, actor.address), consent: true
  });
  assert.equal(gate.ready, true, gate.reason);
  assert.ok(M.checks.registryAgreementMatches(space, entry), 'the registry pins the agreement shown');
  const payload = M.credentialSet.buildAdhesionVc({
    domain: actor.domain,
    space: spaceId,
    agreement: { url: entry.url || APP_PATH, sha256: entry.sha256, title: entry.title },
    form: { spaceName: name, walletAddress: actor.address, orgName: `E2E ${actor.name}` },
    did: actor.did,
    origin: SITE_ORIGIN
  });
  const adhesionJwt = await M.crypto.createVcJwtWith({ signer, certPem: actor.certPem, payload });
  const result = await app.slice.registry.submitAdhesionRequest(spaceId, { adhesionJwt, agreementSha256: entry.sha256 });
  assert.equal(result.event?.name, 'AdhesionRequested');
  const request = M.checks.latestRequestOf(app.data.adhesionRequests, spaceId, actor.address);
  assert.equal(request?.status, 'Pending');
  assert.equal(request.id, Number(result.event.values.id));
  assert.equal(request.adhesionVC.jwt, adhesionJwt);
  assert.equal(request.adhesionVC.sha256Matches, true);
  return { request, adhesionJwt, result };
}

/** The Authority's "Approve & Co-sign" (DataSpaceAdhesionView handleApprove + decisionJwt). */
async function approveAsAuthority(app, request) {
  const { U } = S;
  const space = app.data.adhesionSpaces[request.spaceName];
  const check = await M.checks.checkRequest(request, { space, resolveKey: resolveKey() });
  assert.equal(check.adhesion.status, 'valid', check.adhesion.error);
  const gate = M.checks.approvalGate({
    space, isAuthority: app.slice.registry.isGovernanceAuthority(request.spaceName),
    authorityIsSafe: app.slice.registry.authorityIsSafe(request.spaceName), safeSigner: false,
    didWeb: U.did, certLoaded: true, hasSigner: true, request, adhesionCheck: check.adhesion
  });
  assert.equal(gate.canApprove, true, gate.reason);
  assert.equal(gate.via, 'wallet');
  const payload = M.credentialSet.buildApprovalVc({
    authorityDid: space.authorityDid, space: request.spaceName, requestId: request.id,
    applicantDid: gate.applicantDid, adhesionSha256: M.checks.stripHex(request.adhesionSha256),
    decision: 'Approved', spaceDisplayName: M.checks.DATA_SPACE_LIST.find((s) => s.id === request.spaceName).name
  });
  const approvalJwt = await M.crypto.createVcJwtWith({ signer: S.uSigner, certPem: U.certPem, payload });
  const result = await app.slice.registry.approveAdhesionRequest(request.id, { approvalJwt });
  assert.equal(result.event?.name, 'AdhesionApproved');
  return { result, approvalJwt };
}

const requestById = (app, id) => app.data.adhesionRequests.find((r) => r.id === id);
const proposalById = (app, id) => app.data.daoProposals.find((p) => p.id === id);

step('1 config: /signerapp/api/config names the local deployment on chain 100', async () => {
  S.config = await M.config.getConfig();
  const chain100 = S.config.chains[100];
  assert.equal(S.config.defaultChainId, 100);
  for (const key of ['credentialsStorage', 'dataSpaceRegistry', 'dataSpaceDao', 'credentialRegistry', 'dataRegistry', 'usdc']) {
    assert.match(String(chain100.contracts[key]), /^0x[0-9a-fA-F]{40}$/, `${key} configured`);
  }
  if (fs.existsSync(DEPLOYMENT)) {
    const deployed = JSON.parse(fs.readFileSync(DEPLOYMENT, 'utf8'));
    for (const [key, address] of Object.entries(deployed.contracts)) assert.equal(lower(chain100.contracts[key]), lower(address), key);
    assert.equal(chain100.deployBlock, deployed.deployBlock);
  }
  assert.equal(S.config.spaces['empower-x'].agreementSha256, M.agreements.getAgreement('empower-x').sha256);
  assert.equal(await M.rpc.rpc(100, 'eth_chainId', []), '0x64', 'the relay reaches the chain-100 upstream (anvil)');
  assert.deepEqual(M.contracts.invalidContractAddresses(S.config, 100), {});
});

step('2 keystore wallets (his Create flow) funded by anvil', async () => {
  const empowerX = M.contracts.bindings(S.config, 100).dataSpaceRegistry;
  route.setVisitor(visitorAddress());
  const authorityDid = (await empowerX.getSpace('empower-x')).authorityDid;
  const authorityDomain = M.crypto.parseCredentialsDid(authorityDid)?.domain;
  assert.ok(authorityDomain, `the local EMPOWER-X authorityDid is a did:web (${authorityDid})`);
  S.A = await M.app.makeActor('applicant', 'applicant.localhost', { sites, visitor: visitorAddress() });
  S.U = await M.app.makeActor('authority', authorityDomain, { sites, visitor: visitorAddress() });
  S.B = await M.app.makeActor('member', 'member.localhost', { sites, visitor: visitorAddress() });
  assert.equal(S.U.did, authorityDid);
  for (const actor of [S.A, S.U, S.B]) {
    assert.equal(actor.fileName, `keystore-${getAddress(actor.address)}.json`);
    await chain.setBalance(actor.address, XDAI);
  }
  // The new wallet is not held until its file is opened (his Create → Import).
  assert.notEqual(M.softWallet.current()?.address, S.A.address);
  const app = await as(S.A);
  assert.equal(M.softWallet.current().address, S.A.address);
  assert.equal(app.data.balances.childXDaiBalance, formatEther(XDAI), 'balance read through the relay');
  assert.equal(app.data.balances.xDaiBalance, null, 'no extension wallet in this session');
  assert.deepEqual(app.data.errors, {});
});

step('3 his setKey (AES-256-GCM with the Vault Key), getKey, recover; setPem/getPem; delete (CredentialsStorage)', async () => {
  const { A } = S;
  const app = await as(A);
  assert.equal(M.chainKey.hasSessionKey(A.address), true, 'the keystore login unlocked the Vault Encryption Key');
  const vault = M.vault.createVaultController();
  vault.setSession(M.app.sessionOf(A));
  await vault.api.importGaiaKey(A.keyPem());
  const before = confirmations.length;
  const saved = await vault.api.saveKeyToChain();
  assert.match(saved.hash, /^0x[0-9a-f]{64}$/);
  assert.equal(confirmations.length, before + 1, 'one TxConfirmModal');
  const shown = confirmations.at(-1);
  assert.equal(shown.contractName, 'CredentialsStorage');
  assert.equal(shown.writesData, false, 'his save shows no "public and permanent" notice');
  assert.equal(lower(shown.to), lower(S.config.chains[100].contracts.credentialsStorage));

  // getKey through the chain slice: his record "iv.tag.ciphertext", AES-256-GCM, no key material.
  const record = await app.slice.storage.getKey(A.address);
  assert.equal(record.encType, 'AES-256-GCM');
  assert.match(record.keyType, /^secp(256|384)r1$/);
  assert.equal(M.chainKey.isRecord(record.keyData), true);
  assert.doesNotMatch(record.keyData, /PRIVATE KEY|"d"\s*:/);
  // His key derivation (deriveAes256Key with the keystore key's "aes256" signature, his
  // software-wallet path) gives the AES key that opens it.
  const { keyHex } = M.b4.deriveAes256Key(null, null, M.softWallet.signVaultSeed());
  const [iv, tag, ct] = record.keyData.split('.').map((x) => Buffer.from(x, 'base64'));
  const decipher = nodeCrypto.createDecipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv);
  decipher.setAuthTag(tag);
  assert.match(Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8'), /^-----BEGIN PRIVATE KEY-----/);

  // A new tab of the same login recovers it; the key is the certificate's.
  const tab = M.vault.createVaultController();
  tab.setSession(M.app.sessionOf(A));
  await tab.api.recoverKeyFromChain();
  const opened = tab.api.getSigner();
  assert.ok(opened, 'the recovered key is loaded');
  assert.equal(tab.getSnapshot().keySource, 'chain');
  assert.equal(M.crypto.samePublicKey(opened.publicJwk, M.crypto.extractJwkFromCertificate(A.certPem)), true);
  S.aSigner = opened; // A signs the adhesion with the key recovered from the chain

  vault.api.clearKey();

  // B (its own visitor, so A's relay budget stays for the 30 s poll of step 7): his setPem with the
  // fullchain and DID encrypted, read back decrypted, his delete; and his key delete, setKey("", "", "").
  const { B } = S;
  const appB = await as(B);
  assert.equal(M.chainKey.hasSessionKey(B.address), true);
  assert.equal(M.chainKey.hasSessionKey(A.address), false, 'the next login forgot A\'s key');
  await appB.slice.storage.setPem(B.certPem, B.did);
  const raw = await appB.slice.storage.getPem(B.address);
  assert.equal(raw.encType, 'AES-256-GCM');
  assert.doesNotMatch(`${raw.pemData}${raw.did}`, /CERTIFICATE|did:web/);
  const read = await appB.slice.storage.readPem(B.address);
  assert.equal(read.readable, true);
  assert.equal(read.pemData.trim(), B.certPem.trim());
  assert.equal(read.did, B.did);
  await appB.slice.storage.deletePem();
  assert.equal((await appB.slice.storage.getPem(B.address)).empty, true);
  const vaultB = M.vault.createVaultController();
  vaultB.setSession(M.app.sessionOf(B));
  await vaultB.api.importGaiaKey(B.keyPem());
  await vaultB.api.saveKeyToChain();
  assert.equal((await appB.slice.storage.getKey(B.address)).encType, 'AES-256-GCM');
  await vaultB.api.deleteKeyFromChain();
  assert.equal((await appB.slice.storage.getKey(B.address)).empty, true);
  vaultB.api.clearKey();
});

step('4 adhesion request to EMPOWER-X with the signed adhesion JWT', async () => {
  const app = await as(S.A);
  const { request } = await requestAdhesion(app, S.A, S.aSigner, 'empower-x');
  assert.equal(lower(request.participantAddress), lower(S.A.address));
  assert.equal(request.participantDid, S.A.did);
  assert.equal(request.spaceName, 'empower-x');
  const check = await M.checks.checkRequest(request, { space: app.data.adhesionSpaces['empower-x'], resolveKey: resolveKey() });
  assert.equal(check.adhesion.status, 'valid', check.adhesion.error);
  assert.equal(check.adhesion.did, S.A.did);
  assert.equal(check.approval.status, 'none');
  assert.equal(confirmations.at(-1).fn, 'requestAdhesion(bytes32,bytes32,string)');
  S.aRequest = request;
});

step('5 the Authority approves with its approval VC (Approve & Co-sign)', async () => {
  const { U } = S;
  // Operator: the registry owner names U the EMPOWER-X authority (in production: the Safe).
  const registry = S.config.chains[100].contracts.dataSpaceRegistry;
  const owner = await chain.deployer();
  const current = await M.contracts.bindings(S.config, 100).dataSpaceRegistry.getSpace('empower-x');
  await chain.sendFrom(owner, registry, encode(M.registryAbi, 'configureSpace', [
    current.spaceId, U.address, current.agreementSha256, current.agreementUri, 0, current.authorityDid, true
  ]));
  S.uSigner = await U.tabSigner();

  const app = await as(U);
  assert.equal(app.slice.registry.isGovernanceAuthority('empower-x'), true);
  assert.equal(app.slice.registry.authorityIsSafe('empower-x'), false);
  const request = requestById(app, S.aRequest.id);
  assert.equal(request.status, 'Pending');
  const { result, approvalJwt } = await approveAsAuthority(app, request);
  S.aApproval = result;
  const approved = requestById(app, request.id);
  assert.equal(approved.status, 'Approved');
  assert.equal(approved.govApprovalVC.jwt, approvalJwt);
  assert.equal(approved.govApprovalVC.sha256Matches, true);
  const check = await M.checks.checkRequest(approved, { space: app.data.adhesionSpaces['empower-x'], resolveKey: resolveKey() });
  assert.equal(check.adhesion.status, 'valid', check.adhesion.error);
  assert.equal(check.approval.status, 'valid', check.approval.error);
  assert.equal(check.approval.did, U.did);
});

step('6 the approval minted the applicant 1 DAO token', async () => {
  const dao = S.config.chains[100].contracts.dataSpaceDao;
  const minted = M.txFlow.findEvent(S.aApproval.receipt, dao, { abi: M.daoAbi, name: 'Transfer' });
  assert.ok(minted, 'a DAO Transfer in the approval receipt');
  assert.equal(minted.values.from, ZERO);
  assert.equal(lower(minted.values.to), lower(S.A.address));
  assert.equal(minted.values.value, 1n);
  const app = await as(S.A);
  assert.equal(app.data.daoTokenBalance, 1);
  assert.equal(app.data.daoBalances[lower(S.A.address)], 1);
  assert.equal(app.slice.registry.isSpaceApproved('empower-x'), true);
  assert.equal(await app.b.dataSpaceRegistry.isApproved('empower-x', S.A.address), true);
});

step('7 his poll: create, vote, results', async () => {
  const app = await as(S.A);
  const created = await app.slice.dao.createDaoProposal('E2E budget poll', ['Yes', 'No', 'Abstain'], 30);
  assert.equal(created.event?.name, 'ProposalCreated');
  const id = Number(created.event.values.id);
  let p = proposalById(app, id);
  assert.equal(p.kind, 'Poll');
  assert.deepEqual(p.options, ['Yes', 'No', 'Abstain']);
  assert.equal(p.duration, 30);
  assert.equal(lower(p.creator), lower(S.A.address));
  const voted = await app.slice.dao.voteOnProposal(id, 0);
  assert.equal(voted.event?.name, 'Voted');
  p = proposalById(app, id);
  assert.deepEqual(p.votes, { [lower(S.A.address)]: 0 });
  assert.deepEqual(p.tally, [1, 0, 0]);
  assert.deepEqual(await app.b.dataSpaceDao.results(id), [1, 0, 0]);
  assert.equal(await app.b.dataSpaceDao.hasVoted(id, S.A.address), true);
  // A second vote fails at the estimate: nothing is shown or sent (N-D2).
  const before = confirmations.length;
  await assert.rejects(app.slice.dao.voteOnProposal(id, 1), (err) => err.name === 'TxError' && err.code === 'reverted');
  assert.equal(confirmations.length, before);
  // A non-holder cannot open a poll (N-D1).
  const appB = await as(S.B);
  await assert.rejects(appB.slice.dao.createDaoProposal('Not a holder', ['Yes', 'No'], 30), (err) => err.code === 'reverted');
  S.pollId = id;
});

step('8 Admission proposal in the Dao-mode space (REGENAG-X) executed', async () => {
  const { A, B, U } = S;
  let app = await as(B);
  assert.equal(app.data.adhesionSpaces['regenag-x'].mode, 'Dao');
  S.bSigner = await B.tabSigner();
  const { request, adhesionJwt } = await requestAdhesion(app, B, S.bSigner, 'regenag-x');
  S.bRegenJwt = adhesionJwt;

  app = await as(A);
  const min = app.data.daoInfo.minDecisionDuration;
  assert.ok(min >= 10, 'decision votes last at least the contract minimum');
  await assert.rejects(app.slice.dao.createDaoProposal('Too short', [], min - 1, 'Admission', request.id), /at least/);
  const created = await app.slice.dao.createDaoProposal(`Admit ${B.did}`, [], min, 'Admission', request.id);
  const id = Number(created.event.values.id);
  let p = proposalById(app, id);
  assert.equal(p.kind, 'Admission');
  assert.equal(p.requestId, request.id);
  assert.deepEqual(p.options, [...M.contracts.ADMISSION_OPTIONS]);
  assert.equal(Number(await app.b.dataSpaceDao.openAdmissionOf(request.id)), id, 'one open vote per request');
  await app.slice.dao.voteOnProposal(id, 0);
  // Still open: execute is refused at the estimate.
  await assert.rejects(app.slice.dao.executeDaoProposal(id), (err) => err.code === 'reverted');
  await chain.increaseTime(min + 1);

  app = await as(U); // anyone may execute once the vote ended
  const executed = await app.slice.dao.executeDaoProposal(id);
  assert.equal(executed.event?.name, 'Executed');
  assert.equal(executed.event.values.approved, true);
  p = proposalById(app, id);
  assert.equal(p.executed, true);
  assert.equal(p.approved, true);
  const decided = requestById(app, request.id);
  assert.equal(decided.status, 'Approved');
  assert.equal(await app.b.dataSpaceRegistry.isApproved('regenag-x', B.address), true);
  assert.equal(await app.b.dataSpaceDao.balanceOf(B.address), 1, 'admission by vote mints too');
  const check = await M.checks.checkRequest(decided, { space: app.data.adhesionSpaces['regenag-x'], resolveKey: resolveKey() });
  assert.equal(check.adhesion.status, 'valid', check.adhesion.error);
  assert.equal(check.approval.status, 'none', 'a Dao-mode decision carries no Authority credential');
});

step('9 removal and the burn rule: kept while in another space, burned on leaving the last', async () => {
  const { A, B, U } = S;
  // B joins EMPOWER-X too (2 spaces, 2 tokens).
  let app = await as(B);
  const { request } = await requestAdhesion(app, B, S.bSigner, 'empower-x');
  app = await as(U);
  await approveAsAuthority(app, requestById(app, request.id));
  assert.equal(await app.b.dataSpaceDao.balanceOf(B.address), 2);

  // The Authority removes B from EMPOWER-X: still a member of REGENAG-X, so nothing is burned (J19).
  const removed = await app.slice.registry.removeAdhesionMember('empower-x', B.address, 'e2e: leaves EMPOWER-X');
  assert.equal(removed.event?.name, 'MemberRemoved');
  assert.equal(requestById(app, request.id).status, 'Removed');
  assert.equal(await app.b.dataSpaceRegistry.isApproved('empower-x', B.address), false);
  assert.equal(await app.b.dataSpaceRegistry.isApproved('regenag-x', B.address), true);
  assert.equal(await app.b.dataSpaceDao.balanceOf(B.address), 2, 'no burn while B is in another space');
  // In the Dao-mode space the Authority is not the decider.
  await assert.rejects(app.slice.registry.removeAdhesionMember('regenag-x', B.address, 'not the decider'), (err) => err.code === 'reverted');

  // A Removal vote takes B out of REGENAG-X, its last space: all its tokens are burned.
  app = await as(A);
  const min = app.data.daoInfo.minDecisionDuration;
  const created = await app.slice.dao.createDaoProposal(`Remove ${B.did}`, [], min, 'Removal', { space: 'regenag-x', member: B.address });
  const id = Number(created.event.values.id);
  const p = proposalById(app, id);
  assert.equal(p.kind, 'Removal');
  assert.equal(p.removal.spaceName, 'regenag-x');
  assert.equal(lower(p.removal.member), lower(B.address));
  assert.deepEqual(p.options, [...M.contracts.REMOVAL_OPTIONS]);
  await app.slice.dao.voteOnProposal(id, 0);
  await chain.increaseTime(min + 1);
  app = await as(U);
  const executed = await app.slice.dao.executeDaoProposal(id);
  assert.equal(executed.event.values.approved, true);
  assert.equal(await app.b.dataSpaceRegistry.isApproved('regenag-x', B.address), false);
  assert.equal(await app.b.dataSpaceDao.balanceOf(B.address), 0, 'burned on leaving the last space');
  const burned = M.txFlow.findEvent(executed.receipt, S.config.chains[100].contracts.dataSpaceDao, { abi: M.daoAbi, name: 'Transfer' });
  assert.equal(burned?.values.to, ZERO);
  assert.equal(burned.values.value, 2n);

  // The Authority removes A from EMPOWER-X, A's only space: burned.
  const removedA = await app.slice.registry.removeAdhesionMember('empower-x', A.address, 'e2e: end of membership');
  assert.equal(removedA.event?.name, 'MemberRemoved');
  assert.equal(await app.b.dataSpaceDao.balanceOf(A.address), 0);
  assert.equal(requestById(app, S.aRequest.id).status, 'Removed');
});

step('10 GaiaX registries: register and delete a credential and a data record', async () => {
  const { B } = S;
  const app = await as(B);
  const jwt = S.bRegenJwt;
  const h = M.contracts.hashKeyOf(jwt);
  const cid = `${B.location.baseUrl}${M.credentialSet.adhesionFile('regenag-x')}`;
  const reg = await app.slice.gaiax.registerCredentialOnChain(h, cid, 0);
  assert.equal(reg.event?.name, 'CredentialRegistered');
  assert.ok(app.data.registeredCredentials.some((r) => r.hashKey === h), 'listed from events');
  assert.equal((await app.slice.gaiax.getCredential(B.address, h)).exists, true);
  const del = await app.slice.gaiax.deleteCredentialOnChain(h);
  assert.equal(del.event?.name, 'CredentialDeleted');
  assert.equal(app.data.registeredCredentials.some((r) => r.hashKey === h), false);
  assert.equal((await app.slice.gaiax.getCredential(B.address, h)).exists, false);

  const data = await app.slice.gaiax.registerData(h, jwt, false);
  assert.equal(data.event?.name, 'DataRegistered');
  assert.equal(app.data.registeredData.find((r) => r.hashKey === h)?.data, jwt);
  assert.equal((await app.slice.gaiax.getData(B.address, h)).data, jwt);
  const gone = await app.slice.gaiax.deleteData(h);
  assert.equal(gone.event?.name, 'DataDeleted');
  assert.equal(app.data.registeredData.some((r) => r.hashKey === h), false);
});

step('11 USDC (mock) transfer from the software wallet', async () => {
  const { A, U } = S;
  const usdc = S.config.chains[100].contracts.usdc;
  // Operator: the deployer holds the mock's supply and sends A 5 USDC.
  await chain.sendFrom(await chain.deployer(), usdc, encode(M.erc20Abi, 'transfer', [A.address, 5_000_000n]));
  const app = await as(A);
  assert.deepEqual(app.data.usdcCheck, { ok: true, decimals: 6, symbol: 'USDC' });
  assert.equal(app.data.balances.childUsdcBalance, '5.0');
  const before = await app.b.erc20.balanceOf(U.address);
  const sent = await app.slice.transferUsdc(U.address, '1.5', 'child');
  assert.equal(sent.event?.name, 'Transfer');
  assert.equal(lower(sent.event.values.to), lower(U.address));
  assert.equal(sent.event.values.value, 1_500_000n);
  assert.equal(confirmations.at(-1).args.find((a) => a.name === 'value' || a.name === 'amount')?.described, '1.5 USDC');
  assert.equal(app.data.balances.childUsdcBalance, '3.5');
  assert.equal(await app.b.erc20.balanceOf(U.address) - before, 1_500_000n);
});

step('12 the relay refuses a contract that is not allowlisted', async () => {
  const { B } = S;
  const app = await as(B);
  const calldata = encode(M.erc20Abi, 'transfer', [B.address, 1n]);
  const refused = (err) => err.name === 'RpcError' && err.status === 403;
  // A read.
  await assert.rejects(M.rpc.rpc(100, 'eth_call', [{ to: NOT_ALLOWLISTED, data: calldata }, 'latest']), refused);
  // A write through runTx: refused at the estimate, before the modal.
  const nonce = await M.rpc.rpc(100, 'eth_getTransactionCount', [B.address, 'latest']);
  const shown = confirmations.length;
  await assert.rejects(app.slice.sendTx({
    to: NOT_ALLOWLISTED, data: calldata, value: 0n,
    describe: { contractName: 'Not allowlisted', fn: 'transfer(address,uint256)', args: [B.address, 1n], writesData: false }
  }), refused);
  assert.equal(confirmations.length, shown, 'no TxConfirmModal for a refused call');
  // A transaction signed by the wallet itself, to that contract or to an owner-only function.
  const fees = { chainId: 100, nonce: Number(BigInt(nonce)), gasLimit: 200_000n, maxFeePerGas: 10n ** 10n, maxPriorityFeePerGas: 10n ** 9n, value: 0n };
  const raw = await M.softWallet.signTransaction({ ...fees, to: NOT_ALLOWLISTED, data: calldata });
  await assert.rejects(M.rpc.rpc(100, 'eth_sendRawTransaction', [raw]), refused);
  const registry = S.config.chains[100].contracts.dataSpaceRegistry;
  const space = await app.b.dataSpaceRegistry.getSpace('empower-x');
  const ownerOnly = new Interface(M.registryAbi).encodeFunctionData('configureSpace', [
    space.spaceId, B.address, space.agreementSha256, space.agreementUri, 0, space.authorityDid, true
  ]);
  const raw2 = await M.softWallet.signTransaction({ ...fees, to: registry, data: ownerOnly });
  await assert.rejects(M.rpc.rpc(100, 'eth_sendRawTransaction', [raw2]), refused);
  assert.equal(await M.rpc.rpc(100, 'eth_getTransactionCount', [B.address, 'latest']), nonce, 'nothing was sent');
  assert.equal(lower((await app.b.dataSpaceRegistry.getSpace('empower-x')).authority), lower(S.U.address));
});

step('the app fetched only /signerapp/api/* and /agreements/*', (t) => {
  assert.ok(route.requests.length > 0);
  const relay = route.requests.filter((u) => u === '/signerapp/api/rpc').length;
  t.diagnostic(`${route.requests.length} app requests (${relay} to the rpc relay), ${confirmations.length} TxConfirmModal confirmations, ${Math.round(route.stats.waitedMs / 1000)} s paced under the per-visitor relay limit`);
  for (const url of route.requests) assert.match(url, /^\/(signerapp\/api\/|agreements\/)/);
});
