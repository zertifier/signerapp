// Shared plumbing of the contract bindings (§3.7 of docs/RESTORE-SPEC.md). Owner: F6.
//
// A binding never sends anything: reads go through /signerapp/api/rpc (src/api/rpc.js, D12) and
// writes are tx requests { to, data, value, describe } that src/wallet/txFlow.js runTx() shows in
// TxConfirmModal and sends (I9). Addresses come only from the server configuration (D8).
//
// The chain context ({ config, chainId, transport? }) says which contract addresses to use:
//  - the chain slice sets it with setChainContext() whenever /config changes, so the module-level
//    bindings (credentialsStorage.getKey(owner), …) work with the §3.7 signatures as they are;
//  - forChain(config, chainId) in each binding module returns the same functions bound explicitly;
//  - `transport` ({ rpc, rpcBatch }) replaces the relay client in tests only.
import { Interface } from 'ethers/abi';
import { getAddress } from 'ethers/address';
import { sha256 as sha256Bytes } from 'ethers/crypto';
import { toUtf8Bytes, toUtf8String } from 'ethers/utils';
import { rpc as relayRpc, rpcBatch as relayRpcBatch } from '../api/rpc.js';

/** The relay refuses eth_getLogs spans above 50 000 blocks (§4.2); pages stay one below. */
export const LOG_PAGE_BLOCKS = 50_000;
/** At most this many getLogs pages per relay batch request (the relay allows ≤ 20 calls). */
export const LOG_PAGES_PER_BATCH = 10;
/**
 * Blocks re-read below the last scanned block on an incremental refresh (cached event lists), so a
 * short reorg cannot leave a dropped log in the cache. Gnosis finalises far sooner than this.
 */
export const LOG_REORG_MARGIN = 64;

/** Thrown when a contract has no address in the server configuration (D15: "contract not configured"). */
export class ContractNotConfiguredError extends Error {
  constructor(contractName, chainId) {
    super(`${contractName}: contract not configured on chain ${chainId ?? '?'}`);
    this.name = 'ContractNotConfiguredError';
    this.code = 'notConfigured';
    this.contractName = contractName;
    this.chainId = chainId ?? null;
  }
}

/** Checksummed `address`, or null when it is not a 0x+40-hex string or its mixed-case checksum is wrong. */
function checksummed(address) {
  if (typeof address !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(address)) return null;
  try {
    return getAddress(address);
  } catch {
    return null; // "bad address checksum": reported by invalidContractAddresses(), never lowercased silently
  }
}

/**
 * The configured address of `key` on chainId, or null. Accepts the config slice or ServerConfigPublic.
 * Never throws (it runs during render): an address with a wrong mixed-case checksum counts as not
 * configured and is listed by invalidContractAddresses().
 */
export function contractAddress(config, chainId, key) {
  return checksummed(config?.chains?.[chainId]?.contracts?.[key]);
}

/**
 * The contract keys of chainId whose configured value is set but unusable (not an address, or a
 * mixed-case address with a wrong checksum), as { key: 'invalid checksum for <key>' | 'invalid address for <key>' }.
 */
export function invalidContractAddresses(config, chainId) {
  const out = {};
  for (const [key, value] of Object.entries(config?.chains?.[chainId]?.contracts ?? {})) {
    if (value === null || value === undefined || value === '') continue;
    if (checksummed(value) !== null) continue;
    out[key] = typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value)
      ? `invalid checksum for ${key}`
      : `invalid address for ${key}`;
  }
  return out;
}

