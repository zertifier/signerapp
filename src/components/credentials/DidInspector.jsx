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
            <Key style={{ color: 'var(--text-muted)', flexShrink: 0 }} size={18} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h3 style={{ fontSize: '16px', fontWeight: 600, margin: 0, color: 'var(--text)' }}>{actor.name}</h3>
                <span className="pill">{actor.isNotary ? 'Gaia-X LRN Notary' : 'Gaia-X Clearing House'}</span>
              </div>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>
                {[actor.legalName, actor.region, actor.vatId ? `VAT: ${actor.vatId}` : null, actor.did].filter(Boolean).join(' • ')}
              </span>
            </div>
          </div>
          <button type="button" className="btn-ghost" onClick={onClose} aria-label="Close" style={styles.iconClose}><XCircle size={18} /></button>
        </div>

        {/* Modal Body: Loading, Error/Not Found, or Success with did.json */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {result.loading && (
            <div style={styles.loading}>
              <RefreshCw size={22} style={{ color: 'var(--text-muted)', animation: 'spin 1s linear infinite' }} />
              <span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text)' }}>Searching for did.json on server...</span>
              <span className="mono-id" style={{ color: 'var(--text-muted)' }}>{actor.didUrl}</span>
            </div>
          )}

          {!result.loading && !doc && (
            <div style={styles.errorBox}>
              <div className="text-err" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, fontSize: '14px' }}>
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>did.json could not be found or reached</span>
              </div>
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', margin: 0, lineHeight: '1.45' }}>
                No valid did.json document could be retrieved from the server at this location:
              </p>
              <code className="mono-id" style={styles.errorUrl}>{actor.didUrl}</code>
              {result.error && (
                <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                  <span>Server response:</span> {result.error}
                </div>
              )}
              <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.25rem', flexWrap: 'wrap' }}>
                <button type="button" onClick={retry} className="btn-secondary btn-sm">
                  <RefreshCw size={13} />
                  <span>Try Again</span>
                </button>
                <a href={actor.didUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary btn-sm" style={{ textDecoration: 'none' }}>
                  <span>Open in Browser</span>
                  <ExternalLink size={12} />
                </a>
                <button type="button" onClick={() => setShowPasteBox(v => !v)} className="btn-secondary btn-sm">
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
                style={{ fontSize: '12px' }}
              />
              {result.pasteError && <span className="text-err" style={{ fontSize: '13px' }}>{result.pasteError}</span>}
              <button type="button" className="btn-secondary btn-sm" onClick={usePasted} disabled={!manualPasteDidDoc.trim()} style={{ alignSelf: 'flex-start' }}>
                Show the pasted did.json
              </button>
            </div>
          )}

          {!result.loading && doc && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {/* Status Banner & Action Toolbar */}
              <div style={styles.foundBar}>
                <div className={`max-lg:min-w-0 max-lg:[overflow-wrap:anywhere] ${idMatches ? 'text-ok' : 'text-warn'}`} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '13px', fontWeight: 500 }}>
                  {idMatches ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                  <span className="max-lg:min-w-0">
                    {result.source === 'pasted' ? 'did.json pasted manually (not read from the server)' : 'did.json found successfully'}
                    {idMatches === false && ` · its id (${doc.id}) is not ${actor.did}`}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
                  <button type="button" onClick={() => copy(shown, tab)} className="btn-secondary btn-sm">
                    <Copy size={12} />
                    <span>{copied === tab ? 'Copied!' : 'Copy JSON'}</span>
                  </button>
                  <a href={downloadHref} download={`${String(actor.id || 'actor').toLowerCase()}_did.json`} className="btn-secondary btn-sm" style={{ textDecoration: 'none' }}>
                    <Download size={13} />
                    <span>Download did.json</span>
                  </a>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '0.25rem', borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
                {[['didDoc', 'DID Document'], ['pem', 'Certificate chain (PEM, x5c)'], ['jwk', 'Public Key (JWK)']].map(([id, label]) => (
                  <button key={id} type="button" onClick={() => setTab(id)} style={{ ...styles.tab, ...(tab === id ? styles.tabActive : {}) }}>{label}</button>
                ))}
              </div>

              {/* Code Viewer */}
              <pre style={styles.code}>{shown}</pre>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border)', paddingTop: '0.85rem', marginTop: '1rem' }}>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

const styles = {
  overlay: {
    position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15, 23, 42, 0.45)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000
  },
  panel: {
    backgroundColor: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    width: '95%',
    maxWidth: '820px',
    maxHeight: '90vh',
    overflowY: 'auto',
    boxShadow: 'var(--shadow-md)',
    display: 'flex',
    flexDirection: 'column',
    padding: '1.5rem',
    color: 'var(--text)'
  },
  header: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid var(--border)',
    paddingBottom: '1rem', marginBottom: '1.25rem'
  },
  iconClose: { color: 'var(--text-muted)', padding: '0.25rem' },
  loading: {
    padding: '2.5rem 1.5rem', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.75rem',
    borderRadius: 'var(--radius-sm)', border: '1px dashed var(--border)'
  },
  errorBox: {
    padding: '1rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)',
    display: 'flex', flexDirection: 'column', gap: '0.65rem'
  },
  errorUrl: {
    padding: '0.45rem 0.65rem', backgroundColor: 'var(--surface-subtle)', borderRadius: '6px',
    border: '1px solid var(--border)', wordBreak: 'break-all'
  },
  foundBar: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.6rem'
  },
  tab: {
    padding: '0.45rem 0.75rem', background: 'none', border: 'none', borderBottom: '2px solid transparent', color: 'var(--text-muted)',
    fontWeight: 500, fontSize: '13px', cursor: 'pointer', marginBottom: '-1px'
  },
  tabActive: { borderBottom: '2px solid var(--accent)', color: 'var(--text)' },
  code: {
    backgroundColor: 'var(--surface-subtle)', color: 'var(--text)', padding: '0.85rem', borderRadius: 'var(--radius-sm)', fontFamily: 'var(--font-mono)', fontSize: '12px',
    maxHeight: '400px', overflowY: 'auto', border: '1px solid var(--border)', lineHeight: '1.5', margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-all'
  }
};
