// Chain slice (§3.2, §3.7 of docs/RESTORE-SPEC.md): balances, transfers and the contract bindings
// (DAO, data-space registry, CredentialsStorage, his two Gaia-X registries). Owner: F6.
//
// Shared state lives only on-chain (I11): everything here is read through /signerapp/api/rpc (event
// lists from the configured deployBlock, in 50 000-block pages) and every write goes through runTx
// (TxConfirmModal, chain re-check, receipt + event, I9/I10). Reads run when the configuration or the
// wallet changes; nothing is signed or sent without a click (I3). A contract whose address is null
// in /config reports configured:false and its actions throw "contract not configured" (D15).
//
// Returned shape (his names from b4 inside each group; compat.js spreads balances/dao/registry/gaiax):
//   { configured, chainId, contracts: {key: address|null}, loading, error, errors, refresh() (settles when
//     the reload it starts has finished; `loading` is true until then),
//     sendTx(txRequest, {from?, expectEvent?}),
//     balances: { xDaiBalance, usdcBalance, childXDaiBalance, childUsdcBalance },
//     refreshBalances(), transferXdai(to, amount, from), transferUsdc(to, amount, from), usdcCheck,
//     dao: { daoConfigured, daoProposals, daoTokenBalance, daoInfo, daoBalances ({lowercase member: n}),
//            (each open proposal the login identity has not voted on carries snapshotBalance: its
//             balanceAt(identity, created.blockNumber - 1), J6; null when unread)
//            createDaoProposal(title, options, durationSeconds, kind?, target?),
//              kind 'Poll' (his) | 'Admission' (target = requestId) | 'Removal' (target = {space, member}),
//            voteOnProposal(id, optionIndex), transferDaoTokens(to, n), executeDaoProposal(id) },
//     registry: { registryConfigured, adhesionRequests, adhesionSpaces, submitAdhesionRequest(space, form),
//                 approveAdhesionRequest(id, {approvalJwt}?), rejectAdhesionRequest(id, reason, {approvalJwt}?),
//                 removeAdhesionMember(space, member, reason), isSpaceApproved(space), isGovernanceAuthority(space),
//                 authorityIsSafe(space), approveAdhesionSafeBatch(id, {approvalJwt}), rejectAdhesionSafeBatch(id, reason,
//                 {approvalJwt}), removeAdhesionMemberSafeBatch(space, member, reason) },
//     gaiax: { registriesConfigured, registeredCredentials, registeredData,
//              registerCredentialOnChain(hashKey, cid, encryption), registerCredentialsOnChain(hashKeys, cids, encs),
//              deleteCredentialOnChain(hashKey), registerData(hashKey, text, isEncrypted), deleteData(hashKey),
//              deleteCredentialsOnChain(hashKeys), registerDatasOnChain(hashKeys, texts, encrypted),
//              deleteDatasOnChain(hashKeys), getCredentials(owner, hashKeys), getDatas(owner, hashKeys),
//              getCredential(owner, h), getData(owner, h) },
//     storage: { storageConfigured, storageAddress, getKey(owner), getPem(owner) (as stored, encrypted),
//                readPem(owner) (decrypted with the login's AES key), setPem(pem, did) (his encrypted record), deletePem() } }
//   `from` is his transfer source: 'metamask' (the extension wallet) or 'child' (the software wallet).
//   submitAdhesionRequest(space, { adhesionJwt, agreementSha256? }): the VC-JWT is built and signed by
//   P8 with the certificate key; agreementSha256 defaults to /config spaces.<space>.agreementSha256.
//   A space whose authority is a contract (a Safe, J9 default) cannot approve in the app: no wallet
//   that logs in is the authority, so isGovernanceAuthority() is false; authorityIsSafe(space) tells
//   the view to offer the *SafeBatch() JSON for the Safe's Transaction Builder instead (§9 A8).
//   An EIP-7702-delegated account (code 0xef0100 + address) is an EOA that signs in a wallet, not a
//   Safe: adhesionSpaces[space].authorityCodeKind is 'eoa' | 'delegated' | 'contract' (J9).
//   errors.config names configured addresses that cannot be used (wrong checksum): never thrown
//   during render, the contract counts as not configured.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatEther, formatUnits, parseEther } from 'ethers/utils';
import { rpc as relayRpc } from '../../api/rpc.js';
import { accountsFor } from '../../wallet/evm.js';
import { runTx } from '../../wallet/txFlow.js';
import {
  bindings, setChainContext, contractAddress, invalidContractAddresses, defaultChainIdOf, ContractNotConfiguredError,
  admissionPayload, removalPayload, validateProposal, safeBatchOf
} from '../../contracts/index.js';
import { checkAddress } from '../../contracts/common.js';
import { ENC_TYPE, isRecord, sealForSession, openForSession } from '../../vault/chainKey.js';

