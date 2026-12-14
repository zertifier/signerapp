// EvmAccount: one interface for extension and software wallets (D11, D12). Extension: the wallet
// broadcasts (eth_sendTransaction) and signs typed data (eth_signTypedData_v4). Software: signed in
// the page by softWallet.js and broadcast through POST /signerapp/api/rpc eth_sendRawTransaction.
// No message signing anywhere (I1). Owner: F2 (§3.3 of docs/RESTORE-SPEC.md).
//
// sendTransaction needs a send permit: a one-time token that only runTx (src/wallet/txFlow.js) can
// mint, after TxConfirmModal was confirmed and the chain re-checked (I3, I9). A component holding
// an account from getAccounts() cannot send with it directly.
import { getAddress } from 'ethers/address';
import { Transaction } from 'ethers/transaction';
import { TypedDataEncoder, verifyTypedData } from 'ethers/hash';
import { toQuantity } from 'ethers/utils';
import { rpc as defaultRpc } from '../api/rpc.js';
import { getChainId as walletChainId, parseChainId } from './eip1193.js';
import * as softWallet from './softWallet.js';
import { withPending } from './pending.js';

/**
 * @typedef {{
 *   kind: 'extension'|'software',
 *   address: string,
 *   sendTransaction(tx: { to: string, data?: string, value?: bigint|string }, permit: object): Promise<{ hash: string }>,
 *   signTypedData(domain: object, types: object, value: object): Promise<string>,
 *   getChainId(expected?: number): Promise<number>
 * }} EvmAccount
 * sendTransaction takes chainId, gasLimit, maxFeePerGas and maxPriorityFeePerGas (required for a
 * software wallet), nonce, and `action`, the label of the wallet overlay; `permit` is runTx's.
 */

// Send permits: permit object → the transaction it allows. Minted by the one issuer txFlow.js
// claims when it loads; each permit is used once and only for that account, recipient, data,
// value and chain.
const permits = new WeakMap();
let issuerClaimed = false;

/**
 * Hands the permit issuer to src/wallet/txFlow.js; it claims it at load time, so any later claim is
 * refused. issue({ from, to, data, value, chainId }) → permit.
 */
export function claimSendPermitIssuer() {
  if (issuerClaimed) throw new Error('The send permit issuer belongs to runTx (src/wallet/txFlow.js)');
  issuerClaimed = true;
  return ({ from, to, data, value, chainId }) => {
    const permit = Object.freeze({});
    permits.set(permit, { from: getAddress(from), to: getAddress(to), data: String(data ?? '0x').toLowerCase(), value: BigInt(value ?? 0), chainId: Number(chainId) });
    return permit;
  };
}

function spendPermit(permit, from, tx) {
  const allowed = permit && typeof permit === 'object' ? permits.get(permit) : undefined;
  if (!allowed) throw new Error('A transaction is sent only through runTx, after TxConfirmModal (I9)');
  permits.delete(permit);
  const same = allowed.from === from
    && allowed.to === getAddress(tx.to)
    && allowed.data === String(tx.data ?? '0x').toLowerCase()
    && allowed.value === (big(tx.value) ?? 0n)
    && allowed.chainId === Number(tx.chainId);
  if (!same) throw new Error('This transaction is not the one confirmed in TxConfirmModal');
}

const big = (v) => (v == null ? null : BigInt(v));

function typedPayload(domain, types, value) {
  const plainTypes = { ...types };
  delete plainTypes.EIP712Domain;
  return { plainTypes, payload: TypedDataEncoder.getPayload(domain, plainTypes, value) };
}

