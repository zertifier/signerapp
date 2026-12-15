import React from 'react';
import { CheckCircle2, HelpCircle, XCircle, RefreshCw } from 'lucide-react';
import { RELEASES } from '../../services/danube';

// The Danube v3 / GXDCH v2 (Loire) classification of one compliance credential (services/danube.js
// classifyCompliance), as the compliance log modal, the credentials page and the DID Verifier show
// it: the release badge, then each criterion of the acceptance rule with ok / failed / unknown and
// its detail, then every Basic Functions v3 node's answer with its software version.
//   (1) sent to a Danube v3 Compliance Dispatcher, which answered 201;
//   (2) gx:ParticipantComplianceCredential, gx:engineVersion >= 2.16.0, gx:rulesVersion CD4.0.0;
//   (3) an accredited Basic Functions v3 node >= 1.5.0 answers valid: true with no errors;
//   (4) anything from a /v2 endpoint is GXDCH v2 (Loire), never Danube v3.
// "Gaia-X Danube v3 validated" is shown only when the core says so (release danube-v3 and
// validated); a published credential (no route) is at most a "Danube v3 compliance credential".
// Presentational.
//
// Props
//   assessment     classifyCompliance's result (+ checkedAt, bfError), or null
//   isAssessing    the Basic Functions nodes are being asked
//   publishedOnly  the credential was read from elsewhere (published, imported, chain): adds the
//                  "route cannot be proven" sentence
//   compact        badge and criteria only (no node list)
export default function ComplianceClassification({ assessment, isAssessing = false, publishedOnly = false, compact = false }) {
  if (!assessment) {
    return isAssessing ? (
      <div data-classification="running" style={styles.running}>
        <RefreshCw size={13} style={{ animation: 'spin 1s linear infinite' }} />
        <span>Asking the Basic Functions v3 nodes (compliance-verification) to classify this credential: Danube v3 or GXDCH v2 (Loire)...</span>
      </div>
    ) : null;
  }
  const tone = toneOf(assessment);
  const criteria = criteriaOf(assessment);
  const met = criteria.filter(c => c.ok === true).length;
  return (
    <div data-classification={assessment.release} style={styles.box}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <span data-release-badge="" className={PILLS[tone]} style={{ fontWeight: 600 }}>{assessment.label}</span>
        {assessment.checkedAt && <span style={styles.muted}>checked {new Date(assessment.checkedAt).toLocaleString()}</span>}
      </div>
      {assessment.detail && <div style={styles.detail}>{assessment.detail}</div>}
      <details className="details">
        <summary>Criteria ({met} of {criteria.length} met){!compact && assessment.basicFunctions?.length > 0 ? ' and Basic Functions answers' : ''}</summary>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
          {publishedOnly && (
            <div style={styles.muted}>
              The route a published credential was issued through cannot be proven from the credential itself: it is classified by its format,
              its signer (an accredited Gaia-X compliance engine) and the Basic Functions v3 answers, as a Danube v3 compliance credential or as GXDCH v2 (Loire) compliance,
              or as not established when criterion 3 or the signer cannot be confirmed.
            </div>
          )}
          <ol style={styles.list}>
            {criteria.map(c => (
              <li key={c.key} data-criterion={c.key} data-ok={c.ok === true ? 'yes' : c.ok === false ? 'no' : 'unknown'} style={styles.item}>
                <Mark ok={c.ok} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 500 }}>{c.title}: {c.ok === true ? 'met' : c.ok === false ? 'not met' : 'unknown'}</div>
                  {c.detail && <div style={styles.itemDetail}>{c.detail}</div>}
                </div>
              </li>
            ))}
          </ol>
          {!compact && assessment.basicFunctions?.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
              <div style={styles.subhead}>Basic Functions v3 nodes (POST /api/jwt/compliance-verification)</div>
              {assessment.basicFunctions.map(n => (
                <div key={n.id || n.name} data-bf-node={n.id || ''} style={styles.node}>
                  <Mark ok={n.valid === true && n.errors.length === 0 ? true : n.valid === false ? false : null} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 500 }}>
                      {n.name}
                      {' · '}{n.version ? `Basic Functions ${n.version}` : 'version unknown'}{n.versionSource ? ` (${n.versionSource})` : ''}
                      {' · '}{n.accredited === true ? 'accredited' : n.accredited === false ? (n.staging ? 'staging, not accredited' : 'not accredited') : 'accreditation unknown'}
                    </div>
                    <div style={styles.itemDetail}>
                      {n.reachable ? `HTTP ${n.status} · valid: ${n.valid === null ? 'no verdict' : String(n.valid)} · ${n.errors.length} error${n.errors.length === 1 ? '' : 's'}` : 'no answer'}
                      {n.errors.length > 0 ? ` (${n.errors.join('; ')})` : ''}
                      {n.counts ? ' · counts for criterion 3' : ''}
                    </div>
                    {n.explanation && <div style={styles.itemDetail}>{n.explanation}</div>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </details>
    </div>
  );
}

/**
 * The criteria in the order of the acceptance rule, from the core's checks (route, credential,
 * basic-functions, signer) plus (4), which is the route the presentation went through: a /v3
 * Compliance Dispatcher (met), a GXDCH v2 (Loire) endpoint (not met), or none known (a published,
 * imported or chain-loaded credential: unknown, since the route cannot be proven from it).
 */
function criteriaOf(assessment) {
  const byId = Object.fromEntries((assessment.checks || []).map(c => [c.id, c]));
  const out = [];
  const add = (key, title, check) => { if (check) out.push({ key, title, ok: check.ok, detail: check.detail }); };
  add('route', '1. Sent to a Danube v3 Compliance Dispatcher, which answered 201', byId.route);
  add('credential', '2. gx:ParticipantComplianceCredential, engine >= 2.16.0, rules CD4.0.0', byId.credential);
  add('basic-functions', '3. Basic Functions v3 compliance-verification valid with 0 errors', byId['basic-functions']);
  add('signer', 'Signer is an accredited Gaia-X compliance engine', byId.signer);
  const kind = routeKindOf(assessment);
  out.push({
    key: 'release',
    title: '4. Not from a /v2 endpoint',
    ok: kind === 'dispatcher' ? true : kind === 'gxdch' ? false : null,
    detail: kind === 'dispatcher'
      ? 'Sent to a /v3 Compliance Dispatcher.'
      : kind === 'gxdch'
        ? 'Issued through a GXDCH v2 (Loire) endpoint: shown as GXDCH v2 (Loire) compliance, never as Danube v3.'
        : 'The route cannot be proven from a published credential.'
  });
  return out;
}

/** 'dispatcher' | 'gxdch' | null: the core's routeKind, else the route the slices attach. */
function routeKindOf(assessment) {
  if (assessment.routeKind !== undefined) return assessment.routeKind;
  const route = assessment.route;
  if (!route) return null;
  return route.kind === 'dispatcher' && route.release === RELEASES.DANUBE_V3 ? 'dispatcher' : 'gxdch';
}

function toneOf(assessment) {
  if (assessment.release === RELEASES.DANUBE_V3) return 'good';
  if (assessment.release === RELEASES.LOIRE_V2) return 'loire';
  return 'unknown';
}

function Mark({ ok }) {
  if (ok === true) return <CheckCircle2 size={14} className="text-ok" style={{ flexShrink: 0, marginTop: '0.15rem' }} />;
  if (ok === false) return <XCircle size={14} className="text-err" style={{ flexShrink: 0, marginTop: '0.15rem' }} />;
  return <HelpCircle size={14} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: '0.15rem' }} />;
}

// The release badge: success only for "Gaia-X Danube v3 validated"; Loire is neutral; not established is a warning.
const PILLS = {
  good: 'pill pill-ok',
  loire: 'pill',
  unknown: 'pill pill-warn'
};

const styles = {
  box: {
    marginTop: '0.75rem', padding: '0.75rem 0.9rem', borderRadius: 'var(--radius-sm)', display: 'flex', flexDirection: 'column', gap: '0.5rem',
    background: 'var(--surface)', border: '1px solid var(--border)', fontSize: '13px', color: 'var(--text)', textAlign: 'left'
  },
  running: { marginTop: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '13px', color: 'var(--text-muted)' },
  detail: { color: 'var(--text-secondary)', wordBreak: 'break-word' },
  muted: { fontSize: '12px', color: 'var(--text-muted)' },
  list: { listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.4rem' },
  item: { display: 'flex', gap: '0.45rem', alignItems: 'flex-start', wordBreak: 'break-word' },
  itemDetail: { color: 'var(--text-muted)', wordBreak: 'break-word' },
  subhead: { fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)', marginTop: '0.25rem' },
  node: { display: 'flex', gap: '0.45rem', alignItems: 'flex-start', padding: '0.45rem 0.6rem', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)' }
};
