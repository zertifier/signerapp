// Josep's Data Provider Integration page (b4290ec:signerapp/src/components/DataProviderView.jsx),
// restored in place by P10 (docs/RESTORE-SPEC.md §7.3, §9.7 P1x/P2x, D24). His layout, styles,
// flow diagram, sections, snippets and copy are kept; what changed:
//  - "Test Endpoint" sends a real request through /signerapp/api/probe op=endpoint (F3b) to a
//    provider node configured on the server (`/config` probe.providerNodes, names only, the URL
//    stays server-side) and one of its allowlisted paths; the log shows what happened, with the
//    node's host, HTTP status, selected headers and the start of the body (I10). The scripted
//    setTimeout log and "Access granted — 200 OK" are gone (§1.1 rule 4).
//  - The header badge comes from that answer (D24): NOT TESTED before any test, ODRL ENFORCEMENT
//    ACTIVE on 401/403, NO ENFORCEMENT OBSERVED on a 2xx to an anonymous request, UNREACHABLE when
//    the node does not answer or the status tests nothing (3xx, 404, 5xx). It was a constant.
//  - Optional "Authorization: Bearer <my VP-JWT>" after a tick (D24).
//  - The Veramo samples are corrected: a verification-only agent resolving did:web checks the JWT VP
//    (`agent.verifyPresentation`) and the credentials in it; the requester builds the VP with
//    `createVerifiablePresentation({ proofFormat: 'jwt' })` and no key material in the sample.
//  - The ODRL section names the Rego rules OPA evaluates as supplied by the tech team (none drafted
//    here, H14) and links the published ODRL policies under /policies/.
//  - SectionHeader and CodeBlock moved out of the component body (React Compiler lint), same JSX.
import React, { useState } from 'react';
import {
  Server, Globe, ShieldCheck, Code2, Play, CheckCircle2, XCircle,
  AlertTriangle, Copy, Check, ExternalLink, ChevronDown, ChevronRight,
  Zap, Lock, ArrowRight, Database, FileJson, Terminal
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { probe, enforcementOf, DDO_DID_RE } from '../api/probe';

const SERVICE_ID_RE = /^[0-9a-f]{1,128}$/;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const COMPACT_JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/;

// The paths the relay lets the page request on a provider node (config.d/probe.json, F3b).
const PATH_TEMPLATES = {
  root: () => '/',
  initialize: ({ assetDid, serviceId, consumerAddress }) =>
    `/api/services/initialize?documentId=${assetDid}&serviceId=${serviceId}&consumerAddress=${consumerAddress}&fileIndex=0`,
  ddo: ({ assetDid }) => `/api/aquarius/assets/ddo/${assetDid}`
};

// Paths a provider node serves to anyone by design (node root, asset metadata): a 2xx there says
// nothing about ODRL enforcement, so only the ODRL-gated step (initialize) sets the header badge.
const PUBLIC_PATH_RE = /^\/(?:$|\?|api\/aquarius\/assets\/(?:ddo|metadata)\/)/;
/** 'public' for the node root and asset metadata, 'gated' for the rest (initialize). */
const scopeOf = (path) => (PUBLIC_PATH_RE.test(String(path || '')) ? 'public' : 'gated');

const BADGES = {
  'not-tested': { label: 'NOT TESTED', color: '#94a3b8', bg: 'rgba(148,163,184,0.08)', border: 'rgba(148,163,184,0.25)' },
  active: { label: 'ODRL ENFORCEMENT ACTIVE', color: '#10b981', bg: 'rgba(16, 185, 129, 0.08)', border: 'rgba(16,185,129,0.2)' },
  none: { label: 'NO ENFORCEMENT OBSERVED', color: '#f59e0b', bg: 'rgba(245,158,11,0.08)', border: 'rgba(245,158,11,0.25)' },
  unreachable: { label: 'UNREACHABLE', color: '#f87171', bg: 'rgba(248,113,113,0.08)', border: 'rgba(248,113,113,0.25)' }
};

/** "(anonymous request refused, HTTP 401)" and the like, for a test outcome with a badge. */
function badgeDetail(outcome) {
  if (!outcome?.badge) return null;
  const status = outcome.result?.status;
  if (outcome.badge === 'active') return `${outcome.request.bearer ? 'request with your VP refused' : 'anonymous request refused'}, HTTP ${status}`;
  if (outcome.badge === 'none') return `anonymous request served, HTTP ${status}`;
  return typeof status === 'number' ? `node answered HTTP ${status}, not an access-control answer` : 'no answer';
}

/**
 * The outcome the page-header badge shows after `outcome`: only a test of the ODRL-gated path
 * (initialize) with a D24 badge, or a node that did not answer at all, replaces `previous`. A test
 * of a public path (node root, asset metadata) or one the relay did not send keeps `previous`.
 */
// eslint-disable-next-line react-refresh/only-export-components -- P10 owns only this file; the UI test checks the rule
export function headerOutcome(previous, outcome) {
  if (!outcome?.tested || !outcome.badge) return previous;
  if (outcome.request?.scope === 'gated' || outcome.result === null) return outcome;
  return previous;
}

/** The ODRL id of the first service in a DDO excerpt (the excerpt may be cut, so no JSON.parse). */
function firstServiceId(text) {
  const m = /"services"\s*:\s*\[\s*\{[^\]]*?"id"\s*:\s*"([0-9a-f]{1,128})"/.exec(String(text || ''));
  return m ? m[1] : null;
}

/**
 * One real D24 test: POST /signerapp/api/probe op=endpoint for `path` on provider node `node`,
 * anonymous or with the visitor's VP-JWT as Bearer token. `log` receives the lines of his log.
 * Returns { request, at, result|null, badge, tested, error? }:
 *  - tested=false when the relay refused the request itself (bad path 400, limit 429, ...): the
 *    node was not asked, so the badge must not change;
 *  - badge = enforcementOf(): 'active' | 'none' | 'unreachable', or null for a 2xx served with the
 *    visitor's VP (says nothing about anonymous access; keep the previous badge).
 */
// eslint-disable-next-line react-refresh/only-export-components -- P10 owns only this file; the UI test drives the real flow through it
export async function runEndpointTest({ node, nodeName, path, bearer = null }, log = () => {}) {
  const request = { node, nodeName: nodeName || node, path, bearer: Boolean(bearer), scope: scopeOf(path) };
  const at = new Date().toISOString();
  log({ type: 'info', text: `[CLIENT] → GET ${path} on ${request.nodeName} ${bearer ? '(Authorization: Bearer <your VP-JWT>)' : '(anonymous: no Authorization header)'}` });
  log({ type: 'info', text: '[RELAY] POST /signerapp/api/probe op=endpoint (the server holds the node URL and the paths it may request)' });
  let result;
  try {
    result = await probe('endpoint', { node, path, method: 'GET', ...(bearer ? { bearer } : {}) });
  } catch (err) {
    const status = typeof err?.status === 'number' ? err.status : 0;
    const message = err?.message || String(err);
    if (nodeDidNotAnswer(status, message)) {
      log({ type: 'error', text: `[RELAY] The node did not answer: ${message} (HTTP ${status} from the relay)` });
      return { request, at, result: null, badge: 'unreachable', tested: true, error: message };
    }
    if (status === 0 || status >= 500) {
      // The SignerApp backend itself (PHP down, nginx timeout, HTML error page): the node was not asked.
      log({ type: 'error', text: `[RELAY] SignerApp relay not reachable: ${message}${status ? ` (HTTP ${status})` : ''}. The provider node was not asked.` });
      return { request, at, result: null, badge: null, tested: false, error: message };
    }
    log({ type: 'error', text: `[RELAY] Request not sent to the node: ${message}${status ? ` (HTTP ${status})` : ''}` });
    return { request, at, result: null, badge: null, tested: false, error: message };
  }
  const badge = enforcementOf(result, { bearer: request.bearer });
  const type = badge === 'unreachable' ? 'error' : badge === 'none' ? 'warn' : 'success';
  log({ type, text: `[NODE] ${result.upstream || request.nodeName} answered HTTP ${result.status}` });
  for (const [name, value] of Object.entries(result.headers || {})) {
    log({ type: 'info', text: `[NODE] ${name}: ${value}` });
  }
  const excerpt = String(result.bodyExcerpt || '').replace(/\s+/g, ' ').trim();
  if (excerpt) log({ type: 'info', text: `[NODE] body: ${excerpt.slice(0, 280)}${excerpt.length > 280 || result.truncated ? ' …' : ''}` });
  if (request.scope === 'public' && result.status >= 200 && result.status < 300) log({ type: 'info', text: `[RESULT] Public path reachable (HTTP ${result.status}): the node root and asset metadata are public by design, so this says nothing about ODRL enforcement. Test "Initialize access (ODRL-gated)" for that.` });
  else if (badge === 'active') log({ type: 'success', text: `[RESULT] Access refused (HTTP ${result.status}): the node enforces access control on this path.` });
  else if (badge === 'none') log({ type: 'warn', text: `[RESULT] Served without credentials (HTTP ${result.status}): no enforcement observed on this path.` });
  else if (badge === null) log({ type: 'success', text: `[RESULT] Served with your VP (HTTP ${result.status}). This says nothing about anonymous access: test without the token too.` });
  else log({ type: 'error', text: `[RESULT] HTTP ${result.status} tests nothing about access control on this path.` });
  return { request, at, result, badge, tested: true };
}

/** His header pill, now from the last test that produced a D24 badge (NOT TESTED before any). */
export function EnforcementBadge({ outcome }) {
  const key = outcome?.badge || 'not-tested';
  const b = BADGES[key];
  const detail = badgeDetail(outcome);
  const source = outcome?.result?.upstream || outcome?.request?.nodeName;
  return (
    <div
      role="status"
      data-badge={key}
      title={outcome ? `${source || 'provider node'} · ${new Date(outcome.at).toLocaleString()} · via /signerapp/api/probe` : 'No request sent yet: open Test Endpoint below.'}
      style={{
        display: 'flex', alignItems: 'center', gap: '0.5rem',
        background: b.bg, border: `1px solid ${b.border}`,
        borderRadius: '20px', padding: '0.4rem 0.85rem',
      }}
    >
      <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: b.color, boxShadow: `0 0 6px ${b.color}` }} />
      <span style={{ fontSize: '0.75rem', fontWeight: '700', color: b.color }}>{b.label}</span>
      {detail && <span style={{ fontSize: '0.7rem', fontWeight: '600', color: b.color, opacity: 0.85 }}>({detail})</span>}
    </div>
  );
}

