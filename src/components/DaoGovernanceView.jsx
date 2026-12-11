import React, { useState, useEffect } from 'react';
import { 
  Users, Key, Info, Award, Clock, AlertTriangle, Plus, Trash2, 
  CheckCircle, FileText, ExternalLink, ShieldCheck, X, Send
} from 'lucide-react';
import { useApp } from '../context/AppContext';
const confetti = () => {};

function ProposalCard({ proposal, onVote, userAddress, userTokens }) {
  const [timeLeft, setTimeLeft] = useState(Math.max(0, Math.round((proposal.endTime - Date.now()) / 1000)));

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
  const hasVoted = proposal.votes[userAddress.toLowerCase()] !== undefined;
  const userVoteOptionIdx = proposal.votes[userAddress.toLowerCase()];
  
  const totalVotes = Object.keys(proposal.votes).length;

  // Calculate vote breakdown
  const voteCounts = proposal.options.map((_, idx) => {
    return Object.values(proposal.votes).filter(v => v === idx).length;
  });

  const formatTime = (secs) => {
    if (secs <= 0) return "Voting Closed";
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}m ${s}s remaining`;
  };

  return (
    <div style={styles.proposalCard} className="glass-panel">
      <div style={styles.propHeader}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
          <h4 style={styles.propTitle}>{proposal.title}</h4>
          <span style={styles.propCreator}>
            Proposed by: <span className="mono-display" style={{ color: '#06b6d4' }}>{proposal.creator === userAddress ? 'You' : proposal.creator}</span>
          </span>
        </div>
        <span className={`badge ${isExpired ? 'badge-danger' : 'badge-success'}`} style={{ alignSelf: 'flex-start', flexShrink: 0 }}>
          {isExpired ? 'CLOSED' : 'ACTIVE'}
        </span>
      </div>

      <div style={styles.timeSection}>
        <Clock size={14} style={{ color: isExpired ? '#ef4444' : '#10b981' }} />
        <span style={{ fontSize: '0.85rem', fontWeight: '600', color: isExpired ? '#f87171' : '#34d399' }}>
          {formatTime(timeLeft)}
        </span>
      </div>

      <div style={styles.optionsList}>
        {proposal.options.map((option, idx) => {
          const voteCount = voteCounts[idx];
          const pct = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;
          const isUserVote = hasVoted && userVoteOptionIdx === idx;
          const showAction = !isExpired && !hasVoted && userTokens > 0;

          return (
            <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', width: '100%' }}>
              {showAction ? (
                <button 
                  onClick={() => onVote(proposal.id, idx)}
                  style={styles.voteBtn}
                  className="btn-secondary"
                >
                  {option}
                </button>
              ) : (
                <div style={{
                  ...styles.resultsBarContainer,
                  border: isUserVote ? '1px solid rgba(139, 92, 246, 0.4)' : '1px solid var(--border-color)',
                  background: isUserVote ? 'rgba(139, 92, 246, 0.05)' : 'rgba(255, 255, 255, 0.01)'
                }}>
                  <div style={{
                    ...styles.resultsFill,
                    width: `${pct}%`,
                    background: isUserVote ? 'rgba(139, 92, 246, 0.2)' : 'rgba(6, 182, 212, 0.1)'
                  }} />
                  <div style={styles.resultsLabelRow}>
                    <span style={{ fontWeight: isUserVote ? '700' : '500', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                      {option} {isUserVote && <CheckCircle size={12} style={{ color: '#a78bfa' }} />}
                    </span>
                    <span style={{ fontWeight: '600', color: 'hsl(var(--color-text-secondary))' }}>
                      {voteCount} vote{voteCount !== 1 && 's'} ({pct}%)
                    </span>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Ledger of votes */}
      {totalVotes > 0 && (
        <div style={styles.ledgerSection}>
          <span style={styles.ledgerTitle}>Votes Cast Ledger ({totalVotes})</span>
          <div style={styles.ledgerList}>
            {Object.entries(proposal.votes).map(([addr, optIdx]) => (
              <div key={addr} style={styles.ledgerRow}>
                <span className="mono-display" style={styles.ledgerAddr}>{addr.substring(0, 8)}...{addr.substring(addr.length - 6)}</span>
                <span style={styles.ledgerVote}>voted <strong>{proposal.options[optIdx]}</strong></span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function DaoGovernanceView() {
  const {
    walletAddress,
    ensName,
    adhesionRequests,
    daoContractAddress,
    daoTokens,
    daoProposals,
    deployDaoContract,
    createDaoProposal,
    voteOnProposal,
    transferDaoTokens
  } = useApp();

  const [isDeploying, setIsDeploying] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [activeTab, setActiveTab] = useState('proposals'); // 'proposals' or 'members'

  // Transfer state
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferRecipient, setTransferRecipient] = useState('custom');
  const [customRecipientAddress, setCustomRecipientAddress] = useState('');
  const [transferAmount, setTransferAmount] = useState('1');
  
  // Proposal Form State
  const [newTitle, setNewTitle] = useState('');
  const [newOptionsText, setNewOptionsText] = useState('Yes, No, Abstain');
  const [newDuration, setNewDuration] = useState('60'); // in seconds

  const handleDeploy = () => {
    setIsDeploying(true);
    setTimeout(() => {
      deployDaoContract();
      setIsDeploying(false);
    }, 1500);
  };

  const handleCreateProposal = (e) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      alert("Enter a text for the proposal.");
      return;
    }
    const optionsArray = newOptionsText.split(',').map(o => o.trim()).filter(Boolean);
    if (optionsArray.length < 2) {
      alert("Enter at least 2 options separated by commas.");
      return;
    }
    const durationSeconds = parseInt(newDuration);
    if (isNaN(durationSeconds) || durationSeconds < 10) {
      alert("The minimum voting period is 10 seconds.");
      return;
    }

    createDaoProposal(newTitle, optionsArray, durationSeconds);
    setNewTitle('');
    setNewOptionsText('Yes, No, Abstain');
    setNewDuration('60');
    setShowCreateModal(false);
    confetti({ particleCount: 50, spread: 50 });
  };

  const handleTransferTokens = (e) => {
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
    
    const success = transferDaoTokens(recipientAddr, amountVal);
    if (success) {
      setCustomRecipientAddress('');
      setTransferRecipient('custom');
      setTransferAmount('1');
      setShowTransferModal(false);
      confetti({ particleCount: 60, spread: 60 });
    }
  };

  // Compile member list
  const creatorAddress = '0x91b7377a3dd7931ad4757b60d7e859954b939e85';
  const approvedMembers = [];
  adhesionRequests.forEach(req => {
    if (req.status === 'Approved' && req.participantAddress) {
      const addrLower = req.participantAddress.toLowerCase();
      if (!approvedMembers.some(m => m.address.toLowerCase() === addrLower) && addrLower !== creatorAddress.toLowerCase()) {
        approvedMembers.push({
          address: req.participantAddress,
          did: req.participantDid,
          ens: req.participantAddress.toLowerCase() === '0x91b7377a3dd7931ad4757b60d7e859954b939e85'.toLowerCase() ? 'batchchain.eth' : '',
          role: 'Participant Member'
        });
      }
    }
  });

  const membersList = [
    {
      address: creatorAddress,
      did: 'did:web:batchchain.eth',
      ens: 'batchchain.eth',
      role: 'Space Creator'
    },
    ...approvedMembers
  ];

  const userTokens = daoTokens[walletAddress.toLowerCase()] || 0;
  const isUserCreator = walletAddress.toLowerCase() === creatorAddress.toLowerCase();

  return (
    <div style={styles.container}>
      {/* Title block */}
      <div style={styles.titleBlock}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <Users size={32} style={{ color: 'hsl(var(--color-primary))' }} />
          <h1 style={styles.mainTitle}>DAO Governance Portal</h1>
        </div>
        <p style={styles.subtitle}>
          Manage data space policies, participate in decentralized decisions, and vote on system proposals.
        </p>
      </div>

      {/* DAO Contract Deploy Info */}
      {!daoContractAddress ? (
        <div style={styles.deployPanel} className="glass-panel">
          <div style={styles.deployHeader}>
            <ShieldCheck size={40} style={{ color: 'hsl(var(--color-secondary))' }} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <h3 style={styles.sectionTitle}>DAO Smart Contract Not Active</h3>
              <p style={{ fontSize: '0.9rem', color: 'hsl(var(--color-text-secondary))' }}>
                The Decentralized Autonomous Organization has not been deployed on the blockchain for this data space.
              </p>
            </div>
          </div>
          
          <div style={styles.deployDetails}>
            <div style={styles.infoRow}>
              <Info size={16} style={{ color: '#06b6d4' }} />
              <span style={{ fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4' }}>
                Deploying the DAO smart contract will automatically mint 1 Governance Token to the Space Creator (batchchain.eth) and 1 Token to each active data space member. Tokens represent voting power (1 Token = 1 Vote).
              </span>
            </div>
          </div>

          <div style={{ marginTop: '1.5rem', display: 'flex', justifyContent: 'flex-start' }}>
            {isUserCreator ? (
              <button 
                onClick={handleDeploy} 
                className="btn-primary"
                disabled={isDeploying}
                style={{ minWidth: '180px' }}
              >
                {isDeploying ? 'Deploying DAO...' : 'Deploy DAO Smart Contract'}
              </button>
            ) : (
              <div style={styles.warnBox}>
                <AlertTriangle size={16} style={{ color: '#fbbf24' }} />
                <span>
                  Waiting for Space Creator (<strong className="mono-display" style={{ color: '#fbbf24' }}>batchchain.eth</strong>) to deploy the DAO Smart Contract.
                </span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div style={styles.deployedPanel} className="glass-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <CheckCircle size={28} style={{ color: '#10b981' }} />
              <div>
                <h3 style={{ fontSize: '1.1rem', fontWeight: '700' }}>DAO Smart Contract Active</h3>
                <span className="mono-display" style={{ fontSize: '0.8rem', color: '#06b6d4' }}>
                  Contract: {daoContractAddress}
                </span>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <div style={styles.tokenStatus}>
                <Award size={16} style={{ color: '#fbbf24' }} />
                <span style={{ fontSize: '0.85rem', fontWeight: '700' }}>
                  Your Balance: {userTokens} Token{userTokens !== 1 && 's'}
                </span>
              </div>
              {userTokens > 0 && (
                <button 
                  onClick={() => setShowTransferModal(true)} 
                  className="btn-secondary"
                  style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.5rem 1rem', fontSize: '0.82rem' }}
                >
                  <Send size={14} />
                  <span>Transfer</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tabs navigation */}
      {daoContractAddress && (
        <div style={styles.tabContainer}>
          <button 
            onClick={() => setActiveTab('proposals')}
            style={{
              ...styles.tabButton,
              ...(activeTab === 'proposals' ? styles.activeTabButton : {})
            }}
          >
            <FileText size={16} />
            <span>Decisions & Proposals ({daoProposals.length})</span>
          </button>
          <button 
            onClick={() => setActiveTab('members')}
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
            <div style={styles.tabContentPanel} className="glass-panel">
              <h3 style={{ ...styles.sectionTitle, marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Users size={20} style={{ color: 'hsl(var(--color-secondary))' }} />
                DAO Token Ledger & Members
              </h3>
              
              <div style={styles.tableWrapper}>
                <table style={styles.table}>
                  <thead>
                    <tr style={styles.thRow}>
                      <th style={styles.th}>Member / ENS</th>
                      <th style={styles.th}>Role</th>
                      <th style={styles.th}>Balance</th>
                      <th style={styles.th}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {membersList.map((member) => {
                      const tokenCount = daoTokens[member.address.toLowerCase()] || 0;
                      const isActive = tokenCount > 0;
                      return (
                        <tr key={member.address} style={styles.tdRow}>
                          <td style={styles.td}>
                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                              <span style={{ fontWeight: '600', fontSize: '0.9rem' }}>
                                {member.ens || member.address.substring(0, 10) + '...'}
                              </span>
                              <span className="mono-display" style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))' }}>
                                {member.address.substring(0, 12)}...
                              </span>
                            </div>
                          </td>
                          <td style={styles.td}>
                            <span style={{ fontSize: '0.8rem', color: 'hsl(var(--color-text-secondary))' }}>
                              {member.role}
                            </span>
                          </td>
                          <td style={{ ...styles.td, fontWeight: '700' }}>
                            {tokenCount} DAO
                          </td>
                          <td style={styles.td}>
                            <span className={`badge ${isActive ? 'badge-success' : 'badge-danger'}`} style={{ fontSize: '0.75rem' }}>
                              {isActive ? 'ACTIVE' : 'BURNED / REMOVED'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'proposals' && (
            <div style={styles.tabContentPanel} className="glass-panel">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
                <h3 style={{ ...styles.sectionTitle, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <FileText size={20} style={{ color: 'hsl(var(--color-primary))' }} />
                  Governance Decisions ({daoProposals.length})
                </h3>
                
                <button 
                  onClick={() => {
                    if (userTokens === 0) {
                      alert("You need at least 1 DAO Token to create proposals.");
                      return;
                    }
                    setShowCreateModal(true);
                  }} 
                  className="btn-primary" 
                  style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}
                >
                  <Plus size={16} /> New Proposal
                </button>
              </div>

              <div style={styles.proposalsList}>
                {daoProposals.length === 0 ? (
                  <div style={styles.noProposals}>
                    <Info size={32} style={{ color: 'hsl(var(--color-text-muted))', marginBottom: '0.75rem' }} />
                    <p style={{ color: 'hsl(var(--color-text-secondary))', fontSize: '0.9rem' }}>
                      No proposals have been created yet. Be the first to submit a vote request!
                    </p>
                  </div>
                ) : (
                  daoProposals.map(proposal => (
                    <ProposalCard 
                      key={proposal.id}
                      proposal={proposal}
                      onVote={voteOnProposal}
                      userAddress={walletAddress}
                      userTokens={userTokens}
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
          <div style={styles.modalContent} className="glass-panel">
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>Create Voting Proposal</h3>
              <button onClick={() => setShowCreateModal(false)} style={styles.modalCloseBtn}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateProposal} style={styles.form}>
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
                <input 
                  type="text" 
                  value={newOptionsText} 
                  onChange={(e) => setNewOptionsText(e.target.value)} 
                  placeholder="Yes, No, Abstain"
                  style={styles.input}
                  required
                />
                <span style={styles.inputHelp}>Separate each option with a comma. Ex: "Yes, No, Postpone"</span>
              </div>

              <div style={styles.formGroup}>
                <label style={styles.label}>Voting Duration (in seconds)</label>
                <select 
                  value={newDuration} 
                  onChange={(e) => setNewDuration(e.target.value)} 
                  style={styles.select}
                >
                  <option value="30">30 seconds (For quick testing)</option>
                  <option value="60">1 minute</option>
                  <option value="120">2 minutes</option>
                  <option value="300">5 minutes</option>
                  <option value="600">10 minutes</option>
                </select>
              </div>

              <div style={styles.modalFooter}>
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
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  Submit Proposal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transfer Tokens Modal */}
      {showTransferModal && (
        <div style={styles.modalOverlay}>
          <div style={styles.modalContent} className="glass-panel">
            <div style={styles.modalHeader}>
              <h3 style={styles.modalTitle}>Transfer DAO Tokens</h3>
              <button onClick={() => setShowTransferModal(false)} style={styles.modalCloseBtn}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleTransferTokens} style={styles.form}>
              <div style={styles.formGroup}>
                <label style={styles.label}>Select Recipient Member</label>
                <select 
                  value={transferRecipient} 
                  onChange={(e) => setTransferRecipient(e.target.value)} 
                  style={styles.select}
                >
                  <option value="custom">Custom Address...</option>
                  {membersList
                    .filter(m => m.address.toLowerCase() !== walletAddress.toLowerCase())
                    .map(m => (
                      <option key={m.address} value={m.address}>
                        {m.ens ? `${m.ens} (${m.address.substring(0, 8)}...)` : `${m.address.substring(0, 16)}...`}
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
              </div>

              <div style={styles.modalFooter}>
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
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  Send Tokens
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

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
    gap: '0.5rem',
  },
  mainTitle: {
    fontSize: '2rem',
    fontWeight: '800',
    letterSpacing: '-0.03em',
  },
  subtitle: {
    fontSize: '0.95rem',
    color: 'hsl(var(--color-text-secondary))',
  },
  deployPanel: {
    padding: '2rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
  },
  deployHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
  },
  sectionTitle: {
    fontSize: '1.2rem',
    fontWeight: '700',
    letterSpacing: '-0.01em',
  },
  deployDetails: {
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '8px',
    padding: '1rem',
  },
  infoRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.75rem',
  },
  warnBox: {
    backgroundColor: 'rgba(245, 158, 11, 0.05)',
    border: '1px solid rgba(245, 158, 11, 0.15)',
    borderRadius: '8px',
    padding: '0.75rem 1rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    fontSize: '0.85rem',
    color: '#fbbf24',
  },
  deployedPanel: {
    padding: '1.25rem 2rem',
  },
  tokenStatus: {
    backgroundColor: 'rgba(251, 191, 36, 0.06)',
    border: '1px solid rgba(251, 191, 36, 0.2)',
    borderRadius: '10px',
    padding: '0.5rem 1rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    color: '#fbbf24',
  },
  tabContainer: {
    display: 'flex',
    gap: '0.5rem',
    background: 'rgba(255, 255, 255, 0.02)',
    border: '1px solid var(--border-color)',
    borderRadius: '12px',
    padding: '0.35rem',
    width: 'fit-content',
    alignSelf: 'flex-start',
  },
  tabButton: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    padding: '0.6rem 1.25rem',
    borderRadius: '8px',
    fontSize: '0.88rem',
    fontWeight: '600',
    border: 'none',
    background: 'transparent',
    color: 'hsl(var(--color-text-muted))',
    cursor: 'pointer',
    transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
  },
  activeTabButton: {
    background: 'rgba(255, 255, 255, 0.08)',
    color: 'hsl(var(--color-primary))',
    boxShadow: '0 4px 12px rgba(6, 182, 212, 0.15), inset 0 1px 0 rgba(255,255,255,0.05)',
  },
  daoContentWrapper: {
    width: '100%',
  },
  tabContentPanel: {
    padding: '1.75rem',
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
    padding: '0.75rem 1rem',
    fontSize: '0.75rem',
    fontWeight: '600',
    color: 'hsl(var(--color-text-muted))',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    borderBottom: '1px solid var(--border-color)',
  },
  td: {
    padding: '1rem',
    fontSize: '0.85rem',
    borderBottom: '1px solid var(--border-color)',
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
    background: 'rgba(255, 255, 255, 0.01)',
  },
  propHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: '1rem',
  },
  propTitle: {
    fontSize: '1rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-primary))',
  },
  propCreator: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-muted))',
  },
  timeSection: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    padding: '0.35rem 0.75rem',
    backgroundColor: 'rgba(255, 255, 255, 0.02)',
    border: '1px solid var(--border-color)',
    borderRadius: '8px',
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
    fontSize: '0.85rem',
    fontWeight: '600',
    justifyContent: 'center',
    borderColor: 'rgba(255, 255, 255, 0.1)',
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
    fontSize: '0.82rem',
  },
  ledgerSection: {
    borderTop: '1px solid var(--border-color)',
    paddingTop: '0.75rem',
    marginTop: '0.5rem',
  },
  ledgerTitle: {
    fontSize: '0.75rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-muted))',
    textTransform: 'uppercase',
    letterSpacing: '0.03em',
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
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-secondary))',
  },
  ledgerAddr: {
    color: '#06b6d4',
  },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    backdropFilter: 'blur(8px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 200,
  },
  modalContent: {
    width: '100%',
    maxWidth: '500px',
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
    fontSize: '1.25rem',
    fontWeight: '800',
    letterSpacing: '-0.02em',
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
