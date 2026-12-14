// Bindings of Josep's GaiaXCredentialRegistry and GaiaXDataRegistry (§5.1, D27; sources in
// signerapp/contracts/src/). Owner: F6.
// hashKey = 0x + sha256 of the exact published JWT bytes (D27); the "IPFS CID" field holds a typed
// CID or the /.well-known/ https URL (never a generated one); the encryption enum is his hash marking
// (0 none, 1 SHA-256, 2 SHA-512). Caps enforced on-chain and checked here first: batch ≤ 50,
// cid ≤ 512 bytes, data ≤ 8 KiB.
import credentialAbi from './abis/GaiaXCredentialRegistry.json' with { type: 'json' };
import dataAbi from './abis/GaiaXDataRegistry.json' with { type: 'json' };
import { contractOn, contractAddress, ctxOr, sha256Hex, byteLength } from './common.js';

export const CREDENTIAL_KEY = 'credentialRegistry';
export const DATA_KEY = 'dataRegistry';
export const CREDENTIAL_NAME = 'GaiaXCredentialRegistry';
export const DATA_NAME = 'GaiaXDataRegistry';
export const CAPS = Object.freeze({ batch: 50, cidBytes: 512, dataBytes: 8192 });
export const ENCRYPTION = Object.freeze(['NONE', 'SHA256', 'SHA512']);

export const credentialRegistryConfigured = (config, chainId) => contractAddress(config, chainId, CREDENTIAL_KEY) !== null;
export const dataRegistryConfigured = (config, chainId) => contractAddress(config, chainId, DATA_KEY) !== null;
/** Both of his registries have an address. */
export const configured = (config, chainId) => credentialRegistryConfigured(config, chainId) && dataRegistryConfigured(config, chainId);

/** hashKey of a published JWT: 0x + sha256 of its exact bytes (D27). */
export const hashKeyOf = (jwtText) => sha256Hex(String(jwtText));

const hashKey = (h) => {
  if (typeof h !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(h)) throw new Error(`invalid hashKey: ${h}`);
  return h.toLowerCase();
};

const checkBatch = (n) => {
  if (n === 0) throw new Error('empty batch');
  if (n > CAPS.batch) throw new Error(`batch larger than ${CAPS.batch}`);
};

const checkCid = (cid) => {
  const text = String(cid ?? '');
  if (byteLength(text) > CAPS.cidBytes) throw new Error(`CID or URL longer than ${CAPS.cidBytes} bytes`);
  return text;
};

const checkEnc = (enc) => {
  const n = Number(enc);
  if (!Number.isInteger(n) || n < 0 || n > 2) throw new Error('encryption must be 0, 1 or 2');
  return n;
};

const checkData = (data) => {
  const text = String(data ?? '');
  if (byteLength(text) > CAPS.dataBytes) throw new Error(`data longer than ${CAPS.dataBytes} bytes`);
  return text;
};

/** Current records of `owner` from Registered/Deleted events (latest event per hashKey wins). */
async function listFromEvents(contract, registered, deleted, owner, valueOf, opts) {
  const ownerTopic = `0x${owner.toLowerCase().replace(/^0x/, '').padStart(64, '0')}`;
  const { events, toBlock } = await contract.logs([registered, deleted], { ...opts, topicFilter: [ownerTopic] });
  const byKey = new Map();
  for (const ev of events) {
    if (ev.args.owner.toLowerCase() !== owner.toLowerCase()) continue;
    const key = ev.args.hashKey.toLowerCase();
    if (ev.name === deleted) byKey.delete(key);
    else byKey.set(key, { hashKey: key, ...valueOf(ev.args), blockNumber: ev.blockNumber, transactionHash: ev.transactionHash });
  }
  return { records: [...byKey.values()], toBlock };
}

