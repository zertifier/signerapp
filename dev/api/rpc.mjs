// Dev mirror of website/signerapp-api/rpc.php and lib-rlp.php (docs/RESTORE-SPEC.md §4.2, §4.7, D12):
// same checks, status codes, messages and shapes as the PHP endpoint. Owner: F3a.
// The router (dev/signerapp-api.mjs) has already checked the method (METHOD, before the origin, as
// PHP does), refused other origins and holds the in-flight limit. Upstreams come from the private
// part of the server configuration (rpcUpstreams); contracts from website/signerapp-api/rpc-allowlist.json
// (F6: per-chain entries keyed by address, byConfigKey entries for the addresses /config gives).
// Both implementations are checked against test/fixtures/relay-vectors/rpc.json (HTTP cases, the
// accept/deny matrix and the RLP vectors produced with ethers).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keccak_256 } from '@noble/hashes/sha3';

export const METHOD = 'POST';

export const MAX_BODY = 64 * 1024;
export const MAX_BATCH = 20;
export const MAX_LOG_SPAN = 50000n;
const MAX_RESPONSE = 2 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 12_000;
// RPC_TOTAL_BUDGET / RPC_MIN_ATTEMPT: all attempts together, well below nginx's 30 s.
const TOTAL_BUDGET_MS = 20_000;
const MIN_ATTEMPT_MS = 3_000;
// rpc.php's limits: requests per visitor and for everyone per minute (refused ones included);
// accepted read calls per visitor and for everyone per minute.
export const REQUESTS_PER_MINUTE = 120;
export const REQUESTS_PER_MINUTE_ALL = 2400;
export const CALLS_PER_MINUTE = 400;
export const CALLS_PER_MINUTE_ALL = 2400;
// RPC_ALREADY_KNOWN: "this very transaction is already in my pool".
const ALREADY_KNOWN = /already ?known|already imported|known transaction/i;

export const METHODS = [
  'eth_chainId', 'eth_blockNumber', 'eth_getBalance', 'eth_getCode', 'eth_call', 'eth_estimateGas',
  'eth_gasPrice', 'eth_maxPriorityFeePerGas', 'eth_feeHistory', 'eth_getTransactionCount',
  'eth_getTransactionReceipt', 'eth_getTransactionByHash', 'eth_getLogs', 'eth_sendRawTransaction'
];
const ERC20_READ = ['0x70a08231', '0x313ce567', '0x95d89b41'];
const ERC20_TRANSFER = '0xa9059cbb';
const ENS_READ = ['0xec11c823'];
const BLOCK_TAGS = ['latest', 'pending', 'earliest', 'safe', 'finalized'];
const CALL_KEYS = ['from', 'to', 'gas', 'gasPrice', 'maxFeePerGas', 'maxPriorityFeePerGas', 'value', 'data', 'input', 'nonce', 'type', 'chainId', 'accessList'];

const ALLOWLIST_FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../website/signerapp-api/rpc-allowlist.json');

/** rpc-allowlist.json, or no contracts at all if it is missing or malformed (rpc_allowlist()). */
export function loadAllowlist(file = ALLOWLIST_FILE) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return isObject(data) ? data : {};
  } catch {
    return {};
  }
}

export class RpcRefused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const refuse = (status, message) => { throw new RpcRefused(status, message); };

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isAddress = (v) => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v);
const isHash = (v) => typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v);
// rpc_is_hex_bytes(): 0x + an even number of hex digits, at most maxLen characters in all.
const isHexBytes = (v, maxLen) => typeof v === 'string' && v.length <= maxLen && v.length % 2 === 0 && /^0x[0-9a-fA-F]*$/.test(v);
const isQuantity = (v) => typeof v === 'string' && /^0x(?:0|[1-9a-fA-F][0-9a-fA-F]{0,63})$/.test(v);
const blockNumber = (v) => (typeof v === 'string' && /^0x(?:0|[1-9a-fA-F][0-9a-fA-F]{0,14})$/.test(v) ? BigInt(v) : null);
const selector = (data) => (data.length >= 10 ? data.slice(0, 10).toLowerCase() : '');
const selectors = (list) => (Array.isArray(list) ? list.filter(s => typeof s === 'string').map(s => s.toLowerCase()) : []);

function blockTag(v) {
  if (typeof v === 'string' && (BLOCK_TAGS.includes(v) || blockNumber(v) !== null)) return v;
  return refuse(400, `block must be a block number or one of ${BLOCK_TAGS.join(', ')}`);
}

