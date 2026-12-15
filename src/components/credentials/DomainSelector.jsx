import React, { useState } from 'react';
import { CheckCircle2, Clock, Database, ExternalLink, RefreshCw, Trash2, XCircle, AlertTriangle } from 'lucide-react';
import { CREDENTIAL_SUB_MAX_INDEX, credentialSubIndex } from '../../services/crypto';
import { credentialSetLocation } from '../../services/credentialSet';

// Josep's "Credential to Generate" banner (b4290ec DidCredentialsView, sub-identifier selector,
// on-chain fullchain.pem buttons, expiry 3/6/12, generated DID box) on the OD2 layout (2026-12-15):
// the set lives at https://<domain>/.well-known/danube/<org>/<sub>/ with DID
// did:web:<domain>:.well-known:danube:<org>:<sub>. The domain is one of the certificate's (SAN) and
// <org> is derived from it; next to it is his folder selector ("Credential #0 (main · default)",
// "#1".."#100", "Custom (custom name...)") and its free-text input. Presentational (P3a): every
// action is a callback of the caller (P3b); changing the domain, the folder or the expiry never
// signs anything (I3, N-S3).
//
// Props
//   domains: string[]            the certificate's domains (SAN), from the gaiax slice (certDomains)
//   domain, onDomainChange(d)    the chosen domain (setDidDomain)
//   sub, onSubChange(s)          the chosen folder <sub> (credentialSubpath, setCredentialSubpath:
//                                returns the new DID, or '' and changes nothing for a refused name)
//   didWeb, didJsonUrl           the set's DID and its did.json URL (location.didJsonUrl)
//   validityMonths, onValidityChange(m)   3 | 6 | 12 (applies the next time the set is signed)
//   validity: {validFrom, validUntil, limitedBy?}|null   signed validity, or the preview
//   validityNote: string|null    e.g. "published set; the expiry applies when you sign a new set"
//   didHosting: {status:'idle'|'checking'|'found'|'missing'|'error'|'rate-limited', httpStatus?, idMatches?}
//   onCheckDid()                 re-checks did.json on the hosting (GET through the resolve relay)
//   statusBanner: string         his green status line
//   pem: { stored:boolean, did?:string, state:'ready'|'not-configured'|'no-wallet'|'no-certificate',
//          onSave(), onDelete(), isSaving, isDeleting } | null   D9 setPem (his encrypted record), C6
//   children                     rendered below (e.g. <HostedFilesRow/>, notices)

const CUSTOM = '__custom__';

/** The folder URL of `domain` for the option text (the location's, never built by hand). */
function folderOf(domain, sub) {
  try {
    return credentialSetLocation(domain, sub || 'main').baseUrl;
  } catch {
    return '';
  }
}

/** His select's value for a folder: 'main', '1'..'100', or the custom entry. */
function subSelectValue(sub) {
  const index = credentialSubIndex(sub || 'main');
  if (index === 0) return 'main';
  return index === null ? CUSTOM : String(index);
}

