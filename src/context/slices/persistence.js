// Persistence slice (§3.2, §6.3, D25, I8, I11). Owner: F5.
//
// Public data per wallet in localStorage["signerapp_public_v2:<lowercase address>"], restored
// behind App.jsx's "Verifying Identity and restoring data" loader (`restoring`) and re-verified
// before use (src/persistence/publicStore.js). Nothing here signs (N-S3) or holds a key (I8): the
// saved state is read from the slices' public fields only.
//
// - Login (an address appears): the wallet's saved data is read and checked; what passes is put
//   back (certificate via gaiax.handleCertUpload, the signed set via gaiax.restoreCredentialSet
//   when the gaiax slice has it), what fails is listed in `dropped` and not written back.
// - While logged in: every change of the public state is saved, debounced 1 s, under this wallet's
//   key only (web3 variants of another wallet's did:pkh are not written; a Service Offering draft
//   holding private material is left out and named in `notice`).
// - Logout keeps the data (pending write flushed); the tab's state of that wallet is cleared so
//   the next wallet starts empty. forgetBrowserData() removes it.
//
// Returned shape:
//   { restoring: boolean, restoredAt: string|null, dropped: Array<{ name, reason }>,
//     notice: string|null, restored: { web3, so: { drafts, signed }, adhesion } | null,
//     adhesions: { [space]: jwt } | null (the adhesions now: as saved this session, else as restored),
//     saveSection(name: 'so'|'adhesion'|'web3', value): void,
//     forgetBrowserData({ allWallets }?): Promise<void> }
// `restored` holds the checked sections other slices own (P3b web3 variants, P9 offerings, P8
// adhesions) for them to take; they hand their current state back with saveSection().
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { resolveDidDocument } from '../../services/api';
import {
  createPublicStore,
  normalizeAddress,
  restorePublicData,
  snapshotFromState,
  carryFromRestore,
  restoreNotice,
  applyToGaiax
} from '../../persistence/publicStore';
import { removeBrowserAdhesions } from '../../persistence/browserAdhesionStore.js';

const SECTIONS = ['so', 'adhesion', 'web3'];
const NO_SECTIONS = Object.freeze({ so: null, adhesion: null, web3: null });
const IDLE = Object.freeze({
  restoredAt: null, dropped: Object.freeze([]), notice: null,
  restored: null, readyFor: null, carry: null
});

// One line about a write (null when everything was saved).
function saveNotice(r) {
  if (!r.ok) return r.error;
  const parts = [];
  if (r.omitted?.length) parts.push(`Not saved: ${r.omitted.join('; ')}, which hold private material; remove it from the draft to keep the draft.`);
  if (r.trimmed?.length) parts.push(`Saved without ${r.trimmed.join(', ')}: the browser keeps at most 512 KiB per wallet.`);
  return parts.join(' ') || null;
}

