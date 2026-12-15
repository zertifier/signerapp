import React, { useState } from 'react';
import { Activity, ChevronDown, ChevronUp, ExternalLink, Key, RefreshCw } from 'lucide-react';
import { didWebToDocumentUrl } from '../../services/crypto';

// Josep's notary / Clearing House card (b4290ec DidCredentialsView): a select of the allowlisted
// actors (endpoints.json) and a collapsible card with operator, endpoint, did:web and did.json URL.
// His badges said "Active" and "Production" for every entry without checking anything; now the
// badge is the real health answer of /signerapp/api/verify op=health (D22, C9: on click, cached by
// the server for 600 s), or "Not checked". "Inspect did.json" opens his DID inspector (C16).
// Used by NotaryCard and ClearingHouseCard. Presentational (P3a).
//
// Props
//   kind: 'notary'|'ch', title, icon, endpointLabel
//   actors: [{id, name, endpoint, did, didUrl?, legalName?, region?, apiVersion?, credentialType?, kind?, engineDid?, tested?}]
//   selectedId, onSelect(id)
//   health: { [id]: {ok, status, error?, upstream?} } | null    results of op=health
//   healthCheckedAt: string|null, healthCached?: boolean
//   isCheckingHealth, onCheckHealth()
//   onInspect(actor)             opens <DidInspector actor=… />
//   groups?: [{ id, label, actors }]  the select's <optgroup>s (Clearing Houses: Danube v3 dispatchers
//                                and GXDCH v2 (Loire) engines); without it, one flat list of `actors`
//   optionLabel?(actor)          the text of an option (default: its name)
//   note?(actor)                 a sentence under the card about the selected actor
//   children                     rendered under the card (e.g. the submit button)
export default function ActorPanel({
  kind = 'notary', title, icon, endpointLabel,
  actors = [], selectedId, onSelect, groups = null, optionLabel, note,
  health = null, healthCheckedAt = null, healthCached = false, isCheckingHealth = false, onCheckHealth,
  onInspect, children
}) {
  const [showDetails, setShowDetails] = useState(false);
  const current = actors.find(a => a.id === selectedId) || actors[0];
  const accent = kind === 'notary' ? '16, 185, 129' : '139, 92, 246';
  const didUrl = current ? (current.didUrl || didWebToDocumentUrl(current.did)) : null;

  return (
    <div className="glass-panel" style={{ marginBottom: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
        <h3 style={styles.sectionTitle}>
          {icon}
          {title}
        </h3>
        {onCheckHealth && (
          <button type="button" onClick={onCheckHealth} disabled={isCheckingHealth} style={styles.miniBtn} title="Asks the SignerApp relay to check every allowlisted notary and Clearing House (result cached by the server for 10 minutes)">
            {isCheckingHealth ? <RefreshCw size={11} style={{ animation: 'spin 1s linear infinite' }} /> : <Activity size={11} />}
            <span>{isCheckingHealth ? 'Checking...' : 'Check status'}</span>
          </button>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        <select
          className="form-select"
          value={current?.id || ''}
          onChange={(e) => onSelect?.(e.target.value)}
          style={{ cursor: 'pointer' }}
          aria-label={title}
        >
          {groups
            ? groups.map(g => (
              <optgroup key={g.id || g.label} label={g.label}>
                {g.actors.map(a => <ActorOption key={a.id} actor={a} health={health} optionLabel={optionLabel} />)}
              </optgroup>
            ))
            : actors.map(a => <ActorOption key={a.id} actor={a} health={health} optionLabel={optionLabel} />)}
        </select>
        {current && note && note(current) && (
          <p data-actor-note="" style={{ ...styles.meta, margin: 0, lineHeight: 1.45 }}>{note(current)}</p>
        )}

        {current && (
          <div
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.02)',
              border: `1px solid rgba(${accent}, 0.25)`,
              borderRadius: '10px',
              padding: showDetails ? '0.85rem 1rem' : '0.6rem 0.9rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.65rem',
              boxShadow: `0 0 15px rgba(${accent}, 0.05)`,
              marginTop: '0.25rem'
            }}
          >
            {/* Header with name, badges & collapse toggle */}
            <div
              role="button"
              tabIndex={0}
              aria-expanded={showDetails}
              onClick={() => setShowDetails(prev => !prev)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShowDetails(prev => !prev); } }}
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', cursor: 'pointer', userSelect: 'none' }}
            >
              <span style={{ fontWeight: '700', fontSize: '0.84rem', color: 'hsl(var(--color-text-primary))' }}>{current.name}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                {current.apiVersion && <span className="badge badge-primary" style={{ fontSize: '0.65rem' }}>{current.apiVersion}</span>}
                <HealthBadge result={health?.[current.id]} />
                {showDetails ? <ChevronUp size={15} style={{ color: '#64748b', marginLeft: '0.2rem' }} /> : <ChevronDown size={15} style={{ color: '#64748b', marginLeft: '0.2rem' }} />}
              </div>
            </div>

            {/* Metadata items (collapsible) */}
            {showDetails && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-color)' }}>
                {current.legalName && (
                  <div style={styles.meta}><strong>Operator:</strong> <span>{current.legalName}{current.region ? ` (${current.region})` : ''}</span></div>
                )}
                {current.credentialType && (
                  <div style={styles.meta}><strong>Output Credential:</strong> <code style={{ color: '#10b981' }}>{current.credentialType}</code></div>
                )}
                <div style={styles.meta}>
                  <strong>{endpointLabel || (kind === 'notary' ? 'Notary Endpoint' : 'Compliance Endpoint')}:</strong>{' '}
                  <code style={{ color: '#06b6d4', wordBreak: 'break-all' }}>{current.endpoint}</code>
                </div>
                <div style={styles.meta}>
                  <strong>{current.kind === 'dispatcher' ? 'Dispatcher did:web:' : 'W3C did:web:'}</strong> <code style={{ color: kind === 'notary' ? '#10b981' : '#a78bfa', wordBreak: 'break-all' }}>{current.did}</code>
                </div>
                {current.kind === 'dispatcher' && (
                  <div style={styles.meta}>
                    <strong>Credential signed by:</strong>{' '}
                    {current.engineDid
                      ? <>the Loire compliance engine it forwards to, whose credential it returns unchanged: seen on 2026-12-15 forwarding to its accredited engine <code style={{ color: '#a78bfa', wordBreak: 'break-all' }}>{current.engineDid}</code>. The app rejects a credential from an engine that is not accredited.</>
                      : 'the Loire compliance engine it forwards to, whose credential it returns unchanged. Not tried yet: which engine it forwards to has not been seen. The app rejects a credential from an engine that is not accredited.'}
                  </div>
                )}
                {current.tested && (
                  <div style={styles.meta}><strong>Tested:</strong> <span>{current.tested}</span></div>
                )}
                {didUrl && (
                  <div style={styles.meta}>
                    <strong>Resolved did.json URL:</strong>{' '}
                    <a href={didUrl} target="_blank" rel="noopener noreferrer" style={{ color: kind === 'notary' ? '#34d399' : '#38bdf8', textDecoration: 'underline', wordBreak: 'break-all', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                      {didUrl} <ExternalLink size={11} />
                    </a>
                  </div>
                )}
                {health?.[current.id] && (
                  <div style={styles.meta}>
                    <strong>Status:</strong>{' '}
                    {health[current.id].ok ? 'answered' : 'did not answer properly'}
                    {health[current.id].status ? ` with HTTP ${health[current.id].status}` : ''}
                    {health[current.id].error ? ` (${health[current.id].error})` : ''}
                    {health[current.id].upstream ? ` · ${health[current.id].upstream}` : ''}
                    {healthCheckedAt ? ` · checked ${healthCheckedAt}${healthCached ? ' (server cache)' : ''}` : ''}
                  </div>
                )}
                {onInspect && (
                  <button type="button" className="btn-secondary" onClick={() => onInspect({ ...current, didUrl, isNotary: kind === 'notary' })} style={styles.inspectBtn}>
                    <Key size={13} />
                    <span>Inspect did.json</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

function ActorOption({ actor, health, optionLabel }) {
  return (
    <option value={actor.id}>
      {optionLabel ? optionLabel(actor) : actor.name}{health?.[actor.id] ? ` (${health[actor.id].ok ? 'Reachable' : 'Unreachable'})` : ''}
    </option>
  );
}

function HealthBadge({ result }) {
  if (!result) {
    return <span className="badge" style={{ ...styles.badge, background: '#f1f5f9', color: '#64748b', border: '1px solid #cbd5e1' }}>Not checked</span>;
  }
  return result.ok
    ? <span className="badge badge-success" style={styles.badge}>{`Reachable${result.status ? ` · HTTP ${result.status}` : ''}`}</span>
    : <span className="badge badge-warning" style={styles.badge}>{`Unreachable${result.status ? ` · HTTP ${result.status}` : ''}`}</span>;
}

const styles = {
  sectionTitle: {
    fontSize: '1.15rem',
    fontWeight: '700',
    fontFamily: 'var(--font-display)',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    borderBottom: 'none',
    paddingBottom: 0,
    margin: 0
  },
  meta: { fontSize: '0.75rem', color: 'hsl(var(--color-text-secondary))', wordBreak: 'break-word' },
  badge: { fontSize: '0.65rem' },
  miniBtn: {
    height: '26px', padding: '0 0.65rem', fontSize: '0.71rem', fontWeight: '600', borderRadius: '6px', border: '1px solid #cbd5e1',
    background: '#ffffff', color: '#334155', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.3rem'
  },
  inspectBtn: { alignSelf: 'flex-start', fontSize: '0.75rem', padding: '0.3rem 0.7rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }
};
