// The SignerApp backend for `npm run dev`: the same endpoints, checks and limits as
// website/signerapp-api/*.php, so the app behaves the same in dev and in production.
//
//   GET  /signerapp/api/notary?notary=<id>&type=<type>&value=<number>&vcId=<url>&subjectId=<url>
//   GET  /signerapp/api/resolve?url=<https url ending in .json, .jwt or .pem>
//   POST /signerapp/api/compliance?ch=<id>&vcid=<https url>   body: a VP-JWT (application/vp+jwt)
//   GET  /agreements/<name>.docx   website/content/agreements/<name>.docx, as nginx serves it (F7)
//
// This file is the router. The endpoints added by the restore (docs/RESTORE-SPEC.md §4.2, §4.7)
// live in dev/api/<name>.mjs, one owner each, and get a context with the helpers below:
//   config, rpc, verify, vat, mydid, probe, publish, publish-uploader   (dev/api/<name>.mjs; 501 until implemented)
//   gas-request                                       (here: 503 with the mailto fallback, no SMTP in dev)
//
// Only notaries and Clearing Houses from endpoints.json are called. Every outgoing request is
// plain https on port 443 to a host whose every address is public, and the connection is pinned
// to the address that was checked (no DNS rebinding between check and connect). Redirects are
// not followed. Requests from other origins are refused: this must never be an open proxy for
// whatever page the developer happens to have open.
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as configRoute from './api/config.mjs';
import * as rpcRoute from './api/rpc.mjs';
import * as verifyRoute from './api/verify.mjs';
import * as vatRoute from './api/vat.mjs';
import * as mydidRoute from './api/mydid.mjs';
import * as probeRoute from './api/probe.mjs';
import * as publishRoute from './api/publish.mjs';
import * as publishUploaderRoute from './api/publish-uploader.mjs';

export const API_PREFIX = '/signerapp/api/';

// The restore's endpoints served by dev/api/<name>.mjs: each module exports
// handle(ctx) => Promise<void>, with ctx = { req, res, url, client, method, json, jsonError,
// readBody, allow, fetch, endpoints, serverConfig }.
export const DEV_ROUTES = {
  config: configRoute, rpc: rpcRoute, verify: verifyRoute, vat: vatRoute,
  mydid: mydidRoute, probe: probeRoute, publish: publishRoute, 'publish-uploader': publishUploaderRoute
};

// The data-space agreements the app fetches same-origin from /agreements/<name>.docx (F7, I5):
// in production nginx serves website/content/agreements/; in dev this router does, one file
// directly in that folder, nothing else (no other extension, no sub-path, no traversal).
export const AGREEMENTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../website/content/agreements');
export const AGREEMENTS_PREFIX = '/agreements/';
const AGREEMENT_NAME = /^[A-Za-z0-9._-]+\.docx$/;
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** GET|HEAD /agreements/<name>.docx from AGREEMENTS_DIR; 404 for any other name or a missing file. */
function serveAgreement(req, res, rawPath, dir = AGREEMENTS_DIR) {
  const name = rawPath.slice(AGREEMENTS_PREFIX.length);
  if (!['GET', 'HEAD'].includes(req.method)) return jsonError(res, 405, 'use GET', { Allow: 'GET, HEAD' });
  if (!AGREEMENT_NAME.test(name)) return jsonError(res, 404, 'not found');
  let bytes;
  try {
    bytes = fs.readFileSync(path.join(dir, name));
  } catch {
    return jsonError(res, 404, 'not found');
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', DOCX_TYPE);
  res.setHeader('Content-Length', String(bytes.length));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(req.method === 'HEAD' ? undefined : bytes);
}

// website/signerapp-api: server-config.json + config.d/*.json, merged as lib-config.php does.
export const SERVER_CONFIG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../website/signerapp-api');

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// As config_merge() in lib-config.php: an empty object or list never replaces an object.
function mergeConfig(base, extra) {
  const out = { ...base };
  for (const [k, v] of Object.entries(extra)) {
    if (Array.isArray(v) && v.length === 0 && isPlainObject(out[k])) continue;
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? mergeConfig(out[k], v) : v;
  }
  return out;
}

/** { public, private } of the server configuration in `dir`; empty sections if it is missing. */
export function loadServerConfig(dir = SERVER_CONFIG_DIR) {
  let config = { public: {}, private: {} };
  const files = [path.join(dir, 'server-config.json')];
  const configD = path.join(dir, 'config.d');
  if (fs.existsSync(configD)) files.push(...fs.readdirSync(configD).filter(f => f.endsWith('.json')).sort().map(f => path.join(configD, f)));
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    config = mergeConfig(config, { public: doc.public || {}, private: doc.private || {} });
  }
  return config;
}

