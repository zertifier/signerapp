// Client for POST /signerapp/api/probe: allowlisted provider endpoints and Ocean DDO lookups (D19, D24).
// Owner: F3b. Same-origin only (I5): the page names a node by id (public config
// `probe.providerNodes`), the relay holds its URL and the paths it may request.
import { relayPost } from './verify.js';

export const PROBE_OPS = ['endpoint', 'ddo'];
export const DDO_DID_RE = /^did:ope?:[0-9a-f]{64}$/;

/**
 * op 'endpoint': body {node, path, method?: 'GET'|'HEAD', bearer?: own published VP-JWT (after a tick)}
 * op 'ddo':      body {did: 'did:op:<64 hex>', node?}
 * @param {'endpoint'|'ddo'} op
 * @returns {Promise<{ status: number, headers: object, bodyExcerpt: string, truncated: boolean, upstream: string }>}
 * `status` is the node's HTTP status; throws RelayError when the node did not answer (502), on bad input (400) or the limit (429).
 */
export async function probe(op, body = {}) {
  if (!PROBE_OPS.includes(op)) throw new Error(`probe: unknown op ${op}`);
  return relayPost('probe', { json: { ...body, op } });
}

/**
 * The DDO in a probe('ddo') answer when, and only when, the node answered 200 with a complete
 * JSON document whose id equals `did` (D19: "Listed" needs this match, N-SO2). Otherwise null.
 */
export function ddoMatching(result, did) {
  if (!result || result.status !== 200 || result.truncated || typeof did !== 'string' || !DDO_DID_RE.test(did)) return null;
  try {
    const ddo = JSON.parse(result.bodyExcerpt);
    return ddo && typeof ddo === 'object' && ddo.id === did ? ddo : null;
  } catch {
    return null;
  }
}

// D24's four badges: NOT TESTED (before any test: the page's own state, never returned below),
// ODRL ENFORCEMENT ACTIVE, NO ENFORCEMENT OBSERVED, UNREACHABLE.
export const ENFORCEMENT_BADGES = ['not-tested', 'active', 'none', 'unreachable'];

/**
 * The D24 badge of a probe('endpoint') answer, given the request that produced it.
 * - 'active'       401/403: the request was refused (label with "HTTP n"; D24 states it for an
 *                  anonymous request, a refused bearer request shows enforcement just as well)
 * - 'none'         2xx to an ANONYMOUS request only (served without credentials)
 * - 'unreachable'  no answer (pass null: the relay threw), or any status that tests nothing about
 *                  access control (3xx, 404, 5xx...): D24's "error"; show "HTTP n" with it
 * - null           2xx to a request that carried a bearer: served with the visitor's VP, which
 *                  says nothing about anonymous access. No D24 badge: keep the last anonymous
 *                  result (or NOT TESTED) and report "served with your VP, HTTP n" beside it.
 * @param {{status:number}|null} result
 * @param {{bearer?: boolean|string|null}} [request] what was sent (`bearer` truthy when one was)
 * @returns {'active'|'none'|'unreachable'|null}
 */
export function enforcementOf(result, { bearer = null } = {}) {
  if (!result || typeof result.status !== 'number') return 'unreachable';
  if (result.status === 401 || result.status === 403) return 'active';
  if (result.status >= 200 && result.status < 300) return bearer ? null : 'none';
  return 'unreachable';
}