/** His result box under the log, for the last test (whatever it showed). */
export function TestResult({ outcome }) {
  if (!outcome || !outcome.tested) return null;
  const status = outcome.result?.status;
  const source = `${outcome.result?.upstream || outcome.request.nodeName} · ${new Date(outcome.at).toLocaleString()} · via /signerapp/api/probe`;
  let tone; let title; let body;
  if (outcome.request.scope === 'public' && status >= 200 && status < 300) {
    tone = 'ok';
    title = `Public path reachable — HTTP ${status}`;
    body = 'The node root and asset metadata are public by design: this says nothing about ODRL enforcement. Test "Initialize access (ODRL-gated)" to see whether the node refuses an anonymous request.';
  } else if (outcome.badge === 'active') {
    tone = 'ok';
    title = `Access refused — HTTP ${status}`;
    body = outcome.request.bearer
      ? 'The node refused the request carrying your VP. Access control is enforced; check that your credentials satisfy the policy.'
      : 'The node refused the anonymous request: access control is enforced on this path.';
  } else if (outcome.badge === 'none') {
    tone = 'warn';
    title = `Served without credentials — HTTP ${status}`;
    body = 'The node answered an anonymous request: no ODRL enforcement was observed on this path.';
  } else if (outcome.badge === null) {
    tone = 'ok';
    title = `Access granted with your VP — HTTP ${status}`;
    body = 'The node served the request that carried your VP-JWT. Run the test without the token to see whether anonymous requests are refused.';
  } else {
    tone = 'error';
    title = typeof status === 'number' ? `No access-control answer — HTTP ${status}` : 'The node did not answer';
    body = outcome.error || 'This status says nothing about access control on this path.';
  }
  const color = tone === 'ok' ? '#34d399' : tone === 'warn' ? '#f59e0b' : '#f87171';
  const Icon = tone === 'ok' ? CheckCircle2 : tone === 'warn' ? AlertTriangle : XCircle;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', backgroundColor: `${color}14`, border: `1px solid ${color}33`, borderRadius: '8px', padding: '0.85rem 1rem' }}>
      <Icon size={20} style={{ color, flexShrink: 0 }} />
      <div>
        <div style={{ fontWeight: '700', color, fontSize: '0.85rem' }}>{title}</div>
        <div style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem' }}>{body}</div>
        <div className="mono-display" style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', marginTop: '0.25rem' }}>{source}</div>
      </div>
    </div>
  );
}