// Same list as BLOCKED_RANGES in lib.php. ::/96 covers IPv4-compatible addresses in any spelling
// (::7f00:1 is ::127.0.0.1), ::ffff:0:0/96 IPv4-mapped and ::ffff:0:0:0/96 SIIT-translated ones.
export const BLOCKED_RANGES = [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4',
  '::/96', '::ffff:0:0/96', '::ffff:0:0:0/96', '64:ff9b::/96', '64:ff9b:1::/48', '100::/64', '2001::/23',
  '2001:db8::/32', '2002::/16', '3fff::/20', '5f00::/16', 'fc00::/7', 'fe80::/10', 'fec0::/10', 'ff00::/8'
];

/** An IP address as { family, bits, value: BigInt }, or null. Parsed here, not by net.BlockList,
 *  whose handling of IPv4-mapped and embedded-IPv4 forms differs between Node versions. */
export function ipToBigInt(ip) {
  const family = net.isIP(ip);
  if (family === 4) {
    return { family, bits: 32, value: ip.split('.').reduce((acc, o) => (acc << 8n) | BigInt(Number(o)), 0n) };
  }
  if (family !== 6) return null;
  let text = ip.toLowerCase();
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (v4) {
    const n = ipToBigInt(v4[1]).value;
    text = `${text.slice(0, -v4[1].length)}${(n >> 16n).toString(16)}:${(n & 0xffffn).toString(16)}`;
  }
  const [head, tail] = text.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined && tail !== '' ? tail.split(':') : [];
  const groups = tail === undefined ? h : [...h, ...Array(8 - h.length - t.length).fill('0'), ...t];
  if (groups.length !== 8) return null;
  return { family, bits: 128, value: groups.reduce((acc, g) => (acc << 16n) | BigInt(parseInt(g, 16)), 0n) };
}

const BLOCKED = BLOCKED_RANGES.map((cidr) => {
  const [addr, prefix] = cidr.split('/');
  const { family, bits, value } = ipToBigInt(addr);
  const shift = BigInt(bits - Number(prefix));
  return { family, shift, network: value >> shift };
});

export function isPublicIp(ip) {
  const parsed = ipToBigInt(ip);
  if (!parsed) return false;
  return !BLOCKED.some(r => r.family === parsed.family && (parsed.value >> r.shift) === r.network);
}

const HOST_NAME = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/i;

/** Same rules as is_https_url() in lib.php. */
export function isHttpsUrl(url, allowFragment = false) {
  if (typeof url !== 'string' || url === '' || url.length > 512 || /[^\x21-\x7E]/.test(url)) return false;
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || !u.hostname) return false;
  if (u.username || u.password) return false;
  if (url.includes('#') && !allowFragment) return false;
  // URL drops :443 for https, so any port left is another one.
  if (u.port !== '') return false;
  const host = u.hostname;
  return HOST_NAME.test(host) || net.isIP(host) !== 0 || /^\[[0-9a-f:.]+\]$/i.test(host);
}