/** The bindings with an explicit chain context { config, chainId, transport? }. */
export function forChain(ctx) {
  const cred = () => contractOn(ctxOr(ctx), { key: CREDENTIAL_KEY, name: CREDENTIAL_NAME, abi: credentialAbi });
  const data = () => contractOn(ctxOr(ctx), { key: DATA_KEY, name: DATA_NAME, abi: dataAbi });
  return {
    get credentialRegistryAddress() { return cred().address; },
    get dataRegistryAddress() { return data().address; },
    credentialRegistryConfigured: () => cred().configured,
    dataRegistryConfigured: () => data().configured,

    // ---- GaiaXCredentialRegistry
    registerCredentialTx(h, cid, enc) {
      return cred().tx('registerCredential', [hashKey(h), checkCid(cid), checkEnc(enc)], { writesData: true });
    },
    registerCredentialsTx(hashKeys, cids, encs) {
      checkBatch(hashKeys.length);
      if (cids.length !== hashKeys.length || encs.length !== hashKeys.length) throw new Error('arrays length mismatch');
      return cred().tx('registerCredentials', [hashKeys.map(hashKey), cids.map(checkCid), encs.map(checkEnc)], { writesData: true });
    },
    deleteCredentialTx(h) {
      return cred().tx('deleteCredential', [hashKey(h)]);
    },
    deleteCredentialsTx(hashKeys) {
      checkBatch(hashKeys.length);
      return cred().tx('deleteCredentials', [hashKeys.map(hashKey)]);
    },
    async getCredential(owner, h) {
      const r = await cred().call('getCredential', [owner, hashKey(h)]);
      return { ipfsCID: r.ipfsCID, encryption: Number(r.encryptionVal), exists: r.exists };
    },
    async getCredentials(owner, hashKeys) {
      checkBatch(hashKeys.length);
      const r = await cred().call('getCredentials', [owner, hashKeys.map(hashKey)]);
      return hashKeys.map((h, i) => ({
        hashKey: h.toLowerCase(), ipfsCID: r.ipfsCIDs[i], encryption: Number(r.encryptionVals[i]), exists: r.existsList[i]
      }));
    },
    /** Credentials currently registered by `owner`, from events. */
    async listCredentials(owner, opts = {}) {
      return listFromEvents(cred(), 'CredentialRegistered', 'CredentialDeleted', owner,
        (a) => ({ ipfsCID: a.ipfsCID, encryption: Number(a.encryption) }), opts);
    },

    // ---- GaiaXDataRegistry
    registerDataTx(h, text, isEncrypted = false) {
      return data().tx('registerData', [hashKey(h), checkData(text), Boolean(isEncrypted)], {
        describeArgs: [hashKey(h), `<${byteLength(text)} bytes of text>`, Boolean(isEncrypted)],
        writesData: true
      });
    },
    registerDataBatchTx(hashKeys, texts, encrypted) {
      checkBatch(hashKeys.length);
      if (texts.length !== hashKeys.length || encrypted.length !== hashKeys.length) throw new Error('arrays length mismatch');
      return data().tx('registerDatas', [hashKeys.map(hashKey), texts.map(checkData), encrypted.map(Boolean)], {
        describeArgs: [hashKeys.map(hashKey), `<${texts.length} texts>`, encrypted.map(Boolean)],
        writesData: true
      });
    },
    deleteDataTx(h) {
      return data().tx('deleteData', [hashKey(h)]);
    },
    deleteDataBatchTx(hashKeys) {
      checkBatch(hashKeys.length);
      return data().tx('deleteDatas', [hashKeys.map(hashKey)]);
    },
    async getData(owner, h) {
      const r = await data().call('getData', [owner, hashKey(h)]);
      return { data: r.base64Data, isEncrypted: r.isEncrypted, exists: r.exists };
    },
    async getDatas(owner, hashKeys) {
      checkBatch(hashKeys.length);
      const r = await data().call('getDatas', [owner, hashKeys.map(hashKey)]);
      return hashKeys.map((h, i) => ({ hashKey: h.toLowerCase(), data: r.base64Datas[i], isEncrypted: r.isEncrypteds[i], exists: r.existsList[i] }));
    },
    /** Data records currently registered by `owner`, from events. */
    async listData(owner, opts = {}) {
      return listFromEvents(data(), 'DataRegistered', 'DataDeleted', owner,
        (a) => ({ data: a.base64Data, isEncrypted: a.isEncrypted }), opts);
    },

    expectCredentialEvent: (name) => cred().expectEvent(name),
    expectDataEvent: (name) => data().expectEvent(name)
  };
}

const current = forChain(null);
export const registerCredentialTx = (h, cid, enc) => current.registerCredentialTx(h, cid, enc);
export const registerCredentialsTx = (hs, cids, encs) => current.registerCredentialsTx(hs, cids, encs);
export const deleteCredentialTx = (h) => current.deleteCredentialTx(h);
export const deleteCredentialsTx = (hs) => current.deleteCredentialsTx(hs);
export const getCredential = (owner, h) => current.getCredential(owner, h);
export const getCredentials = (owner, hs) => current.getCredentials(owner, hs);
export const listCredentials = (owner, opts) => current.listCredentials(owner, opts);
export const registerDataTx = (h, text, isEncrypted) => current.registerDataTx(h, text, isEncrypted);
export const registerDataBatchTx = (hs, texts, encrypted) => current.registerDataBatchTx(hs, texts, encrypted);
export const deleteDataTx = (h) => current.deleteDataTx(h);
export const deleteDataBatchTx = (hs) => current.deleteDataBatchTx(hs);
export const getData = (owner, h) => current.getData(owner, h);
export const getDatas = (owner, hs) => current.getDatas(owner, hs);
export const listData = (owner, opts) => current.listData(owner, opts);
export { credentialAbi, dataAbi };