// rpc_json_int(): JSON.parse cannot tell 5.0 from 5, so PHP accepts both too.
const jsonInt = (v) => (Number.isSafeInteger(v) ? v : null);

const chainOf = (pub, chain) => (isObject(pub?.chains) && isObject(pub.chains[String(chain)]) ? pub.chains[String(chain)] : null);

/** A configured contract address of `chain` (lowercase), or null. */
function configured(chain, name, pub) {
  const at = chainOf(pub, chain)?.contracts?.[name];
  return isAddress(at) ? at.toLowerCase() : null;
}

/**
 * rpc_contract_entry(): the allowlist entry for `address` on `chain`: the chain's entry keyed by that
 * address, else the byConfigKey entry of the contract whose configured address it is.
 */
export function contractEntry(chain, address, pub, allow) {
  const want = address.toLowerCase();
  const pick = (entry) => ({ read: selectors(entry.read), write: selectors(entry.write) });
  const entries = allow?.[String(chain)];
  if (isObject(entries)) {
    for (const [key, entry] of Object.entries(entries)) {
      if (isObject(entry) && isAddress(key) && key.toLowerCase() === want) return pick(entry);
    }
  }
  const byKey = allow?.byConfigKey;
  const contracts = chainOf(pub, chain)?.contracts;
  if (isObject(byKey) && isObject(contracts)) {
    for (const [key, entry] of Object.entries(byKey)) {
      const at = contracts[key];
      if (isObject(entry) && isAddress(at) && at.toLowerCase() === want) return pick(entry);
    }
  }
  return null;
}

/** rpc_erc20_write(): the ERC-20 write selectors allowed on the configured USDC (transfer only). */
function erc20Write(allow) {
  return selectors(allow?.erc20Write ?? [ERC20_TRANSFER]).includes(ERC20_TRANSFER) ? [ERC20_TRANSFER] : [];
}

function checkCallObject(tx) {
  for (const k of Object.keys(tx)) if (!CALL_KEYS.includes(k)) refuse(400, 'unexpected field in the call object');
  if (!isAddress(tx.to)) refuse(403, 'calls must name a contract (to)');
  if (tx.from != null && !isAddress(tx.from)) refuse(400, 'from must be an address');
  for (const k of ['gas', 'gasPrice', 'maxFeePerGas', 'maxPriorityFeePerGas', 'value', 'nonce', 'type', 'chainId']) {
    if (tx[k] != null && !isQuantity(tx[k])) refuse(400, `${k} must be a 0x quantity`);
  }
  for (const k of ['data', 'input']) {
    if (tx[k] != null && !isHexBytes(tx[k], MAX_BODY)) {
      refuse(400, `${k} must be 0x-prefixed hex bytes`);
    }
  }
  if (tx.data != null && tx.input != null && tx.data.toLowerCase() !== tx.input.toLowerCase()) refuse(400, 'data and input differ');
  if (tx.accessList != null) {
    const list = tx.accessList;
    if (!Array.isArray(list) || list.length > 32) refuse(400, 'accessList must be a list of at most 32 entries');
    for (const e of list) {
      if (!isObject(e) || !isAddress(e.address) || !Array.isArray(e.storageKeys) || e.storageKeys.length > 32
        || !e.storageKeys.every(isHash) || Object.keys(e).length !== 2) {
        refuse(400, 'accessList entries are {address, storageKeys}');
      }
    }
  }
  return tx;
}

/** rpc_chain_writes(): the default chain, or one whose public entry says "writes": true. */
const chainWrites = (chain, pub) => chain === pub?.defaultChainId || chainOf(pub, chain)?.writes === true;

/** rpc_check_chain_policy(): chain 1 only for ENS lookups; writes only where chainWrites() says so. */
function checkChainPolicy(chain, method, pub) {
  if (chain === 1) {
    if (method !== 'eth_call' || pub?.features?.ens !== true) refuse(403, 'chain 1 is relayed only for ENS lookups, when they are enabled');
    return;
  }
  if ((method === 'eth_sendRawTransaction' || method === 'eth_estimateGas') && !chainWrites(chain, pub)) refuse(403, 'this chain is read-only');
}

