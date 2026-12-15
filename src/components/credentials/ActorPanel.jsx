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
  const didUrl = current ? (current.didUrl || didWebToDocumentUrl(current.did)) : null;

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
        <h3 className="card-title" style={styles.sectionTitle}>
          {icon}
          {title}
        </h3>
        {onCheckHealth && (
          <button type="button" className="btn-ghost btn-sm" onClick={onCheckHealth} disabled={isCheckingHealth} title="Asks the SignerApp relay to check every allowlisted notary and Clearing House (result cached by the server for 10 minutes)">
            {isCheckingHealth ? <RefreshCw size={13} style={{ animation: 'spin 1s linear infinite' }} /> : <Activity size={13} />}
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
          <details className="details">
            <summary>How this route works</summary>
            <p data-actor-note="" className="hint" style={{ margin: '0.35rem 0 0' }}>{note(current)}</p>
          </details>
        )}

        {current && (
          <div
            style={{
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm)',
              padding: showDetails ? '0.75rem 0.9rem' : '0.55rem 0.9rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.6rem'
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
              <span style={{ fontWeight: 500, fontSize: '14px', color: 'var(--text)' }}>{current.name}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                {current.apiVersion && <span className="hint">{current.apiVersion}</span>}
                <HealthBadge result={health?.[current.id]} />
                {showDetails ? <ChevronUp size={15} style={{ color: 'var(--text-muted)', marginLeft: '0.2rem' }} /> : <ChevronDown size={15} style={{ color: 'var(--text-muted)', marginLeft: '0.2rem' }} />}
              </div>
            </div>

            {/* Metadata items (collapsible) */}
            {showDetails && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', paddingTop: '0.6rem', borderTop: '1px solid var(--border)' }}>
                {current.legalName && (
                  <div style={styles.meta}><span className="muted">Operator:</span> <span>{current.legalName}{current.region ? ` (${current.region})` : ''}</span></div>
                )}
                {current.credentialType && (
                  <div style={styles.meta}><span className="muted">Output credential:</span> <code className="mono-id">{current.credentialType}</code></div>
                )}
                <div style={styles.meta}>
                  <span className="muted">{endpointLabel || (kind === 'notary' ? 'Notary endpoint' : 'Compliance endpoint')}:</span>{' '}
                  <code className="mono-id">{current.endpoint}</code>
                </div>
                <div style={styles.meta}>
                  <span className="muted">{current.kind === 'dispatcher' ? 'Dispatcher did:web:' : 'W3C did:web:'}</span> <code className="mono-id">{current.did}</code>
                </div>
                {current.kind === 'dispatcher' && (
                  <div style={styles.meta}>
                    <span className="muted">Credential signed by:</span>{' '}
                    {current.engineDid
                      ? <>the Loire compliance engine it forwards to, whose credential it returns unchanged: seen on 2026-12-15 forwarding to its accredited engine <code className="mono-id">{current.engineDid}</code>. The app rejects a credential from an engine that is not accredited.</>
                      : 'the Loire compliance engine it forwards to, whose credential it returns unchanged. Not tried yet: which engine it forwards to has not been seen. The app rejects a credential from an engine that is not accredited.'}
                  </div>
                )}
                {current.tested && (
                  <div style={styles.meta}><span className="muted">Tested:</span> <span>{current.tested}</span></div>
                )}
                {didUrl && (
                  <div style={styles.meta}>
                    <span className="muted">Resolved did.json URL:</span>{' '}
                    <a href={didUrl} target="_blank" rel="noopener noreferrer" className="mono-id" style={{ color: 'var(--accent)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                      {didUrl} <ExternalLink size={11} />
                    </a>
                  </div>
                )}
                {health?.[current.id] && (
                  <div style={styles.meta}>
                    <span className="muted">Status:</span>{' '}
                    {health[current.id].ok ? 'answered' : 'did not answer properly'}
                    {health[current.id].status ? ` with HTTP ${health[current.id].status}` : ''}
                    {health[current.id].error ? ` (${health[current.id].error})` : ''}
                    {health[current.id].upstream ? ` · ${health[current.id].upstream}` : ''}
                    {healthCheckedAt ? ` · checked ${healthCheckedAt}${healthCached ? ' (server cache)' : ''}` : ''}
                  </div>
                )}
                {onInspect && (
                  <button type="button" className="btn-secondary btn-sm" onClick={() => onInspect({ ...current, didUrl, isNotary: kind === 'notary' })} style={{ alignSelf: 'flex-start' }}>
                    <Key size={13} style={{ color: 'var(--text-muted)' }} />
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
    return <span className="pill">Not checked</span>;
  }
  return result.ok
    ? <span className="pill pill-ok">{`Reachable${result.status ? ` · HTTP ${result.status}` : ''}`}</span>
    : <span className="pill pill-warn">{`Unreachable${result.status ? ` · HTTP ${result.status}` : ''}`}</span>;
}

const styles = {
  sectionTitle: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    margin: 0
  },
  meta: { fontSize: '13px', color: 'var(--text-secondary)', wordBreak: 'break-word' }
};
