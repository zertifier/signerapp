import { Fuel, X, Construction } from 'lucide-react';

// @restore-stub P1: INT-A placeholder (wave 0). P1 restores Josep's modal from
// b4290ec:signerapp/src/components/GasRequestModal.jsx in place of this file (D21).
export default function GasRequestModal({ isOpen, onClose }) {
  if (!isOpen) return null;
  return (
    <div role="dialog" aria-modal="true" style={styles.backdrop}>
      <div className="glass-panel" style={styles.panel}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <Fuel size={22} style={{ color: '#0284c7' }} />
          <h2 style={{ fontSize: '1.2rem', fontWeight: '800', margin: 0, fontFamily: 'var(--font-display)', flex: 1 }}>
            Petició de Gas xDAI
          </h2>
          <button type="button" onClick={onClose} className="btn-secondary" aria-label="Close" style={{ padding: '0.3rem' }}>
            <X size={16} />
          </button>
        </div>
        <p style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
          <Construction size={16} style={{ color: '#d97706', flexShrink: 0 }} />
          This form is being restored. Nothing is sent from it yet.
        </p>
      </div>
    </div>
  );
}

const styles = {
  backdrop: {
    position: 'fixed', inset: 0, zIndex: 9999, backgroundColor: 'rgba(15, 23, 42, 0.45)',
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1.5rem'
  },
  panel: { maxWidth: '460px', width: '100%', display: 'flex', flexDirection: 'column', gap: '1rem', padding: '1.5rem' }
};
