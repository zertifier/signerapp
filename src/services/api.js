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

/** Submits a VP-JWT to an allowlisted Clearing House; returns its raw answer. */
export async function submitToClearingHouse({ chId, vcid, vpJwt }) {
  const qs = new URLSearchParams({ ch: chId, vcid });
  return readResponse(await apiFetch(`${API_BASE}/compliance?${qs}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/vp+jwt' },
    body: vpJwt
  }));
}