export const CONTRACT_KEYS = Object.freeze(['credentialsStorage', 'dataSpaceRegistry', 'dataSpaceDao', 'credentialRegistry', 'dataRegistry', 'usdc']);
export const DEFAULT_SPACES = Object.freeze(['empower-x', 'regenag-x']);

const lower = (a) => (typeof a === 'string' ? a.toLowerCase() : null);

/** Addresses of every contract on the chain (null when not configured). */
export function contractsOf(config, chainId) {
  return Object.fromEntries(CONTRACT_KEYS.map((k) => [k, contractAddress(config, chainId, k)]));
}

/** { config: '<message>' } when a configured address of the chain is unusable (wrong checksum), else {}. */
export function configErrorsOf(config, chainId) {
  const invalid = invalidContractAddresses(config, chainId);
  const messages = CONTRACT_KEYS.filter((k) => invalid[k]).map((k) => invalid[k]);
  return messages.length ? { config: messages.join('; ') } : {};
}

/** The space names to show: /config spaces, else his two spaces. */
export function spacesOf(config) {
  const names = Object.keys(config?.spaces ?? {});
  return names.length ? names : [...DEFAULT_SPACES];
}

/**
 * His getPem record of `owner`, decrypted with the login's AES key (src/vault/chainKey.js):
 * { pemData, did, encType, empty, encrypted, readable, error? }. A record of another wallet stays
 * unreadable (readable: false, pemData/did empty); his PLAIN records are returned as they are.
 */
export async function readPemRecord(record, owner, { open = openForSession } = {}) {
  const base = { encType: record?.encType ?? '', empty: !record?.pemData, encrypted: false, readable: true, pemData: '', did: '' };
  if (base.empty) return base;
  if (record.encType === ENC_TYPE || isRecord(record.pemData)) {
    try {
      const pemData = await open(owner, record.pemData);
      const did = isRecord(record.did) ? await open(owner, record.did) : (record.did || '');
      return { ...base, encrypted: true, pemData, did };
    } catch (err) {
      return { ...base, encrypted: true, readable: false, error: err.message };
    }
  }
  return { ...base, pemData: record.pemData, did: record.did || '' };
}

/** The addresses of a session: main = extension account, child = software wallet, identity = login. */
export function addressesOf(session) {
  const child = session?.softWallet?.address ?? null;
  const identity = session?.walletAddress ?? null;
  const main = session?.extensionAddress ?? (identity && lower(identity) !== lower(child) ? identity : null);
  return { main, child, identity };
}

/** 'eoa' (no code), 'delegated' (EIP-7702 delegation designator 0xef0100…, still an EOA) or 'contract'. */
export function codeKindOf(code) {
  if (typeof code !== 'string' || code === '0x' || code === '0x0' || code === '') return 'eoa';
  return /^0xef0100/i.test(code) ? 'delegated' : 'contract';
}

/** At most this many eth_calls per relay batch request (src/api/rpc.js MAX_BATCH). */
const CALLS_PER_BATCH = 20;

/** The addresses the DAO view lists as members: space authorities, Approved/Removed applicants (lowercase, unique). */
export function daoMemberAddresses(spaceEntries = [], requests = []) {
  const out = new Set();
  for (const [, s] of spaceEntries) if (s?.configured && s.authority) out.add(s.authority.toLowerCase());
  for (const r of requests) {
    if ((r.status === 'Approved' || r.status === 'Removed') && r.participantAddress) out.add(r.participantAddress.toLowerCase());
  }
  return [...out];
}

const settle = async (fn) => {
  try {
    return { ok: true, value: await fn() };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  }
};

/**
 * Reads everything the views show, for one configuration and one wallet. Pure (no React state):
 * used by the hook and by tests with a test transport. Each part fails on its own (errors[part]).
 */
