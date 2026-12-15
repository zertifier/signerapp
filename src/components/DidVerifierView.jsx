// P4 (wave 2): Josep's DID Certification Verifier (b4290ec), restored in place on HEAD's checks.
//
// "Certified" comes only from HEAD's local verification of the published set, in this browser:
// did.json, cert.pem, every signature, the notary credential and compliance.jwt signed by an
// allowlisted Clearing House for exactly these files (D22). The Basic Functions v3 nodes, the
// Trust Anchor registries v2 and the trusted-issuers list are asked through /signerapp/api/verify
// and shown as information with their n/m (Basic Functions: accredited nodes only, m = the accredited
// nodes asked; Trust Anchors: m = allowlist size, N-V3); none of them, and no
// trusted-issuer membership, ever turns the verdict to Certified (N-V1, N-V2). Registry sync
// (verify op=health) and the VAT check (/signerapp/api/vat) run only on click.
// Danube v3 or GXDCH v2 (Loire), since 2026-12-15: the published compliance.jwt is classified by
// services/danube.js classifyCompliance from its format, its signer and the Basic Functions v3
// compliance-verification answers (the bf-vc request Verify already makes), with the nodes' live
// Basic Functions versions (op bf-versions: a GET of each node's root only, no Clearing House; at
// most once per 10 minutes). Only a compliance.jwt that
// passed the check in this browser (signature, issuer, this set's id and digests) is classified, and
// the very bytes that check read are the ones sent to Basic Functions. The route it was issued
// through cannot be proven from a published credential, so it is at most a "Danube v3 compliance
// credential", never "Danube v3 validated". Information only: it never changes the verdict. The
// green state of the summary pills counts accredited Basic Functions nodes only; a staging node
// (Gaia-X Lab) is information only (a neutral pill).
import React, { useState, useEffect } from 'react';
import {
  ShieldCheck, Search, CheckCircle2, XCircle, RefreshCw, ExternalLink,
  Globe, AlertTriangle, ShieldAlert, ChevronDown, ChevronUp, Info
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ZERTIFIER_CREDENTIAL_SET_DID } from '../services/crypto';
import { BASIC_FUNCTIONS_NODES, LABELS, RELEASES, VERSION_SOURCES, basicFunctionsVersions, classifyCompliance, summariseBasicFunctions } from '../services/danube';
import ComplianceClassification from './credentials/ComplianceClassification';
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
  let complianceError = null;
  let location;
  try {
    location = locationFromDid(did);
  } catch (err) {
    // Any other did:web (a notary, a Clearing House, did:web:<host>:v2...): there is no set to read,
    // so it cannot be certified here; the remote checks below still run for it, as information.
    checks.push({ name: 'Published credential set', ok: false, detail: err.message });
    return { location: null, checks, compliance, complianceError };
  }
  try {
    const set = await fetchPublishedCredentialSet(location, { fetchText, resolveDidDocument, notaries, clearingHouses, now });
    checks.push({ name: 'did.json and cert.pem', ok: true, detail: `${location.didJsonUrl} names ${did}; cert.pem holds its key ${location.kid} and has not expired` });
    checks.push({ name: 'legalPerson.jwt, termsAndConditions.jwt, verifiablePresentation.jwt', ok: true, detail: `Issued by ${did}; signatures verify with did.json; valid now; the presentation holds exactly the published files` });
    const notary = decodeJwt(set.jwts.legalRegistrationNumber).header.iss;
    checks.push({ name: 'legalRegistrationNumber.jwt', ok: true, detail: `Issued by ${notaries.find(n => n.did === notary)?.name || notary}; verified with its live did.json, for this set` });
    // compliance.jwt is checked against this very set (issuer, signature, ids, digests, issued after the presentation).
    if (set.complianceInfo) {
      compliance = { jwt: set.complianceInfo.jwt, header: set.complianceInfo.header, payload: set.complianceInfo.payload, clearingHouse: set.complianceInfo.clearingHouse };
      const cs = compliance.payload.credentialSubject || {};
      checks.push({
        name: 'compliance.jwt',
        ok: true,
        detail: `Signed by ${compliance.clearingHouse.name} for exactly these credentials (digests match); label ${cs['gx:labelLevel'] || 'n/a'}, rules ${cs['gx:rulesVersion'] || 'n/a'}; valid until ${compliance.payload.validUntil}`
      });
    } else {
      complianceError = set.complianceError || 'not published';
      checks.push({ name: 'compliance.jwt', ok: false, detail: complianceError });
    }
  } catch (err) {
    complianceError = err.message;
    checks.push({ name: 'Published credential set', ok: false, detail: err.message });
  }
  return { location, checks, compliance, complianceError };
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
  // The compliance.jwt the local check accepted (so Basic Functions and the classification see the
  // same bytes); else the published file as it is, for the Basic Functions answers (information only).
  const complianceJwt = local.compliance?.jwt ?? (location ? await optional(location.complianceVcId) : null);
  const askBfVc = Boolean(complianceJwt && JWT_RE.test(complianceJwt));
  const [bfDid, bfVc, trustAnchor, trustedIssuers, bfVersions] = await Promise.all([
    settle(verify('bf-did', { did })),
    askBfVc
      ? settle(verify('bf-vc', { jwt: complianceJwt }))
      : Promise.resolve({ skipped: location ? `compliance.jwt not found at ${location.complianceVcId}` : notASet }),
    certPem && certPem.includes('-----BEGIN CERTIFICATE-----')
      ? settle(verify('resolve-trust-anchor', { certs: certPem }))
      : Promise.resolve({ skipped: location ? `cert.pem not found at ${certUrl}` : notASet }),
    trustedIssuersList(),
    askBfVc ? basicFunctionsVersions() : Promise.resolve({})
  ]);
  const fileOf = (url) => ({ url, status: files[url]?.status ?? null, error: files[url]?.error ?? null });
  return {
    release: local.compliance
      ? releaseOf(local.compliance.jwt, bfVc, clearingHouses, bfVersions)
      : askBfVc ? notEstablished(local.complianceError, bfVc, bfVersions) : null,
    bfVersions,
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
/**
 * The Danube v3 / GXDCH v2 (Loire) classification of the published compliance.jwt (route unknown:
 * it was read, not submitted here), or null when none was read. Uses the bf-vc answers Verify got.
 */
function releaseOf(complianceJwt, bfVc, clearingHouses, liveVersions) {
  if (!complianceJwt || !JWT_RE.test(complianceJwt)) return null;
  let decoded;
  try {
    decoded = decodeJwt(complianceJwt);
  } catch {
    return null;
  }
  return {
    ...classifyCompliance(decoded, {
      route: null,
      bfResults: answered(bfVc) ? bfVc.results : null,
      bfError: bfVc?.error || null,
      liveVersions,
      clearingHouses
    }),
    checkedAt: answered(bfVc) ? (bfVc.checkedAt ?? null) : null
  };
}

/**
 * A published compliance.jwt that did not pass the check in this browser (wrong set, signature,
 * issuer...) is not classified at all: whatever Basic Functions says about it, it is no compliance
 * credential for this DID.
 */
function notEstablished(complianceError, bfVc, liveVersions) {
  return {
    release: RELEASES.UNKNOWN,
    validated: false,
    label: LABELS.unknown,
    detail: `compliance.jwt did not pass the check in this browser (${complianceError || 'not verified'}), so no Gaia-X release is given for this DID (neither Danube v3 nor GXDCH v2 (Loire)).`,
    checks: [],
    signer: null,
    basicFunctions: answered(bfVc) ? summariseBasicFunctions(bfVc.results, { liveVersions }) : [],
    routeKnown: false,
    routeKind: null,
    checkedAt: answered(bfVc) ? (bfVc.checkedAt ?? null) : null
  };
}

/** For the tests: forget the session's trusted-issuers answer. */
collectReport.forgetTrustedIssuers = () => { trustedIssuersOnce = null; };
/** For the tests: forget the Basic Functions versions (op bf-versions, kept 10 minutes). */
collectReport.forgetBasicFunctionsVersions = () => basicFunctionsVersions.forget();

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
/** Is a Basic Functions node accredited: the relay's flag (config.d/verify.json), else the 2026-12-15 snapshot. */
const accreditedNode = (r) => (typeof r?.accredited === 'boolean' ? r.accredited : BASIC_FUNCTIONS_NODES[r?.id]?.accredited === true);
/** A valid answer that counts for the green pills: an accredited node's. */
const accreditedValid = (r) => accreditedNode(r) && bfValid(r);
/**
 * n/m of a Basic Functions answer over the accredited nodes only, as the pill's colour: n = accredited
 * nodes that answered valid, m = accredited nodes asked (a staging node, e.g. Gaia-X Lab, is not counted).
 */
const accreditedScoreOf = (r) => (answered(r) ? `${score(r.results.filter(accreditedNode), r.results.filter(accreditedNode).length, bfValid)} accredited` : '—');
const dateOf = (v) => (v ? new Date(v).toLocaleDateString('en-GB') : '—');

// Presentation (calm redesign, docs/DESIGN.md): neutrals, the one accent for links and the primary
// action, status colours only on status pills, icons and the error box. Local style objects only;
// the shared classes come from src/index.css.
const s = {
  stack: (gap = '1rem') => ({ display: 'flex', flexDirection: 'column', gap }),
  h3: { margin: 0 },
  rowList: { display: 'flex', flexDirection: 'column' },
  row: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '0.4rem 1rem',
    padding: '0.65rem 0',
    borderTop: '1px solid var(--border)'
  },
  rowMain: { minWidth: 0, flex: '1 1 16rem', display: 'flex', flexDirection: 'column', gap: '0.1rem' },
  name: { fontSize: '14px', fontWeight: 500, color: 'var(--text)' },
  small: { fontSize: '13px', color: 'var(--text-muted)', overflowWrap: 'anywhere' },
  smallSecondary: { fontSize: '13px', color: 'var(--text-secondary)', overflowWrap: 'anywhere' },
  pills: { display: 'flex', gap: '0.4rem', flexWrap: 'wrap', minWidth: 0, maxWidth: '100%' },
  // A long pill wraps instead of pushing the page wider on a phone.
  wrapPill: { whiteSpace: 'normal', maxWidth: '100%', overflowWrap: 'anywhere' },
  link: { color: 'var(--accent)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' },
  facts: { margin: 0, display: 'flex', flexDirection: 'column', gap: '0.55rem' },
  fact: { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '0.15rem 1rem' },
  factLabel: { flex: '0 0 9rem', margin: 0, fontSize: '13px', color: 'var(--text-muted)' },
  factValue: { flex: '1 1 16rem', minWidth: 0, margin: 0, fontSize: '14px', color: 'var(--text)', overflowWrap: 'anywhere' },
  spin: { animation: 'spin 1s linear infinite' }
};

