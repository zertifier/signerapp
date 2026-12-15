// The signer's backend: the same three endpoints in production (PHP next to the
// static app) and in `npm run dev` (Vite middleware). The browser cannot call
// notaries, Clearing Houses or other domains' did.json directly (no CORS), so
// every such request goes through here. Allowlists live in ../../endpoints.json.
import { didWebToDocumentUrl } from './crypto.js';
import { apiFetch, retryAfterMs } from './rateLimit.js';

export const API_BASE = '/signerapp/api';

// Every backend request goes through the app-wide apiFetch: at most two in flight (nginx's
// per-visitor limit, shared with the relays), and a short 429 is retried as its Retry-After says
// (see rateLimit.js).

async function readResponse(res) {
  // The backend never answers HTML; an HTML page means /signerapp/api is not served here
  // (e.g. the Vite dev server's index.html fallback), not that the file exists.
  if ((res.headers.get('content-type') || '').startsWith('text/html')) {
    throw new Error(`The SignerApp backend is not reachable (${API_BASE} returned an HTML page)`);
  }
  return {
    ok: res.ok,
    status: res.status,
    // 429: the backend's limit, not an answer from the remote server; retryAfterMs says when to try again.
    rateLimited: res.status === 429,
    retryAfterMs: res.status === 429 ? retryAfterMs(res.headers.get('retry-after')) : null,
    contentType: res.headers.get('content-type') || '',
    text: await res.text()
  };
}

/** GET a public https .json/.jwt/.pem file through the resolve endpoint. */
export async function resolvePublic(url) {
  if (!/^https:\/\//.test(url || '')) throw new Error(`Only https URLs can be resolved: ${url}`);
  return readResponse(await apiFetch(`${API_BASE}/resolve?url=${encodeURIComponent(url)}`));
}

/** The text of a public file; throws on any other answer than 200 (saying so when it was the rate limit). */
export async function fetchPublicText(url) {
  const res = await resolvePublic(url);
  if (res.rateLimited) throw new Error(`${url}: rate limited by the SignerApp backend (HTTP 429), try again in a moment`);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text;
}

export async function resolvePublicJson(url) {
  const res = await resolvePublic(url);
  if (res.rateLimited) throw new Error(`${url}: rate limited by the SignerApp backend (HTTP 429), try again in a moment`);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  try {
    return JSON.parse(res.text);
  } catch {
    throw new Error(`${url} is not JSON`);
  }
}

/** The DID document of a did:web. */
export function resolveDidDocument(did) {
  const url = didWebToDocumentUrl(did);
  if (!url) throw new Error(`Not a did:web: ${did}`);
  return resolvePublicJson(url);
}

/**
 * Asks an allowlisted notary for a registration number credential.
 * Returns the notary's raw answer; the caller must validate it.
 */
export async function requestNotaryCredential({ notaryId, type, value, vcId, subjectId }) {
  const qs = new URLSearchParams({ notary: notaryId, type, value, vcId, subjectId });
  return readResponse(await apiFetch(`${API_BASE}/notary?${qs}`));
}

// A Danube v3 Compliance Dispatcher forwards to a compliance engine: on 2026-12-15 the answers took
// 16 s (CloudCarib) and 23.6 s (Circular Solution; a first try was cut at 30 s by its CDN). The client waits
// this long; the relay, nginx and php-fpm allow somewhat less (website/signerapp-api/compliance.php).
export const COMPLIANCE_TIMEOUT_MS = 95_000;

/** A submission that timed out: the browser gave up, or the relay or the remote gateway answered 504. */
export class ClearingHouseTimeoutError extends Error {
  constructor(message, { status = 0, body = '' } = {}) {
    super(message);
    this.name = 'ClearingHouseTimeoutError';
    this.status = status;
    this.body = body;
    this.timedOut = true;
  }
}

/** The relay's own JSON error message ({"error": "..."}), or null. */
function relayErrorOf(text) {
  try {
    const e = JSON.parse(text)?.error;
    return typeof e === 'string' && e.trim() ? e.trim() : null;
  } catch {
    return null;
  }
}

/** The timeout message: the relay's own words when it gave some, else what was measured. */
const timeoutMessage = (who, what, relayError = null) => (relayError
  ? `${who} timed out (${what}): ${relayError}. Retry, or choose another one.`
  : `${who} timed out (${what}). Compliance Dispatchers took 15–30 s to answer when measured (2026-12-15): retry, or choose another one.`);

/**
 * An HTML 502 from a gateway in front of the relay is taken for a timeout only after this long (a
 * gateway that gave up waiting); a quicker one means the backend is down.
 */
export const GATEWAY_502_TIMEOUT_MS = 60_000;

const monotonicNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now());

/** Is a relay answer a timeout (504, or the relay's JSON error saying the upstream timed out)? */
export function isTimeoutAnswer(res) {
  if (!res) return false;
  if (res.status === 504) return true;
  if (res.status !== 502) return false;
  try {
    return /timed? ?out|time-out/i.test(String(JSON.parse(res.text)?.error ?? ''));
  } catch {
    return false;
  }
}

/**
 * Submits a VP-JWT to an allowlisted Clearing House or Compliance Dispatcher (endpoints.json
 * clearingHouses; the relay picks the request form from the entry's kind) and returns its raw answer.
 * Waits up to `timeoutMs` (default COMPLIANCE_TIMEOUT_MS); a timeout, a 504 from the relay or a
 * gateway, or a gateway's HTML 502 after GATEWAY_502_TIMEOUT_MS throws a ClearingHouseTimeoutError
 * naming `chName` (default: the id). A quicker HTML 502 says the backend is not reachable.
 * `now` (ms, monotonic) is for the tests.
 */
export async function submitToClearingHouse({ chId, vcid, vpJwt, chName, timeoutMs = COMPLIANCE_TIMEOUT_MS, now = monotonicNow }) {
  const qs = new URLSearchParams({ ch: chId, vcid });
  const who = chName || chId;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res;
  const started = now();
  try {
    const raw = await apiFetch(`${API_BASE}/compliance?${qs}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/vp+jwt' },
      body: vpJwt,
      ...(controller ? { signal: controller.signal } : {})
    });
    // A gateway in front of the relay (the container's nginx or the host proxy) that gives up
    // answers its own HTML page: a 504 is a timeout on the way; a 502 is one only when it came after
    // GATEWAY_502_TIMEOUT_MS, else the backend is not reachable (the presentation may not have been sent).
    if ((raw.status === 502 || raw.status === 504) && (raw.headers.get('content-type') || '').startsWith('text/html')) {
      if (raw.status === 504 || now() - started >= GATEWAY_502_TIMEOUT_MS) {
        throw new ClearingHouseTimeoutError(timeoutMessage(who, `HTTP ${raw.status} from the gateway`), { status: raw.status });
      }
      throw new Error(`The SignerApp backend is not reachable (HTTP ${raw.status}) — the presentation may not have been sent.`);
    }
    res = await readResponse(raw);
  } catch (err) {
    if (err instanceof ClearingHouseTimeoutError) throw err;
    if (controller?.signal.aborted) {
      throw new ClearingHouseTimeoutError(timeoutMessage(who, `no answer within ${Math.round(timeoutMs / 1000)} s`), { status: 0 });
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (isTimeoutAnswer(res)) {
    throw new ClearingHouseTimeoutError(timeoutMessage(who, `HTTP ${res.status}`, relayErrorOf(res.text)), { status: res.status, body: res.text });
  }
  return res;
}