export async function loadChainData({ config, chainId, session, transport, now = Date.now() } = {}) {
  const id = chainId ?? defaultChainIdOf(config);
  const b = bindings(config, id, transport);
  const rpc = transport?.rpc ?? relayRpc;
  const { main, child, identity } = addressesOf(session);
  const contracts = contractsOf(config, id);
  const errors = { ...configErrorsOf(config, id) };
  const take = (part, r, fallback) => {
    if (r.ok) return r.value;
    errors[part] = r.error;
    return fallback;
  };
  const xdai = (addr) => (addr ? settle(async () => formatEther(BigInt(await rpc(id, 'eth_getBalance', [addr, 'latest'])))) : null);
  const usdcBal = (addr) => (addr && contracts.usdc ? settle(async () => formatUnits(await b.erc20.balanceOf(addr), 6)) : null);

  const spaceNames = spacesOf(config);
  const [xMain, xChild, uMain, uChild, usdcCheck, daoInfo, proposals, tokenBalance, requests, spaces, credentials, data] = await Promise.all([
    xdai(main), xdai(child), usdcBal(main), usdcBal(child),
    contracts.usdc ? settle(() => b.erc20.verifyUsdc()) : null,
    contracts.dataSpaceDao ? settle(() => b.dataSpaceDao.info()) : null,
    contracts.dataSpaceDao ? settle(() => b.dataSpaceDao.proposals()) : null,
    contracts.dataSpaceDao && identity ? settle(() => b.dataSpaceDao.balanceOf(identity)) : null,
    contracts.dataSpaceRegistry ? settle(() => b.dataSpaceRegistry.listRequests(null)) : null,
    contracts.dataSpaceRegistry ? settle(() => Promise.all(spaceNames.map(async (name) => {
      const space = await b.dataSpaceRegistry.getSpace(name);
      const approved = identity ? await b.dataSpaceRegistry.isApproved(name, identity) : false;
      // A contract authority (a Safe) decides through its own UI (authorityIsSafe, *SafeBatch).
      const code = space.configured ? await rpc(id, 'eth_getCode', [space.authority, 'latest']) : '0x';
      // An EIP-7702 delegation designator (0xef0100 + address) is an EOA that signs in a wallet (J9).
      const authorityIsContract = typeof code === 'string' && code !== '0x' && code !== '0x0' && code !== '' && !/^0xef0100/i.test(code);
      return [name, { ...space, approved, authorityIsContract, authorityCodeKind: codeKindOf(code) }];
    }))) : null,
    contracts.credentialRegistry && identity ? settle(() => b.gaiaxRegistries.listCredentials(identity)) : null,
    contracts.dataRegistry && identity ? settle(() => b.gaiaxRegistries.listData(identity)) : null
  ]);
  const opt = (part, r, fallback) => (r ? take(part, r, fallback) : fallback);
  const daoProposals = opt('daoProposals', proposals, { proposals: [] }).proposals;
  const adhesionRequests = opt('adhesionRequests', requests, { requests: [] }).requests;
  const spaceEntries = opt('adhesionSpaces', spaces, []);

  // DAO member balances (P7) and each open proposal's voting power at its snapshot (J6).
  const members = contracts.dataSpaceDao ? daoMemberAddresses(spaceEntries, adhesionRequests) : [];
  const me = lower(identity);
  const open = contracts.dataSpaceDao && identity
    ? daoProposals.filter((p) => p.votes?.[me] === undefined && Number(p.endTime) > now && p.created?.blockNumber != null)
    : [];
  const chunks = [];
  for (let i = 0; i < open.length; i += CALLS_PER_BATCH) chunks.push(open.slice(i, i + CALLS_PER_BATCH));
  const [memberBalances, snapshots] = await Promise.all([
    members.length ? settle(() => b.dataSpaceDao.balancesOf(members)) : null,
    Promise.all(chunks.map((chunk) => settle(() => b.dataSpaceDao.balancesAt(identity, chunk.map((p) => Number(p.created.blockNumber) - 1)))))
  ]);
  const daoBalances = memberBalances
    ? Object.fromEntries(take('daoBalances', memberBalances, []).map((n, i) => [members[i], n]))
    : {};
  chunks.forEach((chunk, k) => {
    const r = snapshots[k];
    if (!r.ok) errors.daoSnapshotBalances = r.error;
    chunk.forEach((p, i) => { p.snapshotBalance = r.ok ? r.value[i] : null; });
  });

  return {
    chainId: id,
    contracts,
    errors,
    balances: {
      xDaiBalance: opt('xDaiBalance', xMain, null),
      childXDaiBalance: opt('childXDaiBalance', xChild, null),
      usdcBalance: opt('usdcBalance', uMain, null),
      childUsdcBalance: opt('childUsdcBalance', uChild, null)
    },
    usdcCheck: opt('usdcCheck', usdcCheck, null),
    daoInfo: opt('daoInfo', daoInfo, null),
    daoProposals,
    daoTokenBalance: opt('daoTokenBalance', tokenBalance, 0),
    daoBalances,
    adhesionRequests,
    adhesionSpaces: Object.fromEntries(spaceEntries),
    registeredCredentials: opt('registeredCredentials', credentials, { records: [] }).records,
    registeredData: opt('registeredData', data, { records: [] }).records
  };
}

