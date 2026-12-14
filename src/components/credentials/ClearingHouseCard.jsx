import React from 'react';
import { Landmark } from 'lucide-react';
import ActorPanel from './ActorPanel';

// Josep's "Select Danube Clearing House (v3 Dispatcher & v2 GXDCH)" panel (b4290ec
// DidCredentialsView), with the real health badge and "Inspect did.json" (C9, C16). The submit
// button and its notes are the caller's (`children`, P3b: it submits the published presentation
// unchanged, F1). Presentational (P3a); props as in ActorPanel:
//   clearingHouses, selectedCH, onSelect(id), health, healthCheckedAt, healthCached,
//   isCheckingHealth, onCheckHealth(), onInspect(actor), children
export default function ClearingHouseCard({ clearingHouses = [], selectedCH, onSelect, children, ...rest }) {
  return (
    <ActorPanel
      kind="ch"
      title="Select Danube Clearing House (v3 Dispatcher & v2 GXDCH)"
      icon={<Landmark size={18} style={{ color: '#06b6d4' }} />}
      endpointLabel="Compliance Endpoint"
      actors={clearingHouses}
      selectedId={selectedCH}
      onSelect={onSelect}
      {...rest}
    >
      {children}
    </ActorPanel>
  );
}
