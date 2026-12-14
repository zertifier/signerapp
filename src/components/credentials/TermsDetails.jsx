import React, { useState } from 'react';
import { Award, CheckCircle2, ChevronDown, ChevronUp, FlaskConical } from 'lucide-react';
import { decodeJwt } from '../../services/credentialSet';

// Josep's "Gaia-X Terms & Conditions" box (b4290ec DidCredentialsView): status banner always
// visible, and the "Gaia-X Terms Hash & Cryptographic Details" rollup (C8). His banner said the
// terms were "Signed automatically" at login; now nothing is signed until the set is signed, so the
// banner states what is true: awaiting acceptance, accepted (stated when you sign the set), or
// stated in termsAndConditions.jwt. The hash is the official gaiaxTermsAndConditions value written
// into the credential, and the signature is the real one of termsAndConditions.jwt (C8).
// Presentational (P3a).
//
// Props
//   termsHash                     official SHA-256 (gaiaxTermsAndConditions)
//   termsAccepted                 the session's acceptance (HEAD termsAccepted, D3)
//   tcJwt                         the signed termsAndConditions.jwt, or null
//   onOpenLab()                   opens the Cryptographic Signatures & Integrity Lab
//   children                      the official text link and the acceptance checkbox (HEAD, P3b)
export default function TermsDetails({ termsHash, termsAccepted, tcJwt, onOpenLab, children }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const signed = tryDecode(tcJwt);
  const alg = signed?.header?.alg;
  const curveLabel = alg === 'ES384' ? 'ECDSA P-384' : alg === 'ES256' ? 'ECDSA P-256' : alg || '';
  const stated = signed?.payload?.credentialSubject?.gaiaxTermsAndConditions;

  return (
    <>
      <h2 style={styles.sectionTitle}>
        <Award size={20} style={{ color: '#eab308' }} />
        Gaia-X Terms & Conditions
      </h2>
      <div style={styles.termsBox}>
        {children}

        {/* Signature Status Banner - Always visible outside the rollup */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', margin: '0.75rem 0' }}>
          {signed ? (
            <div style={styles.okBanner}>
              <CheckCircle2 size={18} style={{ color: 'var(--color-success-text)' }} />
              <span>Stated in termsAndConditions.jwt, signed with your certificate&apos;s {curveLabel} key</span>
            </div>
          ) : termsAccepted ? (
            <div style={styles.okBanner}>
              <CheckCircle2 size={18} style={{ color: 'var(--color-success-text)' }} />
              <span>Accepted for this session: stated in termsAndConditions.jwt when you sign the set</span>
            </div>
          ) : (
            <div style={styles.waitBanner}>
              <span>Awaiting your acceptance of the Gaia-X Terms and Conditions...</span>
            </div>
          )}
        </div>

        {/* Collapsible details rollup (Trigger is a direct row in the card) */}
        <div
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded(v => !v)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setIsExpanded(v => !v); } }}
          style={styles.rollupTrigger}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {isExpanded
              ? <ChevronUp size={16} style={{ color: 'hsl(var(--color-primary))' }} />
              : <ChevronDown size={16} style={{ color: 'hsl(var(--color-text-muted))' }} />}
            <span style={{ fontWeight: '700', fontSize: '0.85rem', color: 'hsl(var(--color-text-primary))' }}>
              Gaia-X Terms Hash & Cryptographic Details
            </span>
          </div>
        </div>

        {isExpanded && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-color)' }}>
            <div style={{ ...styles.signatureDetails, marginTop: '0.25rem' }}>
              <div style={styles.certMeta}>
                <span style={styles.metaLabel}>Terms SHA-256 Hash:</span>
                <span className="mono-display" style={{ ...styles.metaVal, color: '#38bdf8', fontWeight: '700', wordBreak: 'break-all' }}>
                  {termsHash}
                </span>
              </div>
              <span style={styles.note}>
                * Hash oficial del document de Termes i Condicions de Gaia-X (gaiaxTermsAndConditions) que s&apos;inclou a la credencial termsAndConditions.jwt.
              </span>
              {signed && stated && stated !== termsHash && (
                <span style={{ ...styles.note, color: '#dc2626' }}>The signed credential states a different hash: {String(stated)}</span>
              )}
              <div style={{ ...styles.certMeta, marginTop: '0.3rem', alignItems: 'flex-start' }}>
                <span style={styles.metaLabel}>
                  {signed ? `Signatura Digital ${curveLabel} (${alg}) de termsAndConditions.jwt:` : 'Signatura Digital:'}
                </span>
                <span className="mono-display" style={{ ...styles.metaVal, width: '100%', maxHeight: '80px', overflowY: 'auto', fontSize: '0.75rem', color: signed ? '#10b981' : '#94a3b8', wordBreak: 'break-all' }}>
                  {signed ? signed.signature : 'Not signed yet: the signature appears here once you sign the credential set.'}
                </span>
              </div>
            </div>
            {onOpenLab && (
              <button type="button" className="btn-secondary" onClick={onOpenLab} style={styles.labBtn}>
                <FlaskConical size={14} />
                <span>Open the Cryptographic Signatures & Integrity Lab</span>
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}

const styles = {
  sectionTitle: {
    fontSize: '1.15rem',
    fontWeight: '700',
    fontFamily: 'var(--font-display)',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '0.75rem',
  },
  termsBox: {
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '10px',
    padding: '1rem',
  },
  okBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    backgroundColor: 'var(--bg-success-badge)',
    border: '1px solid var(--border-success-badge)',
    padding: '0.75rem 1rem',
    borderRadius: '10px',
    color: 'var(--color-success-text)',
    fontSize: '0.9rem',
    fontWeight: '600'
  },
  waitBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    border: '1px solid rgba(239, 68, 68, 0.2)',
    padding: '0.75rem 1rem',
    borderRadius: '10px',
    color: '#f87171',
    fontSize: '0.9rem',
    fontWeight: '600'
  },
  rollupTrigger: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    cursor: 'pointer',
    paddingTop: '0.5rem',
    borderTop: '1px solid var(--border-color)',
    marginTop: '0.5rem'
  },
  signatureDetails: {
    marginTop: '0.5rem',
    backgroundColor: 'var(--bg-mono)',
    borderRadius: '8px',
    padding: '0.75rem',
    border: '1px solid var(--border-color)',
  },
  certMeta: { display: 'flex', flexDirection: 'column', gap: '0.25rem' },
  metaLabel: { fontSize: '0.75rem', color: 'hsl(var(--color-text-secondary))', fontWeight: '600' },
  metaVal: { fontSize: '0.8rem', padding: '0.25rem 0.5rem', borderRadius: '4px', backgroundColor: 'var(--bg-mono)' },
  note: { display: 'block', fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))', marginTop: '0.25rem', marginBottom: '0.5rem', lineHeight: '1.4' },
  labBtn: { alignSelf: 'flex-start', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }
};

function tryDecode(jwt) {
  try {
    return jwt ? decodeJwt(jwt) : null;
  } catch {
    return null;
  }
}
