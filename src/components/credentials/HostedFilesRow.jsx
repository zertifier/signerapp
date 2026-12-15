import React from 'react';
import { CheckCircle2, Clock, ExternalLink, FileText, Globe, RefreshCw, XCircle } from 'lucide-react';

// Josep's "Hosted Files" row (b4290ec DidCredentialsView: compact pills, n/m live, Check hosting),
// for the files of the set's folder https://<domain>/.well-known/danube/<org>/<sub>/ (C7, OD2), with HEAD's rate-limited state (HTTP 429
// from the SignerApp relay says nothing about the file). Presentational (P3a): the caller runs the
// read-only checks (resolve relay) and passes their results.
//
// Props
//   baseUrl                       location.baseUrl: https://<domain>/.well-known/danube/<org>/<sub>/ (trailing slash)
//   files: string[]               names to show (CREDENTIAL_FILES)
//   hosting: { [name]: {status:'checking'|'found'|'missing'|'error'|'rate-limited', httpStatus?} }
//   isChecking, onCheck()         "Check hosting"
//   actions                       extra buttons next to "Check hosting" (e.g. "Load published set")
export default function HostedFilesRow({ baseUrl, files = [], hosting = {}, isChecking = false, onCheck, actions }) {
  if (!baseUrl) return null;
  const foundCount = files.filter(f => hosting[f]?.status === 'found').length;
  const rateLimitedCount = files.filter(f => hosting[f]?.status === 'rate-limited').length;
  const allFound = files.length > 0 && foundCount === files.length;
  return (
    <div style={styles.box}>
      <div style={styles.header}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', minWidth: 0 }}>
          <Globe size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text)' }}>Hosted files</span>
          <a href={baseUrl} target="_blank" rel="noopener noreferrer" className="mono-id" style={styles.baseLink}>{baseUrl}</a>
          <span className={allFound ? 'pill pill-ok' : 'pill'}>
            {isChecking ? 'Checking...' : `${foundCount}/${files.length} live`}
          </span>
        </div>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {onCheck && (
            <button type="button" className="btn-secondary btn-sm" onClick={onCheck} disabled={isChecking} style={{ cursor: isChecking ? 'wait' : 'pointer' }}>
              <RefreshCw size={12} style={isChecking ? { animation: 'spin 1s linear infinite' } : {}} />
              <span>Check hosting</span>
            </button>
          )}
          {actions}
        </div>
      </div>

      {/* Compact single-row list of the files of the set: a status icon, the name, the HTTP status */}
      <div className="max-lg:!flex-wrap" style={styles.pills}>
        {files.map(filename => {
          const st = hosting[filename];
          const isFound = st?.status === 'found';
          const isMissing = st?.status === 'missing' || st?.status === 'error';
          const isChecking = st?.status === 'checking';
          const isRateLimited = st?.status === 'rate-limited';
          const title = isFound ? `${filename} — Published (HTTP ${st.httpStatus || 200})`
            : isRateLimited ? 'Not checked: the SignerApp backend limited the requests (HTTP 429). Try "Check hosting" again in a moment.'
              : st?.status === 'error' ? `${filename} — Could not be checked (network or server error)`
                : isMissing ? `${filename} — Not found (HTTP ${st?.httpStatus || 404})`
                  : isChecking ? `Checking ${filename}...` : `${filename} — not checked yet`;
          return (
            <a
              key={filename}
              href={`${baseUrl}${filename}`}
              target="_blank"
              rel="noopener noreferrer"
              title={title}
              className="max-lg:min-h-10 max-sm:!whitespace-normal max-sm:!shrink max-sm:max-w-full max-sm:[overflow-wrap:anywhere]"
              style={styles.pill}
            >
              {isFound && <CheckCircle2 size={12} className="text-ok" style={{ flexShrink: 0 }} />}
              {isMissing && <XCircle size={12} className="text-err" style={{ flexShrink: 0 }} />}
              {isRateLimited && <Clock size={12} className="text-warn" style={{ flexShrink: 0 }} />}
              {isChecking && <RefreshCw size={11} style={{ color: 'var(--text-muted)', flexShrink: 0, animation: 'spin 1s linear infinite' }} />}
              {!isFound && !isMissing && !isChecking && !isRateLimited && <FileText size={11} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />}
              <span className="mono-id" style={{ fontSize: '12px', color: isMissing ? 'var(--danger-text)' : 'var(--text-secondary)' }}>
                {filename}
              </span>
              {isRateLimited
                ? <span className="text-warn" style={{ fontSize: '12px' }}>rate limited</span>
                : st?.httpStatus ? (
                  <span style={{ fontSize: '12px', color: isFound ? 'var(--text-muted)' : 'var(--danger-text)' }}>
                    {st.httpStatus}
                  </span>
                ) : null}
              <ExternalLink size={10} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            </a>
          );
        })}
      </div>
      {rateLimitedCount > 0 && !isChecking && (
        <div className="hint text-warn" style={{ padding: '0 0.85rem 0.65rem' }}>
          {rateLimitedCount} file{rateLimitedCount === 1 ? ' was' : 's were'} not checked: the SignerApp backend is limiting requests from you (HTTP 429).
          This says nothing about whether {rateLimitedCount === 1 ? 'it is' : 'they are'} published. Try &quot;Check hosting&quot; again in a moment.
        </div>
      )}
    </div>
  );
}

const styles = {
  box: {
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border)',
    background: 'var(--surface)',
    overflow: 'hidden'
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: '0.6rem',
    padding: '0.55rem 0.85rem',
    background: 'var(--surface-subtle)',
    borderBottom: '1px solid var(--border)'
  },
  baseLink: { fontSize: '12px', textDecoration: 'none', wordBreak: 'break-all' },
  pills: { display: 'flex', flexWrap: 'nowrap', alignItems: 'center', gap: '0.4rem', padding: '0.6rem 0.85rem', overflowX: 'auto' },
  pill: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.3rem',
    padding: '0.2rem 0.5rem',
    borderRadius: '6px',
    border: '1px solid var(--border)',
    textDecoration: 'none',
    whiteSpace: 'nowrap',
    flexShrink: 0
  }
};