export class UpstreamError extends Error {
  /** timedOut: the request ran into its timeout (curl error 28 in PHP); only compliance answers it differently (504). */
  constructor(message, status = 502, timedOut = false) {
    super(message);
    this.status = status;
    this.timedOut = timedOut;
  }
}

/** One address of `host`, if every A and AAAA record is public (a mixed answer is refused). */
export async function vettedIp(host, resolver = dns) {
  const literal = host.replace(/^\[|\]$/g, '');
  let ips;
  if (net.isIP(literal)) {
    ips = [literal];
  } else {
    const [v4, v6] = await Promise.all([
      resolver.resolve4(host).catch(() => []),
      resolver.resolve6(host).catch(() => [])
    ]);
    ips = [...v4, ...v6];
  }
  if (ips.length === 0) throw new UpstreamError('host does not resolve');
  if (!ips.every(isPublicIp)) throw new UpstreamError('host resolves to a non-public address', 400);
  return ips.find(ip => net.isIPv4(ip)) || ips[0];
}

/**
 * One https request connected to the vetted address; redirects are returned, not followed.
 * Resolves { status, type, headers, body, truncated } (fetch_pinned() / fetch_pinned_multi() of
 * lib.php). A body above maxBytes rejects ('upstream response too large'), or with `truncate`
 * keeps its first maxBytes, stops reading and resolves with truncated: true. A timeout, or a
 * socket error or early close after the status line, rejects with PHP's 'upstream request
 * failed' (502): a body cut short is never a short answer (I10).
 */
export async function fetchPinned({ method, url, maxBytes, timeoutMs, headers = {}, body = null, truncate = false }) {
  if (!isHttpsUrl(url)) throw new UpstreamError('not an https URL', 400);
  const target = new URL(url);
  const ip = await vettedIp(target.hostname);
  const family = net.isIP(ip);
  const failed = () => new UpstreamError('upstream request failed');
  const timedOut = () => new UpstreamError('upstream request failed', 502, true);

  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (fn, value) => { if (!settled) { settled = true; fn(value); } };
    const req = https.request(target, {
      method,
      headers: { ...headers, 'User-Agent': 'EMPOWER-X-SignerApp/1.0 (dev)' },
      timeout: timeoutMs,
      // Pin the connection to the address checked above; TLS is still verified against the host name.
      lookup: (_hostname, options, callback) => {
        if (options?.all) callback(null, [{ address: ip, family }]);
        else callback(null, ip, family);
      },
      agent: false
    }, (res) => {
      const chunks = [];
      let size = 0;
      const answer = (truncated) => ({
        status: res.statusCode,
        type: String(res.headers['content-type'] || ''),
        headers: res.headers,
        body: Buffer.concat(chunks),
        truncated
      });
      res.on('data', (chunk) => {
        if (settled) return;
        const room = maxBytes - size;
        size += chunk.length;
        if (chunk.length > room) {
          if (truncate) {
            if (room > 0) chunks.push(chunk.subarray(0, room));
            done(resolve, answer(true));
            req.destroy(); // stop reading: the rest is never downloaded
          } else {
            // Settle now: the rest of the body may already be parsed, and its 'end' must not
            // resolve a short answer.
            done(reject, new UpstreamError('upstream response too large'));
            req.destroy();
          }
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => done(resolve, answer(false)));
      res.on('error', (err) => done(reject, err instanceof UpstreamError ? err : failed()));
      res.on('close', () => { if (!res.complete) done(reject, failed()); });
    });
    const deadline = setTimeout(() => req.destroy(timedOut()), timeoutMs);
    // PHP's CURLOPT_CONNECTTIMEOUT (min(5 s, timeout)): a host that cannot be reached is an ordinary
    // failure (502), never "no answer in time"; only a request whose connection was made times out.
    const connectLimit = setTimeout(() => req.destroy(failed()), Math.min(5000, timeoutMs));
    req.on('socket', (socket) => {
      const connected = () => clearTimeout(connectLimit);
      if (!socket.connecting) connected();
      else socket.once(target.protocol === 'https:' ? 'secureConnect' : 'connect', connected);
    });
    req.on('timeout', () => req.destroy(timedOut()));
    req.on('error', (err) => done(reject, err instanceof UpstreamError ? err : failed()));
    req.on('close', () => { clearTimeout(deadline); clearTimeout(connectLimit); });
    if (body !== null) req.write(body);
    req.end();
  });
}

