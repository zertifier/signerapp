import React, { useRef, useState } from 'react';
import { KeyRound, Upload, CheckCircle2, XCircle, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';

// Loads the certificate's private key for this tab. The key is checked against the certificate,
// kept only in memory (React state) and never stored, uploaded or derived from anything.
export default function SigningKeyCard() {
  const { x509Cert, signingKey, loadSigningKey, clearSigningKey } = useApp();
  const [pasted, setPasted] = useState('');
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  const load = (text) => {
    setError('');
    try {
      loadSigningKey(text);
    } catch (err) {
      setError(err.message);
    } finally {
      setPasted(''); // do not leave the key in the page
    }
  };

  const onFile = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (/\.(p12|pfx)$/i.test(file.name)) {
      setError('PKCS#12 files are not read here: export the key as an unencrypted PEM for this session and delete that copy afterwards.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => load(String(reader.result || ''));
    reader.onerror = () => setError('Could not read the file.');
    reader.readAsText(file);
  };

  return (
    <div className="glass-panel" style={styles.card}>
      <h2 style={styles.title}>
        <KeyRound size={20} style={{ color: 'hsl(var(--color-secondary))' }} />
        Signing key (the certificate&apos;s private key)
      </h2>
      <p style={styles.note}>
        Software key held in this browser tab only; it is not stored and is lost on reload.
        It must be the key of <strong>{x509Cert?.filename || 'the loaded certificate'}</strong>: any other key is refused.
        Unencrypted PEM only (PKCS#8 <code>PRIVATE KEY</code>, <code>EC PRIVATE KEY</code> or <code>RSA PRIVATE KEY</code>).
      </p>

      {signingKey ? (
        <div style={styles.ok}>
          <CheckCircle2 size={18} style={{ color: '#10b981', flexShrink: 0 }} />
          <span style={{ flex: 1 }}>
            {signingKey.alg} key loaded. It matches the certificate&apos;s public key.
          </span>
          <button type="button" className="btn-secondary" onClick={clearSigningKey} style={styles.smallBtn}>
            <Trash2 size={13} />
            <span>Forget key</span>
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <textarea
            className="form-input mono-display"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            placeholder="-----BEGIN PRIVATE KEY-----"
            spellCheck={false}
            autoComplete="off"
            rows={4}
            style={{ fontSize: '0.75rem', resize: 'vertical' }}
          />
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn-primary" disabled={!pasted.trim()} onClick={() => load(pasted)} style={styles.smallBtn}>
              <KeyRound size={13} />
              <span>Use pasted key</span>
            </button>
            <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()} style={styles.smallBtn}>
              <Upload size={13} />
              <span>Load key file (.pem, .key)</span>
            </button>
            <input ref={fileRef} type="file" accept=".pem,.key,.p12,.pfx" style={{ display: 'none' }} onChange={onFile} />
          </div>
        </div>
      )}

      {error && (
        <div style={styles.error}>
          <XCircle size={16} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}

const styles = {
  card: {
    padding: '1.5rem 1.75rem',
    width: '100%',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.85rem'
  },
  title: {
    fontSize: '1.05rem',
    fontWeight: '700',
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    margin: 0,
    paddingBottom: '0.75rem',
    borderBottom: '1px solid var(--border-color)'
  },
  note: {
    fontSize: '0.82rem',
    color: 'hsl(var(--color-text-secondary))',
    lineHeight: 1.5,
    margin: 0
  },
  ok: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    flexWrap: 'wrap',
    padding: '0.75rem 1rem',
    borderRadius: '10px',
    background: 'var(--bg-success-badge)',
    border: '1px solid var(--border-success-badge)',
    color: 'var(--color-success-text)',
    fontSize: '0.85rem',
    fontWeight: '600'
  },
  error: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.5rem',
    padding: '0.6rem 0.85rem',
    borderRadius: '8px',
    background: 'rgba(239, 68, 68, 0.08)',
    border: '1px solid rgba(239, 68, 68, 0.3)',
    color: '#dc2626',
    fontSize: '0.8rem',
    fontWeight: '600'
  },
  smallBtn: {
    padding: '0.4rem 0.85rem',
    fontSize: '0.78rem',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem'
  }
};
