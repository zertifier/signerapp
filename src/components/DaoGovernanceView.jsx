// Josep's DAO governance (b4290ec:signerapp/src/components/DaoGovernanceView.jsx), restored in
// place by P7 (docs/RESTORE-SPEC.md §7.3, §9.7 D1–D4). His layout, styles, tabs, modals and copy are
// kept; what changed is the mechanism behind them:
//  - proposals, votes, the vote ledger, results and balances come from the DataSpaceDao contract on
//    Gnosis (events decoded by the chain slice, read through /signerapp/api/rpc; I11), not localStorage;
//  - create, vote, transfer and execute are real transactions through runTx (TxConfirmModal, chain
//    re-check, success only after the receipt and the expected event; I9/I10);
//  - "Deploy DAO smart contract" opens the deployment steps (human step H4/H5): nothing is deployed
//    from the browser (D15);
//  - members are the data-space authorities and the members approved by the DataSpaceRegistry, not a
//    hard-coded creator/ENS name; with /config features.ens on, his "Member / ENS" column offers an
//    opt-in "Look up ENS name" (useApp().lookupEnsName: rpc chain 1, ENS Universal Resolver
//    reverse(bytes), D30); tokens are minted on approval and burned when a member leaves
//    its last data space (§5.3, J19), never by deployment;
//  - in spaces whose admission mode is DAO, Admission and Removal votes can be proposed and executed
//    (his HowTo Guide 4; D14, J8), one open vote per request / member;
//  - who may vote is decided as the contract decides it (J6): the balance at the proposal snapshot
//    (the block before ProposalCreated, read by the chain slice as proposal.snapshotBalance), not the
//    current balance; member balances are the chain slice's useApp().daoBalances (§4), the view reads
//    nothing itself;
//  - an applicant's DID comes from its own adhesion VC-JWT: the applicant is shown by address, the DID
//    is labelled as claimed, and beside it the credential is verified as the Data Spaces view does it
//    (did:web key, cert.pem, signature, claims against the chain; I10, N-A4). A credential that fails
//    is "invalid credential (not counted)". The DID never goes into an on-chain proposal title.
import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Users, Info, Award, Clock, AlertTriangle, Plus, CheckCircle, FileText, ShieldCheck, X, Send,
  Terminal, RefreshCw, UserPlus, UserMinus
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fetchPublicText, resolveDidDocument } from '../services/api';
import { checkKeyOf, makeKeyResolver, stripHex, verifyAdhesionJwt } from '../services/adhesionChecks.js';
import { celebrate as confetti } from '../services/confetti.js';
import ExplorerLink from './common/ExplorerLink.jsx';
import ChainGuard from './common/ChainGuard.jsx';
import CredentialCheckBadge from './dataspaces/CredentialCheckBadge.jsx';

const lower = (a) => (typeof a === 'string' ? a.toLowerCase() : '');
const short = (a, head = 8, tail = 6) => (a && a.length > head + tail ? `${a.substring(0, head)}...${a.substring(a.length - tail)}` : a || '');
const spaceLabel = (name) => String(name || '').toUpperCase();

// The DID of an applicant is taken from its own adhesion VC-JWT, decoded but not verified here.
const CLAIMED = 'claimed in the adhesion credential, not verified here';
// Where the adhesion credential is checked (claimBadge), the badge beside the DID says the result.
const CLAIMED_CHECKED = 'claimed in the adhesion credential; see the check beside it';
/** "0xabc… (claimed DID did:web:x, not verified)": the address leads, the DID is marked as a claim. */
const applicantOf = (r, addr = (a) => a) => (r.participantDid
  ? `${addr(r.participantAddress)} (claimed DID ${r.participantDid}, not verified)`
  : addr(r.participantAddress));

// Results of the applicant credential checks by request content and registry pin, kept for the
// session so a tab switch does not fetch the issuers' files again; "could not be checked" is not kept.
const claimResults = new Map();
const claimKeyOf = (request, space) => (request && space ? `${checkKeyOf(request)}|${stripHex(space.agreementSha256)}` : null);

/**
 * verifyAdhesionJwt for each request (its space from `spaces`), as the Data Spaces view checks it.
 * @returns {Promise<Record<string, {status: 'valid'|'invalid'|'unverified', did?, note?, error?}>>} by claimKeyOf
 */
async function checkClaims(requests, spaces, resolveKey) {
  const out = {};
  await Promise.all(requests.map(async (request) => {
    const space = spaces?.[request?.spaceName];
    const key = claimKeyOf(request, space);
    if (!key) return;
    let result = claimResults.get(key);
    if (!result) {
      try {
        const r = await verifyAdhesionJwt(request, { space, resolveKey });
        result = r.note ? { status: 'valid', did: r.did, note: r.note } : { status: 'valid', did: r.did };
      } catch (err) {
        result = { status: err?.unreachable ? 'unverified' : 'invalid', error: err?.message || String(err) };
      }
      if (result.status !== 'unverified') claimResults.set(key, result);
    }
    out[key] = result;
  }));
  return out;
}

/** A message for a failed transaction: a cancelled request is not an error. */
function txMessage(err) {
  if (err?.code === 'rejected') return 'Request cancelled: nothing was sent.';
  return err?.message || String(err);
}

