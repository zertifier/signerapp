// The SignerApp backend for `npm run dev`: the same three endpoints, checks and limits as
// website/signerapp-api/*.php, so the app behaves the same in dev and in production.
//
//   GET  /signerapp/api/notary?notary=<id>&type=<type>&value=<number>&vcId=<url>&subjectId=<url>
//   GET  /signerapp/api/resolve?url=<https url ending in .json, .jwt or .pem>
//   POST /signerapp/api/compliance?ch=<id>&vcid=<https url>   body: a VP-JWT (application/vp+jwt)
//
// Only notaries and Clearing Houses from endpoints.json are called. Every outgoing request is
// plain https on port 443 to a host whose every address is public, and the connection is pinned
// to the address that was checked (no DNS rebinding between check and connect). Redirects are
// not followed. Requests from other origins are refused: this must never be an open proxy for
// whatever page the developer happens to have open.
import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';

export const API_PREFIX = '/signerapp/api/';

// Same list as BLOCKED_RANGES in lib.php.
export const BLOCKED_RANGES = [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4',
  '::/127', '::ffff:0:0/96', '64:ff9b::/96', '64:ff9b:1::/48', '100::/64', '2001::/23',
  '2001:db8::/32', '2002::/16', '3fff::/20', '5f00::/16', 'fc00::/7', 'fe80::/10', 'fec0::/10', 'ff00::/8'
];

// One list per family: a single BlockList also matches IPv4 addresses against IPv6 rules
// such as ::ffff:0:0/96, which would block every IPv4 address.
const blocked = { 4: new net.BlockList(), 6: new net.BlockList() };
for (const cidr of BLOCKED_RANGES) {
  const [addr, prefix] = cidr.split('/');
  const family = net.isIPv6(addr) ? 6 : 4;
  blocked[family].addSubnet(addr, Number(prefix), family === 6 ? 'ipv6' : 'ipv4');
}

export function isPublicIp(ip) {
  const family = net.isIP(ip);
  if (!family) return false;
  // BlockList does not match an IPv4-mapped IPv6 address against ::ffff:0:0/96 in every Node version.
  if (family === 6 && /^::ffff:/i.test(ip)) return false;
  return !blocked[family].check(ip, family === 6 ? 'ipv6' : 'ipv4');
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
  constructor(message, status = 502) {
    super(message);
    this.status = status;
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

/** One https request connected to the vetted address; redirects are returned, not followed. */
export async function fetchPinned({ method, url, maxBytes, timeoutMs, headers = {}, body = null }) {
  if (!isHttpsUrl(url)) throw new UpstreamError('not an https URL', 400);
  const target = new URL(url);
  const ip = await vettedIp(target.hostname);
  const family = net.isIP(ip);

  return new Promise((resolve, reject) => {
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
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxBytes) {
          req.destroy(new UpstreamError('upstream response too large'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => resolve({
        status: res.statusCode,
        type: String(res.headers['content-type'] || ''),
        body: Buffer.concat(chunks)
      }));
      res.on('error', reject);
    });
    const deadline = setTimeout(() => req.destroy(new UpstreamError('upstream request timed out')), timeoutMs);
    req.on('timeout', () => req.destroy(new UpstreamError('upstream request timed out')));
    req.on('error', (err) => reject(err instanceof UpstreamError ? err : new UpstreamError('upstream request failed')));
    req.on('close', () => clearTimeout(deadline));
    if (body !== null) req.write(body);
    req.end();
  });
}

// Content types relayed as they are (PASS_TYPES in lib.php); anything else becomes a download.
const PASS_TYPES = new Set([
  'application/json', 'application/ld+json', 'application/did+json', 'application/did+ld+json',
  'application/jwt', 'application/vc+jwt', 'application/vp+jwt', 'application/vc+ld+jwt', 'application/vc+ld+json',
  'application/x-pem-file', 'application/pem-certificate-chain', 'application/x-x509-ca-cert', 'text/plain'
]);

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

function relay(res, upstream) {
  const mime = upstream.type.split(';')[0].trim().toLowerCase();
  send(res, upstream.status, PASS_TYPES.has(mime) ? upstream.type : 'application/octet-stream', upstream.body);
}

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

/** A request from a page on another origin (another tab, a malicious site) is refused. */
export function isSameOrigin(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = req.headers.origin;
  if (!origin) return true; // same-origin GETs and curl send none
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new UpstreamError('presentation too large', 413));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * Connect-style middleware for /signerapp/api/*.
 * @param {{ endpoints: { notaries: object[], clearingHouses: object[] }, fetch?: typeof fetchPinned }} options
 */
export function createSignerappApi({ endpoints, fetch = fetchPinned }) {
  const allow = makeRateLimiter();
  const find = (section, id) => (endpoints[section] || []).find(e => e.id === id) || null;

  return async function signerappApi(req, res, next) {
    const url = new URL(req.url, 'http://dev.invalid');
    if (!url.pathname.startsWith(API_PREFIX)) return next();
    const route = url.pathname.slice(API_PREFIX.length);
    const q = (name) => url.searchParams.get(name) || '';
    const client = req.socket?.remoteAddress || 'unknown';

    if (!isSameOrigin(req)) return jsonError(res, 403, 'cross-origin requests are not allowed');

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
        if (!allow('compliance', client, 10, 600_000)) return jsonError(res, 429, 'too many requests, try again in a few minutes', { 'Retry-After': '600' });
        return relay(res, await fetch({
          method: 'POST', url: `${ch.endpoint}?${new URLSearchParams({ vcid })}`, maxBytes: 256 * 1024, timeoutMs: 45_000,
          headers: { 'Content-Type': 'application/vp+jwt', Accept: 'application/vc+jwt, application/json;q=0.5' },
          body: vp
        }));
      }

      return jsonError(res, 404, 'not found');
    } catch (err) {
      if (err instanceof UpstreamError) return jsonError(res, err.status, err.message);
      console.error('[signerapp-api]', err);
      return jsonError(res, 500, 'internal error');
    }
  };
}

/** Vite plugin: serves /signerapp/api/* in `vite` (dev) and `vite preview`. */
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
