// Binding of Josep's CredentialsStorage (already deployed at 0x0289b43Ca55247BE0DB4205F0dF20EE628357617
// on Gnosis, D7/D9; source in signerapp/contracts/src/CredentialsStorage.sol). Owner: F6.
// His contract has no events and no delete: deleteKeyTx() writes empty strings, as his KeysView did
// (history stays on the chain, which the Keys page explains).
import abi from './abis/CredentialsStorage.json' with { type: 'json' };
import { contractOn, contractAddress, ctxOr } from './common.js';

export const KEY = 'credentialsStorage';
export const NAME = 'CredentialsStorage';
/** encType of a v2 key backup (§6.1): the payload is the envelope JSON. */
export const ENC_TYPE_V2 = 'ZX-RC-SCRYPT-A256GCM-v2';
/** encType of b4 records (signature-derived AES key): never decrypted, "treat as exposed" (D7, N-K5). */
export const LEGACY_ENC_TYPE = 'AES-256-GCM';
/** The `v` of an envelope v2 (§6.1, src/vault/envelope.js ENVELOPE_VERSION). */
export const ENVELOPE_V2 = 'signerapp-envelope-2';
const ENVELOPE_FIELDS = Object.freeze(['aad', 'cipher', 'ct', 'kdf', 'v']);

/**
 * Refuses anything but a sealed v2 envelope (§6.1, D7) before it is written to a public chain for
 * good (I8): encType must be ENC_TYPE_V2 and the payload the envelope JSON with exactly its fields,
 * a scrypt KDF (recovery code), A256GCM and a non-empty ciphertext; PEM private keys, bare
 * PKCS#8/base64, JWKs and legacy records are refused.
 */
export function checkKeyBackup(encType, payloadJson) {
  if (encType !== ENC_TYPE_V2) throw new Error(`setKeyTx: refusing encType ${JSON.stringify(encType)} (only ${ENC_TYPE_V2})`);
  if (typeof payloadJson !== 'string' || !payloadJson) throw new Error('setKeyTx: empty payload');
  if (/PRIVATE KEY/.test(payloadJson)) throw new Error('setKeyTx: refusing a private key');
  let env;
  try {
    env = JSON.parse(payloadJson);
  } catch {
    throw new Error('setKeyTx: the payload is not an envelope v2 (not JSON)');
  }
  if (!env || typeof env !== 'object' || Array.isArray(env)) throw new Error('setKeyTx: the payload is not an envelope v2');
  const fields = Object.keys(env).sort();
  if (fields.join(',') !== ENVELOPE_FIELDS.join(',')) {
    throw new Error(`setKeyTx: the payload is not an envelope v2 (fields ${fields.join(', ')})`);
  }
  if (env.v !== ENVELOPE_V2) throw new Error('setKeyTx: the payload is not an envelope v2 (version)');
  if (env.kdf?.type !== 'scrypt') throw new Error('setKeyTx: the on-chain backup must be sealed with the recovery code (scrypt)');
  if (env.cipher?.type !== 'A256GCM' || typeof env.cipher?.iv !== 'string') throw new Error('setKeyTx: the payload is not an envelope v2 (cipher)');
  if (typeof env.ct !== 'string' || env.ct.length < 16) throw new Error('setKeyTx: the payload has no ciphertext');
  if (!env.aad || typeof env.aad !== 'object' || Array.isArray(env.aad)) throw new Error('setKeyTx: the payload is not an envelope v2 (aad)');
}

export const configured = (config, chainId) => contractAddress(config, chainId, KEY) !== null;

/** The binding with an explicit chain context { config, chainId, transport? }. */
export function forChain(ctx) {
  const c = () => contractOn(ctxOr(ctx), { key: KEY, name: NAME, abi });
  return {
    get address() { return c().address; },
    configured: () => c().configured,
    /** @returns {Promise<{keyData:string, encType:string, keyType:string, empty:boolean, legacy:boolean}>} */
    async getKey(owner) {
      const r = await c().call('getKey', [owner]);
      const record = { keyData: r.keyData, encType: r.encType, keyType: r.keyType };
      return { ...record, empty: !record.keyData && !record.encType, legacy: record.encType === LEGACY_ENC_TYPE };
    },
    /** setKey(payloadJson, encType, keyType): the sealed v2 envelope (F4 sealForChain). Public and permanent. */
    setKeyTx(encType, payloadJson, keyType = '') {
      checkKeyBackup(encType, payloadJson);
      return c().tx('setKey', [payloadJson, encType, keyType], {
        describeArgs: [`<encrypted key backup, ${payloadJson.length} characters>`, encType, keyType],
        writesData: true
      });
    },
    /** His delete: setKey("", "", ""). Earlier values stay in the chain's history. */
    deleteKeyTx() {
      return c().tx('setKey', ['', '', ''], { writesData: true });
    },
    /** @returns {Promise<{pemData:string, encType:string, did:string, empty:boolean}>} */
    async getPem(owner) {
      const r = await c().call('getPem', [owner]);
      return { pemData: r.pemData, encType: r.encType, did: r.did, empty: !r.pemData };
    },
    /** setPem(fullchainPem, "PLAIN", "did:web:<domain>") — public data (D9). */
    setPemTx(pem, encType, did) {
      if (/PRIVATE KEY/.test(String(pem))) throw new Error('setPemTx: refusing a private key');
      return c().tx('setPem', [pem, encType, did], { writesData: true });
    }
  };
}

const current = forChain(null);
export const getKey = (owner) => current.getKey(owner);
export const setKeyTx = (encType, payloadJson, keyType) => current.setKeyTx(encType, payloadJson, keyType);
export const deleteKeyTx = () => current.deleteKeyTx();
export const getPem = (owner) => current.getPem(owner);
export const setPemTx = (pem, encType, did) => current.setPemTx(pem, encType, did);
export { abi };