/** A status pill: ok (green), information only (neutral), or failed (red). */
const pillClass = (good, info = false) => `pill ${good ? 'pill-ok' : info ? '' : 'pill-err'}`.trim();

const linkStyle = (good) => ({ ...s.link, ...(good ? {} : { color: 'var(--danger-text)' }), wordBreak: 'break-all' });

/** One hosting path row: the URL and the HTTP status the resolve relay got for it. */
function HostingPath({ label, file }) {
  const good = file.status === 200;
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.15rem 1rem', flexWrap: 'wrap' }}>
      <span style={{ ...s.small, flex: '0 0 7rem' }}>{label}</span>
      <a href={file.url} target="_blank" rel="noopener noreferrer" className="mono-id max-lg:min-w-0 max-lg:min-h-10" style={linkStyle(good)}>
        {file.url} ({file.status || (file.error ? 'err' : 'not fetched')}) <ExternalLink size={11} style={{ flexShrink: 0 }} />
      </a>
    </div>
  );
}

/** The trusted-issuers row: what the list says, or that it did not answer (never "not listed" then, I10). */
function trustedIssuersText(tiResult, tiRoles) {
  const where = `trusted-issuers list on ${tiResult.upstream || '—'} (HTTP ${tiResult.status || 'err'})`;
  if (!(tiResult.ok && tiResult.data && typeof tiResult.data === 'object' && !Array.isArray(tiResult.data))) {
    return `${where} · no answer${tiResult.error ? ` (${tiResult.error})` : ''}`;
  }
  return `${where} · ${tiRoles.length > 0 ? `listed as ${tiRoles.map(r => r.role).join(', ')} (information only)` : 'not listed'}`;
}