function checkCallTarget(chain, method, tx, pub, allow) {
  const to = tx.to.toLowerCase();
  const data = String(tx.data ?? tx.input ?? '0x');
  const sel = selector(data);
  if (chain === 1) {
    // D30: the ENS Universal Resolver's reverse(bytes) and nothing else.
    const ens = selectors(allow?.ensRead ?? ENS_READ);
    if (sel !== '' && to === configured(chain, 'ensUniversalResolver', pub) && (ens.length ? ens : ENS_READ).includes(sel)) return;
    refuse(403, 'contract or function not allowed');
  }
  if (method === 'eth_estimateGas' && data === '0x') return; // estimate of a plain value transfer
  if (sel !== '') {
    const entry = contractEntry(chain, to, pub, allow);
    if (entry && [...entry.read, ...entry.write].includes(sel)) return;
    if (to === configured(chain, 'usdc', pub)) {
      const erc20 = selectors(allow?.erc20Read ?? ERC20_READ);
      if ((erc20.length ? erc20 : ERC20_READ).includes(sel) || (method === 'eth_estimateGas' && erc20Write(allow).includes(sel))) return;
    }
  }
  refuse(403, 'contract or function not allowed');
}

function checkFeeHistory(params) {
  if (params.length < 2 || params.length > 3) refuse(400, 'eth_feeHistory takes [blockCount, newestBlock, rewardPercentiles]');
  const count = params[0];
  const blocks = jsonInt(count) !== null ? BigInt(count) : blockNumber(count);
  if (blocks === null || blocks < 1n || blocks > 1024n) refuse(400, 'blockCount must be between 1 and 1024');
  const out = [count, blockTag(params[1])];
  if (params.length === 3) {
    const p = params[2];
    if (!Array.isArray(p) || p.length > 20) refuse(400, 'rewardPercentiles must be a list of at most 20 numbers');
    if (!p.every(x => typeof x === 'number' && x >= 0 && x <= 100)) refuse(400, 'rewardPercentiles must be numbers from 0 to 100');
    out.push(p);
  }
  return out;
}

function checkLogFilter(chain, f, pub, allow) {
  for (const k of Object.keys(f)) if (!['address', 'fromBlock', 'toBlock', 'topics'].includes(k)) refuse(400, 'unexpected field in the log filter');
  const list = typeof f.address === 'string' ? [f.address] : f.address;
  if (!Array.isArray(list) || list.length === 0 || list.length > 10) refuse(403, 'eth_getLogs must name the contracts (address)');
  for (const a of list) {
    if (!isAddress(a)) refuse(400, 'address must be a contract address');
    if (!contractEntry(chain, a, pub, allow)) refuse(403, 'contract not allowed');
  }
  const from = blockNumber(f.fromBlock);
  const to = blockNumber(f.toBlock);
  if (from === null || to === null) refuse(400, 'fromBlock and toBlock must be block numbers');
  if (to < from) refuse(400, 'toBlock is before fromBlock');
  if (to - from + 1n > MAX_LOG_SPAN) refuse(400, `eth_getLogs spans at most ${MAX_LOG_SPAN} blocks`);
  const deploy = chainOf(pub, chain)?.deployBlock;
  if (Number.isInteger(deploy) && from < BigInt(deploy)) refuse(400, 'fromBlock is before the contracts were deployed');
  const out = { address: f.address, fromBlock: f.fromBlock, toBlock: f.toBlock };
  if (Object.hasOwn(f, 'topics')) {
    const topics = f.topics;
    if (!Array.isArray(topics) || topics.length > 4) refuse(400, 'topics must be a list of at most 4 entries');
    for (const t of topics) {
      const ok = t === null || isHash(t) || (Array.isArray(t) && t.length <= 8 && t.every(x => x === null || isHash(x)));
      if (!ok) refuse(400, 'topics entries are null, a 32-byte hash or a list of them');
    }
    out.topics = topics;
  }
  return out;
}

function checkRawTx(chain, raw, pub, allow) {
  let tx;
  try {
    tx = decodeType2Tx(raw);
  } catch (e) {
    if (e instanceof RlpError) refuse(400, e.message);
    throw e;
  }
  if (tx.chainId !== chain) refuse(400, 'the transaction is for another chain');
  if (tx.to === null) refuse(403, 'contract creation is not allowed');
  if (tx.data === '0x') return; // plain value transfer
  const sel = selector(tx.data);
  const entry = contractEntry(chain, tx.to, pub, allow);
  if (entry && sel !== '' && entry.write.includes(sel)) return;
  if (erc20Write(allow).includes(sel) && tx.to === configured(chain, 'usdc', pub)) return;
  refuse(403, 'contract or function not allowed');
}