// Content types passed back as they are (PASS_TYPES in lib.php). Certificate types become
// text/plain (PEM_TYPES): a CA-certificate type could make a browser offer to install the CA.
// Anything else, HTML in particular, becomes an opaque download.
export const PASS_TYPES = [
  'application/json', 'application/ld+json', 'application/did+json', 'application/did+ld+json',
  'application/jwt', 'application/vc+jwt', 'application/vp+jwt', 'application/vc+ld+jwt', 'application/vc+ld+json',
  'text/plain'
];
export const PEM_TYPES = [
  'application/x-pem-file', 'application/pem-certificate-chain', 'application/x-x509-ca-cert',
  'application/x-x509-user-cert', 'application/pkix-cert', 'application/pkix-cert+pem'
];

/**
 * relay_type() of lib.php: the Content-Type sent for an upstream one, rebuilt from the lists above.
 * The upstream string itself never goes out: browsers split Content-Type on commas and use the
 * last part, so "application/json;,text/html" would otherwise render as HTML on the app's origin.
 */
export function relayType(upstream) {
  const type = String(upstream ?? '');
  if (type.includes(',')) return 'application/octet-stream';
  const mime = type.split(';')[0].trim().toLowerCase();
  if (PASS_TYPES.includes(mime)) return mime.startsWith('text/') ? `${mime}; charset=utf-8` : mime;
  if (PEM_TYPES.includes(mime)) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

// Headers of every relayed answer (relay() in lib.php): someone else's content served from our
// origin is a download in a sandbox that no other site may embed.
export const RELAY_HEADERS = {
  'Content-Disposition': 'attachment',
  'Content-Security-Policy': "sandbox; default-src 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin'
};

function send(res, status, type, body, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v);
  res.end(body);
}

const jsonError = (res, status, message, headers) =>
  send(res, status, 'application/json; charset=utf-8', JSON.stringify({ error: message }), headers);

const sendJson = (res, status, value, headers) =>
  send(res, status, 'application/json; charset=utf-8', JSON.stringify(value), headers);

function relay(res, upstream) {
  send(res, upstream.status, relayType(upstream.type), upstream.body, RELAY_HEADERS);
}

/** What the limits count as one visitor (client_key() in lib.php): an IPv4 address or an IPv6 /64. */
export function clientKey(ip) {
  const parsed = ipToBigInt(String(ip || '').replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, '$1'));
  if (!parsed) return String(ip || 'unknown');
  return parsed.family === 4 ? String(ip).replace(/^::ffff:/i, '') : `${(parsed.value >> 64n).toString(16)}::/64`;
}

// nginx's limit_conn: at most this many /signerapp/api/* requests in flight per visitor;
// another one gets 429 with Retry-After: 1 (signerapp/deploy/nginx.conf).
export const MAX_IN_FLIGHT = 2;

/** At most `max` requests per `windowMs` per client and bucket (in memory: dev only). */
function makeRateLimiter() {
  const hits = new Map();
  return (bucket, client, max, windowMs, now = Date.now()) => {
    const key = `${bucket}|${client}`;
    const recent = (hits.get(key) || []).filter(t => t > now - windowMs);
    if (recent.length >= max) return false;
    recent.push(now);
    hits.set(key, recent);
    return true;
  };
}

/**
 * Only the app's own fetch() calls are served. Refused: requests from another site or another
 * origin on this site (another localhost port), and navigations (a link opened from a mail or
 * chat, a pasted URL), which would show someone else's document on the app's origin.
 */