/** Account of an extension wallet (MetaMask, Rabby, Frame, a hardware account inside one). */
export function extensionAccount(provider, address) {
  if (!provider || typeof provider.request !== 'function') throw new Error('No browser wallet');
  const from = getAddress(address);
  return {
    kind: 'extension',
    address: from,
    getChainId: () => walletChainId(provider),
    async sendTransaction(tx, permit) {
      spendPermit(permit, from, tx);
      const params = { from, to: getAddress(tx.to) };
      if (tx.data && tx.data !== '0x') params.data = tx.data;
      params.value = toQuantity(big(tx.value) ?? 0n);
      if (tx.gasLimit != null) params.gas = toQuantity(big(tx.gasLimit));
      if (tx.maxFeePerGas != null) params.maxFeePerGas = toQuantity(big(tx.maxFeePerGas));
      if (tx.maxPriorityFeePerGas != null) params.maxPriorityFeePerGas = toQuantity(big(tx.maxPriorityFeePerGas));
      if (tx.chainId != null) params.chainId = toQuantity(big(tx.chainId));
      const hash = await withPending(tx.action || 'send the transaction', () => provider.request({ method: 'eth_sendTransaction', params: [params] }));
      if (typeof hash !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error('The wallet returned no transaction hash');
      return { hash: hash.toLowerCase() };
    },
    async signTypedData(domain, types, value) {
      const { plainTypes, payload } = typedPayload(domain, types, value);
      const signature = await withPending('sign typed data', () => provider.request({
        method: 'eth_signTypedData_v4',
        params: [from, JSON.stringify(payload)]
      }));
      if (verifyTypedData(domain, plainTypes, value, signature) !== from) throw new Error('The wallet signature does not recover to the connected account');
      return signature;
    }
  };
}

/** Account of the software wallet; transactions go out through /signerapp/api/rpc. */
export function softwareAccount(address, { rpc = defaultRpc, defaultChainId = 100 } = {}) {
  const owner = getAddress(address);
  const held = () => {
    const now = softWallet.current();
    if (!now || now.address !== owner) throw new Error('The software wallet is locked');
  };
  return {
    kind: 'software',
    address: owner,
    // A software wallet has no chain of its own: the chain is the relay's upstream for `expected`.
    getChainId: async (expected = defaultChainId) => parseChainId(await rpc(expected, 'eth_chainId', [])),
    async sendTransaction(tx, permit) {
      held();
      spendPermit(permit, owner, tx);
      const chainId = Number(tx.chainId);
      const to = getAddress(tx.to);
      const data = tx.data ?? '0x';
      const value = big(tx.value) ?? 0n;
      const { gasLimit, maxFeePerGas, maxPriorityFeePerGas } = tx; // runTx's estimate, shown in the modal
      const nonce = tx.nonce ?? Number(BigInt(await rpc(chainId, 'eth_getTransactionCount', [owner, 'pending'])));
      const raw = await softWallet.signTransaction({ chainId, nonce, to, data, value, gasLimit, maxFeePerGas, maxPriorityFeePerGas, from: owner });
      const expected = Transaction.from(raw).hash;
      const hash = await rpc(chainId, 'eth_sendRawTransaction', [raw]);
      if (typeof hash !== 'string' || hash.toLowerCase() !== expected.toLowerCase()) {
        throw new Error('The relay answered a transaction hash that is not the one signed');
      }
      return { hash: expected.toLowerCase() };
    },
    async signTypedData(domain, types, value) {
      held();
      return softWallet.signTypedData(domain, types, value);
    }
  };
}

const GWEI = 1_000_000_000n;

/**
 * EIP-1559 fees from eth_feeHistory (next block's base fee) and eth_maxPriorityFeePerGas, through
 * the relay: maxFeePerGas = 2 × base fee + tip. @returns {Promise<{ baseFeePerGas, maxFeePerGas, maxPriorityFeePerGas }>}
 */
export async function estimateFees(rpc, chainId) {
  const history = await rpc(chainId, 'eth_feeHistory', ['0x1', 'latest', [50]]);
  const bases = Array.isArray(history?.baseFeePerGas) ? history.baseFeePerGas : [];
  if (bases.length === 0) throw new Error('No base fee from eth_feeHistory: the chain is not EIP-1559');
  const baseFeePerGas = BigInt(bases[bases.length - 1]);
  let tip;
  try {
    tip = BigInt(await rpc(chainId, 'eth_maxPriorityFeePerGas', []));
  } catch {
    tip = history?.reward?.[0]?.[0] != null ? BigInt(history.reward[0][0]) : GWEI;
  }
  if (tip <= 0n) tip = 1n;
  return { baseFeePerGas, maxPriorityFeePerGas: tip, maxFeePerGas: baseFeePerGas * 2n + tip };
}

/**
 * The accounts of a session: `main` = the extension wallet (his "MetaMask wallet" card), `child` =
 * the software wallet (his "child wallet"). Either may be absent.
 * @param {{ walletAddress?: string|null, extensionAddress?: string|null, getProvider?: () => object|null,
 *   softWallet?: { address: string }|null, defaultChainId?: number }} session
 * @returns {{ main?: EvmAccount, child?: EvmAccount }}
 */
export function accountsFor(session, { rpc = defaultRpc } = {}) {
  const out = {};
  if (!session) return out;
  const provider = typeof session.getProvider === 'function' ? session.getProvider() : null;
  if (provider && session.extensionAddress) out.main = extensionAccount(provider, session.extensionAddress);
  const soft = softWallet.current();
  if (soft && session.softWallet?.address && getAddress(session.softWallet.address) === soft.address) {
    out.child = softwareAccount(soft.address, { rpc, defaultChainId: session.defaultChainId ?? 100 });
  }
  return out;
}
