// F6: the bindings against the real contracts on a throwaway anvil chain (chain id 100).
// Runs only with F6_ANVIL=1 and Foundry installed (human step H0): it starts its own anvil on a free
// port, deploys with contracts/script/DeployLocal.s.sol (anvil's unlocked accounts, no key here),
// drives every binding through a test transport that talks JSON-RPC to anvil, and stops anvil.
//   cd signerapp && F6_ANVIL=1 node --test test/f6-anvil.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bindings, admissionPayload, removalPayload, hashKeyOf, spaceIdOf } from '../src/contracts/index.js';
import { Wallet } from 'ethers/wallet';
import { vaultKeyFor, encryptRecord, decryptRecord } from '../src/vault/chainKey.js';
import * as b4 from './fixtures/b4/crypto-b4-vault.mjs';

const ENABLED = process.env.F6_ANVIL === '1';
const here = path.dirname(fileURLToPath(import.meta.url));
const CONTRACTS = path.resolve(here, '../contracts');
const FOUNDRY_BIN = path.join(os.homedir(), '.foundry/bin');
const bin = (name) => (fs.existsSync(path.join(FOUNDRY_BIN, name)) ? path.join(FOUNDRY_BIN, name) : name);
const AGREEMENT = '0xb9cf2f62d40abcc779795335361b1f6ea8c4a7b9cfacf8ee91ea846190d71e72';

let anvil;
let url;
let deployment;
let accounts;
let outFile;
let id = 0;

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function call(method, params = []) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params })
  });
  const body = await res.json();
  if (body.error) {
    const err = new Error(body.error.message);
    err.data = body.error.data;
    throw err;
  }
  return body.result;
}

// The relay contract of src/api/rpc.js, served by anvil directly.
const transport = {
  rpc: (chainId, method, params) => {
    assert.equal(chainId, 100);
    return call(method, params);
  },
  rpcBatch: async (chainId, calls) => {
    assert.ok(calls.length <= 20, 'batch of at most 20');
    return Promise.all(calls.map((c) => transport.rpc(chainId, c.method, c.params)));
  }
};

/** Sends a tx request { to, data, value } from an unlocked anvil account; returns the receipt. */
async function send(from, tx) {
  assert.match(tx.to, /^0x[0-9a-fA-F]{40}$/);
  assert.ok(tx.describe?.contractName && tx.describe?.fn, 'every tx request carries describe');
  const hash = await call('eth_sendTransaction', [{ from, to: tx.to, data: tx.data, value: '0x0' }]);
  const receipt = await call('eth_getTransactionReceipt', [hash]);
  assert.equal(receipt.status, '0x1', `${tx.describe.fn} reverted`);
  return receipt;
}

/** The tx must fail: refused at estimation, or mined with status 0. */
async function sendExpectRevert(from, tx) {
  let hash;
  try {
    hash = await call('eth_sendTransaction', [{ from, to: tx.to, data: tx.data, value: '0x0', gas: '0x1e8480' }]);
  } catch {
    return;
  }
  const receipt = await call('eth_getTransactionReceipt', [hash]);
  assert.equal(receipt.status, '0x0', `${tx.describe.fn} should have reverted`);
}

const config = () => ({
  defaultChainId: 100,
  chains: { 100: { contracts: deployment.contracts, deployBlock: deployment.deployBlock } }
});
const b = () => bindings(config(), 100, transport);

