// Verbatim copies of Josep's b4290ec signerapp/src/services/crypto.js functions (git show
// b4290ec:signerapp/src/services/crypto.js), used only by test/chain-key.test.mjs to prove that
// src/vault/chainKey.js reads and writes his CredentialsStorage records byte-compatibly.
// Do not edit: regenerate from git if needed.
import forge from 'node-forge';
import { ethers } from 'ethers';

/**
 * Signs the message "aes256" with the wallet key (or uses a provided "aes256" signature)
 * to deterministically generate a 256-bit (32-byte) AES-256 encryption key.
 * @param {string} signatureOrSeed
 * @param {string} [explicitPrivateKey]
 * @param {string} [explicitAesSignature]
 */
export function deriveAes256Key(signatureOrSeed, explicitPrivateKey = null, explicitAesSignature = null) {
  let aesSignature = explicitAesSignature;

  if (!aesSignature) {
    let privKeyHex = explicitPrivateKey;
    if (!privKeyHex) {
      if (typeof signatureOrSeed === 'string' && /^0x[0-9a-fA-F]{64}$/.test(signatureOrSeed)) {
        privKeyHex = signatureOrSeed;
      } else if (typeof signatureOrSeed === 'string' && /^0x[0-9a-fA-F]+$/.test(signatureOrSeed)) {
        privKeyHex = ethers.keccak256(signatureOrSeed);
      } else {
        privKeyHex = ethers.keccak256(ethers.toUtf8Bytes(String(signatureOrSeed || 'signerapp-default-seed')));
      }
    }
    const wallet = new ethers.Wallet(privKeyHex);
    const msgHash = ethers.hashMessage('aes256');
    aesSignature = wallet.signingKey.sign(msgHash).serialized;
  }

  // Derive 256-bit (32-byte) AES-256 key from the signature of "aes256"
  const keyHex = ethers.keccak256(ethers.toUtf8Bytes(aesSignature)).substring(2); // 64 hex chars = 32 bytes
  const keyBytesStr = forge.util.hexToBytes(keyHex);
  const keyBase64 = forge.util.encode64(keyBytesStr);

  return {
    signedMessage: 'aes256',
    aesSignature,
    keyHex,
    keyBase64,
    keyBytesStr
  };
}

/**
 * Encrypts a single privateKeyPem using the AES-256 Vault Encryption Key
 * (derived from signing "aes256" with the wallet).
 * Returns { keyData, encType, keyType } matching the KeyStorage Solidity contract.
 */
export function encryptSingleKeyForStorage(privateKeyPem, keyType, signature, explicitPrivateKey = null) {
  const { keyBytesStr } = deriveAes256Key(signature, explicitPrivateKey);
  const ivBytes = forge.random.getBytesSync(12); // 96-bit IV for AES-256-GCM

  const cipher = forge.cipher.createCipher('AES-GCM', keyBytesStr);
  cipher.start({ iv: ivBytes, tagLength: 128 });
  cipher.update(forge.util.createBuffer(privateKeyPem, 'utf8'));
  cipher.finish();

  const ivB64 = forge.util.encode64(ivBytes);
  const tagB64 = forge.util.encode64(cipher.mode.tag.getBytes());
  const ctB64 = forge.util.encode64(cipher.output.getBytes());

  // Compact payload string for smart contract & disk storage: iv.tag.ciphertext
  const keyData = `${ivB64}.${tagB64}.${ctB64}`;

  return {
    keyData,
    encType: 'AES-256-GCM',
    keyType: keyType === 'P-384' || keyType === 'secp384r1' ? 'secp384r1' : 'secp256r1'
  };
}

/**
 * Encrypts arbitrary text (e.g. PEM certificate, DID) using AES-256-GCM
 * with the wallet's AES-256 Vault Encryption Key.
 * Returns compact format: iv.tag.ciphertext
 */
export function encryptAes256(plainText, signature, explicitPrivateKey = null) {
  if (!plainText) return '';
  const { keyBytesStr } = deriveAes256Key(signature, explicitPrivateKey);
  const ivBytes = forge.random.getBytesSync(12); // 96-bit IV for AES-256-GCM

  const cipher = forge.cipher.createCipher('AES-GCM', keyBytesStr);
  cipher.start({ iv: ivBytes, tagLength: 128 });
  cipher.update(forge.util.createBuffer(plainText, 'utf8'));
  cipher.finish();

  const ivB64 = forge.util.encode64(ivBytes);
  const tagB64 = forge.util.encode64(cipher.mode.tag.getBytes());
  const ctB64 = forge.util.encode64(cipher.output.getBytes());

  return `${ivB64}.${tagB64}.${ctB64}`;
}

/**
 * Decrypts arbitrary text (e.g. PEM certificate, DID) using AES-256-GCM
 * with the wallet's AES-256 Vault Encryption Key.
 */
export function decryptAes256(cipherText, signature, explicitPrivateKey = null) {
  if (!cipherText || typeof cipherText !== 'string') return '';
  if (!cipherText.includes('.')) {
    return cipherText;
  }
  const parts = cipherText.trim().split('.');
  if (parts.length !== 3) {
    return cipherText;
  }
  const [ivB64, tagB64, ctB64] = parts;

  try {
    const { keyBytesStr } = deriveAes256Key(signature, explicitPrivateKey);
    const decipher = forge.cipher.createDecipher('AES-GCM', keyBytesStr);
    decipher.start({
      iv: forge.util.decode64(ivB64),
      tagLength: 128,
      tag: forge.util.createBuffer(forge.util.decode64(tagB64))
    });
    decipher.update(forge.util.createBuffer(forge.util.decode64(ctB64)));
    const ok = decipher.finish();
    if (!ok) {
      throw new Error('Decryption authentication failed.');
    }
    return decipher.output.toString('utf8');
  } catch (err) {
    console.warn('decryptAes256 fallback error:', err.message);
    return cipherText;
  }
}
