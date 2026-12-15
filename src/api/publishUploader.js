// Client for POST /signerapp/api/publish-uploader: publishes a credential set on zertifier.com
// through Zertifier's uploader, so it goes live at https://zertifier.com/.well-known/danube/<org>/<sub>/
// (§4.4b of docs/RESTORE-SPEC.md). Owner: F3c. Same-origin requests to /signerapp/api/* only (I5):
// the uploader's address and API key stay on the server (check-dist bans the address from the bundle).
//
// Everything but the transport is publish.js's: the same file list and limits, the same batches of
// at most 16 files with did.json in each (publishBatches / publishInBatches), the same 5-minute JWS
// signed with the certificate's key (buildPublishAuthz), only addressed to
// https://<this server>/signerapp/api/publish-uploader, so an authorisation made for the FTPS
// endpoint is refused here and the other way round. No host, user or password goes with it: the
// host is the one the signed authorisation names, the folder the one did.json's DID names. The same
// one-at-a-time fetch as publish.js (publishFetch), and the same answer {results: [{name, ok, bytes,
// error?}]}, so the read-back (verifyPublished) and marking the set published work as after FTPS.
import {
  publishFetch, publishInBatches, buildPublishAuthz, publishedLocation, isPublishableFile, PublishError, MAX_FILES, MAX_FILE_BYTES
} from './publish.js';

export const PUBLISH_UPLOADER_URL = '/signerapp/api/publish-uploader';
/** publish-uploader.php's per-host limit: 10 uploads per host per hour, whoever asks. */
export const UPLOADER_HOST_UPLOADS_PER_HOUR = 10;

const encoder = new TextEncoder();

/** The audience publish-uploader.php expects: https://<this server>/signerapp/api/publish-uploader. */
export function uploaderAudience(host = globalThis.location?.host) {
  if (!host) throw new Error('No server host to address the authorisation to');
  return `https://${String(host).toLowerCase()}${PUBLISH_UPLOADER_URL}`;
}

/**
 * Can this set be published through the uploader? The server has it on (features.uploader: the
 * flag and the API key), the set's domain is one of config.uploader.hosts, and it is a set of the
 * .well-known/danube layout (never a legacy credentials/<n> set).
 * @param {{ features?: { uploader?: boolean }, uploader?: { hosts?: string[] } }} config the config slice
 * @param {{ domain: string, legacy?: boolean }|null} location
 */
export function uploaderEligible(config, location) {
  if (config?.features?.uploader !== true || !location || location.legacy) return false;
  const hosts = Array.isArray(config?.uploader?.hosts) ? config.uploader.hosts : [];
  return hosts.includes(location.domain);
}

/** Signs the authorisation for one request to the uploader endpoint (I2, I3: only on the click). */
export async function buildUploaderAuthz({ signer, certPem, host, files, now, jti, createJws }) {
  if (!signer) throw new Error('No signing key loaded: load the certificate key first');
  return buildPublishAuthz({ signer, certPem, host, files, audience: uploaderAudience(), now, jti, ...(createJws ? { createJws } : {}) });
}

function checkRequest(r) {
  if (!r || typeof r !== 'object') throw new PublishError('Nothing to publish');
  if (!r.authzJws) throw new PublishError('The publish authorisation is missing');
  if (!Array.isArray(r.files) || r.files.length === 0 || r.files.length > MAX_FILES) throw new PublishError(`Publish 1 to ${MAX_FILES} files`);
  for (const f of r.files) {
    if (!isPublishableFile(f?.name) || typeof f.text !== 'string') throw new PublishError(`${f?.name} cannot be published`);
    if (encoder.encode(f.text).length > MAX_FILE_BYTES) throw new PublishError(`${f.name} is larger than 256 KiB`);
  }
  if (!r.files.some(f => f.name === 'did.json')) throw new PublishError('did.json must be published with the files');
}

/**
 * One request to /signerapp/api/publish-uploader.
 * @param {{ authzJws: string, files: Array<{ name: string, text: string }> }} request
 * @param {{ fetchImpl?: Function }} [options] fetchImpl: tests only (default: publish.js's one-at-a-time fetch)
 * @returns {Promise<{ results: Array<{ name: string, ok: boolean, bytes: number, error?: string }> }>}
 */
export async function publishToUploader(request, { fetchImpl = publishFetch } = {}) {
  checkRequest(request);
  let res;
  try {
    res = await fetchImpl(PUBLISH_UPLOADER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ authzJws: request.authzJws, files: request.files.map(f => ({ name: f.name, text: f.text })) }),
      cache: 'no-store',
      credentials: 'same-origin'
    });
  } catch {
    throw new PublishError('The SignerApp backend could not be reached');
  }
  if ((res.headers.get('content-type') || '').startsWith('text/html')) {
    throw new PublishError('The SignerApp backend is not reachable (it returned an HTML page)', res.status);
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    // not JSON: reported below with the status only
  }
  if (res.ok && Array.isArray(json?.results)) {
    return {
      results: json.results.map(r => ({
        name: String(r.name),
        ok: r.ok === true,
        bytes: Number(r.bytes) || 0,
        ...(r.ok === true ? {} : { error: String(r.error || 'upload failed') })
      }))
    };
  }
  const reason = typeof json?.error === 'string' ? json.error : `HTTP ${res.status}`;
  throw new PublishError(res.status === 429 ? `Rate limited: ${reason}` : reason, res.status);
}

/**
 * Uploads `files` ([{name, text}]) through the uploader in publishBatches() requests (did.json in
 * each), each authorised by its own JWS (`authorize(batch)`), one after the other. Stops at the
 * first refused request; what earlier requests saved is returned with `error`.
 * @returns {Promise<{ results: Array, requests: number, error?: Error }>}
 */
export function publishToUploaderInBatches({ files, authorize, onBatch, send = publishToUploader }) {
  return publishInBatches({ files, authorize, onBatch, request: {}, send });
}

/** The folder URL a set goes to (https://<host>/.well-known/danube/<org>/<sub>/), from did.json among `files`. */
export function uploaderFolderUrl(files) {
  try {
    return publishedLocation({ files }).baseUrl;
  } catch {
    return null;
  }
}
