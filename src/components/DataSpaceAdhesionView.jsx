import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  FileSignature, ShieldCheck, Clock, XCircle,
  Check, Copy, AlertCircle, FileCode, Award, Sparkles, Database,
  Users, Globe, Download, RefreshCw
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AGREEMENT_CHANGED, agreementText, fetchAndVerify, getAgreement } from '../services/agreements';
import { buildAdhesionVc, buildApprovalVc } from '../services/credentialSet';
import { fetchPublicText, resolveDidDocument } from '../services/api';
import { celebrate } from '../services/confetti';
import ContractNotConfigured from './common/ContractNotConfigured';
import ExplorerLink from './common/ExplorerLink';
import AdhesionActionBox from './dataspaces/AdhesionActionBox';
import GovernanceActions from './dataspaces/GovernanceActions';
import CredentialCheckBadge from './dataspaces/CredentialCheckBadge';
import {
  DATA_SPACE_LIST, PROPOSED_TYPE, approvalGate, checkKeyOf, checkRequest, latestRequestOf, makeKeyResolver,
  participantGate, registryAgreementMatches, rejectRequest, stripHex
} from './dataspaces/adhesionChecks';
import { linkTap, styles } from './dataspaces/styles';

// P8 (wave 2): Josep's Data Spaces view (b4290ec DataSpaceAdhesionView.jsx) restored in place and
// wired to the DataSpaceRegistry (§5.2, D14, D16, D17; §9.6 A1–A8):
// - his hero, pillars, two pilot spaces and roadmap (copy made truthful: status from the registry);
// - his Participant Portal and Zertifier Governance Portal, shown (no isPrototypeExpanded flag);
// - the agreement: EMPOWER-X = the published docx pinned in agreements.json, re-hashed in the browser
//   before signing; REGENAG-X = his inline text, "Not yet backed by a published agreement";
// - "Sign with my Gaia-X Identity and Request Access": his gx:DataSpaceAdhesionContract signed with
//   the certificate's key (createVcJwtWith), sent with requestAdhesion through the wallet (runTx);
// - requests, approvals, rejections and removals read from the registry events; every JWT verified
//   (adhesionChecks.jsx) and a failing one shown as "invalid credential (not counted)";
// - the Authority (space.authority) approves / rejects / removes from its wallet; the approval VC is
//   signed with the Authority's own certificate key (DID = space.authorityDid); a Safe authority gets
//   Safe Transaction Builder files instead (§9 A8).
// Removed: localStorage requests, his RSA proof, the hard-coded Zertifier DID and its
// seed-derived signing key, the "delete from list" of an undecided request (it is rejected instead).

const NAME_OF = Object.fromEntries(DATA_SPACE_LIST.map(s => [s.id, s.name]));

// What the agreement URL of the adhesion VC names: the published file, or for an unpublished
// agreement (REGENAG-X) this app, where its exact text is shown and hashed.
const agreementUrlOf = (entry) => entry?.url || import.meta.env.BASE_URL || '/signerapp/app/';