function SectionHeader({ id, label, icon: Icon, openSection, setOpenSection }) {
  return (
    <button
      onClick={() => setOpenSection(openSection === id ? null : id)}
      style={{
        width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        background: 'none', border: 'none', cursor: 'pointer', padding: '1rem 0',
        borderBottom: '1px solid var(--border-color)', color: 'hsl(var(--color-text-primary))',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
        <Icon size={18} style={{ color: 'hsl(var(--color-primary))' }} />
        <span style={{ fontWeight: '700', fontSize: '1rem', fontFamily: 'var(--font-display)' }}>{label}</span>
      </div>
      {openSection === id
        ? <ChevronDown size={16} style={{ color: 'hsl(var(--color-text-muted))' }} />
        : <ChevronRight size={16} style={{ color: 'hsl(var(--color-text-muted))' }} />}
    </button>
  );
}

function CodeBlock({ code, lang = 'bash', copyKey, copiedKey, onCopy }) {
  return (
    <div style={{ position: 'relative', marginTop: '0.75rem' }}>
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: '8px 8px 0 0',
        padding: '0.4rem 0.75rem', borderBottom: '1px solid rgba(255,255,255,0.06)',
      }}>
        <span style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: '600' }}>{lang}</span>
        <button
          onClick={() => onCopy(code, copyKey)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: copiedKey === copyKey ? '#34d399' : 'rgba(255,255,255,0.4)', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.72rem', fontWeight: '600' }}
        >
          {copiedKey === copyKey ? <><Check size={12} /> Copiado</> : <><Copy size={12} /> Copiar</>}
        </button>
      </div>
      <pre style={{
        backgroundColor: 'rgba(0,0,0,0.45)', padding: '1rem', borderRadius: '0 0 8px 8px',
        fontSize: '0.75rem', overflowX: 'auto', color: '#e2e8f0',
        margin: 0, lineHeight: '1.6', fontFamily: 'var(--font-mono)',
        border: '1px solid rgba(255,255,255,0.05)', borderTop: 'none',
      }}>
        {code}
      </pre>
    </div>
  );
}

const snippetProxy = `# nginx.conf — ODRL Gateway (reverse proxy)
server {
  listen 443 ssl;
  server_name api.tu-empresa.eu;

  # ── SSL / TLS ─────────────────────────────────────
  ssl_certificate     /etc/letsencrypt/live/api.tu-empresa.eu/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/api.tu-empresa.eu/privkey.pem;

  # ── ODRL enforcement sidecar ──────────────────────
  location /v1/ {
    # 1. Validate JWT / DID bearer token
    auth_request /odrl-check;
    auth_request_set $auth_status $upstream_status;

    # 2. If policy check passes → proxy to real data server
    proxy_pass http://localhost:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
  }

  # ODRL sidecar endpoint (Node.js / Python service)
  location = /odrl-check {
    internal;
    proxy_pass http://localhost:3001/validate;
    proxy_pass_request_body off;
    proxy_set_header Content-Length "";
    proxy_set_header X-Original-URI $request_uri;
    proxy_set_header Authorization $http_authorization;
  }
}`;

const snippetOdrlValidator = `// odrl-validator.js - ODRL Validation Sidecar (Veramo)
// Run with: node odrl-validator.js   (Node 20+, "type": "module")
// npm i express@4 @veramo/core@5 @veramo/credential-w3c@5 @veramo/did-resolver@5 did-resolver@4 web-did-resolver@2 did-jwt-vc@3
// Written for Veramo 5.x, where CredentialPlugin() verifies JWT credentials and presentations by itself.
// From Veramo 6 the JWT support is a separate provider (@veramo/credential-jwt) that CredentialPlugin
// has to be given: keep the versions above, or adapt step 1 to the major you install.

import express from 'express';
import { createAgent } from '@veramo/core';
import { CredentialPlugin } from '@veramo/credential-w3c';
import { DIDResolverPlugin } from '@veramo/did-resolver';
import { Resolver } from 'did-resolver';
import { getResolver as webDidResolver } from 'web-did-resolver';
import { normalizePresentation } from 'did-jwt-vc';
import odrlPolicies from './policies.json' with { type: 'json' };

// For VPs made as in sample 4 (Veramo JWT VP). A Gaia-X VC 2.0 vp+jwt (EnvelopedVerifiableCredential),
// like the vp.jwt SignerApp signs, needs a VC 2.0 JOSE verifier in step 1 instead.

// Verification only: this agent holds no keys. It resolves did:web DIDs
// (did:web:<domain>:.well-known:danube:<org>:<sub> -> https://<domain>/.well-known/danube/<org>/<sub>/did.json)
// to check the JWT signatures.
const agent = createAgent({
  plugins: [
    new DIDResolverPlugin({ resolver: new Resolver({ ...webDidResolver() }) }),
    new CredentialPlugin(),
  ],
});

const app = express();

app.get('/validate', async (req, res) => {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace(/^Bearer\\s+/i, '');
  if (!token) return res.status(401).send('Verifiable Presentation required');

  try {
    // 1. Verify the applicant's JWT Verifiable Presentation (signature by the holder's did:web, expiry)
    const vpCheck = await agent.verifyPresentation({ presentation: token });
    if (!vpCheck.verified) return res.status(401).send('Invalid VP');

    // 2. Verify every credential inside it (issuer signature, expiry)
    const vp = normalizePresentation(token);
    const credentials = vp.verifiableCredential ?? [];
    for (const credential of credentials) {
      const vcCheck = await agent.verifyCredential({ credential });
      if (!vcCheck.verified) return res.status(401).send('Invalid credential in VP');
    }

    // 3. Find the ODRL policy linked to the endpoint
    const endpoint = req.headers['x-original-uri'] || '';
    const policy = odrlPolicies.find(p => endpoint.startsWith(p.target));
    if (!policy) return res.status(403).send('No policy found for endpoint');

    // 4. Check ODRL permissions (dateTime constraint: odrl:gt → now must be after rightOperand)
    const { constraint } = policy.permission;
    if (constraint?.leftOperand === 'dateTime' && !(new Date() > new Date(constraint.rightOperand))) {
      return res.status(403).send('Policy not yet active');
    }

    // 5. Check jurisdiction (spatial constraint) from the holder's own Legal Person credential
    const legalPerson = credentials.find(vc =>
      (vc.issuer?.id ?? vc.issuer) === vp.holder && vc.credentialSubject?.['gx:legalAddress']);
    const holderCountry = legalPerson?.credentialSubject?.['gx:legalAddress']?.['gx:countryCode'];
    if (policy.spatialConstraint && !policy.spatialConstraint.includes(holderCountry)) {
      return res.status(403).send('Spatial constraint violated');
    }

    // ✅ All checks OK
    res.status(200).send('OK');
  } catch (err) {
    console.error('[ODRL] Validation error:', err);
    res.status(500).send('Validation error');
  }
});

app.listen(3001, () => console.log('ODRL Validator running on :3001'));`;