function checkParams(chain, method, params, pub, allow) {
  const n = params.length;
  switch (method) {
    case 'eth_chainId':
    case 'eth_blockNumber':
    case 'eth_gasPrice':
    case 'eth_maxPriorityFeePerGas':
      if (n !== 0) refuse(400, `${method} takes no params`);
      return [];
    case 'eth_getBalance':
    case 'eth_getCode':
    case 'eth_getTransactionCount':
      if (n < 1 || n > 2 || !isAddress(params[0])) refuse(400, `${method} takes [address, block]`);
      return n === 2 ? [params[0], blockTag(params[1])] : [params[0]];
    case 'eth_getTransactionReceipt':
    case 'eth_getTransactionByHash':
      if (n !== 1 || !isHash(params[0])) refuse(400, `${method} takes [transaction hash]`);
      return [params[0]];
    case 'eth_call':
    case 'eth_estimateGas': {
      if (n < 1 || n > 2 || !isObject(params[0])) refuse(400, `${method} takes [call object, block]`);
      const tx = checkCallObject(params[0]);
      checkCallTarget(chain, method, tx, pub, allow);
      return n === 2 ? [tx, blockTag(params[1])] : [tx];
    }
    case 'eth_feeHistory':
      return checkFeeHistory(params);
    case 'eth_getLogs':
      if (n !== 1 || !isObject(params[0])) refuse(400, 'eth_getLogs takes [filter]');
      return [checkLogFilter(chain, params[0], pub, allow)];
    case 'eth_sendRawTransaction':
      if (n !== 1 || typeof params[0] !== 'string') refuse(400, 'eth_sendRawTransaction takes [raw transaction]');
      checkRawTx(chain, params[0], pub, allow);
      return [params[0]];
    default:
      return refuse(403, 'method not allowed');
  }
}

/**
 * rpc_check_request(): validates a parsed body against the public configuration and the allowlist.
 * @returns {{ chain: number, batch: boolean, send: boolean, calls: Array<{ method: string, params: any[] }> }}
 * @throws {RpcRefused}
 */
export function checkRequest(body, pub, allow) {
  const batch = Array.isArray(body);
  if (batch && body.length === 0) refuse(400, 'empty batch');
  if (!batch && !isObject(body)) refuse(400, 'body must be a call object or a list of them');
  const items = batch ? body : [body];
  if (items.length > MAX_BATCH) refuse(400, `a batch holds at most ${MAX_BATCH} calls`);
  let chain = null;
  const calls = [];
  for (const item of items) {
    if (!isObject(item)) refuse(400, 'each call is an object {chain, method, params}');
    const c = jsonInt(item.chain);
    if (c === null || c <= 0) refuse(400, 'chain must be a chain id number');
    if (chain !== null && c !== chain) refuse(400, 'all calls of a batch must use the same chain');
    chain = c;
    if (!chainOf(pub, c)) refuse(400, 'unknown chain');
    const method = item.method;
    if (typeof method !== 'string') refuse(400, 'method must be a string');
    if (!METHODS.includes(method)) refuse(403, 'method not allowed');
    const params = item.params ?? [];
    if (!Array.isArray(params)) refuse(400, 'params must be a list');
    checkChainPolicy(c, method, pub);
    if (method === 'eth_sendRawTransaction' && batch) refuse(400, 'eth_sendRawTransaction cannot be batched');
    calls.push({ method, params: checkParams(c, method, params, pub, allow) });
  }
  return { chain, batch, send: calls[0].method === 'eth_sendRawTransaction', calls };
}

/** rpc_scrub_text(): `text` cut to `max`, every upstream URL, origin or host name replaced. */
export function scrubText(text, upstreams, max = 512) {
  const needles = [];
  for (const url of upstreams) {
    needles.push(url);
    try {
      const u = new URL(url);
      needles.push(`${u.protocol}//${u.host}`, u.hostname);
    } catch {
      // not a URL: only the string itself is replaced
    }
  }
  needles.sort((a, b) => b.length - a.length);
  let out = String(text);
  for (const n of needles) {
    if (n) out = out.replace(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), 'upstream');
  }
  out = out.replace(/[^\x20-\x7E]/g, '?');
  return out.length > max ? out.slice(0, max) : out;
}

