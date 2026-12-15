// P4 (wave 2): Josep's DID Certification Verifier (b4290ec), restored in place on HEAD's checks.
//
// "Certified" comes only from HEAD's local verification of the published set, in this browser:
// did.json, cert.pem, every signature, the notary credential and compliance.jwt signed by an
// allowlisted Clearing House for exactly these files (D22). The Basic Functions v3 nodes, the
// Trust Anchor registries v2 and the trusted-issuers list are asked through /signerapp/api/verify
// and shown as information with their n/m (m = allowlist size, N-V3); none of them, and no
// trusted-issuer membership, ever turns the verdict to Certified (N-V1, N-V2). Registry sync
// (verify op=health) and the VAT check (/signerapp/api/vat) run only on click.
import React, { useState, useEffect } from 'react';
import {
  ShieldCheck, Search, CheckCircle2, XCircle, RefreshCw, ExternalLink,
  Globe, Award, AlertTriangle, FileCheck2, ShieldAlert, ChevronDown, ChevronUp,
  Landmark, Clock, Info, Server, Building2
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ZERTIFIER_DANUBE_CREDENTIALS } from '../services/crypto';
import { credentialFileUrl, decodeJwt, fetchPublishedCredentialSet, locationFromDid } from '../services/credentialSet';
import { resolvePublic, resolveDidDocument } from '../services/api';
import { verify, bfValid, trustAnchorValid, score } from '../api/verify';
import { checkVat } from '../api/vat';
import { celebrate } from '../services/confetti';

const JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/**
 * A fetchText for fetchPublishedCredentialSet that keeps, per URL, the HTTP status the resolve
 * relay reported and the text of a 200, so the hosting paths show real statuses (I10) and the
 * remote checks reuse cert.pem and compliance.jwt instead of fetching them again.
 */
function recordingFetch(files) {
  return async (url) => {
    const seen = files[url];
    if (seen?.text !== undefined) return seen.text;
    // A file that already failed is not asked again (the relays allow two requests in flight).
    if (seen) throw new Error(`${url}: ${seen.error}`);
    let res;
    try {
      res = await resolvePublic(url);
    } catch (err) {
      files[url] = { status: 0, error: err.message };
      throw err;
    }
    if (res.rateLimited) {
      files[url] = { status: res.status, error: 'rate limited by the SignerApp backend' };
      throw new Error(`${url}: rate limited by the SignerApp backend (HTTP 429), try again in a moment`);
    }
    if (!res.ok) {
      files[url] = { status: res.status, error: `HTTP ${res.status}` };
      throw new Error(`${url}: HTTP ${res.status}`);
    }
    files[url] = { status: res.status, text: res.text };
    return res.text;
  };
}

/**
 * HEAD's local check of the set published for a credentials DID (did:web:<domain>:.well-known:danube:<org>:<sub>, or the legacy
 * did:web:<domain>:credentials:<n>): did.json, cert.pem, every signature, the notary credential and
 * compliance.jwt (signed by a listed Clearing House for this set). Only public files are read,
 * through /signerapp/api/resolve; nothing is submitted anywhere.
 */
