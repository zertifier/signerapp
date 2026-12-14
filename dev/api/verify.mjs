// Dev mirror of website/signerapp-api/verify.php (docs/RESTORE-SPEC.md §4.2, §4.7, D22): same ops,
// checks, status codes, messages and answer shapes. Owner: F3b.
// The router (dev/signerapp-api.mjs) has already checked the method (METHOD, before the origin, as
// PHP does), refused other origins and holds the in-flight limit.
//
// Also the home of the helpers the four F3b dev routes share (readJsonBody, pemCertificates,
// fetchAll, upstreamHost), as their PHP scripts share an identical helper block.
import crypto from 'node:crypto';
import { isHttpsUrl } from '../signerapp-api.mjs';

export const METHOD = 'POST';

export const VERIFY_OPS = ['resolve-trust-anchor', 'trusted-issuers', 'bf-did', 'bf-vc', 'bf-vp', 'health'];
export const HEALTH_TTL_MS = 600_000;
const UPSTREAM_TIMEOUT_MS = 12_000;
const UPSTREAM_MAX_BYTES = 256 * 1024;

export const DID_WEB_RE = /^did:web:[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?(?:%3[aA][0-9]{1,5})?(?::[A-Za-z0-9._~-]+)*$/;
export const JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

/** An error the route answers with its own status and message (json_error() in PHP). */
class Reply extends Error {
  constructor(status, message, retryAfter = null) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}
export const reply = (status, message) => { throw new Reply(status, message); };

/** read_json_body() of the PHP scripts: 415 unless application/json, 413 too large, 400 not an object. */
export async function readJsonBody({ req, readBody }, maxBytes = 65536) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') reply(415, 'send the request as application/json');
  let raw;
  try {
    raw = await readBody(maxBytes);
  } catch (err) {
    if (err?.status === 413) reply(413, 'request too large');
    throw err;
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    reply(400, 'body must be a JSON object');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) reply(400, 'body must be a JSON object');
  return data;
}

/** The PHP rate_limit() call (per visitor only: the dev server has one visitor). */
export function limit(ctx, bucket, max, windowSeconds) {
  if (!ctx.allow(bucket, max, windowSeconds * 1000)) {
    throw new Reply(429, 'too many requests, try again in a few minutes', windowSeconds);
  }
}

/** Runs a route body; a Reply becomes its JSON error answer (anything else goes to the router: 500). */
export async function route(ctx, fn) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof Reply) {
      return ctx.jsonError(err.status, err.message, err.retryAfter ? { 'Retry-After': String(err.retryAfter) } : undefined);
    }
    throw err;
  }
}

const PEM_RE = /-----BEGIN CERTIFICATE-----\r?\n([A-Za-z0-9+/=\r\n]+)-----END CERTIFICATE-----/g;