const EMPTY_DATA = Object.freeze({
  balances: Object.freeze({ xDaiBalance: null, usdcBalance: null, childXDaiBalance: null, childUsdcBalance: null }),
  usdcCheck: null,
  daoInfo: null,
  daoProposals: Object.freeze([]),
  daoTokenBalance: 0,
  daoBalances: Object.freeze({}),
  adhesionRequests: Object.freeze([]),
  adhesionSpaces: Object.freeze({}),
  registeredCredentials: Object.freeze([]),
  registeredData: Object.freeze([]),
  errors: Object.freeze({})
});

/** The account that sends: his `from` ('metamask' | 'child'), else the login identity's account. */
export function pickAccount(accounts, { from, identity } = {}) {
  if (from === 'child') return accounts.child ?? null;
  if (from === 'metamask' || from === 'main') return accounts.main ?? null;
  const all = [accounts.main, accounts.child].filter(Boolean);
  return all.find((a) => lower(a.address) === lower(identity)) ?? all[0] ?? null;
}

/**
 * Builds the slice value from loaded data and an action runner. Pure, for the hook and for tests.
 * `send(txRequest, {from, expectEvent})` runs one write; `refresh()` reloads the reads.
 */
export function chainSliceValue({ config, chainId, session, data = EMPTY_DATA, loading = false, error = null, send, refresh, b }) {
  const id = chainId ?? defaultChainIdOf(config);
  const contracts = contractsOf(config, id);
  const configErrors = configErrorsOf(config, id);
  const { identity } = addressesOf(session);
  const notConfigured = (name) => { throw new ContractNotConfiguredError(name, id); };
  const need = (key, name) => { if (!contracts[key]) notConfigured(name); };
  const after = async (promise) => {
    const result = await promise;
    await refresh?.();
    return result;
  };
  const spaceInfo = (space) => data.adhesionSpaces?.[String(space ?? '').toLowerCase()] ?? null;
  const spaceOfRequest = (requestId) => {
    const r = (data.adhesionRequests ?? []).find((x) => Number(x.id) === Number(requestId));
    if (!r) throw new Error(`Unknown adhesion request ${requestId}.`);
    return r.spaceName;
  };
  /** Safe Transaction Builder JSON of one Authority action, for a space whose authority is a Safe. */
  const authorityBatch = (space, tx, name) => {
    const s = spaceInfo(space);
    if (!s?.configured) throw new Error(`The space ${space} is not configured on chain.`);
    if (s.mode === 'Dao') throw new Error(`The space ${space} is decided by DAO votes, not by its authority.`);
    if (!s.authorityIsContract) throw new Error(`The authority of ${space} is not a Safe: approve with its wallet.`);
    return safeBatchOf([tx], { chainId: id, safe: s.authority, name: `SignerApp: ${name}` });
  };

  const transferXdai = (to, amount, from) => {
    const value = parseEther(String(amount).trim());
    if (value <= 0n) throw new Error('The amount must be positive.');
    const recipient = checkAddress(to, 'recipient');
    return after(send({
      to: recipient, data: '0x', value,
      describe: { contractName: 'xDAI transfer', fn: 'transfer', args: [{ name: 'to', value: recipient }, { name: 'amount', value: `${amount} xDAI` }], writesData: false }
    }, { from }));
  };

  const transferUsdc = async (to, amount, from) => {
    need('usdc', 'USDC');
    const check = data.usdcCheck ?? await b.erc20.verifyUsdc();
    if (!check?.ok) throw new Error(`USDC transfers are disabled: ${check?.reason || 'the token check failed'}.`);
    return after(send(b.erc20.transferTx(to, String(amount), { decimals: check.decimals }), {
      from, expectEvent: b.erc20.expectEvent('Transfer')
    }));
  };

  const daoTx = (tx, eventName) => after(send(tx, { expectEvent: b.dataSpaceDao.expectEvent(eventName) }));
  const regTx = (tx, eventName) => after(send(tx, { expectEvent: b.dataSpaceRegistry.expectEvent(eventName) }));
  const credTx = (tx, eventName) => after(send(tx, { expectEvent: b.gaiaxRegistries.expectCredentialEvent(eventName) }));
  const dataTx = (tx, eventName) => after(send(tx, { expectEvent: b.gaiaxRegistries.expectDataEvent(eventName) }));

  const dao = {
    daoConfigured: Boolean(contracts.dataSpaceDao),
    daoProposals: data.daoProposals,
    daoTokenBalance: data.daoTokenBalance,
    daoInfo: data.daoInfo,
    daoBalances: data.daoBalances ?? {},
    /**
     * His create (title, options, durationSeconds). For Dao-mode spaces: kind 'Admission' with
     * target = requestId, kind 'Removal' with target = { space, member }; both last at least
     * daoInfo.minDecisionDuration.
     */
    createDaoProposal: async (title, options, durationSeconds, kind = 'Poll', target = null) => {
      need('dataSpaceDao', 'DataSpaceDao');
      const decision = kind === 'Admission' || kind === 1 ? 'Admission' : kind === 'Removal' || kind === 2 ? 'Removal' : null;
      if (decision) {
        const min = data.daoInfo?.minDecisionDuration;
        if (min && Number(durationSeconds) < min) throw new Error(`An ${decision} vote lasts at least ${min} seconds.`);
        const payload = decision === 'Admission' ? admissionPayload(target) : removalPayload(target?.space, target?.member);
        return daoTx(b.dataSpaceDao.createProposalTx(title, [], durationSeconds, decision, payload), 'ProposalCreated');
      }
      const limits = data.daoInfo ? { minDuration: data.daoInfo.minDuration, maxDuration: data.daoInfo.maxDuration } : undefined;
      const v = validateProposal(title, options, durationSeconds, limits);
      return daoTx(b.dataSpaceDao.createProposalTx(v.title, v.options, v.durationSeconds), 'ProposalCreated');
    },
    voteOnProposal: async (id, optionIndex) => {
      need('dataSpaceDao', 'DataSpaceDao');
      return daoTx(b.dataSpaceDao.voteTx(id, optionIndex), 'Voted');
    },
    transferDaoTokens: async (to, n) => {
      need('dataSpaceDao', 'DataSpaceDao');
      return daoTx(b.dataSpaceDao.transferTx(to, n), 'Transfer');
    },
    executeDaoProposal: async (id) => {
      need('dataSpaceDao', 'DataSpaceDao');
      return daoTx(b.dataSpaceDao.executeTx(id), 'Executed');
    }
  };

  const registry = {
    registryConfigured: Boolean(contracts.dataSpaceRegistry),
    adhesionRequests: data.adhesionRequests,
    adhesionSpaces: data.adhesionSpaces,
    submitAdhesionRequest: async (space, form = {}) => {
      need('dataSpaceRegistry', 'DataSpaceRegistry');
      const name = String(space ?? '').toLowerCase();
      const agreement = form.agreementSha256 ?? config?.spaces?.[name]?.agreementSha256 ?? null;
      if (!agreement) throw new Error(`No agreement hash for ${name}: cannot request adhesion.`);
      const sha = /^0x/.test(agreement) ? agreement : `0x${agreement}`;
      return regTx(b.dataSpaceRegistry.requestTx(name, form.adhesionJwt, sha), 'AdhesionRequested');
    },
    approveAdhesionRequest: async (requestId, { approvalJwt = '' } = {}) => {
      need('dataSpaceRegistry', 'DataSpaceRegistry');
      return regTx(b.dataSpaceRegistry.approveTx(requestId, approvalJwt), 'AdhesionApproved');
    },
    rejectAdhesionRequest: async (requestId, reason = '', { approvalJwt = '' } = {}) => {
      need('dataSpaceRegistry', 'DataSpaceRegistry');
      return regTx(b.dataSpaceRegistry.rejectTx(requestId, reason, approvalJwt), 'AdhesionRejected');
    },
    removeAdhesionMember: async (space, member, reason = '') => {
      need('dataSpaceRegistry', 'DataSpaceRegistry');
      return regTx(b.dataSpaceRegistry.removeTx(space, member, reason), 'MemberRemoved');
    },
    /** On-chain isApproved of the login address for `space` (his isSpaceApproved). */
    isSpaceApproved: (space) => Boolean(spaceInfo(space)?.approved),
    /** The login address is the space's configured authority (no argument: of any space). */
    isGovernanceAuthority: (space) => {
      if (!identity) return false;
      const list = space == null ? Object.values(data.adhesionSpaces ?? {}) : [spaceInfo(space)];
      return list.some((s) => s?.configured && lower(s.authority) === lower(identity));
    },
    /** The space's authority is a contract (a Safe): decisions go through safe batches, not runTx. */
    authorityIsSafe: (space) => Boolean(spaceInfo(space)?.configured && spaceInfo(space)?.authorityIsContract),
    approveAdhesionSafeBatch: (requestId, { approvalJwt = '' } = {}) => {
      need('dataSpaceRegistry', 'DataSpaceRegistry');
      return authorityBatch(spaceOfRequest(requestId), b.dataSpaceRegistry.approveTx(requestId, approvalJwt),
        `Approve adhesion request ${requestId}`);
    },
    rejectAdhesionSafeBatch: (requestId, reason = '', { approvalJwt = '' } = {}) => {
      need('dataSpaceRegistry', 'DataSpaceRegistry');
      return authorityBatch(spaceOfRequest(requestId), b.dataSpaceRegistry.rejectTx(requestId, reason, approvalJwt),
        `Reject adhesion request ${requestId}`);
    },
    removeAdhesionMemberSafeBatch: (space, member, reason = '') => {
      need('dataSpaceRegistry', 'DataSpaceRegistry');
      return authorityBatch(space, b.dataSpaceRegistry.removeTx(space, member, reason), `Remove ${member} from ${space}`);
    }
  };

  const gaiax = {
    registriesConfigured: Boolean(contracts.credentialRegistry && contracts.dataRegistry),
    registeredCredentials: data.registeredCredentials,
    registeredData: data.registeredData,
    registerCredentialOnChain: async (hashKey, cid, encryption = 1) => {
      need('credentialRegistry', 'GaiaXCredentialRegistry');
      return credTx(b.gaiaxRegistries.registerCredentialTx(hashKey, cid, encryption), 'CredentialRegistered');
    },
    registerCredentialsOnChain: async (hashKeys, cids, encryptions) => {
      need('credentialRegistry', 'GaiaXCredentialRegistry');
      return credTx(b.gaiaxRegistries.registerCredentialsTx(hashKeys, cids, encryptions), 'CredentialRegistered');
    },
    deleteCredentialOnChain: async (hashKey) => {
      need('credentialRegistry', 'GaiaXCredentialRegistry');
      return credTx(b.gaiaxRegistries.deleteCredentialTx(hashKey), 'CredentialDeleted');
    },
    registerData: async (hashKey, text, isEncrypted = false) => {
      need('dataRegistry', 'GaiaXDataRegistry');
      return dataTx(b.gaiaxRegistries.registerDataTx(hashKey, text, isEncrypted), 'DataRegistered');
    },
    deleteData: async (hashKey) => {
      need('dataRegistry', 'GaiaXDataRegistry');
      return dataTx(b.gaiaxRegistries.deleteDataTx(hashKey), 'DataDeleted');
    },
    // His batch writes and reads (P6): "Delete Selected", batch data registration, batch query.
    deleteCredentialsOnChain: async (hashKeys) => {
      need('credentialRegistry', 'GaiaXCredentialRegistry');
      return credTx(b.gaiaxRegistries.deleteCredentialsTx(hashKeys), 'CredentialDeleted');
    },
    registerDatasOnChain: async (hashKeys, texts, encrypted) => {
      need('dataRegistry', 'GaiaXDataRegistry');
      return dataTx(b.gaiaxRegistries.registerDataBatchTx(hashKeys, texts, encrypted), 'DataRegistered');
    },
    deleteDatasOnChain: async (hashKeys) => {
      need('dataRegistry', 'GaiaXDataRegistry');
      return dataTx(b.gaiaxRegistries.deleteDataBatchTx(hashKeys), 'DataDeleted');
    },
    getCredentials: async (owner, hashKeys) => { need('credentialRegistry', 'GaiaXCredentialRegistry'); return b.gaiaxRegistries.getCredentials(owner, hashKeys); },
    getDatas: async (owner, hashKeys) => { need('dataRegistry', 'GaiaXDataRegistry'); return b.gaiaxRegistries.getDatas(owner, hashKeys); },
    getCredential: async (owner, h) => { need('credentialRegistry', 'GaiaXCredentialRegistry'); return b.gaiaxRegistries.getCredential(owner, h); },
    getData: async (owner, h) => { need('dataRegistry', 'GaiaXDataRegistry'); return b.gaiaxRegistries.getData(owner, h); }
  };

  const storage = {
    storageConfigured: Boolean(contracts.credentialsStorage),
    storageAddress: contracts.credentialsStorage,
    getKey: async (owner) => { need('credentialsStorage', 'CredentialsStorage'); return b.credentialsStorage.getKey(owner); },
    getPem: async (owner) => { need('credentialsStorage', 'CredentialsStorage'); return b.credentialsStorage.getPem(owner); },
    /** getPem(owner) decrypted with the login's AES key (his records); see readPemRecord. */
    readPem: async (owner) => {
      need('credentialsStorage', 'CredentialsStorage');
      return readPemRecord(await b.credentialsStorage.getPem(owner), owner);
    },
    /**
     * His setPem(encrypt(fullchain.pem), "AES-256-GCM", encrypt(did)) with the login's AES key (owner's
     * decision 2026-12-14, D9): the PEM as his signer wrote it (trimmed, one final newline).
     */
    setPem: async (pem, did) => {
      need('credentialsStorage', 'CredentialsStorage');
      const owner = session?.walletAddress;
      if (!owner) throw new Error('Connect a wallet first.');
      // Checked in plaintext, before encryption hides it: only a certificate chain and a did:web,
      // never a private key, go to the public chain (setPemTx only sees the ciphertext).
      const text = String(pem || '');
      if (/PRIVATE KEY/.test(text) || /PRIVATE KEY/.test(String(did || ''))) throw new Error('setPem: refusing a private key');
      if (!/-----BEGIN CERTIFICATE-----/.test(text)) throw new Error('setPem: not a certificate chain (fullchain.pem)');
      if (did && !/^did:web:[^\s]+$/.test(String(did))) throw new Error('setPem: the DID must be did:web:<domain>');
      const pemData = await sealForSession(owner, `${text.trim()}\n`);
      const encDid = did ? await sealForSession(owner, String(did)) : '';
      return after(send(b.credentialsStorage.setPemTx(pemData, ENC_TYPE, encDid)));
    },
    /** His "Delete from Blockchain" (C6): setPem('', '', '') overwrites the PEM record with empty values. */
    deletePem: async () => {
      need('credentialsStorage', 'CredentialsStorage');
      return after(send(b.credentialsStorage.setPemTx('', '', '')));
    }
  };

  return {
    configured: CONTRACT_KEYS.some((k) => contracts[k]),
    chainId: id,
    contracts,
    loading,
    error,
    errors: { ...configErrors, ...(data.errors ?? {}) },
    refresh: async () => { await refresh?.(); },
    sendTx: (tx, opts) => after(send(tx, opts)),
    balances: data.balances,
    refreshBalances: async () => { await refresh?.(); },
    transferXdai,
    transferUsdc,
    usdcCheck: data.usdcCheck,
    dao,
    registry,
    gaiax,
    storage
  };
}