function scrubError(error, upstreams) {
  const code = isObject(error) && Number.isInteger(error.code) ? error.code : -32000;
  const message = isObject(error) && typeof error.message === 'string' ? error.message : 'upstream error';
  const out = { code, message: scrubText(message, upstreams) };
  const data = isObject(error) ? error.data : undefined;
  if (typeof data === 'string') {
    if (isHexBytes(data, 2 + 2 * 8192)) out.data = data;
    else if (data.length <= 512) out.data = scrubText(data, upstreams);
  }
  return out;
}

/** rpc_parse_upstream(): the client answer, or null when the upstream answer is not usable. */
export function parseUpstream(text, count, batch, upstreams) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    return null;
  }
  const byId = new Map();
  for (const one of batch ? (Array.isArray(doc) ? doc : []) : [doc]) {
    if (!isObject(one) || !Number.isInteger(one.id) || one.id < 1 || one.id > count) return null;
    if (Object.hasOwn(one, 'error') && one.error !== null) byId.set(one.id, { rpcError: scrubError(one.error, upstreams) });
    else if (Object.hasOwn(one, 'result')) byId.set(one.id, { result: one.result });
    else return null;
  }
  if (byId.size !== count) return null;
  const ordered = [...byId.keys()].sort((a, b) => a - b).map(k => byId.get(k));
  return batch ? ordered : ordered[0];
}

/** rlp_tx_hash(): Keccak-256 of the raw transaction's bytes. */
export const txHash = (raw) => `0x${Buffer.from(keccak_256(Buffer.from(raw.slice(2), 'hex'))).toString('hex')}`;

const post = (fetch, url, body, timeoutMs) => fetch({
  method: 'POST', url, maxBytes: MAX_RESPONSE, timeoutMs,
  headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body
});

/** rpc_upstream_has_tx(): whether the upstream at `url` knows the transaction; false on any failure. */
async function upstreamHasTx(url, hash, fetch, leftMs) {
  if (leftMs < 1000) return false;
  try {
    const r = await post(fetch, url, JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionByHash', params: [hash] }), Math.min(UPSTREAM_TIMEOUT_MS, leftMs));
    if (r?.status !== 200) return false;
    const tx = parseUpstream(Buffer.from(r.body ?? '').toString('utf8'), 1, false, [])?.result;
    return isObject(tx) && typeof tx.hash === 'string' && tx.hash.toLowerCase() === hash;
  } catch {
    return false;
  }
}

/**
 * rpc_forward(): the first usable answer of the upstreams, in order; throws when all fail. For
 * eth_sendRawTransaction an "already known" answer, or an error from a node that has the transaction
 * after an earlier attempt failed (and may have broadcast it), becomes {result: <transaction hash>}.
 * `now` is a fake clock in tests (milliseconds).
 */
export async function forward(req, upstreams, fetch, now = Date.now) {
  const payload = req.calls.map((c, i) => ({ jsonrpc: '2.0', id: i + 1, method: c.method, params: c.params }));
  const body = JSON.stringify(req.batch ? payload : payload[0]);
  const sent = req.send ? txHash(req.calls[0].params[0]) : null;
  let mayHaveSent = false;
  const deadline = now() + TOTAL_BUDGET_MS;
  for (const url of upstreams) {
    const left = Math.floor((deadline - now()) / 1000) * 1000;
    if (left < MIN_ATTEMPT_MS) break;
    let r;
    try {
      r = await post(fetch, url, body, Math.min(UPSTREAM_TIMEOUT_MS, left));
    } catch {
      mayHaveSent = true;
      continue;
    }
    const answer = r?.status === 200 ? parseUpstream(Buffer.from(r.body ?? '').toString('utf8'), payload.length, req.batch, upstreams) : null;
    if (answer === null) {
      mayHaveSent = true;
      continue;
    }
    if (sent !== null && answer.rpcError) {
      if (ALREADY_KNOWN.test(answer.rpcError.message)
        || (mayHaveSent && await upstreamHasTx(url, sent, fetch, Math.floor((deadline - now()) / 1000) * 1000))) {
        return { result: sent };
      }
    }
    return answer;
  }
  const err = new Error('upstream request failed');
  err.status = 502;
  throw err;
}

// Global budgets of rate_limit() (the router's limiter counts per visitor). Dev only, in memory.
const globalHits = new Map();
function globalAllow(bucket, max, windowMs, now = Date.now()) {
  const recent = (globalHits.get(bucket) || []).filter(t => t > now - windowMs);
  if (recent.length >= max) return false;
  recent.push(now);
  globalHits.set(bucket, recent);
  return true;
}

/**
 * The request body, at most `limit` bytes. A larger body is read to its end and dropped (rather than
 * cutting the connection, which the router's readBody does), so the client gets the 413 answer; one
 * sending more than 16 times the limit is cut off.
 */
function readCapped(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
      else if (size > 16 * limit) req.destroy(); // not a mistaken client: stop reading
    });
    req.on('close', () => resolve({ text: '', tooBig: true }));
    req.on('end', () => resolve({ text: Buffer.concat(chunks).toString('utf8'), tooBig: size > limit }));
    req.on('error', reject);
  });
}