function ProposalCard({ proposal, onVote, onExecute, userAddress, userTokens, balanceKnown, snapshotBalance, chainId, requests }) {
  const secondsLeft = () => Math.max(0, Math.round((proposal.endTime - Date.now()) / 1000));
  const [timeLeft, setTimeLeft] = useState(secondsLeft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (timeLeft <= 0) return;
    const timer = setInterval(() => {
      const nextTime = Math.max(0, Math.round((proposal.endTime - Date.now()) / 1000));
      setTimeLeft(nextTime);
      if (nextTime === 0) {
        clearInterval(timer);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [proposal.endTime, timeLeft]);

  const isExpired = timeLeft <= 0;
  const userKey = lower(userAddress);
  const hasVoted = Boolean(userKey) && proposal.votes[userKey] !== undefined;
  const userVoteOptionIdx = userKey ? proposal.votes[userKey] : undefined;

  const totalVotes = Object.keys(proposal.votes).length;

  // J6: vote() needs at least 1 token at the proposal snapshot (the block before ProposalCreated),
  // whatever the balance is now. Until the snapshot balance is read, the current balance is a guess.
  const snapshotKnown = typeof snapshotBalance === 'number';
  const snapshotBlock = proposal.created?.blockNumber ? Number(proposal.created.blockNumber) - 1 : null;
  const canVote = Boolean(userKey) && (snapshotKnown ? snapshotBalance >= 1 : (balanceKnown && userTokens > 0));
  const votingOpen = !isExpired && !hasVoted && Boolean(userKey);

  // Vote breakdown: the tally decoded from the Voted events (one vote per address).
  const voteCounts = proposal.options.map((_, idx) => {
    if (Array.isArray(proposal.tally)) return proposal.tally[idx] ?? 0;
    return Object.values(proposal.votes).filter(v => v === idx).length;
  });

  const formatTime = (secs) => {
    if (secs <= 0) return "Voting Closed";
    if (secs >= 3600) {
      const d = Math.floor(secs / 86400);
      const h = Math.floor((secs % 86400) / 3600);
      const m = Math.floor((secs % 3600) / 60);
      return `${d > 0 ? `${d}d ` : ''}${h}h ${m}m remaining`;
    }
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}m ${s}s remaining`;
  };

  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(txMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const isDecision = proposal.kind === 'Admission' || proposal.kind === 'Removal';
  const request = proposal.kind === 'Admission'
    ? (requests || []).find(r => Number(r.id) === Number(proposal.requestId)) : null;

  let executedText = null;
  if (proposal.executed) {
    if (proposal.kind === 'Admission') {
      if (proposal.approved) executedText = 'Executed: the request was approved and DAO tokens minted.';
      else if (totalVotes === 0) executedText = 'Executed with no votes: the request stays pending.';
      else executedText = 'Executed: the request was not approved.';
    } else if (proposal.kind === 'Removal') {
      executedText = proposal.approved
        ? `Executed: the member was removed from ${spaceLabel(proposal.removal?.spaceName) || 'the data space'}; their DAO tokens are burned only if they belong to no other data space.`
        : 'Executed: the member stays.';
    }
  }

  return (
    <div style={styles.proposalCard} className="card max-md:!p-4">
      <div className="max-md:!gap-2" style={styles.propHeader}>
        <div className="max-lg:min-w-0 max-lg:flex-1 max-lg:[overflow-wrap:anywhere]" style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
          <h4 className="max-lg:[overflow-wrap:anywhere]" style={styles.propTitle}>{proposal.title}</h4>
          <span style={styles.propCreator}>
            Proposed by: <span className="mono-id">{lower(proposal.creator) === userKey ? 'You' : proposal.creator}</span>
          </span>
          {proposal.created?.transactionHash && (
            <span style={styles.propCreator}>
              Proposal #{proposal.id} · tx <ExplorerLink chainId={chainId} tx={proposal.created.transactionHash} />
            </span>
          )}
          {proposal.kind === 'Admission' && (
            <span style={styles.propCreator}>
              Admission vote on adhesion request #{proposal.requestId}
              {request ? ` (${applicantOf(request)}) to ${spaceLabel(request.spaceName)}` : ''}
            </span>
          )}
          {proposal.kind === 'Removal' && proposal.removal && (
            <span style={styles.propCreator}>
              Removal vote: <span className="mono-id">{proposal.removal.member}</span> from {spaceLabel(proposal.removal.spaceName)}
            </span>
          )}
        </div>
        <span className={`pill ${isExpired ? '' : 'pill-ok'}`} style={{ alignSelf: 'flex-start', flexShrink: 0 }}>
          {isExpired ? 'Closed' : 'Active'}
        </span>
      </div>

      <div className="max-lg:[&>svg]:shrink-0" style={styles.timeSection}>
        <Clock size={14} style={{ color: 'var(--text-muted)' }} />
        <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)' }}>
          {formatTime(timeLeft)}
        </span>
      </div>

      <div style={styles.optionsList}>
        {proposal.options.map((option, idx) => {
          const voteCount = voteCounts[idx];
          const pct = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;
          const isUserVote = hasVoted && userVoteOptionIdx === idx;
          const showAction = votingOpen && canVote;

          return (
            <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', width: '100%' }}>
              {showAction ? (
                <button
                  onClick={() => run(() => onVote(proposal.id, idx))}
                  style={styles.voteBtn}
                  className="btn-secondary max-lg:min-h-[44px]"
                  disabled={busy}
                  aria-label={`Vote ${option}`}
                >
                  {option}
                </button>
              ) : (
                <div style={{
                  ...styles.resultsBarContainer,
                  border: isUserVote ? '1px solid var(--accent)' : '1px solid var(--border)',
                  background: 'var(--surface)'
                }}>
                  <div style={{
                    ...styles.resultsFill,
                    width: `${pct}%`,
                    background: isUserVote ? 'var(--accent-subtle)' : 'var(--surface-hover)'
                  }} />
                  <div className="max-md:gap-2 max-md:!px-3" style={styles.resultsLabelRow}>
                    <span style={{ fontWeight: isUserVote ? 600 : 400, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                      {option} {isUserVote && <CheckCircle size={12} style={{ color: 'var(--accent)' }} />}
                    </span>
                    <span className="max-md:shrink-0" style={{ fontWeight: '600', color: 'hsl(var(--color-text-secondary))' }}>
                      {voteCount} vote{voteCount !== 1 && 's'} ({pct}%)
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {votingOpen && canVote && (
        <span style={styles.inputHelp}>
          One vote per address that held at least 1 DAO Token when the proposal opened.
          {snapshotBalance === null && ' Your balance at that block could not be read; the contract checks it when you vote.'}
        </span>
      )}
      {votingOpen && !canVote && snapshotKnown && (
        <span style={styles.inputHelp}>
          You held no DAO Token when this proposal opened{snapshotBlock !== null ? ` (block ${snapshotBlock})` : ''}, so you cannot vote on it.
        </span>
      )}

      {isDecision && isExpired && !proposal.executed && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button
            onClick={() => run(() => onExecute(proposal.id))}
            className="btn-primary max-lg:min-h-[40px]"
            disabled={busy || !userKey}
            style={{ padding: '0.5rem 1rem', fontSize: '0.82rem' }}
          >
            {busy ? 'Executing...' : 'Execute Result'}
          </button>
          <span style={styles.inputHelp}>Voting has ended. Anyone may execute the result on-chain.</span>
        </div>
      )}

      {executedText && (
        <div className="max-lg:[&>svg]:shrink-0 max-lg:[overflow-wrap:anywhere]" style={styles.infoRow}>
          <CheckCircle size={14} className="text-ok" style={{ marginTop: '0.15rem', flexShrink: 0 }} />
          <span style={{ fontSize: '0.82rem', color: 'hsl(var(--color-text-secondary))' }}>
            {executedText}
            {proposal.executedAt?.transactionHash && <> · tx <ExplorerLink chainId={chainId} tx={proposal.executedAt.transactionHash} /></>}
          </span>
        </div>
      )}

      {error && (
        <div className="max-lg:[overflow-wrap:anywhere]" style={styles.warnBox} role="alert">
          <AlertTriangle size={15} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Ledger of votes */}
      {totalVotes > 0 && (
        <div style={styles.ledgerSection}>
          <span style={styles.ledgerTitle}>Votes Cast Ledger ({totalVotes})</span>
          <div style={styles.ledgerList}>
            {Object.entries(proposal.votes).map(([addr, optIdx]) => (
              <div key={addr} className="max-md:gap-2 max-md:items-center" style={styles.ledgerRow}>
                <span className="mono-id max-md:whitespace-nowrap" style={styles.ledgerAddr}>{addr.substring(0, 8)}...{addr.substring(addr.length - 6)}</span>
                <span className="max-md:text-right" style={styles.ledgerVote}>voted <strong>{proposal.options[optIdx]}</strong></span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

const DURATION_CHOICES = [
  ['30', '30 seconds (For quick testing)'],
  ['60', '1 minute'],
  ['120', '2 minutes'],
  ['300', '5 minutes'],
  ['600', '10 minutes']
];

export default function DaoGovernanceView({ initialTab = 'proposals' }) {
  const app = useApp();
  const {
    walletAddress,
    adhesionRequests = [],
    adhesionSpaces = {},
    daoTokenBalance,
    daoProposals = [],
    daoInfo,
    createDaoProposal,
    voteOnProposal,
    transferDaoTokens,
    executeDaoProposal,
    isGovernanceAuthority
  } = app;
  const chain = app.slices?.chain ?? {};
  const chainId = chain.chainId ?? 100;
  // His name, mapped by compat.js from the configured DataSpaceDao address of the chain slice.
  const daoContractAddress = app.daoContractAddress ?? null;
  const chainErrors = chain.errors ?? {};
  // D30: his "Member / ENS" column, only while /config enables the opt-in ENS lookup (off by default);
  // the lookup is useApp().lookupEnsName (compat.js → src/api/ens.js), the view reads nothing itself.
  const ensOn = Boolean(app.ensLookupAvailable) && typeof app.lookupEnsName === 'function';
  const [ensLabels, setEnsLabels] = useState({}); // lowercase address → { loading } | { name } | { error }

  const [showDeploySteps, setShowDeploySteps] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [activeTab, setActiveTab] = useState(initialTab); // 'proposals' or 'members'
  const [notice, setNotice] = useState(null); // { text, hash } after a confirmed transaction

  // Transfer state
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferRecipient, setTransferRecipient] = useState('custom');
  const [customRecipientAddress, setCustomRecipientAddress] = useState('');
  const [transferAmount, setTransferAmount] = useState('1');
  const [isTransferring, setIsTransferring] = useState(false);
  const [transferError, setTransferError] = useState('');

  // Proposal Form State
  const [newKind, setNewKind] = useState('Poll'); // 'Poll' (his) | 'Admission' | 'Removal' (DAO-mode spaces)
  const [newTarget, setNewTarget] = useState(''); // Admission: request id; Removal: '<space>|<member>'
  const [newTitle, setNewTitle] = useState('');
  const [newOptionsText, setNewOptionsText] = useState('Yes, No, Abstain');
  const [newDuration, setNewDuration] = useState('60'); // in seconds, or 'custom'
  const [customDuration, setCustomDuration] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createError, setCreateError] = useState('');

  const userAddress = walletAddress || '';
  const userKey = lower(userAddress);

  // "Look up ENS name": asked per member by the user; a name is kept only when it resolves back to
  // the same address (src/api/ens.js).
  const lookUpEns = async (address) => {
    const key = lower(address);
    if (!ensOn || ensLabels[key]?.loading) return;
    setEnsLabels((prev) => ({ ...prev, [key]: { loading: true } }));
    try {
      const name = await app.lookupEnsName(address);
      setEnsLabels((prev) => ({ ...prev, [key]: { name } }));
    } catch (err) {
      setEnsLabels((prev) => ({ ...prev, [key]: { error: err?.message || 'ENS lookup failed' } }));
    }
  };
  const ensLabelOf = (address) => (ensOn ? ensLabels[lower(address)]?.name || null : null);
  const ensCell = (address) => {
    if (!ensOn) return null;
    const entry = ensLabels[lower(address)];
    const muted = { fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))' };
    if (entry?.name) return <span style={{ fontWeight: '600', fontSize: '0.9rem' }}>{entry.name}</span>;
    if (entry?.loading) return <span style={muted}>Looking up ENS name…</span>;
    if (entry && entry.name === null) return <span style={muted}>No ENS name</span>;
    return (
      <span style={muted}>
        {entry?.error && `ENS lookup failed: ${entry.error} · `}
        <button
          type="button"
          onClick={() => lookUpEns(address)}
          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'hsl(var(--color-primary))', textDecoration: 'underline', fontSize: '0.75rem' }}
        >
          Look up ENS name
        </button>
      </span>
    );
  };
  // While the slice loads, or when a read failed, it substitutes empty values ([] / 0): not data (I10).
  const dataReady = !chain.loading && !chain.error;
  const balanceKnown = dataReady && !chainErrors.daoTokenBalance;
  const proposalsKnown = dataReady && !chainErrors.daoProposals;
  const userTokens = balanceKnown ? (Number(daoTokenBalance) || 0) : 0;
  const tokensLabel = (n) => `${n} Token${n !== 1 ? 's' : ''}`;
  const transfersEnabled = daoInfo?.transfersEnabled !== false;

  // Spaces as configured in the DataSpaceRegistry; authorities are his "Space Creator".
  const spaces = useMemo(
    () => Object.entries(adhesionSpaces || {}).filter(([, s]) => s?.configured).map(([name, s]) => ({ ...s, name: s.name || name })),
    [adhesionSpaces]
  );
  const daoSpaces = spaces.filter(s => s.mode === 'Dao');
  const daoSpaceNames = new Set(daoSpaces.map(s => lower(s.name)));
  const authorities = [...new Map(spaces.map(s => [lower(s.authority), s.authority])).values()];
  const isUserCreator = authorities.length === 0 || Boolean(isGovernanceAuthority?.());

  // Open decision votes (one per request / member, cleared on execute).
  const openAdmission = new Map();
  const openRemoval = new Map();
  for (const p of daoProposals) {
    if (p.executed) continue;
    if (p.kind === 'Admission' && p.requestId != null) openAdmission.set(Number(p.requestId), p.id);
    if (p.kind === 'Removal' && p.removal) openRemoval.set(`${lower(p.removal.spaceName)}|${lower(p.removal.member)}`, p.id);
  }
  const pendingDaoRequests = adhesionRequests.filter(r => r.status === 'Pending' && daoSpaceNames.has(lower(r.spaceName)));
  const removableDaoMembers = adhesionRequests.filter(r => r.status === 'Approved' && daoSpaceNames.has(lower(r.spaceName)) && r.participantAddress);

  // Compile member list: the space authorities, then every member the registry approved (or removed).
  const membersList = useMemo(() => {
    const list = [];
    const byAddress = new Map();
    // didRequest: the adhesion request whose credential claims the DID (verified beside it).
    const add = (address, did, role, space, request = null) => {
      if (!address) return;
      const key = lower(address);
      const known = byAddress.get(key);
      if (known) {
        if (space && !known.spaces.includes(space)) known.spaces.push(space);
        if (!known.did && did) {
          known.did = did;
          known.didClaimed = role === 'Participant Member';
          known.didRequest = known.didClaimed ? request : null;
        }
        return known;
      }
      const member = { address, did: did || '', didClaimed: false, didRequest: null, role, spaces: space ? [space] : [], approved: false, removed: false };
      member.didClaimed = Boolean(member.did) && role === 'Participant Member';
      member.didRequest = member.didClaimed ? request : null;
      byAddress.set(key, member);
      list.push(member);
      return member;
    };
    for (const s of Object.entries(adhesionSpaces || {}).filter(([, v]) => v?.configured).map(([name, v]) => ({ ...v, name: v.name || name }))) {
      add(s.authority, s.authorityDid, s.authorityIsContract ? 'Space Creator (Safe)' : 'Space Creator', spaceLabel(s.name));
    }
    for (const status of ['Approved', 'Removed']) {
      for (const req of adhesionRequests) {
        if (req.status === status && req.participantAddress) {
          const approved = status === 'Approved';
          const member = add(req.participantAddress, req.participantDid, 'Participant Member',
            approved ? spaceLabel(req.spaceName) : `${spaceLabel(req.spaceName)} (removed)`, req);
          if (approved) member.approved = true;
          else member.removed = true;
        }
      }
    }
    return list;
  }, [adhesionSpaces, adhesionRequests]);

  // Balances of the members: useApp().daoBalances ({ lowercase address: number }) from the chain
  // slice (§4). A member without an entry was not read: NOT READ, never 0 / burned (I10).
  const daoBalances = app.daoBalances ?? {};
  const balanceOfMember = (address) => {
    const key = lower(address);
    if (key && key === userKey) return balanceKnown ? userTokens : null;
    const n = daoBalances[key];
    return typeof n === 'number' && Number.isFinite(n) ? n : null;
  };

  // The adhesion VC-JWT behind each claimed applicant DID, verified once per request content and
  // registry pin, as the Data Spaces view does it (N-A4): the shown pending requests and members.
  const claimRequests = [
    ...pendingDaoRequests.filter(r => r.participantDid),
    ...membersList.map(m => m.didRequest).filter(Boolean)
  ];
  const [claimChecks, setClaimChecks] = useState({});
  const [claimRun, setClaimRun] = useState(0);
  const startedClaims = useRef(new Set());
  const keyResolver = useRef(null);
  const claimKeys = claimRequests.map(r => claimKeyOf(r, adhesionSpaces?.[r.spaceName])).filter(Boolean).join(',');
  useEffect(() => {
    if (!claimKeys) return undefined;
    if (!keyResolver.current) keyResolver.current = makeKeyResolver({ resolveDidDocument, fetchText: fetchPublicText });
    const todo = claimRequests.filter((r) => {
      const key = claimKeyOf(r, adhesionSpaces?.[r.spaceName]);
      if (!key || startedClaims.current.has(key)) return false;
      startedClaims.current.add(key);
      return true;
    });
    if (todo.length === 0) return undefined;
    checkClaims(todo, adhesionSpaces, keyResolver.current).then((results) => {
      // Issuer files that could not be fetched are tried again with the next read or "Check again".
      for (const [key, r] of Object.entries(results)) if (r.status === 'unverified') startedClaims.current.delete(key);
      setClaimChecks(prev => ({ ...prev, ...results }));
    });
    return undefined;
    // claimRequests / adhesionSpaces are summarised by claimKeys (request content and registry pin).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claimKeys, claimRun]);
  const recheckClaims = () => {
    setClaimChecks(prev => Object.fromEntries(Object.entries(prev).filter(([, r]) => r.status !== 'unverified')));
    setClaimRun(n => n + 1);
  };
  const claimBadge = (req) => {
    const key = req ? claimKeyOf(req, adhesionSpaces?.[req.spaceName]) : null;
    if (!key) return null;
    return <CredentialCheckBadge check={claimChecks[key] ?? claimResults.get(key)} label="adhesion credential" onRetry={recheckClaims} />;
  };

  const minFor = (kind) => {
    const poll = Number(daoInfo?.minDuration) || 10;
    if (kind === 'Poll') return poll;
    return Number(daoInfo?.minDecisionDuration) || poll;
  };
  const minDuration = minFor(newKind);
  const maxDuration = Number(daoInfo?.maxDuration) || 365 * 24 * 3600;

  // His default is '1 minute'. A choice below the kind's minimum moves to "Custom..." at the minimum;
  // a poll opened from a custom decision duration goes back to his '60'.
  const fitDuration = (kind) => {
    const min = minFor(kind);
    if (newDuration === 'custom') {
      if (kind === 'Poll' && min <= 60) {
        setNewDuration('60');
        setCustomDuration('');
      } else if (!(Number(customDuration) >= min)) {
        setCustomDuration(String(min));
      }
    } else if (Number(newDuration) < min) {
      setNewDuration('custom');
      setCustomDuration(String(min));
    }
  };

  const openCreateModal = (kind = 'Poll', target = '', title = '') => {
    setNewKind(kind);
    setNewTarget(target);
    setNewTitle(title);
    setCreateError('');
    fitDuration(kind);
    setShowCreateModal(true);
  };

  const changeKind = (kind) => {
    setNewKind(kind);
    setNewTarget('');
    fitDuration(kind);
  };

  const handleDeploy = () => {
    setShowDeploySteps(v => !v);
  };

  const handleCreateProposal = async (e) => {
    e.preventDefault();
    if (!balanceKnown) {
      alert("Your DAO Token balance could not be read. Refresh and try again.");
      return;
    }
    if (userTokens === 0) {
      alert("You need at least 1 DAO Token to create proposals.");
      return;
    }
    if (!newTitle.trim()) {
      alert("Enter a text for the proposal.");
      return;
    }
    const optionsArray = newOptionsText.split(',').map(o => o.trim()).filter(Boolean);
    if (newKind === 'Poll' && optionsArray.length < 2) {
      alert("Enter at least 2 options separated by commas.");
      return;
    }
    const durationSeconds = parseInt(newDuration === 'custom' ? customDuration : newDuration);
    if (isNaN(durationSeconds) || durationSeconds < minDuration) {
      alert(`The minimum voting period is ${minDuration} seconds.`);
      return;
    }
    if (durationSeconds > maxDuration) {
      alert(`The maximum voting period is ${maxDuration} seconds.`);
      return;
    }
    let target = null;
    if (newKind === 'Admission') {
      if (newTarget === '' || openAdmission.has(Number(newTarget))) {
        alert("Select an adhesion request without an open vote.");
        return;
      }
      target = Number(newTarget);
    } else if (newKind === 'Removal') {
      const [space, member] = newTarget.split('|');
      if (!space || !member || openRemoval.has(`${lower(space)}|${lower(member)}`)) {
        alert("Select a member without an open removal vote.");
        return;
      }
      target = { space, member };
    }

    setIsSubmitting(true);
    setCreateError('');
    try {
      const result = newKind === 'Poll'
        ? await createDaoProposal(newTitle, optionsArray, durationSeconds)
        : await createDaoProposal(newTitle, [], durationSeconds, newKind, target);
      setNewTitle('');
      setNewOptionsText('Yes, No, Abstain');
      setNewKind('Poll');
      setNewTarget('');
      setNewDuration('60');
      setCustomDuration('');
      setShowCreateModal(false);
      setNotice({ text: 'Proposal created on-chain.', hash: result?.hash ?? null });
      confetti({ particleCount: 50, spread: 50 });
    } catch (err) {
      setCreateError(txMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTransferTokens = async (e) => {
    e.preventDefault();
    const recipientAddr = transferRecipient === 'custom' ? customRecipientAddress.trim() : transferRecipient;

    if (!recipientAddr.startsWith('0x') || recipientAddr.length !== 42) {
      alert("Enter a valid Ethereum wallet address (0x...).");
      return;
    }

    const amountVal = parseInt(transferAmount);
    if (isNaN(amountVal) || amountVal <= 0) {
      alert("Enter a valid amount greater than 0.");
      return;
    }

    if (amountVal > userTokens) {
      alert("You do not have enough tokens.");
      return;
    }

    setIsTransferring(true);
    setTransferError('');
    try {
      const result = await transferDaoTokens(recipientAddr, amountVal);
      setCustomRecipientAddress('');
      setTransferRecipient('custom');
      setTransferAmount('1');
      setShowTransferModal(false);
      setNotice({ text: `${amountVal} DAO Token${amountVal !== 1 ? 's' : ''} sent to ${recipientAddr}.`, hash: result?.hash ?? null });
      confetti({ particleCount: 60, spread: 60 });
    } catch (err) {
      setTransferError(txMessage(err));
    } finally {
      setIsTransferring(false);
    }
  };

  const readErrors = [
    ...(chain.error ? [chain.error] : []),
    ...['config', 'daoInfo', 'daoProposals', 'daoTokenBalance', 'adhesionRequests', 'adhesionSpaces']
      .filter(k => chainErrors[k]).map(k => chainErrors[k])
  ];
  const proposalCount = proposalsKnown ? daoProposals.length : '…';

  return (
    <div style={styles.container}>
      {/* Title block */}
      <div style={styles.titleBlock}>
        <h1 className="page-title" style={{ margin: 0 }}>DAO governance</h1>
        <p className="page-intro" style={{ margin: 0 }}>
          Vote on data space decisions with your DAO tokens.
        </p>
      </div>

      {readErrors.length > 0 && (
        <div className="max-lg:[overflow-wrap:anywhere]" style={styles.warnBox} role="alert">
          <AlertTriangle size={15} style={{ flexShrink: 0 }} />
          <span>Could not read the DAO from chain {chainId}: {readErrors.join('; ')}</span>
        </div>
      )}

      {/* DAO Contract Deploy Info */}
      {!daoContractAddress ? (
        <div style={styles.deployPanel} className="card max-md:!p-4">
          <div className="max-lg:[&>svg]:shrink-0" style={styles.deployHeader}>
            <ShieldCheck size={18} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: '1px' }} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <h3 className="card-title" style={{ margin: 0 }}>DAO smart contract not active</h3>
              <p className="hint" style={{ margin: 0 }}>
                Not deployed for this data space (no DataSpaceDao address is configured on chain {chainId}, so nothing is read or written).
              </p>
            </div>
          </div>

          <details className="details">
            <summary>Details</summary>
            <p style={{ margin: '0.5rem 0 0', fontSize: '13px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>
              Once the DAO smart contract is deployed, the data space registry mints Governance Tokens to each member when their adhesion is approved (1 per approval with the default deployment), and burns all of them when the member leaves their last data space. Tokens represent voting power (1 address = 1 vote, holding at least 1 Token when a proposal opens).
            </p>
          </details>

          <div style={{ marginTop: '0.5rem', display: 'flex', justifyContent: 'flex-start' }}>
            {isUserCreator ? (
              <button
                onClick={handleDeploy}
                className="btn-primary max-lg:min-h-[44px] max-md:w-full max-md:justify-center"
              >
                Deploy DAO smart contract
              </button>
            ) : (
              <div className="status-info max-lg:[&>svg]:shrink-0 max-lg:[overflow-wrap:anywhere]">
                <Info size={15} style={{ flexShrink: 0 }} />
                <span>
                  Waiting for Space Creator (<strong className="mono-id">{authorities.map(a => short(a)).join(', ')}</strong>) to deploy the DAO smart contract.
                </span>
              </div>
            )}
          </div>

          {showDeploySteps && (
            <div style={styles.deployDetails}>
              <h4 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '0 0 0.75rem' }}>
                <Terminal size={16} style={{ color: 'var(--text-muted)' }} />
                Deployment steps
              </h4>
              <p style={{ fontSize: '0.82rem', color: 'hsl(var(--color-text-secondary))', lineHeight: 1.5, marginBottom: '0.75rem' }}>
                The DAO is not deployed from the browser. The operator deploys it with a hardware wallet, the governance Safe connects it to the data space registry, and its address is added to the server configuration:
              </p>
              <ol className="max-md:!pl-5" style={styles.stepsList}>
                <li>
                  Deploy DataSpaceRegistry, DataSpaceDao and the two Gaia-X registries (from <span className="mono-id">signerapp/contracts</span>):
                  <pre className="max-w-full" style={styles.codeBlock}>OWNER=&lt;Safe address&gt; forge script script/Deploy.s.sol --rpc-url gnosis --ledger --broadcast --verify</pre>
                </li>
                <li>
                  Build the Safe batch (setDao, configureSpace for EMPOWER-X and REGENAG-X) and execute it in the Safe&apos;s Transaction Builder:
                  <pre className="max-w-full" style={styles.codeBlock}>SAFE=0x… AUTHORITY=0x… AUTHORITY_DID=did:web:&lt;authority domain&gt;:.well-known:danube:&lt;org&gt;:&lt;folder&gt; node script/safe/fill-safe-batch.mjs</pre>
                </li>
                <li>
                  Put the addresses and the deploy block in <span className="mono-id">website/signerapp-api/config.d/chains.json</span> (or the server&apos;s override file), regenerate the relay allowlist, and redeploy:
                  <pre className="max-w-full" style={styles.codeBlock}>node contracts/script/gen-allowlist.mjs</pre>
                </li>
                <li>Reload this page: the DAO reads its proposals and balances from chain {chainId}.</li>
              </ol>
            </div>
          )}
        </div>
      ) : (
        <div style={styles.deployedPanel} className="card max-md:!px-4">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <div className="max-md:min-w-0 max-lg:[&>svg]:shrink-0" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <CheckCircle size={18} className="text-ok" style={{ flexShrink: 0 }} />
              <div className="max-md:min-w-0">
                <h3 className="card-title" style={{ margin: 0 }}>DAO smart contract active</h3>
                <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  Contract: <ExplorerLink chainId={chainId} address={daoContractAddress} />
                </span>
                {daoInfo?.symbol && (
                  <span style={{ display: 'block', fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))' }}>
                    {daoInfo.name} ({daoInfo.symbol}) · total supply {daoInfo.totalSupply}
                  </span>
                )}
              </div>
            </div>
            <div className="max-md:flex-wrap max-md:!gap-2" style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div className="max-lg:[&>svg]:shrink-0" style={styles.tokenStatus}>
                <Award size={15} style={{ color: 'var(--text-muted)' }} />
                <span style={{ fontSize: '13px', fontWeight: 500 }}>
                  Your Balance: {balanceKnown ? tokensLabel(userTokens) : 'not read'}
                </span>
              </div>
              {userTokens > 0 && (
                <button
                  onClick={() => { setTransferError(''); setShowTransferModal(true); }}
                  className="btn-secondary max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0"
                  disabled={!transfersEnabled}
                  title={transfersEnabled ? undefined : 'Token transfers are disabled by the DAO owner.'}
                  style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.5rem 1rem', fontSize: '0.82rem' }}
                >
                  <Send size={14} />
                  <span>Transfer</span>
                </button>
              )}
            </div>
          </div>
          {notice && (
            <div className="max-lg:[&>svg]:shrink-0 max-lg:[overflow-wrap:anywhere]" style={{ ...styles.infoRow, marginTop: '1rem' }} role="status">
              <CheckCircle size={14} className="text-ok" style={{ marginTop: '0.15rem', flexShrink: 0 }} />
              <span style={{ fontSize: '0.82rem', color: 'hsl(var(--color-text-secondary))' }}>
                {notice.text}{notice.hash && <> Transaction: <ExplorerLink chainId={chainId} tx={notice.hash} /></>}
              </span>
            </div>
          )}
        </div>
      )}

      {daoContractAddress && userAddress && <ChainGuard requiredChainId={chainId} />}

      {/* Tabs navigation */}
      {daoContractAddress && (
        <div className="max-md:!w-full max-md:!self-stretch max-md:box-border" style={styles.tabContainer}>
          <button
            onClick={() => setActiveTab('proposals')}
            className="max-md:flex-1 max-md:justify-center max-md:text-center max-md:!px-2 max-md:!gap-1.5 max-lg:min-h-[44px] max-lg:[&>svg]:shrink-0"
            style={{
              ...styles.tabButton,
              ...(activeTab === 'proposals' ? styles.activeTabButton : {})
            }}
          >
            <FileText size={16} />
            <span>Decisions & Proposals ({proposalCount})</span>
          </button>
          <button
            onClick={() => setActiveTab('members')}
            className="max-md:flex-1 max-md:justify-center max-md:text-center max-md:!px-2 max-md:!gap-1.5 max-lg:min-h-[44px] max-lg:[&>svg]:shrink-0"
            style={{
              ...styles.tabButton,
              ...(activeTab === 'members' ? styles.activeTabButton : {})
            }}
          >
            <Users size={16} />
            <span>Members & Ledgers ({membersList.length})</span>
          </button>
        </div>
      )}

      {/* Main DAO Actions Grid / Active Tab Content */}
      {daoContractAddress && (
        <div style={styles.daoContentWrapper}>
          {activeTab === 'members' && (
            <div style={styles.tabContentPanel} className="card max-md:!p-4 max-md:box-border">
              <h3 style={{ ...styles.sectionTitle, marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Users size={18} style={{ color: 'var(--text-muted)' }} />
                DAO Token Ledger & Members
              </h3>

              <div className="max-w-full" style={styles.tableWrapper}>
                <table className="max-md:block" style={styles.table}>
                  <thead className="max-md:sr-only">
                    <tr style={styles.thRow}>
                      <th style={styles.th}>{ensOn ? 'Member / ENS' : 'Member / DID'}</th>
                      <th style={styles.th}>Role</th>
                      <th style={styles.th}>Balance</th>
                      <th style={styles.th}>Status</th>
                      {daoSpaces.length > 0 && <th style={styles.th}>DAO Vote</th>}
                    </tr>
                  </thead>
                  <tbody className="max-md:block">
                    {membersList.length === 0 && (
                      <tr className="max-md:block" style={styles.tdRow}>
                        <td className="max-md:block max-md:!px-0" style={styles.td} colSpan={daoSpaces.length > 0 ? 5 : 4}>
                          <span style={{ fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))' }}>
                            No members yet: tokens are minted when the data space registry approves an adhesion request.
                          </span>
                        </td>
                      </tr>
                    )}
                    {membersList.map((member) => {
                      const tokenCount = balanceOfMember(member.address);
                      const isActive = tokenCount > 0;
                      const removable = removableDaoMembers.filter(r => lower(r.participantAddress) === lower(member.address));
                      const memberBadge = member.didClaimed && member.didRequest ? claimBadge(member.didRequest) : null;
                      const claimedNote = memberBadge ? CLAIMED_CHECKED : CLAIMED;
                      return (
                        <tr key={member.address} className="max-md:block max-md:py-3 max-md:border-0 max-md:border-b max-md:border-solid max-md:border-[var(--border-color)]" style={styles.tdRow}>
                          <td className="max-md:block max-md:!px-0 max-md:!py-1 max-md:!border-0" style={styles.td}>
                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                              {ensCell(member.address)}
                              {member.didClaimed ? (
                                <>
                                  <span className="mono-id max-md:self-start" style={{ fontWeight: 500, wordBreak: 'break-all' }}>
                                    {member.address}
                                  </span>
                                  <span style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', wordBreak: 'break-all' }} title={claimedNote}>
                                    Claimed DID: {member.did} ({claimedNote})
                                  </span>
                                  {memberBadge && <span style={{ marginTop: '0.2rem' }}>{memberBadge}</span>}
                                </>
                              ) : (
                                <>
                                  <span style={{ fontWeight: '600', fontSize: '0.9rem', wordBreak: 'break-all' }}>
                                    {member.did || member.address.substring(0, 10) + '...'}
                                  </span>
                                  <span className="mono-id max-md:break-all max-md:self-start" style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                                    {member.address}
                                  </span>
                                </>
                              )}
                            </div>
                          </td>
                          <td className="max-md:block max-md:!px-0 max-md:!py-1 max-md:!border-0" style={styles.td}>
                            <span style={{ fontSize: '0.8rem', color: 'hsl(var(--color-text-secondary))' }}>
                              {member.role}{member.spaces.length > 0 && ` · ${member.spaces.join(', ')}`}
                            </span>
                          </td>
                          <td className="max-md:block max-md:!px-0 max-md:!py-1 max-md:!border-0" style={{ ...styles.td, fontWeight: 600 }}>
                            {tokenCount === null ? '…' : `${tokenCount} DAO`}
                          </td>
                          <td className="max-md:block max-md:!px-0 max-md:!py-1 max-md:!border-0" style={styles.td}>
                            {tokenCount === null ? (
                              <span className="pill pill-warn">Not read</span>
                            ) : isActive ? (
                              <span className="pill pill-ok">Active</span>
                            ) : member.removed && !member.approved ? (
                              <span className="pill pill-err">Burned / removed</span>
                            ) : (
                              <span className="pill">No token</span>
                            )}
                          </td>
                          {daoSpaces.length > 0 && (
                            <td className="max-md:block max-md:!px-0 max-md:!py-1 max-md:!border-0" style={styles.td}>
                              {removable.map(r => {
                                const open = openRemoval.get(`${lower(r.spaceName)}|${lower(r.participantAddress)}`);
                                return open ? (
                                  <span key={r.id} style={styles.inputHelp}>Removal vote open (#{open}) · {spaceLabel(r.spaceName)}</span>
                                ) : (
                                  <button
                                    key={r.id}
                                    onClick={() => openCreateModal('Removal', `${r.spaceName}|${r.participantAddress}`,
                                      `Remove ${r.participantAddress} from ${spaceLabel(r.spaceName)}?`)}
                                    className="btn-secondary max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0"
                                    disabled={userTokens === 0}
                                    style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
                                  >
                                    <UserMinus size={14} /> Propose Removal ({spaceLabel(r.spaceName)})
                                  </button>
                                );
                              })}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'proposals' && (
            <div style={styles.tabContentPanel} className="card max-md:!p-4 max-md:box-border">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', gap: '0.75rem', flexWrap: 'wrap' }}>
                <h3 style={{ ...styles.sectionTitle, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <FileText size={18} style={{ color: 'var(--text-muted)' }} />
                  Governance Decisions ({proposalCount})
                </h3>

                <div className="max-md:flex-wrap" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  {chain.refresh && (

                    <button
                      onClick={() => chain.refresh()}
                      className="btn-secondary max-lg:min-h-[40px]"
                      title="Read the proposals again from the chain"
                      disabled={chain.loading}
                      style={{ padding: '0.5rem 0.75rem', fontSize: '0.85rem' }}
                    >
                      <RefreshCw size={16} />
                    </button>
                  )}
                  <button
                    onClick={() => {
                      if (userTokens === 0) {
                        alert(balanceKnown ? "You need at least 1 DAO Token to create proposals." : "Your DAO Token balance could not be read.");
                        return;
                      }
                      openCreateModal('Poll');
                    }}
                    className="btn-primary max-lg:min-h-[40px]"
                    disabled={userTokens === 0}
                    title={userTokens === 0
                      ? (balanceKnown ? 'You need at least 1 DAO Token to create proposals.' : 'Your DAO Token balance could not be read.')
                      : undefined}
                    style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}
                  >
                    <Plus size={16} /> New Proposal
                  </button>
                </div>
              </div>

              {balanceKnown && userTokens === 0 && (
                <p style={{ ...styles.inputHelp, marginTop: '-1rem', marginBottom: '1rem' }}>
                  You need at least 1 DAO Token to create proposals. You may still vote on proposals that opened while you held one.
                </p>
              )}

              {chain.loading && (
                <p style={{ ...styles.inputHelp, marginBottom: '1rem' }}>Reading proposals from chain {chainId}…</p>
              )}

              {pendingDaoRequests.length > 0 && (
                <div style={{ ...styles.deployDetails, marginBottom: '1.25rem' }}>
                  <span style={styles.ledgerTitle}>Adhesion requests awaiting a DAO vote ({pendingDaoRequests.length})</span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {pendingDaoRequests.map(r => {
                      const open = openAdmission.get(Number(r.id));
                      const badge = r.participantDid ? claimBadge(r) : null;
                      return (
                        <div key={r.id} style={{ ...styles.ledgerRow, alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                          <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]">
                            #{r.id} · {spaceLabel(r.spaceName)} · <span className="mono-id max-lg:break-all" style={styles.ledgerAddr}>{r.participantAddress}</span>
                            {r.participantDid && <> · <span title={badge ? CLAIMED_CHECKED : CLAIMED}>claimed DID {r.participantDid}{badge ? '' : ' (not verified here)'}</span> {badge}</>}
                          </span>
                          {open ? (
                            <span>Admission vote open (proposal #{open})</span>
                          ) : (
                            <button
                              onClick={() => openCreateModal('Admission', String(r.id),
                                `Admit request #${r.id} (${r.participantAddress}) to ${spaceLabel(r.spaceName)}?`)}
                              className="btn-secondary max-lg:min-h-[40px] max-lg:[&>svg]:shrink-0"
                              disabled={userTokens === 0}
                              style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
                            >
                              <UserPlus size={14} /> Propose Admission Vote
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div style={styles.proposalsList}>
                {daoProposals.length === 0 ? (
                  <div className="max-md:!px-2 max-md:!py-10" style={styles.noProposals}>
                    <Info size={32} style={{ color: 'hsl(var(--color-text-muted))', marginBottom: '0.75rem' }} />
                    <p style={{ color: 'hsl(var(--color-text-secondary))', fontSize: '0.9rem' }}>
                      {proposalsKnown
                        ? 'No proposals have been created yet. Be the first to submit a vote request!'
                        : chain.loading ? 'Reading…' : 'Proposals could not be read.'}
                    </p>
                  </div>
                ) : (
                  daoProposals.map(proposal => (
                    <ProposalCard
                      key={proposal.id}
                      proposal={proposal}
                      onVote={voteOnProposal}
                      onExecute={executeDaoProposal}
                      userAddress={userAddress}
                      userTokens={userTokens}
                      balanceKnown={balanceKnown}
                      snapshotBalance={proposal.snapshotBalance}
                      chainId={chainId}
                      requests={adhesionRequests}
                    />
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create Proposal Modal */}
      {showCreateModal && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContent} className="card max-lg:!w-[calc(100vw-2rem)] max-lg:!max-h-[90dvh] max-md:!p-5 max-md:!gap-4 max-md:box-border">
            <div style={styles.modalHeader}>
              <h3 className="max-md:!text-[1.1rem]" style={styles.modalTitle}>Create Voting Proposal</h3>
              <button onClick={() => setShowCreateModal(false)} className="shrink-0 max-lg:min-h-[40px] max-lg:min-w-[40px]" style={styles.modalCloseBtn}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateProposal} style={styles.form}>
              <ChainGuard requiredChainId={chainId} />
              {daoSpaces.length > 0 && (
                <div style={styles.formGroup}>
                  <label style={styles.label}>Proposal Type</label>
                  <select value={newKind} onChange={(e) => changeKind(e.target.value)} className="max-md:min-w-0 max-md:max-w-full max-lg:min-h-[44px] max-md:!text-[16px]" style={styles.select}>
                    <option value="Poll">Poll (free options)</option>
                    <option value="Admission">Admission of an adhesion request (DAO-mode spaces)</option>
                    <option value="Removal">Removal of a member (DAO-mode spaces)</option>
                  </select>
                </div>
              )}

              {newKind === 'Admission' && (
                <div style={styles.formGroup}>
                  <label style={styles.label}>Adhesion Request</label>
                  <select value={newTarget} onChange={(e) => setNewTarget(e.target.value)} className="max-md:min-w-0 max-md:max-w-full max-lg:min-h-[44px] max-md:!text-[16px]" style={styles.select} required>
                    <option value="">Select a pending request...</option>
                    {pendingDaoRequests.filter(r => !openAdmission.has(Number(r.id))).map(r => (
                      <option key={r.id} value={String(r.id)}>
                        #{r.id} · {spaceLabel(r.spaceName)} · {applicantOf(r)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {newKind === 'Removal' && (
                <div style={styles.formGroup}>
                  <label style={styles.label}>Member to Remove</label>
                  <select value={newTarget} onChange={(e) => setNewTarget(e.target.value)} className="max-md:min-w-0 max-md:max-w-full max-lg:min-h-[44px] max-md:!text-[16px]" style={styles.select} required>
                    <option value="">Select a member...</option>
                    {removableDaoMembers
                      .filter(r => !openRemoval.has(`${lower(r.spaceName)}|${lower(r.participantAddress)}`))
                      .map(r => (
                        <option key={r.id} value={`${r.spaceName}|${r.participantAddress}`}>
                          {spaceLabel(r.spaceName)} · {applicantOf(r)}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div style={styles.formGroup}>
                <label style={styles.label}>Proposal Question / Text</label>
                <textarea
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Should we register the new data processing algorithm into REGENAG-X?"
                  style={styles.textarea}
                  required
                />
              </div>

              <div style={styles.formGroup}>
                <label style={styles.label}>Options (comma separated)</label>
                {newKind === 'Poll' ? (
                  <>
                    <input
                      type="text"
                      value={newOptionsText}
                      onChange={(e) => setNewOptionsText(e.target.value)}
                      placeholder="Yes, No, Abstain"
                      style={styles.input}
                      required
                    />
                    <span style={styles.inputHelp}>Separate each option with a comma. Ex: &quot;Yes, No, Postpone&quot;</span>
                  </>
                ) : (
                  <>
                    <input type="text" value={newKind === 'Admission' ? 'Approve, Reject' : 'Remove, Keep'} readOnly style={styles.input} />
                    <span style={styles.inputHelp}>Fixed by the contract. The first option wins with more votes than the second; the result is executed on-chain after the vote ends.</span>
                  </>
                )}
              </div>

              <div style={styles.formGroup}>
                <label style={styles.label}>Voting Duration (in seconds)</label>
                <select
                  value={newDuration}
                  onChange={(e) => {
                    setNewDuration(e.target.value);
                    if (e.target.value === 'custom' && !customDuration) setCustomDuration(String(minDuration));
                  }}
                  className="max-md:min-w-0 max-md:max-w-full max-lg:min-h-[44px] max-md:!text-[16px]" style={styles.select}
                >
                  {DURATION_CHOICES.map(([value, label]) => (
                    <option key={value} value={value} disabled={Number(value) < minDuration}>{label}</option>
                  ))}
                  <option value="custom">Custom...</option>
                </select>
                {newDuration === 'custom' && (
                  <input
                    type="number"
                    min={minDuration}
                    max={maxDuration}
                    value={customDuration}
                    onChange={(e) => setCustomDuration(e.target.value)}
                    style={styles.input}
                    aria-label="Custom duration in seconds"
                    required
                  />
                )}
                <span style={styles.inputHelp}>
                  Minimum {minDuration} seconds{newKind !== 'Poll' ? ' for Admission and Removal votes' : ''}. Gnosis blocks take about 5 seconds.
                </span>
              </div>

              {createError && (
                <div className="max-lg:[overflow-wrap:anywhere]" style={styles.warnBox} role="alert">
                  <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                  <span>{createError}</span>
                </div>
              )}

              <div className="max-md:!gap-3" style={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="btn-secondary"
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={isSubmitting}
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  {isSubmitting ? 'Submitting...' : 'Submit Proposal'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transfer Tokens Modal */}
      {showTransferModal && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContent} className="card max-lg:!w-[calc(100vw-2rem)] max-lg:!max-h-[90dvh] max-md:!p-5 max-md:!gap-4 max-md:box-border">
            <div style={styles.modalHeader}>
              <h3 className="max-md:!text-[1.1rem]" style={styles.modalTitle}>Transfer DAO Tokens</h3>
              <button onClick={() => setShowTransferModal(false)} className="shrink-0 max-lg:min-h-[40px] max-lg:min-w-[40px]" style={styles.modalCloseBtn}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleTransferTokens} style={styles.form}>
              <ChainGuard requiredChainId={chainId} />
              <div style={styles.formGroup}>
                <label style={styles.label}>Select Recipient Member</label>
                <select
                  value={transferRecipient}
                  onChange={(e) => setTransferRecipient(e.target.value)}
                  className="max-md:min-w-0 max-md:max-w-full max-lg:min-h-[44px] max-md:!text-[16px]" style={styles.select}
                >
                  <option value="custom">Custom Address...</option>
                  {membersList
                    .filter(m => lower(m.address) !== lower(userAddress))
                    .map(m => (
                      <option key={m.address} value={m.address}>
                        {ensLabelOf(m.address) ? `${ensLabelOf(m.address)} (${m.address.substring(0, 8)}...)`
                          : m.did && !m.didClaimed
                          ? `${m.did} (${m.address.substring(0, 8)}...)`
                          : `${m.address.substring(0, 16)}...${m.did ? ` (claimed DID ${m.did}, not verified)` : ''}`}
                      </option>
                    ))
                  }
                </select>
              </div>

              {transferRecipient === 'custom' && (
                <div style={styles.formGroup}>
                  <label style={styles.label}>Recipient Ethereum Address (0x...)</label>
                  <input
                    type="text"
                    value={customRecipientAddress}
                    onChange={(e) => setCustomRecipientAddress(e.target.value)}
                    placeholder="0x0000000000000000000000000000000000000000"
                    style={styles.input}
                    required
                  />
                </div>
              )}

              <div style={styles.formGroup}>
                <label style={styles.label}>Amount to Transfer (Max: {userTokens})</label>
                <input
                  type="number"
                  min="1"
                  max={userTokens}
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  style={styles.input}
                  required
                />
                <span style={styles.inputHelp}>
                  Votes are counted per address, not per token: sending tokens gives the recipient a vote on proposals opened after the transfer; you keep your vote on proposals already open.
                </span>
              </div>

              {transferError && (
                <div className="max-lg:[overflow-wrap:anywhere]" style={styles.warnBox} role="alert">
                  <AlertTriangle size={15} style={{ flexShrink: 0 }} />
                  <span>{transferError}</span>
                </div>
              )}

              <div className="max-md:!gap-3" style={styles.modalFooter}>
                <button
                  type="button"
                  onClick={() => setShowTransferModal(false)}
                  className="btn-secondary"
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={isTransferring}
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  {isTransferring ? 'Sending...' : 'Send Tokens'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// The applicant credential check, reachable by the UI tests (test/ui/DaoGovernanceView.ui.test.mjs).
DaoGovernanceView.checkClaims = checkClaims;

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2rem',
    width: '100%',
  },
  titleBlock: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25rem',
  },
  deployPanel: {
    padding: '1.5rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
  },
  deployHeader: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.6rem',
  },
  sectionTitle: {
    fontSize: '16px',
    fontWeight: 600,
    color: 'var(--text)',
    margin: 0,
  },
  deployDetails: {
    backgroundColor: 'var(--surface-subtle)',
    border: '1px solid var(--border)',
    borderRadius: '8px',
    padding: '1rem',
  },
  infoRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.75rem',
  },
  warnBox: {
    backgroundColor: 'var(--warning-bg)',
    border: '1px solid var(--warning-border)',
    borderRadius: 'var(--radius-sm)',
    padding: '0.65rem 0.85rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    fontSize: '13px',
    color: 'var(--warning-text)',
  },
  stepsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
    paddingLeft: '1.25rem',
    fontSize: '13px',
    color: 'var(--text-secondary)',
    lineHeight: 1.5,
  },
  codeBlock: {
    marginTop: '0.35rem',
    padding: '0.6rem 0.75rem',
    borderRadius: '6px',
    border: '1px solid var(--border)',
    backgroundColor: 'var(--surface)',
    fontFamily: 'var(--font-mono, monospace)',
    fontSize: '12px',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
  },
  deployedPanel: {
    padding: '1.25rem 1.5rem',
  },
  tokenStatus: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.4rem',
    color: 'var(--text)',
  },
  tabContainer: {
    display: 'flex',
    gap: '0.25rem',
    background: 'var(--surface-subtle)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    padding: '0.25rem',
    width: 'fit-content',
    alignSelf: 'flex-start',
  },
  tabButton: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    padding: '0.45rem 1rem',
    borderRadius: '6px',
    fontSize: '14px',
    fontWeight: 500,
    border: '1px solid transparent',
    background: 'transparent',
    color: 'var(--text-secondary)',
    cursor: 'pointer',
    transition: 'background 0.15s ease, color 0.15s ease',
  },
  activeTabButton: {
    background: 'var(--surface)',
    color: 'var(--text)',
    border: '1px solid var(--border)',
    boxShadow: 'var(--shadow-sm)',
  },
  daoContentWrapper: {
    width: '100%',
  },
  tabContentPanel: {
    padding: '1.5rem',
    width: '100%',
  },
  tableWrapper: {
    overflowX: 'auto',
    width: '100%',
    marginTop: '0.5rem',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    textAlign: 'left',
  },
  th: {
    padding: '0.6rem 1rem',
    fontSize: '13px',
    fontWeight: 500,
    color: 'var(--text-muted)',
    borderBottom: '1px solid var(--border)',
  },
  td: {
    padding: '0.85rem 1rem',
    fontSize: '14px',
    borderBottom: '1px solid var(--border)',
  },
  tdRow: {
    transition: 'background 0.2s',
  },
  // proposalsCard was replaced by tabContentPanel
  proposalsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
    marginTop: '0.5rem',
  },
  noProposals: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '4rem 2rem',
    textAlign: 'center',
  },
  proposalCard: {
    padding: '1.5rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
    background: 'var(--surface)',
  },
  propHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: '1rem',
  },
  propTitle: {
    fontSize: '15px',
    fontWeight: 600,
    color: 'var(--text)',
  },
  propCreator: {
    fontSize: '13px',
    color: 'var(--text-muted)',
  },
  timeSection: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    alignSelf: 'flex-start',
  },
  optionsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
    width: '100%',
  },
  voteBtn: {
    width: '100%',
    padding: '0.65rem',
    fontSize: '14px',
    fontWeight: 500,
    justifyContent: 'center',
  },
  resultsBarContainer: {
    position: 'relative',
    height: '38px',
    width: '100%',
    borderRadius: '8px',
    overflow: 'hidden',
    display: 'flex',
    alignItems: 'center',
  },
  resultsFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    height: '100%',
    transition: 'width 0.5s ease',
  },
  resultsLabelRow: {
    position: 'relative',
    zIndex: 1,
    width: '100%',
    padding: '0 0.85rem',
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: '13px',
  },
  ledgerSection: {
    borderTop: '1px solid var(--border)',
    paddingTop: '0.75rem',
    marginTop: '0.5rem',
  },
  ledgerTitle: {
    fontSize: '13px',
    fontWeight: 500,
    color: 'var(--text-secondary)',
    display: 'block',
    marginBottom: '0.4rem',
  },
  ledgerList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25rem',
    maxHeight: '120px',
    overflowY: 'auto',
  },
  ledgerRow: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: '13px',
    color: 'var(--text-secondary)',
  },
  ledgerAddr: {
    color: 'var(--text-secondary)',
  },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 200,
  },
  modalContent: {
    width: '100%',
    maxWidth: '500px',
    maxHeight: '90vh',
    overflowY: 'auto',
    padding: '2rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  modalHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: '16px',
    fontWeight: 600,
    color: 'var(--text)',
  },
  modalCloseBtn: {
    background: 'transparent',
    border: 'none',
    color: 'hsl(var(--color-text-muted))',
    cursor: 'pointer',
    padding: '0.25rem',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
  },
  formGroup: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
  },
  label: {
    fontSize: '0.85rem',
    fontWeight: '600',
    color: 'hsl(var(--color-text-secondary))',
  },
  textarea: {
    padding: '0.75rem',
    borderRadius: '8px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'hsl(var(--bg-input))',
    color: 'hsl(var(--color-text-primary))',
    fontSize: '0.85rem',
    minHeight: '80px',
    resize: 'vertical',
    fontFamily: 'var(--font-sans)',
  },
  input: {
    padding: '0.75rem',
    borderRadius: '8px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'hsl(var(--bg-input))',
    color: 'hsl(var(--color-text-primary))',
    fontSize: '0.85rem',
  },
  inputHelp: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-muted))',
  },
  select: {
    padding: '0.75rem',
    borderRadius: '8px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'hsl(var(--bg-input))',
    color: 'hsl(var(--color-text-primary))',
    fontSize: '0.85rem',
  },
  modalFooter: {
    display: 'flex',
    gap: '1rem',
    marginTop: '0.5rem',
  }
};
