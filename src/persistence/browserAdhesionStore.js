// Browser-mode adhesion requests of the Data Spaces view (src/services/browserAdhesion.js), kept in
// this browser per wallet: localStorage["signerapp_adhesion_browser_v1:<lowercase address>"] =
// { v: 1, entries: [{ source: 'own'|'imported', adhesionJwt, approvalJwt|null, reason|null }] }.
//
// Only signed credentials are stored (nothing private): the request id, space, participant,
// status and dates are read back from the JWTs themselves (requestFromStored), and the view
// verifies every one of them again (badges) before the Authority can decide on it. The participant's
// own signed adhesion is also handed to the persistence slice (saveSection('adhesion'), D16) so the
// Credentials page publishes it as adhesion-<space>.jwt with the set.
// forgetBrowserData() (persistence slice) removes these keys too.
import { useCallback, useMemo, useState } from 'react';
import { requestFromStored } from '../services/browserAdhesion.js';

export const BROWSER_ADHESION_PREFIX = 'signerapp_adhesion_browser_v1:';
const VERSION = 1;

function browserStorage() {
  try {
    const s = globalThis.localStorage;
    if (s && typeof s.getItem === 'function') return s;
  } catch {
    // storage disabled
  }
  return { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} };
}

const keyOf = (address) => `${BROWSER_ADHESION_PREFIX}${String(address || '').toLowerCase()}`;
const isJwtText = (v) => typeof v === 'string' && v.length > 0 && v.length <= 16 * 1024;

/** The stored entries of a wallet (malformed ones left out). */
export function readBrowserAdhesions(address, storage = browserStorage()) {
  if (!address) return [];
  try {
    const blob = JSON.parse(storage.getItem(keyOf(address)) || 'null');
    if (!blob || blob.v !== VERSION || !Array.isArray(blob.entries)) return [];
    return blob.entries
      .filter(e => e && isJwtText(e.adhesionJwt) && (e.approvalJwt == null || isJwtText(e.approvalJwt)))
      .map(e => ({
        source: e.source === 'own' ? 'own' : 'imported',
        adhesionJwt: e.adhesionJwt,
        approvalJwt: e.approvalJwt ?? null,
        reason: typeof e.reason === 'string' ? e.reason.slice(0, 500) : null
      }));
  } catch {
    return [];
  }
}

/** Writes a wallet's entries; returns an error message when the browser refuses, else null. */
export function writeBrowserAdhesions(address, entries, storage = browserStorage()) {
  if (!address) return 'No wallet: nothing is kept.';
  try {
    storage.setItem(keyOf(address), JSON.stringify({ v: VERSION, entries }));
    return null;
  } catch (err) {
    return `This browser did not keep the requests: ${err?.message || err}`;
  }
}

/** Removes one wallet's entries, or every wallet's (allWallets). */
export function removeBrowserAdhesions({ address, allWallets = false } = {}, storage = browserStorage()) {
  try {
    if (!allWallets && address) {
      storage.removeItem(keyOf(address));
      return;
    }
    const doomed = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith(BROWSER_ADHESION_PREFIX)) doomed.push(key);
    }
    for (const key of doomed) storage.removeItem(key);
  } catch {
    // storage disabled: nothing was kept
  }
}

/**
 * A writer of one wallet's list: write(update) applies update(entries) (addEntry / decideEntry /
 * withdrawEntry, which throw before anything changes) to the list as it is when write runs (the
 * last one it wrote, else the stored one), and writes the result. Returns { entries, error }.
 */
export function browserAdhesionWriter(address, storage = browserStorage()) {
  let latest = null;
  return (update) => {
    const current = latest ?? readBrowserAdhesions(address, storage);
    const entries = typeof update === 'function' ? update(current) : update;
    latest = entries;
    return { entries, error: writeBrowserAdhesions(address, entries, storage) };
  };
}

/**
 * The wallet's browser-mode requests: { entries, requests (view shape), save(update), error }.
 * save(update) goes through browserAdhesionWriter: the update is applied to the list as it is when
 * save runs, not as it was when the caller's handler was rendered, so an import that awaited the
 * network does not write back a list without the decision taken meanwhile. Returns the entries.
 */
export function useBrowserAdhesions(walletAddress) {
  const address = String(walletAddress || '').toLowerCase();
  const [state, setState] = useState(() => ({ address, entries: readBrowserAdhesions(address) }));
  const [error, setError] = useState(null);
  if (state.address !== address) {
    // Another wallet: its own list, nothing of the previous wallet is kept.
    setState({ address, entries: readBrowserAdhesions(address) });
    setError(null);
  }

  // Called from click handlers only: written at once, so a closed tab loses nothing.
  const write = useMemo(() => browserAdhesionWriter(address), [address]);
  const save = useCallback((update) => {
    const { entries, error: refused } = write(update);
    setError(refused);
    setState({ address, entries });
    return entries;
  }, [address, write]);

  const requests = useMemo(() => state.entries.map(requestFromStored).filter(Boolean), [state.entries]);
  return { entries: state.entries, requests, save, error };
}