/** pem_certificates() of the PHP scripts: the certificates of `text`, or a string saying why not (N-M1). */
export function pemCertificates(text, maxBytes, maxCerts = 10) {
  if (Buffer.byteLength(text, 'utf8') > maxBytes) return 'certificate chain too large';
  if (/PRIVATE KEY/i.test(text)) return 'a private key must never be sent: send the public certificate chain only';
  const blocks = [...text.matchAll(PEM_RE)];
  if (blocks.length === 0) return 'no PEM certificate found';
  if (text.replace(PEM_RE, '').replace(/[ \t\n\r\0\x0B]/g, '') !== '') return 'only PEM certificates are accepted';
  if (blocks.length > maxCerts) return `at most ${maxCerts} certificates`;
  const certs = [];
  for (const [, b64] of blocks) {
    const flat = b64.replace(/[\r\n]/g, '');
    const pem = `-----BEGIN CERTIFICATE-----\n${flat.match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
    try {
      new crypto.X509Certificate(pem);
    } catch {
      return 'a certificate does not parse';
    }
    certs.push(pem);
  }
  return certs;
}

export const upstreamHost = (url) => new URL(url).hostname;

// The messages PHP's fetch_pinned() and fetch_pinned_multi() give for a failed upstream request.
// curl reports a timeout, a reset or a body cut short alike ("upstream request failed"), while the
// router's fetchPinned() says "upstream request timed out" or rejects with a socket error: both
// become PHP's message here (§4.7: same answers in dev and PHP).
const PHP_UPSTREAM_MESSAGES = ['not an https URL', 'host does not resolve', 'host resolves to a non-public address', 'upstream response too large', 'upstream request failed'];
export const upstreamMessage = (err) => (PHP_UPSTREAM_MESSAGES.includes(err?.message) ? err.message : 'upstream request failed');

/**
 * fetch_pinned_multi() of the PHP scripts, over the router's pinned fetch: every request at once,
 * each answer or { error }. `truncate` keeps the first maxBytes instead of failing (the router's
 * fetch fails on a larger body, so the dev mirror reads up to 1 MiB and cuts; see .cr/F3b.md).
 * A body that stops early (timeout or reset after the status line) is an error, never a short
 * answer: the router's fetchPinned() rejects then, as fetch_pinned_multi() now does (I10).
 */
export async function fetchAll(fetch, reqs, timeoutMs) {
  const entries = await Promise.all(Object.entries(reqs).map(async ([key, r]) => {
    try {
      const res = await fetch({
        method: r.method, url: r.url, headers: r.headers || {}, body: r.body ?? null, timeoutMs,
        maxBytes: r.truncate ? Math.max(r.maxBytes, 1024 * 1024) : Math.max(r.maxBytes, 1)
      });
      const body = Buffer.from(res.body ?? '');
      const truncated = Boolean(r.truncate && body.length > r.maxBytes);
      const headers = { ...(res.headers || {}) };
      if (res.type && !headers['content-type']) headers['content-type'] = res.type;
      return [key, { status: res.status, type: res.type || '', body: truncated ? body.subarray(0, r.maxBytes) : body, truncated, headers }];
    } catch (err) {
      return [key, { error: upstreamMessage(err) }];
    }
  }));
  return Object.fromEntries(entries);
}

/** The configured nodes of `list` (id, name, endpoint), only well-formed https entries. */
function verifyNodes(serverConfig, list) {
  let cfg = serverConfig?.private?.verify?.[list] ?? [];
  if (list === 'trustedIssuers') cfg = [cfg];
  const nodes = (Array.isArray(cfg) ? cfg : [])
    .filter(n => n && typeof n.id === 'string' && typeof n.name === 'string' && typeof n.endpoint === 'string' && isHttpsUrl(n.endpoint))
    .map(n => ({ id: n.id, name: n.name, endpoint: n.endpoint.replace(/\/+$/, '') }));
  if (nodes.length === 0) throw new Error(`config.d/verify.json: no ${list} configured`);
  return nodes;
}

function pickNodes(nodes, input) {
  if (!Object.hasOwn(input, 'node') || input.node === null) return nodes;
  const node = nodes.find(n => n.id === input.node);
  if (!node) reply(400, 'unknown node');
  return [node];
}

function resultOf(node, r, health = false) {
  let entry = { id: node.id, name: node.name, upstream: upstreamHost(node.endpoint) };
  if (node.kind) entry = { kind: node.kind, ...entry };
  if (r.error) return { ...entry, status: 0, ok: false, error: r.error };
  entry = { ...entry, status: r.status, ok: health ? r.status < 500 : r.status >= 200 && r.status < 300 };
  if (health) return entry;
  const text = r.body.toString('utf8');
  if (text === '') return { ...entry, data: null };
  try {
    return { ...entry, data: JSON.parse(text) };
  } catch {
    return { ...entry, text: r.body.subarray(0, 2048).toString('utf8') };
  }
}

// The health report, cached in memory for HEALTH_TTL_MS (PHP: /tmp/signerapp-health.json).
let healthCache = null;
export function resetHealthCache(value = null) {
  healthCache = value;
}

async function health(ctx) {
  if (healthCache && Date.now() - healthCache.at < HEALTH_TTL_MS) return ctx.json(200, { ...healthCache.report, cached: true });
  const targets = [];
  for (const [section, kind] of [['notaries', 'notary'], ['clearingHouses', 'clearingHouse']]) {
    for (const e of ctx.endpoints?.[section] || []) {
      if (typeof e?.id === 'string' && typeof e.endpoint === 'string' && isHttpsUrl(e.endpoint)) {
        targets.push({ kind, id: e.id, name: String(e.name ?? e.id), endpoint: e.endpoint });
      }
    }
  }
  for (const [list, kind] of [['basicFunctions', 'basicFunctions'], ['trustAnchorRegistries', 'registry']]) {
    for (const n of verifyNodes(ctx.serverConfig, list)) targets.push({ kind, ...n });
  }
  const answers = await fetchAll(ctx.fetch, Object.fromEntries(targets.map((t, i) => [i, { method: 'HEAD', url: t.endpoint, maxBytes: 0 }])), 8000);
  const results = targets.map((t, i) => resultOf(t, answers[i], true));
  const report = { op: 'health', checkedAt: nowIso(), total: results.length, results };
  healthCache = { at: Date.now(), report };
  return ctx.json(200, { ...report, cached: false });
}

export async function handle(ctx) {
  if (ctx.method !== METHOD) return ctx.jsonError(405, 'use POST', { Allow: 'POST' });
  return route(ctx, async () => {
    const input = await readJsonBody(ctx);
    const op = input.op;
    if (typeof op !== 'string' || !VERIFY_OPS.includes(op)) reply(400, 'unknown op');
    if (Object.hasOwn(input, 'node') && input.node !== null && typeof input.node !== 'string') reply(400, 'unknown node');

    let nodes = [];
    let job = null;
    if (op === 'bf-did') {
      const did = input.did;
      if (typeof did !== 'string' || did.length > 256 || !DID_WEB_RE.test(did)) reply(400, 'did must be a did:web');
      nodes = pickNodes(verifyNodes(ctx.serverConfig, 'basicFunctions'), input);
      job = n => ({ method: 'GET', url: `${n.endpoint}/api/did/${encodeURIComponent(did)}/verification`, headers: { Accept: 'application/json' } });
    } else if (op === 'bf-vc' || op === 'bf-vp') {
      const jwt = input.jwt;
      if (typeof jwt !== 'string' || jwt.length > 48 * 1024 || !JWT_RE.test(jwt)) reply(400, 'jwt must be a compact JWT');
      nodes = pickNodes(verifyNodes(ctx.serverConfig, 'basicFunctions'), input);
      const [path, type] = op === 'bf-vc'
        ? ['/api/jwt/compliance-verification', 'application/vc+jwt']
        : ['/api/jwt/signature-validation', 'application/vp+jwt'];
      job = n => ({ method: 'POST', url: n.endpoint + path, headers: { 'Content-Type': type, Accept: 'application/json' }, body: jwt });
    } else if (op === 'resolve-trust-anchor') {
      const certs = typeof input.certs === 'string' ? pemCertificates(input.certs, 32 * 1024) : 'certs must be a PEM certificate chain';
      if (typeof certs === 'string') reply(400, certs);
      nodes = pickNodes(verifyNodes(ctx.serverConfig, 'trustAnchorRegistries'), input);
      const chain = JSON.stringify({ certs: certs.join('') });
      job = n => ({ method: 'POST', url: `${n.endpoint}/api/trustAnchor/chain`, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: chain });
    } else if (op === 'trusted-issuers') {
      nodes = verifyNodes(ctx.serverConfig, 'trustedIssuers');
      job = n => ({ method: 'GET', url: `${n.endpoint}/api/trusted-issuers`, headers: { Accept: 'application/json' } });
    }

    limit(ctx, 'verify', 20, 600);

    if (op === 'health') return health(ctx);
    const answers = await fetchAll(ctx.fetch, Object.fromEntries(nodes.map(n => [n.id, { ...job(n), maxBytes: UPSTREAM_MAX_BYTES }])), UPSTREAM_TIMEOUT_MS);
    const results = nodes.map(n => resultOf(n, answers[n.id]));
    return ctx.json(200, { op, checkedAt: nowIso(), total: results.length, results });
  });
}
