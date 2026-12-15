// Client for POST /signerapp/api/publish: FTPS/SFTP upload of a credential set into
// <remoteRoot>/.well-known/danube/<org>/<sub>/ on the certificate's own host (D20, OD2, §3.6 and
// §4.4 of docs/RESTORE-SPEC.md). Owner: F3c. Same-origin requests to /signerapp/api/* only (I5).
// The folder is the one did.json's id names (did:web:<host>:.well-known:danube:<org>:<sub>); did.json
// is in every request and its hash is in the signed authorisation, so the request body carries no
// separate folder field.
//
// The upload is authorised by a 5-minute JWS signed with the certificate's key (createJws of
// services/crypto.js, which checks the key against the certificate and puts the chain in x5c):
// {aud, host, iat, exp, jti, files: {name: sha256}}. The server checks it with lib-jws.php.
// The FTP password goes to the server in this one request body and nowhere else: it is never
// stored, logged or put into an error message here (I12).
import { createApiFetch } from '../services/rateLimit.js';
import { createJws as defaultCreateJws } from '../services/crypto.js';
import { fetchPublicText } from '../services/api.js';
import { normalizeDomain } from '../services/crypto.js';
import { credentialFileUrl, locationFromDid } from '../services/credentialSet.js';

export const PUBLISH_URL = '/signerapp/api/publish';
export const PUBLISH_TYP = 'signerapp-publish+jwt';
export const AUTHZ_LIFETIME_S = 300;
/** Protocol → default port. Plain FTP is never offered. */
export const PUBLISH_PROTOCOLS = Object.freeze({ 'ftps-explicit': 21, 'ftps-implicit': 990, sftp: 22 });

// The file names publish.php accepts (lib-jws.php publish_file_allowed()).
const FIXED_FILES = ['did.json', 'cert.pem', 'legalPerson.jwt', 'termsAndConditions.jwt',
  'legalRegistrationNumber.jwt', 'verifiablePresentation.jwt', 'compliance.jwt'];
const PATTERN_FILES = [
  /^serviceOffering-[a-z0-9][a-z0-9-]{0,62}\.(?:jwt|vp\.jwt|compliance\.jwt)$/,
  /^adhesion-[a-z0-9][a-z0-9-]{0,62}\.jwt$/
];
export const MAX_FILES = 16;
export const MAX_FILE_BYTES = 256 * 1024;

/** Can a file with this name be published (the server's fixed list)? */
export function isPublishableFile(name) {
  return FIXED_FILES.includes(name) || PATTERN_FILES.some(re => re.test(String(name)));
}

/** A failed publish request: `status` is the HTTP status (0 when the server was not reached). */
export class PublishError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'PublishError';
    this.status = status;
  }
}

// One publish at a time: an upload holds a PHP worker for up to 50 s. Shared with
// publishUploader.js, so an FTPS upload and an uploader upload never run at once either.
export const publishFetch = createApiFetch({ max: 1 });

const encoder = new TextEncoder();

/** Lowercase hex SHA-256 of a string's UTF-8 (WebCrypto). */
export async function sha256HexOfText(text) {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoder.encode(String(text)));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

