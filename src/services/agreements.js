// Agreements of the data spaces (D17 of docs/RESTORE-SPEC.md; F7).
//
// EMPOWER-X: the published Participation Agreement docx, pinned by sha256 in
// src/generated/agreements.json (written by scripts/pin-agreements.mjs, which also extracted the
// paragraphs shown). Before anything is signed against it, fetchAndVerify() fetches the docx
// same-origin from /agreements/…, re-hashes it and refuses a mismatch: "agreement changed: cannot
// sign".
// REGENAG-X: Josep's inline text from b4, not backed by a published agreement (published:false,
// url:null). Its sha256 is the SHA-256 of the exact UTF-8 `text` shown (`paragraphs` is `text`
// split on "\n\n"); fetchAndVerify() re-hashes that text and fetches nothing. Whether the space can
// be joined is decided by the on-chain registry (space enabled), not here.
import PINNED from '../generated/agreements.json' with { type: 'json' };

export const AGREEMENT_SPACES = Object.freeze(Object.keys(PINNED.spaces));

export const AGREEMENT_CHANGED = 'agreement changed: cannot sign';

export const MAX_AGREEMENT_BYTES = 4 * 1024 * 1024;
const SHA256_RE = /^[0-9a-f]{64}$/;

export class AgreementError extends Error {
  /** @param {'unknown-space'|'changed'|'unavailable'} code */
  constructor(code, message) {
    super(message);
    this.name = 'AgreementError';
    this.code = code;
  }
}

const normalizeSpace = (space) => String(space ?? '').trim().toLowerCase();

/**
 * The pinned agreement of a space (no network), or null for an unknown space. A copy: callers may
 * not change the pinned data.
 * @returns {null | { space: string, name: string, title: string, url: string|null, sha256: string,
 *   published: boolean, paragraphs: string[], paragraphStyles?: string[], text?: string, notice?: string }}
 */
export function getAgreement(space) {
  const id = normalizeSpace(space);
  if (!Object.hasOwn(PINNED.spaces, id)) return null;
  return structuredClone(PINNED.spaces[id]);
}

/** The text whose bytes the sha256 covers for an unpublished agreement; the paragraphs joined otherwise. */
export function agreementText(entry) {
  return typeof entry?.text === 'string' ? entry.text : (entry?.paragraphs || []).join('\n\n');
}

// Same output as §3.4 `sha256Hex` in crypto.js (F1). Kept local because F1's export was a stub when
// F7 was built (§7.0: no import of another package's in-flight behaviour); .cr/F7.md asks INT-B to
// make this a re-export of crypto.js `sha256Hex` once F1 has landed.
export async function sha256HexOf(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Only same-origin paths of one file directly under /agreements/ (I5/§1.1 rule 6): never a scheme or
 * a host (`https://…`, `//host/…`), never a sub- or parent path, never a name of dots only (`..`
 * and `.` are normalised away by fetch), never a query or fragment.
 */
export const isAgreementPath = (url) => typeof url === 'string' && /^\/agreements\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(url);

/**
 * The body of `res`, refused ('changed') past `max` bytes: first on a declared Content-Length, then
 * while streaming (the stream is cancelled, nothing past the cap is buffered). Responses without a
 * readable `body` (test stubs) fall back to arrayBuffer() and the size check after the read.
 */
async function readCapped(res, max) {
  const declared = Number(res.headers?.get?.('content-length') ?? NaN);
  if (Number.isFinite(declared) && declared > max) throw new AgreementError('changed', AGREEMENT_CHANGED);
  const reader = typeof res.body?.getReader === 'function' ? res.body.getReader() : null;
  if (!reader) return new Uint8Array(await res.arrayBuffer());
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      reader.cancel().catch(() => {});
      throw new AgreementError('changed', AGREEMENT_CHANGED);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.byteLength; }
  return bytes;
}

/**
 * Fetches the space's agreement same-origin (/agreements/...), re-hashes it and refuses a mismatch
 * with the pinned sha256 ("agreement changed: cannot sign").
 * @param {string} space 'empower-x' | 'regenag-x'
 * @param {{ fetchImpl?: typeof fetch }} [options] fetch to use (tests); defaults to globalThis.fetch
 * @returns {Promise<{ space: string, url: string|null, sha256: string, title: string, paragraphs: string[], published: boolean }>}
 *   plus `name`, `verifiedAt` (ISO time), and the other pinned fields (`text`, `notice`, `paragraphStyles`)
 * @throws {AgreementError} code 'unknown-space' | 'unavailable' (fetch failed, not 200) | 'changed' (hash mismatch,
 *   or a body over MAX_AGREEMENT_BYTES)
 */
export async function fetchAndVerify(space, { fetchImpl } = {}) {
  const entry = getAgreement(space);
  if (!entry) throw new AgreementError('unknown-space', `unknown data space: ${String(space)}`);
  if (!SHA256_RE.test(entry.sha256)) throw new AgreementError('changed', AGREEMENT_CHANGED);

  if (!entry.published) {
    // Nothing published to fetch: the pinned text itself is what is shown and hashed.
    if (typeof entry.text !== 'string' || await sha256HexOf(entry.text) !== entry.sha256) {
      throw new AgreementError('changed', AGREEMENT_CHANGED);
    }
    return { ...entry, verifiedAt: new Date().toISOString() };
  }

  if (!isAgreementPath(entry.url)) throw new AgreementError('unavailable', 'agreement unavailable: not a same-origin /agreements/ path');
  const doFetch = fetchImpl || globalThis.fetch;
  let res;
  try {
    res = await doFetch(entry.url, { method: 'GET', credentials: 'same-origin', cache: 'no-store', redirect: 'error' });
  } catch (err) {
    throw new AgreementError('unavailable', `agreement unavailable: ${err?.message || 'network error'}`);
  }
  if (!res || res.status !== 200) {
    throw new AgreementError('unavailable', `agreement unavailable: HTTP ${res ? res.status : 'no response'} from ${entry.url}`);
  }
  let bytes;
  try {
    bytes = await readCapped(res, MAX_AGREEMENT_BYTES);
  } catch (err) {
    if (err instanceof AgreementError) throw err;
    throw new AgreementError('unavailable', `agreement unavailable: ${err?.message || 'unreadable response'}`);
  }
  if (bytes.byteLength > MAX_AGREEMENT_BYTES) throw new AgreementError('changed', AGREEMENT_CHANGED);
  const sha256 = await sha256HexOf(bytes);
  if (sha256 !== entry.sha256) throw new AgreementError('changed', AGREEMENT_CHANGED);
  return { ...entry, verifiedAt: new Date().toISOString() };
}