function downloadJson(fileName, value) {
  const blob = new Blob([`${JSON.stringify(value, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const messageOf = (err) => err?.message || String(err);

// His badge colours (Approved green, Rejected red, Pending amber) plus Removed (grey).
function statusLook(status) {
  const look = {
    Approved: ['rgba(16, 185, 129, 0.1)', '#34d399', 'rgba(16, 185, 129, 0.2)'],
    Rejected: ['rgba(239, 68, 68, 0.1)', '#f87171', 'rgba(239, 68, 68, 0.2)'],
    Removed: ['rgba(148, 163, 184, 0.1)', '#94a3b8', 'rgba(148, 163, 184, 0.25)']
  }[status] ?? ['rgba(251, 191, 36, 0.1)', '#fbbf24', 'rgba(251, 191, 36, 0.2)'];
  return { backgroundColor: look[0], color: look[1], border: `1px solid ${look[2]}` };
}

// gx:adhesionTermsHash of a request's adhesion credential (the event's decoded JWT).
// His Date column: the registry's request / decision time (getRequest createdAt / decidedAt, ms),
// shown only when it was read; the block and the transaction stay beside it.
const dateOf = (ms) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toLocaleString() : null);

const termsHashOf = (req) => String(req?.adhesionVC?.payload?.credentialSubject?.['gx:adhesionTermsHash'] ?? '');

export default function DataSpaceAdhesionView({ initialSpaceId, initialTab, setCurrentView }) {
  const app = useApp();
  const {
    adhesionRequests = [],
    adhesionSpaces = {},
    registryConfigured = false,
    submitAdhesionRequest,
    approveAdhesionRequest,
    rejectAdhesionRequest,
    removeAdhesionMember,
    isGovernanceAuthority,
    authorityIsSafe,
    approveAdhesionSafeBatch,
    rejectAdhesionSafeBatch,
    removeAdhesionMemberSafeBatch,
    didWeb,
    credentialLocation,
    x509Cert,
    activeSigningKey,
    signCredential,
    orgName,
    walletAddress,
    slices
  } = app;
  const chainId = slices?.chain?.chainId ?? 100;
  // The network the registry is read on (D31: Gnosis, or Chiado in a test deployment), from /config.
  const networkName = slices?.config?.chains?.[chainId]?.name || (chainId === 100 ? 'Gnosis' : `chain ${chainId}`);
  const chainLoading = Boolean(slices?.chain?.loading);
  const chainErrors = slices?.chain?.errors ?? {};
  const persist = slices?.persist;

  const [activeTab, setActiveTab] = useState(initialTab || 'participant'); // 'participant' or 'governance'
  const [selectedSpaceId, setSelectedSpaceId] = useState(initialSpaceId || 'empower-x');
  const [viewingRequest, setViewingRequest] = useState(null); // Request to inspect JSON-LD VC
  const [viewingVCType, setViewingVCType] = useState('adhesion'); // 'adhesion' or 'approval'
  const [copiedVC, setCopiedVC] = useState(false);

  // The sidebar sub-items (EMPOWER-X / REGENAG-X › Adhesion / Governance) set the space and the tab.
  const [shownFor, setShownFor] = useState({ initialTab, initialSpaceId });
  if (shownFor.initialTab !== initialTab || shownFor.initialSpaceId !== initialSpaceId) {
    setShownFor({ initialTab, initialSpaceId });
    if (initialTab) setActiveTab(initialTab);
    if (initialSpaceId) setSelectedSpaceId(initialSpaceId);
  }

  const [busy, setBusy] = useState(null); // 'sign' | '<id>:approve' | '<id>:reject' | '<id>:remove'
  const [consent, setConsent] = useState({}); // space -> ticked
  const [participantResult, setParticipantResult] = useState({ tx: null, error: null });
  const [governanceResult, setGovernanceResult] = useState({ tx: null, error: null, notice: null });
  const [safeSigner, setSafeSigner] = useState(false);

  // His adhesion credential per space, kept with the wallet's public data (F5: saveSection).
  const restoredKey = `${String(walletAddress || '').toLowerCase()}|${persist?.restoredAt ?? ''}`;
  const [signedAdhesions, setSignedAdhesions] = useState({});
  const [takenFor, setTakenFor] = useState(null);
  if (takenFor !== restoredKey) {
    // Another wallet (or a new restore): nothing of the previous wallet is kept or saved (F5 note).
    setTakenFor(restoredKey);
    setSignedAdhesions(persist?.restored?.adhesion ?? {});
    setConsent({});
    setParticipantResult({ tx: null, error: null });
    setGovernanceResult({ tx: null, error: null, notice: null });
    setSafeSigner(false);
  }

  // The agreement shown, re-hashed in the browser (D17): { status: 'ok'|'failed', error?, verifiedAt? }.
  const [agreementChecks, setAgreementChecks] = useState({});
  const [agreementRun, setAgreementRun] = useState(0);
  useEffect(() => {
    let live = true;
    fetchAndVerify(selectedSpaceId).then(
      (r) => { if (live) setAgreementChecks(prev => ({ ...prev, [selectedSpaceId]: { status: 'ok', verifiedAt: r.verifiedAt } })); },
      (err) => { if (live) setAgreementChecks(prev => ({ ...prev, [selectedSpaceId]: { status: 'failed', error: messageOf(err) || AGREEMENT_CHANGED } })); }
    );
    return () => { live = false; };
  }, [selectedSpaceId, agreementRun]);

  const displayedSpaces = initialSpaceId
    ? DATA_SPACE_LIST.filter(s => s.id === initialSpaceId)
    : DATA_SPACE_LIST;

  const selectedSpace = DATA_SPACE_LIST.find(s => s.id === selectedSpaceId);
  const agreement = useMemo(() => getAgreement(selectedSpaceId), [selectedSpaceId]);
  const agreementCheck = agreementChecks[selectedSpaceId] ?? { status: 'checking' };
  const chainSpace = adhesionSpaces?.[selectedSpaceId] ?? null;
  const spaceRequests = useMemo(
    () => (adhesionRequests || []).filter(r => r.spaceName === selectedSpaceId),
    [adhesionRequests, selectedSpaceId]
  );

  // Every request's adhesion and approval VC-JWTs, verified once per content (N-A4).
  const [requestChecks, setRequestChecks] = useState({});
  const [checkRun, setCheckRun] = useState(0);
  const startedChecks = useRef(new Set());
  const keyResolver = useRef(null);
  useEffect(() => {
    if (!keyResolver.current) keyResolver.current = makeKeyResolver({ resolveDidDocument, fetchText: fetchPublicText });
    // Pending requests first: they are the ones a decision waits for.
    const ordered = [...spaceRequests].sort((a, b) => Number(b.status === 'Pending') - Number(a.status === 'Pending'));
    for (const req of ordered) {
      const space = adhesionSpaces?.[req.spaceName];
      if (!space) continue; // the space is read with the requests; check once it is there
      const key = `${checkKeyOf(req)}|${stripHex(space.agreementSha256)}|${space.authorityDid || ''}`;
      if (startedChecks.current.has(key)) continue;
      startedChecks.current.add(key);
      checkRequest(req, { space, resolveKey: keyResolver.current }).then(result => {
        // Issuer files that could not be fetched are tried again with the next registry read or "Check again".
        if (result.adhesion.status === 'unverified' || result.approval.status === 'unverified') startedChecks.current.delete(key);
        setRequestChecks(prev => ({ ...prev, [key]: result }));
      });
    }
  }, [spaceRequests, adhesionSpaces, checkRun]);
  // "Check again": drop the results that could not be checked and run them again now.
  const recheck = () => {
    setRequestChecks(prev => Object.fromEntries(Object.entries(prev).filter(([, r]) => r.adhesion.status !== 'unverified' && r.approval.status !== 'unverified')));
    setCheckRun(n => n + 1);
  };
  const checkOf = (req) => {
    const space = adhesionSpaces?.[req?.spaceName];
    if (!req || !space) return undefined;
    return requestChecks[`${checkKeyOf(req)}|${stripHex(space.agreementSha256)}|${space.authorityDid || ''}`];
  };

  // Find if current participant has a request for the selected space (his latest one).
  const currentParticipantRequest = latestRequestOf(adhesionRequests, selectedSpaceId, walletAddress);
  const myRequests = useMemo(
    () => spaceRequests.filter(r => String(r.participantAddress || '').toLowerCase() === String(walletAddress || '').toLowerCase()),
    [spaceRequests, walletAddress]
  );

  const certLoaded = Boolean(x509Cert?.content);
  const hasSigner = Boolean(activeSigningKey);
  const gate = participantGate({
    walletAddress, registryConfigured, space: chainSpace, spaceName: selectedSpace?.name, agreement, agreementCheck,
    certLoaded, hasSigner, didWeb, activeRequest: currentParticipantRequest, consent: consent[selectedSpaceId]
  });

  const handleSignAdhesion = async () => {
    if (!gate.ready || busy) return;
    setBusy('sign');
    setParticipantResult({ tx: null, error: null });
    try {
      // Re-hash the agreement right before signing: what is signed is what is shown (D17).
      const entry = await fetchAndVerify(selectedSpaceId);
      if (!registryAgreementMatches(chainSpace, entry)) throw new Error(AGREEMENT_CHANGED);
      // The set's own folder (OD2): did:web:<domain>:.well-known:danube:<org>:<sub>, any <sub>.
      const payload = buildAdhesionVc({
        location: credentialLocation,
        space: selectedSpaceId,
        agreement: { url: agreementUrlOf(entry), sha256: entry.sha256, title: entry.title },
        form: { spaceName: selectedSpace.name, walletAddress, orgName },
        did: didWeb
      });
      const adhesionJwt = await signCredential(payload);
      const result = await submitAdhesionRequest(selectedSpaceId, { adhesionJwt, agreementSha256: entry.sha256 });
      // Kept only once the registry recorded it (receipt with AdhesionRequested): a cancelled or
      // reverted request leaves the JWT of the last recorded one in place.
      const next = { ...signedAdhesions, [selectedSpaceId]: adhesionJwt };
      setSignedAdhesions(next);
      persist?.saveSection?.('adhesion', next);
      setParticipantResult({ tx: { label: 'Adhesion request recorded on-chain', hash: result?.hash }, error: null });
      celebrate({ particleCount: 80, spread: 50, origin: { y: 0.8 } });
    } catch (err) {
      setParticipantResult({ tx: null, error: messageOf(err) });
    } finally {
      setBusy(null);
    }
  };

  // Governance: the connected wallet's role in the selected space.
  const isAuthority = Boolean(isGovernanceAuthority?.(selectedSpaceId));
  const safeAuthority = Boolean(authorityIsSafe?.(selectedSpaceId));
  const gateFor = (req) => approvalGate({
    space: adhesionSpaces?.[req.spaceName], isAuthority, authorityIsSafe: safeAuthority, safeSigner,
    didWeb, certLoaded, hasSigner, request: req, adhesionCheck: checkOf(req)?.adhesion
  });

  // The Authority's gx:DataSpaceGovernanceApproval of one decision, signed with its certificate key,
  // for the applicant DID of a verified adhesion credential only (approvalGate: applicantDid).
  const decisionJwt = async (req, decision, applicantDid) => {
    const space = adhesionSpaces?.[req.spaceName];
    if (!space?.authorityDid) return '';
    if (!applicantDid) throw new Error('The adhesion credential is not verified: the Authority does not co-sign a decision on it.');
    if (didWeb !== space.authorityDid) throw new Error(`The loaded certificate signs as ${didWeb || '(no DID)'}, not as the Authority ${space.authorityDid}.`);
    const payload = buildApprovalVc({
      authorityDid: space.authorityDid,
      space: req.spaceName,
      requestId: req.id,
      applicantDid,
      adhesionSha256: stripHex(req.adhesionSha256),
      decision,
      spaceDisplayName: NAME_OF[req.spaceName]
    });
    return signCredential(payload);
  };

  const runDecision = async (key, label, fn) => {
    if (busy) return;
    setBusy(key);
    setGovernanceResult({ tx: null, error: null, notice: null });
    try {
      const out = await fn();
      if (out?.safeFile) {
        setGovernanceResult({ tx: null, error: null, notice: `${label}: saved ${out.safeFile}. Load it in the Safe's Transaction Builder; the registry changes only once the Safe executes it.` });
      } else {
        setGovernanceResult({ tx: { label, hash: out?.hash }, error: null, notice: null });
      }
      return out;
    } catch (err) {
      setGovernanceResult({ tx: null, error: messageOf(err), notice: null });
      return null;
    } finally {
      setBusy(null);
    }
  };

  const handleApprove = (req) => runDecision(`${req.id}:approve`, `Request ${req.id} approved`, async () => {
    const decision = gateFor(req);
    if (!decision.canApprove) throw new Error(decision.reason || 'This request cannot be approved from here.');
    const approvalJwt = await decisionJwt(req, 'Approved', decision.applicantDid);
    if (decision.via === 'safe') {
      const safeFile = `safe-approve-${req.spaceName}-${req.id}.json`;
      downloadJson(safeFile, approveAdhesionSafeBatch(req.id, { approvalJwt }));
      return { safeFile };
    }
    const result = await approveAdhesionRequest(req.id, { approvalJwt });
    celebrate({ particleCount: 80, spread: 60 });
    return result;
  });

  // Co-signed only for a verified adhesion credential (gate.coSignReject); an invalid or unchecked
  // one names a DID the applicant merely claims, so its rejection carries no credential.
  const handleReject = (req, reason) => runDecision(`${req.id}:reject`, `Request ${req.id} rejected`, async () => {
    const out = await rejectRequest({
      request: req,
      gate: gateFor(req),
      reason,
      signRejection: (r, applicantDid) => decisionJwt(r, 'Rejected', applicantDid),
      sendReject: (id, why, opts) => rejectAdhesionRequest(id, why, opts),
      safeBatch: (id, why, opts) => rejectAdhesionSafeBatch(id, why, opts)
    });
    if (out?.safeBatch) {
      const safeFile = `safe-reject-${req.spaceName}-${req.id}.json`;
      downloadJson(safeFile, out.safeBatch);
      return { safeFile };
    }
    return out;
  });

  const handleRemove = (req, reason) => runDecision(`${req.id}:remove`, `${req.participantAddress} removed`, async () => {
    if (gateFor(req).via === 'safe') {
      const safeFile = `safe-remove-${req.spaceName}-${req.id}.json`;
      downloadJson(safeFile, removeAdhesionMemberSafeBatch(req.spaceName, req.participantAddress, reason));
      return { safeFile };
    }
    return removeAdhesionMember(req.spaceName, req.participantAddress, reason);
  });

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    setCopiedVC(true);
    setTimeout(() => setCopiedVC(false), 2000);
  };

  const handleOpenJsonViewer = (req, type) => {
    setViewingRequest(req);
    setViewingVCType(type);
  };

  const live = Boolean(registryConfigured && chainSpace?.configured && chainSpace?.enabled);
  const pendingCount = spaceRequests.filter(r => r.status === 'Pending').length;
  const viewingRecord = viewingRequest ? (viewingVCType === 'approval' ? viewingRequest.govApprovalVC : viewingRequest.adhesionVC) : null;
  const viewingCheck = viewingRequest ? checkOf(viewingRequest)?.[viewingVCType === 'approval' ? 'approval' : 'adhesion'] : undefined;


  return (
    <div style={styles.container}>
      {/* ================================================================= */}
      {/* HERO & QUÈ VOLEM FER (status pill from the registry)              */}
      {/* ================================================================= */}
      <div className="glass-panel max-md:!px-4 max-md:!py-5 max-md:!gap-6" style={{ padding: '2rem 2.25rem', borderRadius: '24px', border: '1px solid rgba(139, 92, 246, 0.3)', display: 'flex', flexDirection: 'column', gap: '1.75rem', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: '-50px', right: '-50px', width: '220px', height: '220px', background: 'radial-gradient(circle, rgba(139, 92, 246, 0.15) 0%, transparent 70%)', pointerEvents: 'none' }} />

        {/* Top status pill: live only when the registry and the space are configured on-chain */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
          <div className="max-md:max-w-full max-lg:!text-[0.75rem]" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', background: live ? 'rgba(16, 185, 129, 0.12)' : 'rgba(245, 158, 11, 0.12)', border: live ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(245, 158, 11, 0.3)', color: live ? '#059669' : '#d97706', padding: '0.35rem 0.85rem', borderRadius: '999px', fontSize: '0.74rem', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            <span className="max-lg:shrink-0" style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: live ? '#10b981' : '#f59e0b', boxShadow: live ? '0 0 8px #10b981' : '0 0 8px #f59e0b' }} />
            <span>
              {live
                ? `Live on ${networkName} · ${selectedSpace?.name} registry`
                : !registryConfigured
                  ? 'Not live yet · Registry contract not configured'
                  : chainSpace?.configured
                    ? `Not open yet · ${selectedSpace?.name} disabled on the registry`
                    : `Not open yet · ${selectedSpace?.name} not configured on the registry`}
            </span>
          </div>

          <span className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.74rem', fontWeight: '700', color: 'hsl(var(--color-text-muted))', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <Globe size={13} style={{ color: '#06b6d4' }} /> Gaia-X Loire Architecture v24.06+
          </span>
        </div>

        {/* Headline */}
        <div>
          <h1 className="max-md:!text-[1.5rem] max-md:break-words" style={{ fontSize: '2.1rem', fontWeight: '900', fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
            Data Spaces, Sovereign Adhesion & Decentralized Governance (DAO)
          </h1>
          <p className="max-md:!text-[0.92rem]" style={{ color: 'hsl(var(--color-text-secondary))', fontSize: '1rem', lineHeight: '1.55', marginTop: '0.5rem', maxWidth: '850px' }}>
            The federated framework for secure, sovereign industrial and agricultural data exchange. Below is the project vision, architectural goals, and how the end-to-end adhesion and governance system operates.
          </p>
        </div>

        {/* 4 Pillars: Key Project Goals */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <h2 style={{ fontSize: '1.05rem', fontWeight: '800', color: 'hsl(var(--color-text-primary))', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Sparkles size={18} style={{ color: '#8b5cf6' }} /> Key Architecture Goals
          </h2>

          <div className="max-md:!grid-cols-1" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '1rem', marginTop: '0.35rem' }}>
            {/* Pillar 1 */}
            <div style={{ padding: '1.25rem', borderRadius: '16px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <div className="max-lg:shrink-0" style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(2, 132, 199, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0284c7' }}>
                  <ShieldCheck size={18} />
                </div>
                <h3 style={{ fontSize: '0.92rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                  1. Prerequisites (Web3 + Clearing House)
                </h3>
              </div>
              <p style={{ fontSize: '0.8rem', lineHeight: '1.5', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                To join a data space, participants must possess an active <strong>Web3 identity</strong> and <strong>Verifiable Credentials validated by an accredited Gaia-X Digital Clearing House</strong> (EV SSL verification with OID <code>2.23.140.1.1</code> and issuance of the <code>gx:compliance</code> credential).
              </p>
            </div>

            {/* Pillar 2 */}
            <div style={{ padding: '1.25rem', borderRadius: '16px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <div className="max-lg:shrink-0" style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(59, 130, 246, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb' }}>
                  <FileSignature size={18} />
                </div>
                <h3 style={{ fontSize: '0.92rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                  2. Digital Framework Adhesion Contract
                </h3>
              </div>
              <p style={{ fontSize: '0.8rem', lineHeight: '1.5', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                Complete digitization of the master framework contract (compliant with UNE 0087:2025, GDPR, DGA, and the EU Data Act). Participants sign cryptographically with the private key of their EV SSL certificate (P-256 / P-384 / RSA), issuing the W3C credential <code>gx:DataSpaceAdhesionContract</code> without paper bureaucracy.
              </p>
            </div>

            {/* Pillar 3 */}
            <div style={{ padding: '1.25rem', borderRadius: '16px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <div className="max-lg:shrink-0" style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10b981' }}>
                  <Award size={18} />
                </div>
                <h3 style={{ fontSize: '0.92rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                  3. Manager Approval & DAO Token Minting
                </h3>
              </div>
              <p style={{ fontSize: '0.8rem', lineHeight: '1.5', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                The application is submitted to the <strong>Data Space Manager</strong> (Governing Authority / Zertifier SL), which holds initial governance (leadership model). The manager verifies compliance, co-signs the approval (<code>gx:DataSpaceGovernanceApproval</code>), and <strong>allocates DAO governance tokens to the new participant</strong>.
              </p>
              
              <div className="max-lg:!text-[0.75rem]" style={{
                marginTop: '0.35rem',
                padding: '0.65rem 0.8rem',
                borderRadius: '10px',
                background: 'rgba(245, 158, 11, 0.08)',
                border: '1px solid rgba(245, 158, 11, 0.25)',
                fontSize: '0.74rem',
                lineHeight: '1.45',
                color: 'hsl(var(--color-text-secondary))'
              }}>
                <strong style={{ color: '#d97706', display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.2rem' }}>
                  <AlertCircle size={13} />
                  Gaia-X Trust Framework Proposal:
                </strong>
                <span>
                  The <code>gx:DataSpaceGovernanceApproval</code> credential does not currently exist in the official Gaia-X specification, and we believe its incorporation should be formally discussed within Gaia-X working groups (or an equivalent standardized credential adopted). Crucially, this must always be a Verifiable Credential cryptographically signed by the entity responsible for managing the data space.
                </span>
              </div>
            </div>

            {/* Pillar 4 */}
            <div style={{ padding: '1.25rem', borderRadius: '16px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <div className="max-lg:shrink-0" style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(124, 58, 237, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#7c3aed' }}>
                  <Users size={18} />
                </div>
                <h3 style={{ fontSize: '0.92rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                  4. DAO Governance: Deciding New Admissions
                </h3>
              </div>
              <p style={{ fontSize: '0.8rem', lineHeight: '1.5', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                Once the space matures and when deemed appropriate, governance transitions fully to the <strong>DAO</strong>: existing <strong>DAO members</strong> (holding voting tokens) democratically vote on new participant admissions and rule updates via on-chain proposals.
              </p>
            </div>
          </div>
        </div>

        {/* The Two Pilot Data Spaces */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', borderTop: '1px solid var(--border-color)', paddingTop: '1.25rem' }}>
          <h2 style={{ fontSize: '1.05rem', fontWeight: '800', color: 'hsl(var(--color-text-primary))', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Database size={18} style={{ color: '#06b6d4' }} /> The Two Pilot Data Spaces
          </h2>

          <div className="max-md:!grid-cols-1" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1rem' }}>
            {/* EMPOWER-X */}
            <div style={{ padding: '1.25rem', borderRadius: '16px', background: 'rgba(59, 130, 246, 0.05)', border: '1px solid rgba(59, 130, 246, 0.25)', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <div className="max-md:flex-wrap max-md:gap-2" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="mono-display" style={{ fontWeight: '900', fontSize: '1rem', color: '#2563eb' }}>EMPOWER-X</span>
                <span className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.68rem', fontWeight: '800', padding: '2px 8px', borderRadius: '6px', background: 'rgba(59, 130, 246, 0.15)', color: '#2563eb' }}>ENERGY</span>
              </div>
              <p style={{ fontSize: '0.8rem', lineHeight: '1.5', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                Data space designed for energy efficiency, predictive machinery monitoring, resource optimization, and energy sovereignty.
              </p>
            </div>

            {/* REGENAG-X */}
            <div style={{ padding: '1.25rem', borderRadius: '16px', background: 'rgba(16, 185, 129, 0.05)', border: '1px solid rgba(16, 185, 129, 0.25)', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <div className="max-md:flex-wrap max-md:gap-2" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="mono-display" style={{ fontWeight: '900', fontSize: '1rem', color: '#10b981' }}>REGENAG-X</span>
                <span className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.68rem', fontWeight: '800', padding: '2px 8px', borderRadius: '6px', background: 'rgba(16, 185, 129, 0.15)', color: '#10b981' }}>REGENERATIVE AGRICULTURE</span>
              </div>
              <p style={{ fontSize: '0.8rem', lineHeight: '1.5', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                Agri-food data space for regenerative farming practices, carbon footprint certification, end-to-end crop traceability, and photovoltaic solar surplus optimization.
              </p>
            </div>
          </div>
        </div>

        {/* Roadmap */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', borderTop: '1px solid var(--border-color)', paddingTop: '1.25rem' }}>
          <h2 style={{ fontSize: '1.05rem', fontWeight: '800', color: 'hsl(var(--color-text-primary))', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Clock size={18} style={{ color: '#f59e0b' }} /> Implementation Roadmap
          </h2>

          <div className="max-md:!grid-cols-1" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem' }}>
            <div style={{ padding: '0.85rem 1rem', borderRadius: '12px', background: 'var(--bg-mono)', border: '1px solid var(--border-color)' }}>
              <div className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.72rem', fontWeight: '800', color: registryConfigured ? '#10b981' : '#f59e0b', textTransform: 'uppercase' }}>{registryConfigured ? 'Phase 1 · Available' : 'Phase 1 · Built, waiting for the registry'}</div>
              <div style={{ fontWeight: '700', fontSize: '0.82rem', marginTop: '0.2rem' }}>W3C Credentials & Identity</div>
              <p className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-muted))', margin: '0.2rem 0 0' }}>Digital adhesion contract signed with the certificate's key (P-256 / P-384 / RSA).</p>
            </div>

            <div style={{ padding: '0.85rem 1rem', borderRadius: '12px', background: 'var(--bg-mono)', border: '1px solid var(--border-color)' }}>
              <div className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.72rem', fontWeight: '800', color: registryConfigured ? '#10b981' : '#f59e0b', textTransform: 'uppercase' }}>{registryConfigured ? 'Phase 2 · Deployed' : 'Phase 2 · Built, not deployed yet'}</div>
              <div style={{ fontWeight: '700', fontSize: '0.82rem', marginTop: '0.2rem' }}>Smart Contracts on Gnosis Chain</div>
              <p className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-muted))', margin: '0.2rem 0 0' }}>Immutable on-chain registry and DAO voting contract with adhesion tokens.</p>
            </div>

            <div style={{ padding: '0.85rem 1rem', borderRadius: '12px', background: 'var(--bg-mono)', border: '1px solid var(--border-color)' }}>
              <div className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.72rem', fontWeight: '800', color: '#06b6d4', textTransform: 'uppercase' }}>Phase 3 · Planned</div>
              <div style={{ fontWeight: '700', fontSize: '0.82rem', marginTop: '0.2rem' }}>Federated EDC Connectors</div>
              <p className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-muted))', margin: '0.2rem 0 0' }}>Integration with Eclipse Dataspace Components and Gaia-X Digital Clearing House validation.</p>
            </div>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* ADHESION & GOVERNANCE PORTALS (his prototype section, now live)   */}
      {/* ================================================================= */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', animation: 'fadeIn 0.3s ease' }}>
          {/* Tabs */}
          <div className="max-md:!gap-1" style={styles.tabContainer}>
            <button
              onClick={() => {
                setActiveTab('participant');
                if (setCurrentView) setCurrentView(`${selectedSpaceId}-adhesion`);
              }}
              className="max-md:flex-1 max-md:justify-center max-md:text-center max-md:!px-2 max-lg:min-h-[44px] max-lg:[&>svg]:shrink-0"
              style={{
                ...styles.tabBtn,
                ...(activeTab === 'participant' ? styles.tabBtnActive : {})
              }}
            >
              <FileSignature size={16} />
              <span>Participant Portal</span>
            </button>
            <button
              onClick={() => {
                setActiveTab('governance');
                if (setCurrentView) setCurrentView(`${selectedSpaceId}-governance`);
              }}
              className="max-md:flex-1 max-md:justify-center max-md:text-center max-md:!px-2 max-lg:min-h-[44px] max-lg:[&>svg]:shrink-0"
              style={{
                ...styles.tabBtn,
                ...(activeTab === 'governance' ? styles.tabBtnActive : {})
              }}
            >
              <ShieldCheck size={16} />
              <span>Zertifier Governance Portal</span>
              {pendingCount > 0 && (
                <span className="max-lg:shrink-0 max-lg:!text-[0.75rem] max-lg:!w-[18px] max-lg:!h-[18px]" style={styles.badgeCount}>
                  {pendingCount}
                </span>
              )}
            </button>
          </div>

          {registryConfigured && chainLoading && (
            <div role="status" style={{ fontSize: '0.8rem', color: 'hsl(var(--color-text-muted))', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <Clock size={14} /> {`Reading the DataSpaceRegistry on ${networkName}…`}
            </div>
          )}
          {(chainErrors.adhesionRequests || chainErrors.adhesionSpaces || chainErrors.config) && (
            <div role="alert" className="max-lg:[&>svg]:shrink-0 max-md:break-words" style={styles.dangerBox}>
              <AlertCircle size={16} />
              <span>{`The registry could not be read: ${[chainErrors.config, chainErrors.adhesionSpaces, chainErrors.adhesionRequests].filter(Boolean).join('; ')}`}</span>
            </div>
          )}

      {/* Content */}
      {activeTab === 'participant' ? (
        <div style={styles.grid}>
          {/* Left Panel: Selector & Contract Document */}
          <div className="max-lg:!min-w-0" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', flex: 1, minWidth: '320px' }}>
            
            {/* Space of Data Selector */}
            <div className="glass-panel max-md:!p-4" style={styles.card}>
              <h3 style={styles.cardTitle}>1. Select the Data Space</h3>
              <div style={styles.selectorGrid}>
                {displayedSpaces.map(space => (
                  <button
                    key={space.id}
                    onClick={() => {
                      setSelectedSpaceId(space.id);
                      if (setCurrentView) setCurrentView(`${space.id}-${activeTab === 'participant' ? 'adhesion' : 'governance'}`);
                    }}
                    style={{
                      ...styles.spaceSelectorCard,
                      ...(selectedSpaceId === space.id ? styles.spaceSelectorCardActive : {})
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                      <span style={styles.spaceSelectorName}>{space.name}</span>
                      {selectedSpaceId === space.id && <div style={styles.dotIndicator} />}
                    </div>
                    <p style={styles.spaceSelectorDesc}>{space.description}</p>
                  </button>
                ))}
              </div>
            </div>

            {/* Contract terms viewer */}
            <div className="glass-panel max-md:!p-4" style={{ ...styles.card, flex: 1 }}>
              <div className="max-md:flex-wrap max-md:gap-2" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>
                <h3 style={{ ...styles.cardTitle, margin: 0 }}>2. Official Adhesion Contract</h3>
                <span className="max-lg:!text-[0.75rem]" style={styles.legalStamp}>{agreement?.published ? 'PUBLISHED AGREEMENT' : 'NOT PUBLISHED'}</span>
              </div>

              {agreement && !agreement.published && (
                <div role="note" className="max-lg:[&>svg]:shrink-0" style={{ ...styles.warningBox, marginBottom: '1rem' }}>
                  <AlertCircle size={18} />
                  <span>{agreement.notice || 'Not yet backed by a published agreement'}. The text below is the one you would sign; its SHA-256 covers it byte for byte.</span>
                </div>
              )}

              <div className="max-md:!p-3" style={styles.contractViewer}>
                {agreement?.published ? (
                  <div style={styles.contractText} data-agreement={selectedSpaceId}>
                    {agreement.paragraphs.map((text, i) => {
                      const kind = agreement.paragraphStyles?.[i] || 'body';
                      const heading = kind === 'title' || kind.startsWith('heading');
                      return (
                        <p key={i} style={{ margin: '0 0 0.55rem', fontWeight: heading ? '800' : 'normal', paddingLeft: kind === 'list' ? '1rem' : 0 }}>
                          {kind === 'list' ? `• ${text}` : text}
                        </p>
                      );
                    })}
                  </div>
                ) : (
                  <pre style={styles.contractText} data-agreement={selectedSpaceId}>{agreementText(agreement)}</pre>
                )}
              </div>

              {selectedSpace && agreement && (
                <div style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.02)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  padding: '0.75rem 1rem',
                  marginBottom: '1.25rem',
                  fontSize: '0.78rem'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.25rem' }}>
                    <span style={{ fontWeight: '700', color: 'var(--color-text-secondary)' }}>Contract Digital Fingerprint (SHA-256 Hash):</span>
                    <code className="max-lg:!text-[0.75rem]" style={{ color: '#06b6d4', fontFamily: 'var(--font-mono)', fontSize: '0.72rem', wordBreak: 'break-all' }}>
                      {agreement.sha256}
                    </code>
                  </div>
                  <span className="max-lg:!text-[0.75rem]" style={{ display: 'block', fontSize: '0.7rem', color: 'var(--color-text-muted)', lineHeight: '1.4' }}>
                    {agreement.published
                      ? <>* SHA-256 of the published agreement file (<a href={agreement.url} download className="max-lg:py-[13px] max-lg:[overflow-wrap:anywhere]" style={{ color: '#06b6d4' }}>{agreement.url.split('/').pop()}</a>), recomputed in your browser before you sign. </>
                      : '* SHA-256 of the exact text shown above (UTF-8), recomputed in your browser before you sign. '}
                    Your adhesion credential, signed with your certificate&apos;s key, carries this hash (gx:adhesionTermsHash) to certify your acceptance of this text; the registry refuses a request whose hash differs from the one it pins.
                  </span>
                  <div role="status" className="max-lg:!text-[0.75rem]" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.5rem', fontSize: '0.72rem', fontWeight: '700' }}>
                    {agreementCheck.status === 'ok' && <span style={{ color: '#10b981' }}>{`Checked in your browser at ${new Date(agreementCheck.verifiedAt).toLocaleTimeString()}: the hash matches.`}</span>}
                    {agreementCheck.status === 'checking' && <span style={{ color: 'hsl(var(--color-text-muted))' }}>Checking the agreement in your browser…</span>}
                    {agreementCheck.status === 'failed' && (
                      <>
                        <span className="max-lg:break-words max-lg:[overflow-wrap:anywhere]" style={{ color: '#ef4444' }}>{agreementCheck.error}</span>
                        <button onClick={() => setAgreementRun(n => n + 1)} className="max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0 max-lg:!text-[0.75rem]" style={styles.miniBtn}>
                          <RefreshCw size={11} />
                          <span>Check again</span>
                        </button>
                      </>
                    )}
                    {chainSpace?.configured && (
                      registryAgreementMatches(chainSpace, agreement)
                        ? <span style={{ color: '#10b981' }}>The registry pins the same hash.</span>
                        : <span className="max-lg:[overflow-wrap:anywhere]" style={{ color: '#ef4444' }}>{`The registry pins another hash (${stripHex(chainSpace.agreementSha256)}).`}</span>
                    )}
                  </div>
                </div>
              )}

              {/* Status and Action Box */}
              {registryConfigured ? (
                <AdhesionActionBox
                  gate={gate}
                  request={currentParticipantRequest}
                  check={checkOf(currentParticipantRequest)}
                  consent={consent[selectedSpaceId]}
                  onConsent={(on) => setConsent(prev => ({ ...prev, [selectedSpaceId]: on }))}
                  onSign={handleSignAdhesion}
                  busy={busy}
                  onView={handleOpenJsonViewer}
                  onRecheck={recheck}
                  networkName={networkName}
                  spaceName={selectedSpace?.name}
                  spaceMode={chainSpace?.mode}
                  chainId={chainId}
                  lastTx={participantResult.tx}
                  error={participantResult.error}
                />
              ) : (
                <ContractNotConfigured name="DataSpaceRegistry" chainId={chainId} />
              )}
            </div>

          </div>

          {/* Right Panel: Active/History adhesions */}
          <div className="max-lg:!w-full max-lg:!min-w-0" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', width: '380px', minWidth: '320px' }}>
            <div className="glass-panel max-md:!p-4" style={styles.card}>
              <h3 style={styles.cardTitle}>Your Adhesion Contracts</h3>
              <p style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', marginBottom: '1rem' }}>
                List of requests sent from this address.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {myRequests.length === 0 ? (
                  <div style={styles.emptyState}>
                    <Clock size={28} style={{ color: 'var(--color-text-muted)', marginBottom: '0.5rem' }} />
                    <span style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>You have not requested any adhesion in this space.</span>
                  </div>
                ) : (
                  myRequests
                    .map(req => (
                      <div key={req.id} style={styles.historyCard}>
                        <div className="max-md:gap-2" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <div className="max-md:min-w-0">
                            <span style={styles.historySpaceName}>{NAME_OF[req.spaceName] || req.spaceName}</span>
                            <span className="max-lg:!text-[0.75rem]" style={styles.historyTime}>{`Request #${req.id} · ${dateOf(req.createdAt) ? `${dateOf(req.createdAt)} · ` : ''}block ${req.requested?.blockNumber ?? '?'}`}</span>
                          </div>
                          <span className="max-lg:shrink-0 max-lg:!text-[0.75rem]" style={{
                            ...styles.statusBadge,
                            ...statusLook(req.status)
                          }}>
                            {req.status.toUpperCase()}
                          </span>
                        </div>
                        <div className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)', marginTop: '0.2rem' }}>
                          <strong>Contract Hash:</strong> <code className="max-lg:!text-[0.75rem]" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', color: '#06b6d4' }}>{termsHashOf(req).substring(0, 16)}...</code>
                        </div>
                        <div className="max-lg:relative max-lg:z-[1]" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                          <CredentialCheckBadge check={checkOf(req)?.adhesion} label="adhesion credential" onRetry={recheck} />
                          <CredentialCheckBadge check={checkOf(req)?.approval} label="approval credential" onRetry={recheck} />
                        </div>
                        {req.requested?.transactionHash && (
                          <div className={`max-lg:!text-[0.75rem] ${linkTap}`} style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)' }}>
                            Tx: <ExplorerLink chainId={chainId} tx={req.requested.transactionHash} />
                          </div>
                        )}
                        <div className="max-md:flex-wrap" style={{ display: 'flex', gap: '0.4rem', marginTop: '0.75rem' }}>
                          <button
                            onClick={() => handleOpenJsonViewer(req, 'adhesion')}
                            className="max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0 max-lg:!text-[0.75rem]"
                            style={styles.miniBtn}
                            title="View Contract VC"
                          >
                            <FileCode size={12} />
                            <span>View Contract VC</span>
                          </button>
                          {req.govApprovalVC && (
                            <button
                              onClick={() => handleOpenJsonViewer(req, 'approval')}
                              className="max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0 max-lg:!text-[0.75rem]"
                              style={{ ...styles.miniBtn, borderColor: 'rgba(6, 182, 212, 0.3)', color: '#06b6d4' }}
                              title="View Zertifier Approval VC"
                            >
                              <Award size={12} />
                              <span>View Approval VC</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Zertifier Governance Tab */
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {!registryConfigured ? (
            <ContractNotConfigured name="DataSpaceRegistry" chainId={chainId} />
          ) : (
          <div className="glass-panel max-md:!p-4" style={styles.card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>
              <div>
                <h3 style={{ ...styles.cardTitle, margin: 0 }}>Zertifier Data Space Governance</h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', marginTop: '0.2rem' }}>
                  {`Adhesion requests to ${selectedSpace?.name}, read from the DataSpaceRegistry on ${networkName}. Review the signed contracts and decide on-chain.`}
                </p>
              </div>
              <span style={{ fontSize: '0.75rem', fontWeight: '800', padding: '0.25rem 0.65rem', borderRadius: '4px', backgroundColor: 'rgba(139, 92, 246, 0.1)', color: 'hsl(var(--color-primary))', border: '1px solid rgba(139, 92, 246, 0.2)', wordBreak: 'break-all' }}>
                {!chainSpace?.configured
                  ? 'space not configured on the registry'
                  : chainSpace.mode === 'Dao'
                    ? 'Admission by DAO vote'
                    : chainSpace.authorityDid || 'no Authority DID configured'}
              </span>
            </div>

            {/* Governance rule of this space, from the registry */}
            <div className={linkTap} style={{
              background: 'rgba(6, 182, 212, 0.04)',
              border: '1px solid rgba(6, 182, 212, 0.15)',
              borderRadius: '8px',
              padding: '0.85rem 1rem',
              marginBottom: '1.25rem',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.65rem',
              fontSize: '0.8rem',
              lineHeight: '1.45',
              color: '#06b6d4'
            }}>
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                <strong style={{ fontWeight: '700', display: 'block', marginBottom: '0.2rem' }}>Zertifier Governance Rule:</strong>
                {!chainSpace?.configured ? (
                  <span>{`${selectedSpace?.name} is not configured on the registry yet: nobody can request, approve or reject.`}</span>
                ) : chainSpace.mode === 'Dao' ? (
                  <span>
                    Any participant can sign and send an adhesion contract. In this space new admissions are decided by the DAO members:
                    an Admission proposal on the DAO page approves or rejects each request, and the registry mints the DAO token on approval.
                    {' '}
                    {setCurrentView && (
                      <button onClick={() => setCurrentView('dao')} className="max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0 max-lg:!text-[0.75rem]" style={{ ...styles.miniBtn, display: 'inline-flex', marginLeft: '0.25rem' }}>
                        <Users size={11} />
                        <span>Open the DAO page</span>
                      </button>
                    )}
                  </span>
                ) : (
                  <span>
                    Any participant can sign and send an adhesion contract, but only the Governance Authority of this space (account{' '}
                    <ExplorerLink chainId={chainId} address={chainSpace.authority} />
                    {chainSpace.authorityDid ? <>{', accredited DID '}<strong className="max-lg:[overflow-wrap:anywhere]">{chainSpace.authorityDid}</strong></> : null}) can formally approve and co-sign
                    adhesion requests. {chainSpace.authorityDid
                      ? "Its approval credential is signed with the Authority's own certificate key; "
                      : ''}
                    the registry then mints the DAO token. Rejections and removals are public and permanent.
                  </span>
                )}
                {/* The registry only tells that the authority account has code (eth_getCode): a Safe, or
                    another smart account (an EIP-7702-delegated EOA too). The connected authority
                    itself decides from its wallet, so the toggle is for the Safe's other signers. */}
                {safeAuthority && !isAuthority && chainSpace?.mode !== 'Dao' && (
                  <label className="max-lg:!items-start" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'hsl(var(--color-text-secondary))', fontSize: '0.76rem', cursor: 'pointer' }}>
                    <input type="checkbox" checked={safeSigner} onChange={(e) => setSafeSigner(e.target.checked)} className="max-lg:shrink-0 max-lg:h-5 max-lg:w-5 max-lg:mt-0.5" />
                    <span>
                      The Authority is a contract account (a Safe or another smart account). If it is a Safe: I am a signer of the authority Safe:
                      prepare each decision as a Safe transaction file (Download Safe transaction) to load in the Safe&apos;s Transaction Builder.
                      Nothing is sent from this page.
                    </span>
                  </label>
                )}
              </div>
            </div>

            {governanceResult.tx?.hash && (
              <div role="status" className={`max-lg:[overflow-wrap:anywhere] ${linkTap}`} style={{ marginBottom: '1rem', fontSize: '0.78rem', color: '#10b981' }}>
                {governanceResult.tx.label}: <ExplorerLink chainId={chainId} tx={governanceResult.tx.hash} />
              </div>
            )}
            {governanceResult.notice && (
              <div role="status" className="max-lg:[&>svg]:shrink-0 max-lg:[overflow-wrap:anywhere]" style={{ marginBottom: '1rem', fontSize: '0.78rem', color: '#06b6d4', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <Download size={14} />
                <span>{governanceResult.notice}</span>
              </div>
            )}
            {governanceResult.error && (
              <div role="alert" className="max-lg:[&>svg]:shrink-0 max-lg:[overflow-wrap:anywhere]" style={{ ...styles.dangerBox, marginBottom: '1rem' }}>
                <XCircle size={16} />
                <span>{governanceResult.error}</span>
              </div>
            )}

            {/* Request Queue Table */}
            <div className="max-w-full" style={{ overflowX: 'auto' }}>
              {spaceRequests.length === 0 ? (
                <div className="max-md:!px-2 max-md:!py-8" style={{ ...styles.emptyState, padding: '4rem' }}>
                  <ShieldCheck size={36} style={{ color: 'var(--color-text-muted)', marginBottom: '0.75rem' }} />
                  <span style={{ fontSize: '0.9rem', color: 'var(--color-text-primary)', fontWeight: '700' }}>There are no adhesion requests in this space</span>
                  <p style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)', marginTop: '0.25rem' }}>
                    Adhesion requests sent by participants for this space will appear here.
                  </p>
                </div>
              ) : (
                <table className="max-lg:block" style={styles.table}>
                  <thead className="max-lg:sr-only">
                    <tr>
                      <th style={styles.th}>Participant (DID)</th>
                      <th style={styles.th}>Data Space</th>
                      <th style={styles.th}>{spaceRequests.some(r => dateOf(r.createdAt)) ? 'Date' : 'Block'}</th>
                      <th style={styles.th}>Status</th>
                      <th style={styles.th}>Approval Actions</th>
                    </tr>
                  </thead>
                  <tbody className="max-lg:block">
                    {spaceRequests.map((req) => (
                      <tr key={req.id} className="max-lg:block max-lg:py-3" style={styles.tr}>
                        <td className="max-lg:block max-lg:!px-0 max-lg:!py-1.5" style={styles.td}>
                          <div style={{ display: 'flex', flexDirection: 'column' }}>
                            <span className="max-lg:!max-w-full max-lg:!whitespace-normal max-lg:break-all" style={styles.tableDid} title={req.participantDid || ''}>{req.participantDid || '(no DID in the credential)'}</span>
                            <span className="max-lg:break-all max-lg:!text-[0.75rem]" style={styles.tableAddress}>{req.participantAddress}</span>
                          </div>
                        </td>
                        <td className="max-lg:block max-lg:!px-0 max-lg:!py-1.5" style={styles.td}>
                          <span style={styles.tableSpaceName}>{NAME_OF[req.spaceName] || req.spaceName}</span>
                          <span className="max-lg:!text-[0.75rem]" style={{ display: 'block', fontSize: '0.68rem', color: 'var(--color-text-muted)', fontFamily: 'var(--font-mono)', marginTop: '0.2rem' }} title="SHA-256 hash of the official adhesion contract text">
                            Contract Hash: {termsHashOf(req).substring(0, 16)}...
                          </span>
                        </td>
                        <td className="max-lg:block max-lg:!px-0 max-lg:!py-1.5" style={styles.td}>
                          {dateOf(req.createdAt) ? (
                            <>
                              <span style={styles.tableTime}>{dateOf(req.createdAt)}</span>
                              <span className="max-lg:!text-[0.75rem]" style={{ display: 'block', fontSize: '0.66rem', color: 'var(--color-text-muted)' }}>{`Block #${req.requested?.blockNumber ?? '?'}`}</span>
                            </>
                          ) : (
                            <span style={styles.tableTime}>{`#${req.requested?.blockNumber ?? '?'}`}</span>
                          )}
                          {req.requested?.transactionHash && (
                            <span className={`max-lg:!max-w-full max-lg:!text-[0.75rem] ${linkTap}`} style={{ display: 'block', fontSize: '0.66rem', maxWidth: '140px' }}>
                              <ExplorerLink chainId={chainId} tx={req.requested.transactionHash} />
                            </span>
                          )}
                        </td>
                        <td className="max-lg:block max-lg:!px-0 max-lg:!py-1.5" style={styles.td}>
                          <span className="max-lg:!text-[0.75rem]" style={{
                            ...styles.statusBadge,
                            ...statusLook(req.status)
                          }}>
                            {req.status}
                          </span>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginTop: '0.35rem' }}>
                            <CredentialCheckBadge check={checkOf(req)?.adhesion} label="adhesion" onRetry={recheck} />
                            <CredentialCheckBadge check={checkOf(req)?.approval} label="approval" onRetry={recheck} />
                            {req.status !== 'Pending' && dateOf(req.decidedAt) && <span className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.66rem', color: 'var(--color-text-muted)' }}>{`Decided ${dateOf(req.decidedAt)}`}</span>}
                            {req.reason && <span className="max-md:break-words max-lg:!text-[0.75rem]" style={{ fontSize: '0.66rem', color: 'var(--color-text-muted)' }}>{`Reason: ${req.reason}`}</span>}
                          </div>
                        </td>
                        <td className="max-lg:block max-lg:!px-0 max-lg:!py-1.5" style={styles.td}>
                          <GovernanceActions
                            request={req}
                            gate={gateFor(req)}
                            onView={handleOpenJsonViewer}
                            onApprove={handleApprove}
                            onReject={handleReject}
                            onRemove={handleRemove}
                            onRecheck={recheck}
                            networkName={networkName}
                            busy={busy}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
          )}
        </div>
      )}
      </div>

      {/* JSON-LD VC Modal Viewer Overlay */}
      {viewingRequest && (
        <div style={styles.modalOverlay} onClick={() => setViewingRequest(null)}>
          <div 
            className="glass-panel max-lg:!w-[calc(100vw-2rem)] max-lg:!max-h-[90dvh] max-lg:overflow-y-auto max-md:!p-4" 
            style={styles.modalContent} 
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="max-md:!items-start max-md:gap-2" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '1rem', marginBottom: '1rem' }}>
              <div className="max-md:min-w-0" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div className="max-lg:shrink-0" style={{
                  width: '36px', height: '36px', borderRadius: '50%',
                  background: viewingVCType === 'approval' ? 'rgba(6,182,212,0.1)' : 'rgba(139,92,246,0.1)',
                  border: viewingVCType === 'approval' ? '1px solid rgba(6,182,212,0.2)' : '1px solid rgba(139,92,246,0.2)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  {viewingVCType === 'approval' ? <Award size={18} style={{ color: '#06b6d4' }} /> : <FileCode size={18} style={{ color: 'hsl(var(--color-primary))' }} />}
                </div>
                <div className="max-md:min-w-0">
                  <h3 className="max-md:!text-[1.05rem]" style={{ fontSize: '1.2rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                    {viewingVCType === 'approval' ? 'Verifiable Credential of Approval' : 'Verifiable Credential of Adhesion'}
                  </h3>
                  <span className="max-md:break-all" style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', display: 'block' }}>
                    {`Issued by: ${viewingRecord?.payload?.issuer || '(no issuer)'}`}
                  </span>
                  <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.3rem' }}>
                    <span className="max-lg:!text-[0.75rem]" style={{ fontSize: '0.64rem', fontWeight: '800', padding: '0.12rem 0.45rem', borderRadius: '4px', color: '#d97706', background: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.25)' }}>
                      {PROPOSED_TYPE}
                    </span>
                    <CredentialCheckBadge check={viewingCheck} label={viewingVCType === 'approval' ? 'approval credential' : 'adhesion credential'} onRetry={recheck} />
                  </span>
                </div>
              </div>
              <button 
                onClick={() => setViewingRequest(null)}
                className="max-lg:shrink-0 max-lg:min-h-[40px] max-lg:min-w-[40px] max-md:justify-center"
                style={{ background: 'transparent', border: 'none', color: 'hsl(var(--color-text-muted))', cursor: 'pointer', padding: '0.25rem', display: 'flex', alignItems: 'center' }}
              >
                <XCircle size={18} />
              </button>
            </div>

            {/* Modal Body / Code viewer */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {(viewingCheck?.status === 'invalid' || viewingCheck?.status === 'unverified') && (
                <div role="alert" className="max-lg:[&>svg]:shrink-0 max-lg:[overflow-wrap:anywhere]" style={styles.dangerBox}>
                  <XCircle size={16} />
                  <span>{`Not counted${viewingCheck.status === 'unverified' ? ' (could not be checked)' : ''}: ${viewingCheck.error}`}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-secondary))', fontWeight: '600' }}>
                  W3C VERIFIABLE CREDENTIAL FORMAT (JSON-LD)
                </span>
                <div className="max-md:flex-wrap" style={{ display: 'flex', gap: '0.4rem' }}>
                  <button
                    onClick={() => copyToClipboard(JSON.stringify(viewingRecord?.payload ?? null, null, 2))}
                    className="btn-secondary max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0"
                    style={{ padding: '0.35rem 0.75rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                  >
                    {copiedVC ? <Check size={12} style={{ color: '#10b981' }} /> : <Copy size={12} />}
                    <span>{copiedVC ? 'Copied' : 'Copy JSON'}</span>
                  </button>
                  {viewingRecord?.jwt && (
                    <button
                      onClick={() => copyToClipboard(viewingRecord.jwt)}
                      className="btn-secondary max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0"
                      style={{ padding: '0.35rem 0.75rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                    >
                      <Copy size={12} />
                      <span>Copy VC-JWT</span>
                    </button>
                  )}
                </div>
              </div>

              <pre style={styles.codeBlock} className="mono-display max-w-full max-md:!max-h-[45dvh]">
                {JSON.stringify(viewingRecord?.payload ?? null, null, 2)}
              </pre>

              <div className={`max-lg:!text-[0.75rem] ${linkTap}`} style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', lineHeight: '1.45', wordBreak: 'break-all' }}>
                {viewingRecord?.header?.alg && <span style={{ display: 'block' }}>{`Signed ${viewingRecord.header.alg} with ${viewingRecord.header.kid}`}</span>}
                {viewingRecord?.sha256 && (
                  <span style={{ display: 'block' }}>
                    {`SHA-256 of the VC-JWT: ${viewingRecord.sha256} (${viewingRecord.sha256Matches === false ? 'does NOT match' : 'matches'} the hash stored on-chain)`}
                  </span>
                )}
                {(viewingVCType === 'approval' ? viewingRequest.decided : viewingRequest.requested)?.transactionHash && (
                  <span style={{ display: 'block' }}>
                    {'Emitted in transaction '}
                    <ExplorerLink chainId={chainId} tx={(viewingVCType === 'approval' ? viewingRequest.decided : viewingRequest.requested).transactionHash} />
                  </span>
                )}
              </div>
            </div>

            {/* Modal Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border-color)', paddingTop: '1rem', marginTop: '1.25rem' }}>
              <button
                type="button"
                className="btn-secondary max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0"
                onClick={() => setViewingRequest(null)}
                style={{ padding: '0.5rem 1.25rem', fontSize: '0.82rem' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

