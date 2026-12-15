import React from 'react';
import { Shield } from 'lucide-react';
import ActorPanel from './ActorPanel';

// Josep's "Registration notary" panel (b4290ec DidCredentialsView), with the real
// health badge and "Inspect did.json" (C9, C16). Presentational (P3a); props as in ActorPanel:
//   notaries, selectedNotary, onSelect(id), health, healthCheckedAt, healthCached,
//   isCheckingHealth, onCheckHealth(), onInspect(actor), children
export default function NotaryCard({ notaries = [], selectedNotary, onSelect, children, ...rest }) {
  return (
    <ActorPanel
      kind="notary"
      title="Registration notary"
      icon={<Shield size={18} style={{ color: 'var(--text-muted)' }} />}
      endpointLabel="Notary endpoint"
      actors={notaries}
      selectedId={selectedNotary}
      onSelect={onSelect}
      {...rest}
    >
      {children}
    </ActorPanel>
  );
}
