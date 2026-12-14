import { FileSignature, Construction } from 'lucide-react';

const SPACE_NAMES = { 'empower-x': 'EMPOWER-X', 'regenag-x': 'REGENAG-X' };
const TAB_NAMES = { participant: 'Adhesion', governance: 'Governance' };

// @restore-stub P8: INT-A placeholder (wave 0). P8 restores Josep's view from
// b4290ec:signerapp/src/components/DataSpaceAdhesionView.jsx in place of this file.
// Props as in b4: initialSpaceId ('empower-x' | 'regenag-x'), initialTab ('participant' | 'governance').
export default function DataSpaceAdhesionView({ initialSpaceId, initialTab, setCurrentView }) {
  void setCurrentView;
  const where = [SPACE_NAMES[initialSpaceId], TAB_NAMES[initialTab]].filter(Boolean).join(' · ');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', paddingBottom: '3rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        <FileSignature size={26} style={{ color: 'hsl(var(--color-primary))' }} />
        <h1 style={{ fontSize: '1.8rem', fontWeight: '800', fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', margin: 0 }}>
          Data Spaces, Sovereign Adhesion &amp; Decentralized Governance (DAO)
        </h1>
      </div>
      {where && <span className="mono-display" style={{ fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))' }}>{where}</span>}
      <div className="glass-panel" role="status" style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', padding: '1rem 1.25rem' }}>
        <Construction size={18} style={{ color: '#d97706', flexShrink: 0 }} />
        <span style={{ fontSize: '0.88rem', color: 'hsl(var(--color-text-secondary))' }}>
          This page is being restored. Nothing on it works yet, and nothing is shown as real until it does.
        </span>
      </div>
    </div>
  );
}