/** The first block to read events from (`deployBlock` of the chain in /config), or null. */
export function deployBlockOf(config, chainId) {
  const n = config?.chains?.[chainId]?.deployBlock;
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/** The default chain of the configuration (100). */
export function defaultChainIdOf(config) {
  const id = Number(config?.defaultChainId ?? config?.config?.defaultChainId);
  return Number.isSafeInteger(id) && id > 0 ? id : 100;
}

let context = null;

/** Sets the chain context the module-level bindings use (called by the chain slice). */
export function setChainContext(next) {
  context = next && next.config ? { ...next, chainId: next.chainId ?? defaultChainIdOf(next.config) } : null;
}

/** The current chain context; throws when no configuration has been loaded yet. */
export function getChainContext() {
  if (!context) throw new ContractNotConfiguredError('chain', null);
  return context;
}

/** { rpc, rpcBatch } of a context: the relay client unless a test transport is given. */
export const transportOf = (ctx) => ({
  rpc: ctx?.transport?.rpc ?? relayRpc,
  rpcBatch: ctx?.transport?.rpcBatch ?? relayRpcBatch
});

/** 0x-prefixed SHA-256 of the UTF-8 bytes of a string (or of bytes). */
export function sha256Hex(textOrBytes) {
  const bytes = typeof textOrBytes === 'string' ? toUtf8Bytes(textOrBytes) : textOrBytes;
  return sha256Bytes(bytes);
}

/** UTF-8 byte length of a string. */
export const byteLength = (text) => toUtf8Bytes(String(text ?? '')).length;

/** Checksummed address or throws "invalid address". */
export function checkAddress(address, what = 'address') {
  try {
    return getAddress(String(address ?? '').trim());
  } catch {
    throw new Error(`invalid ${what}: ${address}`);
  }
}

const toHexQuantity = (n) => `0x${BigInt(n).toString(16)}`;

/** Block number of a raw log, NaN when unreadable (such a log is never kept by the cache). */
function blockOf(log) {
  try {
    return Number(BigInt(log.blockNumber));
  } catch {
    return Number.NaN;
  }
}

/**
 * Whether a failed getLogs request may succeed over a smaller block range: the relay's upstream
 * failed or answered too much (HTTP 502/504/413 — RPC_MAX_RESPONSE is 2 MiB), or the node answered a
 * JSON-RPC error (range/result limits such as -32005). Refusals (400/403), rate limits (429), a missing
 * upstream (503) and an unreachable relay (0) are not retried: splitting would only multiply them.
 */
export function isSplittableLogError(err) {
  const status = err?.status;
  if (status === 502 || status === 504 || status === 413) return true;
  return status === 200 && err?.code !== undefined;
}

// Cached raw logs per transport (the relay, or a test transport), per contract and filter:
// { start, toBlock, logs }. Only full scans from deployBlock to the latest block are cached.
const RELAY_CACHE_KEY = {};
const logCaches = new WeakMap();

function logCacheOf(ctx) {
  const owner = ctx?.transport ?? RELAY_CACHE_KEY;
  let cache = logCaches.get(owner);
  if (!cache) {
    cache = new Map();
    logCaches.set(owner, cache);
  }
  return cache;
}

/** Forgets every cached event list (all transports reachable from here: the relay's). */
export function clearLogCache() {
  logCaches.delete(RELAY_CACHE_KEY);
}

/**
 * Raw logs of [from, to] for `filter`, in LOG_PAGE_BLOCKS pages, LOG_PAGES_PER_BATCH per relay request.
 * A batch that fails with a splittable error is retried page by page, and a failing page is halved
 * recursively (depth-first, so a dead upstream costs about log2(LOG_PAGE_BLOCKS) requests before the
 * error is thrown) down to a single block, which cannot hold 2 MiB of 16 KiB JWT events.
 */
async function fetchLogs({ rpc, rpcBatch, chainId, filter, from, to }) {
  const single = async (a, z) => {
    try {
      return (await rpc(chainId, 'eth_getLogs', [{ ...filter, fromBlock: toHexQuantity(a), toBlock: toHexQuantity(z) }])) || [];
    } catch (err) {
      if (a >= z || !isSplittableLogError(err)) throw err;
      const mid = a + Math.floor((z - a) / 2);
      const left = await single(a, mid);
      const right = await single(mid + 1, z);
      return [...left, ...right];
    }
  };
  const pages = [];
  for (let a = from; a <= to; a += LOG_PAGE_BLOCKS) pages.push([a, Math.min(a + LOG_PAGE_BLOCKS - 1, to)]);
  const raw = [];
  for (let i = 0; i < pages.length; i += LOG_PAGES_PER_BATCH) {
    const chunk = pages.slice(i, i + LOG_PAGES_PER_BATCH);
    let results = null;
    if (chunk.length > 1) {
      try {
        results = await rpcBatch(chainId, chunk.map(([a, z]) => ({
          method: 'eth_getLogs', params: [{ ...filter, fromBlock: toHexQuantity(a), toBlock: toHexQuantity(z) }]
        })));
      } catch (err) {
        if (!isSplittableLogError(err)) throw err;
        results = null; // one page made the whole answer fail: retry them one by one
      }
    }
    if (!results) {
      results = [];
      for (const [a, z] of chunk) results.push(await single(a, z));
    }
    for (const list of results) raw.push(...(list || []));
  }
  return raw;
}

/** Decodes a compact JWS/JWT header and payload without verifying it (the app verifies elsewhere). */
export function decodeJwt(jwt) {
  if (typeof jwt !== 'string') return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    const decode = (s) => {
      const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
      const bin = atob(b64);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      return JSON.parse(toUtf8String(bytes));
    };
    return { header: decode(parts[0]), payload: decode(parts[1]) };
  } catch {
    return null;
  }
}

