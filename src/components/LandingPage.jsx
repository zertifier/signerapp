import { Construction, ArrowRight } from 'lucide-react';

// @restore-stub P1: INT-A placeholder (wave 0). P1 restores Josep's landing page and its Connect
// Identity modal from b4290ec:signerapp/src/components/LandingPage.jsx in place of this file
// (D1, D2, D3).
//
// Props: connectWallet(kind), connectWithPasskey() as in b4, and onContinueWithoutWallet, which
// exists only while the wallet login is being restored so the credentials tools stay usable
// (flag J15 decides whether it survives).
export default function LandingPage({ connectWallet, connectWithPasskey, onContinueWithoutWallet }) {
  void connectWallet;
  void connectWithPasskey;
  return (
    <div className="login-screen" style={{ flexDirection: 'column', gap: '1.5rem', justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}>
      <div>
        <h2 className="text-5xl md:text-7xl font-black tracking-tight" style={{ margin: 0 }}>
          <span className="bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 bg-clip-text text-transparent">Signer</span>
          <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 bg-clip-text text-transparent">App</span>
        </h2>
        <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'hsl(var(--color-text-muted))' }}>by Zertifier</span>
      </div>
      <h1 style={{ fontSize: '1.5rem', fontWeight: 700, margin: 0 }}>
        Your Gateway to Sovereign Identity &amp; Data Spaces
      </h1>
      <div className="glass-panel" role="status" style={{ maxWidth: '560px', display: 'flex', gap: '0.75rem', alignItems: 'center', padding: '1rem 1.25rem', textAlign: 'left' }}>
        <Construction size={18} style={{ color: '#d97706', flexShrink: 0 }} />
        <span style={{ fontSize: '0.88rem', color: 'hsl(var(--color-text-secondary))' }}>
          The wallet login is being restored. Until it is, the certificate and credentials tools work without a wallet:
          they sign only with your certificate&apos;s own key.
        </span>
      </div>
      {onContinueWithoutWallet && (
        <button type="button" className="btn-primary" onClick={onContinueWithoutWallet} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
          Continue without a wallet <ArrowRight size={16} />
        </button>
      )}
    </div>
  );
}
