// Dev mirror of website/signerapp-api/mydid.php (docs/RESTORE-SPEC.md §4.2, §4.7, D23): same checks,
// status codes, messages and answer shape. Opt-in only: 501 unless features.mydid, 428 without
// "X-Consent: mydid-upload", public PEM certificates only (N-M1). Owner: F3b.
// The router (dev/signerapp-api.mjs) has already checked the method (METHOD, before the origin, as
// PHP does), refused other origins and holds the in-flight limit.
import crypto from 'node:crypto';
import { isHttpsUrl } from '../signerapp-api.mjs';
import { pemCertificates, reply, limit, route, upstreamHost, upstreamMessage } from './verify.mjs';

export const METHOD = 'POST';

const MAX_BYTES = 16 * 1024;
const DID_RE = /^did:[a-z0-9]{1,32}:[A-Za-z0-9._:%-]{1,400}$/;

/**
 * The did.json URL of a did:web (W3C did:web method: ':' -> '/', then '/did.json'; no path ->
 * /.well-known/did.json), or null: did_web_document_url() of lib.php, the same rule as
 * didWebToDocumentUrl() of src/services/crypto.js. A credential set (OD2)
 * did:web:<host>:.well-known:danube:<org>:<sub> -> https://<host>/.well-known/danube/<org>/<sub>/did.json.
 * Null for a host that is not a host name, and for a path segment that is empty, '.', '..', or
 * holds '/', '\\', '?', '#', '%', white space or a control character after decoding.
 */
export function didWebDocumentUrl(did) {
  if (!did.startsWith('did:web:')) return null;
  let host;
  let segments;
  try {
    const parts = did.slice(8).split(':');
    host = decodeURIComponent(parts[0]);
    segments = parts.slice(1).map(decodeURIComponent);
  } catch {
    return null;
  }
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?(?::[0-9]{1,5})?$/.test(host) || host.includes('..')) return null;
  const unsafe = (s) => s === '' || s === '.' || s === '..' || /[/\\?#%\s\x00-\x1f\x7f]/.test(s);
  if (segments.some(unsafe)) return null;
  // PHP's rawurlencode(): encodeURIComponent plus ! ' ( ) *.
  const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const url = `https://${host}/${segments.length ? segments.map(enc).join('/') : '.well-known'}/did.json`;
  return isHttpsUrl(url) ? url : null;
}

export async function handle(ctx) {
  if (ctx.method !== METHOD) return ctx.jsonError(405, 'use POST', { Allow: 'POST' });
  return route(ctx, async () => {
    if (ctx.serverConfig?.public?.features?.mydid !== true) reply(501, 'DID creation on mydid.info is not enabled on this server');
    if (ctx.req.headers['x-consent'] !== 'mydid-upload') {
      reply(428, 'the upload of the certificate chain to mydid.info needs the consent header X-Consent: mydid-upload');
    }
    const type = String(ctx.req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!['application/x-pem-file', 'text/plain'].includes(type)) reply(415, 'send the certificate chain as application/x-pem-file');
    let raw;
    try {
      raw = await ctx.readBody(64 * 1024);
    } catch (err) {
      if (err?.status === 413) reply(400, 'certificate chain too large');
      throw err;
    }
    const certs = pemCertificates(raw, MAX_BYTES);
    if (typeof certs === 'string') reply(400, certs);

    limit(ctx, 'mydid', 3, 3600);

    const endpoint = String(ctx.serverConfig?.private?.mydid?.endpoint || '');
    const boundary = `----signerapp${crypto.randomBytes(12).toString('hex')}`;
    const body = `--${boundary}\r\n`
      + 'Content-Disposition: form-data; name="file"; filename="certificate.pem"\r\n'
      + 'Content-Type: application/x-pem-file\r\n\r\n'
      + `${certs.join('')}\r\n`
      + `--${boundary}--\r\n`;
    let r;
    try {
      r = await ctx.fetch({
        method: 'POST', url: endpoint, maxBytes: 64 * 1024, timeoutMs: 20_000,
        headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}`, Accept: 'application/json' },
        body
      });
    } catch (err) {
      // upstream_error() in PHP: the error's own status (400 for a refused address), else 502.
      reply(typeof err?.status === 'number' ? err.status : 502, upstreamMessage(err));
    }
    const host = upstreamHost(endpoint);
    if (r.status < 200 || r.status > 299) reply(502, `${host} answered HTTP ${r.status}`);
    let doc = null;
    try {
      doc = JSON.parse(Buffer.from(r.body ?? '').toString('utf8'));
    } catch {
      // not JSON: no DID below
    }
    const did = doc && typeof doc === 'object' ? doc.did : null;
    if (typeof did !== 'string' || !DID_RE.test(did)) reply(502, `${host} did not return a DID`);
    let didDocumentUrl = didWebDocumentUrl(did);
    if (didDocumentUrl === null) {
      for (const k of ['didDocumentUrl', 'did_document_url', 'didDocument']) {
        if (typeof doc[k] === 'string' && isHttpsUrl(doc[k])) {
          didDocumentUrl = doc[k];
          break;
        }
      }
    }
    return ctx.json(200, { did, didDocumentUrl, upstream: host });
  });
}
