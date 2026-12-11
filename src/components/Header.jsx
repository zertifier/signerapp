import React from 'react';
import { KeyRound, ShieldCheck, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

// Shows which DID the app signs for and whether the certificate's private key is loaded.
export default function Header() {
  const { didWeb, signingKey, clearSigningKey, theme } = useApp();
  const isDark = theme === 'dark';
  const pill = {
    ...styles.pill,
    background: isDark ? 'rgba(255, 255, 255, 0.08)' : '#f1f3f5',
    borderColor: isDark ? 'rgba(255, 255, 255, 0.15)' : '#ced4da'
  };

  return (
    <header style={styles.header}>
      <div style={pill} title="The DID the credentials are signed for">
        <ShieldCheck size={15} style={{ color: 'hsl(var(--color-primary))' }} />
        <span className="mono-display" style={styles.text}>{didWeb || 'No certificate loaded'}</span>
      </div>

      <div
        style={{ ...pill, borderColor: signingKey ? 'rgba(16, 185, 129, 0.45)' : pill.borderColor }}
        title="Software key held in this browser tab only; it is not stored and is lost on reload."
      >
        <KeyRound size={15} style={{ color: signingKey ? '#10b981' : 'hsl(var(--color-text-muted))' }} />
        <span style={styles.text}>
          {signingKey ? `${signingKey.alg} signing key loaded (this tab only)` : 'No signing key loaded'}
        </span>
        {signingKey && (
          <button type="button" onClick={clearSigningKey} style={styles.forget} title="Forget the private key now">
            <X size={13} />
          </button>
        )}
      </div>
    </header>
  );
}

const styles = {
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '0.75rem',
    flexWrap: 'wrap',
    width: '100%',
    padding: '0.5rem 0',
    marginBottom: '2rem',
    borderBottom: '1px solid var(--border-color)',
    minHeight: '56px',
    boxSizing: 'border-box',
  },
  pill: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.5rem',
    padding: '0.4rem 0.9rem',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '12px',
    color: 'hsl(var(--color-text-primary))',
    fontSize: '0.8rem',
    fontWeight: '700',
    minWidth: 0,
  },
  text: {
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  forget: {
    display: 'inline-flex',
    alignItems: 'center',
    border: 'none',
    background: 'transparent',
    color: 'hsl(var(--color-text-muted))',
    cursor: 'pointer',
    padding: 0,
  },
};