const tooMany = (jsonError, windowMs) => jsonError(429, 'too many requests, try again in a few minutes', { 'Retry-After': String(windowMs / 1000) });
const busy = (jsonError, windowMs) => jsonError(429, 'the service is busy, try again in a few minutes', { 'Retry-After': String(windowMs / 1000) });

export async function handle({ req, method, json, jsonError, allow, fetch, serverConfig, rpcAllowlist }) {
  if (method !== METHOD) return jsonError(405, 'use POST', { Allow: 'POST' });
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') return jsonError(415, 'send the request as application/json');
  // Every request from here on costs the visitor a slot, refused ones too (as in rpc.php).
  if (!allow('rpc', REQUESTS_PER_MINUTE, 60_000)) return tooMany(jsonError, 60_000);
  if (!globalAllow('rpc', REQUESTS_PER_MINUTE_ALL, 60_000)) return busy(jsonError, 60_000);
  const { text: raw, tooBig } = await readCapped(req, MAX_BODY);
  if (tooBig) return jsonError(413, 'request too large');
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return jsonError(400, 'body must be JSON');
  }
  const pub = serverConfig?.public || {};
  let checked;
  try {
    checked = checkRequest(body, pub, rpcAllowlist ?? loadAllowlist());
  } catch (e) {
    if (e instanceof RpcRefused) return jsonError(e.status, e.message);
    throw e;
  }
  // rate_limit('rpc-send', …) for a send; rpc_charge_calls(): one slot per call for reads.
  const [bucket, max, windowMs, globalMax, cost] = checked.send
    ? ['rpc-send', 10, 600_000, 200, 1]
    : ['rpc-calls', CALLS_PER_MINUTE, 60_000, CALLS_PER_MINUTE_ALL, checked.calls.length];
  for (let i = 0; i < cost; i++) {
    if (!allow(bucket, max, windowMs)) return tooMany(jsonError, windowMs);
    if (!globalAllow(bucket, globalMax, windowMs)) return busy(jsonError, windowMs);
  }

  const upstreams = (serverConfig?.private?.rpcUpstreams?.[String(checked.chain)] || []).filter(u => typeof u === 'string');
  if (upstreams.length === 0) return jsonError(503, 'no upstream is configured for this chain');
  try {
    return json(200, await forward(checked, upstreams, fetch));
  } catch (e) {
    if (e?.status === 502) return jsonError(502, 'upstream request failed');
    throw e;
  }
}

// ---- lib-rlp.php: strict decoding of type-2 (EIP-1559) raw transactions ----

export class RlpError extends Error {}
const MAX_TX_BYTES = 64 * 1024;
const rlpFail = (message) => { throw new RlpError(message); };
const toHex = (bytes) => Buffer.from(bytes).toString('hex');

function decodeItem(buf, state, end, depth) {
  if (depth > 4) rlpFail('RLP nested too deeply');
  if (state.pos >= end) rlpFail('RLP item truncated');
  const p = buf[state.pos];
  if (p < 0x80) {
    state.pos++;
    return buf.subarray(state.pos - 1, state.pos);
  }
  if (p <= 0xbf) {
    let len;
    if (p <= 0xb7) {
      len = p - 0x80;
      state.pos++;
    } else {
      len = longLength(buf, state, end, p - 0xb7);
    }
    if (len > end - state.pos) rlpFail('RLP string truncated');
    const s = buf.subarray(state.pos, state.pos + len);
    if (len === 1 && s[0] < 0x80) rlpFail('non-canonical RLP: single byte below 0x80 in a string header');
    state.pos += len;
    return s;
  }
  let len;
  if (p <= 0xf7) {
    len = p - 0xc0;
    state.pos++;
  } else {
    len = longLength(buf, state, end, p - 0xf7);
  }
  if (len > end - state.pos) rlpFail('RLP list truncated');
  const listEnd = state.pos + len;
  const items = [];
  while (state.pos < listEnd) items.push(decodeItem(buf, state, listEnd, depth + 1));
  return items;
}

