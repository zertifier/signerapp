// Views marked SOON in the sidebar (Josep, 2026-12-15: "em poses soon, i ho deixes buit, no click"):
// Service Offering, Data Spaces and each space's Adhesion and Governance. App never opens them,
// whatever link asks (the sidebar shows them disabled; How To's links into them are refused too).
export const isSoonView = (view) => view === 'service' || view === 'adhesion'
  || String(view).startsWith('empower-x-') || String(view).startsWith('regenag-x-');