before(async () => {
  if (!ENABLED) return;
  const port = await freePort();
  url = `http://127.0.0.1:${port}`;
  anvil = spawn(bin('anvil'), ['--chain-id', '100', '--port', String(port), '--silent'], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try {
      await call('eth_chainId');
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  accounts = await call('eth_accounts');
  outFile = path.join(CONTRACTS, 'deployments', `f6-test-${port}.json`);
  execFileSync(bin('forge'), ['script', 'script/DeployLocal.s.sol', '--rpc-url', url, '--broadcast', '--unlocked', '--sender', accounts[0]], {
    cwd: CONTRACTS,
    env: { ...process.env, DEPLOY_OUT: outFile },
    stdio: 'ignore'
  });
  deployment = JSON.parse(fs.readFileSync(outFile, 'utf8'));
});

after(() => {
  if (anvil) anvil.kill();
  if (outFile && fs.existsSync(outFile)) fs.rmSync(outFile);
  for (const dir of ['broadcast/DeployLocal.s.sol', 'cache/DeployLocal.s.sol']) {
    fs.rmSync(path.join(CONTRACTS, dir), { recursive: true, force: true });
  }
});

const opts = { skip: ENABLED ? false : 'set F6_ANVIL=1 (needs Foundry, H0)' };

test('DeployLocal wrote every address and a deploy block', opts, () => {
  for (const key of ['credentialsStorage', 'dataSpaceRegistry', 'dataSpaceDao', 'credentialRegistry', 'dataRegistry', 'usdc']) {
    assert.match(deployment.contracts[key], /^0x[0-9a-fA-F]{40}$/, key);
  }
  assert.ok(Number.isInteger(deployment.deployBlock));
});

test('CredentialsStorage: his setKey/getKey/delete and setPem/getPem round trip (AES-256-GCM, D7/D9 2026-12-14)', opts, async () => {
  const [, alice] = accounts;
  const cs = b().credentialsStorage;
  assert.deepEqual(await cs.getKey(alice), { keyData: '', encType: '', keyType: '', empty: true });
  // His records under the Vault Encryption Key of a throwaway wallet's "Hello Gaia-x" signature.
  const signature = Wallet.createRandom().signMessageSync('Hello Gaia-x');
  const key = await vaultKeyFor({ sessionSignature: signature });
  const pkcs8 = '-----BEGIN PRIVATE KEY-----\nTESTONLYNOTAKEY\n-----END PRIVATE KEY-----';
  const keyData = await encryptRecord(pkcs8, key);
  await send(alice, cs.setKeyTx(keyData, 'AES-256-GCM', 'secp384r1'));
  const k = await cs.getKey(alice);
  assert.deepEqual(k, { keyData, encType: 'AES-256-GCM', keyType: 'secp384r1', empty: false });
  assert.equal(await decryptRecord(k.keyData, key), pkcs8);
  assert.equal(b4.decryptAes256(k.keyData, signature, null), pkcs8, 'his code opens it');
  await send(alice, cs.deleteKeyTx());
  assert.equal((await cs.getKey(alice)).empty, true);

  const fullchain = '-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n';
  const did = 'did:web:example.com';
  await send(alice, cs.setPemTx(await encryptRecord(fullchain, key), 'AES-256-GCM', b4.encryptAes256(did, signature, null)));
  const p = await cs.getPem(alice);
  assert.equal(p.encType, 'AES-256-GCM');
  assert.equal(await decryptRecord(p.pemData, key), fullchain);
  assert.equal(await decryptRecord(p.did, key), did);
  await send(alice, cs.setPemTx('', '', ''));
  assert.equal((await cs.getPem(alice)).empty, true);
});

test('registry + DAO: adhesion, approval with JWT, token, poll, vote, removal', opts, async () => {
  const [authority, alice, bob] = accounts;
  const { dataSpaceRegistry: reg, dataSpaceDao: dao } = b();
  const space = await reg.getSpace('empower-x');
  assert.equal(space.mode, 'Authority');
  assert.equal(space.enabled, true);
  assert.equal(space.agreementSha256, AGREEMENT);
  assert.equal(space.authority.toLowerCase(), authority.toLowerCase());

  // N-A1 through the binding: the wrong agreement reverts on chain.
  await sendExpectRevert(alice, reg.requestTx('empower-x', 'a.b.c', `0x${'11'.repeat(32)}`));

  const payload = Buffer.from(JSON.stringify({ iss: 'did:web:alice.example', credentialSubject: { 'gx:participantDid': 'did:web:alice.example' } })).toString('base64url');
  const adhesionJwt = `eyJhbGciOiJFUzI1NiJ9.${payload}.c2ln`;
  await send(alice, reg.requestTx('empower-x', adhesionJwt, AGREEMENT));
  let { requests } = await reg.listRequests('empower-x');
  assert.equal(requests.length, 1);
  const r = requests[0];
  assert.equal(r.status, 'Pending');
  assert.equal(r.participantAddress.toLowerCase(), alice.toLowerCase());
  assert.equal(r.participantDid, 'did:web:alice.example');
  assert.equal(r.adhesionVC.jwt, adhesionJwt);
  assert.equal(r.adhesionVC.sha256Matches, true);
  assert.equal(r.spaceName, 'empower-x');

  // N-A2 / N-A3 through the bindings.
  await sendExpectRevert(bob, reg.approveTx(r.id, 'x.y.z'));
  await sendExpectRevert(authority, reg.approveTx(r.id, ''));
  await send(authority, reg.approveTx(r.id, 'eyJhbGciOiJFUzI1NiJ9.e30.c2ln'));
  ({ requests } = await reg.listRequests('empower-x'));
  assert.equal(requests[0].status, 'Approved');
  assert.equal(requests[0].govApprovalVC.sha256Matches, true);
  assert.equal(await reg.isApproved('empower-x', alice), true);
  assert.equal(await reg.requestOf('empower-x', alice), r.id);
  assert.equal(await dao.balanceOf(alice), 1);
  assert.equal((await reg.getRequest(r.id)).status, 'Approved');

  // His poll: create, vote, results; non-holder cannot create (N-D1).
  await sendExpectRevert(bob, dao.createProposalTx('Budget', ['Yes', 'No'], 60));
  await call('evm_mine');
  await send(alice, dao.createProposalTx('Budget', ['Yes', 'No', 'Abstain'], 60));
  let { proposals } = await dao.proposals();
  assert.equal(proposals.length, 1);
  const p = proposals[0];
  assert.deepEqual(p.options, ['Yes', 'No', 'Abstain']);
  assert.equal(p.kind, 'Poll');
  assert.equal(p.duration, 60);
  assert.equal(p.endTime - p.createdAt, 60_000);
  await send(alice, dao.voteTx(p.id, 2));
  await sendExpectRevert(alice, dao.voteTx(p.id, 0)); // N-D2
  ({ proposals } = await dao.proposals());
  assert.deepEqual(proposals[0].votes, { [alice.toLowerCase()]: 2 });
  assert.deepEqual(proposals[0].tally, [0, 0, 1]);
  assert.deepEqual(await dao.results(p.id), [0, 0, 1]);
  assert.equal(await dao.hasVoted(p.id, alice), true);
  const info = await dao.info();
  assert.equal(info.totalSupply, 1);
  assert.equal(info.symbol, 'EMPX-DAO');

  // Removal burns (no other space).
  await send(authority, reg.removeTx('empower-x', alice, 'test removal'));
  ({ requests } = await reg.listRequests('empower-x'));
  assert.equal(requests[0].status, 'Removed');
  assert.equal(await dao.balanceOf(alice), 0);
});

test('Admission proposal in a Dao-mode space decides the request', opts, async () => {
  const [authority, alice, bob, carol] = accounts;
  const { dataSpaceRegistry: reg, dataSpaceDao: dao } = b();
  // Members to vote: bob and carol join EMPOWER-X through the authority.
  for (const who of [bob, carol]) {
    await send(who, reg.requestTx('empower-x', 'eyJ.eyJ.c2ln', AGREEMENT));
    const id = await reg.requestOf('empower-x', who);
    await send(authority, reg.approveTx(id, 'eyJ.eyJ.c2ln'));
  }
  const regen = await reg.getSpace('regenag-x');
  assert.equal(regen.mode, 'Dao');
  // Seeded with the hash the app sends (F7 agreements.json), not a local placeholder.
  const agreements = JSON.parse(fs.readFileSync(new URL('../src/generated/agreements.json', import.meta.url), 'utf8'));
  assert.equal(regen.agreementSha256, `0x${agreements.spaces['regenag-x'].sha256}`);
  await send(alice, reg.requestTx('regenag-x', 'eyJ.eyJ.c2ln', regen.agreementSha256));
  const requestId = await reg.requestOf('regenag-x', alice);
  await call('evm_mine');
  await send(bob, dao.createProposalTx('Admit alice', [], 30, 'Admission', admissionPayload(requestId)));
  const { proposals } = await dao.proposals();
  const adm = proposals.find((x) => x.kind === 'Admission');
  assert.equal(adm.requestId, requestId);
  assert.deepEqual(adm.options, ['Approve', 'Reject']);
  await send(bob, dao.voteTx(adm.id, 0));
  await send(carol, dao.voteTx(adm.id, 0));
  await sendExpectRevert(bob, dao.executeTx(adm.id)); // still open
  await call('evm_increaseTime', [31]);
  await call('evm_mine');
  await send(authority, dao.executeTx(adm.id));
  assert.equal(await reg.isApproved('regenag-x', alice), true);
  const after = (await dao.proposals()).proposals.find((x) => x.id === adm.id);
  assert.equal(after.executed, true);
  assert.equal(after.approved, true);
  const all = (await reg.listRequests(null)).requests;
  assert.ok(all.some((x) => x.spaceId === spaceIdOf('regenag-x') && x.status === 'Approved'));

  // Removal in a Dao-mode space goes through a DAO vote (the authority is not the decider there).
  assert.equal(await dao.balanceOf(alice), 1);
  await sendExpectRevert(authority, reg.removeTx('regenag-x', alice, 'not the decider'));
  await call('evm_mine');
  await send(bob, dao.createProposalTx('Remove alice', [], 30, 'Removal', removalPayload('regenag-x', alice)));
  const rem = (await dao.proposals()).proposals.find((x) => x.kind === 'Removal');
  assert.equal(rem.removal.spaceName, 'regenag-x');
  assert.equal(rem.removal.member.toLowerCase(), alice.toLowerCase());
  await sendExpectRevert(carol, dao.createProposalTx('Remove alice again', [], 30, 'Removal', removalPayload('regenag-x', alice)));
  await send(bob, dao.voteTx(rem.id, 0));
  await send(carol, dao.voteTx(rem.id, 0));
  await call('evm_increaseTime', [31]);
  await call('evm_mine');
  await send(authority, dao.executeTx(rem.id));
  assert.equal(await reg.isApproved('regenag-x', alice), false);
  assert.equal(await dao.balanceOf(alice), 0);
  const removed = (await reg.listRequests('regenag-x')).requests.find((x) => x.participantAddress.toLowerCase() === alice.toLowerCase());
  assert.equal(removed.status, 'Removed');
});

test('his registries: register, batch, list from events, delete', opts, async () => {
  const [, alice] = accounts;
  const g = b().gaiaxRegistries;
  const jwt = 'eyJhbGciOiJFUzI1NiJ9.eyJpZCI6Imh0dHBzOi8vZXhhbXBsZS5jb20vLndlbGwta25vd24vdnAuand0In0.c2ln';
  const h = hashKeyOf(jwt);
  await send(alice, g.registerCredentialTx(h, 'https://example.com/.well-known/vp.jwt', 1));
  const h2 = hashKeyOf(`${jwt}2`);
  await send(alice, g.registerCredentialsTx([h2], ['ipfs://typed-cid'], [0]));
  let { records } = await g.listCredentials(alice);
  assert.deepEqual(records.map((x) => x.hashKey).sort(), [h, h2].sort());
  assert.equal((await g.getCredential(alice, h)).exists, true);
  await send(alice, g.deleteCredentialTx(h));
  ({ records } = await g.listCredentials(alice));
  assert.deepEqual(records.map((x) => x.hashKey), [h2]);
  const many = await g.getCredentials(alice, [h, h2]);
  assert.deepEqual(many.map((x) => x.exists), [false, true]);

  await send(alice, g.registerDataTx(h, jwt, false));
  ({ records } = await g.listData(alice));
  assert.equal(records[0].data, jwt);
  assert.equal((await g.getData(alice, h)).data, jwt);
  await send(alice, g.deleteDataTx(h));
  assert.equal((await g.listData(alice)).records.length, 0);
});

test('USDC: verifyUsdc on the mock, balance and transfer; an address without code fails', opts, async () => {
  const [deployer, alice] = accounts;
  const usdc = b().erc20;
  assert.deepEqual(await usdc.verifyUsdc(), { ok: true, decimals: 6, symbol: 'USDC' });
  const missing = await usdc.verifyUsdc(alice);
  assert.equal(missing.ok, false);
  const other = await usdc.verifyUsdc(deployment.contracts.dataSpaceDao); // a contract, not USDC
  assert.equal(other.ok, false);
  await send(deployer, usdc.transferTx(alice, '1.5'));
  assert.equal(await usdc.balanceOf(alice), 1_500_000n);
});