/**
 * "accredited · Basic Functions 1.5.0 (reported now)" (or staging, not accredited / version unknown)
 * of one node row; the version is the one the node's root reports now (op bf-versions), else the
 * 2026-12-15 snapshot, and says which.
 */
function nodeMetaText(node, summary, liveVersions) {
  const acc = accreditedNode(node);
  const staging = summary?.staging ?? BASIC_FUNCTIONS_NODES[node.id]?.staging === true;
  const live = typeof liveVersions?.[node.id] === 'string' ? liveVersions[node.id] : null;
  const snapshot = BASIC_FUNCTIONS_NODES[node.id]?.version ?? null;
  const version = summary?.version ?? live ?? snapshot;
  const source = summary?.versionSource ?? (live ? VERSION_SOURCES.live : snapshot ? VERSION_SOURCES.snapshot : null);
  return `${acc ? 'accredited' : staging ? 'staging, not accredited' : 'not accredited'} · ${version ? `Basic Functions ${version}${source ? ` (${source})` : ''}` : 'version unknown'}`;
}

/**
 * One node's compliance-verification answer: trusted (accredited and valid), valid as information
 * only (staging, not accredited), invalid explained when the node runs Basic Functions < 1.5.0
 * (digestSRI), else invalid with its HTTP status.
 */
