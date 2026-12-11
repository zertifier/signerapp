import React, { useState } from 'react';
import {
  Server, Globe, ShieldCheck, Code2, Play, CheckCircle2, XCircle,
  AlertTriangle, Copy, Check, ExternalLink, ChevronDown, ChevronRight,
  Zap, Lock, ArrowRight, Database, FileJson, Terminal
} from 'lucide-react';
import { useApp } from '../context/AppContext';

export default function DataProviderView() {
  const { serviceOfferings } = useApp();

  const [testUrl, setTestUrl] = useState('https://api.loire-industrial.eu/v1/telemetry/stream');
  const [testResult, setTestResult] = useState(null);
  const [isTesting, setIsTesting] = useState(false);
  const [testLogs, setTestLogs] = useState([]);
  const [copiedKey, setCopiedKey] = useState(null);
  const [openSection, setOpenSection] = useState('architecture');

  // Filter offerings that have an endpointURL
  const offeringsWithEndpoint = serviceOfferings.filter(o => o.endpointURL);

  const copyToClipboard = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const simulateOdrlCheck = async () => {
    if (!testUrl.trim()) return;
    setIsTesting(true);
    setTestResult(null);
    setTestLogs([]);

    const steps = [
      { delay: 300,  type: 'info',    text: `[CLIENT] → GET ${testUrl}` },
      { delay: 600,  type: 'info',    text: '[GATEWAY] Intercepting request...' },
      { delay: 900,  type: 'info',    text: '[GATEWAY] Extracting Authorization header / DID token...' },
      { delay: 1200, type: 'info',    text: '[ODRL ENGINE] Loading policy: odrl:hasPolicy → <policy/politica-excedentes-solar>' },
      { delay: 1500, type: 'info',    text: '[ODRL ENGINE] Checking odrl:permission → action: odrl:use' },
      { delay: 1800, type: 'info',    text: '[ODRL ENGINE] Verifying odrl:assignee DID against Gaia-X Compliance VC...' },
      { delay: 2100, type: 'success', text: '[ODRL ENGINE] ✅ Constraint satisfied: dateTime within validity window' },
      { delay: 2400, type: 'success', text: '[ODRL ENGINE] ✅ Constraint satisfied: spatial → EU jurisdiction' },
      { delay: 2700, type: 'success', text: '[ODRL ENGINE] ✅ All permissions granted. Forwarding request to data source.' },
      { delay: 3000, type: 'success', text: '[DATA SERVER] 200 OK — Streaming telemetry payload...' },
    ];

    for (const step of steps) {
      await new Promise(r => setTimeout(r, step.delay));
      setTestLogs(prev => [...prev, { type: step.type, text: step.text }]);
    }

    setTestResult('success');
    setIsTesting(false);
  };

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

  const snippetOdrlValidator = `// odrl-validator.js - ODRL Validation Sidecar
// Run with: node odrl-validator.js

import express from 'express';
import { verifyPresentation } from '@veramo/core';
import odrlPolicies from './policies.json' assert { type: 'json' };

const app = express();

app.get('/validate', async (req, res) => {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.replace('Bearer ', '');

  try {
    // 1. Verify applicant's Verifiable Presentation
    const { verified, holder } = await verifyPresentation(token);
    if (!verified) return res.status(401).send('Invalid VP');

    // 2. Find the ODRL policy linked to the endpoint
    const endpoint = req.headers['x-original-uri'];
    const policy = odrlPolicies.find(p => endpoint.startsWith(p.target));
    if (!policy) return res.status(403).send('No policy found for endpoint');

    // 3. Check ODRL permissions
    const now = new Date();
    const validFrom = new Date(policy.permission.constraint.leftOperand === 'dateTime'
      ? policy.permission.constraint.rightOperand : '2000-01-01');

    if (now < validFrom) return res.status(403).send('Policy not yet active');

    // 4. Check jurisdiction (spatial constraint)
    const holderCountry = holder?.credentialSubject?.legalAddress?.countryCode;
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

  const sections = [
    { id: 'architecture', label: 'Architecture', icon: Server },
    { id: 'setup',        label: 'Server Configuration', icon: Globe },
    { id: 'odrl',         label: 'ODRL Validation', icon: ShieldCheck },
    { id: 'code',         label: 'Example Code', icon: Code2 },
    { id: 'test',         label: 'Test Endpoint', icon: Play },
  ];

  const SectionHeader = ({ id, label, icon: Icon }) => (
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

  const CodeBlock = ({ code, lang = 'bash', copyKey }) => (
    <div style={{ position: 'relative', marginTop: '0.75rem' }}>
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: '8px 8px 0 0',
        padding: '0.4rem 0.75rem', borderBottom: '1px solid rgba(255,255,255,0.06)',
      }}>
        <span style={{ fontSize: '0.7rem', color: 'rgba(255,255,255,0.4)', textTransform: 'uppercase', letterSpacing: '0.08em', fontWeight: '600' }}>{lang}</span>
        <button
          onClick={() => copyToClipboard(code, copyKey)}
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
        <div style={{
          display: 'flex', alignItems: 'center', gap: '0.5rem',
          background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16,185,129,0.2)',
          borderRadius: '20px', padding: '0.4rem 0.85rem',
        }}>
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: '#10b981', boxShadow: '0 0 6px #10b981' }} />
          <span style={{ fontSize: '0.75rem', fontWeight: '700', color: '#10b981' }}>ODRL ENFORCEMENT ACTIVE</span>
        </div>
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
                <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: off.listedOnMarketplace ? '#10b981' : '#6366f1', flexShrink: 0, boxShadow: `0 0 6px ${off.listedOnMarketplace ? '#10b981' : '#6366f1'}` }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: '700', fontSize: '0.82rem', color: 'hsl(var(--color-text-primary))' }}>{off.name}</div>
                  <div className="mono-display" style={{ fontSize: '0.72rem', color: 'hsl(var(--color-primary))', marginTop: '0.15rem', wordBreak: 'break-all' }}>{off.endpointURL}</div>
                </div>
                <button
                  onClick={() => setTestUrl(off.endpointURL)}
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
        <SectionHeader id="architecture" label="Integration Architecture" icon={Server} />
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
        <SectionHeader id="setup" label="Data Server Configuration" icon={Globe} />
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
        <SectionHeader id="odrl" label="How ODRL Validation Works" icon={ShieldCheck} />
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
          </div>
        )}

        {/* Code Examples */}
        <SectionHeader id="code" label="Example Code" icon={Code2} />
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
              <CodeBlock code={snippetProxy} lang="nginx" copyKey="proxy" />
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                <Terminal size={15} style={{ color: '#a78bfa' }} />
                <span style={{ fontWeight: '700', fontSize: '0.85rem' }}>2. ODRL Validator Sidecar (Node.js)</span>
              </div>
              <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4', marginBottom: 0 }}>
                Microservice that evaluates the ODRL policy: verifies the client's VP, loads the endpoint policy, and evaluates constraints.
              </p>
              <CodeBlock code={snippetOdrlValidator} lang="javascript" copyKey="validator" />
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                <FileJson size={15} style={{ color: '#f59e0b' }} />
                <span style={{ fontWeight: '700', fontSize: '0.85rem' }}>3. ODRL Policy Definition (policies.json)</span>
              </div>
              <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4', marginBottom: 0 }}>
                JSON file mapping endpoints to their ODRL policies. The <code>target</code> field matches the endpoint's URL prefix.
              </p>
              <CodeBlock code={snippetPolicies} lang="json" copyKey="policies" />
            </div>

            <div style={{ backgroundColor: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: '8px', padding: '0.85rem 1rem' }}>
              <div style={{ fontWeight: '700', fontSize: '0.82rem', color: '#34d399', marginBottom: '0.4rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <CheckCircle2 size={14} /> Valid Client Request
              </div>
              <pre className="mono-display" style={{ fontSize: '0.75rem', color: '#e2e8f0', margin: 0, lineHeight: '1.5' }}>
{`curl -X GET https://api.your-company.eu/v1/telemetry/stream \\
  -H "Authorization: Bearer eyJhbGciOiJFZERTQSJ9..." \\
  -H "Accept: application/json"

# Authorization Header = JWT of the Verifiable Presentation signed
# with the requester's Gaia-X DID`}
              </pre>
            </div>
          </div>
        )}

        {/* Live Tester */}
        <SectionHeader id="test" label="Test Endpoint (ODRL Simulation)" icon={Play} />
        {openSection === 'test' && (
          <div style={{ padding: '1rem 0 1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <p style={{ fontSize: '0.82rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4', margin: 0 }}>
              Enter your endpoint URL and simulate the complete ODRL validation flow to see what happens step by step.
            </p>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <input
                type="text"
                value={testUrl}
                onChange={e => setTestUrl(e.target.value)}
                placeholder="https://api.your-company.eu/v1/telemetry/stream"
                style={{
                  flex: 1, minWidth: '280px',
                  padding: '0.65rem 0.9rem', borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  backgroundColor: 'var(--bg-input)',
                  color: 'hsl(var(--color-text-primary))',
                  fontFamily: 'var(--font-mono)', fontSize: '0.82rem',
                }}
              />
              <button
                onClick={simulateOdrlCheck}
                disabled={isTesting || !testUrl.trim()}
                className="btn-primary"
                style={{ padding: '0.65rem 1.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', opacity: isTesting ? 0.7 : 1 }}
              >
                <Play size={15} />
                {isTesting ? 'Verifying...' : 'Simulate Request'}
              </button>
            </div>

            {testLogs.length > 0 && (
              <div style={{ backgroundColor: 'rgba(0,0,0,0.4)', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.07)', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                {testLogs.map((log, i) => (
                  <div key={i} style={{ display: 'flex', gap: '0.5rem', fontFamily: 'var(--font-mono)', fontSize: '0.75rem', lineHeight: '1.4' }}>
                    <span style={{ color: log.type === 'success' ? '#34d399' : log.type === 'error' ? '#f87171' : '#94a3b8', flexShrink: 0 }}>
                      {log.type === 'success' ? '✓' : log.type === 'error' ? '✗' : '›'}
                    </span>
                    <span style={{ color: log.type === 'success' ? '#34d399' : log.type === 'error' ? '#f87171' : '#cbd5e1' }}>{log.text}</span>
                  </div>
                ))}
                {isTesting && (
                  <div style={{ display: 'flex', gap: '0.5rem', fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: '#94a3b8', animation: 'pulse 1s ease infinite' }}>
                    <span>›</span><span>Processing...</span>
                  </div>
                )}
              </div>
            )}

            {testResult === 'success' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', backgroundColor: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.2)', borderRadius: '8px', padding: '0.85rem 1rem' }}>
                <CheckCircle2 size={20} style={{ color: '#34d399', flexShrink: 0 }} />
                <div>
                  <div style={{ fontWeight: '700', color: '#34d399', fontSize: '0.85rem' }}>Access granted — 200 OK</div>
                  <div style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem' }}>
                    All ODRL constraints verified. The data server has delivered the payload to the client.
                  </div>
                </div>
              </div>
            )}

            <div style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <AlertTriangle size={12} />
              This is a local simulation. It does not perform actual requests to the server.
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
            { label: 'Gaia-X Trust Framework', url: 'https://docs.gaia-x.eu/policy-rules-committee/trust-framework/22.10/' },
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