const snippetPolicies = `// policies.json - ODRL Policies linked to endpoints
[
  {
    "uid": "https://tu-empresa.eu/policy/telemetry-eu-only",
    "target": "/v1/telemetry/",
    "permission": {
      "action": "odrl:use",
      "assignee": "any-gaia-x-verified-participant",
      "constraint": {
        "leftOperand": "dateTime",
        "operator": "odrl:gt",
        "rightOperand": "2024-01-01T00:00:00Z"
      }
    },
    "spatialConstraint": ["DE", "FR", "ES", "IT", "NL", "BE", "PT"]
  }
]`;

const snippetClientVp = `// create-vp.js - Requester side: the JWT Verifiable Presentation sent as Bearer token
// (Veramo 5.x, as sample 2.) \`agent\` is your Veramo agent with a KeyManager and a DIDManager that manage
// did:web:client-company.eu. Its key stays in the agent's key management system:
// this sample contains no key material.
import { agent } from './veramo-agent.js';

const vp = await agent.createVerifiablePresentation({
  presentation: {
    holder: 'did:web:client-company.eu',
    verifiableCredential: [legalPersonVcJwt], // your credentials (compact JWTs)
  },
  proofFormat: 'jwt',
});

const token = vp.proof.jwt; // → Authorization: Bearer <token>`;

const POLICY_LINKS = [
  { label: 'Open', href: '/policies/open' },
  { label: 'Participants', href: '/policies/participants' },
  { label: 'Restricted', href: '/policies/restricted' },
  { label: 'Compute-to-data', href: '/policies/compute-to-data' },
  { label: 'ODRL → enforcement mapping', href: '/files/policies/policy-mapping.json' },
];

const inputStyle = {
  padding: '0.65rem 0.9rem', borderRadius: '8px',
  border: '1px solid var(--border-color)',
  backgroundColor: 'var(--bg-input)',
  color: 'hsl(var(--color-text-primary))',
  fontFamily: 'var(--font-mono)', fontSize: '0.82rem',
};

const chipStyle = (enabled) => ({
  background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.2)', borderRadius: '6px',
  padding: '0.3rem 0.65rem', cursor: enabled ? 'pointer' : 'not-allowed', fontSize: '0.7rem', fontWeight: '700',
  color: '#818cf8', whiteSpace: 'nowrap', opacity: enabled ? 1 : 0.45,
});

/** True when P9's listing check of this session found the offering's DDO on the node (D19). */
const isListed = (off) => off?.listing?.listed === true && typeof off.listing.did === 'string' && DDO_DID_RE.test(off.listing.did);

/**
 * The Ocean asset DID of an offering (P9 shape): the DID its listing check verified against the
 * node's DDO this session, else the listing DID typed in its draft (`listingDid`). Null if neither
 * is a did:op.
 */
// eslint-disable-next-line react-refresh/only-export-components -- P10 owns only this file; the UI test checks the P9 shape
export function assetDidOf(off) {
  for (const did of [isListed(off) ? off.listing.did : null, off?.listingDid]) {
    if (typeof did === 'string' && DDO_DID_RE.test(did.trim())) return did.trim();
  }
  return null;
}

/** What "Test →" fills in for an offering: its asset DID and the DDO path, or nulls. */
// eslint-disable-next-line react-refresh/only-export-components -- P10 owns only this file; the UI test checks the P9 shape
export function offeringTestPlan(off) {
  const assetDid = assetDidOf(off);
  return { assetDid, path: assetDid ? PATH_TEMPLATES.ddo({ assetDid }) : null, listed: isListed(off) };
}

/** The did:op of a DDO path, or null. */
const ddoDidOfPath = (path) => {
  const m = /^\/api\/aquarius\/assets\/ddo\/(did:ope?:[0-9a-f]{64})$/.exec(String(path || ''));
  return m ? m[1] : null;
};

/**
 * Did the provider node fail to answer? Only probe.php's own JSON error with 502 says so; an HTML
 * page or a bare status (backend down, nginx timeout) is the SignerApp relay, not the node.
 */
function nodeDidNotAnswer(status, message) {
  return status === 502 && !/^The SignerApp backend is not reachable/.test(message) && !/: HTTP \d+$/.test(message)
    && !/the answer is not a JSON object$/.test(message);
}

