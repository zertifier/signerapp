import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardPaste, Copy, Download, ExternalLink, Key, RefreshCw, XCircle } from 'lucide-react';
import { resolveDidDocument } from '../../services/api';

// Josep's "Clearing House DID Document & Public Key Inspector" modal (b4290ec DidCredentialsView,
// C16): fetching, not found / error with Try Again and Open in Browser, the did.json found with
// Copy JSON / Download did.json, his didDoc / PEM / JWK tabs and the manual paste box he had in
// state but never showed. In b4 nothing opened it; now "Inspect did.json" on the notary and
// Clearing House cards does. The document is read through the SignerApp resolve relay (same
// origin, I5) once the modal opens; nothing is signed or stored. Presentational apart from that
// read (P3a).
//
// Props
//   actor: {id, name, did, didUrl, isNotary?, legalName?, region?, vatId?}
//   onClose()
//   fetchDidDocument(did)?        defaults to services/api resolveDidDocument (resolve relay)
export default function DidInspector({ actor, onClose, fetchDidDocument = resolveDidDocument }) {
  const [result, setResult] = useState({ loading: true });
  const [tab, setTab] = useState('didDoc'); // 'didDoc' | 'pem' | 'jwk'
  const [copied, setCopied] = useState(null);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [manualPasteDidDoc, setManualPasteDidDoc] = useState('');
  const run = useRef(0);

  const fetchNow = async () => {
    const mine = ++run.current;
    try {
      const doc = await fetchDidDocument(actor.did);
      if (run.current === mine) setResult({ loading: false, didDocument: doc, source: 'server' });
    } catch (err) {
      if (run.current === mine) setResult({ loading: false, error: err?.message || String(err) });
    }
  };

  useEffect(() => {
    // Read once when the modal opens (the user clicked "Inspect did.json").
    fetchNow();
    const runs = run;
    return () => { runs.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actor?.did]);

  if (!actor) return null;

  const retry = () => {
    setResult({ loading: true });
    fetchNow();
  };

  const usePasted = () => {
    try {
      const doc = JSON.parse(manualPasteDidDoc);
      if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('not a JSON object');
      setResult({ loading: false, didDocument: doc, source: 'pasted' });
      setShowPasteBox(false);
    } catch (err) {
      setResult(prev => ({ ...prev, pasteError: `The pasted text is not a did.json document (${err.message})` }));
    }
  };

  const copy = (text, field) => {
    navigator.clipboard?.writeText(text);
    setCopied(field);
    setTimeout(() => setCopied(null), 2000);
  };

  const doc = result.didDocument;
  const vm = Array.isArray(doc?.verificationMethod) ? doc.verificationMethod[0] : null;
  const jwk = vm?.publicKeyJwk || null;
  const x5c = Array.isArray(jwk?.x5c) ? jwk.x5c : [];
  const pem = x5c.map(c => `-----BEGIN CERTIFICATE-----\n${String(c).match(/.{1,64}/g)?.join('\n') || ''}\n-----END CERTIFICATE-----`).join('\n');
  const idMatches = doc ? doc.id === actor.did : null;
  const docText = doc ? JSON.stringify(doc, null, 2) : '';
  const shown = tab === 'jwk' ? (jwk ? JSON.stringify(jwk, null, 2) : 'No publicKeyJwk in the first verification method.')
    : tab === 'pem' ? (pem || 'No x5c certificate chain in the publicKeyJwk.')
      : docText;
  const downloadHref = doc ? `data:application/json;charset=utf-8,${encodeURIComponent(docText)}` : undefined;

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div className="glass-panel max-sm:!p-4 max-lg:!max-h-[90dvh]" role="dialog" aria-modal="true" style={styles.panel} onClick={(e) => e.stopPropagation()}>
        {/* Modal Header */}
        <div style={styles.header}>
          <div className="max-lg:min-w-0" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={styles.iconBox}><Key style={{ color: '#06b6d4' }} size={20} /></div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h3 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>{actor.name}</h3>
                <span className="badge badge-cyan" style={{ fontSize: '0.65rem' }}>{actor.isNotary ? 'Gaia-X LRN Notary' : 'Gaia-X Clearing House'}</span>
              </div>
              <span style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>
                {[actor.legalName, actor.region, actor.vatId ? `VAT: ${actor.vatId}` : null, actor.did].filter(Boolean).join(' • ')}
              </span>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" style={styles.iconClose}><XCircle size={20} /></button>
        </div>

        {/* Modal Body: Loading, Error/Not Found, or Success with did.json */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {result.loading && (
            <div style={styles.loading}>
              <RefreshCw size={26} style={{ color: '#06b6d4', animation: 'spin 1s linear infinite' }} />
              <span style={{ fontSize: '0.88rem', fontWeight: '700', color: 'hsl(var(--color-text-primary))' }}>Searching for did.json on server...</span>
              <span style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', fontFamily: 'var(--font-mono)' }}>{actor.didUrl}</span>
            </div>
          )}

          {!result.loading && !doc && (
            <div style={styles.errorBox}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#ef4444', fontWeight: '800', fontSize: '0.9rem' }}>
                <AlertTriangle size={18} style={{ flexShrink: 0 }} />
                <span>did.json could not be found or reached</span>
              </div>
              <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', margin: 0, lineHeight: '1.45' }}>
                No valid did.json document could be retrieved from the server at this location:
              </p>
              <code style={styles.errorUrl}>{actor.didUrl}</code>
              {result.error && (
                <div style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-muted))' }}>
                  <strong>Server Response:</strong> {result.error}
                </div>
              )}
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.25rem', flexWrap: 'wrap' }}>
                <button type="button" onClick={retry} className="btn-cyan" style={styles.smallAction}>
                  <RefreshCw size={13} />
                  <span>Try Again</span>
                </button>
                <a href={actor.didUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary" style={{ ...styles.smallAction, textDecoration: 'none' }}>
                  <span>Open in Browser</span>
                  <ExternalLink size={12} />
                </a>
                <button type="button" onClick={() => setShowPasteBox(v => !v)} className="btn-secondary" style={styles.smallAction}>
                  <ClipboardPaste size={13} />
                  <span>Paste did.json manually</span>
                </button>
              </div>
            </div>
          )}

          {showPasteBox && !doc && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <textarea
                className="form-input mono-display"
                rows={6}
                value={manualPasteDidDoc}
                onChange={(e) => setManualPasteDidDoc(e.target.value)}
                placeholder='{"@context": [...], "id": "did:web:...", "verificationMethod": [...]}'
                style={{ fontSize: '0.72rem' }}
              />
              {result.pasteError && <span style={{ fontSize: '0.74rem', color: '#dc2626' }}>{result.pasteError}</span>}
              <button type="button" className="btn-secondary" onClick={usePasted} disabled={!manualPasteDidDoc.trim()} style={{ alignSelf: 'flex-start', fontSize: '0.78rem' }}>
                Show the pasted did.json
              </button>
            </div>
          )}

          {!result.loading && doc && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {/* Status Banner & Action Toolbar */}
              <div style={{ ...styles.foundBar, ...(idMatches ? {} : styles.foundBarWarn) }}>
                <div className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: idMatches ? '#10b981' : '#d97706', fontSize: '0.8rem', fontWeight: '700' }}>
                  {idMatches ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                  <span className="max-lg:min-w-0">
                    {result.source === 'pasted' ? 'did.json pasted manually (not read from the server)' : 'did.json found successfully'}
                    {idMatches === false && ` · its id (${doc.id}) is not ${actor.did}`}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
                  <button type="button" onClick={() => copy(shown, tab)} className="btn-secondary" style={styles.smallAction}>
                    <Copy size={12} />
                    <span>{copied === tab ? 'Copied!' : 'Copy JSON'}</span>
                  </button>
                  <a href={downloadHref} download={`${String(actor.id || 'actor').toLowerCase()}_did.json`} style={styles.downloadBtn}>
                    <Download size={13} />
                    <span>Download did.json</span>
                  </a>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.4rem', borderBottom: '1px solid var(--border-color)' }}>
                {[['didDoc', 'DID Document'], ['pem', 'Certificate chain (PEM, x5c)'], ['jwk', 'Public Key (JWK)']].map(([id, label]) => (
                  <button key={id} type="button" onClick={() => setTab(id)} style={{ ...styles.tab, ...(tab === id ? styles.tabActive : {}) }}>{label}</button>
                ))}
              </div>

              {/* Code Viewer */}
              <pre className="mono-display" style={styles.code}>{shown}</pre>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border-color)', paddingTop: '0.85rem', marginTop: '1rem' }}>
          <button type="button" className="btn-primary" onClick={onClose} style={{ padding: '0.45rem 1.4rem', fontSize: '0.82rem', fontWeight: '700' }}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