async function verifyPublishedDid(did, { notaries, clearingHouses, fetchText, now }) {
  const checks = [];
  let compliance = null;
  let location;
  try {
    location = locationFromDid(did);
  } catch (err) {
    // Any other did:web (a notary, a Clearing House, did:web:<host>:v2...): there is no set to read,
    // so it cannot be certified here; the remote checks below still run for it, as information.
    checks.push({ name: 'Published credential set', ok: false, detail: err.message });
    return { location: null, checks, compliance };
  }
  try {
    const set = await fetchPublishedCredentialSet(location, { fetchText, resolveDidDocument, notaries, clearingHouses, now });
    checks.push({ name: 'did.json and cert.pem', ok: true, detail: `${location.didJsonUrl} names ${did}; cert.pem holds its key ${location.kid} and has not expired` });
    checks.push({ name: 'legalPerson.jwt, termsAndConditions.jwt, verifiablePresentation.jwt', ok: true, detail: `Issued by ${did}; signatures verify with did.json; valid now; the presentation holds exactly the published files` });
    const notary = decodeJwt(set.jwts.legalRegistrationNumber).header.iss;
    checks.push({ name: 'legalRegistrationNumber.jwt', ok: true, detail: `Issued by ${notaries.find(n => n.did === notary)?.name || notary}; verified with its live did.json, for this set` });
    // compliance.jwt is checked against this very set (issuer, signature, ids, digests, issued after the presentation).
    if (set.complianceInfo) {
      compliance = { payload: set.complianceInfo.payload, clearingHouse: set.complianceInfo.clearingHouse };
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
  return { location, checks, compliance };
}

/** A relay answer, or {error, status} when the relay did not answer; never throws. */
const settle = (promise) => promise.then(answer => answer, err => ({ error: err.message, status: err.status ?? 0 }));

const answered = (r) => Array.isArray(r?.results);

/**
 * The trusted-issuers list is a static file: asked once per session and reused by every Verify
 * (so a Verify costs three verify-relay requests). Only an answer the registry gave with 2xx is
 * kept; a failure is asked again next time.
 */
let trustedIssuersOnce = null;
function trustedIssuersList() {
  if (!trustedIssuersOnce) {
    trustedIssuersOnce = settle(verify('trusted-issuers', {})).then(answer => {
      if (!(answered(answer) && answer.results[0]?.ok)) trustedIssuersOnce = null;
      return answer;
    });
  }
  return trustedIssuersOnce;
}

/** The VAT number a published legalRegistrationNumber.jwt carries (gx:vatID), if any. */
function vatIdOf(lrnText) {
  try {
    const id = decodeJwt(lrnText).payload.credentialSubject?.['gx:vatID'];
    return typeof id === 'string' && /^[A-Za-z]{2}[A-Za-z0-9]{2,14}$/.test(id) ? id.toUpperCase() : null;
  } catch {
    return null;
  }
}

/**
 * The whole report for a DID: the local check, then (information only) Basic Functions v3 for the
 * DID and for compliance.jwt, the Trust Anchor registries for cert.pem and the trusted-issuers list.
 * Exported for the tests (test/ui/DidVerifierView.ui.test.mjs); `now` defaults to the clock.
 */
// eslint-disable-next-line react-refresh/only-export-components -- P4 owns only this file; a test hook, not used by other modules
export async function collectReport(did, { notaries, clearingHouses, now = new Date() }) {
  const files = {};
  const fetchText = recordingFetch(files);
  const local = await verifyPublishedDid(did, { notaries, clearingHouses, fetchText, now });
  const { location } = local;
  const optional = (url) => fetchText(url).then(t => t.trim(), () => null);
  const notASet = 'not a credential set DID, so no cert.pem or compliance.jwt was read';
  const certUrl = location ? credentialFileUrl(location, 'cert.pem') : null;
  const certPem = location ? await optional(certUrl) : null;
  const complianceJwt = location ? await optional(location.complianceVcId) : null;
  const [bfDid, bfVc, trustAnchor, trustedIssuers] = await Promise.all([
    settle(verify('bf-did', { did })),
    complianceJwt && JWT_RE.test(complianceJwt)
      ? settle(verify('bf-vc', { jwt: complianceJwt }))
      : Promise.resolve({ skipped: location ? `compliance.jwt not found at ${location.complianceVcId}` : notASet }),
    certPem && certPem.includes('-----BEGIN CERTIFICATE-----')
      ? settle(verify('resolve-trust-anchor', { certs: certPem }))
      : Promise.resolve({ skipped: location ? `cert.pem not found at ${certUrl}` : notASet }),
    trustedIssuersList()
  ]);
  const fileOf = (url) => ({ url, status: files[url]?.status ?? null, error: files[url]?.error ?? null });
  return {
    did,
    location,
    checks: local.checks,
    compliance: local.compliance,
    vatId: location && files[location.notaryVcId]?.text ? vatIdOf(files[location.notaryVcId].text) : null,
    hosting: location
      ? { didJson: fileOf(location.didJsonUrl), certPem: fileOf(certUrl), complianceJwt: fileOf(location.complianceVcId) }
      : null,
    remote: { bfDid, bfVc, trustAnchor, trustedIssuers }
  };
}
/** For the tests: forget the session's trusted-issuers answer. */
collectReport.forgetTrustedIssuers = () => { trustedIssuersOnce = null; };

/** His trusted-issuers match (b4 vite.config.js runDidCertificationCheck): role lists naming the DID's host/path. */
function trustedIssuerRoles(data, did) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  const didHostPath = String(did).replace(/^did:web:/, '').replace(/:/g, '/').toLowerCase();
  const roles = [];
  for (const [role, entries] of Object.entries(data)) {
    if (!Array.isArray(entries)) continue;
    const found = entries.find(entry => {
      const norm = String(entry).replace(/^https?:\/\//, '').replace(/\/+$/, '').toLowerCase();
      return norm === didHostPath || didHostPath.startsWith(norm + '/') || norm.startsWith(didHostPath + '/');
    });
    if (found) roles.push({ role, endpoint: String(found) });
  }
  return roles;
}

/** n/m of a relay answer, m = the allowlist size the relay reported (N-V3); '—' when it did not answer. */
const scoreOf = (r, pass) => (answered(r) ? score(r.results, r.total, pass) : '—');
const passing = (r, pass) => answered(r) && r.results.some(pass);
const dateOf = (v) => (v ? new Date(v).toLocaleDateString('en-GB') : '—');

const pillStyle = (good) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.3rem',
  padding: '0.28rem 0.65rem',
  borderRadius: '999px',
  fontSize: '0.73rem',
  fontWeight: '700',
  background: good ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
  color: good ? '#047857' : '#b91c1c'
});

