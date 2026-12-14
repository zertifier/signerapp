// A fake WebAuthn authenticator with the PRF extension (F4 tests). PRF output =
// HMAC-SHA256(per-credential secret, eval.first), as real authenticators compute it from a
// credential secret and the salt. Options: prf (supported), prfAtCreate (results on create),
// uv (user verification flag set), capabilities (getClientCapabilities present), platform.
import crypto from 'node:crypto';

const b = (x) => new Uint8Array(x instanceof ArrayBuffer ? x : x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength));

export function fakeWebAuthn({ prf = true, prfAtCreate = true, uv = true, capabilities = true, platform = true } = {}) {
  const creds = new Map(); // b64url id -> { secret, options }
  const calls = [];
  const authData = () => {
    const data = new Uint8Array(37);
    data[32] = 0x01 | (uv ? 0x04 : 0);
    return data.buffer;
  };
  const prfOf = (secret, salt) => new Uint8Array(crypto.createHmac('sha256', secret).update(b(salt)).digest()).buffer;
  const credential = (id, secret, salt, withResults, created = false) => ({
    rawId: new Uint8Array(Buffer.from(id, 'base64url')).buffer,
    response: created ? { getAuthenticatorData: authData } : { authenticatorData: authData() },
    getClientExtensionResults: () => (prf ? { prf: { enabled: true, ...(withResults ? { results: { first: prfOf(secret, salt) } } : {}) } } : {})
  });
  const credentials = {
    async create(options) {
      calls.push({ op: 'create', options });
      const pk = options.publicKey;
      const id = crypto.randomBytes(16).toString('base64url');
      const secret = crypto.randomBytes(32);
      creds.set(id, { secret, attachment: pk.authenticatorSelection?.authenticatorAttachment ?? null });
      return credential(id, secret, pk.extensions?.prf?.eval?.first ?? new Uint8Array(32), prfAtCreate, true);
    },
    async get(options) {
      calls.push({ op: 'get', options });
      const pk = options.publicKey;
      const allowed = (pk.allowCredentials || []).map((c) => Buffer.from(b(c.id)).toString('base64url'));
      const id = allowed.length ? allowed.find((x) => creds.has(x)) : [...creds.keys()][0];
      if (!id) {
        const err = new Error('No credential');
        err.name = 'NotAllowedError';
        throw err;
      }
      return credential(id, creds.get(id).secret, pk.extensions?.prf?.eval?.first ?? new Uint8Array(32), true);
    }
  };
  const PublicKeyCredential = {
    ...(capabilities ? { getClientCapabilities: async () => ({ 'extension:prf': prf, userVerifyingPlatformAuthenticator: platform }) } : {}),
    isUserVerifyingPlatformAuthenticatorAvailable: async () => platform
  };
  return { credentials, PublicKeyCredential, creds, calls };
}
