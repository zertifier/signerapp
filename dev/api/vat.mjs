// Dev mirror of website/signerapp-api/vat.php (docs/RESTORE-SPEC.md §4.2, §4.7, D22): same checks,
// status codes, messages and answer shape. VIES first, vatcomply when VIES is down. Owner: F3b.
// The router (dev/signerapp-api.mjs) has already checked the method (METHOD, before the origin, as
// PHP does), refused other origins and holds the in-flight limit.
import { readJsonBody, reply, limit, route, upstreamHost } from './verify.mjs';

export const METHOD = 'POST';

// VIES errors that mean "try again later", not "this number is invalid".
export const VIES_UNAVAILABLE = ['SERVICE_UNAVAILABLE', 'MS_UNAVAILABLE', 'TIMEOUT', 'MS_MAX_CONCURRENT_REQ', 'GLOBAL_MAX_CONCURRENT_REQ', 'MS_MAX_CONCURRENT_REQ_TIME', 'GLOBAL_MAX_CONCURRENT_REQ_TIME'];

const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');

/** A name or address as shown by VIES/vatcomply; null when absent or hidden ("---"). */
export function vatText(v) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t === '' || t === '---' ? null : [...t].slice(0, 512).join('');
}

const parse = (body) => {
  try {
    return JSON.parse(Buffer.from(body ?? '').toString('utf8'));
  } catch {
    return null;
  }
};

function answer(ctx, doc, source, url) {
  return ctx.json(200, {
    valid: doc.valid,
    name: vatText(doc.name),
    address: vatText(doc.address),
    source,
    upstream: upstreamHost(url),
    checkedAt: nowIso()
  });
}

export async function handle(ctx) {
  if (ctx.method !== METHOD) return ctx.jsonError(405, 'use POST', { Allow: 'POST' });
  return route(ctx, async () => {
    const input = await readJsonBody(ctx);
    const { countryCode: cc, number } = input;
    if (typeof cc !== 'string' || !/^[A-Z]{2}$/.test(cc)) reply(400, 'countryCode must be two capital letters');
    if (typeof number !== 'string' || !/^[A-Z0-9]{2,14}$/.test(number)) {
      reply(400, 'number must be 2 to 14 capital letters or digits, without the country prefix');
    }

    limit(ctx, 'vat', 10, 600);

    const cfg = ctx.serverConfig?.private?.vat || {};
    const vies = String(cfg.vies || '');
    const fallback = String(cfg.fallback || '');
    let refused = null; // VIES answered, but did not check the number
    try {
      const r = await ctx.fetch({
        method: 'POST', url: vies, maxBytes: 64 * 1024, timeoutMs: 12_000,
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ countryCode: cc, vatNumber: number })
      });
      const doc = parse(r.body);
      // VIES may also report "member state unavailable" in userError next to "valid": false.
      const userError = doc && typeof doc === 'object' && typeof doc.userError === 'string' ? doc.userError.replace(/[^A-Z_]/g, '') : '';
      const viesDown = VIES_UNAVAILABLE.includes(userError);
      if (r.status === 200 && doc && typeof doc === 'object' && typeof doc.valid === 'boolean' && !viesDown) return answer(ctx, doc, 'vies', vies);
      const codes = (Array.isArray(doc?.errorWrappers) ? doc.errorWrappers : []).map(w => String(w?.error ?? '').replace(/[^A-Z_]/g, ''));
      if (viesDown) codes.push(userError);
      const down = r.status >= 500 || codes.some(c => VIES_UNAVAILABLE.includes(c)) || (r.status === 200 && (doc === null || typeof doc !== 'object'));
      if (!down) refused = `VIES did not check the number (HTTP ${r.status}${codes.length ? `, ${codes.join(',')}` : ''})`;
    } catch {
      // No answer from VIES: the fallback below.
    }
    if (refused) reply(502, refused);
    try {
      const r = await ctx.fetch({
        method: 'GET', url: `${fallback}?${new URLSearchParams({ vat_number: cc + number })}`,
        maxBytes: 64 * 1024, timeoutMs: 10_000, headers: { Accept: 'application/json' }
      });
      const doc = parse(r.body);
      if (r.status === 200 && doc && typeof doc === 'object' && typeof doc.valid === 'boolean') return answer(ctx, doc, 'vatcomply', fallback);
    } catch {
      // reported below
    }
    reply(502, 'no VAT service answered, try again later');
  });
}
