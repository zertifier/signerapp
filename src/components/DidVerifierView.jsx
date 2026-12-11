import React, { useState, useEffect } from 'react';
import confetti from 'canvas-confetti';
import {
  ShieldCheck, Search, CheckCircle2, XCircle, RefreshCw, ExternalLink,
  Globe, Award, AlertTriangle, FileCheck2, ShieldAlert, ChevronDown, ChevronUp,
  Landmark, Clock
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ZERTIFIER_DANUBE_CREDENTIALS } from '../services/crypto';

export default function DidVerifierView() {
  const { didWeb } = useApp();

  const [inputDid, setInputDid] = useState(didWeb || ZERTIFIER_DANUBE_CREDENTIALS.did);
  const [isChecking, setIsChecking] = useState(false);
  const [report, setReport] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [showMoreInfo, setShowMoreInfo] = useState(false);

  useEffect(() => {
    if (didWeb && !inputDid) {
      setInputDid(didWeb);
    }
  }, [didWeb, inputDid]);

  const handleVerify = async (e) => {
    if (e) e.preventDefault();
    const targetDid = (inputDid || '').trim();
    if (!targetDid || !targetDid.startsWith('did:web:')) {
      setErrorMsg('Please enter a valid did:web identifier (e.g. did:web:zertifier.com:docs:danube:zertifier:main)');
      return;
    }

    setIsChecking(true);
    setErrorMsg('');
    setReport(null);
    setShowMoreInfo(false);

    try {
      const res = await fetch('/api/verify-did-certification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ did: targetDid })
      });
      const data = await res.json();
      if (!data.success) {
        setErrorMsg(data.message || 'Verification could not be completed.');
      } else {
        setReport(data);
        if (data.certified) {
          try {
            confetti({
              particleCount: 110,
              spread: 80,
              origin: { y: 0.6 },
              zIndex: 100000
            });
            setTimeout(() => {
              confetti({
                particleCount: 65,
                angle: 60,
                spread: 60,
                origin: { x: 0, y: 0.65 },
                zIndex: 100000
              });
              confetti({
                particleCount: 65,
                angle: 120,
                spread: 60,
                origin: { x: 1, y: 0.65 },
                zIndex: 100000
              });
            }, 220);
          } catch {}
        }
      }
    } catch (err) {
      setErrorMsg(`Connection error with the verification server: ${err.message}`);
    } finally {
      setIsChecking(false);
    }
  };

  return (
    <div style={{
      maxWidth: '900px',
      width: '100%',
      margin: '0 auto',
      display: 'flex',
      flexDirection: 'column',
      gap: '1.5rem',
      paddingBottom: '2rem'
    }}>
      {/* Clean Hero Header */}
      <div style={{ textAlign: 'center', paddingTop: '0.5rem' }}>
        <div style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.4rem',
          padding: '0.25rem 0.75rem',
          borderRadius: '999px',
          background: 'rgba(16, 185, 129, 0.1)',
          border: '1px solid rgba(16, 185, 129, 0.28)',
          color: '#059669',
          fontSize: '0.72rem',
          fontWeight: '800',
          letterSpacing: '0.05em',
          textTransform: 'uppercase',
          marginBottom: '0.75rem'
        }}>
          <ShieldCheck size={13} />
          <span>Gaia-X Danube · Basic Functions v3</span>
        </div>
        <h1 style={{
          fontSize: '1.9rem',
          fontWeight: '800',
          fontFamily: 'var(--font-display)',
          margin: '0 0 0.4rem',
          letterSpacing: '-0.02em'
        }}>
          DID Certification Verifier
        </h1>
        <p style={{
          color: 'hsl(var(--color-text-secondary))',
          fontSize: '0.92rem',
          margin: 0
        }}>
          Check in real time whether a <code>did:web</code> is certified by an official Gaia-X Clearing House.
        </p>
      </div>

      {/* Unified Search Bar */}
      <form onSubmit={handleVerify} style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
        <div
          className="glass-panel"
          style={{
            padding: '0.5rem',
            borderRadius: '14px',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            flexWrap: 'wrap',
            boxShadow: '0 8px 24px -10px rgba(15, 23, 42, 0.08)'
          }}
        >
          <input
            type="text"
            className="mono-display"
            value={inputDid}
            onChange={(e) => setInputDid(e.target.value)}
            placeholder="did:web:zertifier.com:docs:danube:zertifier:main"
            aria-label="Participant DID (did:web)"
            style={{
              flex: '1 1 320px',
              border: 'none',
              outline: 'none',
              background: 'transparent',
              padding: '0.65rem 0.9rem',
              fontSize: '0.9rem',
              color: 'hsl(var(--color-text-primary))'
            }}
          />
          <button
            type="submit"
            disabled={isChecking}
            className="btn-primary"
            style={{
              height: '44px',
              padding: '0 1.4rem',
              borderRadius: '10px',
              fontSize: '0.86rem',
              fontWeight: '700',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              cursor: isChecking ? 'wait' : 'pointer',
              background: 'linear-gradient(135deg, #059669 0%, #0284c7 100%)',
              border: 'none',
              flexShrink: 0
            }}
          >
            {isChecking ? (
              <>
                <RefreshCw size={15} style={{ animation: 'spin 1s linear infinite' }} />
                <span>Verifying...</span>
              </>
            ) : (
              <>
                <Search size={15} />
                <span>Verify</span>
              </>
            )}
          </button>
        </div>

        {errorMsg && (
          <div style={{
            padding: '0.75rem 1rem',
            borderRadius: '10px',
            background: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            color: '#b91c1c',
            fontSize: '0.82rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem'
          }}>
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
            <span>{errorMsg}</span>
          </div>
        )}
      </form>

      {/* Result Section */}
      {report && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Primary Verdict Card — Focused & Scannable */}
          <div
            className="glass-panel"
            style={{
              borderRadius: '16px',
              padding: '1.5rem 1.75rem',
              border: report.certified ? '1px solid rgba(16, 185, 129, 0.38)' : '1px solid rgba(239, 68, 68, 0.38)',
              borderTop: report.certified ? '4px solid #10b981' : '4px solid #ef4444',
              background: report.certified
                ? 'linear-gradient(135deg, rgba(16, 185, 129, 0.07) 0%, rgba(255, 255, 255, 0.96) 60%)'
                : 'linear-gradient(135deg, rgba(239, 68, 68, 0.07) 0%, rgba(255, 255, 255, 0.96) 60%)',
              boxShadow: '0 12px 28px -12px rgba(15, 23, 42, 0.1)',
              display: 'flex',
              flexDirection: 'column',
              gap: '1.25rem'
            }}
          >
            {/* Status Row */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <div style={{
                width: '48px',
                height: '48px',
                borderRadius: '12px',
                background: report.certified
                  ? 'linear-gradient(135deg, #10b981 0%, #059669 100%)'
                  : 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
                flexShrink: 0
              }}>
                {report.certified ? <ShieldCheck size={26} /> : <ShieldAlert size={26} />}
              </div>
              <div style={{ flex: 1, minWidth: '220px' }}>
                <h2 style={{
                  margin: 0,
                  fontSize: '1.2rem',
                  fontWeight: '800',
                  fontFamily: 'var(--font-display)',
                  color: report.certified ? '#065f46' : '#991b1b'
                }}>
                  {report.isAccreditedIssuer
                    ? `Accredited Gaia-X Trusted Issuer (${(report.trustedIssuerMatch?.roles || []).map(r => r.role).join(', ')})`
                    : report.certified
                      ? 'Certified by Gaia-X Clearing House'
                      : 'Not Certified by Clearing House'}
                </h2>
                <code className="mono-display" style={{ fontSize: '0.78rem', color: '#475569', wordBreak: 'break-all' }}>
                  {report.did}
                </code>
              </div>
            </div>

            {/* 3 Essential Facts — Clean Horizontal Rows */}
            {report.complianceSummary && (
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                width: '100%'
              }}>
                <div style={{
                  background: '#ffffff',
                  border: '1px solid rgba(148, 163, 184, 0.22)',
                  borderRadius: '10px',
                  padding: '0.7rem 1rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.75rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.72rem', color: '#64748b', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    <Landmark size={14} style={{ color: '#0284c7' }} />
                    <span>Clearing House</span>
                  </div>
                  <code style={{ fontSize: '0.8rem', fontWeight: '700', color: '#0369a1', wordBreak: 'break-all' }}>
                    {report.complianceSummary.issuer}
                  </code>
                </div>

                <div style={{
                  background: '#ffffff',
                  border: '1px solid rgba(148, 163, 184, 0.22)',
                  borderRadius: '10px',
                  padding: '0.7rem 1rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.75rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.72rem', color: '#64748b', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    <Award size={14} style={{ color: '#10b981' }} />
                    <span>Compliance</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.82rem', fontWeight: '800', color: '#047857' }}>
                      {(report.complianceSummary.type || []).filter(t => t !== 'VerifiableCredential').join(', ')} · {report.complianceSummary.labelLevel || 'SC'}
                    </span>
                    <span style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: '600' }}>
                      ({report.complianceSummary.rulesVersion || 'CD4.0.0'} · Engine {report.complianceSummary.engineVersion || '—'})
                    </span>
                  </div>
                </div>

                <div style={{
                  background: '#ffffff',
                  border: '1px solid rgba(148, 163, 184, 0.22)',
                  borderRadius: '10px',
                  padding: '0.7rem 1rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.75rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.72rem', color: '#64748b', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    <Clock size={14} style={{ color: '#6366f1' }} />
                    <span>Valid Until</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.86rem', fontWeight: '800', color: '#047857' }}>
                      {report.complianceSummary.validUntil ? new Date(report.complianceSummary.validUntil).toLocaleDateString('en-GB') : '—'}
                    </span>
                    <span style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: '600' }}>
                      (Issued {report.complianceSummary.validFrom ? new Date(report.complianceSummary.validFrom).toLocaleDateString('en-GB') : '—'})
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Compact 3-Check Summary Strip */}
            <div style={{
              display: 'flex',
              gap: '0.55rem',
              flexWrap: 'wrap',
              paddingTop: '0.75rem',
              borderTop: '1px solid rgba(148, 163, 184, 0.18)'
            }}>
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                padding: '0.28rem 0.65rem',
                borderRadius: '999px',
                fontSize: '0.73rem',
                fontWeight: '700',
                background: report.didValid ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                color: report.didValid ? '#047857' : '#b91c1c'
              }}>
                {report.didValid ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                DID Valid ({report.scores.did})
              </span>

              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                padding: '0.28rem 0.65rem',
                borderRadius: '999px',
                fontSize: '0.73rem',
                fontWeight: '700',
                background: report.certified ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                color: report.certified ? '#047857' : '#b91c1c'
              }}>
                {report.certified ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                {report.isAccreditedIssuer ? 'Trusted Issuer Accredited' : `Compliance Trusted (${report.scores.compliance})`}
              </span>

              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
                padding: '0.28rem 0.65rem',
                borderRadius: '999px',
                fontSize: '0.73rem',
                fontWeight: '700',
                background: 'rgba(99, 102, 241, 0.1)',
                color: '#4338ca'
              }}>
                <Globe size={12} />
                Trust Anchors ({report.scores.trustAnchor})
              </span>
            </div>
          </div>

          {/* Collapsible "More information" Drawer */}
          <button
            type="button"
            onClick={() => setShowMoreInfo(prev => !prev)}
            className="glass-panel"
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0.85rem 1.25rem',
              cursor: 'pointer',
              background: 'hsl(var(--bg-card))',
              border: '1px solid var(--border-color)',
              borderRadius: '12px',
              color: 'hsl(var(--color-text-primary))',
              fontWeight: '700',
              fontSize: '0.88rem',
              textAlign: 'left'
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
              <FileCheck2 size={17} style={{ color: '#0284c7' }} />
              <span>More information</span>
              <span style={{ fontSize: '0.74rem', fontWeight: '500', color: 'hsl(var(--color-text-muted))' }}>
                Hosting paths · Basic Functions v3 · Trust Anchors v2
              </span>
            </span>
            {showMoreInfo ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
          </button>

          {showMoreInfo && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {/* Exact Hosting Paths */}
              <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700' }}>Verified Hosting Paths</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.76rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <strong style={{ minWidth: '110px', color: '#475569' }}>did.json:</strong>
                    <a href={report.didUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#0369a1', fontFamily: 'var(--font-mono)', textDecoration: 'underline', wordBreak: 'break-all', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                      {report.didUrl} ({report.didDocStatus || 'err'}) <ExternalLink size={11} />
                    </a>
                  </div>
                  {report.isAccreditedIssuer ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <strong style={{ minWidth: '110px', color: '#475569' }}>trusted-issuers:</strong>
                      <a href={report.trustedIssuerMatch?.registryUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#059669', fontFamily: 'var(--font-mono)', textDecoration: 'underline', wordBreak: 'break-all', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        {report.trustedIssuerMatch?.registryUrl} (200) <ExternalLink size={11} />
                      </a>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <strong style={{ minWidth: '110px', color: '#475569' }}>compliance.jwt:</strong>
                      <a href={report.complianceUrl} target="_blank" rel="noopener noreferrer" style={{ color: report.complianceFetchStatus === 200 ? '#0369a1' : '#dc2626', fontFamily: 'var(--font-mono)', textDecoration: 'underline', wordBreak: 'break-all', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                        {report.complianceUrl} ({report.complianceFetchStatus || 'err'}) <ExternalLink size={11} />
                      </a>
                    </div>
                  )}
                </div>
              </div>

              {/* Basic Functions v3 */}
              <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700' }}>Basic Functions v3 (3 nodes)</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {(report.basicFunctionsResults || []).map(node => (
                    <div
                      key={node.id}
                      style={{
                        padding: '0.75rem 0.95rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-color)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.6rem'
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: '700', fontSize: '0.84rem' }}>{node.name}</div>
                        <code style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))' }}>{node.endpoint}</code>
                      </div>
                      <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                        <span className={`badge ${node.didVerify?.valid ? 'badge-success' : ''}`} style={{ fontSize: '0.7rem', ...(!node.didVerify?.valid ? { background: 'rgba(239,68,68,0.12)', color: '#dc2626' } : {}) }}>
                          DID: {node.didVerify?.valid ? 'VALID' : `FAIL (${node.didVerify?.status || 'err'})`}
                        </span>
                        {!report.isAccreditedIssuer && (
                          <span className={`badge ${node.complianceVerify?.valid ? 'badge-success' : ''}`} style={{ fontSize: '0.7rem', ...(!node.complianceVerify?.valid ? { background: 'rgba(239,68,68,0.12)', color: '#dc2626' } : {}) }}>
                            Compliance: {node.complianceVerify?.valid ? 'TRUSTED' : `INVALID (${node.complianceVerify?.status || 'err'})`}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Trust Anchor Registries v2 */}
              <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700' }}>Trust Anchor Registries v2 ({report.scores.trustAnchor})</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', width: '100%' }}>
                  {(report.trustAnchorResults || []).map(reg => (
                    <div
                      key={reg.id}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: '0.75rem 0.95rem',
                        borderRadius: '8px',
                        border: reg.ok ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(239, 68, 68, 0.3)',
                        background: reg.ok ? 'rgba(16, 185, 129, 0.04)' : 'rgba(239, 68, 68, 0.04)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.6rem'
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: '700', fontSize: '0.84rem' }}>{reg.name}</div>
                        <div style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>{reg.endpoint}</div>
                      </div>
                      <span className={`badge ${reg.ok ? 'badge-success' : ''}`} style={{ fontSize: '0.7rem', fontWeight: '700', ...(!reg.ok ? { background: 'rgba(239,68,68,0.12)', color: '#dc2626' } : {}) }}>
                        {reg.ok ? '200 OK (true)' : `ERR (${reg.status || 'net'})`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Certified Credentials */}
              {report.complianceSummary?.compliantCredentials?.length > 0 && (
                <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700' }}>Certified Credentials</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                    {report.complianceSummary.compliantCredentials.map((cc, idx) => (
                      <div key={idx} style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-color)', fontSize: '0.74rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                          <span className="badge badge-primary" style={{ fontSize: '0.68rem' }}>{cc['gx:credentialType']}</span>
                          <a href={cc.id} target="_blank" rel="noopener noreferrer" style={{ color: '#0369a1', fontFamily: 'var(--font-mono)', textDecoration: 'underline', wordBreak: 'break-all' }}>
                            {cc.id}
                          </a>
                        </div>
                        {cc.digestSRI && (
                          <div style={{ fontSize: '0.66rem', color: 'hsl(var(--color-text-muted))', fontFamily: 'var(--font-mono)', marginTop: '0.25rem', wordBreak: 'break-all' }}>
                            {cc.digestSRI}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
