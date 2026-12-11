/**
 * SatoshiLabs Trezor Hardware Wallet Integration Service
 * Follows Antigravity Context: Trezor Hardware Wallet Integration
 */

import { ethers } from 'ethers';

let isTrezorInitialized = false;

function resolveTrezorGlobal() {
  if (typeof window === 'undefined') return null;
  if (window.TrezorConnect) {
    return window.TrezorConnect.default || window.TrezorConnect;
  }
  return null;
}

export async function ensureTrezorConnect() {
  const globalTC = resolveTrezorGlobal();
  if (globalTC) return globalTC;

  return new Promise((resolve, reject) => {
    const existing = document.getElementById('trezor-connect-script');
    if (existing) {
      const tc = resolveTrezorGlobal();
      if (tc) return resolve(tc);
      existing.addEventListener('load', () => resolve(resolveTrezorGlobal()));
      return;
    }
    const script = document.createElement('script');
    script.id = 'trezor-connect-script';
    script.src = 'https://connect.trezor.io/9/trezor-connect.js';
    script.async = true;
    script.onload = () => resolve(resolveTrezorGlobal());
    script.onerror = () => reject(new Error('Failed to load Trezor Connect script from connect.trezor.io'));
    document.head.appendChild(script);
  });
}

export async function initTrezor() {
  if (isTrezorInitialized) return;
  const TrezorConnect = await ensureTrezorConnect();
  if (!TrezorConnect) {
    throw new Error('Trezor Connect library could not be loaded.');
  }
  await TrezorConnect.init({
    lazyLoad: true,
    manifest: {
      email: 'developer@local.dev',
      appUrl: typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173'
    }
  }).catch((err) => {
    // If already initialized
    console.warn('Trezor Connect initialization notice:', err?.message || err);
  });
  isTrezorInitialized = true;
}

/**
 * Resolves the Ethereum address from the Trezor hardware device via BIP-44 path
 * @param {string} path Standard BIP-44 EVM path, defaults to m/44'/60'/0'/0/0
 * @returns {Promise<string>} The authenticated Ethereum address from the physical hardware device
 */
export async function getTrezorAddress(path = "m/44'/60'/0'/0/0") {
  const TrezorConnect = await ensureTrezorConnect();
  if (!TrezorConnect) {
    throw new Error('TrezorConnect library is not available in browser environment');
  }
  await initTrezor().catch(() => {});

  const response = await TrezorConnect.ethereumGetAddress({
    path,
    showOnTrezor: false
  });

  if (!response.success) {
    throw new Error(`Trezor address resolution failed: ${response.payload.error}`);
  }

  return response.payload.address;
}

/**
 * Prompts the Trezor physical device to sign a cryptographic message
 * @param {string} message The plain text message or challenge to sign
 * @param {string} path Standard BIP-44 path
 * @returns {Promise<string>} Hexadecimal signature
 */
export async function signTrezorMessage(message, path = "m/44'/60'/0'/0/0") {
  const TrezorConnect = await ensureTrezorConnect();
  if (!TrezorConnect) {
    throw new Error('TrezorConnect library is not available in browser environment');
  }
  await initTrezor().catch(() => {});

  const response = await TrezorConnect.ethereumSignMessage({
    path,
    message
  });

  if (!response.success) {
    throw new Error(`Trezor message signing failed: ${response.payload.error}`);
  }

  return response.payload.signature;
}

/**
 * Formats parameters for Trezor Ethereum transaction signing
 */
function formatTxParams(txParams) {
  const formattedTx = {
    to: txParams.to,
    value: ethers.toBeHex(txParams.value ?? 0n),
    data: txParams.data ?? '0x',
    gasLimit: ethers.toBeHex(txParams.gasLimit),
    nonce: typeof txParams.nonce === 'number' || typeof txParams.nonce === 'bigint' 
      ? ethers.toBeHex(txParams.nonce) 
      : (txParams.nonce || '0x0'),
    chainId: Number(txParams.chainId)
  };

  if (txParams.maxFeePerGas !== undefined && txParams.maxPriorityFeePerGas !== undefined) {
    formattedTx.maxFeePerGas = ethers.toBeHex(txParams.maxFeePerGas);
    formattedTx.maxPriorityFeePerGas = ethers.toBeHex(txParams.maxPriorityFeePerGas);
  } else if (txParams.gasPrice !== undefined) {
    formattedTx.gasPrice = ethers.toBeHex(txParams.gasPrice);
  }

  return formattedTx;
}

/**
 * Prompts the Trezor physical device to sign an EVM transaction and builds raw serialized tx
 * @param {object} txParams The EVM transaction payload
 * @param {string} path Standard BIP-44 path
 * @returns {Promise<string>} The serialized signed transaction ready for RPC broadcast
 */
export async function signTrezorTransaction(txParams, path = "m/44'/60'/0'/0/0") {
  const TrezorConnect = await ensureTrezorConnect();
  if (!TrezorConnect) {
    throw new Error('TrezorConnect library is not available in browser environment');
  }
  await initTrezor().catch(() => {});

  const formattedTx = formatTxParams(txParams);

  const signResponse = await TrezorConnect.ethereumSignTransaction({
    path,
    transaction: formattedTx
  });

  if (!signResponse.success) {
    throw new Error(`Trezor sign error: ${signResponse.payload.error}`);
  }

  const { r, s, v } = signResponse.payload;
  const rawTx = ethers.Transaction.from({
    ...formattedTx,
    signature: { r, s, v: Number(v) }
  }).serialized;

  return rawTx;
}

/**
 * Signs an EVM transaction via Trezor hardware device and broadcasts it directly to the provider RPC
 * @param {ethers.JsonRpcProvider} provider Ethers provider instance
 * @param {object} txParams Transaction parameters
 * @param {string} path Standard BIP-44 derivation path
 * @returns {Promise<string>} Transaction hash
 */
export async function signAndBroadcastTx(
  provider,
  txParams,
  path = "m/44'/60'/0'/0/0"
) {
  const rawTx = await signTrezorTransaction(txParams, path);
  const txResponse = await provider.broadcastTransaction(rawTx);
  return txResponse.hash;
}
