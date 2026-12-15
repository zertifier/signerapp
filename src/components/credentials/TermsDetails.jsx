import React, { useState } from 'react';
import { Award, CheckCircle2, ChevronDown, ChevronUp, FlaskConical } from 'lucide-react';
import { decodeJwt } from '../../services/credentialSet';

// Josep's "Gaia-X Terms & Conditions" box (b4290ec DidCredentialsView): status banner always
// visible, and the "Terms hash and signature details" rollup (C8). His banner said the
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
      <h2 className="card-title" style={styles.sectionTitle}>
        <Award size={18} style={{ color: 'var(--text-muted)' }} />
        Gaia-X Terms & Conditions
      </h2>
      <div style={styles.termsBox}>
        {children}

        {/* Acceptance status, always visible outside the rollup */}
        <div style={{ margin: '0.75rem 0' }}>
          {signed ? (
            <div className="text-ok" style={styles.statusLine}>
              <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
              <span>Stated in termsAndConditions.jwt, signed with your certificate&apos;s {curveLabel} key</span>
            </div>
          ) : termsAccepted ? (
            <div className="text-ok" style={styles.statusLine}>
              <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
              <span>Accepted for this session: stated in termsAndConditions.jwt when you sign the set</span>
            </div>
          ) : (
            <div className="muted" style={styles.statusLine}>
              <span className="dot" />
              <span>Awaiting your acceptance of the Gaia-X Terms and Conditions...</span>
            </div>
          )}
        </div>

        {/* Collapsible details rollup */}
        <div
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded(v => !v)}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setIsExpanded(v => !v); } }}
          style={styles.rollupTrigger}
        >
          {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          <span>Terms hash and signature details</span>
        </div>

        {isExpanded && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '0.75rem' }}>
            <div style={styles.signatureDetails}>
              <div style={styles.certMeta}>
                <span style={styles.metaLabel}>Terms SHA-256 hash</span>
                <span className="mono-id" style={{ wordBreak: 'break-all' }}>
                  {termsHash}
                </span>
              </div>
              <span style={styles.note}>
                Hash oficial del document de Termes i Condicions de Gaia-X (gaiaxTermsAndConditions) que s&apos;inclou a la credencial termsAndConditions.jwt.
              </span>
              {signed && stated && stated !== termsHash && (
                <span className="text-err" style={{ ...styles.note, color: undefined }}>The signed credential states a different hash: {String(stated)}</span>
              )}
              <div style={{ ...styles.certMeta, marginTop: '0.3rem', alignItems: 'flex-start' }}>
                <span style={styles.metaLabel}>
                  {signed ? `Signatura Digital ${curveLabel} (${alg}) de termsAndConditions.jwt:` : 'Signatura Digital:'}
                </span>
                <span className={signed ? 'mono-id' : 'muted'} style={{ width: '100%', maxHeight: '80px', overflowY: 'auto', fontSize: signed ? '12px' : '13px', wordBreak: 'break-all' }}>
                  {signed ? signed.signature : 'Not signed yet: the signature appears here once you sign the credential set.'}
                </span>
              </div>
            </div>
            {onOpenLab && (
              <button type="button" className="btn-secondary btn-sm" onClick={onOpenLab} style={{ alignSelf: 'flex-start' }}>
                <FlaskConical size={14} style={{ color: 'var(--text-muted)' }} />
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
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    margin: '0 0 0.75rem'
  },
  termsBox: {
    fontSize: '14px'
  },
  statusLine: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    fontSize: '13px',
    fontWeight: 500
  },
  rollupTrigger: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem',
    cursor: 'pointer',
    fontSize: '13px',
    fontWeight: 500,
    color: 'var(--text-secondary)',
    userSelect: 'none'
  },
  signatureDetails: {
    backgroundColor: 'var(--surface-subtle)',
    borderRadius: 'var(--radius-sm)',
    padding: '0.75rem',
    border: '1px solid var(--border)'
  },
  certMeta: { display: 'flex', flexDirection: 'column', gap: '0.25rem' },
  metaLabel: { fontSize: '13px', color: 'var(--text-muted)' },
  note: { display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginTop: '0.4rem', marginBottom: '0.5rem', lineHeight: '1.45' }
};

function tryDecode(jwt) {
  try {
    return jwt ? decodeJwt(jwt) : null;
  } catch {
    return null;
  }
}
