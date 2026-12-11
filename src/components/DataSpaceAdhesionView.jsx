import React, { useState, useEffect } from 'react';
import { 
  FileSignature, ShieldCheck, CheckCircle2, Clock, XCircle, ArrowRight, Eye, 
  Check, Copy, AlertCircle, FileCode, Trash2, Award, Sparkles, Database, 
  Users, Globe, Layers, ChevronDown, ChevronUp, Rocket, HelpCircle 
} from 'lucide-react';
import { useApp, DATA_SPACES } from '../context/AppContext';
import { hashTerms } from '../services/crypto';
const confetti = () => {};

export default function DataSpaceAdhesionView({ initialSpaceId, initialTab, setCurrentView }) {
  const { 
    adhesionRequests, 
    requestDataSpaceAdhesion, 
    approveDataSpaceAdhesion, 
    rejectDataSpaceAdhesion, 
    deleteAdhesionRequest,
    didWeb,
    walletAddress,
    rsaKeys
  } = useApp();

  const [activeTab, setActiveTab] = useState(initialTab || 'participant'); // 'participant' or 'governance'
  const [selectedSpaceId, setSelectedSpaceId] = useState(initialSpaceId || 'empower-x');
  const [viewingRequest, setViewingRequest] = useState(null); // Request to inspect JSON-LD VC
  const [viewingVCType, setViewingVCType] = useState('adhesion'); // 'adhesion' or 'approval'
  const [copiedVC, setCopiedVC] = useState(false);
  const [isPrototypeExpanded, setIsPrototypeExpanded] = useState(false);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (initialSpaceId) {
      setSelectedSpaceId(initialSpaceId);
    }
  }, [initialSpaceId]);

  const displayedSpaces = initialSpaceId 
    ? DATA_SPACES.filter(s => s.id === initialSpaceId) 
    : DATA_SPACES;

  const selectedSpace = DATA_SPACES.find(s => s.id === selectedSpaceId);

  // Find if current participant has a request for the selected space
  const currentParticipantRequest = adhesionRequests.find(
    r => r.spaceId === selectedSpaceId && r.participantAddress?.toLowerCase() === walletAddress?.toLowerCase()
  );

  const handleSignAdhesion = () => {
    if (!didWeb || !rsaKeys) {
      alert("Please, make sure you have a DID identity and cryptographic RSA keys generated first in the 'KEYS' or 'DID & CREDENTIALS' section.");
      return;
    }
    const success = requestDataSpaceAdhesion(selectedSpaceId);
    if (success) {
      confetti({
        particleCount: 80,
        spread: 50,
        origin: { y: 0.8 }
      });
    }
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    setCopiedVC(true);
    setTimeout(() => setCopiedVC(false), 2000);
  };

  const handleOpenJsonViewer = (req, type) => {
    setViewingRequest(req);
    setViewingVCType(type);
  };

  return (
    <div style={styles.container}>
      {/* ================================================================= */}
      {/* COMING SOON HERO & QUÈ VOLEM FER                                  */}
      {/* ================================================================= */}
      <div className="glass-panel" style={{ padding: '2rem 2.25rem', borderRadius: '24px', border: '1px solid rgba(139, 92, 246, 0.3)', display: 'flex', flexDirection: 'column', gap: '1.75rem', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: '-50px', right: '-50px', width: '220px', height: '220px', background: 'radial-gradient(circle, rgba(139, 92, 246, 0.15) 0%, transparent 70%)', pointerEvents: 'none' }} />

        {/* Top Coming Soon Pill */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.3)', color: '#d97706', padding: '0.35rem 0.85rem', borderRadius: '999px', fontSize: '0.74rem', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#f59e0b', boxShadow: '0 0 8px #f59e0b' }} />
            <span>Coming Soon · Under Active Development</span>
          </div>

          <span style={{ fontSize: '0.74rem', fontWeight: '700', color: 'hsl(var(--color-text-muted))', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
            <Globe size={13} style={{ color: '#06b6d4' }} /> Gaia-X Loire Architecture v24.06+
          </span>
        </div>

        {/* Headline */}
        <div>
          <h1 style={{ fontSize: '2.1rem', fontWeight: '900', fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
            Data Spaces, Sovereign Adhesion & Decentralized Governance (DAO)
          </h1>
          <p style={{ color: 'hsl(var(--color-text-secondary))', fontSize: '1rem', lineHeight: '1.55', marginTop: '0.5rem', maxWidth: '850px' }}>
            The federated framework for secure, sovereign industrial and agricultural data exchange. Below is the project vision, architectural goals, and how the end-to-end adhesion and governance system operates.
          </p>
        </div>

        {/* 4 Pillars: Key Project Goals */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <h2 style={{ fontSize: '1.05rem', fontWeight: '800', color: 'hsl(var(--color-text-primary))', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Sparkles size={18} style={{ color: '#8b5cf6' }} /> Key Architecture Goals
          </h2>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '1rem', marginTop: '0.35rem' }}>
            {/* Pillar 1 */}
            <div style={{ padding: '1.25rem', borderRadius: '16px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(2, 132, 199, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#0284c7' }}>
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
                <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(59, 130, 246, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb' }}>
                  <FileSignature size={18} />
                </div>
                <h3 style={{ fontSize: '0.92rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                  2. Digital Framework Adhesion Contract
                </h3>
              </div>
              <p style={{ fontSize: '0.8rem', lineHeight: '1.5', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                Complete digitization of the master framework contract (compliant with UNE 0087:2025, GDPR, DGA, and the EU Data Act). Participants sign cryptographically using their private keys (P-256 / P-384 / Trezor), issuing the W3C credential <code>gx:DataSpaceAdhesionContract</code> without paper bureaucracy.
              </p>
            </div>

            {/* Pillar 3 */}
            <div style={{ padding: '1.25rem', borderRadius: '16px', background: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#10b981' }}>
                  <Award size={18} />
                </div>
                <h3 style={{ fontSize: '0.92rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                  3. Manager Approval & DAO Token Minting
                </h3>
              </div>
              <p style={{ fontSize: '0.8rem', lineHeight: '1.5', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                The application is submitted to the <strong>Data Space Manager</strong> (Governing Authority / Zertifier SL), which holds initial governance (leadership model). The manager verifies compliance, co-signs the approval (<code>gx:DataSpaceGovernanceApproval</code>), and <strong>allocates DAO governance tokens to the new participant</strong>.
              </p>
              
              <div style={{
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
                <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: 'rgba(124, 58, 237, 0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#7c3aed' }}>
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

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1rem' }}>
            {/* EMPOWER-X */}
            <div style={{ padding: '1.25rem', borderRadius: '16px', background: 'rgba(59, 130, 246, 0.05)', border: '1px solid rgba(59, 130, 246, 0.25)', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="mono-display" style={{ fontWeight: '900', fontSize: '1rem', color: '#2563eb' }}>EMPOWER-X</span>
                <span style={{ fontSize: '0.68rem', fontWeight: '800', padding: '2px 8px', borderRadius: '6px', background: 'rgba(59, 130, 246, 0.15)', color: '#2563eb' }}>ENERGY</span>
              </div>
              <p style={{ fontSize: '0.8rem', lineHeight: '1.5', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                Data space designed for energy efficiency, predictive machinery monitoring, resource optimization, and energy sovereignty.
              </p>
            </div>

            {/* REGENAG-X */}
            <div style={{ padding: '1.25rem', borderRadius: '16px', background: 'rgba(16, 185, 129, 0.05)', border: '1px solid rgba(16, 185, 129, 0.25)', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="mono-display" style={{ fontWeight: '900', fontSize: '1rem', color: '#10b981' }}>REGENAG-X</span>
                <span style={{ fontSize: '0.68rem', fontWeight: '800', padding: '2px 8px', borderRadius: '6px', background: 'rgba(16, 185, 129, 0.15)', color: '#10b981' }}>REGENERATIVE AGRICULTURE</span>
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

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '0.75rem' }}>
            <div style={{ padding: '0.85rem 1rem', borderRadius: '12px', background: 'var(--bg-mono)', border: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: '800', color: '#10b981', textTransform: 'uppercase' }}>Phase 1 · Active Prototype</div>
              <div style={{ fontWeight: '700', fontSize: '0.82rem', marginTop: '0.2rem' }}>W3C Credentials & Identity</div>
              <p style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-muted))', margin: '0.2rem 0 0' }}>Digital adhesion contract and cryptographic signatures using P-256 / P-384 / Trezor.</p>
            </div>

            <div style={{ padding: '0.85rem 1rem', borderRadius: '12px', background: 'var(--bg-mono)', border: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: '800', color: '#f59e0b', textTransform: 'uppercase' }}>Phase 2 · In Progress</div>
              <div style={{ fontWeight: '700', fontSize: '0.82rem', marginTop: '0.2rem' }}>Smart Contracts on Gnosis Chain</div>
              <p style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-muted))', margin: '0.2rem 0 0' }}>Immutable on-chain registry and DAO voting contract with adhesion tokens.</p>
            </div>

            <div style={{ padding: '0.85rem 1rem', borderRadius: '12px', background: 'var(--bg-mono)', border: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: '0.72rem', fontWeight: '800', color: '#06b6d4', textTransform: 'uppercase' }}>Phase 3 · Upcoming Launch</div>
              <div style={{ fontWeight: '700', fontSize: '0.82rem', marginTop: '0.2rem' }}>Federated EDC Connectors</div>
              <p style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-muted))', margin: '0.2rem 0 0' }}>Integration with Eclipse Dataspace Components and Gaia-X Digital Clearing House validation.</p>
            </div>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* INTERACTIVE PROTOTYPE SECTION (Collapsible)                       */}
      {/* ================================================================= */}
      {isPrototypeExpanded && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', animation: 'fadeIn 0.3s ease' }}>
          {/* Tabs */}
          <div style={styles.tabContainer}>
            <button
              onClick={() => {
                setActiveTab('participant');
                if (setCurrentView) setCurrentView(`${selectedSpaceId}-adhesion`);
              }}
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
              style={{
                ...styles.tabBtn,
                ...(activeTab === 'governance' ? styles.tabBtnActive : {})
              }}
            >
              <ShieldCheck size={16} />
              <span>Zertifier Governance Portal</span>
              {adhesionRequests.filter(r => r.spaceId === selectedSpaceId && r.status === 'Pending').length > 0 && (
                <span style={styles.badgeCount}>
                  {adhesionRequests.filter(r => r.spaceId === selectedSpaceId && r.status === 'Pending').length}
                </span>
              )}
            </button>
          </div>

      {/* Content */}
      {activeTab === 'participant' ? (
        <div style={styles.grid}>
          {/* Left Panel: Selector & Contract Document */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', flex: 1, minWidth: '320px' }}>
            
            {/* Space of Data Selector */}
            <div className="glass-panel" style={styles.card}>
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
            <div className="glass-panel" style={{ ...styles.card, flex: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>
                <h3 style={{ ...styles.cardTitle, margin: 0 }}>2. Official Adhesion Contract</h3>
                <span style={styles.legalStamp}>LEGAL SUITE V2.0</span>
              </div>
              
              <div style={styles.contractViewer}>
                <pre style={styles.contractText}>{selectedSpace?.terms}</pre>
              </div>

              {selectedSpace && (
                <div style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.02)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  padding: '0.75rem 1rem',
                  marginBottom: '1.25rem',
                  fontSize: '0.78rem'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                    <span style={{ fontWeight: '700', color: 'var(--color-text-secondary)' }}>Contract Digital Fingerprint (SHA-256 Hash):</span>
                    <code style={{ color: '#06b6d4', fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }}>
                      {hashTerms(selectedSpace.terms)}
                    </code>
                  </div>
                  <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--color-text-muted)', lineHeight: '1.4' }}>
                    * This hash is calculated by applying the SHA-256 algorithm to the official text of the legal clauses. When requesting adhesion, your RSA cryptographic signature is directly linked to this hash to certify your unalterable acceptance of the text shown.
                  </span>
                </div>
              )}

              {/* Status and Action Box */}
              <div style={styles.actionBox}>
                {!didWeb || !rsaKeys ? (
                  <div style={styles.warningBox}>
                    <AlertCircle size={18} />
                    <span>You must generate your DID and RSA keys in the identity panel before you can sign contracts.</span>
                  </div>
                ) : currentParticipantRequest ? (
                  <div style={styles.statusDisplayCard}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      {currentParticipantRequest.status === 'Pending' && (
                        <>
                          <Clock size={24} style={{ color: '#fbbf24' }} />
                          <div>
                            <span style={{ fontWeight: '800', color: '#fbbf24', fontSize: '0.95rem' }}>Adhesion Sent (Pending)</span>
                            <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', margin: '0.1rem 0 0' }}>
                              Waiting for approval from the Zertifier Governance Authority.
                            </p>
                          </div>
                        </>
                      )}
                      {currentParticipantRequest.status === 'Approved' && (
                        <>
                          <CheckCircle2 size={24} style={{ color: '#10b981' }} />
                          <div>
                            <span style={{ fontWeight: '800', color: '#10b981', fontSize: '0.95rem' }}>Adhesion Approved and Active!</span>
                            <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', margin: '0.1rem 0 0' }}>
                              Zertifier Governance has verified and co-signed your adhesion contract.
                            </p>
                          </div>
                        </>
                      )}
                      {currentParticipantRequest.status === 'Rejected' && (
                        <>
                          <XCircle size={24} style={{ color: '#ef4444' }} />
                          <div>
                            <span style={{ fontWeight: '800', color: '#ef4444', fontSize: '0.95rem' }}>Adhesion Denied</span>
                            <p style={{ fontSize: '0.75rem', color: 'var(--color-text-secondary)', margin: '0.1rem 0 0' }}>
                              The Zertifier Governance Authority has rejected your request.
                            </p>
                          </div>
                        </>
                      )}
                    </div>

                    <div style={{ marginTop: '0.75rem', fontSize: '0.78rem', color: 'var(--color-text-secondary)', borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
                      <strong>Signed Contract Hash (SHA-256):</strong> 
                      <code style={{ display: 'block', wordBreak: 'break-all', marginTop: '0.15rem', color: '#06b6d4', fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }}>
                        {currentParticipantRequest.adhesionVC.credentialSubject["gx:adhesionTermsHash"]}
                      </code>
                      <span style={{ fontSize: '0.68rem', color: 'var(--color-text-muted)', display: 'block', marginTop: '0.2rem' }}>
                        * This hash is the digital fingerprint calculated over the accepted contract text. It ensures that no one can alter the signed conditions.
                      </span>
                    </div>
                    
                    <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.75rem' }}>
                      <button
                        onClick={() => handleOpenJsonViewer(currentParticipantRequest, 'adhesion')}
                        className="btn-secondary"
                        style={styles.actionBtn}
                      >
                        <Eye size={14} />
                        <span>View Contract (You)</span>
                      </button>
                      {currentParticipantRequest.status === 'Approved' && currentParticipantRequest.govApprovalVC && (
                        <button
                          onClick={() => handleOpenJsonViewer(currentParticipantRequest, 'approval')}
                          className="btn-cyan"
                          style={styles.actionBtn}
                        >
                          <Award size={14} />
                          <span>View Approval (Zertifier)</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={handleSignAdhesion}
                    className="btn-primary"
                    style={{ width: '100%', padding: '0.85rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', fontWeight: '700' }}
                  >
                    <FileSignature size={18} />
                    <span>Sign with my Gaia-X Identity and Request Access</span>
                  </button>
                )}
              </div>
            </div>

          </div>

          {/* Right Panel: Active/History adhesions */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', width: '380px', minWidth: '320px' }}>
            <div className="glass-panel" style={styles.card}>
              <h3 style={styles.cardTitle}>Your Adhesion Contracts</h3>
              <p style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', marginBottom: '1rem' }}>
                List of requests sent from this address.
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {adhesionRequests.filter(r => r.spaceId === selectedSpaceId && r.participantAddress?.toLowerCase() === walletAddress?.toLowerCase()).length === 0 ? (
                  <div style={styles.emptyState}>
                    <Clock size={28} style={{ color: 'var(--color-text-muted)', marginBottom: '0.5rem' }} />
                    <span style={{ fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>You have not requested any adhesion in this space.</span>
                  </div>
                ) : (
                  adhesionRequests
                    .filter(r => r.spaceId === selectedSpaceId && r.participantAddress?.toLowerCase() === walletAddress?.toLowerCase())
                    .map(req => (
                      <div key={req.id} style={styles.historyCard}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                          <div>
                            <span style={styles.historySpaceName}>{req.spaceName}</span>
                            <span style={styles.historyTime}>{req.timestamp}</span>
                          </div>
                          <span style={{
                            ...styles.statusBadge,
                            backgroundColor: req.status === 'Approved' ? 'rgba(16, 185, 129, 0.1)' : req.status === 'Rejected' ? 'rgba(239, 68, 68, 0.1)' : 'rgba(251, 191, 36, 0.1)',
                            color: req.status === 'Approved' ? '#34d399' : req.status === 'Rejected' ? '#f87171' : '#fbbf24',
                            border: `1px solid ${req.status === 'Approved' ? 'rgba(16, 185, 129, 0.2)' : req.status === 'Rejected' ? 'rgba(239, 68, 68, 0.2)' : 'rgba(251, 191, 36, 0.2)'}`
                          }}>
                            {req.status.toUpperCase()}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--color-text-secondary)', marginTop: '0.2rem' }}>
                          <strong>Contract Hash:</strong> <code style={{ fontFamily: 'var(--font-mono)', fontSize: '0.68rem', color: '#06b6d4' }}>{req.adhesionVC.credentialSubject["gx:adhesionTermsHash"].substring(0, 16)}...</code>
                        </div>
                        <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.75rem' }}>
                          <button
                            onClick={() => handleOpenJsonViewer(req, 'adhesion')}
                            style={styles.miniBtn}
                            title="View Contract VC"
                          >
                            <FileCode size={12} />
                            <span>View Contract VC</span>
                          </button>
                          {req.status === 'Approved' && req.govApprovalVC && (
                            <button
                              onClick={() => handleOpenJsonViewer(req, 'approval')}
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
          <div className="glass-panel" style={styles.card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>
              <div>
                <h3 style={{ ...styles.cardTitle, margin: 0 }}>Zertifier Data Space Governance</h3>
                <p style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)', marginTop: '0.2rem' }}>
                  Governance Authority Simulator. Review and sign adhesion requests from participants.
                </p>
              </div>
              <span style={{ fontSize: '0.75rem', fontWeight: '800', padding: '0.25rem 0.65rem', borderRadius: '4px', backgroundColor: 'rgba(139, 92, 246, 0.1)', color: 'hsl(var(--color-primary))', border: '1px solid rgba(139, 92, 246, 0.2)' }}>
                did:web:13b6741095839bc702d464af5d1b62272273c01e.zertifier.com
              </span>
            </div>

            {/* Info card for testing */}
            <div style={{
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
              <div>
                <strong style={{ fontWeight: '700', display: 'block', marginBottom: '0.2rem' }}>Zertifier Governance Rule:</strong>
                <span>Any participant can sign and send an adhesion contract, but only the Zertifier Governance Authority (with the accredited DID <strong>did:web:13b6741095839bc702d464af5d1b62272273c01e.zertifier.com</strong>) can formally approve and co-sign adhesion requests.</span>
              </div>
            </div>

            {/* Request Queue Table */}
            <div style={{ overflowX: 'auto' }}>
              {adhesionRequests.filter(r => r.spaceId === selectedSpaceId).length === 0 ? (
                <div style={{ ...styles.emptyState, padding: '4rem' }}>
                  <ShieldCheck size={36} style={{ color: 'var(--color-text-muted)', marginBottom: '0.75rem' }} />
                  <span style={{ fontSize: '0.9rem', color: 'var(--color-text-primary)', fontWeight: '700' }}>There are no adhesion requests in this space</span>
                  <p style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)', marginTop: '0.25rem' }}>
                    Adhesion requests sent by participants for this space will appear here.
                  </p>
                </div>
              ) : (
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>Participant (DID)</th>
                      <th style={styles.th}>Data Space</th>
                      <th style={styles.th}>Date</th>
                      <th style={styles.th}>Status</th>
                      <th style={styles.th}>Approval Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adhesionRequests.filter(r => r.spaceId === selectedSpaceId).map((req) => (
                      <tr key={req.id} style={styles.tr}>
                        <td style={styles.td}>
                          <div style={{ display: 'flex', flexDirection: 'column' }}>
                            <span style={styles.tableDid} title={req.participantDid}>{req.participantDid}</span>
                            <span style={styles.tableAddress}>{req.participantAddress}</span>
                          </div>
                        </td>
                        <td style={styles.td}>
                          <span style={styles.tableSpaceName}>{req.spaceName}</span>
                          <span style={{ display: 'block', fontSize: '0.68rem', color: 'var(--color-text-muted)', fontFamily: 'var(--font-mono)', marginTop: '0.2rem' }} title="SHA-256 hash of the official adhesion contract text">
                            Contract Hash: {req.adhesionVC.credentialSubject["gx:adhesionTermsHash"].substring(0, 16)}...
                          </span>
                        </td>
                        <td style={styles.td}>
                          <span style={styles.tableTime}>{req.timestamp}</span>
                        </td>
                        <td style={styles.td}>
                          <span style={{
                            ...styles.statusBadge,
                            backgroundColor: req.status === 'Approved' ? 'rgba(16, 185, 129, 0.1)' : req.status === 'Rejected' ? 'rgba(239, 68, 68, 0.1)' : 'rgba(251, 191, 36, 0.1)',
                            color: req.status === 'Approved' ? '#34d399' : req.status === 'Rejected' ? '#f87171' : '#fbbf24',
                            border: `1px solid ${req.status === 'Approved' ? 'rgba(16, 185, 129, 0.2)' : req.status === 'Rejected' ? 'rgba(239, 68, 68, 0.2)' : 'rgba(251, 191, 36, 0.2)'}`
                          }}>
                            {req.status}
                          </span>
                        </td>
                        <td style={styles.td}>
                          <div style={{ display: 'flex', gap: '0.4rem' }}>
                            <button
                              onClick={() => handleOpenJsonViewer(req, 'adhesion')}
                              className="btn-secondary"
                              style={{ padding: '0.35rem 0.65rem', fontSize: '0.72rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                              title="Inspect contract credential signed by the participant"
                            >
                              <Eye size={12} />
                              <span>View Contract</span>
                            </button>

                            {req.status === 'Pending' && (
                              <>
                                {didWeb && didWeb.toLowerCase() === "did:web:13b6741095839bc702d464af5d1b62272273c01e.zertifier.com" ? (
                                  <button
                                    onClick={() => approveDataSpaceAdhesion(req.id)}
                                    className="btn-cyan"
                                    style={{ padding: '0.35rem 0.75rem', fontSize: '0.72rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                                  >
                                    <Check size={12} />
                                    <span>Approve & Co-sign</span>
                                  </button>
                                ) : (
                                  <span style={{
                                    fontSize: '0.7rem',
                                    color: '#ef4444',
                                    backgroundColor: 'rgba(239, 68, 68, 0.05)',
                                    border: '1px solid rgba(239, 68, 68, 0.15)',
                                    borderRadius: '4px',
                                    padding: '0.25rem 0.5rem',
                                    fontWeight: '700',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.2rem'
                                  }}>
                                    <XCircle size={10} />
                                    <span>Not Accredited (Governance)</span>
                                  </span>
                                )}
                                <button
                                  onClick={() => rejectDataSpaceAdhesion(req.id)}
                                  className="btn-secondary"
                                  style={{ padding: '0.35rem 0.65rem', fontSize: '0.72rem', display: 'flex', alignItems: 'center', gap: '0.25rem', borderColor: 'rgba(239,68,68,0.2)', color: '#ef4444' }}
                                >
                                  <XCircle size={12} />
                                  <span>Reject</span>
                                </button>
                              </>
                            )}

                            {req.status === 'Approved' && req.govApprovalVC && (
                              <button
                                onClick={() => handleOpenJsonViewer(req, 'approval')}
                                className="btn-secondary"
                                style={{ padding: '0.35rem 0.65rem', fontSize: '0.72rem', display: 'flex', alignItems: 'center', gap: '0.25rem', borderColor: 'rgba(6,182,212,0.2)', color: '#06b6d4' }}
                              >
                                <Award size={12} />
                                <span>View Approval</span>
                              </button>
                            )}

                            <button
                              onClick={() => deleteAdhesionRequest(req.id)}
                              style={{ ...styles.miniBtn, border: 'none', background: 'transparent', padding: '0.35rem', color: '#ef4444' }}
                              title="Delete request from list"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
      </div>
    )}

      {/* JSON-LD VC Modal Viewer Overlay */}
      {viewingRequest && (
        <div style={styles.modalOverlay} onClick={() => setViewingRequest(null)}>
          <div 
            className="glass-panel" 
            style={styles.modalContent} 
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '1rem', marginBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{
                  width: '36px', height: '36px', borderRadius: '50%',
                  background: viewingVCType === 'approval' ? 'rgba(6,182,212,0.1)' : 'rgba(139,92,246,0.1)',
                  border: viewingVCType === 'approval' ? '1px solid rgba(6,182,212,0.2)' : '1px solid rgba(139,92,246,0.2)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  {viewingVCType === 'approval' ? <Award size={18} style={{ color: '#06b6d4' }} /> : <FileCode size={18} style={{ color: 'hsl(var(--color-primary))' }} />}
                </div>
                <div>
                  <h3 style={{ fontSize: '1.2rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                    {viewingVCType === 'approval' ? 'Verifiable Credential of Approval' : 'Verifiable Credential of Adhesion'}
                  </h3>
                  <span style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))' }}>
                    {viewingVCType === 'approval' ? 'Issued by: did:web:13b6741095839bc702d464af5d1b62272273c01e.zertifier.com' : `Issued by: ${viewingRequest.participantDid}`}
                  </span>
                </div>
              </div>
              <button 
                onClick={() => setViewingRequest(null)}
                style={{ background: 'transparent', border: 'none', color: 'hsl(var(--color-text-muted))', cursor: 'pointer', padding: '0.25rem', display: 'flex', alignItems: 'center' }}
              >
                <XCircle size={18} />
              </button>
            </div>

            {/* Modal Body / Code viewer */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-secondary))', fontWeight: '600' }}>
                  W3C VERIFIABLE CREDENTIAL FORMAT (JSON-LD)
                </span>
                <button
                  onClick={() => copyToClipboard(JSON.stringify(viewingVCType === 'approval' ? viewingRequest.govApprovalVC : viewingRequest.adhesionVC, null, 2))}
                  className="btn-secondary"
                  style={{ padding: '0.35rem 0.75rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                >
                  {copiedVC ? <Check size={12} style={{ color: '#10b981' }} /> : <Copy size={12} />}
                  <span>{copiedVC ? 'Copied' : 'Copy JSON'}</span>
                </button>
              </div>

              <pre style={styles.codeBlock} className="mono-display">
                {JSON.stringify(viewingVCType === 'approval' ? viewingRequest.govApprovalVC : viewingRequest.adhesionVC, null, 2)}
              </pre>
            </div>

            {/* Modal Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border-color)', paddingTop: '1rem', marginTop: '1.25rem' }}>
              <button
                type="button"
                className="btn-secondary"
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

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '0.5rem',
  },
  title: {
    fontSize: '2rem',
    fontWeight: '800',
    fontFamily: 'var(--font-display)',
    marginBottom: '0.5rem',
  },
  subtitle: {
    color: 'hsl(var(--color-text-secondary))',
    fontSize: '1rem',
  },
  tabContainer: {
    display: 'flex',
    gap: '0.5rem',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '1px',
    marginBottom: '0.5rem',
  },
  tabBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    padding: '0.75rem 1.25rem',
    background: 'transparent',
    border: 'none',
    borderBottom: '2px solid transparent',
    color: 'hsl(var(--color-text-muted))',
    fontSize: '0.88rem',
    fontWeight: '700',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
    outline: 'none',
  },
  tabBtnActive: {
    color: 'hsl(var(--color-text-primary))',
    borderBottom: '2px solid hsl(var(--color-primary))',
  },
  badgeCount: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '16px',
    height: '16px',
    borderRadius: '50%',
    backgroundColor: '#ef4444',
    color: '#ffffff',
    fontSize: '0.65rem',
    fontWeight: '800',
    marginLeft: '0.25rem',
  },
  grid: {
    display: 'flex',
    gap: '1.5rem',
    flexWrap: 'wrap',
  },
  card: {
    padding: '1.5rem',
    display: 'flex',
    flexDirection: 'column',
  },
  cardTitle: {
    fontSize: '1.05rem',
    fontWeight: '800',
    fontFamily: 'var(--font-display)',
    color: 'hsl(var(--color-text-primary))',
    marginBottom: '1rem',
  },
  selectorGrid: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
  },
  spaceSelectorCard: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    width: '100%',
    padding: '1rem',
    borderRadius: '10px',
    border: '1px solid var(--border-color)',
    background: 'rgba(255,255,255,0.01)',
    textAlign: 'left',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
  },
  spaceSelectorCardActive: {
    borderColor: 'hsl(var(--color-primary))',
    background: 'rgba(139, 92, 246, 0.04)',
    boxShadow: '0 0 15px rgba(139, 92, 246, 0.05)',
  },
  spaceSelectorName: {
    fontSize: '0.92rem',
    fontWeight: '800',
    color: 'hsl(var(--color-text-primary))',
  },
  spaceSelectorDesc: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-secondary))',
    marginTop: '0.35rem',
    lineHeight: '1.4',
  },
  dotIndicator: {
    width: '6px',
    height: '6px',
    borderRadius: '50%',
    backgroundColor: 'hsl(var(--color-primary))',
    boxShadow: '0 0 8px hsl(var(--color-primary))',
  },
  legalStamp: {
    fontSize: '0.65rem',
    fontWeight: '800',
    letterSpacing: '0.05em',
    color: '#06b6d4',
    padding: '0.2rem 0.5rem',
    borderRadius: '4px',
    backgroundColor: 'rgba(6, 182, 212, 0.08)',
    border: '1px solid rgba(6, 182, 212, 0.15)',
  },
  contractViewer: {
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '10px',
    padding: '1.25rem',
    maxHeight: '220px',
    overflowY: 'auto',
    marginBottom: '1.25rem',
  },
  contractText: {
    fontSize: '0.8rem',
    lineHeight: '1.5',
    color: 'hsl(var(--color-text-secondary))',
    fontFamily: 'var(--font-sans)',
    whiteSpace: 'pre-wrap',
    margin: 0,
  },
  actionBox: {
    marginTop: 'auto',
  },
  warningBox: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    background: 'rgba(251, 191, 36, 0.05)',
    border: '1px solid rgba(251, 191, 36, 0.15)',
    borderRadius: '8px',
    padding: '0.75rem 1rem',
    color: '#fbbf24',
    fontSize: '0.78rem',
    lineHeight: '1.4',
  },
  dangerBox: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    background: 'rgba(239, 68, 68, 0.05)',
    border: '1px solid rgba(239, 68, 68, 0.15)',
    borderRadius: '8px',
    padding: '0.75rem 1rem',
    color: '#f87171',
    fontSize: '0.78rem',
    lineHeight: '1.45',
  },
  statusDisplayCard: {
    background: 'rgba(255,255,255,0.01)',
    border: '1px solid var(--border-color)',
    borderRadius: '8px',
    padding: '1rem',
  },
  actionBtn: {
    flex: 1,
    padding: '0.45rem',
    fontSize: '0.75rem',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.3rem',
  },
  emptyState: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '2.5rem 1rem',
    textAlign: 'center',
  },
  historyCard: {
    background: 'rgba(255,255,255,0.01)',
    border: '1px solid var(--border-color)',
    borderRadius: '8px',
    padding: '0.85rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
  },
  historySpaceName: {
    display: 'block',
    fontSize: '0.85rem',
    fontWeight: '800',
    color: 'hsl(var(--color-text-primary))',
  },
  historyTime: {
    display: 'block',
    fontSize: '0.68rem',
    color: 'hsl(var(--color-text-muted))',
    marginTop: '0.1rem',
  },
  statusBadge: {
    fontSize: '0.62rem',
    fontWeight: '800',
    padding: '0.2rem 0.5rem',
    borderRadius: '4px',
  },
  miniBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.25rem',
    padding: '0.3rem 0.5rem',
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '4px',
    fontSize: '0.7rem',
    color: 'hsl(var(--color-text-secondary))',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '0.8rem',
    textAlign: 'left',
    marginTop: '0.5rem',
  },
  th: {
    padding: '0.75rem 1rem',
    color: 'hsl(var(--color-text-secondary))',
    borderBottom: '2px solid var(--border-color)',
    fontWeight: '700',
    fontSize: '0.75rem',
    textTransform: 'uppercase',
  },
  tr: {
    borderBottom: '1px solid var(--border-color)',
    transition: 'background-color 0.15s ease',
  },
  td: {
    padding: '1rem',
    verticalAlign: 'middle',
  },
  tableDid: {
    fontWeight: '700',
    color: 'hsl(var(--color-text-primary))',
    maxWidth: '180px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    display: 'block',
    fontFamily: 'var(--font-mono)',
    fontSize: '0.78rem',
  },
  tableAddress: {
    fontSize: '0.68rem',
    color: 'hsl(var(--color-text-muted))',
    fontFamily: 'var(--font-mono)',
    marginTop: '0.1rem',
    display: 'block',
  },
  tableSpaceName: {
    fontWeight: '800',
    fontSize: '0.85rem',
    color: '#06b6d4',
  },
  tableTime: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-secondary))',
  },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    backdropFilter: 'blur(4px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99999,
  },
  modalContent: {
    width: '90%',
    maxWidth: '750px',
    padding: '1.5rem',
    display: 'flex',
    flexDirection: 'column',
    boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.3), 0 10px 10px -5px rgba(0, 0, 0, 0.2)',
  },
  codeBlock: {
    backgroundColor: 'var(--bg-mono)',
    color: 'var(--color-code-panel)',
    border: '1px solid var(--border-code-panel)',
    padding: '1rem',
    borderRadius: '8px',
    fontSize: '0.75rem',
    overflowX: 'auto',
    maxHeight: '340px',
    margin: 0,
  }
};