function base64Url(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A random jti (144 bits, base64url). */
export function randomJti() {
  return base64Url(globalThis.crypto.getRandomValues(new Uint8Array(18)));
}

/** The audience publish.php expects: https://<this server>/signerapp/api/publish. */
export function publishAudience(host = globalThis.location?.host) {
  if (!host) throw new Error('No server host to address the authorisation to');
  return `https://${String(host).toLowerCase()}${PUBLISH_URL}`;
}

/**
 * Files as the server takes them: [{name, text}] from [{name, text}] or [{name, content}]
 * (credentialSetFiles() output). Files that cannot be published (README.txt, the .json payload
 * copies) are left out and listed in `skipped`.
 */
export function publishableFiles(files) {
  const out = [];
  const skipped = [];
  for (const f of files || []) {
    const text = typeof f?.text === 'string' ? f.text : f?.content;
    if (isPublishableFile(f?.name) && typeof text === 'string') out.push({ name: f.name, text });
    else if (f?.name) skipped.push(f.name);
  }
  return { files: out, skipped };
}

/** publish.php's per-host limit: 3 uploads per host per hour, whoever asks. */
export const PUBLISH_HOST_UPLOADS_PER_HOUR = 3;

/**
 * The upload requests for `files` ([{name, text}]): one request when they fit in MAX_FILES,
 * otherwise as few requests of at most MAX_FILES files as needed, each carrying did.json (the
 * server requires it in every upload: it binds the certificate to the host). The credential set's
 * own files go first, so the set is always in the first request; the Service Offering and
 * adhesion files (any number of them, D18) follow.
 * @returns {Array<Array<{ name: string, text: string }>>}
 */
export function publishBatches(files, max = MAX_FILES) {
  const list = [...(files || [])];
  if (list.length === 0) return [];
  const rank = (f) => (FIXED_FILES.includes(f.name) ? FIXED_FILES.indexOf(f.name) : FIXED_FILES.length);
  list.sort((a, b) => rank(a) - rank(b)); // stable: the extras keep their order
  if (list.length <= max) return [list];
  const did = list.find(f => f.name === 'did.json');
  const rest = did ? list.filter(f => f !== did) : list;
  const per = did ? max - 1 : max;
  const out = [];
  for (let i = 0; i < rest.length; i += per) out.push(did ? [did, ...rest.slice(i, i + per)] : rest.slice(i, i + per));
  return out;
}

/**
 * Uploads `files` in publishBatches() requests, one after the other: each request is authorised
 * by its own 5-minute JWS (`authorize(batch)`, signed on the same click, I3) and sent with
 * publish(). Stops at the first refused request; what earlier requests uploaded is still returned
 * (with `error`) so it can be read back. `onBatch` is told about each step for the log.
 * @param {{ files: Array<{name: string, text: string}>, authorize: (batch: Array) => Promise<string>,
 *   request: object, onBatch?: Function, send?: typeof publish }} args
 * @returns {Promise<{ results: Array, requests: number, error?: Error }>}
 */
export async function publishInBatches({ files, authorize, request, onBatch, send = publish }) {
  const batches = publishBatches(files);
  if (batches.length === 0) throw new PublishError('Nothing to publish');
  const results = [];
  for (let i = 0; i < batches.length; i++) {
    const step = { index: i, count: batches.length, files: batches[i] };
    try {
      onBatch?.({ ...step, phase: 'authorize' });
      const authzJws = await authorize(batches[i]);
      onBatch?.({ ...step, phase: 'upload' });
      const out = await send({ ...request, authzJws, files: batches[i] });
      onBatch?.({ ...step, phase: 'done', results: out.results });
      results.push(...out.results);
    } catch (err) {
      if (results.length === 0) throw err;
      return { results, requests: i, error: err };
    }
  }
  return { results, requests: batches.length };
}

/** The authorisation payload for these files (pure apart from hashing). */
export async function publishAuthzPayload({ host, files, audience, now = Date.now(), jti = randomJti() }) {
  const iat = Math.floor(now / 1000);
  const hashes = {};
  for (const f of files) hashes[f.name] = await sha256HexOfText(f.text);
  return { aud: audience, host, iat, exp: iat + AUTHZ_LIFETIME_S, jti, files: hashes };
}

/**
 * The function that yields the Signer for the publish authorisation: the caller's own, else the
 * gaiax slice's certificate signer (the vault key when it belongs to the certificate, otherwise
 * the SigningKeyCard key), else the vault's. Returns the function, not a Signer: it is called only
 * on the click (I3).
 * @param {{ slices?: { gaiax?: { getCertificateSigner?: Function } }, getSigner?: Function }} app
 * @param {Function} [getSigner]
 * @returns {Function|null}
 */
export function publishSignerSource(app, getSigner) {
  return getSigner ?? app?.slices?.gaiax?.getCertificateSigner ?? app?.getSigner ?? null;
}

/**
 * Signs the publish authorisation with the certificate's key (I2, I3: call it only from the
 * click on the publish button). createJws verifies the signer against the certificate and the
 * signature after signing.
 */
export async function buildPublishAuthz({ signer, certPem, host, files, audience = publishAudience(), now, jti, createJws = defaultCreateJws }) {
  if (!signer) throw new Error('No signing key loaded: load the certificate key first');
  const payload = await publishAuthzPayload({ host, files, audience, now, jti });
  return createJws({ signer, certPem, payload, typ: PUBLISH_TYP });
}

function checkRequest(r) {
  if (!r || typeof r !== 'object') throw new PublishError('Nothing to publish');
  if (!Object.hasOwn(PUBLISH_PROTOCOLS, r.protocol)) throw new PublishError('Protocol must be FTPS (explicit or implicit) or SFTP');
  if (!r.host || !r.user || !r.password) throw new PublishError('Host, user and password are required');
  if (!r.authzJws) throw new PublishError('The publish authorisation is missing');
  if (!Array.isArray(r.files) || r.files.length === 0 || r.files.length > MAX_FILES) throw new PublishError(`Publish 1 to ${MAX_FILES} files`);
  for (const f of r.files) {
    if (!isPublishableFile(f?.name) || typeof f.text !== 'string') throw new PublishError(`${f?.name} cannot be published`);
    if (encoder.encode(f.text).length > MAX_FILE_BYTES) throw new PublishError(`${f.name} is larger than 256 KiB`);
  }
}

/**
 * @param {{ protocol: 'ftps-explicit'|'ftps-implicit'|'sftp', host: string, port?: number, user: string,
 *   password: string, remoteRoot: string, hostKeySha256?: string, authzJws: string,
 *   files: Array<{ name: string, text: string }> }} request
 * @returns {Promise<{ results: Array<{ name: string, ok: boolean, bytes: number, error?: string }> }>}
 */
export async function publish(request) {
  checkRequest(request);
  const body = {
    protocol: request.protocol,
    host: String(request.host).toLowerCase(),
    port: Number.isInteger(request.port) ? request.port : PUBLISH_PROTOCOLS[request.protocol],
    user: request.user,
    password: request.password,
    remoteRoot: request.remoteRoot || '',
    authzJws: request.authzJws,
    files: request.files.map(f => ({ name: f.name, text: f.text }))
  };
  if (request.protocol === 'sftp') body.hostKeySha256 = request.hostKeySha256 || '';

  let res;
  try {
    res = await publishFetch(PUBLISH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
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
 * Why this set cannot be uploaded to `host`, or null: the relay accepts a did.json only on the host
 * its DID names (did:web:<host>:.well-known:danube:<org>:<sub>, OD2) and refuses it anywhere else.
 */
export function hostMismatch(setLocation, host) {
  if (!setLocation || !host || setLocation.domain === host) return null;
  return `did.json names ${setLocation.did}: publish it on ${setLocation.domain}. The server refuses this set on ${host}.`;
}

/**
 * The set folder an upload goes to: `location` when given (re-derived from its DID), else the one
 * the id of the uploaded did.json names. Never a legacy set; when `host` is given it must be the
 * set's domain.
 */
export function publishedLocation({ host, location, files }) {
  let did = location?.did;
  if (!did) {
    const doc = (files || []).find(f => f?.name === 'did.json');
    const text = typeof doc?.text === 'string' ? doc.text : doc?.content;
    try {
      did = JSON.parse(String(text)).id;
    } catch {
      did = null;
    }
  }
  let loc;
  try {
    loc = locationFromDid(did);
  } catch (err) {
    throw new PublishError(`No credential set folder: ${location ? err.message : 'did.json (with the set\'s DID as id) is needed'}`);
  }
  if (loc.legacy) throw new PublishError(`${loc.did} is a legacy set: it is never published`);
  if (location?.baseUrl !== undefined && location.baseUrl !== loc.baseUrl) throw new PublishError(`The folder of ${loc.did} is ${loc.baseUrl}, not ${location.baseUrl}`);
  if (host !== undefined && normalizeDomain(host) !== loc.domain) throw new PublishError(`The set ${loc.did} is not on ${host}`);
  return loc;
}

/**
 * After an upload: what <set folder><name> (https://<host>/.well-known/danube/<org>/<sub>/<name>)
 * serves now, compared byte for byte (trailing white space aside) with what was sent. Read through
 * the resolve relay (I5). The folder is `location`'s, else the one did.json among `files` names
 * (publishedLocation).
 * @returns {Promise<Array<{ name: string, url: string, ok: boolean, detail: string }>>}
 */
export async function verifyPublished({ host, location, files, fetchText = fetchPublicText }) {
  const loc = publishedLocation({ host, location, files });
  const out = [];
  for (const f of files) {
    const url = credentialFileUrl(loc, f.name);
    try {
      const served = await fetchText(url);
      const same = served.trimEnd() === f.text.trimEnd();
      out.push({ name: f.name, url, ok: same, detail: same ? 'served as uploaded' : 'served, but different from what was uploaded (cache or another folder?)' });
    } catch (err) {
      out.push({ name: f.name, url, ok: false, detail: err.message });
    }
  }
  return out;
}