export default function DataProviderView({ initialSection = 'architecture' }) {
  const { serviceOfferings, walletAddress, jwts, slices, credentialSetInfo } = useApp();

  const providerNodes = (Array.isArray(slices?.config?.config?.probe?.providerNodes) ? slices.config.config.probe.providerNodes : [])
    .filter(n => n && typeof n.id === 'string' && n.id);
  const configLoaded = Boolean(slices?.config?.loaded);
  const ownVpJwt = typeof jwts?.vp === 'string' && COMPACT_JWT_RE.test(jwts.vp) ? jwts.vp : null;
  // True only for a set read back from its published folder (/.well-known/danube/<org>/<sub>/) (verified there this session).
  const vpPublished = credentialSetInfo?.published === true;

  const [nodeChoice, setNodeChoice] = useState('');
  const [testPath, setTestPath] = useState('/');
  const [assetDid, setAssetDid] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [useBearer, setUseBearer] = useState(false);
  const [testTarget, setTestTarget] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const [badgeOutcome, setBadgeOutcome] = useState(null);
  const [isTesting, setIsTesting] = useState(false);
  const [testLogs, setTestLogs] = useState([]);
  const [copiedKey, setCopiedKey] = useState(null);
  const [openSection, setOpenSection] = useState(initialSection);

  const selectedNode = providerNodes.find(n => n.id === nodeChoice) || providerNodes[0] || null;
  const didOk = DDO_DID_RE.test(assetDid.trim());
  const serviceOk = SERVICE_ID_RE.test(serviceId.trim());
  const consumerOk = typeof walletAddress === 'string' && ADDRESS_RE.test(walletAddress);

  // Filter offerings that have an endpointURL
  const offeringsWithEndpoint = (Array.isArray(serviceOfferings) ? serviceOfferings : []).filter(o => o.endpointURL);

  const copyToClipboard = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const fillPath = (kind) => {
    setTestPath(PATH_TEMPLATES[kind]({ assetDid: assetDid.trim(), serviceId: serviceId.trim(), consumerAddress: walletAddress }));
  };

  // The service id belongs to one asset: a new asset DID clears it (refilled from that asset's DDO).
  const changeAssetDid = (value) => {
    if (value.trim() !== assetDid.trim()) setServiceId('');
    setAssetDid(value);
  };

  const testOffering = (off) => {
    setTestTarget(off);
    const plan = offeringTestPlan(off);
    if (plan.assetDid) {
      changeAssetDid(plan.assetDid);
      setTestPath(plan.path);
    }
    setOpenSection('test');
  };

  const sendTestRequest = async () => {
    if (!selectedNode || !testPath.trim() || isTesting) return;
    setIsTesting(true);
    setTestResult(null);
    setTestLogs([]);
    const outcome = await runEndpointTest(
      { node: selectedNode.id, nodeName: selectedNode.name || selectedNode.id, path: testPath.trim(), bearer: useBearer ? ownVpJwt : null },
      (line) => setTestLogs(prev => [...prev, line])
    );
    const ddoDid = ddoDidOfPath(outcome.request.path);
    if (outcome.result && ddoDid && (!serviceId || ddoDid !== assetDid.trim())) {
      const sid = firstServiceId(outcome.result.bodyExcerpt);
      if (sid) {
        setAssetDid(ddoDid);
        setServiceId(sid);
        setTestLogs(prev => [...prev, { type: 'info', text: `[CLIENT] First service id in the DDO: ${sid} (filled in for "Initialize")` }]);
      }
    }
    setTestResult(outcome);
    setBadgeOutcome(prev => headerOutcome(prev, outcome));
    setIsTesting(false);
  };

  const sectionProps = { openSection, setOpenSection };
  const codeProps = { copiedKey, onCopy: copyToClipboard };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', paddingBottom: '3rem' }}>

      {/* Page Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '1rem', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: '1.8rem', fontWeight: '800', fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', marginBottom: '0.4rem' }}>
            Data Provider Integration
          </h1>
          <p style={{ fontSize: '0.9rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.5', maxWidth: '680px' }}>
            How to expose an HTTP endpoint with access control based on <strong>ODRL</strong> policies.
            The data server checks the contract before delivering any data.
          </p>
        </div>
        <EnforcementBadge outcome={badgeOutcome} />
      </div>

      {/* Flow diagram cards */}
      <div className="glass-panel" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0', flexWrap: 'wrap', justifyContent: 'center' }}>
          {[
            { icon: Globe,      label: 'Client',          sub: 'Makes HTTP request',          color: '#6366f1' },
            { arrow: true },
            { icon: ShieldCheck, label: 'ODRL Gateway',    sub: 'Verifies policy + VP/DID',  color: '#f59e0b' },
            { arrow: true },
            { icon: FileJson,   label: 'Aquarius / Gaia-X', sub: 'Resolves ODRL policy',     color: '#a78bfa' },
            { arrow: true },
            { icon: Database,   label: 'Data Server',      sub: 'Delivers data if OK',         color: '#10b981' },
          ].map((item, i) =>
            item.arrow ? (
              <ArrowRight key={i} size={20} style={{ color: 'hsl(var(--color-text-muted))', margin: '0 0.5rem', flexShrink: 0 }} />
            ) : (
              <div key={i} style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.4rem',
                backgroundColor: 'var(--bg-card-subtle)', border: `1px solid ${item.color}30`,
                borderRadius: '12px', padding: '1rem 1.25rem', minWidth: '130px', textAlign: 'center',
              }}>
                <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: `${item.color}15`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <item.icon size={20} style={{ color: item.color }} />
                </div>
                <span style={{ fontSize: '0.82rem', fontWeight: '700', color: 'hsl(var(--color-text-primary))' }}>{item.label}</span>
                <span style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', lineHeight: '1.3' }}>{item.sub}</span>
              </div>
            )
          )}
        </div>
      </div>

      {/* Linked Service Offerings */}
      {offeringsWithEndpoint.length > 0 && (
        <div className="glass-panel" style={{ padding: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem' }}>
            <Zap size={16} style={{ color: '#f59e0b' }} />
            <span style={{ fontSize: '0.8rem', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'hsl(var(--color-text-muted))' }}>
              Endpoints detected in your Service Offerings
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {offeringsWithEndpoint.map(off => (
              <div key={off.id} style={{
                display: 'flex', alignItems: 'center', gap: '0.75rem',
                backgroundColor: 'var(--bg-card-subtle)', borderRadius: '8px', padding: '0.65rem 0.9rem',
                border: '1px solid var(--border-color)',
              }}>
                <div data-listed={isListed(off) ? 'true' : 'false'} title={isListed(off) ? 'Listed: its DDO was found on the node this session' : 'Not checked as listed this session'} style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: isListed(off) ? '#10b981' : '#6366f1', flexShrink: 0, boxShadow: `0 0 6px ${isListed(off) ? '#10b981' : '#6366f1'}` }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: '700', fontSize: '0.82rem', color: 'hsl(var(--color-text-primary))' }}>{off.name}</div>
                  <div className="mono-display" style={{ fontSize: '0.72rem', color: 'hsl(var(--color-primary))', marginTop: '0.15rem', wordBreak: 'break-all' }}>{off.endpointURL}</div>
                </div>
                <button
                  onClick={() => testOffering(off)}
                  style={{ background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.2)', borderRadius: '6px', padding: '0.3rem 0.65rem', cursor: 'pointer', fontSize: '0.7rem', fontWeight: '700', color: '#818cf8', whiteSpace: 'nowrap' }}
                >
                  Test →
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Expandable Sections */}
      <div className="glass-panel" style={{ padding: '0 1.5rem' }}>

        {/* Architecture */}
        <SectionHeader id="architecture" label="Integration Architecture" icon={Server} {...sectionProps} />
        {openSection === 'architecture' && (
          <div style={{ padding: '1rem 0 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <p style={{ fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.6' }}>
              Your data server must expose an <strong>open HTTP/HTTPS port</strong>. In front of it, an
              <strong> ODRL Gateway</strong> (reverse proxy + validation sidecar) is placed to intercept every request,
              extract the requester's identity (DID / Verifiable Presentation), and evaluate the ODRL policy
              linked to the endpoint before allowing access.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.75rem' }}>
              {[
                { icon: Globe,       color: '#6366f1', title: '1. Open HTTP Port', body: 'The endpoint must be accessible from the Internet (e.g., 443/HTTPS). The data server listens internally on an unexposed port (e.g., 8080).' },
                { icon: ShieldCheck, color: '#f59e0b', title: '2. ODRL Gateway (proxy)', body: 'Nginx / Traefik acts as a reverse proxy. It delegates policy verification to a sidecar microservice that implements the ODRL engine.' },
                { icon: FileJson,    color: '#a78bfa', title: '3. Policy Resolution', body: 'The sidecar loads the ODRL policy linked to the Service Offering (odrl:hasPolicy) and evaluates permissions, temporal, and spatial constraints.' },
                { icon: Lock,        color: '#10b981', title: '4. Data Delivery', body: 'Only if all ODRL constraints are satisfied, the gateway proxies the request to the actual server and returns the payload to the client.' },
              ].map(({ icon: Icon, color, title, body }) => (
                <div key={title} style={{ backgroundColor: 'var(--bg-card-subtle)', border: `1px solid ${color}25`, borderRadius: '10px', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <Icon size={16} style={{ color }} />
                    <span style={{ fontWeight: '700', fontSize: '0.82rem', color: 'hsl(var(--color-text-primary))' }}>{title}</span>
                  </div>
                  <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.5', margin: 0 }}>{body}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Server Setup */}
        <SectionHeader id="setup" label="Data Server Configuration" icon={Globe} {...sectionProps} />
        {openSection === 'setup' && (
          <div style={{ padding: '1rem 0 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {[
                { step: '1', label: 'Internal data server', desc: 'Your server (Node.js, FastAPI, Spring…) listens on localhost:8080. It does NOT expose the port directly to the Internet.' },
                { step: '2', label: 'Domain and SSL certificate', desc: 'Register a domain (e.g., api.your-company.eu) and obtain a TLS certificate with Let\'s Encrypt (certbot). Open port 443.' },
                { step: '3', label: 'Install ODRL Gateway', desc: 'Deploy nginx + the example Node.js sidecar. The sidecar evaluates ODRL policies for your Service Offerings.' },
                { step: '4', label: 'Link policy to the Service Offering', desc: 'In the Service Offering tab of this app, the "Endpoint URL" field must point to your domain. The ODRL policy (odrl:hasPolicy) is automatically included in the generated catalog.' },
              ].map(({ step, label, desc }) => (
                <div key={step} style={{ display: 'flex', gap: '0.85rem', padding: '0.75rem', backgroundColor: 'var(--bg-card-subtle)', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: 'rgba(99,102,241,0.12)', border: '1px solid rgba(99,102,241,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <span style={{ fontSize: '0.75rem', fontWeight: '800', color: '#818cf8' }}>{step}</span>
                  </div>
                  <div>
                    <div style={{ fontWeight: '700', fontSize: '0.82rem', marginBottom: '0.2rem' }}>{label}</div>
                    <div style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4' }}>{desc}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ODRL Policy */}
        <SectionHeader id="odrl" label="How ODRL Validation Works" icon={ShieldCheck} {...sectionProps} />
        {openSection === 'odrl' && (
          <div style={{ padding: '1rem 0 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <p style={{ fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.6', margin: 0 }}>
              When a client makes a request to the endpoint, the gateway follows this validation flow:
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {[
                { ok: true,  label: 'Extracts the Bearer Token (Verifiable Presentation JWT) from the Authorization header' },
                { ok: true,  label: 'Verifies the cryptographic signature of the VP against the requester\'s DID' },
                { ok: true,  label: 'Resolves the ODRL policy of the endpoint (via odrl:hasPolicy in the Gaia-X catalog)' },
                { ok: true,  label: 'Evaluates odrl:permission → action: odrl:use and verifies odrl:assignee' },
                { ok: true,  label: 'Checks constraints: date range (dateTime), jurisdiction (spatial), purpose (purpose)' },
                { ok: null,  label: 'If all constraints are satisfied → proxy to the data server (200 OK)' },
                { ok: false, label: 'If any constraint fails → responds 403 Forbidden with the reason for rejection' },
              ].map(({ ok, label }, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', fontSize: '0.8rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4' }}>
                  {ok === true  && <CheckCircle2 size={15} style={{ color: '#10b981', flexShrink: 0, marginTop: '0.05rem' }} />}
                  {ok === false && <XCircle      size={15} style={{ color: '#f87171', flexShrink: 0, marginTop: '0.05rem' }} />}
                  {ok === null  && <AlertTriangle size={15} style={{ color: '#f59e0b', flexShrink: 0, marginTop: '0.05rem' }} />}
                  <span>{label}</span>
                </div>
              ))}
            </div>
            <div style={{ backgroundColor: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: '8px', padding: '0.85rem 1rem', display: 'flex', gap: '0.6rem' }}>
              <AlertTriangle size={16} style={{ color: '#f59e0b', flexShrink: 0, marginTop: '0.05rem' }} />
              <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.45', margin: 0 }}>
                <strong>Important:</strong> The client must present a <strong>Verifiable Presentation (VP)</strong> signed with their accredited Gaia-X DID.
                Without a valid VP, the gateway rejects the request even if the endpoint is accessible.
              </p>
            </div>
            <div style={{ backgroundColor: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '0.85rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Lock size={15} style={{ color: '#a78bfa' }} />
                <span style={{ fontWeight: '700', fontSize: '0.82rem' }}>Policy engine on EMPOWER-X provider nodes (OPA / Rego)</span>
              </div>
              <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.45', margin: 0 }}>
                Provider nodes evaluate these ODRL policies with Open Policy Agent. The Rego rules OPA runs are
                supplied by the EMPOWER-X tech team and are not published here yet. The ODRL policies they implement:
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {POLICY_LINKS.map(({ label, href }) => (
                  <a key={href} href={href} target="_blank" rel="noopener noreferrer" style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                    fontSize: '0.75rem', fontWeight: '600', color: 'hsl(var(--color-secondary))', textDecoration: 'none',
                    backgroundColor: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', borderRadius: '6px', padding: '0.3rem 0.6rem',
                  }}>
                    {label} <ExternalLink size={11} />
                  </a>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Code Examples */}
        <SectionHeader id="code" label="Example Code" icon={Code2} {...sectionProps} />
        {openSection === 'code' && (
          <div style={{ padding: '1rem 0 1.5rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                <Terminal size={15} style={{ color: '#06b6d4' }} />
                <span style={{ fontWeight: '700', fontSize: '0.85rem' }}>1. Nginx reverse proxy with auth_request (ODRL Gateway)</span>
              </div>
              <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4', marginBottom: 0 }}>
                Nginx intercepts requests and delegates ODRL verification to the sidecar at :3001 before proxying to the data server at :8080.
              </p>
              <CodeBlock code={snippetProxy} lang="nginx" copyKey="proxy" {...codeProps} />
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                <Terminal size={15} style={{ color: '#a78bfa' }} />
                <span style={{ fontWeight: '700', fontSize: '0.85rem' }}>2. ODRL Validator Sidecar (Node.js)</span>
              </div>
              <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4', marginBottom: 0 }}>
                Microservice that evaluates the ODRL policy: verifies the client's VP, loads the endpoint policy, and evaluates constraints.
              </p>
              <CodeBlock code={snippetOdrlValidator} lang="javascript" copyKey="validator" {...codeProps} />
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                <FileJson size={15} style={{ color: '#f59e0b' }} />
                <span style={{ fontWeight: '700', fontSize: '0.85rem' }}>3. ODRL Policy Definition (policies.json)</span>
              </div>
              <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4', marginBottom: 0 }}>
                JSON file mapping endpoints to their ODRL policies. The <code>target</code> field matches the endpoint's URL prefix.
              </p>
              <CodeBlock code={snippetPolicies} lang="json" copyKey="policies" {...codeProps} />
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                <Terminal size={15} style={{ color: '#10b981' }} />
                <span style={{ fontWeight: '700', fontSize: '0.85rem' }}>4. Requester: build the JWT Verifiable Presentation (Veramo)</span>
              </div>
              <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4', marginBottom: 0 }}>
                The client signs a VP with its did:web key, held by its own agent, and sends it as the Bearer token.
              </p>
              <CodeBlock code={snippetClientVp} lang="javascript" copyKey="client-vp" {...codeProps} />
            </div>

            <div style={{ backgroundColor: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: '8px', padding: '0.85rem 1rem' }}>
              <div style={{ fontWeight: '700', fontSize: '0.82rem', color: '#34d399', marginBottom: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <CheckCircle2 size={14} /> Valid Client Request
              </div>
              <pre className="mono-display" style={{ fontSize: '0.75rem', color: '#e2e8f0', margin: 0, lineHeight: '1.5' }}>
{`curl -X GET https://api.your-company.eu/v1/telemetry/stream \\
  -H "Authorization: Bearer eyJhbGciOiJFUzI1NiJ9..." \\
  -H "Accept: application/json"

# Authorization Header = JWT of the Verifiable Presentation signed
# with the requester's Gaia-X DID (did:web)`}
              </pre>
            </div>
          </div>
        )}

        {/* Live Tester */}
        <SectionHeader id="test" label="Test Endpoint (ODRL Enforcement Check)" icon={Play} {...sectionProps} />
        {openSection === 'test' && (
          <div style={{ padding: '1rem 0 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <p style={{ fontSize: '0.82rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4', margin: 0 }}>
              Send a real request to a provider node and see whether it enforces access control: a node that refuses
              an anonymous request (401/403) shows <strong>ODRL ENFORCEMENT ACTIVE</strong>.
            </p>

            {testTarget && (
              <div style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.45', backgroundColor: 'var(--bg-card-subtle)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '0.65rem 0.9rem' }}>
                <strong>{testTarget.name}</strong> · <span className="mono-display" style={{ wordBreak: 'break-all' }}>{testTarget.endpointURL}</span>
                <div style={{ marginTop: '0.2rem' }}>
                  {assetDidOf(testTarget)
                    ? (isListed(testTarget)
                      ? 'Its Ocean asset DID (DDO found on the node this session) is filled in below: test the asset on the provider node.'
                      : 'The listing DID of its draft is filled in below (not yet checked on the node): test the asset on the provider node.')
                    : 'Your endpoint URL itself is not requested from here: the relay only reaches the provider nodes configured on this server. Paste the asset DID of this offering (from its DDO) to test it on the node.'}
                </div>
              </div>
            )}

            {providerNodes.length === 0 ? (
              <div style={{ fontSize: '0.8rem', color: '#f59e0b', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <AlertTriangle size={14} />
                {configLoaded ? 'No provider node is configured on this server: there is nothing to test yet.' : 'Loading the provider nodes configured on this server…'}
              </div>
            ) : null}

            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <select
                aria-label="Provider node"
                value={selectedNode?.id || ''}
                onChange={e => setNodeChoice(e.target.value)}
                disabled={providerNodes.length === 0}
                style={{ ...inputStyle, fontFamily: 'inherit', minWidth: '200px' }}
              >
                {providerNodes.length === 0 && <option value="">No provider node</option>}
                {providerNodes.map(n => <option key={n.id} value={n.id}>{n.name || n.id}</option>)}
              </select>
              <input
                type="text"
                aria-label="Path on the provider node"
                value={testPath}
                onChange={e => setTestPath(e.target.value)}
                placeholder="/api/services/initialize?documentId=did:op:…&serviceId=…&consumerAddress=0x…&fileIndex=0"
                style={{ ...inputStyle, flex: 1, minWidth: '280px' }}
              />
              <button
                onClick={sendTestRequest}
                disabled={isTesting || !selectedNode || !testPath.trim()}
                className="btn-primary"
                style={{ padding: '0.65rem 1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', opacity: isTesting ? 0.7 : 1 }}
              >
                <Play size={15} />
                {isTesting ? 'Testing...' : 'Send Test Request'}
              </button>
            </div>

            <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                type="text"
                aria-label="Asset DID"
                value={assetDid}
                onChange={e => changeAssetDid(e.target.value)}
                placeholder="Asset DID: did:op:<64 hex>"
                style={{ ...inputStyle, flex: 2, minWidth: '260px', padding: '0.45rem 0.7rem', fontSize: '0.75rem' }}
              />
              <input
                type="text"
                aria-label="Service ID"
                value={serviceId}
                onChange={e => setServiceId(e.target.value)}
                placeholder="Service ID (hex, from the DDO)"
                style={{ ...inputStyle, flex: 1, minWidth: '180px', padding: '0.45rem 0.7rem', fontSize: '0.75rem' }}
              />
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))', fontWeight: '600' }}>Paths:</span>
              <button type="button" onClick={() => fillPath('root')} style={chipStyle(true)}>Node root</button>
              <button type="button" onClick={() => fillPath('ddo')} disabled={!didOk} style={chipStyle(didOk)}>Asset DDO</button>
              <button
                type="button"
                onClick={() => fillPath('initialize')}
                disabled={!didOk || !serviceOk || !consumerOk}
                title={consumerOk ? 'The ODRL-gated step: the node decides access before any data is served (no dataset bytes are returned)' : 'Needs your connected wallet address as consumerAddress'}
                style={chipStyle(didOk && serviceOk && consumerOk)}
              >
                Initialize access (ODRL-gated)
              </button>
            </div>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', cursor: ownVpJwt ? 'pointer' : 'not-allowed', opacity: ownVpJwt ? 1 : 0.6 }}>
              <input type="checkbox" checked={useBearer && Boolean(ownVpJwt)} disabled={!ownVpJwt} onChange={e => setUseBearer(e.target.checked)} style={{ marginTop: '0.15rem' }} />
              <span>
                Send my VP-JWT (vp.jwt of my credential set) as <code>Authorization: Bearer</code>
                {' '}to <strong>{selectedNode ? (selectedNode.name || selectedNode.id) : 'the provider node'}</strong> through the SignerApp relay.
                {' '}It carries your Legal Person, Terms &amp; Conditions and registration-number credentials: tick only if you agree that node receives them.
                {!ownVpJwt && ' Sign your credential set first (Credentials).'}
                {ownVpJwt && !vpPublished && ' Not confirmed as published: this VP was signed in this session, and the node can check it at your domain only once the set is published there.'}
              </span>
            </label>

            {testLogs.length > 0 && (
              <div style={{ backgroundColor: 'rgba(0,0,0,0.4)', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.07)', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                {testLogs.map((log, i) => {
                  const color = log.type === 'success' ? '#34d399' : log.type === 'error' ? '#f87171' : log.type === 'warn' ? '#f59e0b' : null;
                  return (
                    <div key={i} style={{ display: 'flex', gap: '0.5rem', fontFamily: 'var(--font-mono)', fontSize: '0.75rem', lineHeight: '1.4' }}>
                      <span style={{ color: color || '#94a3b8', flexShrink: 0 }}>
                        {log.type === 'success' ? '✓' : log.type === 'error' ? '✗' : log.type === 'warn' ? '!' : '›'}
                      </span>
                      <span style={{ color: color || '#cbd5e1', wordBreak: 'break-all' }}>{log.text}</span>
                    </div>
                  );
                })}
                {isTesting && (
                  <div style={{ display: 'flex', gap: '0.5rem', fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: '#94a3b8', animation: 'pulse 1s ease infinite' }}>
                    <span>›</span><span>Processing...</span>
                  </div>
                )}
              </div>
            )}

            <TestResult outcome={testResult} />

            <div style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <AlertTriangle size={12} />
              Real request through the SignerApp relay (/signerapp/api/probe): only the provider nodes and paths configured on this server can be tested, and no dataset is downloaded.
            </div>
          </div>
        )}

      </div>

      {/* External Resources */}
      <div className="glass-panel" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <span style={{ fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'hsl(var(--color-text-muted))' }}>
          EXTERNAL RESOURCES
        </span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
          {[
            { label: 'ODRL 2.2 Specification', url: 'https://www.w3.org/TR/odrl-model/' },
            { label: 'Gaia-X Compliance Document 4.0.0', url: 'https://docs.gaia-x.eu/policy-rules-committee/compliance-document/4.0.0/' },
            { label: 'Ocean Protocol Docs', url: 'https://docs.oceanprotocol.com' },
            { label: 'DID Core W3C', url: 'https://www.w3.org/TR/did-core/' },
            { label: 'Verifiable Credentials W3C', url: 'https://www.w3.org/TR/vc-data-model/' },
          ].map(({ label, url }) => (
            <a key={url} href={url} target="_blank" rel="noopener noreferrer" style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
              fontSize: '0.78rem', fontWeight: '600',
              color: 'hsl(var(--color-secondary))',
              textDecoration: 'none',
              backgroundColor: 'var(--bg-card-subtle)',
              border: '1px solid var(--border-color)',
              borderRadius: '6px', padding: '0.35rem 0.7rem',
              transition: 'all 0.15s ease',
            }}>
              {label} <ExternalLink size={11} />
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