/**
 * The hook's `send`: picks the account (his `from`, else the login identity's) and runs the write
 * through runTx (TxConfirmModal, chain re-check, receipt + event). Exported so tests run this exact
 * path with mocks (`accountsFor`, `runTxOptions` such as { allowedChainIds, rpc, pollMs }).
 */
export function makeSend(session, chainId, { accountsFor: accountsForFn = accountsFor, runTxOptions } = {}) {
  return async (tx, { from, expectEvent } = {}) => {
    const accounts = accountsForFn(session);
    const account = pickAccount(accounts, { from, identity: session?.walletAddress });
    if (!account) throw new Error('Connect a wallet first.');
    return runTx({ account, chainId, to: tx.to, data: tx.data, value: tx.value, describe: tx.describe, expectEvent }, runTxOptions);
  };
}

/**
 * The pending refresh() calls of one hook: next() numbers a reload and returns the promise that
 * release(n) settles once the load of generation n (or a later one) has finished.
 */
function reloadTracker() {
  let last = 0;
  let waiters = [];
  return {
    next() {
      last += 1;
      const generation = last;
      const done = new Promise((resolve) => { waiters.push({ generation, resolve }); });
      return { generation, done };
    },
    release(generation) {
      const ready = waiters.filter((w) => w.generation <= generation);
      waiters = waiters.filter((w) => w.generation > generation);
      for (const w of ready) w.resolve();
    },
    releaseAll() {
      const all = waiters;
      waiters = [];
      for (const w of all) w.resolve();
    }
  };
}

