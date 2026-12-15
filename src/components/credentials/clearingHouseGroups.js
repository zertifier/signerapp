// How the Clearing House selectors group and name the entries of endpoints.json clearingHouses
// (ClearingHouseCard, the service offering ComplianceModal, the compliance log modal). Two groups,
// never one mixed "v3 & v2" claim: the Gaia-X Danube v3 Compliance Dispatchers (recommended; each
// forwards to a Loire compliance engine, and the app accepts the answer only when that engine is
// accredited) and the GXDCH v2 (Loire) compliance engines.
import { LABELS, RELEASES, releaseLabelOf } from '../../services/danube.js';

export const DANUBE_GROUP_LABEL = 'Gaia-X Danube v3 · Compliance Dispatcher (recommended)';
export const LOIRE_GROUP_LABEL = LABELS.loire;

/** A Danube v3 Compliance Dispatcher entry (release danube-v3, kind dispatcher). */
export const isDanubeDispatcher = (ch) => ch?.release === RELEASES.DANUBE_V3 && ch?.kind === 'dispatcher';

/** [{ label, actors }] in this order: Danube v3 dispatchers, then GXDCH v2 (Loire); empty groups left out. */
export function clearingHouseGroups(clearingHouses = []) {
  const list = Array.isArray(clearingHouses) ? clearingHouses : [];
  return [
    { id: 'danube-v3', label: DANUBE_GROUP_LABEL, actors: list.filter(isDanubeDispatcher) },
    { id: 'loire-v2', label: LOIRE_GROUP_LABEL, actors: list.filter(ch => !isDanubeDispatcher(ch)) }
  ].filter(g => g.actors.length > 0);
}

/**
 * The text of one option: its name, and whether it is the default and whether it was tried. A
 * dispatcher was tried with a participant presentation only (endpoints.json 'tested', 2026-12-15),
 * so with { serviceOffering: true } (the service offering ComplianceModal) it says so instead of 'tested'.
 */
export function clearingHouseOptionLabel(ch, { serviceOffering = false } = {}) {
  if (!ch) return '';
  const notes = [];
  if (ch.default === true) notes.push('default');
  if (isDanubeDispatcher(ch)) notes.push(ch.engineDid ? (serviceOffering ? 'tested with participants only' : 'tested') : 'untested');
  return `${ch.name}${notes.length ? ` (${notes.join(', ')})` : ''}`;
}

/** The release of an entry as a badge: 'Danube v3 · Compliance Dispatcher' or 'GXDCH v2 (Loire)'. */
export const clearingHouseReleaseLabel = (ch) => releaseLabelOf(ch);

/**
 * One sentence on what the selected entry gives back, for the panel and the log modal: a dispatcher
 * forwards to a Loire compliance engine and returns that engine's credential unchanged (the app
 * rejects it unless the engine is accredited); a v2 engine signs its own, which
 * is GXDCH v2 (Loire) compliance, never Danube v3. With { serviceOffering: true } (the service
 * offering ComplianceModal) a dispatcher's note adds that only a participant presentation has been
 * through a dispatcher so far (endpoints.json 'tested', 2026-12-15).
 */
export function clearingHouseRouteNote(ch, { serviceOffering = false } = {}) {
  if (!ch) return '';
  if (isDanubeDispatcher(ch)) {
    const so = serviceOffering
      ? ' Untested for service offerings: only a participant presentation has been through a Compliance Dispatcher so far (2026-12-15).'
      : '';
    return `Danube v3: ${ch.name} forwards the presentation to a Loire compliance engine and returns that engine's credential unchanged, so the credential is signed by the engine, not by the dispatcher. ${dispatcherEngineNote(ch)} The app rejects a credential signed by an engine that is not accredited.${so}`;
  }
  return `${LABELS.loire}: ${ch.name} is a /v2 compliance engine that signs its own credential. What it issues is shown as ${LABELS.loireCompliance}, never as Danube v3.`;
}

/**
 * Which engine a dispatcher was seen forwarding to: for one tried on 2026-12-15 (engineDid), that
 * accredited engine; for the others, that it has not been tried yet (nothing is assumed about them).
 */
export function dispatcherEngineNote(ch) {
  return ch?.engineDid
    ? `Seen on 2026-12-15 forwarding to its accredited engine ${ch.engineDid}.`
    : 'Not tried yet: which engine it forwards to has not been seen.';
}
