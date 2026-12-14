import { Key, Construction } from 'lucide-react';

// @restore-stub P2: INT-A placeholder (wave 0). P2 restores Josep's view from
// b4290ec:signerapp/src/components/KeysView.jsx in place of this file.
export default function KeysView({ setCurrentView }) {
  void setCurrentView;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', paddingBottom: '3rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        <Key size={26} style={{ color: 'hsl(var(--color-primary))' }} />
        <h1 style={{ fontSize: '1.8rem', fontWeight: '800', fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', margin: 0 }}>
          Cryptographic Key Vault
        </h1>
      </div>
      <div className="glass-panel" role="status" style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', padding: '1rem 1.25rem' }}>
        <Construction size={18} style={{ color: '#d97706', flexShrink: 0 }} />
        <span style={{ fontSize: '0.88rem', color: 'hsl(var(--color-text-secondary))' }}>
          This page is being restored. Nothing on it works yet, and nothing is shown as real until it does.
        </span>
      </div>
    </div>
  );
}
