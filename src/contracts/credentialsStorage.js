// Binding of Josep's CredentialsStorage (deployed at 0x0289b43Ca55247BE0DB4205F0dF20EE628357617 on
// Gnosis mainnet, chain 100; source in signerapp/contracts/src/CredentialsStorage.sol). Owner: F6.
// Records are exactly his (owner's decision 2026-12-14, "exactly his original", D7/D9 of
// docs/RESTORE-SPEC.md): setKey(keyData, "AES-256-GCM", "secp384r1"|"secp256r1") where keyData is
// his "iv.tag.ciphertext" (src/vault/chainKey.js encryptRecord of the PKCS#8 PEM), and
// setPem(record of fullchain.pem, "AES-256-GCM", record of the DID). His contract has no events and
// no delete: deleteKeyTx() writes setKey("", "", ""), as his KeysView did (history stays on chain).
// His signer sent these writes with no "public and permanent" notice (Josep, 2026-12-14: that box
// "no ho fa, ho ha inventat la IA"), so their TxConfirmModal shows none either (writesData: false).
import abi from './abis/CredentialsStorage.json' with { type: 'json' };
import { contractOn, contractAddress, ctxOr } from './common.js';

export const KEY = 'credentialsStorage';
export const NAME = 'CredentialsStorage';
/** His encType for setKey and setPem records. */
export const ENC_TYPE = 'AES-256-GCM';
/** His keyType values (keyTypeOf in src/vault/chainKey.js). */
export const KEY_TYPES = Object.freeze(['secp256r1', 'secp384r1']);
/** Gnosis mainnet address of his contract (the server configuration names it for chain 100). */
export const MAINNET_ADDRESS = '0x0289b43Ca55247BE0DB4205F0dF20EE628357617';
// His record: base64(IV, 12 bytes) "." base64(GCM tag, 16 bytes) "." base64(ciphertext).
const RECORD_RE = /^[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/]{22}==\.[A-Za-z0-9+/]+={0,2}$/;

/** Is `text` one of his encrypted records ("iv.tag.ciphertext")? */
export const isEncryptedRecord = (text) => typeof text === 'string' && RECORD_RE.test(text);

/**
 * Refuses anything but his setKey record before it is written to a public chain for good:
 * encType "AES-256-GCM", keyType secp256r1 | secp384r1 and keyData in his "iv.tag.ciphertext"
 * format (never a PEM, a JWK or any plaintext private key).
 */
export function checkKeyRecord(keyData, encType, keyType) {
  if (/PRIVATE KEY/.test(String(keyData))) throw new Error('setKeyTx: refusing a private key');
  if (encType !== ENC_TYPE) throw new Error(`setKeyTx: refusing encType ${JSON.stringify(encType)} (only ${ENC_TYPE})`);
  if (!KEY_TYPES.includes(keyType)) throw new Error(`setKeyTx: refusing keyType ${JSON.stringify(keyType)} (secp256r1 or secp384r1)`);
  if (!isEncryptedRecord(keyData)) throw new Error('setKeyTx: keyData is not an encrypted record (iv.tag.ciphertext)');
}

/**
 * Refuses anything but his setPem record: the encrypted fullchain.pem and DID with encType
 * "AES-256-GCM" (the DID may be empty, as his encryptAes256('') was), or all three empty (delete).
 */
export function checkPemRecord(pemData, encType, did) {
  if ([pemData, encType, did].some((v) => /PRIVATE KEY/.test(String(v)))) throw new Error('setPemTx: refusing a private key');
  if (pemData === '' && encType === '' && did === '') return;
  if (encType !== ENC_TYPE) throw new Error(`setPemTx: refusing encType ${JSON.stringify(encType)} (only ${ENC_TYPE})`);
  if (!isEncryptedRecord(pemData)) throw new Error('setPemTx: pemData is not an encrypted record (iv.tag.ciphertext)');
  if (did !== '' && !isEncryptedRecord(did)) throw new Error('setPemTx: did is not an encrypted record (iv.tag.ciphertext)');
}

export const configured = (config, chainId) => contractAddress(config, chainId, KEY) !== null;

/** The binding with an explicit chain context { config, chainId, transport? }. */
export function forChain(ctx) {
  const c = () => contractOn(ctxOr(ctx), { key: KEY, name: NAME, abi });
  return {
    get address() { return c().address; },
    configured: () => c().configured,
    /** @returns {Promise<{keyData:string, encType:string, keyType:string, empty:boolean}>} */
    async getKey(owner) {
      const r = await c().call('getKey', [owner]);
      const record = { keyData: r.keyData, encType: r.encType, keyType: r.keyType };
      return { ...record, empty: !record.keyData };
    },
    /** His setKey(keyData, "AES-256-GCM", keyType): the encrypted PKCS#8 PEM. */
    setKeyTx(keyData, encType, keyType) {
      checkKeyRecord(keyData, encType, keyType);
      return c().tx('setKey', [keyData, encType, keyType], {
        describeArgs: [`<encrypted private key, ${keyData.length} characters>`, encType, keyType],
        writesData: false
      });
    },
    /** His delete: setKey("", "", ""). Earlier values stay in the chain's history. */
    deleteKeyTx() {
      return c().tx('setKey', ['', '', ''], { writesData: false });
    },
    /** @returns {Promise<{pemData:string, encType:string, did:string, empty:boolean}>} as stored (encrypted) */
    async getPem(owner) {
      const r = await c().call('getPem', [owner]);
      return { pemData: r.pemData, encType: r.encType, did: r.did, empty: !r.pemData };
    },
    /** His setPem(record of fullchain.pem, "AES-256-GCM", record of the DID); setPem("", "", "") deletes. */
    setPemTx(pemData, encType, did) {
      checkPemRecord(pemData, encType, did);
      const describeArgs = pemData ? [`<encrypted fullchain.pem, ${pemData.length} characters>`, encType, `<encrypted DID, ${did.length} characters>`] : undefined;
      return c().tx('setPem', [pemData, encType, did], { ...(describeArgs ? { describeArgs } : {}), writesData: false });
    }
  };
}

const current = forChain(null);
export const getKey = (owner) => current.getKey(owner);
export const setKeyTx = (keyData, encType, keyType) => current.setKeyTx(keyData, encType, keyType);
export const deleteKeyTx = () => current.deleteKeyTx();
export const getPem = (owner) => current.getPem(owner);
export const setPemTx = (pemData, encType, did) => current.setPemTx(pemData, encType, did);
export { abi };
