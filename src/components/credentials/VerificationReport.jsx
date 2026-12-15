import React, { useMemo, useState } from 'react';
import { AlertTriangle, Award, CheckCheck } from 'lucide-react';
import { p256 } from '@noble/curves/p256';
import { p384 } from '@noble/curves/p384';
import { invert, mod } from '@noble/curves/abstract/modular';
import { sha256, sha384 } from '@noble/hashes/sha2';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { TypedDataEncoder } from 'ethers/hash';
import { recoverAddress } from 'ethers/transaction';
import ModalShell from './ModalShell';
import { base64UrlToUint8Array } from '../../services/crypto';
import { canonicalJson, decodeJwt } from '../../services/credentialSet';

// Josep's "Verification Report" modal (b4290ec DidCredentialsView, C14): "Standard Report" with
// the checks, and "Mathematical Step-by-Step" (digest, (r, s), point check R' = u1·G + u2·Q, or
// ecrecover for a web3 credential). Restored and fixed (F5): everything here is computed from
// public data only, the JWT and the signer's PUBLIC key; nothing is signed to "verify", and a
// notary or Clearing House credential is never marked valid from another credential. The
// checks of the standard report come from the caller (P3b, HEAD's verifyCredential); the
// step-by-step values are computed here with @noble/curves on the JWT given. Presentational (P3a).
//
// Props
//   report: { idKey, title, name, timestamp?, checks: [{ name, ok?: boolean, status?: 'success'|'error', detail }] }
//   jwt: string|null             the JWT that was verified
//   publicJwk: object|null       the signer's public JWK (certificate key, or the notary's /
//                                Clearing House's key from its did.json); null: no point check
//   keySource: string|null       where that public key came from, shown next to it (I10), e.g.
//                                'certificate leaf (cert.pem)' or 'https://…/.well-known/danube/…/did.json,
//                                fetched <time>'; without it the report says the source is unknown
//   web3Variant: object|null     a did:pkh variant (D26) instead of a JWT
//   initialTab: 'standard'|'math'
//   onClose()
export default function VerificationReport({ report, jwt = null, publicJwk = null, keySource = null, web3Variant = null, initialTab = 'standard', onClose }) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const math = useMemo(
    () => (web3Variant ? web3Walkthrough(web3Variant) : jwt ? ecdsaWalkthrough(jwt, publicJwk) : null),
    [jwt, publicJwk, web3Variant]
  );
  if (!report) return null;

  const checks = (report.checks || []).map(c => ({ ...c, ok: typeof c.ok === 'boolean' ? c.ok : c.status === 'success' }));
  const success = checks.length > 0 && checks.every(c => c.ok) && math?.valid !== false;
  const signerName = report.idKey === 'compliance' ? 'the Gaia-X compliance engine (GXDCH)'
    : report.idKey === 'notary' ? 'the Registration Notary' : 'the Participant';
  const isWeb3 = Boolean(web3Variant);

  return (
    <ModalShell
      title="Verification Report"
      icon={<Award size={20} style={{ color: success ? '#10b981' : '#f43f5e' }} />}
      onClose={onClose}
      contentStyle={{ maxWidth: '560px' }}
      bodyStyle={{ maxHeight: '70vh' }}
      footer={<button type="button" onClick={onClose} className="btn-secondary" style={{ padding: '0.5rem 1.5rem', fontSize: '0.85rem' }}>Close Report</button>}
    >
      {/* Tab Selector */}
      {math && (
        <div role="tablist" style={{ display: 'flex', borderBottom: '1px solid rgba(255, 255, 255, 0.08)', marginBottom: '0.25rem' }}>
          <button type="button" role="tab" aria-selected={activeTab === 'standard'} onClick={() => setActiveTab('standard')} style={styles.tab(activeTab === 'standard')}>
            Standard Report
          </button>
          <button type="button" role="tab" aria-selected={activeTab === 'math'} onClick={() => setActiveTab('math')} style={styles.tab(activeTab === 'math')}>
            Mathematical Step-by-Step ({isWeb3 ? 'SECP256K1' : `ECDSA ${math.alg || ''}`.trim()})
          </button>
        </div>
      )}

      {activeTab === 'math' && math ? (
        isWeb3 ? <Web3Steps math={math} /> : <EcdsaSteps math={math} signerName={signerName} keySource={keySource} />
      ) : (
        /* Standard Checks View (Original report body) */
        <>
          <div style={{ textAlign: 'center', padding: '1rem 0' }}>
            <div style={styles.bigIcon(success)}>
              {success ? <CheckCheck size={32} /> : <Award size={32} style={{ transform: 'rotate(180deg)', color: '#ef4444' }} />}
            </div>
            <h4 style={{ fontSize: '1.25rem', fontWeight: '700', color: 'hsl(var(--color-text-primary))', marginBottom: '0.25rem' }}>
              {success ? 'Verification Successful' : 'Verification Failed'}
            </h4>
            {report.timestamp && <p style={{ fontSize: '0.8rem', color: 'hsl(var(--color-text-muted))' }}>Checked on {report.timestamp}</p>}
          </div>

          <div style={{ height: '1px', backgroundColor: 'var(--border-color)', margin: '0.5rem 0' }} />

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '0.5rem', textAlign: 'left' }}>
            <div style={{ fontSize: '0.85rem', color: 'hsl(var(--color-text-primary))' }}>
              <strong>Credential:</strong> {report.name}
              <span style={{ display: 'block', fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', marginTop: '0.15rem' }}>{report.title}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.5rem' }}>
              {checks.length === 0 && <span style={{ fontSize: '0.8rem', color: '#b45309' }}>No check was run.</span>}
              {checks.map((chk, i) => (
                <div key={i} data-check={chk.ok ? 'ok' : 'failed'} style={styles.check(chk.ok)}>
                  <div style={{ marginTop: '0.15rem', color: chk.ok ? '#10b981' : '#ef4444' }}>
                    {chk.ok ? <CheckCheck size={16} /> : <AlertTriangle size={16} style={{ color: '#ef4444' }} />}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                    <span style={{ fontSize: '0.85rem', fontWeight: '600', color: 'hsl(var(--color-text-primary))' }}>{chk.name}</span>
                    <span style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4', wordBreak: 'break-word' }}>{chk.detail}</span>
                  </div>
                </div>
              ))}
              {math?.valid === false && (
                <div data-check="failed" style={styles.check(false)}>
                  <AlertTriangle size={16} style={{ color: '#ef4444', marginTop: '0.15rem' }} />
                  <span style={{ fontSize: '0.8rem', color: 'hsl(var(--color-text-secondary))' }}>
                    The mathematical check of the signature with the public key failed: {math.reason || 'R\'.x ≠ r'}.
                  </span>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </ModalShell>
  );
}

function EcdsaSteps({ math, signerName, keySource }) {
  if (!math.supported) {
    return (
      <div style={styles.stepBox}>
        <h5 style={styles.stepTitle('#a78bfa')}>{math.alg || 'Unknown'} signature</h5>
        <p style={styles.stepText}>
          {math.reason || `The step-by-step view covers ECDSA signatures (ES256, ES384); this JWT uses ${math.alg}. The standard report shows its check.`}
        </p>
      </div>
    );
  }
  const verdict = math.valid === true ? 'ok' : math.valid === false ? 'bad' : 'none';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', textAlign: 'left' }}>
      {/* Header and Key Context */}
      <div style={{ backgroundColor: 'rgba(56, 189, 248, 0.05)', border: '1px solid rgba(56, 189, 248, 0.2)', borderRadius: '8px', padding: '0.75rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
          <span style={{ fontSize: '0.8rem', fontWeight: '800', color: '#0284c7' }}>🔑 VC-JWT Header & Key Definition</span>
          <span className="badge badge-cyan" style={{ fontSize: '0.68rem' }}>{math.alg}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem', fontSize: '0.72rem' }}>
          <div><span style={styles.muted}>Algorithm:</span> <strong>{math.alg}</strong></div>
          <div><span style={styles.muted}>Hash Algorithm:</span> <strong>{math.hashAlg}</strong></div>
          <div style={{ gridColumn: 'span 2' }}><span style={styles.muted}>Key Identifier (kid):</span>{' '}<code style={{ fontSize: '0.68rem', color: '#0284c7', wordBreak: 'break-all' }}>{math.kid}</code></div>
          <div style={{ gridColumn: 'span 2' }}><span style={styles.muted}>Elliptic Curve:</span>{' '}<strong style={{ color: '#8b5cf6' }}>{math.curve}</strong></div>
        </div>
      </div>

      {/* Step 1 */}
      <div style={styles.stepBox}>
        <h5 style={styles.stepTitle('#a78bfa')}>Step 1: Calculate Digest of VC-JWT Signing Input ({math.hashAlg})</h5>
        <p style={styles.stepText}>
          The signing input string <code>Base64URL(Header).Base64URL(Payload)</code> is processed using the <strong>{math.hashAlg}</strong> hashing algorithm specified by the <code>alg: &quot;{math.alg}&quot;</code> header parameter.
        </p>
        <Code label={`Digest e (${math.hashAlg}):`} value={math.digestHex} />
      </div>

      {/* Step 2 */}
      <div style={styles.stepBox}>
        <h5 style={styles.stepTitle('#a78bfa')}>Step 2: Signature Decomposition into ECDSA (r, s) Coordinates</h5>
        <p style={styles.stepText}>
          The Base64URL digital signature from the JWT is decomposed into the two IEEE P1363 elliptic curve scalar coordinates <strong>(r, s)</strong>:
        </p>
        <Code label="Coordinate r (Hex):" value={math.rHex} />
        <Code label="Coordinate s (Hex):" value={math.sHex} />
        {math.pubKeyX
          ? (
            <>
              <Code label="Public Key Point Q (x, Base64URL):" value={math.pubKeyX} />
              <Code label="Public Key Point Q (y, Base64URL):" value={math.pubKeyY} />
              <Code label="Public Key Source:" value={keySource || 'not stated by the caller (unknown source)'} />
            </>
          )
          : <p style={{ ...styles.stepText, color: '#b45309' }}>No public key was given for {signerName}: the point check below needs it (from its did.json).</p>}
      </div>

      {/* Step 3 */}
      <div style={styles.stepBox3(verdict)}>
        <h5 style={styles.stepTitle(verdict === 'ok' ? '#10b981' : verdict === 'bad' ? '#ef4444' : '#a78bfa')}>
          Step 3: Elliptic Curve Mathematical Point Verification (R&apos; = u1·G + u2·Q)
        </h5>
        <p style={styles.stepText}>
          We verify the signature point on <strong>{math.curve}</strong> using the modular inverse of <code>s</code> and the public key <code>Q</code>:
        </p>
        <div style={{ fontSize: '0.72rem', color: '#fbbf24', fontWeight: '600', fontFamily: 'var(--font-mono)', marginBottom: '0.5rem', lineHeight: '1.3' }}>
          w = s{'⁻¹'} mod n<br />
          u1 = (e · w) mod n, &nbsp; u2 = (r · w) mod n<br />
          R&apos; = (u1 · G) + (u2 · Q) &nbsp; {'⇒'} &nbsp; Check: R&apos;.x mod n == r
        </div>
        {verdict !== 'none' ? (
          <div style={styles.codePanel}>
            <div style={{ fontSize: '0.65rem', fontFamily: 'var(--font-mono)' }}>
              <span style={styles.muted}>Calculated Curve Point R&apos;.x:</span>{' '}
              <code style={{ color: verdict === 'ok' ? '#6be4a5' : '#f87171', wordBreak: 'break-all' }}>{math.recoveredRx || '—'}</code>
            </div>
            <div style={{ fontSize: '0.65rem', fontFamily: 'var(--font-mono)' }}>
              <span style={styles.muted}>Signature Coordinate r:</span>{' '}
              <code style={{ color: verdict === 'ok' ? '#6be4a5' : '#f87171', wordBreak: 'break-all' }}>{math.rHex}</code>
            </div>
            <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '0.25rem', marginTop: '0.25rem', fontSize: '0.7rem', fontWeight: '700', color: verdict === 'ok' ? '#10b981' : '#ef4444', fontFamily: 'var(--font-mono)' }}>
              {verdict === 'ok' ? "R'.x == r  ⇒  MATCH! (ECDSA Signature VALID)" : `R'.x != r  ⇒  MISMATCH! (ECDSA Signature INVALID)${math.reason ? ` · ${math.reason}` : ''}`}
            </div>
          </div>
        ) : (
          <p style={{ ...styles.stepText, color: '#b45309' }}>Not computed: {math.reason}</p>
        )}
        {verdict !== 'none' && (
          <p style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))', marginTop: '0.5rem', lineHeight: '1.3' }}>
            {verdict === 'ok' ? (
              <>
                ✓ <strong>Integrity:</strong> The payload content has not been tampered with.<br />
                ✓ <strong>Authenticity:</strong> The signature was made with the private key matching the public key checked above
                ({keySource ? <>from <code style={{ wordBreak: 'break-all' }}>{keySource}</code></> : 'source not stated'}), given for {signerName}; header kid <code>{math.kid}</code>.
              </>
            ) : (
              <>
                <span style={{ color: '#ef4444' }}>✗</span> <strong>Integrity:</strong> The payload content has been tampered with or verification failed.<br />
                <span style={{ color: '#ef4444' }}>✗</span> <strong>Authenticity:</strong> Signature does not match the public key of {signerName}.
              </>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

function Web3Steps({ math }) {
  const ok = math.valid === true;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', textAlign: 'left' }}>
      <div style={styles.stepBox}>
        <h5 style={styles.stepTitle('#a78bfa')}>Step 1: Message Digest (EIP-712 typed data, Keccak-256)</h5>
        <p style={styles.stepText}>The EIP-712 digest of {'{credentialId, credentialSha256, issuerDid}'} that the wallet signed (eth_signTypedData_v4).</p>
        <Code label="Typed-data Digest:" value={math.digest || '—'} />
        <Code label="credentialSha256 (signed) / recomputed:" value={`${math.signedSha || '—'} / ${math.contentSha || '—'}`} />
      </div>
      <div style={styles.stepBox}>
        <h5 style={styles.stepTitle('#a78bfa')}>Step 2: Recover Signer Address via ecrecover</h5>
        <p style={styles.stepText}>Perform EC recovery on curve secp256k1 using the signature to derive the public Ethereum address.</p>
        <div style={{ fontSize: '0.75rem', color: '#fbbf24', fontWeight: '600', fontFamily: 'var(--font-mono)', marginBottom: '0.4rem' }}>Formula: Address = ecrecover(hash, v, r, s)</div>
        <Code label="Recovered Signer Address:" value={math.recovered || '—'} />
      </div>
      <div style={styles.stepBox3(ok ? 'ok' : 'bad')}>
        <h5 style={styles.stepTitle(ok ? '#10b981' : '#ef4444')}>Step 3: Address Comparison</h5>
        <div style={styles.codePanel}>
          <div style={{ fontSize: '0.65rem', fontFamily: 'var(--font-mono)' }}>
            <span style={styles.muted}>Recovered Address:</span> <code style={{ color: ok ? '#6be4a5' : '#f87171' }}>{math.recovered || '—'}</code>
          </div>
          <div style={{ fontSize: '0.65rem', fontFamily: 'var(--font-mono)' }}>
            <span style={styles.muted}>Expected Address (issuer did:pkh):</span> <code style={{ color: ok ? '#6be4a5' : '#f87171' }}>{math.expected || '—'}</code>
          </div>
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '0.25rem', marginTop: '0.25rem', fontSize: '0.7rem', fontWeight: '700', color: ok ? '#10b981' : '#ef4444', fontFamily: 'var(--font-mono)' }}>
            {ok ? 'Recovered Address == Expected Address ⇒ MATCH! (Signature VALID)' : `MISMATCH! (Signature INVALID)${math.reason ? ` · ${math.reason}` : ''}`}
          </div>
        </div>
      </div>
    </div>
  );
}

function Code({ label, value }) {
  return (
    <div style={{ ...styles.codePanel, marginBottom: '0.35rem' }}>
      <div style={{ fontSize: '0.65rem', color: 'hsl(var(--color-text-muted))', fontFamily: 'var(--font-mono)' }}>{label}</div>
      <code style={{ fontSize: '0.7rem', color: '#38bdf8', wordBreak: 'break-all', fontFamily: 'var(--font-mono)' }}>{value}</code>
    </div>
  );
}

// ------------------------------------------------------------------ public-key-only computations

const ECDSA = {
  ES256: { curve: p256, hash: sha256, hashAlg: 'SHA-256', crv: 'P-256', name: 'secp256r1 (NIST P-256)', size: 32 },
  ES384: { curve: p384, hash: sha384, hashAlg: 'SHA-384', crv: 'P-384', name: 'secp384r1 (NIST P-384)', size: 48 }
};

const normalizeHex = (value) => String(value ?? '').toLowerCase().replace(/^0x/, '');
const bigOf = (bytes) => (bytes.length ? BigInt(`0x${bytesToHex(bytes)}`) : 0n);
const hexOf = (n, size) => n.toString(16).padStart(size * 2, '0');

// The ECDSA verification equation over the JWT, with the given public key only.
function ecdsaWalkthrough(jwt, jwk) {
  let d;
  try {
    d = decodeJwt(jwt);
  } catch (err) {
    return { supported: false, alg: null, reason: `Not a JWT: ${err.message}` };
  }
  const spec = ECDSA[d.header.alg];
  if (!spec) return { supported: false, alg: d.header.alg };
  const out = { supported: true, alg: d.header.alg, hashAlg: spec.hashAlg, curve: spec.name, kid: d.header.kid || '(no kid)', valid: null };
  const digest = spec.hash(utf8ToBytes(`${d.parts[0]}.${d.parts[1]}`));
  out.digestHex = bytesToHex(digest);
  const sig = base64UrlToUint8Array(d.parts[2]);
  if (sig.length !== spec.size * 2) {
    return { ...out, rHex: '', sHex: '', valid: false, reason: `the signature has ${sig.length} bytes, ${spec.size * 2} expected (r || s)` };
  }
  const r = bigOf(sig.slice(0, spec.size));
  const s = bigOf(sig.slice(spec.size));
  out.rHex = hexOf(r, spec.size);
  out.sHex = hexOf(s, spec.size);
  if (!jwk) return { ...out, reason: "no public key was given for the signer" };
  if (jwk.kty !== 'EC' || jwk.crv !== spec.crv || !jwk.x || !jwk.y) {
    return { ...out, valid: false, reason: `the public key is not an EC ${spec.crv} key` };
  }
  out.pubKeyX = jwk.x;
  out.pubKeyY = jwk.y;
  const { n } = spec.curve.CURVE;
  try {
    const Q = spec.curve.ProjectivePoint.fromAffine({ x: bigOf(base64UrlToUint8Array(jwk.x)), y: bigOf(base64UrlToUint8Array(jwk.y)) });
    Q.assertValidity();
    if (r <= 0n || r >= n || s <= 0n || s >= n) return { ...out, valid: false, reason: 'r or s is out of range' };
    const e = mod(bigOf(digest), n);
    const w = invert(s, n);
    const u1 = mod(e * w, n);
    const u2 = mod(r * w, n);
    const R = spec.curve.ProjectivePoint.BASE.multiplyAndAddUnsafe(Q, u1, u2);
    if (!R) return { ...out, valid: false, reason: "R' is the point at infinity" };
    const rx = mod(R.toAffine().x, n);
    out.recoveredRx = hexOf(rx, spec.size);
    out.valid = rx === r;
    return out;
  } catch (err) {
    return { ...out, valid: false, reason: `the public key is not a point of ${spec.crv} (${err.message})` };
  }
}

// EIP-712 recovery of a did:pkh variant (D26): issuer did:pkh:eip155:100:<address>.
function web3Walkthrough(variant) {
  const out = { valid: false };
  try {
    const { proof, ...credential } = variant || {};
    const eip = proof?.eip712;
    const issuer = typeof credential.issuer === 'object' ? credential.issuer?.id : credential.issuer;
    const expected = /^did:pkh:eip155:100:(0x[0-9a-fA-F]{40})$/.exec(String(issuer || ''))?.[1] || null;
    out.expected = expected;
    if (!eip || !proof?.proofValue) return { ...out, reason: 'no EIP-712 proof' };
    const types = { ...eip.types };
    delete types.EIP712Domain;
    out.digest = TypedDataEncoder.hash(eip.domain, types, eip.message);
    out.recovered = recoverAddress(out.digest, proof.proofValue);
    out.signedSha = eip.message?.credentialSha256 || null;
    out.contentSha = bytesToHex(sha256(utf8ToBytes(canonicalJson(credential))));
    if (!expected) return { ...out, reason: 'the issuer is not did:pkh:eip155:100:<address>' };
    if (eip.domain?.chainId !== 100 && eip.domain?.chainId !== '100') return { ...out, reason: 'the typed data is not for chain 100' };
    if (eip.message?.credentialId !== credential.id || eip.message?.issuerDid !== issuer) {
      return { ...out, reason: 'the signed id or issuer differs from the credential' };
    }
    // Compared as persistence does (publicStore.verifyWeb3Variant): lower case, no 0x prefix.
    if (!out.signedSha || normalizeHex(out.signedSha) !== normalizeHex(out.contentSha)) return { ...out, reason: 'the credential changed after it was signed' };
    out.valid = out.recovered.toLowerCase() === expected.toLowerCase();
    if (!out.valid) out.reason = 'signed by another address';
    return out;
  } catch (err) {
    return { ...out, reason: err.message };
  }
}

const styles = {
  tab: (active) => ({
    flex: 1,
    padding: '0.6rem',
    background: 'none',
    border: 'none',
    borderBottom: active ? '2px solid #8b5cf6' : '2px solid transparent',
    color: active ? '#a78bfa' : 'hsl(var(--color-text-muted))',
    fontWeight: '700',
    cursor: 'pointer',
    fontSize: '0.8rem',
    transition: 'all 0.2s'
  }),
  bigIcon: (ok) => ({
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '60px',
    height: '60px',
    borderRadius: '50%',
    backgroundColor: ok ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
    border: `2px solid ${ok ? '#10b981' : '#ef4444'}`,
    color: ok ? '#10b981' : '#ef4444',
    marginBottom: '1rem'
  }),
  check: (ok) => ({
    backgroundColor: 'var(--bg-card-subtle)',
    border: `1px solid ${ok ? 'rgba(16, 185, 129, 0.15)' : 'rgba(239, 68, 68, 0.2)'}`,
    borderRadius: '8px',
    padding: '0.75rem',
    display: 'flex',
    gap: '0.75rem',
    alignItems: 'flex-start'
  }),
  stepBox: { backgroundColor: 'var(--bg-card-subtle)', border: '1px solid var(--border-code-panel)', borderRadius: '8px', padding: '0.75rem' },
  stepBox3: (v) => ({
    backgroundColor: v === 'ok' ? 'rgba(16, 185, 129, 0.05)' : v === 'bad' ? 'rgba(239, 68, 68, 0.05)' : 'var(--bg-card-subtle)',
    border: `1px solid ${v === 'ok' ? 'rgba(16, 185, 129, 0.2)' : v === 'bad' ? 'rgba(239, 68, 68, 0.2)' : 'var(--border-code-panel)'}`,
    borderRadius: '8px',
    padding: '0.75rem'
  }),
  stepTitle: (color) => ({ fontSize: '0.85rem', fontWeight: '700', color, marginBottom: '0.25rem' }),
  stepText: { fontSize: '0.75rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4', marginBottom: '0.5rem' },
  codePanel: {
    display: 'flex', flexDirection: 'column', gap: '0.35rem', backgroundColor: 'var(--bg-code-panel)', padding: '0.5rem', borderRadius: '4px',
    border: '1px solid var(--border-code-panel)'
  },
  muted: { color: 'hsl(var(--color-text-muted))' }
};