export function isSameOrigin(req) {
  const site = req.headers['sec-fetch-site'];
  if (site === 'cross-site' || site === 'same-site') return false;
  if (req.headers['sec-fetch-mode'] === 'navigate') return false;
  const dest = req.headers['sec-fetch-dest'];
  if (dest && dest !== 'empty') return false;
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin GETs and curl send none
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/**
 * The request body, at most `limit` bytes. A larger body is read to its end and dropped, then
 * refused with 413 'presentation too large', so the client gets the answer rather than a reset
 * socket; only a body far over the limit (16 × limit) has its connection cut (readCapped() of
 * dev/api/rpc.mjs).
 */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const tooLarge = () => new UpstreamError('presentation too large', 413);
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
      else if (size > 16 * limit) req.destroy(); // not a mistaken client: stop reading
    });
    req.on('close', () => reject(tooLarge())); // no-op after 'end'
    req.on('end', () => (size > limit ? reject(tooLarge()) : resolve(Buffer.concat(chunks).toString('utf8'))));
    req.on('error', reject);
  });
}

// ---- compliance (website/signerapp-api/lib-compliance.php) ----------------------------------------

/**
 * Wait for one submission (COMPLIANCE_TIMEOUT in lib-compliance.php): a Danube v3 Compliance
 * Dispatcher took 16 to 24 s on 2026-12-15, and a CDN cut one call at 30 s. curl 80 s < nginx 85 s
 * < php-fpm 90 s < the page's 95 s (COMPLIANCE_TIMEOUT_MS in src/services/api.js).
 */
export const COMPLIANCE_TIMEOUT_MS = 80_000;
const COMPLIANCE_KINDS = ['dispatcher', 'gxdch'];
const COMPLIANCE_LEVELS = ['standard-compliance'];

/**
 * compliance_request() of lib-compliance.php: the upstream URL and headers for Clearing House entry
 * `ch` of endpoints.json, or null when the entry is not usable. kind "dispatcher" (Danube v3
 * Compliance Dispatcher): ?vcid=&complianceLevel=, Accept: application/vc+jwt. kind "gxdch" (GXDCH
 * v2, Loire; the default): ?vcid= only, the level is in the path.
 */