function ComplianceNodeBadge({ node, summary }) {
  const valid = bfValid(node);
  const acc = accreditedNode(node);
  let text;
  let cls;
  if (valid && acc) { text = 'Compliance: trusted'; cls = 'pill pill-ok'; }
  else if (valid) { text = `Compliance: valid (information only: ${summary?.staging || BASIC_FUNCTIONS_NODES[node.id]?.staging ? 'staging, not accredited' : 'not accredited'})`; cls = 'pill'; }
  else if (summary?.digestExplained) { text = 'Compliance: invalid (node runs Basic Functions < 1.5.0)'; cls = 'pill pill-warn'; }
  else { text = `Compliance: invalid (${node.status || 'err'})`; cls = 'pill pill-err'; }
  return <span className={cls} style={s.wrapPill}>{text}</span>;
}

/** A section of the "More information" card: a divider, then its title and content. */
function InfoSection({ title, children, first = false }) {
  return (
    <section style={s.stack('0.5rem')}>
      {!first && <hr className="divider" style={{ margin: '0.25rem 0 0.75rem' }} />}
      <h3 className="card-title" style={s.h3}>{title}</h3>
      {children}
    </section>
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
  const accredited = tiRoles.length > 0 && passing(bfDid, accreditedValid);
  // Green only when compliance.jwt verified here for this set and an accredited node accepts it too
  // (N-V2); a valid answer of a staging node only (Gaia-X Lab) is information (neutral).
  const complianceGood = Boolean(report.compliance) && passing(bfVc, accreditedValid);
  const complianceInfo = !complianceGood && passing(bfVc, bfValid);
  const didGood = passing(bfDid, accreditedValid);
  const didInfo = !didGood && passing(bfDid, bfValid);
  // Every node's compliance answer with its version and accreditation (services/danube.js).
  const bfSummary = Object.fromEntries((report.release?.basicFunctions?.length
    ? report.release.basicFunctions
    : answered(bfVc) ? summariseBasicFunctions(bfVc.results, { liveVersions: report.bfVersions }) : []).map(n => [n.id, n]));
  const compliance = report.compliance;
  const release = report.release ?? null;
  const cs = compliance?.payload?.credentialSubject || {};
  const compliantCredentials = Array.isArray(cs['gx:compliantCredentials']) ? cs['gx:compliantCredentials'] : [];
  // Every node either op answered for (the DID and the compliance.jwt may be asked of the same list).
  const bfNodes = [...(answered(bfDid) ? bfDid.results : []), ...(answered(bfVc) ? bfVc.results : [])]
    .filter((n, i, all) => all.findIndex(m => m.id === n.id) === i);
  const bfTotal = answered(bfDid) ? bfDid.total : answered(bfVc) ? bfVc.total : null;
  const bfVcOf = (id) => (answered(bfVc) ? bfVc.results.find(r => r.id === id) : null);

  return (
    <div style={s.stack('0.75rem')}>
      {/* The verdict: the local check only */}
      <div className="card max-sm:!p-4" style={s.stack('1.25rem')}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
          {certified
            ? <ShieldCheck size={22} className="text-ok" style={{ flexShrink: 0, marginTop: '1px' }} />
            : <ShieldAlert size={22} className="text-err" style={{ flexShrink: 0, marginTop: '1px' }} />}
          <div style={{ ...s.stack('0.2rem'), minWidth: 0, flex: 1 }}>
            <h2 className="card-title" style={s.h3}>
              {certified ? 'Certified by Gaia-X Clearing House' : 'Not certified by a Clearing House'}
            </h2>
            <span className="mono-id">{report.did}</span>
            {!certified && firstFailure && (
              <div className="text-err" style={{ fontSize: '13px', overflowWrap: 'anywhere' }}>
                {firstFailure.name}: {firstFailure.detail}
              </div>
            )}
            {report.location && (
              <a href={report.location.baseUrl} target="_blank" rel="noopener noreferrer" className="mono-id max-lg:break-all max-lg:min-w-0 max-lg:min-h-10" style={{ ...s.link, alignSelf: 'flex-start' }}>
                {report.location.baseUrl} <ExternalLink size={11} style={{ flexShrink: 0 }} />
              </a>
            )}
          </div>
        </div>

        {/* compliance.jwt as verified in this browser, and its Gaia-X release (information only) */}
        {(compliance || release) && (
          <dl style={s.facts}>
            {compliance && (
              <>
                <div style={s.fact}>
                  <dt style={s.factLabel}>{compliance.clearingHouse?.kind === 'compliance-engine' ? 'Compliance engine' : 'Clearing House'}</dt>
                  <dd style={s.factValue}>
                    {compliance.clearingHouse?.name ? `${compliance.clearingHouse.name} · ` : ''}<span className="mono-id">{compliance.payload.issuer}</span>
                  </dd>
                </div>
                <div style={s.fact}>
                  <dt style={s.factLabel}>Compliance</dt>
                  <dd style={s.factValue}>
                    {[].concat(compliance.payload.type || []).filter(t => t !== 'VerifiableCredential').join(', ')} · {cs['gx:labelLevel'] || '—'}
                    {' '}<span style={s.small}>({cs['gx:rulesVersion'] || '—'} · Engine {cs['gx:engineVersion'] || '—'})</span>
                  </dd>
                </div>
                <div style={s.fact}>
                  <dt style={s.factLabel}>Valid until</dt>
                  <dd style={s.factValue}>
                    {dateOf(compliance.payload.validUntil)} <span style={s.small}>(issued {dateOf(compliance.payload.validFrom)})</span>
                  </dd>
                </div>
              </>
            )}
            {release && (
              <div style={s.fact} data-release={release.release}>
                <dt style={s.factLabel}>Gaia-X release</dt>
                <dd style={{ ...s.factValue, ...s.stack('0.1rem') }}>
                  <span>{release.label}</span>
                  <span style={s.small}>Route not provable from a published credential</span>
                </dd>
              </div>
            )}
          </dl>
        )}

        {/* Remote answers, information only */}
        <div style={{ ...s.pills, paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
          <span className={pillClass(didGood, didInfo)}>
            {didGood ? <CheckCircle2 size={12} /> : didInfo ? <Info size={12} /> : <XCircle size={12} />}
            DID valid ({accreditedScoreOf(bfDid)})
          </span>
          <span className={pillClass(complianceGood, complianceInfo)}>
            {complianceGood ? <CheckCircle2 size={12} /> : complianceInfo ? <Info size={12} /> : <XCircle size={12} />}
            Compliance trusted ({accreditedScoreOf(bfVc)})
          </span>
          <span className="pill">
            <Globe size={12} />
            Trust Anchors ({scoreOf(trustAnchor, trustAnchorValid)})
          </span>
          {accredited && (
            <span className="pill" style={s.wrapPill}>
              <Info size={12} />
              Accredited Gaia-X Trusted Issuer ({tiRoles.map(r => r.role).join(', ')})
            </span>
          )}
        </div>
      </div>

      {/* Collapsible "More information" drawer */}
      <button
        type="button"
        onClick={onToggleMoreInfo}
        aria-expanded={showMoreInfo}
        className="btn-ghost"
        style={{ alignSelf: 'flex-start', fontSize: '14px' }}
      >
        <span>More information</span>
        {showMoreInfo ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {showMoreInfo && (
        <div className="card max-sm:!p-4" style={s.stack('0.75rem')}>
          {/* Local checks (HEAD): what the verdict is made of */}
          <InfoSection title="Checked in this browser" first>
            <div style={s.rowList}>
              {report.checks.map((c, i) => (
                <div key={i} style={{ ...s.row, flexWrap: 'nowrap', alignItems: 'flex-start', justifyContent: 'flex-start', gap: '0.6rem', ...(i === 0 ? { borderTop: 'none', paddingTop: 0 } : {}) }}>
                  {c.ok
                    ? <CheckCircle2 size={16} className="text-ok" style={{ flexShrink: 0, marginTop: '2px' }} />
                    : <XCircle size={16} className="text-err" style={{ flexShrink: 0, marginTop: '2px' }} />}
                  <div className="max-lg:min-w-0" style={{ minWidth: 0 }}>
                    <div className="max-lg:[overflow-wrap:anywhere]" style={s.name}>{c.name}</div>
                    <div style={s.small}>{c.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </InfoSection>

          {/* Danube v3 or GXDCH v2 (Loire): criteria and every Basic Functions v3 node's answer */}
          {release && (
            <InfoSection title="Gaia-X release of compliance.jwt (Danube v3 or GXDCH v2 (Loire))">
              <ComplianceClassification assessment={release} publishedOnly={release.checks.length > 0} />
            </InfoSection>
          )}

          {/* Exact hosting paths */}
          <InfoSection title="Verified hosting paths">
            <div style={{ ...s.stack('0.4rem'), fontSize: '13px' }}>
              {report.hosting ? (
                <>
                  <HostingPath label="did.json" file={report.hosting.didJson} />
                  <HostingPath label="cert.pem" file={report.hosting.certPem} />
                  <HostingPath label="compliance.jwt" file={report.hosting.complianceJwt} />
                </>
              ) : (
                <div className="max-lg:[overflow-wrap:anywhere]" style={s.small}>
                  {report.did} is not a credential set DID: no published credential set was read for it.
                </div>
              )}
              {tiResult && (
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.15rem 1rem', flexWrap: 'wrap' }}>
                  <span style={{ ...s.small, flex: '0 0 7rem' }}>trusted-issuers</span>
                  <span className={tiResult.ok ? '' : 'text-err'} style={{ minWidth: 0, flex: '1 1 16rem', overflowWrap: 'anywhere', ...(tiResult.ok ? { color: 'var(--text-secondary)' } : {}) }}>
                    {trustedIssuersText(tiResult, tiRoles)}
                  </span>
                </div>
              )}
              {!tiResult && trustedIssuers?.error && (
                <div className="text-err max-lg:[overflow-wrap:anywhere]">trusted-issuers: {trustedIssuers.error}</div>
              )}
            </div>
          </InfoSection>

          {/* Basic Functions v3 */}
          <InfoSection title={`Basic Functions v3 (${bfTotal ?? '—'} nodes)`}>
            {bfDid?.error && <div className="text-err max-lg:[overflow-wrap:anywhere]" style={{ fontSize: '13px' }}>DID verification: {bfDid.error}</div>}
            {bfVc?.error && <div className="text-err max-lg:[overflow-wrap:anywhere]" style={{ fontSize: '13px' }}>Compliance verification: {bfVc.error}</div>}
            {bfVc?.skipped && <div className="max-lg:[overflow-wrap:anywhere]" style={s.small}>Compliance verification not asked: {bfVc.skipped}</div>}
            <div style={s.rowList}>
              {bfNodes.map(node => {
                const didNode = answered(bfDid) ? bfDid.results.find(r => r.id === node.id) : null;
                const vcNode = bfVcOf(node.id);
                return (
                  <div key={node.id} style={s.row}>
                    <div className="max-lg:min-w-0" style={s.rowMain}>
                      <div style={s.name}>{node.name}</div>
                      <code className="mono-id max-lg:break-all">{node.upstream}</code>
                      <div data-bf-meta={node.id} style={s.small}>
                        {nodeMetaText(node, bfSummary[node.id], report.bfVersions)}
                      </div>
                      {vcNode && bfSummary[node.id]?.explanation && (
                        <div style={{ ...s.smallSecondary, maxWidth: '34rem' }}>{bfSummary[node.id].explanation}</div>
                      )}
                    </div>
                    <div style={s.pills}>
                      {didNode && (
                        <span className={pillClass(bfValid(didNode))}>
                          DID: {bfValid(didNode) ? 'valid' : `fail (${didNode.status || 'err'})`}
                        </span>
                      )}
                      {vcNode && <ComplianceNodeBadge node={vcNode} summary={bfSummary[node.id]} />}
                    </div>
                  </div>
                );
              })}
            </div>
          </InfoSection>

          {/* Trust Anchor Registries v2 */}
          <InfoSection title={`Trust Anchor Registries v2 (${scoreOf(trustAnchor, trustAnchorValid)})`}>
            {trustAnchor?.error && <div className="text-err max-lg:[overflow-wrap:anywhere]" style={{ fontSize: '13px' }}>{trustAnchor.error}</div>}
            {trustAnchor?.skipped && <div className="max-lg:[overflow-wrap:anywhere]" style={s.small}>Not asked: {trustAnchor.skipped}</div>}
            <div style={s.rowList}>
              {(answered(trustAnchor) ? trustAnchor.results : []).map(reg => {
                const ok = trustAnchorValid(reg);
                return (
                  <div key={reg.id} style={s.row}>
                    <div className="max-lg:!flex-[1_1_12rem]" style={s.rowMain}>
                      <div style={s.name}>{reg.name}</div>
                      <code className="mono-id max-lg:break-all">{reg.upstream}</code>
                    </div>
                    <span className={pillClass(ok)}>
                      {ok ? '200 OK (true)' : `Error (${reg.status || 'net'})`}
                    </span>
                  </div>
                );
              })}
            </div>
          </InfoSection>

          {/* Certified credentials (compliance.jwt as verified in this browser) */}
          {compliantCredentials.length > 0 && (
            <InfoSection title="Certified credentials">
              <div style={s.rowList}>
                {compliantCredentials.map((cc, idx) => (
                  <div key={idx} style={{ ...s.row, flexDirection: 'column', alignItems: 'flex-start', gap: '0.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', minWidth: 0 }}>
                      {cc['gx:credentialType'] && <span className="pill">{cc['gx:credentialType']}</span>}
                      <a href={cc.id} target="_blank" rel="noopener noreferrer" className="mono-id max-lg:inline-flex max-lg:items-center max-lg:min-h-10 max-lg:min-w-0" style={{ ...s.link, wordBreak: 'break-all' }}>
                        {cc.id}
                      </a>
                    </div>
                    {(cc.digestSRI || cc['gx:digestSRI']) && (
                      <code className="mono-id" style={{ color: 'var(--text-muted)' }}>{cc.digestSRI || cc['gx:digestSRI']}</code>
                    )}
                  </div>
                ))}
              </div>
            </InfoSection>
          )}
        </div>
      )}
    </div>
  );
}

const KIND_LABELS = [
  ['notary', 'Notaries v2'],
  ['clearingHouse', 'Clearing Houses (Danube v3 dispatchers and GXDCH v2)'],
  ['basicFunctions', 'Basic Functions v3'],
  ['registry', 'Trust Anchor Registries v2']
];

/** Registry sync (D22, J17): real health of every allowlisted node, on click; never edits an allowlist. */
export function RegistrySyncPanel({ sync, isSyncing, onSync }) {
  const results = sync?.results || [];
  return (
    <div className="card max-sm:!p-4" style={s.stack('0.75rem')}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0, flex: '1 1 16rem' }}>
          <h3 className="card-title" style={s.h3}>Gaia-X registry sync</h3>
          <p className="hint" style={{ margin: '0.15rem 0 0' }} title="Asks every allowlisted notary, Clearing House, Basic Functions node and Trust Anchor registry. The server keeps the answer for 10 minutes and never changes the allowlists.">
            Checks whether every allowlisted Gaia-X service answers.
          </p>
        </div>
        <button
          type="button"
          onClick={onSync}
          disabled={isSyncing}
          className="btn-secondary btn-sm max-lg:min-h-10 max-sm:!w-full"
          style={{ cursor: isSyncing ? 'wait' : 'pointer' }}
        >
          <RefreshCw size={14} style={isSyncing ? s.spin : undefined} />
          <span>{isSyncing ? 'Syncing...' : 'Sync registries'}</span>
        </button>
      </div>

      {sync?.error && (
        <div className="status-err">
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '2px' }} /> <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]">Registry sync failed: {sync.error}</span>
        </div>
      )}

      {sync && !sync.error && (
        <>
          <div style={s.small}>
            Last sync {sync.checkedAt ? new Date(sync.checkedAt).toLocaleTimeString() : '—'} · {score(results, sync.total, r => r.ok)} answering{sync.cached ? ' · from the server cache (at most 10 minutes old)' : ''}
          </div>
          {KIND_LABELS.map(([kind, label]) => {
            const group = results.filter(r => r.kind === kind);
            if (group.length === 0) return null;
            return (
              <div key={kind} style={s.stack('0.25rem')}>
                <div style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                  {label} ({score(group, group.length, r => r.ok)})
                </div>
                <div style={s.rowList}>
                  {group.map(r => (
                    <div key={`${kind}-${r.id}`} style={{ ...s.row, padding: '0.5rem 0' }}>
                      <div className="max-lg:min-w-0" style={s.rowMain}>
                        <div style={s.name}>{r.name}</div>
                        <code className="mono-id max-lg:break-all">{r.upstream}</code>
                      </div>
                      <span className={pillClass(r.ok)}>
                        {r.ok ? `Up (HTTP ${r.status})` : `Down (${r.status || 'net'})`}
                      </span>
                    </div>
                  ))}
                </div>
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
  const idInput = { fontFamily: 'var(--font-mono)', fontSize: '13px' };
  return (
    <form onSubmit={submit} className="card max-sm:!p-4" style={s.stack('0.75rem')}>
      <div>
        <h3 className="card-title" style={s.h3}>VAT number check (VIES)</h3>
        <p className="hint" style={{ margin: '0.15rem 0 0' }}>
          Asks the EU VIES service whether a VAT number is registered; it does not change the verdict.
        </p>
      </div>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="text"
          className="form-input"
          value={countryCode}
          onChange={(e) => setCountryCode(e.target.value.toUpperCase().slice(0, 2))}
          placeholder="ES"
          aria-label="VAT country code"
          style={{ ...idInput, width: '4.5rem', flex: '0 0 auto' }}
        />
        <input
          type="text"
          className="form-input max-sm:![flex:1_1_8rem] max-sm:min-w-0"
          value={number}
          onChange={(e) => setNumber(e.target.value)}
          placeholder="B12345678"
          aria-label="VAT number"
          style={{ ...idInput, flex: '1 1 200px', width: 'auto', minWidth: 0 }}
        />
        <button
          type="submit"
          disabled={isCheckingVat || !countryCode || !number}
          className="btn-secondary max-lg:min-h-10 max-sm:!w-full"
          style={{ cursor: isCheckingVat ? 'wait' : 'pointer' }}
        >
          {isCheckingVat ? <RefreshCw size={14} style={s.spin} /> : <Search size={14} />}
          <span>{isCheckingVat ? 'Checking...' : 'Check VAT'}</span>
        </button>
      </div>
      {vat?.error && (
        <div className="status-err">
          <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '2px' }} /> <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]">VAT check failed: {vat.error}</span>
        </div>
      )}
      {answer && (
        <div style={{ ...s.stack('0.3rem'), padding: '0.75rem', borderRadius: 'var(--radius-sm)', background: 'var(--surface-subtle)', border: '1px solid var(--border)', fontSize: '13px' }}>
          <span className={pillClass(answer.valid)} style={{ alignSelf: 'flex-start' }}>
            {answer.valid ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
            {vat.checked} {answer.valid ? 'valid (registered)' : 'not valid'}
          </span>
          {answer.name && <div><span className="muted">Name:</span> {answer.name}</div>}
          {answer.address && <div className="max-lg:[overflow-wrap:anywhere]"><span className="muted">Address:</span> {answer.address}</div>}
          <div style={s.small}>
            Source: {answer.source}{answer.upstream ? ` (${answer.upstream})` : ''} · checked {answer.checkedAt ? new Date(answer.checkedAt).toLocaleString() : '—'}
          </div>
        </div>
      )}
    </form>
  );
}

export default function DidVerifierView() {
  const { didWeb, notaries, clearingHouses } = useApp();

  const [inputDid, setInputDid] = useState(didWeb || ZERTIFIER_CREDENTIAL_SET_DID);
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
      display: 'flex',
      flexDirection: 'column',
      gap: '1.25rem',
      paddingBottom: '2rem'
    }}>
      <div>
        <h1 className="page-title" style={{ margin: 0 }}>DID certification verifier</h1>
        <p className="page-intro" style={{ margin: '0.25rem 0 0' }}>
          Check whether a <code>did:web</code> has a published Gaia-X compliance credential, Danube v3 or GXDCH v2 (Loire).
        </p>
      </div>

      {/* Search */}
      <form onSubmit={handleVerify} className="card max-sm:!p-4" style={s.stack('0.75rem')}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <input
            type="text"
            className="form-input max-sm:![flex:1_1_100%] max-sm:min-w-0"
            value={inputDid}
            onChange={(e) => setInputDid(e.target.value)}
            placeholder="did:web:zertifier.com:.well-known:danube:zertifier:main"
            aria-label="Participant DID (did:web)"
            style={{ flex: '1 1 320px', width: 'auto', minWidth: 0, fontFamily: 'var(--font-mono)', fontSize: '13px' }}
          />
          <button
            type="submit"
            disabled={isChecking}
            className="btn-primary max-sm:!w-full"
            style={{ cursor: isChecking ? 'wait' : 'pointer', flexShrink: 0 }}
          >
            {isChecking ? (
              <>
                <RefreshCw size={15} style={s.spin} />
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
          <div className="status-err">
            <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span className="max-lg:min-w-0 max-lg:[overflow-wrap:anywhere]">{errorMsg}</span>
          </div>
        )}

        <details className="details">
          <summary>What Verify reads and sends</summary>
          <div className="hint" style={s.stack('0.4rem')}>
            <p style={{ margin: 0 }}>
              Verify reads the published files and sends the DID, its published cert.pem and compliance.jwt to the Gaia-X Basic Functions v3 nodes and Trust Anchor registries v2 through the SignerApp server. It also reads each Basic Functions node&apos;s software version (a GET of its root) and a registry&apos;s trusted-issuers list. No Clearing House is asked: the compliance credential is the one already published.
            </p>
            <p style={{ margin: 0 }}>Services: Basic Functions v3 (Danube) · Trust Anchor Registry v2 (Loire).</p>
          </div>
        </details>
      </form>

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