const factRowStyle = {
  background: '#ffffff',
  border: '1px solid rgba(148, 163, 184, 0.22)',
  borderRadius: '10px',
  padding: '0.7rem 1rem',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '0.75rem'
};

const factLabelStyle = { display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.72rem', color: '#64748b', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.04em' };

const failBadge = { background: 'rgba(239,68,68,0.12)', color: '#dc2626' };

/** His indigo pill for an answer shown as information only. */
const infoPillStyle = { ...pillStyle(true), background: 'rgba(99, 102, 241, 0.1)', color: '#4338ca' };

/** The trusted-issuers row: what the list says, or that it did not answer (never "not listed" then, I10). */
function trustedIssuersText(tiResult, tiRoles) {
  const where = `trusted-issuers list on ${tiResult.upstream || '—'} (HTTP ${tiResult.status || 'err'})`;
  if (!(tiResult.ok && tiResult.data && typeof tiResult.data === 'object' && !Array.isArray(tiResult.data))) {
    return `${where} · no answer${tiResult.error ? ` (${tiResult.error})` : ''}`;
  }
  return `${where} · ${tiRoles.length > 0 ? `listed as ${tiRoles.map(r => r.role).join(', ')} (information only)` : 'not listed'}`;
}

const linkStyle = (good) => ({ color: good ? '#0369a1' : '#dc2626', fontFamily: 'var(--font-mono)', textDecoration: 'underline', wordBreak: 'break-all', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' });

/** One hosting path row: the URL and the HTTP status the resolve relay got for it. */
function HostingPath({ label, file }) {
  const good = file.status === 200;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
      <strong style={{ minWidth: '110px', color: '#475569' }}>{label}:</strong>
      <a href={file.url} target="_blank" rel="noopener noreferrer" className="max-lg:min-w-0 max-lg:min-h-10" style={linkStyle(good)}>
        {file.url} ({file.status || (file.error ? 'err' : 'not fetched')}) <ExternalLink size={11} />
      </a>
    </div>
  );
}

/**
 * The verdict card and the "More information" drawer for one report. The verdict is the local
 * check only; every remote figure is information (D22, N-V1, N-V2).
 */
export function VerifierReport({ report, showMoreInfo, onToggleMoreInfo }) {
  const certified = report.checks.length > 0 && report.checks.every(c => c.ok);
  const firstFailure = report.checks.find(c => !c.ok);
  const { bfDid, bfVc, trustAnchor, trustedIssuers } = report.remote;
  const tiResult = answered(trustedIssuers) ? trustedIssuers.results[0] : null;
  const tiRoles = tiResult?.ok ? trustedIssuerRoles(tiResult.data, report.did) : [];
  // His badge rule (b4 vite.config.js: trustedIssuerMatch && validDidNodes.length > 0); information only.
  const accredited = tiRoles.length > 0 && passing(bfDid, bfValid);
  // Green only when compliance.jwt verified here for this set and the nodes accept it too (N-V2).
  const complianceGood = Boolean(report.compliance) && passing(bfVc, bfValid);
  const complianceInfo = !complianceGood && passing(bfVc, bfValid);
  const compliance = report.compliance;
  const cs = compliance?.payload?.credentialSubject || {};
  const compliantCredentials = Array.isArray(cs['gx:compliantCredentials']) ? cs['gx:compliantCredentials'] : [];
  const bfNodes = answered(bfDid) ? bfDid.results : answered(bfVc) ? bfVc.results : [];
  const bfTotal = answered(bfDid) ? bfDid.total : answered(bfVc) ? bfVc.total : null;
  const bfVcOf = (id) => (answered(bfVc) ? bfVc.results.find(r => r.id === id) : null);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {/* Primary Verdict Card — Focused & Scannable */}
      <div
        className="glass-panel max-sm:!p-4"
        style={{
          borderRadius: '16px',
          padding: '1.5rem 1.75rem',
          border: certified ? '1px solid rgba(16, 185, 129, 0.38)' : '1px solid rgba(239, 68, 68, 0.38)',
          borderTop: certified ? '4px solid #10b981' : '4px solid #ef4444',
          background: certified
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
            background: certified
              ? 'linear-gradient(135deg, #10b981 0%, #059669 100%)'
              : 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#ffffff',
            flexShrink: 0
          }}>
            {certified ? <ShieldCheck size={26} /> : <ShieldAlert size={26} />}
          </div>
          <div className="max-sm:!min-w-0 max-sm:!basis-[calc(100%-4.5rem)]" style={{ flex: 1, minWidth: '220px' }}>
            <h2 style={{
              margin: 0,
              fontSize: '1.2rem',
              fontWeight: '800',
              fontFamily: 'var(--font-display)',
              color: certified ? '#065f46' : '#991b1b'
            }}>
              {certified ? 'Certified by Gaia-X Clearing House' : 'Not Certified by Clearing House'}
            </h2>
            <code className="mono-display" style={{ fontSize: '0.78rem', color: '#475569', wordBreak: 'break-all' }}>
              {report.did}
            </code>
            {!certified && firstFailure && (
              <div style={{ fontSize: '0.78rem', color: '#991b1b', marginTop: '0.3rem', wordBreak: 'break-word' }}>
                {firstFailure.name}: {firstFailure.detail}
              </div>
            )}
          </div>
          {report.location && (
            <a href={report.location.baseUrl} target="_blank" rel="noopener noreferrer" className="max-lg:break-all max-lg:min-w-0 max-lg:min-h-10" style={{ color: '#0369a1', fontSize: '0.8rem', fontFamily: 'var(--font-mono)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
              {report.location.baseUrl} <ExternalLink size={11} />
            </a>
          )}
        </div>

        {/* 3 Essential Facts — from compliance.jwt as verified in this browser */}
        {compliance && (
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
            width: '100%'
          }}>
            <div style={factRowStyle}>
              <div style={factLabelStyle}>
                <Landmark size={14} style={{ color: '#0284c7' }} />
                <span className="max-lg:!text-xs">Clearing House</span>
              </div>
              <code style={{ fontSize: '0.8rem', fontWeight: '700', color: '#0369a1', wordBreak: 'break-all' }}>
                {compliance.clearingHouse?.name ? `${compliance.clearingHouse.name} · ` : ''}{compliance.payload.issuer}
              </code>
            </div>

            <div style={factRowStyle}>
              <div style={factLabelStyle}>
                <Award size={14} style={{ color: '#10b981' }} />
                <span className="max-lg:!text-xs">Compliance</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.82rem', fontWeight: '800', color: '#047857' }}>
                  {[].concat(compliance.payload.type || []).filter(t => t !== 'VerifiableCredential').join(', ')} · {cs['gx:labelLevel'] || '—'}
                </span>
                <span className="max-lg:!text-xs" style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: '600' }}>
                  ({cs['gx:rulesVersion'] || '—'} · Engine {cs['gx:engineVersion'] || '—'})
                </span>
              </div>
            </div>

            <div style={factRowStyle}>
              <div style={factLabelStyle}>
                <Clock size={14} style={{ color: '#6366f1' }} />
                <span className="max-lg:!text-xs">Valid Until</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.86rem', fontWeight: '800', color: '#047857' }}>
                  {dateOf(compliance.payload.validUntil)}
                </span>
                <span className="max-lg:!text-xs" style={{ fontSize: '0.74rem', color: '#64748b', fontWeight: '600' }}>
                  (Issued {dateOf(compliance.payload.validFrom)})
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Compact 3-Check Summary Strip (remote answers, information only) */}
        <div style={{
          display: 'flex',
          gap: '0.55rem',
          flexWrap: 'wrap',
          paddingTop: '0.75rem',
          borderTop: '1px solid rgba(148, 163, 184, 0.18)'
        }}>
          <span className="max-lg:!text-xs" style={pillStyle(passing(bfDid, bfValid))}>
            {passing(bfDid, bfValid) ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
            DID Valid ({scoreOf(bfDid, bfValid)})
          </span>

          <span className="max-lg:!text-xs" style={complianceInfo ? infoPillStyle : pillStyle(complianceGood)}>
            {complianceGood ? <CheckCircle2 size={12} /> : complianceInfo ? <Info size={12} /> : <XCircle size={12} />}
            Compliance Trusted ({scoreOf(bfVc, bfValid)})
          </span>

          <span className="max-lg:!text-xs" style={infoPillStyle}>
            <Globe size={12} />
            Trust Anchors ({scoreOf(trustAnchor, trustAnchorValid)})
          </span>

          {accredited && (
            <span className="max-lg:!text-xs" style={infoPillStyle}>
              <Info size={12} />
              Accredited Gaia-X Trusted Issuer ({tiRoles.map(r => r.role).join(', ')})
            </span>
          )}
        </div>
      </div>

      {/* Collapsible "More information" Drawer */}
      <button
        type="button"
        onClick={onToggleMoreInfo}
        className="glass-panel max-sm:!px-4 max-lg:gap-2"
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
        <span className="max-lg:flex-wrap" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
          <FileCheck2 size={17} style={{ color: '#0284c7' }} />
          <span>More information</span>
          <span className="max-lg:!text-xs" style={{ fontSize: '0.74rem', fontWeight: '500', color: 'hsl(var(--color-text-muted))' }}>
            Hosting paths · Basic Functions v3 · Trust Anchors v2
          </span>
        </span>
        {showMoreInfo ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
      </button>

      {showMoreInfo && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Local checks (HEAD): what the verdict is made of */}
          <div className="glass-panel max-sm:!p-4" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700' }}>Checked in this browser</h3>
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
                  <div className="max-lg:min-w-0">
                    <div className="max-lg:[overflow-wrap:anywhere]" style={{ fontWeight: '700', fontSize: '0.84rem' }}>{c.name}</div>
                    <div style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', wordBreak: 'break-word' }}>{c.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Exact Hosting Paths */}
          <div className="glass-panel max-sm:!p-4" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700' }}>Verified Hosting Paths</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.76rem' }}>
              {report.hosting ? (
                <>
                  <HostingPath label="did.json" file={report.hosting.didJson} />
                  <HostingPath label="cert.pem" file={report.hosting.certPem} />
                  <HostingPath label="compliance.jwt" file={report.hosting.complianceJwt} />
                </>
              ) : (
                <div className="max-lg:[overflow-wrap:anywhere]" style={{ color: 'hsl(var(--color-text-muted))' }}>
                  {report.did} is not a credential set DID: no published credential set was read for it.
                </div>
              )}
              {tiResult && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <strong style={{ minWidth: '110px', color: '#475569' }}>trusted-issuers:</strong>
                  <span style={{ color: tiResult.ok ? (tiRoles.length > 0 ? '#059669' : '#475569') : '#dc2626', fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>
                    {trustedIssuersText(tiResult, tiRoles)}
                  </span>
                </div>
              )}
              {!tiResult && trustedIssuers?.error && (
                <div className="max-lg:[overflow-wrap:anywhere]" style={{ color: '#dc2626' }}>trusted-issuers: {trustedIssuers.error}</div>
              )}
            </div>
          </div>

          {/* Basic Functions v3 */}
          <div className="glass-panel max-sm:!p-4" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700' }}>Basic Functions v3 ({bfTotal ?? '—'} nodes)</h3>
            {bfDid?.error && <div className="max-lg:[overflow-wrap:anywhere]" style={{ fontSize: '0.76rem', color: '#dc2626' }}>DID verification: {bfDid.error}</div>}
            {bfVc?.error && <div className="max-lg:[overflow-wrap:anywhere]" style={{ fontSize: '0.76rem', color: '#dc2626' }}>Compliance verification: {bfVc.error}</div>}
            {bfVc?.skipped && <div className="max-lg:[overflow-wrap:anywhere]" style={{ fontSize: '0.76rem', color: 'hsl(var(--color-text-muted))' }}>Compliance verification not asked: {bfVc.skipped}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {bfNodes.map(node => {
                const didNode = answered(bfDid) ? bfDid.results.find(r => r.id === node.id) : null;
                const vcNode = bfVcOf(node.id);
                return (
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
                    <div className="max-lg:min-w-0">
                      <div style={{ fontWeight: '700', fontSize: '0.84rem' }}>{node.name}</div>
                      <code className="max-lg:!text-xs max-lg:break-all" style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))' }}>{node.upstream}</code>
                    </div>
                    <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                      {didNode && (
                        <span className={`badge ${bfValid(didNode) ? 'badge-success' : ''} max-lg:!text-xs`} style={{ fontSize: '0.7rem', ...(!bfValid(didNode) ? failBadge : {}) }}>
                          DID: {bfValid(didNode) ? 'VALID' : `FAIL (${didNode.status || 'err'})`}
                        </span>
                      )}
                      {vcNode && (
                        <span className={`badge ${bfValid(vcNode) ? 'badge-success' : ''} max-lg:!text-xs`} style={{ fontSize: '0.7rem', ...(!bfValid(vcNode) ? failBadge : {}) }}>
                          Compliance: {bfValid(vcNode) ? 'TRUSTED' : `INVALID (${vcNode.status || 'err'})`}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Trust Anchor Registries v2 */}
          <div className="glass-panel max-sm:!p-4" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700' }}>Trust Anchor Registries v2 ({scoreOf(trustAnchor, trustAnchorValid)})</h3>
            {trustAnchor?.error && <div className="max-lg:[overflow-wrap:anywhere]" style={{ fontSize: '0.76rem', color: '#dc2626' }}>{trustAnchor.error}</div>}
            {trustAnchor?.skipped && <div className="max-lg:[overflow-wrap:anywhere]" style={{ fontSize: '0.76rem', color: 'hsl(var(--color-text-muted))' }}>Not asked: {trustAnchor.skipped}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', width: '100%' }}>
              {(answered(trustAnchor) ? trustAnchor.results : []).map(reg => {
                const ok = trustAnchorValid(reg);
                return (
                  <div
                    key={reg.id}
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '0.75rem 0.95rem',
                      borderRadius: '8px',
                      border: ok ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(239, 68, 68, 0.3)',
                      background: ok ? 'rgba(16, 185, 129, 0.04)' : 'rgba(239, 68, 68, 0.04)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.6rem'
                    }}
                  >
                    <div className="max-lg:!flex-[1_1_12rem]" style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: '700', fontSize: '0.84rem' }}>{reg.name}</div>
                      <div className="max-lg:!text-xs" style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>{reg.upstream}</div>
                    </div>
                    <span className={`badge ${ok ? 'badge-success' : ''} max-lg:!text-xs`} style={{ fontSize: '0.7rem', fontWeight: '700', ...(!ok ? failBadge : {}) }}>
                      {ok ? '200 OK (true)' : `ERR (${reg.status || 'net'})`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Certified Credentials (compliance.jwt as verified in this browser) */}
          {compliantCredentials.length > 0 && (
            <div className="glass-panel max-sm:!p-4" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700' }}>Certified Credentials</h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                {compliantCredentials.map((cc, idx) => (
                  <div key={idx} className="max-lg:!text-xs" style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-color)', fontSize: '0.74rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                      <span className="badge badge-primary max-lg:!text-xs" style={{ fontSize: '0.68rem' }}>{cc['gx:credentialType']}</span>
                      <a href={cc.id} target="_blank" rel="noopener noreferrer" className="max-lg:inline-flex max-lg:items-center max-lg:min-h-10 max-lg:min-w-0" style={{ color: '#0369a1', fontFamily: 'var(--font-mono)', textDecoration: 'underline', wordBreak: 'break-all' }}>
                        {cc.id}
                      </a>
                    </div>
                    {(cc.digestSRI || cc['gx:digestSRI']) && (
                      <div className="max-lg:!text-xs" style={{ fontSize: '0.66rem', color: 'hsl(var(--color-text-muted))', fontFamily: 'var(--font-mono)', marginTop: '0.25rem', wordBreak: 'break-all' }}>
                        {cc.digestSRI || cc['gx:digestSRI']}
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
  );
}

const KIND_LABELS = [
  ['notary', 'Notaries'],
  ['clearingHouse', 'Clearing Houses'],
  ['basicFunctions', 'Basic Functions v3'],
  ['registry', 'Trust Anchor Registries v2']
];

/** Registry sync (D22, J17): real health of every allowlisted node, on click; never edits an allowlist. */
export function RegistrySyncPanel({ sync, isSyncing, onSync }) {
  const results = sync?.results || [];
  return (
    <div className="glass-panel max-sm:!p-4" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
            <Server size={16} style={{ color: '#0284c7' }} /> Gaia-X Registry Sync
          </h3>
          <div style={{ fontSize: '0.76rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
            Asks every allowlisted notary, Clearing House, Basic Functions node and Trust Anchor registry whether it answers. The server keeps the answer for 10 minutes and never changes the allowlists.
          </div>
        </div>
        <button
          type="button"
          onClick={onSync}
          disabled={isSyncing}
          className="btn-secondary max-lg:min-h-10 max-sm:!w-full max-sm:justify-center"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', fontWeight: '700', cursor: isSyncing ? 'wait' : 'pointer' }}
        >
          <RefreshCw size={14} style={isSyncing ? { animation: 'spin 1s linear infinite' } : undefined} />
          <span>{isSyncing ? 'Syncing...' : 'Sync Registries'}</span>
        </button>
      </div>

      {sync?.error && (
        <div className="max-lg:!items-start" style={{ fontSize: '0.78rem', color: '#b91c1c', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <AlertTriangle size={14} className="max-lg:shrink-0 max-lg:mt-0.5" /> <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]">Registry sync failed: {sync.error}</span>
        </div>
      )}

      {sync && !sync.error && (
        <>
          <div className="max-lg:!text-xs" style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-muted))' }}>
            Last sync {sync.checkedAt ? new Date(sync.checkedAt).toLocaleTimeString() : '—'} · {score(results, sync.total, r => r.ok)} answering{sync.cached ? ' · from the server cache (at most 10 minutes old)' : ''}
          </div>
          {KIND_LABELS.map(([kind, label]) => {
            const group = results.filter(r => r.kind === kind);
            if (group.length === 0) return null;
            return (
              <div key={kind} style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <div className="max-lg:!text-xs" style={{ fontSize: '0.72rem', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.04em', color: '#64748b' }}>
                  {label} ({score(group, group.length, r => r.ok)})
                </div>
                {group.map(r => (
                  <div key={`${kind}-${r.id}`} style={{ padding: '0.5rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div className="max-lg:min-w-0">
                      <div style={{ fontWeight: '700', fontSize: '0.8rem' }}>{r.name}</div>
                      <code className="max-lg:!text-xs max-lg:break-all" style={{ fontSize: '0.68rem', color: 'hsl(var(--color-text-muted))' }}>{r.upstream}</code>
                    </div>
                    <span className={`badge ${r.ok ? 'badge-success' : ''} max-lg:!text-xs`} style={{ fontSize: '0.68rem', fontWeight: '700', ...(!r.ok ? failBadge : {}) }}>
                      {r.ok ? `UP (HTTP ${r.status})` : `DOWN (${r.status || 'net'})`}
                    </span>
                  </div>
                ))}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

/** VAT check (D22): VIES through /signerapp/api/vat; the answer shows its source and time (I10). */
export function VatCheckPanel({ initialVat, vat, isCheckingVat, onCheckVat }) {
  const [countryCode, setCountryCode] = useState(initialVat ? initialVat.slice(0, 2) : '');
  const [number, setNumber] = useState(initialVat ? initialVat.slice(2) : '');
  const answer = vat?.answer;
  const submit = (e) => {
    e.preventDefault();
    onCheckVat(countryCode, number);
  };
  return (
    <form onSubmit={submit} className="glass-panel max-sm:!p-4" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
      <div>
        <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
          <Building2 size={16} style={{ color: '#0284c7' }} /> VAT Number Check (VIES)
        </h3>
        <div style={{ fontSize: '0.76rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
          Asks the European Commission's VIES service, through the SignerApp server, whether a VAT number is registered. Information only: it does not change the verdict above.
        </div>
      </div>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="text"
          className="mono-display"
          value={countryCode}
          onChange={(e) => setCountryCode(e.target.value.toUpperCase().slice(0, 2))}
          placeholder="ES"
          aria-label="VAT country code"
          style={{ width: '4.5rem', padding: '0.55rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', fontSize: '0.86rem' }}
        />
        <input
          type="text"
          className="mono-display max-sm:![flex:1_1_8rem] max-sm:min-w-0"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          placeholder="B12345678"
          aria-label="VAT number"
          style={{ flex: '1 1 200px', padding: '0.55rem 0.7rem', borderRadius: '8px', border: '1px solid var(--border-color)', fontSize: '0.86rem' }}
        />
        <button
          type="submit"
          disabled={isCheckingVat || !countryCode || !number}
          className="btn-secondary max-lg:min-h-10 max-sm:!w-full max-sm:justify-center"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', fontWeight: '700', cursor: isCheckingVat ? 'wait' : 'pointer' }}
        >
          {isCheckingVat ? <RefreshCw size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Search size={14} />}
          <span>{isCheckingVat ? 'Checking...' : 'Check VAT'}</span>
        </button>
      </div>
      {vat?.error && (
        <div className="max-lg:!items-start" style={{ fontSize: '0.78rem', color: '#b91c1c', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <AlertTriangle size={14} className="max-lg:shrink-0 max-lg:mt-0.5" /> <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]">VAT check failed: {vat.error}</span>
        </div>
      )}
      {answer && (
        <div style={{ padding: '0.65rem 0.85rem', borderRadius: '8px', border: answer.valid ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(239, 68, 68, 0.35)', fontSize: '0.78rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          <span className="max-lg:!text-xs" style={{ ...pillStyle(answer.valid), alignSelf: 'flex-start' }}>
            {answer.valid ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
            {vat.checked} {answer.valid ? 'VALID (registered)' : 'NOT VALID'}
          </span>
          {answer.name && <div><strong>Name:</strong> {answer.name}</div>}
          {answer.address && <div className="max-lg:[overflow-wrap:anywhere]"><strong>Address:</strong> {answer.address}</div>}
          <div className="max-lg:!text-xs" style={{ color: 'hsl(var(--color-text-muted))', fontSize: '0.72rem' }}>
            Source: {answer.source}{answer.upstream ? ` (${answer.upstream})` : ''} · checked {answer.checkedAt ? new Date(answer.checkedAt).toLocaleString() : '—'}
          </div>
        </div>
      )}
    </form>
  );
}

export default function DidVerifierView() {
  const { didWeb, notaries, clearingHouses } = useApp();

  const [inputDid, setInputDid] = useState(didWeb || ZERTIFIER_DANUBE_CREDENTIALS.did);
  const [isChecking, setIsChecking] = useState(false);
  const [report, setReport] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [showMoreInfo, setShowMoreInfo] = useState(false);
  const [sync, setSync] = useState(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [vat, setVat] = useState(null);
  // The VAT number last prefilled from a report: the panel restarts only when a different one arrives.
  const [prefillVat, setPrefillVat] = useState(null);
  const [isCheckingVat, setIsCheckingVat] = useState(false);

  useEffect(() => {
    if (didWeb && !inputDid) {
      // His behaviour: an emptied field takes the loaded certificate's DID again.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setInputDid(didWeb);
    }
  }, [didWeb, inputDid]);

  const handleVerify = async (e) => {
    if (e) e.preventDefault();
    const targetDid = (inputDid || '').trim();
    if (!targetDid || !targetDid.startsWith('did:web:')) {
      setErrorMsg('Please enter a valid did:web identifier (e.g. did:web:zertifier.com:.well-known:danube:zertifier:main)');
      return;
    }

    setIsChecking(true);
    setErrorMsg('');
    setReport(null);
    setShowMoreInfo(false);

    let result;
    try {
      result = await collectReport(targetDid, { notaries, clearingHouses });
    } catch (err) {
      setErrorMsg(err.message);
      return;
    } finally {
      setIsChecking(false);
    }
    setReport(result);
    if (result.vatId && result.vatId !== prefillVat) {
      setPrefillVat(result.vatId);
      setVat(null);
    }
    // Confetti only for the local verdict (D22): never for a remote answer.
    if (result.checks.length > 0 && result.checks.every(c => c.ok)) {
      celebrate();
      setTimeout(() => {
        celebrate({ particleCount: 65, angle: 60, spread: 60, origin: { x: 0, y: 0.65 } });
        celebrate({ particleCount: 65, angle: 120, spread: 60, origin: { x: 1, y: 0.65 } });
      }, 220);
    }
  };

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      setSync(await verify('health', {}));
    } catch (err) {
      setSync({ error: err.message });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleCheckVat = async (countryCode, number) => {
    setIsCheckingVat(true);
    setVat(null);
    try {
      const answer = await checkVat(countryCode, number);
      setVat({ answer, checked: `${countryCode}${number}`.toUpperCase().replace(/[\s.\-/]/g, '') });
    } catch (err) {
      setVat({ error: err.message });
    } finally {
      setIsCheckingVat(false);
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
          <span className="max-lg:!text-xs">Gaia-X Danube · Basic Functions v3</span>
        </div>
        <h1 className="max-sm:!text-[1.5rem] max-sm:!leading-tight" style={{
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
            className="mono-display max-sm:![flex:1_1_100%] max-sm:min-w-0"
            value={inputDid}
            onChange={(e) => setInputDid(e.target.value)}
            placeholder="did:web:zertifier.com:.well-known:danube:zertifier:main"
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
            className="btn-primary max-sm:!w-full max-sm:justify-center"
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
          <div className="max-lg:!items-start" style={{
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
            <AlertTriangle size={16} className="max-lg:mt-px" style={{ flexShrink: 0 }} />
            <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]">{errorMsg}</span>
          </div>
        )}

        <div className="max-lg:!text-xs" style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-muted))', textAlign: 'center' }}>
          Verify also sends the DID, its published cert.pem and compliance.jwt to the Gaia-X Basic Functions nodes and Trust Anchor registries through the SignerApp server.
        </div>
      </form>

      {/* Result Section */}
      {report && (
        <VerifierReport report={report} showMoreInfo={showMoreInfo} onToggleMoreInfo={() => setShowMoreInfo(prev => !prev)} />
      )}

      <RegistrySyncPanel sync={sync} isSyncing={isSyncing} onSync={handleSync} />

      <VatCheckPanel
        key={prefillVat || 'vat'}
        initialVat={prefillVat}
        vat={vat}
        isCheckingVat={isCheckingVat}
        onCheckVat={handleCheckVat}
      />
    </div>
  );
}
