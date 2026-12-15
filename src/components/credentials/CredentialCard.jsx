import React, { useState } from 'react';
import { ChevronDown, Download, Eye, FileCode, HelpCircle, RefreshCw, Shield } from 'lucide-react';
import { decodeJwt } from '../../services/credentialSet';

// Josep's credential card (b4290ec DidCredentialsView renderCredentialCard, C11): name, type,
// issuer, badge (ES256/ES384 Signed, Trusted Notary, GXDCH Trusted, Web3), Fail badge, and the
// Info / Template / Verify / View / Download actions. Restored without his re-signing paths (F3,
// F4): a download gives the exact bytes of the JWT the card was given (a data: link built from
// `jwt`, nothing is created or signed here), or the decoded JSON of that same JWT. A card without
// a JWT (a did:pkh web3 variant, D26) downloads its JSON only. Presentational (P3a).
//
// Props
//   idKey: 'lp'|'tc'|'notary'|'vp'|'compliance'|string
//   name, title, issuerText                 his three lines
//   jwt: string|null                        the compact JWT (own, notary or Clearing House)
//   json: object|null                       for cards without a JWT (web3 variants)
//   fileName                                hosted name, e.g. legalPerson.jwt (HOSTED_FILE_NAMES)
//   badge: 'own'|'notary'|'ch'|'web3'
//   failed: boolean                         a failed verification of this card (his red "Fail")
//   onInfo(), onTemplate()?, onVerify(), isVerifying, verifyDisabled, onView()
export default function CredentialCard({
  idKey, name, title, issuerText, jwt = null, json = null, fileName, badge = 'own', failed = false,
  onInfo, onTemplate, onVerify, isVerifying = false, verifyDisabled = false, onView
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const decoded = tryDecode(jwt);
  const jwtName = fileName || `${idKey}.jwt`;
  const jsonName = jwtName.replace(/\.jwt$/, '') + '.json';
  const jwtHref = decoded ? `data:application/jwt;charset=utf-8,${encodeURIComponent(decoded.jwt)}` : null;
  const jsonValue = decoded ? decoded.payload : json;
  const jsonHref = jsonValue ? `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(jsonValue, null, 2))}` : null;

  return (
    <div
      data-credential={idKey}
      style={styles.credCard}
    >
      <div style={styles.credCardHeader}>
        <div style={{ minWidth: 0 }}>
          <h4 style={styles.credCardTitle}>{name}</h4>
          <span style={styles.credCardType}>{title}</span>
          <span style={styles.credCardIssuer}>{issuerText}</span>
        </div>
        <div className="max-lg:w-full max-lg:!items-start" style={styles.credCardRight}>
          <div className="max-lg:!justify-start" style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {failed && <span className="pill pill-err">Fail</span>}
            <Badge kind={badge} alg={decoded?.header?.alg} idKey={idKey} />
          </div>
          <div className="max-sm:flex-wrap" style={styles.cardActions}>
            {/* Secondary actions: shown on row hover or keyboard focus (always on touch screens), so
                a list of five rows shows one download icon each instead of thirty. */}
            <span className={`cred-row-secondary${isVerifying ? ' is-busy' : ''}`} style={styles.secondaryActions}>
            {onInfo && (
              <button type="button" className="btn-ghost" onClick={onInfo} style={styles.actionBtn} title="Credential information" aria-label="Credential information">
                <HelpCircle size={16} />
              </button>
            )}
            {onTemplate && (
              <button type="button" className="btn-ghost" onClick={onTemplate} style={styles.actionBtn} title="Credential template (tags, preview, JWT, did.json)" aria-label="Credential template">
                <FileCode size={16} />
              </button>
            )}
            {onVerify && (
              <button
                type="button"
                className="btn-ghost"
                onClick={onVerify}
                disabled={verifyDisabled}
                style={{ ...styles.actionBtn, cursor: verifyDisabled ? 'not-allowed' : 'pointer' }}
                title="Verify Credential"
                aria-label="Verify Credential"
              >
                {isVerifying ? <RefreshCw size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <Shield size={16} />}
              </button>
            )}
            {onView && (
              <button type="button" className="btn-ghost" onClick={onView} style={styles.actionBtn} title={decoded ? 'View Credential (VC-JWT)' : 'View Credential (JSON)'} aria-label="View Credential">
                <Eye size={16} />
              </button>
            )}
            </span>
            {(jwtHref || jsonHref) && (
              <span style={{ position: 'relative', display: 'inline-flex' }}>
                <a
                  href={jwtHref || jsonHref}
                  download={jwtHref ? jwtName : jsonName}
                  className="btn-ghost"
                  style={{ ...styles.actionBtn, borderTopRightRadius: 0, borderBottomRightRadius: 0 }}
                  title={jwtHref ? `Download Credential (${jwtName})` : `Download Credential (${jsonName})`}
                  aria-label="Download Credential"
                >
                  <Download size={16} />
                </a>
                <button
                  type="button"
                  onClick={() => setMenuOpen(v => !v)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  className="btn-ghost"
                  style={{ ...styles.actionBtn, borderTopLeftRadius: 0, borderBottomLeftRadius: 0, padding: '0.3rem 0.15rem' }}
                  title="Download options"
                  aria-label="Download options"
                >
                  <ChevronDown size={12} />
                </button>
                {menuOpen && (
                  <div role="menu" style={styles.menu} onClick={() => setMenuOpen(false)}>
                    {jwtHref && (
                      <a role="menuitem" href={jwtHref} download={jwtName} style={styles.menuItem}>
                        Download JWT ({jwtName})
                      </a>
                    )}
                    {jsonHref && (
                      <a role="menuitem" href={jsonHref} download={jsonName} style={styles.menuItem}>
                        Download JSON ({jsonName}{decoded ? ', decoded payload' : ''})
                      </a>
                    )}
                  </div>
                )}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Badge({ kind, alg, idKey }) {
  if (kind === 'web3') {
    return (
      <span className="pill max-sm:!whitespace-normal">
        Web3 signed — not Gaia-X compliance material
      </span>
    );
  }
  if (kind === 'notary' || kind === 'ch') {
    return (
      <span className="pill max-sm:!whitespace-normal">
        {kind === 'ch' || idKey === 'compliance' ? 'GXDCH trusted' : 'Trusted notary'}
      </span>
    );
  }
  return (
    <span className="pill max-sm:!whitespace-normal">
      {alg ? `${alg} signed` : 'Not signed'}
    </span>
  );
}

const styles = {
  credCard: {
    backgroundColor: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    padding: '0.85rem 1rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
  },
  credCardHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' },
  credCardTitle: { fontSize: '14px', fontWeight: 600, color: 'var(--text)', margin: 0 },
  credCardType: { fontSize: '13px', color: 'var(--text-secondary)', display: 'block', marginTop: '0.15rem' },
  credCardIssuer: { fontSize: '12px', color: 'var(--text-muted)', display: 'block', marginTop: '0.15rem', fontFamily: 'var(--font-mono)', wordBreak: 'break-all' },
  credCardRight: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.5rem' },
  cardActions: { display: 'flex', gap: '0.15rem' },
  secondaryActions: { display: 'inline-flex', gap: '0.15rem' },
  actionBtn: {
    minHeight: 30,
    padding: '0.3rem',
    color: 'var(--text-muted)',
    justifyContent: 'center',
    textDecoration: 'none'
  },
  menu: {
    position: 'absolute', right: 0, top: '110%', zIndex: 20, minWidth: '230px', display: 'flex', flexDirection: 'column',
    backgroundColor: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)',
    boxShadow: 'var(--shadow-md)', overflow: 'hidden'
  },
  menuItem: {
    padding: '0.5rem 0.75rem', fontSize: '13px', color: 'var(--text)',
    textDecoration: 'none', borderBottom: '1px solid var(--border)'
  }
};

function tryDecode(jwt) {
  try {
    return jwt ? decodeJwt(jwt) : null;
  } catch {
    return null;
  }
}
