import React from 'react';
import { Shield } from 'lucide-react';
import ActorPanel from './ActorPanel';

// Josep's "Gaia-X Registration Notary Service" panel (b4290ec DidCredentialsView), with the real
// health badge and "Inspect did.json" (C9, C16). Presentational (P3a); props as in ActorPanel:
//   notaries, selectedNotary, onSelect(id), health, healthCheckedAt, healthCached,
//   isCheckingHealth, onCheckHealth(), onInspect(actor), children
export default function NotaryCard({ notaries = [], selectedNotary, onSelect, children, ...rest }) {
  return (
    <ActorPanel
      kind="notary"
      title="Gaia-X Registration Notary Service"
      icon={<Shield size={18} style={{ color: '#10b981' }} />}
      endpointLabel="Notary Endpoint"
      actors={notaries}
      selectedId={selectedNotary}
      onSelect={onSelect}
      {...rest}
    >
      {children}
    </ActorPanel>
  );
}