// config and session are the slices this one may use (§3.2). `transport` ({ rpc, rpcBatch }) replaces
// the relay client in tests only.
export function useChainSlice({ config, session, transport } = {}) {
  const chains = config?.chains;
  const chainId = config?.defaultChainId ?? 100;
  const spaces = config?.spaces;
  const cfg = useMemo(() => ({ defaultChainId: chainId, chains: chains ?? {}, spaces: spaces ?? {} }), [chainId, chains, spaces]);
  const b = useMemo(() => bindings(cfg, chainId, transport), [cfg, chainId, transport]);

  // The module-level bindings (src/contracts/index.js) follow the loaded configuration.
  useEffect(() => {
    setChainContext(config?.loaded ? { config: cfg, chainId } : null);
  }, [config?.loaded, cfg, chainId]);

  const { main, child, identity } = addressesOf(session);
  const key = `${chainId}|${lower(main)}|${lower(child)}|${lower(identity)}|${JSON.stringify(contractsOf(cfg, chainId))}`;
  const anyConfigured = CONTRACT_KEYS.some((k) => contractAddress(cfg, chainId, k));
  // xDAI balances need no contract (I10): load whenever a contract or a wallet address is there;
  // loadChainData skips each contract read whose address is null.
  const shouldLoad = anyConfigured || Boolean(main || child || identity);
  const [state, setState] = useState({ key: null, generation: 0, data: EMPTY_DATA, error: null });
  const [generation, setGeneration] = useState(0);
  // refresh() promises waiting for the load of their generation (or a later one) to settle; only
  // touched in effects and in refresh(), never read during render.
  const [reloads] = useState(reloadTracker);

  useEffect(() => {
    const release = () => reloads.release(generation);
    if (!shouldLoad) {
      release();
      return undefined;
    }
    let live = true;
    const sessionView = { walletAddress: identity, extensionAddress: main, softWallet: child ? { address: child } : null };
    loadChainData({ config: cfg, chainId, session: sessionView, transport }).then(
      (data) => { if (live) { setState({ key, generation, data, error: null }); release(); } },
      (err) => { if (live) { setState({ key, generation, data: EMPTY_DATA, error: err?.message || String(err) }); release(); } }
    );
    return () => { live = false; };
  }, [key, shouldLoad, cfg, chainId, identity, main, child, generation, transport, reloads]);

  // An unmounted slice releases every pending refresh().
  useEffect(() => () => reloads.releaseAll(), [reloads]);

  /** Reloads every read; settles (never rejects) once that reload has finished, with data or an error. */
  const refresh = useCallback(() => {
    const { generation: next, done } = reloads.next();
    setGeneration(next);
    return done;
  }, [reloads]);

  const send = useMemo(() => makeSend(session, chainId), [session, chainId]);

  const current = state.key === key ? state : { data: EMPTY_DATA, error: null };
  // True until the data of this key and of the last refresh() is in (his Refresh spinner, P5).
  const loading = shouldLoad && (state.key !== key || state.generation !== generation);
  return useMemo(
    () => chainSliceValue({ config: cfg, chainId, session, data: current.data, loading, error: current.error, send, refresh, b }),
    [cfg, chainId, session, current.data, loading, current.error, send, refresh, b]
  );
}