const styles = {
  overlay: {
    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0, 0, 0, 0.75)', backdropFilter: 'blur(8px)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
  },
  panel: {
    backgroundColor: 'hsl(var(--bg-card))',
    border: '1px solid var(--border-color)',
    borderRadius: '16px',
    width: '95%',
    maxWidth: '820px',
    maxHeight: '90vh',
    overflowY: 'auto',
    boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5), 0 0 25px rgba(6, 182, 212, 0.15)',
    display: 'flex',
    flexDirection: 'column',
    padding: '1.5rem',
    color: 'hsl(var(--color-text-primary))'
  },
  header: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid var(--border-color)',
    paddingBottom: '1rem', marginBottom: '1.25rem'
  },
  iconBox: {
    width: '40px', height: '40px', borderRadius: '10px', background: 'rgba(6,182,212,0.12)', border: '1px solid rgba(6,182,212,0.25)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
  },
  iconClose: { background: 'transparent', border: 'none', color: 'hsl(var(--color-text-muted))', cursor: 'pointer', padding: '0.25rem' },
  loading: {
    padding: '3rem 1.5rem', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.85rem',
    backgroundColor: 'rgba(6, 182, 212, 0.04)', borderRadius: '12px', border: '1px dashed rgba(6, 182, 212, 0.25)'
  },
  errorBox: {
    padding: '1.25rem', backgroundColor: 'rgba(239, 68, 68, 0.08)', borderRadius: '12px', border: '1px solid rgba(239, 68, 68, 0.3)',
    display: 'flex', flexDirection: 'column', gap: '0.75rem'
  },
  errorUrl: {
    fontSize: '0.76rem', padding: '0.45rem 0.65rem', backgroundColor: 'rgba(0, 0, 0, 0.3)', borderRadius: '6px', color: '#ef4444',
    border: '1px solid rgba(239, 68, 68, 0.25)', wordBreak: 'break-all'
  },
  smallAction: { padding: '0.4rem 0.85rem', fontSize: '0.75rem', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' },
  foundBar: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.65rem 0.85rem', backgroundColor: 'rgba(16, 185, 129, 0.08)',
    borderRadius: '10px', border: '1px solid rgba(16, 185, 129, 0.25)', flexWrap: 'wrap', gap: '0.6rem'
  },
  foundBarWarn: { backgroundColor: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.3)' },
  downloadBtn: {
    display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.3rem 0.75rem', borderRadius: '6px',
    background: 'linear-gradient(98deg, #0284c7 0%, #06b6d4 100%)', color: '#ffffff', border: 'none', fontSize: '0.74rem',
    fontWeight: '700', cursor: 'pointer', textDecoration: 'none'
  },
  tab: {
    padding: '0.45rem 0.85rem', background: 'none', border: 'none', borderBottom: '2px solid transparent', color: 'hsl(var(--color-text-secondary))',
    fontWeight: '700', fontSize: '0.78rem', cursor: 'pointer'
  },
  tabActive: { borderBottom: '2px solid #06b6d4', color: '#06b6d4' },
  code: {
    backgroundColor: '#0f172a', color: '#e2e8f0', padding: '0.85rem', borderRadius: '10px', fontFamily: 'var(--font-mono)', fontSize: '0.74rem',
    maxHeight: '400px', overflowY: 'auto', border: '1px solid var(--border-color)', lineHeight: '1.45', margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-all'
  }
};