export default function DomainSelector({
  domains = [], domain, onDomainChange, sub = 'main', onSubChange, didWeb, didJsonUrl,
  validityMonths = 6, onValidityChange, validity, validityNote,
  didHosting, onCheckDid, statusBanner, pem, children
}) {
  const options = domains.length ? domains : (domain ? [domain] : []);
  // X and www.X give the same <org>, so on a shared web root their sets share one folder (review).
  const twin = domain ? (domain.startsWith('www.') ? domain.slice(4) : `www.${domain}`) : '';
  const sharedFolder = twin && options.includes(twin) ? folderOf(domain, sub || 'main') : '';
  const folder = sub || 'main';
  // What is being typed in the name box: a draft, applied only on Enter or when the box loses focus
  // (a folder change is a DID change, and drops a set signed for the old one), never per keystroke.
  const [draft, setDraft] = useState(null);
  // "Custom" picked while the folder is not a custom name yet: the box waits for a name, and the
  // folder stays as it is until one is applied.
  const [customOpen, setCustomOpen] = useState(false);
  const typed = draft === null ? (customOpen ? '' : folder) : draft;
  const pickFolder = (value) => {
    setDraft(null);
    if (value === CUSTOM) {
      // His custom entry keeps a custom name already chosen; otherwise it waits for one.
      setCustomOpen(subSelectValue(folder) !== CUSTOM);
    } else {
      setCustomOpen(false);
      onSubChange?.(value);
    }
  };
  const typeFolder = (raw) => setDraft(String(raw).toLowerCase().replace(/[^a-z0-9_-]/g, ''));
  // Applies the typed name ('0' is main); an empty box or the same folder changes nothing.
  const applyFolder = () => {
    const value = draft === '0' ? 'main' : draft;
    setDraft(null);
    setCustomOpen(false);
    if (value && value !== folder) onSubChange?.(value);
  };
  return (
    <div className="glass-panel max-sm:!p-4" style={styles.banner}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <label htmlFor="credential-set-domain" style={styles.bannerLabel}>
          <span>🎯 Credential Set to Publish (domain of your certificate)</span>
        </label>
        {pem && <PemButtons pem={pem} />}
      </div>

      {statusBanner && (
        <div style={styles.statusBanner}>
          <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
          <span>{statusBanner}</span>
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <select
          id="credential-set-domain"
          className="form-select max-lg:!h-auto max-lg:!py-2 max-lg:!leading-normal max-sm:!min-w-0"
          value={domain || ''}
          disabled={options.length < 2 || !onDomainChange}
          onChange={(e) => onDomainChange?.(e.target.value)}
          title="The certificate names these domains: the DID and the files use the one chosen here"
          style={{ flex: '1 1 200px', minWidth: '160px', height: '40px', fontSize: '0.86rem' }}
        >
          {/* Only the domain: the full DID and did.json URL are in the box below, never cut. */}
          {options.length === 0 && <option value="">No domain: load a certificate first</option>}
          {options.map(name => (
            <option key={name} value={name}>{name}</option>
          ))}
        </select>

        {/* His sub-identifier: the folder <sub> of https://<domain>/.well-known/danube/<org>/<sub>/ */}
        <select
          id="credential-set-folder"
          aria-label="Credential folder"
          className="form-select max-lg:!h-auto max-lg:!py-2 max-lg:!leading-normal max-sm:!min-w-0"
          value={customOpen ? CUSTOM : subSelectValue(folder)}
          disabled={!onSubChange}
          onChange={(e) => pickFolder(e.target.value)}
          title="The folder of this credential set under /.well-known/danube/<org>/: main (index 0), 1 to 100, or a custom name"
          style={{ flex: '2 1 240px', minWidth: '210px', height: '40px', fontSize: '0.86rem' }}
        >
          <option value="main">Credential #0 (main · default)</option>
          {Array.from({ length: CREDENTIAL_SUB_MAX_INDEX }, (_, i) => i + 1).map((n) => (
            <option key={n} value={String(n)}>
              Credential #{n}
            </option>
          ))}
          <option value={CUSTOM}>✏️ Custom (custom name...)</option>
        </select>

        <input
          type="text"
          aria-label="Credential folder name"
          className="form-input max-sm:!min-w-0"
          value={typed}
          disabled={!onSubChange}
          maxLength={32}
          onChange={(e) => typeFolder(e.target.value)}
          onBlur={applyFolder}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              applyFolder();
            }
          }}
          placeholder="main (index 0) or index/name (e.g. 1, 2...)"
          title="Folder name: lower-case letters, digits, '_' and '-' (up to 32); 0 is main. Applied on Enter or when you leave the box"
          style={{ flex: '1 1 120px', minWidth: '110px', height: '40px', fontSize: '0.86rem', fontFamily: 'var(--font-mono)' }}
        />

        {/* Expiry / Validity Selector (3, 6, 12 months) */}
        <div className="max-lg:!h-auto max-lg:flex-wrap max-sm:!min-w-0 max-sm:!w-full" style={styles.expiryBox}>
          <span style={{ fontSize: '0.78rem', fontWeight: '700', color: '#334155', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <Clock size={15} style={{ color: '#0284c7' }} />
            Expiry:
          </span>
          <div className="max-sm:flex-wrap" style={{ display: 'inline-flex', gap: '0.25rem', backgroundColor: '#f1f5f9', padding: '2px', borderRadius: '7px' }}>
            {[
              { label: '3 months', months: 3 },
              { label: '6 months', months: 6 },
              { label: '12 months', months: 12 }
            ].map((opt) => {
              const isSelected = (validityMonths || 6) === opt.months;
              return (
                <button
                  key={opt.months}
                  type="button"
                  aria-pressed={isSelected}
                  // Only the setting: it applies the next time the set is signed (nothing is signed here).
                  onClick={() => onValidityChange?.(opt.months)}
                  style={{
                    ...styles.expiryBtn,
                    fontWeight: isSelected ? '700' : '600',
                    backgroundColor: isSelected ? '#0284c7' : 'transparent',
                    color: isSelected ? '#ffffff' : '#64748b',
                    boxShadow: isSelected ? '0 1px 3px rgba(2, 132, 199, 0.35)' : 'none'
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {sharedFolder && (
        <div role="note" style={{ fontSize: '0.78rem', color: '#b45309', display: 'flex', gap: '0.4rem', alignItems: 'flex-start', overflowWrap: 'anywhere' }}>
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            {domain} and {twin} use the same folder ({sharedFolder.replace(`https://${domain}`, '')}). If both serve the same web root,
            publishing a set for one overwrites the other&apos;s: choose another folder for one of them, or publish only one.
          </span>
        </div>
      )}

      {didWeb && (
        <div className="max-sm:!px-3" style={styles.didBox}>
          <div className="max-lg:![word-break:normal] max-lg:[overflow-wrap:anywhere]" style={styles.didRow}>
            <strong className="max-sm:!min-w-0" style={styles.didLabel}>Generated DID (did:web):</strong>
            <code className="mono-display" style={{ color: '#e11d48', fontWeight: '700', fontSize: '0.84rem' }}>{didWeb}</code>
          </div>
          {didJsonUrl && (
            <div className="max-lg:![word-break:normal] max-lg:[overflow-wrap:anywhere]" style={styles.didRow}>
              <strong className="max-sm:!min-w-0" style={styles.didLabel}>Public W3C did.json URL:</strong>
              <a href={didJsonUrl} target="_blank" rel="noopener noreferrer" style={styles.link}>
                {didJsonUrl} <ExternalLink size={12} />
              </a>
              <DidHostingBadge check={didHosting} />
              {onCheckDid && (
                <button
                  type="button"
                  onClick={onCheckDid}
                  disabled={didHosting?.status === 'checking'}
                  title="Tornar a comprovar si did.json existeix al hosting"
                  style={{ ...styles.smallBtn, cursor: didHosting?.status === 'checking' ? 'wait' : 'pointer' }}
                >
                  <RefreshCw size={10} /> Check
                </button>
              )}
            </div>
          )}
          <div className="max-lg:![word-break:normal] max-lg:[overflow-wrap:anywhere]" style={styles.didRow}>
            <strong className="max-sm:!min-w-0" style={styles.didLabel}>Validity Period (validUntil):</strong>
            <span style={{ color: '#059669', fontSize: '0.82rem', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
              <span>{validityMonths || 6} months</span>
              {validity?.validUntil && (
                <span style={{ color: '#64748b', fontWeight: '500' }}>
                  — Valid until <strong>{String(validity.validUntil).slice(0, 10)}</strong> ({validity.validUntil})
                  {validity.limitedBy && validity.limitedBy !== 'months' && (
                    <> · limited by the {validity.limitedBy === 'certificate' ? "certificate's expiry (notAfter)" : "notary credential's expiry"}</>
                  )}
                </span>
              )}
              {validityNote && <span style={{ color: '#64748b', fontWeight: '500' }}>· {validityNote}</span>}
            </span>
          </div>
        </div>
      )}

      {children}
    </div>
  );
}

function DidHostingBadge({ check }) {
  switch (check?.status) {
    case 'checking':
      return (
        <span className="badge" style={{ ...styles.badge, background: 'rgba(2, 132, 199, 0.1)', color: '#0284c7', border: '1px solid rgba(2, 132, 199, 0.3)' }}>
          <RefreshCw size={10} style={{ animation: 'spin 1s linear infinite' }} /> Comprovant...
        </span>
      );
    case 'found':
      return (
        <span className="badge badge-success" style={styles.badge}>
          <CheckCircle2 size={11} /> Publicat al hosting ({check.httpStatus || 200} OK{check.idMatches === false ? ' · DID diferent' : ''})
        </span>
      );
    case 'missing':
      return (
        <span className="badge" style={{ ...styles.badge, background: 'rgba(239, 68, 68, 0.12)', color: '#dc2626', border: '1px solid rgba(239, 68, 68, 0.35)' }}>
          <XCircle size={11} /> No trobat al hosting ({check.httpStatus || 404})
        </span>
      );
    case 'rate-limited':
      return (
        <span className="badge" style={{ ...styles.badge, background: 'rgba(245, 158, 11, 0.12)', color: '#d97706', border: '1px solid rgba(245, 158, 11, 0.35)' }}>
          <Clock size={11} /> Not checked (HTTP 429): try again in a moment
        </span>
      );
    case 'error':
      return (
        <span className="badge" style={{ ...styles.badge, background: 'rgba(245, 158, 11, 0.12)', color: '#d97706', border: '1px solid rgba(245, 158, 11, 0.35)' }}>
          <AlertTriangle size={11} /> Error de connexió / JSON invàlid
        </span>
      );
    default:
      return null;
  }
}

// His "Save fullchain.pem & DID to Blockchain" / "Delete fullchain.pem from Blockchain" buttons.
// D9 (owner's decision 2026-12-14): his setPem(encrypt(fullchain.pem), "AES-256-GCM", encrypt(did)) with
// the wallet's AES key; a transaction is sent only from the caller's handler (TxConfirmModal, I9).
function PemButtons({ pem }) {
  const reason = {
    'not-configured': 'CredentialsStorage contract not configured on this server',
    'no-wallet': 'Connect a wallet on Gnosis to write on-chain',
    'no-certificate': 'Load your certificate first',
    'legacy': 'Only your own did:web:<domain>:.well-known:danube:<org>:<sub> is stored: the legacy set is read-only'
  }[pem.state];
  const canSave = pem.state === 'ready' && !pem.isSaving && Boolean(pem.onSave);
  return (
    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
      <button
        type="button"
        onClick={pem.onSave}
        disabled={!canSave}
        className="btn-primary max-sm:!whitespace-normal max-sm:text-left"
        style={{
          ...styles.pillBtn,
          background: pem.stored ? 'linear-gradient(98deg, #059669 0%, #10b981 100%)' : 'linear-gradient(98deg, #10b981 0%, #0d9488 100%)',
          color: '#ffffff',
          border: 'none',
          cursor: canSave ? 'pointer' : 'not-allowed',
          opacity: canSave ? 1 : 0.6,
          boxShadow: '0 2px 8px rgba(16, 185, 129, 0.25)'
        }}
        title={reason || 'Encrypts fullchain.pem and did:web with AES-256-GCM using your wallet signature and stores/updates on Gnosis Chain CredentialsStorage smart contract'}
      >
        {pem.isSaving ? (
          <>
            <RefreshCw size={14} className="spin-animation" />
            <span>{pem.stored ? 'Updating on Blockchain...' : 'Saving to Blockchain...'}</span>
          </>
        ) : (
          <>
            <Database size={14} />
            <span>{pem.stored ? '✓ Update fullchain.pem & DID on Blockchain' : 'Save fullchain.pem & DID to Blockchain'}</span>
          </>
        )}
      </button>
      {pem.stored && pem.onDelete && (
        <button
          type="button"
          onClick={pem.onDelete}
          disabled={pem.isDeleting || pem.state !== 'ready'}
          className="btn-secondary max-sm:!whitespace-normal max-sm:text-left"
          style={{
            ...styles.pillBtn,
            background: 'rgba(239, 68, 68, 0.1)',
            color: '#ef4444',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            cursor: pem.isDeleting ? 'wait' : 'pointer'
          }}
          title="Deletes fullchain.pem and DID from Gnosis Chain smart contract (sets pemData, encType, and did to empty strings)"
        >
          {pem.isDeleting ? (
            <>
              <RefreshCw size={14} className="spin-animation" />
              <span>Deleting on-chain...</span>
            </>
          ) : (
            <>
              <Trash2 size={14} />
              <span>Delete fullchain.pem from Blockchain</span>
            </>
          )}
        </button>
      )}
      {reason && <span style={{ fontSize: '0.72rem', color: '#64748b' }}>{reason}</span>}
    </div>
  );
}

const styles = {
  banner: {
    marginBottom: '1.5rem',
    padding: '1.2rem 1.4rem',
    backgroundColor: 'rgba(56, 189, 248, 0.05)',
    border: '1px solid rgba(56, 189, 248, 0.3)',
    borderRadius: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.85rem',
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.15)'
  },
  bannerLabel: {
    fontSize: '0.92rem', fontWeight: '800', color: 'hsl(var(--color-text-primary))', display: 'flex',
    alignItems: 'center', gap: '0.5rem', margin: 0, fontFamily: 'var(--font-display)'
  },
  statusBanner: {
    padding: '0.5rem 0.85rem',
    borderRadius: '8px',
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    border: '1px solid rgba(16, 185, 129, 0.3)',
    color: '#10b981',
    fontSize: '0.78rem',
    fontWeight: '600',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem'
  },
  expiryBox: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.5rem',
    backgroundColor: '#ffffff',
    padding: '3px 8px',
    borderRadius: '10px',
    border: '1px solid #cbd5e1',
    height: '40px',
    boxShadow: '0 1px 3px rgba(0, 0, 0, 0.05)',
    flex: '1 1 auto',
    minWidth: '290px',
    justifyContent: 'space-between'
  },
  expiryBtn: {
    border: 'none',
    outline: 'none',
    padding: '0.24rem 0.65rem',
    borderRadius: '5px',
    fontSize: '0.76rem',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
    whiteSpace: 'nowrap'
  },
  didBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.45rem',
    backgroundColor: '#ffffff',
    padding: '0.75rem 1rem',
    borderRadius: '10px',
    fontSize: '0.8rem',
    border: '1px solid #e2e8f0',
    boxShadow: '0 2px 6px rgba(0, 0, 0, 0.04)'
  },
  didRow: { display: 'flex', alignItems: 'center', gap: '0.6rem', wordBreak: 'break-all', flexWrap: 'wrap' },
  didLabel: { color: '#475569', minWidth: '150px' },
  link: {
    color: '#0284c7', fontSize: '0.82rem', fontWeight: '600', fontFamily: 'var(--font-mono)', textDecoration: 'underline',
    display: 'inline-flex', alignItems: 'center', gap: '0.25rem'
  },
  badge: { fontSize: '0.68rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' },
  smallBtn: {
    height: '24px',
    padding: '0 0.55rem',
    fontSize: '0.7rem',
    fontWeight: '700',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
    background: '#f8fafc',
    color: '#334155',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.25rem'
  },
  pillBtn: {
    padding: '0.42rem 0.95rem',
    fontSize: '0.78rem',
    borderRadius: '9999px',
    fontWeight: '700',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.4rem',
    whiteSpace: 'nowrap'
  }
};