export function complianceRequest(ch, vcid) {
  const kind = ch?.kind ?? 'gxdch';
  const endpoint = ch?.endpoint;
  if (!COMPLIANCE_KINDS.includes(kind) || typeof endpoint !== 'string' || !isHttpsUrl(endpoint)) return null;
  if (endpoint.includes('?') || endpoint.includes('#')) return null;
  const query = { vcid };
  let accept = 'application/vc+jwt, application/json;q=0.5';
  if (kind === 'dispatcher') {
    if (!COMPLIANCE_LEVELS.includes(ch.complianceLevel)) return null;
    query.complianceLevel = ch.complianceLevel;
    accept = 'application/vc+jwt';
  }
  // PHP's http_build_query(..., PHP_QUERY_RFC3986): %20 for a space, as encodeURIComponent.
  const qs = Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`).join('&');
  return { url: `${endpoint}?${qs}`, headers: { 'Content-Type': 'application/vp+jwt', Accept: accept } };
}

const complianceName = (ch) => [ch?.name, ch?.id].find(v => typeof v === 'string' && v !== '') ?? 'The Clearing House';
// The timing of a Compliance Dispatcher is named only for dispatchers (compliance_timeout_message()).
export const complianceTimeoutMessage = (ch) => `${complianceName(ch)} timed out: no answer within ${COMPLIANCE_TIMEOUT_MS / 1000} s. `
  + ((ch?.kind ?? 'gxdch') === 'dispatcher'
    ? 'Compliance Dispatchers usually answer in 15 to 30 s; try again, or choose another one.'
    : 'Try again, or choose another Clearing House.');
export const complianceGatewayTimeoutMessage = (ch) => `${complianceName(ch)} timed out: its gateway answered 504 before the compliance engine finished. `
  + 'A retry often succeeds; or choose another one.';

/**
 * Connect-style middleware for /signerapp/api/*.
 * @param {{ endpoints: { notaries: object[], clearingHouses: object[] }, fetch?: typeof fetchPinned }} options
 */
export function createSignerappApi({ endpoints, fetch = fetchPinned, serverConfig = null }) {
  const allow = makeRateLimiter();
  const config = () => serverConfig || loadServerConfig();
  const inFlight = new Map();
  const find = (section, id) => (endpoints[section] || []).find(e => e.id === id) || null;

  return async function signerappApi(req, res, next) {
    // The raw path, before URL normalisation, so /agreements/../x is refused here, never resolved.
    const rawPath = String(req.url || '').split('?')[0];
    if (rawPath.startsWith(AGREEMENTS_PREFIX)) return serveAgreement(req, res, rawPath);
    const url = new URL(req.url, 'http://dev.invalid');
    if (!url.pathname.startsWith(API_PREFIX)) return next();
    const route = url.pathname.slice(API_PREFIX.length);
    const q = (name) => url.searchParams.get(name) || '';
    const client = clientKey(req.socket?.remoteAddress);

    // The restore's routes check the method before the origin, as their PHP scripts do
    // (require_method() then require_same_origin()): a cross-site GET to a POST route is 405 in
    // both. HEAD's three routes keep their order (origin first).
    const method = route === 'gas-request' ? 'POST' : Object.hasOwn(DEV_ROUTES, route) ? DEV_ROUTES[route].METHOD : null;
    if (method && req.method !== method) return jsonError(res, 405, `use ${method}`, { Allow: method });
    if (!isSameOrigin(req)) return jsonError(res, 403, 'cross-origin requests are not allowed');
    if (!['notary', 'resolve', 'compliance', 'gas-request'].includes(route) && !Object.hasOwn(DEV_ROUTES, route)) {
      return jsonError(res, 404, 'not found');
    }

    if ((inFlight.get(client) || 0) >= MAX_IN_FLIGHT) {
      return jsonError(res, 429, 'too many requests at once, try again in a moment', { 'Retry-After': '1' });
    }
    inFlight.set(client, (inFlight.get(client) || 0) + 1);
    try {
      if (route === 'notary') {
        if (req.method !== 'GET') return jsonError(res, 405, 'use GET', { Allow: 'GET' });
        const notary = find('notaries', q('notary'));
        if (!notary) return jsonError(res, 400, 'unknown notary');
        const type = q('type');
        if (!(notary.types || []).includes(type)) return jsonError(res, 400, 'this notary does not issue that type of registration number');
        const value = q('value');
        if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value)) return jsonError(res, 400, 'invalid registration number');
        const vcId = q('vcId');
        const subjectId = q('subjectId');
        if (!isHttpsUrl(vcId) || !isHttpsUrl(subjectId, true)) return jsonError(res, 400, 'vcId and subjectId must be https URLs');
        if (!allow('notary', client, 10, 600_000)) return jsonError(res, 429, 'too many requests, try again in a few minutes', { 'Retry-After': '600' });
        const upstream = `${notary.endpoint.replace(/\/+$/, '')}/registration-numbers/${type}/${encodeURIComponent(value)}`
          + `?${new URLSearchParams({ vcId, subjectId })}`;
        return relay(res, await fetch({
          method: 'GET', url: upstream, maxBytes: 64 * 1024, timeoutMs: 20_000,
          headers: { Accept: 'application/vc+jwt, application/json;q=0.5' }
        }));
      }

      if (route === 'resolve') {
        if (req.method !== 'GET') return jsonError(res, 405, 'use GET', { Allow: 'GET' });
        const target = q('url');
        if (!isHttpsUrl(target)) return jsonError(res, 400, 'url must be an https URL on port 443, without credentials');
        if (!/\.(json|jwt|pem)$/i.test(new URL(target).pathname)) return jsonError(res, 400, 'only .json, .jwt and .pem documents can be fetched');
        if (!allow('resolve', client, 120, 600_000)) return jsonError(res, 429, 'too many requests, try again in a few minutes', { 'Retry-After': '600' });
        return relay(res, await fetch({
          method: 'GET', url: target, maxBytes: 256 * 1024, timeoutMs: 10_000,
          headers: { Accept: 'application/json, application/did+json, application/jwt, */*;q=0.5' }
        }));
      }

      if (route === 'compliance') {
        if (req.method !== 'POST') return jsonError(res, 405, 'use POST', { Allow: 'POST' });
        const ch = find('clearingHouses', q('ch'));
        if (!ch) return jsonError(res, 400, 'unknown Clearing House');
        const vcid = q('vcid');
        if (!isHttpsUrl(vcid)) return jsonError(res, 400, 'vcid must be an https URL');
        const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
        if (type !== 'application/vp+jwt') return jsonError(res, 415, 'send the presentation as application/vp+jwt');
        const vp = (await readBody(req, 256 * 1024)).trim();
        if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(vp)) return jsonError(res, 400, 'body must be a compact JWT');
        const request = complianceRequest(ch, vcid);
        if (!request) {
          console.error(`[signerapp-api] endpoints.json: Clearing House ${ch.id} is not a usable dispatcher or gxdch entry`);
          return jsonError(res, 500, 'this Clearing House is not configured correctly');
        }
        if (!allow('compliance', client, 10, 600_000)) return jsonError(res, 429, 'too many requests, try again in a few minutes', { 'Retry-After': '600' });
        let upstream;
        try {
          upstream = await fetch({ method: 'POST', url: request.url, maxBytes: 256 * 1024, timeoutMs: COMPLIANCE_TIMEOUT_MS, headers: request.headers, body: vp });
        } catch (err) {
          if (err instanceof UpstreamError && err.timedOut) return jsonError(res, 504, complianceTimeoutMessage(ch));
          throw err;
        }
        if (upstream.status === 504) return jsonError(res, 504, complianceGatewayTimeoutMessage(ch));
        return relay(res, upstream);
      }

      if (route === 'gas-request') {
        // No SMTP in dev: always the "not configured" answer, with the mailto fallback (D21).
        if (req.method !== 'POST') return jsonError(res, 405, 'use POST', { Allow: 'POST' });
        const mailto = config().public?.gasRequest?.mailto ?? null;
        return sendJson(res, 503, { error: 'gas requests are not configured on this server', mailto });
      }

      if (Object.hasOwn(DEV_ROUTES, route)) {
        return await DEV_ROUTES[route].handle({
          req, res, url, client, method: req.method,
          json: (status, value, headers) => sendJson(res, status, value, headers),
          jsonError: (status, message, headers) => jsonError(res, status, message, headers),
          readBody: (limit) => readBody(req, limit),
          allow: (bucket, max, windowMs) => allow(bucket, client, max, windowMs),
          fetch, endpoints, serverConfig: config()
        });
      }

      return jsonError(res, 404, 'not found');
    } catch (err) {
      if (err instanceof UpstreamError) return jsonError(res, err.status, err.message);
      console.error('[signerapp-api]', err);
      return jsonError(res, 500, 'internal error');
    } finally {
      const left = (inFlight.get(client) || 1) - 1;
      if (left > 0) inFlight.set(client, left);
      else inFlight.delete(client);
    }
  };
}

/** Vite plugin: serves /signerapp/api/* and /agreements/*.docx in `vite` (dev) and `vite preview`. */
export function signerappApiPlugin({ endpoints }) {
  // Returns nothing: Vite would run a returned function as a post-middleware hook.
  const install = (server) => {
    server.middlewares.use(createSignerappApi({ endpoints }));
  };
  return {
    name: 'signerapp-api',
    configureServer: install,
    configurePreviewServer: install
  };
}
