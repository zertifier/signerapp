// runTx: every chain write, shown in TxConfirmModal and checked against the chain (I9, I10).
// Steps: validate → estimate gas and EIP-1559 fees through /signerapp/api/rpc → TxConfirmModal
// (chain, from, contract, function, decoded args, value, fee, "public and permanent") → eth_chainId
// re-checked immediately before sending → send → receipt polled through the relay → status 1 →
// expected event decoded. Success is returned only after all of them. Owner: F2 (§3.3).
import { getAddress } from 'ethers/address';
import { FunctionFragment, Interface } from 'ethers/abi';
import { dataLength, dataSlice, formatEther, isHexString } from 'ethers/utils';
import { rpc as defaultRpc } from '../api/rpc.js';
import { getConfig as defaultGetConfig } from '../api/config.js';
import { claimSendPermitIssuer, estimateFees } from './evm.js';
import { isUserRejection } from './eip1193.js';
import { confirmTx } from './txConfirm.js';

// Only runTx mints the permits an account needs to send (src/wallet/evm.js).
const issueSendPermit = claimSendPermitIssuer();

/** Why runTx failed: 'rejected' | 'wrongChain' | 'reverted' | 'noEvent' | 'timeout' | 'mismatch' (describe ≠ data). */
export class TxError extends Error {
  constructor(code, message = code, details = {}) {
    super(message);
    this.name = 'TxError';
    this.code = code;
    Object.assign(this, details);
  }
}

const CHAIN_NAMES = { 1: 'Ethereum', 100: 'Gnosis', 10200: 'Gnosis Chiado' };
const RECEIPT_TIMEOUT_MS = 5 * 60 * 1000;
const RECEIPT_POLL_MS = 3000;

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function displayArg(v) {
  if (typeof v === 'bigint') return v.toString();
  if (v == null) return String(v);
  if (typeof v === 'object') {
    try {
      return JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x));
    } catch {
      return String(v);
    }
  }
  return String(v);
}

/** describe.args → [{ name, value }] with display strings. */
function describedArgs(args) {
  if (!Array.isArray(args)) return [];
  return args.map((a, i) => (a && typeof a === 'object' && !Array.isArray(a) && 'value' in a && 'name' in a
    ? { name: String(a.name), value: displayArg(a.value) }
    : { name: `arg${i}`, value: displayArg(a) }));
}

/** Not a call to decode: an empty data field (a plain value transfer). */
const isPlainTransfer = (data) => dataLength(data) === 0;

/**
 * The function fragments `data` may be decoded with: describe.abi, expectEvent.abi (the contract's
 * ABI, F6) or describe.fn itself when it is a full signature such as "setKey(string,string,string)".
 */
function abiFor(describe, expectEvent) {
  const sources = [describe.abi, expectEvent?.abi].filter(Boolean);
  if (String(describe.fn).includes('(')) {
    try {
      sources.push([FunctionFragment.from(String(describe.fn))]);
    } catch {
      // not a signature: ignored here, refused below if nothing else decodes
    }
  }
  return sources;
}

/** describe.fn as written by the caller matches the decoded call (a name or a full signature). */
function sameFunction(fn, parsed) {
  const text = String(fn);
  if (!text.includes('(')) return text === parsed.name;
  try {
    return FunctionFragment.from(text).format('sighash') === parsed.signature;
  } catch {
    return false;
  }
}

/**
 * Decodes `data` (I9: the modal shows what is signed, not what the caller says). Refuses when the
 * selector is not describe.fn, or when describe.args does not have one entry per decoded argument.
 * Without any ABI the selector and the data length are shown, the arguments marked as not decoded.
 * @returns {{ decoded: boolean, fnName: string, selector: string|null, dataBytes: number,
 *   args: Array<{ name: string, value: string, described?: string }> }}
 */
export function decodeCall({ data, value = 0n, describe, expectEvent }) {
  const dataBytes = dataLength(data);
  const described = describedArgs(describe.args);
  if (isPlainTransfer(data)) return { decoded: false, fnName: String(describe.fn), selector: null, dataBytes, args: described };
  const selector = dataBytes >= 4 ? dataSlice(data, 0, 4) : null;
  const sources = abiFor(describe, expectEvent);
  if (sources.length === 0) {
    return { decoded: false, fnName: String(describe.fn), selector, dataBytes, args: described };
  }
  let parsed = null;
  for (const abi of sources) {
    try {
      parsed = (abi instanceof Interface ? abi : new Interface(abi)).parseTransaction({ data, value });
    } catch {
      parsed = null; // a selector it knows but data it cannot decode: not this call
    }
    if (parsed) break;
  }
  if (!parsed) throw new TxError('mismatch', `The transaction data (selector ${selector ?? 'none'}) is not a call the contract ABI knows; nothing was sent.`, { stage: 'describe' });
  if (!sameFunction(describe.fn, parsed)) {
    throw new TxError('mismatch', `The transaction data calls ${parsed.signature}, not ${describe.fn} as described; nothing was sent.`, { stage: 'describe' });
  }
  const inputs = parsed.fragment.inputs;
  if (Array.isArray(describe.args) && describe.args.length > 0 && describe.args.length !== inputs.length) {
    throw new TxError('mismatch', `${parsed.signature} takes ${inputs.length} arguments; the description lists ${describe.args.length}; nothing was sent.`, { stage: 'describe' });
  }
  const args = inputs.map((input, i) => {
    const shown = displayArg(parsed.args[i]);
    const label = described[i];
    const arg = { name: input.name || label?.name || `arg${i}`, value: shown };
    if (label && label.value !== shown) arg.described = label.value; // e.g. "1.5 USDC" next to 1500000
    return arg;
  });
  return { decoded: true, fnName: parsed.name, selector, dataBytes, args };
}

