// Client for POST /signerapp/api/verify: Basic Functions, Trust Anchor, trusted issuers, health,
// Basic Functions versions (D22).
// Owner: F3b. Same-origin requests to /signerapp/api/* only (I5); the relay picks the upstreams from
// its own allowlist (website/signerapp-api/config.d/verify.json), the page names nodes by id.
//
// Remote answers are information only: "Certified" comes from HEAD's local compliance check, never
// from these results, and trusted-issuer membership never upgrades anything (D22, N-V1, N-V2).
//
// Also home of relayPost()/RelayError, used by the vat, mydid and probe clients. Requests go through
// the app-wide apiFetch (services/rateLimit.js): at most two in flight across the whole app, a short
// 429 retried.
import { apiFetch, retryAfterMs } from '../services/rateLimit.js';

export const API_BASE = '/signerapp/api';
export const VERIFY_OPS = ['resolve-trust-anchor', 'trusted-issuers', 'bf-did', 'bf-vc', 'bf-vp', 'health', 'bf-versions'];

/** A relay answer other than 200: the relay's own message and HTTP status. */
export class RelayError extends Error {
  constructor(message, { status = 0, retryAfterMs: wait = null } = {}) {
    super(message);
    this.name = 'RelayError';
    this.status = status;
    this.rateLimited = status === 429;
    this.retryAfterMs = wait;
    this.notEnabled = status === 501;
  }
}

/**
 * POST to /signerapp/api/<name> and return the relay's JSON answer; any other status than 2xx
 * throws a RelayError with the relay's message.
 * @param {string} name
 * @param {{ json?: object, text?: string, headers?: Record<string,string> }} request
 */
export async function relayPost(name, { json, text, headers = {} } = {}) {
  const init = { method: 'POST', headers: { ...headers }, credentials: 'same-origin' };
  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(json);
  } else {
    init.body = text ?? '';
  }
  const res = await apiFetch(`${API_BASE}/${name}`, init);
  const type = res.headers?.get?.('content-type') || '';
  const body = await res.text();
  if (type.startsWith('text/html')) {
    throw new RelayError(`The SignerApp backend is not reachable (${API_BASE}/${name} returned an HTML page)`, { status: res.status });
  }
  let data = null;
  try {
    data = JSON.parse(body);
  } catch {
    // reported below
  }
  if (!res.ok) {
    const wait = res.status === 429 ? retryAfterMs(res.headers?.get?.('retry-after')) : null;
    throw new RelayError(typeof data?.error === 'string' ? data.error : `${API_BASE}/${name}: HTTP ${res.status}`, { status: res.status, retryAfterMs: wait });
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new RelayError(`${API_BASE}/${name}: the answer is not a JSON object`, { status: res.status });
  }
  return data;
}

/**
 * One verify op. `body` holds the op's fields: bf-did {did}, bf-vc/bf-vp {jwt},
 * resolve-trust-anchor {certs: PEM chain}, trusted-issuers {}, health {}, bf-versions {}; plus an optional
 * `node` id to ask one node only (otherwise every node of the op's allowlist is asked).
 *
 * Returns {status, upstream, data} as in §3.6, and the full per-node list:
 *  - one node answered for (a `node` was given, or trusted-issuers): `status` is that node's HTTP
 *    status (0 when it did not answer), `upstream` its host, `data` its JSON answer (null if none)
 *    and `error` why it did not answer;
 *  - several nodes: `status` 200 (the relay's), `upstream` their hosts, `data` null.
 * `results` = [{id, name, upstream, status, ok, data?, text?, error?, kind? (health)}],
 * `total` = the allowlist size (the m of n/m, N-V3), `checkedAt`, `cached` (health only).
 * bf-versions (a GET of each Basic Functions node's root, nothing else; cached 600 s by the relay)
 * answers `nodes` = [{id, name, accredited, staging, reachable, version ('1.5.0' | null), versionRaw}]
 * instead of `results`: it is passed through as `nodes`.
 *
 * @returns {Promise<{status:number, upstream:string, data:any, error?:string, results:object[], total:number, checkedAt:string, cached?:boolean}>}
 */
export async function verify(op, body = {}) {
  if (!VERIFY_OPS.includes(op)) throw new Error(`verify: unknown op ${op}`);
  const answer = await relayPost('verify', { json: { ...body, op } });
  const results = Array.isArray(answer.results) ? answer.results : [];
  const single = results.length === 1 ? results[0] : null;
  const out = {
    status: single ? single.status : 200,
    upstream: single ? single.upstream : [...new Set(results.map(r => r.upstream))].join(', '),
    data: single ? (single.data ?? null) : null,
    results,
    total: typeof answer.total === 'number' ? answer.total : results.length,
    checkedAt: answer.checkedAt
  };
  if (single?.error) out.error = single.error;
  if (typeof answer.cached === 'boolean') out.cached = answer.cached;
  if (Array.isArray(answer.nodes)) out.nodes = answer.nodes;
  return out;
}

/** A Basic Functions result (bf-did, bf-vc, bf-vp) the node itself reported as valid (b4's rule). */
export const bfValid = (result) => Boolean(result && result.status >= 200 && result.status < 300 && result.data?.valid === true);

/** A Trust Anchor result the registry answered with result true (b4's rule). */
export const trustAnchorValid = (result) => Boolean(result && result.status === 200 && (result.data === true || result.data?.result === true));

/** n/m over a result list: n results passing `pass`, m = `total` (the allowlist size). */
export const score = (results, total, pass) => `${(results || []).filter(pass).length}/${total}`;
