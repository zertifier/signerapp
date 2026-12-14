// Client for POST /signerapp/api/rpc: allowlisted JSON-RPC reads and raw transactions (D12, §3.6,
// §4.2 of docs/RESTORE-SPEC.md). Owner: F3a. Same-origin requests to /signerapp/api/* only (I5): the
// upstream nodes live in the server configuration and the relay decides which calls go through.
//
// Answers of the relay: 200 {"result"} or {"rpcError": {code, message, data?}} (a list of those for a
// batch); refusals {"error": "<message>"} with 400/403/413/415/429/502/503. Both become RpcError:
// `status` is the HTTP status, `code`/`data` the JSON-RPC error's (null for a refusal).

import { apiFetch } from '../services/rateLimit.js';

const RPC_URL = '/signerapp/api/rpc';
export const MAX_BATCH = 20;

/**
 * fetch() for the chain and config relays (also used by src/api/config.js): the app-wide apiFetch of
 * services/rateLimit.js, so with every other /signerapp/api/* request at most two are in flight
 * (nginx's per-visitor limit) and a short "busy" 429 is retried as its Retry-After says; a longer
 * 429 (the per-minute limits) comes back to the caller as an RpcError with status 429.
 */
export const relayFetch = apiFetch;

/** A JSON-RPC error answered by the relay or its upstream. */
export class RpcError extends Error {
  constructor(message, { code = null, data = null, status = null } = {}) {
    super(message);
    this.name = 'RpcError';
    this.code = code;
    this.data = data;
    this.status = status;
  }
}

async function post(body) {
  let res;
  try {
    res = await relayFetch(RPC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store'
    });
  } catch {
    throw new RpcError('the chain relay could not be reached', { status: 0 });
  }
  if ((res.headers?.get?.('content-type') || '').startsWith('text/html')) {
    throw new RpcError(`The SignerApp backend is not reachable (${RPC_URL} returned an HTML page)`, { status: res.status });
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    // not JSON: reported below
  }
  if (!res.ok) {
    const message = typeof json?.error === 'string' ? json.error : `chain relay answered HTTP ${res.status}`;
    throw new RpcError(message, { status: res.status });
  }
  if (json === null || typeof json !== 'object') {
    throw new RpcError('the chain relay sent an unreadable answer', { status: res.status });
  }
  return json;
}

/** The result of one relay answer item, or throws its RpcError. */
function unwrap(item, status) {
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    if (Object.hasOwn(item, 'result')) return item.result;
    const e = item.rpcError;
    if (e && typeof e === 'object') {
      return throwRpc(typeof e.message === 'string' ? e.message : 'JSON-RPC error', {
        code: Number.isInteger(e.code) ? e.code : null, data: e.data ?? null, status
      });
    }
  }
  return throwRpc('the chain relay sent an unreadable answer', { status });
}

function throwRpc(message, details) {
  throw new RpcError(message, details);
}

function checkArgs(chainId, method, params) {
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new RpcError('chainId must be a chain id number');
  if (typeof method !== 'string' || method === '') throw new RpcError('method must be a JSON-RPC method name');
  if (!Array.isArray(params)) throw new RpcError('params must be a list');
}

/** @returns {Promise<any>} the JSON-RPC result; errors throw RpcError. */
export async function rpc(chainId, method, params = []) {
  checkArgs(chainId, method, params);
  return unwrap(await post({ chain: chainId, method, params }), 200);
}

/**
 * Several calls on one chain in one request, answered in order.
 * @param {Array<{ method: string, params?: any[] }>} calls at most 20
 * @returns {Promise<any[]>} the results; the first failed call throws its RpcError (with `index`).
 */
export async function rpcBatch(chainId, calls) {
  if (!Array.isArray(calls)) throw new RpcError('calls must be a list');
  if (calls.length > MAX_BATCH) throw new RpcError(`a batch holds at most ${MAX_BATCH} calls`);
  if (calls.length === 0) return [];
  const body = calls.map((call) => {
    // `= {}` in the parameter list would not cover null; a bad element must still be an RpcError.
    const { method, params = [] } = call !== null && typeof call === 'object' ? call : {};
    checkArgs(chainId, method, params);
    return { chain: chainId, method, params };
  });
  const answer = await post(body);
  if (!Array.isArray(answer) || answer.length !== calls.length) {
    throw new RpcError('the chain relay sent an unreadable answer', { status: 200 });
  }
  return answer.map((item, index) => {
    try {
      return unwrap(item, 200);
    } catch (e) {
      e.index = index;
      throw e;
    }
  });
}
