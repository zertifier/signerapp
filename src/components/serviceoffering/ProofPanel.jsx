import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { decodeJwt, verifyJwsWithJwk } from '../../services/credentialSet';

// Josep's "Signature Origin (Proof)" tab (b4 ServiceOfferingView.jsx:1338-1452) for the real
// VC-JWT (D18): the JWS signing input (header and payload, without the signature), its digest with
// the hash the JWS alg uses, and the signature in HEX or Base64, checked here with the
// certificate's public key. Owner: P9.

const DIGESTS = { ES256: 'SHA-256', PS256: 'SHA-256', ES384: 'SHA-384' };

const toHex = (bytes) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
function base64UrlBytes(b64url) {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
const bytesToBase64 = (bytes) => btoa(String.fromCharCode(...bytes));

export default function ProofPanel({ jwt, certJwk, sigFormat, onSigFormat }) {
  const [digest, setDigest] = useState({ jwt: null, value: null, error: null });
  const [verified, setVerified] = useState({ jwt: null, ok: null, error: null });

  const decoded = (() => {
    try {
      return jwt ? decodeJwt(jwt) : null;
    } catch {
      return null;
    }
  })();
  const alg = decoded?.header?.alg;
  const hashName = DIGESTS[alg] || 'SHA-256';

  useEffect(() => {
    if (!jwt) return undefined;
    let live = true;
    const [h, p] = jwt.split('.');
    const subtle = globalThis.crypto?.subtle;
    if (subtle) {
      subtle.digest(hashName, new TextEncoder().encode(`${h}.${p}`)).then(
        (d) => { if (live) setDigest({ jwt, value: toHex(new Uint8Array(d)), error: null }); },
        (err) => { if (live) setDigest({ jwt, value: null, error: err?.message || 'digest failed' }); }
      );
    }
    if (certJwk) {
      verifyJwsWithJwk(jwt, certJwk).then(
        (ok) => { if (live) setVerified({ jwt, ok: Boolean(ok), error: null }); },
        (err) => { if (live) setVerified({ jwt, ok: false, error: err?.message || 'verification failed' }); }
      );
    }
    return () => { live = false; };
  }, [jwt, certJwk, hashName]);

  if (!decoded) {
    return (
      <div style={{ color: 'hsl(var(--color-text-secondary))', padding: '2rem', textAlign: 'center', backgroundColor: 'var(--bg-card-subtle)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
        No signature payload available.
      </div>
    );
  }

  const unsignedStr = JSON.stringify({ header: decoded.header, payload: decoded.payload }, null, 2);
  const sigBytes = base64UrlBytes(decoded.parts[2]);
  const proofHex = toHex(sigBytes);
  const shownDigest = digest.jwt === jwt ? digest : { value: null, error: null };
  const shownCheck = verified.jwt === jwt ? verified : { ok: null, error: null };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', overflowY: 'auto', flex: 1, paddingRight: '0.25rem', paddingBottom: '1rem' }}>
      <div style={{
        backgroundColor: 'rgba(6, 182, 212, 0.05)',
        border: '1px solid rgba(6, 182, 212, 0.15)',
        borderRadius: '8px',
        padding: '0.75rem 1rem',
        fontSize: '0.8rem',
        color: 'hsl(var(--color-text-secondary))',
        lineHeight: '1.4',
        marginTop: '0.5rem'
      }}>
        <span style={{ fontWeight: '600', color: '#06b6d4', display: 'block', marginBottom: '0.25rem' }}>How is proofValue calculated?</span>
        This Service Offering credential is a VC-JWT: its proof is the JWS signature ({alg || 'unknown alg'}). The header and the credential (the unsigned payload) are
        each base64url-encoded and joined with a dot; that signing input is hashed with {hashName} and signed with your certificate&apos;s private key.
        Anyone can check it with the public key in your <code>did.json</code> (and in your certificate).
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'hsl(var(--color-text-muted))' }}>
          1. UNSIGNED PAYLOAD (JWS header and credential, without the signature)
        </span>
        <pre style={styles.unsigned} className="mono-display max-lg:!text-xs">
          {unsignedStr}
        </pre>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'hsl(var(--color-text-muted))' }}>
          2. PAYLOAD {hashName} HASH (Hexadecimal Digest of the signing input)
        </span>
        <span className="mono-display" style={{ ...styles.mono, color: 'hsl(var(--color-primary))' }}>
          {shownDigest.value || (shownDigest.error ? `Not computed: ${shownDigest.error}` : 'Computing…')}
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        <div className="max-md:!flex-wrap max-md:gap-2" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: '0.75rem', fontWeight: '600', color: 'hsl(var(--color-text-muted))' }}>
            3. GENERATED SIGNATURE VALUE (proofValue)
          </span>
          <div style={{ display: 'flex', gap: '0.25rem', backgroundColor: 'var(--bg-card-subtle)', borderRadius: '4px', padding: '2px' }}>
            {['HEX', 'Base64'].map(f => (
              <button
                key={f}
                type="button"
                className="max-lg:!text-xs max-lg:!px-3 max-lg:!min-h-[40px]"
                onClick={() => onSigFormat(f.toLowerCase())}
                style={{
                  border: 'none',
                  background: sigFormat === f.toLowerCase() ? '#06b6d4' : 'transparent',
                  color: sigFormat === f.toLowerCase() ? '#fff' : 'hsl(var(--color-text-secondary))',
                  padding: '1px 6px',
                  fontSize: '0.65rem',
                  fontWeight: '600',
                  borderRadius: '3px',
                  cursor: 'pointer'
                }}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        <span className="mono-display" style={{ ...styles.mono, color: '#10b981' }}>
          {sigFormat === 'hex' ? proofHex : bytesToBase64(sigBytes)}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem', fontWeight: '600', color: shownCheck.ok ? 'var(--color-success-text)' : shownCheck.ok === false ? '#ef4444' : 'hsl(var(--color-text-muted))' }}>
        {shownCheck.ok ? <CheckCircle2 size={16} /> : shownCheck.ok === false ? <AlertTriangle size={16} /> : null}
        <span>
          {!certJwk ? 'Load the certificate to check the signature with its public key.'
            : shownCheck.ok ? "4. The signature verifies with the certificate's public key."
              : shownCheck.ok === false ? `4. The signature does not verify with the loaded certificate's public key${shownCheck.error ? ` (${shownCheck.error})` : ''}.`
                : '4. Checking the signature with the certificate\'s public key…'}
        </span>
      </div>
    </div>
  );
}

const styles = {
  unsigned: {
    maxHeight: '180px',
    overflowY: 'auto',
    fontSize: '0.7rem',
    color: 'var(--color-code-panel)',
    padding: '0.75rem',
    borderRadius: '6px',
    backgroundColor: 'var(--bg-code-panel)',
    border: '1px solid var(--border-code-panel)',
    fontFamily: 'var(--font-mono)',
    lineHeight: '1.3',
    wordBreak: 'break-all',
    whiteSpace: 'pre-wrap'
  },
  mono: {
    fontSize: '0.75rem',
    padding: '0.5rem 0.75rem',
    borderRadius: '6px',
    backgroundColor: 'var(--bg-mono)',
    border: '1px solid var(--border-color)',
    wordBreak: 'break-all',
    fontWeight: '600'
  }
};