// session, gaiax and extras are the slices this one may use (§3.2).
export function usePersistenceSlice({ session, gaiax, extras } = {}) {
  const address = normalizeAddress(session?.walletAddress);
  const [status, setStatus] = useState(IDLE);
  const [sections, setSections] = useState(NO_SECTIONS);
  const [saveProblem, setSaveProblem] = useState(null);
  const [store] = useState(() => createPublicStore({ onResult: (r) => setSaveProblem(saveNotice(r)) }));

  const gaiaxRef = useRef(gaiax);
  useEffect(() => {
    gaiaxRef.current = gaiax;
  });
  const previousAddress = useRef(null);
  const forgottenFor = useRef(null);

  // Login, logout, switching wallets: restore and re-verify the wallet's saved data.
  useEffect(() => {
    const previous = previousAddress.current;
    previousAddress.current = address;
    if (previous && previous !== address) {
      store.flush();
      gaiaxRef.current?.clearCredentials?.();
    }
    forgottenFor.current = null;
    let cancelled = false;
    const restore = async () => {
      setSections(NO_SECTIONS);
      setSaveProblem(null);
      setStatus(IDLE);
      if (!address) return;
      const g = gaiaxRef.current || {};
      let result;
      try {
        result = await restorePublicData(store.read(address), {
          address, notaries: g.notaries, clearingHouses: g.clearingHouses, resolveDidDocument
        });
      } catch (err) {
        result = { data: null, held: null, dropped: [{ name: 'saved data', reason: err.message }], notChecked: [] };
      }
      if (cancelled) return;
      const dropped = [...result.dropped];
      const { setApplied } = applyToGaiax(gaiaxRef.current, result.data, dropped);
      const data = result.data;
      setStatus({
        restoredAt: new Date().toISOString(),
        dropped,
        notice: restoreNotice({ dropped, notChecked: result.notChecked }),
        restored: data ? { web3: data.web3, so: data.so, adhesion: data.adhesion } : null,
        readyFor: address,
        carry: carryFromRestore(result, { setApplied })
      });
    };
    restore();
    return () => {
      cancelled = true;
    };
  }, [address, store]);

  // Write the public state after every change (debounced), once this wallet's restore is done.
  const {
    x509Cert, certDomain, credentialSubpath, credentialSetInfo, credentialValidityMonths,
    legalPersonVC, issuerTermsVC, notaryVC, presentationVP, complianceVC
  } = gaiax || {};
  const web3Variants = extras?.web3Variants;
  const { carry, readyFor } = status;
  const snapshot = useMemo(() => snapshotFromState({
    gaiax: {
      x509Cert, certDomain, credentialSubpath, credentialSetInfo, credentialValidityMonths,
      legalPersonVC, issuerTermsVC, notaryVC, presentationVP, complianceVC
    },
    web3: web3Variants,
    sections,
    carry
  }), [x509Cert, certDomain, credentialSubpath, credentialSetInfo, credentialValidityMonths, legalPersonVC, issuerTermsVC,
    notaryVC, presentationVP, complianceVC, web3Variants, sections, carry]);

  useEffect(() => {
    if (!address || readyFor !== address || forgottenFor.current === address) return;
    store.scheduleSave(address, snapshot);
  }, [address, readyFor, snapshot, store]);

  // A pending write is not lost when the tab closes or the provider unmounts.
  useEffect(() => {
    const flush = () => store.flush();
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [store]);

  const saveSection = useCallback((name, value) => {
    if (!SECTIONS.includes(name)) throw new Error(`Unknown public data section: ${name}`);
    setSections(prev => ({ ...prev, [name]: value ?? null }));
  }, []);

  // Removes this wallet's saved public data (or every wallet's in this browser) and stops saving
  // until the next login. Private keys are never in it.
  const forgetBrowserData = useCallback(async ({ allWallets = false } = {}) => {
    store.cancel();
    if (allWallets || !address) store.removeAll();
    else store.remove(address);
    // The Data Spaces browser-mode requests (signed adhesions and decisions) of the same wallet(s).
    removeBrowserAdhesions({ address, allWallets: allWallets || !address });
    forgottenFor.current = address;
    setSections(NO_SECTIONS);
    setSaveProblem(null);
    setStatus(prev => ({ ...prev, dropped: [], notice: null, restored: null, carry: null }));
  }, [address, store]);

  const notice = [status.notice, saveProblem].filter(Boolean).join(' ') || null;
  // The wallet's signed adhesions now (P8 hands them back with saveSection('adhesion')), for the
  // Credentials page to publish as adhesion-<space>.jwt next to the set (D16).
  const adhesions = sections.adhesion ?? status.restored?.adhesion ?? null;
  // Restoring from the moment an address appears until its restore is done (no frame without the loader).
  const restoring = Boolean(address) && status.readyFor !== address;
  return useMemo(() => ({
    restoring,
    restoredAt: status.restoredAt,
    dropped: status.dropped,
    notice,
    restored: status.restored,
    adhesions,
    saveSection,
    forgetBrowserData
  }), [restoring, status.restoredAt, status.dropped, notice, status.restored, adhesions, saveSection, forgetBrowserData]);
}
