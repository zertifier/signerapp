// Dev mirror of website/signerapp-api/probe.php (docs/RESTORE-SPEC.md §4.2, §4.7, D19, D24): same
// checks, status codes, messages and answer shape. Nodes by id only (config.d/probe.json
// providerNodes with their path patterns; config.d/ocean.json oceanNodes). Owner: F3b.
// The router (dev/signerapp-api.mjs) has already checked the method (METHOD, before the origin, as
// PHP does), refused other origins and holds the in-flight limit.
import { isHttpsUrl } from '../signerapp-api.mjs';
import { readJsonBody, reply, limit, route, fetchAll, upstreamHost } from './verify.mjs';

export const METHOD = 'POST';

const TIMEOUT_MS = 15_000;
export const ENDPOINT_EXCERPT = 4 * 1024;
export const DDO_EXCERPT = 64 * 1024;
// Headers passed back: what tells whether access control is in force, and nothing that sets state.
export const PROBE_HEADERS = ['content-type', 'content-length', 'www-authenticate', 'location', 'allow', 'retry-after', 'access-control-allow-origin'];
export const DDO_DID_RE = /^did:ope?:[0-9a-f]{64}$/;
const BEARER_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function probeNodes(serverConfig, section, list) {
  const nodes = (serverConfig?.private?.[section]?.[list] || [])
    .filter(n => n && typeof n.id === 'string' && typeof n.base === 'string' && isHttpsUrl(n.base) && ['', '/'].includes(new URL(n.base).pathname))
    .map(n => ({ id: n.id, name: String(n.name ?? n.id), base: n.base.replace(/\/+$/, ''), paths: Array.isArray(n.paths) ? n.paths : [] }));
  if (nodes.length === 0) throw new Error(`config: no ${section}.${list} configured`);
  return nodes;
}

/** Does `path` match one of the node's patterns? The patterns are ours (config), anchored. */
export function pathAllowed(node, path) {
  return node.paths.some(re => typeof re === 'string' && re.startsWith('^') && re.endsWith('$') && new RegExp(re).test(path));
}

export async function handle(ctx) {
  if (ctx.method !== METHOD) return ctx.jsonError(405, 'use POST', { Allow: 'POST' });
  return route(ctx, async () => {
    const input = await readJsonBody(ctx);
    let node;
    let req;
    if (input.op === 'endpoint') {
      node = probeNodes(ctx.serverConfig, 'probe', 'providerNodes').find(n => n.id === input.node);
      if (!node) reply(400, 'unknown node');
      const path = input.path;
      if (typeof path !== 'string' || path === '' || path[0] !== '/' || path.length > 1100 || /[^\x21-\x7E]/.test(path)
        || path.includes('..') || path.includes('#') || path.includes('\\') || path.startsWith('//')
        || !pathAllowed(node, path)) {
        reply(400, 'path not allowed on this node');
      }
      const method = input.method ?? 'GET';
      if (!['GET', 'HEAD'].includes(method)) reply(400, 'method must be GET or HEAD');
      const headers = { Accept: 'application/json, */*;q=0.5' };
      const bearer = input.bearer ?? null;
      if (bearer !== null) {
        if (typeof bearer !== 'string' || bearer.length > 32 * 1024 || !BEARER_RE.test(bearer)) reply(400, 'bearer must be a compact JWT');
        headers.Authorization = `Bearer ${bearer}`;
      }
      req = { method, url: node.base + path, headers, maxBytes: ENDPOINT_EXCERPT, truncate: true };
    } else if (input.op === 'ddo') {
      const did = input.did;
      if (typeof did !== 'string' || !DDO_DID_RE.test(did)) reply(400, 'did must be did:op:<64 hex digits>');
      const nodes = probeNodes(ctx.serverConfig, 'ocean', 'oceanNodes');
      node = Object.hasOwn(input, 'node') && input.node !== null ? nodes.find(n => n.id === input.node) : nodes[0];
      if (!node) reply(400, 'unknown node');
      req = { method: 'GET', url: `${node.base}/api/aquarius/assets/ddo/${did}`, headers: { Accept: 'application/json' }, maxBytes: DDO_EXCERPT, truncate: true };
    } else {
      reply(400, 'unknown op');
    }

    limit(ctx, 'probe', 20, 600);

    const r = (await fetchAll(ctx.fetch, { probe: req }, TIMEOUT_MS)).probe;
    if (r.error) reply(502, r.error);
    const headers = {};
    for (const h of PROBE_HEADERS) if (r.headers[h] !== undefined) headers[h] = String(r.headers[h]);
    return ctx.json(200, {
      status: r.status,
      headers,
      bodyExcerpt: r.body.toString('utf8'),
      truncated: r.truncated,
      upstream: upstreamHost(node.base)
    });
  });
}