function longLength(buf, state, end, lenOfLen) {
  if (lenOfLen > 4 || state.pos + 1 + lenOfLen > end) rlpFail('RLP length truncated or too large');
  const lenBytes = buf.subarray(state.pos + 1, state.pos + 1 + lenOfLen);
  if (lenBytes[0] === 0) rlpFail('non-canonical RLP: leading zero in a length');
  const len = parseInt(toHex(lenBytes), 16);
  if (len <= 55) rlpFail('non-canonical RLP: long form for a short item');
  state.pos += 1 + lenOfLen;
  return len;
}

function quantity(bytes, maxBytes, field) {
  if (bytes.length > maxBytes) rlpFail(`${field} out of range`);
  if (bytes.length > 0 && bytes[0] === 0) rlpFail(`non-canonical RLP: leading zero in ${field}`);
  const hex = toHex(bytes).replace(/^0+/, '');
  return `0x${hex === '' ? '0' : hex}`;
}

/** rlp_decode_type2_tx(): the fields of a type-2 raw transaction; throws RlpError. */
export function decodeType2Tx(rawHex) {
  if (typeof rawHex !== 'string' || rawHex.length < 4 || rawHex.length % 2 !== 0 || !/^0x[0-9a-fA-F]+$/.test(rawHex)) rlpFail('raw transaction must be 0x-prefixed hex');
  if ((rawHex.length - 2) / 2 > MAX_TX_BYTES) rlpFail('raw transaction too large');
  const bytes = Buffer.from(rawHex.slice(2), 'hex');
  if (bytes[0] !== 0x02) rlpFail('only type-2 (EIP-1559) transactions are accepted');
  const state = { pos: 1 };
  const payload = decodeItem(bytes, state, bytes.length, 0);
  if (state.pos !== bytes.length) rlpFail('trailing bytes after the transaction');
  if (!Array.isArray(payload) || payload.length !== 12) rlpFail('a type-2 transaction is a list of 12 items');
  const [chainId, nonce, tip, maxFee, gas, to, value, data, accessList, yParity, r, s] = payload;
  for (const item of [chainId, nonce, tip, maxFee, gas, to, value, data, yParity, r, s]) {
    if (Array.isArray(item)) rlpFail('unexpected list in a transaction field');
  }
  if (chainId.length > 7) rlpFail('chain id out of range');
  if (to.length !== 0 && to.length !== 20) rlpFail('to must be empty or 20 bytes');
  const parity = quantity(yParity, 1, 'yParity');
  if (parity !== '0x0' && parity !== '0x1') rlpFail('yParity must be 0 or 1');
  if (!Array.isArray(accessList)) rlpFail('accessList must be a list');
  const list = accessList.map((entry) => {
    if (!Array.isArray(entry) || entry.length !== 2 || Array.isArray(entry[0]) || entry[0].length !== 20 || !Array.isArray(entry[1])) {
      rlpFail('accessList entries are [address, [storageKey...]]');
    }
    const storageKeys = entry[1].map((key) => {
      if (Array.isArray(key) || key.length !== 32) rlpFail('storage keys are 32 bytes');
      return `0x${toHex(key)}`;
    });
    return { address: `0x${toHex(entry[0])}`, storageKeys };
  });
  return {
    type: 2,
    chainId: parseInt(quantity(chainId, 7, 'chainId').slice(2), 16),
    nonce: quantity(nonce, 8, 'nonce'),
    maxPriorityFeePerGas: quantity(tip, 32, 'maxPriorityFeePerGas'),
    maxFeePerGas: quantity(maxFee, 32, 'maxFeePerGas'),
    gas: quantity(gas, 32, 'gas'),
    to: to.length === 0 ? null : `0x${toHex(to)}`,
    value: quantity(value, 32, 'value'),
    data: `0x${toHex(data)}`,
    accessList: list,
    yParity: parity === '0x1' ? 1 : 0,
    r: quantity(r, 32, 'r'),
    s: quantity(s, 32, 's')
  };
}
