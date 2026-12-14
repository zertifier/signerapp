// Test doubles for F2 (wallet layer): an EIP-1193 extension wallet that records every request, an
// EIP-6963 announcing window, and the relay's rpc() for chain reads and raw transactions.
// No network, no real wallet; keys used by tests are generated per run and thrown away.
import { Transaction } from 'ethers/transaction';

const hex = (n) => '0x' + BigInt(n).toString(16);

/**
 * A recording EIP-1193 provider.
 * handlers: { [method]: (params, provider) => result } override the defaults below.
 */
export function mockProvider({ accounts = [], chainId = 100, knownChains = [1, 100], handlers = {}, flags = { isMetaMask: true } } = {}) {
  const calls = [];
  const listeners = new Map();
  const known = new Set(knownChains);
  const provider = {
    ...flags,
    calls,
    chainId,
    methods: () => calls.map(c => c.method),
    async request({ method, params } = {}) {
      calls.push({ method, params });
      if (handlers[method]) return handlers[method](params, provider);
      switch (method) {
        case 'eth_requestAccounts':
        case 'eth_accounts':
          return [...accounts];
        case 'eth_chainId':
          return hex(provider.chainId);
        case 'wallet_switchEthereumChain': {
          const id = parseInt(params[0].chainId, 16);
          if (!known.has(id)) throw Object.assign(new Error('Unrecognized chain'), { code: 4902 });
          provider.chainId = id;
          provider.emit('chainChanged', hex(id));
          return null;
        }
        case 'wallet_addEthereumChain': {
          const id = parseInt(params[0].chainId, 16);
          known.add(id);
          provider.chainId = id;
          provider.emit('chainChanged', hex(id));
          return null;
        }
        default:
          throw Object.assign(new Error(`mock wallet: unsupported method ${method}`), { code: 4200 });
      }
    },
    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
    },
    removeListener(name, fn) {
      listeners.get(name)?.delete(fn);
    },
    listenerCount: (name) => listeners.get(name)?.size ?? 0,
    emit(name, ...args) {
      for (const fn of [...(listeners.get(name) ?? [])]) fn(...args);
    }
  };
  return provider;
}

/** A window-shaped EventTarget whose wallets answer eip6963:requestProvider. */
export function mockWindow({ announce = [], ethereum = undefined } = {}) {
  const target = new EventTarget();
  if (ethereum !== undefined) target.ethereum = ethereum;
  target.addEventListener('eip6963:requestProvider', () => {
    for (const detail of announce) {
      target.dispatchEvent(Object.assign(new Event('eip6963:announceProvider'), { detail }));
    }
  });
  return target;
}

/**
 * The relay's rpc(chainId, method, params) for one chain, recording calls.
 * options: chainId (answered by eth_chainId), baseFee, tip, gas, receipt(hash, tx) → receipt|null,
 * estimateError, handlers { [method]: (params) => result }.
 */
export function mockRelay({ chainId = 100, baseFee = 1_000_000_000n, tip = 2_000_000_000n, gas = 50_000n, receipt, estimateError = null, handlers = {} } = {}) {
  const calls = [];
  const sent = [];
  const rpc = async (chain, method, params) => {
    calls.push({ chain, method, params });
    if (handlers[method]) return handlers[method](params, { chain, sent });
    switch (method) {
      case 'eth_chainId':
        return hex(chainId);
      case 'eth_estimateGas':
        if (estimateError) throw estimateError;
        return hex(gas);
      case 'eth_feeHistory':
        return { oldestBlock: '0x10', baseFeePerGas: [hex(baseFee), hex(baseFee)], gasUsedRatio: [0.5], reward: [[hex(tip)]] };
      case 'eth_maxPriorityFeePerGas':
        return hex(tip);
      case 'eth_getTransactionCount':
        return '0x7';
      case 'eth_sendRawTransaction': {
        const tx = Transaction.from(params[0]);
        sent.push(tx);
        return tx.hash;
      }
      case 'eth_getTransactionReceipt': {
        const tx = sent.find(t => t.hash === params[0]) ?? null;
        return receipt ? receipt(params[0], tx) : { transactionHash: params[0], status: '0x1', logs: [] };
      }
      default:
        throw Object.assign(new Error(`mock relay: method ${method} not allowed`), { status: 403 });
    }
  };
  rpc.calls = calls;
  rpc.sent = sent;
  rpc.methods = () => calls.map(c => c.method);
  return rpc;
}
