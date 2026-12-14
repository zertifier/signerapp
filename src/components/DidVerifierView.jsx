import React, { useState } from 'react';
import {
  ShieldCheck, Search, CheckCircle2, XCircle, RefreshCw, ExternalLink, AlertTriangle, ShieldAlert
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ZERTIFIER_DANUBE_CREDENTIALS } from '../services/crypto';
import { decodeJwt, fetchPublishedCredentialSet, locationFromDid } from '../services/credentialSet';
import { fetchPublicText as fetchText, resolveDidDocument } from '../services/api';
import { celebrate } from '../services/confetti';

/**
 * Checks the set published for a credentials DID (did:web:<domain>, or the legacy
 * did:web:<domain>:credentials:<n>), in the browser: did.json, cert.pem, every
 * signature, the notary credential and compliance.jwt (signed by a listed Clearing House for this
 * set). Only public files are read, through /signerapp/api/resolve; nothing is submitted anywhere.
 */
async function verifyPublishedDid(did, { notaries, clearingHouses }) {
  const location = locationFromDid(did);
  const checks = [];
  let compliance = null;
  try {
    const set = await fetchPublishedCredentialSet(location, { fetchText, resolveDidDocument, notaries, clearingHouses });
    checks.push({ name: 'did.json and cert.pem', ok: true, detail: `${location.didJsonUrl} names ${did}; cert.pem holds its key ${location.kid} and has not expired` });
    checks.push({ name: 'legalPerson.jwt, termsAndConditions.jwt, verifiablePresentation.jwt', ok: true, detail: `Issued by ${did}; signatures verify with did.json; valid now; the presentation holds exactly the published files` });
    const notary = decodeJwt(set.jwts.legalRegistrationNumber).header.iss;
    checks.push({ name: 'legalRegistrationNumber.jwt', ok: true, detail: `Issued by ${notaries.find(n => n.did === notary)?.name || notary}; verified with its live did.json, for this set` });
    // compliance.jwt is checked against this very set (issuer, signature, ids, digests, issued after the presentation).
    compliance = set.complianceInfo;
    if (compliance) {
      const cs = compliance.payload.credentialSubject || {};
      checks.push({
        name: 'compliance.jwt',
        ok: true,
        detail: `Signed by ${compliance.clearingHouse.name} for exactly these credentials (digests match); label ${cs['gx:labelLevel'] || 'n/a'}, rules ${cs['gx:rulesVersion'] || 'n/a'}; valid until ${compliance.payload.validUntil}`
      });
    } else {
      checks.push({ name: 'compliance.jwt', ok: false, detail: set.complianceError || 'not published' });
    }
  } catch (err) {
    checks.push({ name: 'Published credential set', ok: false, detail: err.message });
  }

  return {
    did,
    location,
    checks,
    compliance: compliance?.payload || null,
    certified: checks.every(c => c.ok)
  };
}

export default function DidVerifierView() {
  const { didWeb, notaries, clearingHouses } = useApp();

  const [inputDid, setInputDid] = useState(didWeb || ZERTIFIER_DANUBE_CREDENTIALS.did);
  const [isChecking, setIsChecking] = useState(false);
  const [report, setReport] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const handleVerify = async (e) => {
    if (e) e.preventDefault();
    const targetDid = (inputDid || '').trim();
    setErrorMsg('');
    setReport(null);
    let result;
    setIsChecking(true);
    try {
      result = await verifyPublishedDid(targetDid, { notaries, clearingHouses });
    } catch (err) {
      setErrorMsg(err.message);
      return;
    } finally {
      setIsChecking(false);
    }
    setReport(result);
    if (result.certified) celebrate();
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
          <span>Gaia-X Danube · published credential sets</span>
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
          Checks the files published for a <code>did:web:&lt;domain&gt;</code> (at <code>https://&lt;domain&gt;/.well-known/</code>, or an older <code>did:web:&lt;domain&gt;:credentials:&lt;n&gt;</code>): every signature, the notary credential and the Clearing House's compliance.jwt.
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
            placeholder="did:web:zertifier.com"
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

      {report && (
        <div
          className="glass-panel"
          style={{
            borderRadius: '16px',
            padding: '1.5rem 1.75rem',
            border: report.certified ? '1px solid rgba(16, 185, 129, 0.38)' : '1px solid rgba(239, 68, 68, 0.38)',
            borderTop: report.certified ? '4px solid #10b981' : '4px solid #ef4444',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.1rem'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
            <div style={{
              width: '48px',
              height: '48px',
              borderRadius: '12px',
              background: report.certified ? 'linear-gradient(135deg, #10b981 0%, #059669 100%)' : 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              flexShrink: 0
            }}>
              {report.certified ? <ShieldCheck size={26} /> : <ShieldAlert size={26} />}
            </div>
            <div style={{ flex: 1, minWidth: '220px' }}>
              <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: '800', fontFamily: 'var(--font-display)', color: report.certified ? '#065f46' : '#991b1b' }}>
                {report.certified ? 'Gaia-X compliant: every published file verifies' : 'Not verified'}
              </h2>
              <code className="mono-display" style={{ fontSize: '0.8rem', wordBreak: 'break-all' }}>{report.did}</code>
            </div>
            <a href={report.location.baseUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#0369a1', fontSize: '0.8rem', fontFamily: 'var(--font-mono)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
              {report.location.baseUrl} <ExternalLink size={11} />
            </a>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {report.checks.map((c, i) => (
              <div key={i} style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.6rem',
                padding: '0.6rem 0.8rem',
                borderRadius: '8px',
                border: `1px solid ${c.ok ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`
              }}>
                {c.ok ? <CheckCircle2 size={16} style={{ color: '#10b981', flexShrink: 0 }} /> : <XCircle size={16} style={{ color: '#ef4444', flexShrink: 0 }} />}
                <div>
                  <div style={{ fontWeight: '700', fontSize: '0.84rem' }}>{c.name}</div>
                  <div style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', wordBreak: 'break-word' }}>{c.detail}</div>
                </div>
              </div>
            ))}
          </div>

          {report.compliance?.credentialSubject?.['gx:compliantCredentials']?.length > 0 && (
            <div style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))' }}>
              <strong>Credentials covered by compliance.jwt:</strong>
              <ul style={{ margin: '0.35rem 0 0', paddingLeft: '1.2rem' }}>
                {report.compliance.credentialSubject['gx:compliantCredentials'].map(cc => (
                  <li key={cc.id}><code>{cc.id}</code> ({cc['gx:credentialType']})</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
