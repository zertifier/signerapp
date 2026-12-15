import { HardDrive } from 'lucide-react';

// Browser mode of the Data Spaces view (services/browserAdhesion.js): replaces the "Not live yet"
// dead state while the DataSpaceRegistry is not deployed (or the space is not open on it). Says
// plainly that nothing is on-chain, where the credentials are kept and how they travel.
export default function BrowserModeNotice({ why, spaceName, authorityName, authorityDomain, networkName = 'Gnosis' }) {
  return (
    <div
      role="note"
      data-browser-mode="true"
      className="max-lg:[&>svg]:shrink-0 max-lg:[overflow-wrap:anywhere]"
      style={{
        display: 'flex', alignItems: 'flex-start', gap: '0.65rem', padding: '0.85rem 1rem', borderRadius: '10px',
        background: 'rgba(6, 182, 212, 0.05)', border: '1px solid rgba(6, 182, 212, 0.25)',
        color: 'hsl(var(--color-text-secondary))', fontSize: '0.8rem', lineHeight: '1.5'
      }}
    >
      <HardDrive size={18} style={{ color: '#06b6d4', flexShrink: 0, marginTop: '0.1rem' }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
        <strong style={{ color: '#06b6d4' }}>{`Browser mode: ${spaceName} adhesion works in this browser, not on-chain`}</strong>
        <span>
          {`Until the registry is live on ${networkName} (${why}), adhesion requests and decisions are real signed credentials (vc+jwt) kept in this browser for this wallet. `}
          {`The participant signs the adhesion contract and sends its adhesion credential (.jwt) to the Governance Authority, ${authorityName} (credentials on ${authorityDomain}), `}
          which imports it, verifies it, approves or rejects it with its own certificate key, and sends the approval credential back for the participant to import.
        </span>
        <span style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-muted))' }}>
          No DAO token is minted and nothing is public on-chain in browser mode. The requests move on-chain once the DataSpaceRegistry is deployed.
        </span>
      </div>
    </div>
  );
}
