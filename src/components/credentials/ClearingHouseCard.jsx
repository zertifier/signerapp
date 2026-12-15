import React from 'react';
import { Landmark } from 'lucide-react';
import ActorPanel from './ActorPanel';
import { clearingHouseGroups, clearingHouseOptionLabel, clearingHouseRouteNote } from './clearingHouseGroups';

// Josep's Clearing House panel (b4290ec DidCredentialsView), with the real health badge and
// "Inspect did.json" (C9, C16). His title claimed one "Danube Clearing House (v3 Dispatcher & v2
// GXDCH)" list; since 2026-12-15 the select has two groups, told apart honestly: the Gaia-X Danube
// v3 Compliance Dispatchers (recommended, the default first) and the GXDCH v2 (Loire) engines. The
// submit button and its notes are the caller's (`children`, P3b: it submits the published
// presentation unchanged, F1). Presentational (P3a); props as in ActorPanel:
//   clearingHouses, selectedCH, onSelect(id), health, healthCheckedAt, healthCached,
//   isCheckingHealth, onCheckHealth(), onInspect(actor), children
export default function ClearingHouseCard({ clearingHouses = [], selectedCH, onSelect, children, ...rest }) {
  return (
    <ActorPanel
      kind="ch"
      title="Gaia-X Clearing House"
      icon={<Landmark size={18} style={{ color: 'var(--text-muted)' }} />}
      endpointLabel="Compliance endpoint"
      actors={clearingHouses}
      groups={clearingHouseGroups(clearingHouses)}
      optionLabel={clearingHouseOptionLabel}
      note={clearingHouseRouteNote}
      selectedId={selectedCH}
      onSelect={onSelect}
      {...rest}
    >
      {children}
    </ActorPanel>
  );
}