/**
 * One contract on one chain: address, ABI and the helpers every binding needs.
 * @param {{ config: object, chainId?: number, transport?: object }} ctx
 */
export function contractOn(ctx, { key, name, abi }) {
  const chainId = ctx?.chainId ?? defaultChainIdOf(ctx?.config);
  const address = contractAddress(ctx?.config, chainId, key);
  const iface = new Interface(abi);
  const { rpc, rpcBatch } = transportOf(ctx);

  const requireAddress = () => {
    if (!address) throw new ContractNotConfiguredError(name, chainId);
    return address;
  };

  return {
    name,
    key,
    chainId,
    address,
    iface,
    configured: address !== null,

    /** eth_call of a view function; returns the decoded Result (array-like with names). */
    async call(fn, args = []) {
      const to = requireAddress();
      const data = iface.encodeFunctionData(fn, args);
      const raw = await rpc(chainId, 'eth_call', [{ to, data }, 'latest']);
      return iface.decodeFunctionResult(fn, raw);
    },

    /** Several eth_calls in one relay request (≤ 20). */
    async callBatch(calls) {
      const to = requireAddress();
      if (calls.length === 0) return [];
      const raws = await rpcBatch(chainId, calls.map(({ fn, args = [] }) => ({
        method: 'eth_call',
        params: [{ to, data: iface.encodeFunctionData(fn, args) }, 'latest']
      })));
      return raws.map((raw, i) => iface.decodeFunctionResult(calls[i].fn, raw));
    },

    /** A tx request for runTx: { to, data, value, describe }. Never sends. */
    tx(fn, args, { describeArgs, writesData = false } = {}) {
      const to = requireAddress();
      const fragment = iface.getFunction(fn);
      const shown = describeArgs ?? args;
      return {
        to,
        data: iface.encodeFunctionData(fn, args),
        value: 0n,
        describe: {
          contractName: name,
          fn: fragment.format('sighash'),
          // { name, value } per ABI input, for TxConfirmModal's decoded arguments (I9).
          args: fragment.inputs.map((input, i) => ({ name: input.name || `arg${i}`, value: shown[i] })),
          writesData
        }
      };
    },

    /** The event ABI runTx should decode from the receipt to report success (I10). */
    expectEvent(eventName) {
      return { abi, name: eventName };
    },

    /**
     * Decoded logs of `events` (names) from `fromBlock` (default: deployBlock) to the latest block,
     * in pages of LOG_PAGE_BLOCKS blocks, LOG_PAGES_PER_BATCH pages per relay request.
     * `topicFilter` holds indexed topics after topic0 (null = any). `cache: false` forces a full scan.
     */
    async logs(events, { fromBlock, toBlock, topicFilter = [], cache = true } = {}) {
      const at = requireAddress();
      const start = fromBlock ?? deployBlockOf(ctx?.config, chainId);
      if (start === null || start === undefined) {
        throw new Error(`${name}: deployBlock not configured on chain ${chainId}; cannot list events`);
      }
      const latest = toBlock ?? Number(BigInt(await rpc(chainId, 'eth_blockNumber', [])));
      const topic0 = events.map((e) => iface.getEvent(e).topicHash);
      const topics = [topic0.length === 1 ? topic0[0] : topic0, ...topicFilter];
      while (topics.length > 1 && topics[topics.length - 1] == null) topics.pop();
      const filter = { address: at, topics };
      // Full scans (no explicit range) are cached per contract and filter: a refresh reads only the
      // blocks after the last scan (minus LOG_REORG_MARGIN). A changed address or deployBlock is a
      // different key; a chain that went backwards (anvil restarted) is rescanned from the start.
      const cacheable = cache && fromBlock == null && toBlock == null;
      const cacheKey = cacheable ? JSON.stringify([chainId, at.toLowerCase(), topics, Number(start)]) : null;
      const caches = cacheable ? logCacheOf(ctx) : null;
      const cached = cacheable ? caches.get(cacheKey) : null;
      let raw;
      if (cached && latest >= cached.toBlock) {
        const keepTo = Math.max(Number(start) - 1, cached.toBlock - LOG_REORG_MARGIN);
        const kept = cached.logs.filter((log) => blockOf(log) <= keepTo);
        const fresh = keepTo < latest ? await fetchLogs({ rpc, rpcBatch, chainId, filter, from: keepTo + 1, to: latest }) : [];
        raw = [...kept, ...fresh];
      } else {
        raw = await fetchLogs({ rpc, rpcBatch, chainId, filter, from: Number(start), to: latest });
      }
      if (cacheable) caches.set(cacheKey, { toBlock: latest, logs: raw.filter((log) => !log.removed) });
      const decoded = [];
      for (const log of raw) {
        if (String(log.address).toLowerCase() !== at.toLowerCase() || log.removed) continue;
        let parsed;
        try {
          parsed = iface.parseLog({ topics: log.topics, data: log.data });
        } catch {
          continue;
        }
        if (!parsed) continue;
        decoded.push({
          name: parsed.name,
          args: parsed.args,
          blockNumber: Number(BigInt(log.blockNumber)),
          logIndex: Number(BigInt(log.logIndex ?? 0)),
          transactionHash: log.transactionHash
        });
      }
      decoded.sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);
      return { events: decoded, toBlock: latest };
    }
  };
}