/**
 * The chain a write may go to: the configured default chain (I9), from options.allowedChainIds or
 * the server configuration (/signerapp/api/config).
 */
async function allowedChains({ allowedChainIds, getConfig }) {
  if (Array.isArray(allowedChainIds)) return allowedChainIds.map(Number);
  let config;
  try {
    config = await getConfig();
  } catch (err) {
    throw new TxError('wrongChain', `The configured chain is not known (${err?.message ?? err}); nothing was sent.`, { stage: 'config', cause: err });
  }
  const id = Number(config?.defaultChainId);
  return Number.isSafeInteger(id) && id > 0 ? [id] : [];
}

/** JSON-RPC error codes of an execution failure (EIP-1474 "execution reverted" 3, server errors). */
const isExecutionError = (err) => Number(err?.status) === 200 && Number.isInteger(err?.code)
  && (err.code === 3 || (err.code <= -32000 && err.code >= -32099));

function rejectedFrom(err, stage) {
  return new TxError('rejected', 'The request was rejected in the wallet', { stage, cause: err });
}

/** Decodes the first log of `address` that is the event `name` of `abi`. */
export function findEvent(receipt, address, { abi, name }) {
  const iface = abi instanceof Interface ? abi : new Interface(abi);
  const want = getAddress(address);
  for (const log of receipt?.logs ?? []) {
    let from;
    try {
      from = getAddress(log.address);
    } catch {
      continue;
    }
    if (from !== want) continue;
    let parsed;
    try {
      parsed = iface.parseLog({ topics: log.topics, data: log.data });
    } catch {
      parsed = null;
    }
    if (parsed && parsed.name === name) {
      return {
        name: parsed.name,
        signature: parsed.signature,
        args: parsed.args,
        values: parsed.args.toObject(true),
        logIndex: log.logIndex != null ? Number(BigInt(log.logIndex)) : null,
        address: from
      };
    }
  }
  return null;
}

/**
 * Opens TxConfirmModal; re-checks eth_chainId right before sending; EIP-1559 fees estimated through
 * /signerapp/api/rpc; waits for the receipt; decodes expectEvent. `data` is decoded with
 * describe.abi, expectEvent.abi or a full-signature describe.fn and must be describe.fn's call.
 * @param {{ account: object, chainId: number, to: string, data?: string, value?: bigint|string,
 *   describe: { contractName: string, fn: string, args: any[], writesData: boolean, abi?: any },
 *   expectEvent?: { abi: any, name: string }, chainName?: string, explorer?: string,
 *   onStatus?: (status: 'estimating'|'confirming'|'sending'|'sent'|'mined') => void }} request
 * @param {{ rpc?: Function, getConfig?: Function, allowedChainIds?: number[], timeoutMs?: number, pollMs?: number }} [options]
 *   for tests; by default the allowed chain is the server configuration's defaultChainId.
 * @returns {Promise<{ hash: string, receipt: object, event?: object }>}
 */
export async function runTx(request, {
  rpc = defaultRpc, getConfig = defaultGetConfig, allowedChainIds = null,
  timeoutMs = RECEIPT_TIMEOUT_MS, pollMs = RECEIPT_POLL_MS
} = {}) {
  const { account, describe, expectEvent, onStatus } = request ?? {};
  const status = (s) => { try { onStatus?.(s); } catch { /* a UI callback never stops a transaction */ } };
  if (!account || typeof account.sendTransaction !== 'function') throw new Error('No wallet account to send from');
  const chainId = Number(request.chainId);
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new Error('No chain configured for this transaction');
  if (!request.to) throw new Error('No contract or recipient: nothing is deployed or created from the page');
  if (!describe || !describe.contractName || !describe.fn) throw new Error('A transaction must be described (contract and function) before it is shown');
  const from = getAddress(account.address);
  const to = getAddress(request.to);
  const data = request.data ?? '0x';
  if (!isHexString(data) || data.length % 2 !== 0) throw new Error('Transaction data is not hex');
  const value = BigInt(request.value ?? 0);
  if (value < 0n) throw new Error('Negative value');
  const call = decodeCall({ data, value, describe, expectEvent });

  // Only the configured chain (I9), whatever chain the wallet is on.
  const allowed = await allowedChains({ allowedChainIds, getConfig });
  if (!allowed.includes(chainId)) {
    throw new TxError('wrongChain', `Chain ${chainId} is not the configured chain${allowed.length ? ` (${allowed.join(', ')})` : ''}; nothing was sent.`, { expected: allowed[0] ?? null, actual: chainId, stage: 'config' });
  }

  // Gas and fees through the relay (also shows a revert before anything is signed).
  status('estimating');
  const estimateCall = { from, to, data, value: '0x' + value.toString(16) };
  let gasLimit;
  try {
    gasLimit = (BigInt(await rpc(chainId, 'eth_estimateGas', [estimateCall])) * 120n) / 100n;
  } catch (err) {
    // Only the node's execution error is a revert; a relay refusal (4xx/5xx), an unreachable
    // relay (status 0) or a malformed request is passed on as it is.
    if (!isExecutionError(err)) throw err;
    throw new TxError('reverted', `The transaction would fail: ${err?.message ?? err}`, { stage: 'estimate', cause: err });
  }
  const fees = await estimateFees(rpc, chainId);
  const maxCost = gasLimit * fees.maxFeePerGas;
  const likelyCost = gasLimit * (fees.baseFeePerGas + fees.maxPriorityFeePerGas);

  // The modal (I9).
  status('confirming');
  const details = {
    chainId,
    chainName: request.chainName || CHAIN_NAMES[chainId] || `Chain ${chainId}`,
    from,
    accountKind: account.kind,
    contractName: String(describe.contractName),
    to,
    fn: String(describe.fn),
    args: call.args,
    decoded: call.decoded,
    selector: call.selector,
    dataBytes: call.dataBytes,
    value: value.toString(),
    valueEther: formatEther(value),
    gasLimit: gasLimit.toString(),
    maxFeePerGas: fees.maxFeePerGas.toString(),
    maxPriorityFeePerGas: fees.maxPriorityFeePerGas.toString(),
    feeEther: formatEther(likelyCost),
    maxFeeEther: formatEther(maxCost),
    writesData: Boolean(describe.writesData)
  };
  if (!(await confirmTx(details))) throw new TxError('rejected', 'Transaction cancelled', { stage: 'confirm' });

  // Chain re-checked immediately before sending (I9).
  let actual;
  try {
    actual = await account.getChainId(chainId);
  } catch (err) {
    throw new TxError('wrongChain', `Could not read the wallet's chain: ${err?.message ?? err}`, { expected: chainId, cause: err });
  }
  if (actual !== chainId) {
    throw new TxError('wrongChain', `The wallet is on chain ${actual}; this transaction is for chain ${chainId}. Switch network and try again.`, { expected: chainId, actual });
  }

  status('sending');
  let hash;
  try {
    const permit = issueSendPermit({ from, to, data, value, chainId });
    ({ hash } = await account.sendTransaction({
      to, data, value, chainId, gasLimit,
      maxFeePerGas: fees.maxFeePerGas,
      maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
      action: `${describe.contractName}: ${call.fnName}`
    }, permit));
  } catch (err) {
    if (isUserRejection(err)) throw rejectedFrom(err, 'send');
    throw err;
  }
  status('sent');

  // Receipt through the relay.
  const deadline = Date.now() + timeoutMs;
  let receipt;
  for (;;) {
    try {
      receipt = await rpc(chainId, 'eth_getTransactionReceipt', [hash]);
    } catch {
      receipt = null; // a relay hiccup while waiting is retried until the deadline
    }
    if (receipt) break;
    if (Date.now() + pollMs > deadline) {
      throw new TxError('timeout', `No receipt for ${hash} yet. It may still be mined: check the explorer.`, { hash });
    }
    await sleep(pollMs);
  }
  if (String(receipt.transactionHash ?? hash).toLowerCase() !== hash.toLowerCase()) {
    throw new TxError('reverted', 'The receipt is for another transaction', { hash, receipt });
  }
  if (receipt.status == null || BigInt(receipt.status) !== 1n) {
    throw new TxError('reverted', `Transaction ${hash} reverted (receipt status ${receipt.status})`, { hash, receipt });
  }
  status('mined');

  if (!expectEvent) return { hash, receipt };
  const event = findEvent(receipt, to, expectEvent);
  if (!event) throw new TxError('noEvent', `Transaction ${hash} was mined but the expected ${expectEvent.name} event is missing`, { hash, receipt });
  return { hash, receipt, event };
}