/** Context helper for the module-level bindings: the explicit ctx if given, else the chain context. */
export const ctxOr = (ctx) => ctx ?? getChainContext();

/**
 * A Safe Transaction Builder batch (the JSON format of script/safe/h5-setup.template.json) for tx
 * requests of the bindings, for an account that is a Safe and so cannot sign in the app (J9, §9 A8):
 * the Authority's approve/reject/remove. Raw calldata (contractMethod null): the Safe decodes it from
 * the verified contract. Nothing is signed or sent here.
 * @param {Array<{to: string, data: string, value?: bigint, describe?: object}>} txs
 * @param {{ chainId: number, safe: string, name?: string, description?: string }} opts
 */
export function safeBatchOf(txs, { chainId, safe, name = 'SignerApp', description = '' } = {}) {
  if (!Array.isArray(txs) || txs.length === 0) throw new Error('safeBatchOf: no transactions');
  if (!Number.isSafeInteger(Number(chainId)) || Number(chainId) <= 0) throw new Error('safeBatchOf: chainId is required');
  const from = checkAddress(safe, 'Safe address');
  return {
    version: '1.0',
    chainId: String(chainId),
    createdAt: 0,
    meta: {
      name,
      description: description || txs.map((t) => t.describe?.fn ?? 'call').join('; '),
      txBuilderVersion: '1.16.5',
      createdFromSafeAddress: from,
      createdFromOwnerAddress: '',
      checksum: ''
    },
    transactions: txs.map((t) => ({
      to: checkAddress(t.to, 'contract address'),
      value: String(BigInt(t.value ?? 0n)),
      data: t.data,
      contractMethod: null,
      contractInputsValues: null
    }))
  };
}
