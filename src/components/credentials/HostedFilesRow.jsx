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
          <Globe size={14} style={{ color: '#64748b', flexShrink: 0 }} />
          <span style={{ fontSize: '0.74rem', fontWeight: '700', color: '#334155' }}>Hosted Files</span>
          <a href={baseUrl} target="_blank" rel="noopener noreferrer" style={styles.baseLink}>{baseUrl}</a>
          <span
            style={{
              ...styles.count,
              background: allFound ? 'rgba(16, 185, 129, 0.12)' : 'rgba(245, 158, 11, 0.14)',
              color: allFound ? '#047857' : '#b45309',
              border: allFound ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(245, 158, 11, 0.35)'
            }}
          >
            {isChecking ? 'Checking...' : `${foundCount}/${files.length} live`}
          </span>
        </div>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {onCheck && (
            <button type="button" onClick={onCheck} disabled={isChecking} style={{ ...styles.btn, cursor: isChecking ? 'wait' : 'pointer' }}>
              <RefreshCw size={11} style={isChecking ? { animation: 'spin 1s linear infinite' } : {}} />
              <span>Check hosting</span>
            </button>
          )}
          {actions}
        </div>
      </div>

      {/* Compact single-row pills for the files of the set */}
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
              style={{
                ...styles.pill,
                background: isFound ? 'rgba(16, 185, 129, 0.06)' : isMissing ? 'rgba(239, 68, 68, 0.06)' : isRateLimited ? 'rgba(245, 158, 11, 0.08)' : '#f8fafc',
                border: isFound ? '1px solid rgba(16, 185, 129, 0.28)' : isMissing ? '1px solid rgba(239, 68, 68, 0.3)' : isRateLimited ? '1px solid rgba(245, 158, 11, 0.35)' : '1px solid #e2e8f0'
              }}
            >
              {isFound && <CheckCircle2 size={11} style={{ color: '#10b981', flexShrink: 0 }} />}
              {isMissing && <XCircle size={11} style={{ color: '#ef4444', flexShrink: 0 }} />}
              {isRateLimited && <Clock size={11} style={{ color: '#d97706', flexShrink: 0 }} />}
              {isChecking && <RefreshCw size={10} style={{ color: '#0284c7', flexShrink: 0, animation: 'spin 1s linear infinite' }} />}
              {!isFound && !isMissing && !isChecking && !isRateLimited && <FileText size={10} style={{ color: '#94a3b8', flexShrink: 0 }} />}
              <span style={{ fontSize: '0.66rem', fontFamily: 'var(--font-mono)', fontWeight: '600', color: isFound ? '#0f172a' : isMissing ? '#b91c1c' : '#334155' }}>
                {filename}
              </span>
              {isRateLimited
                ? <span style={{ fontSize: '0.59rem', fontWeight: '700', color: '#b45309' }}>rate limited</span>
                : st?.httpStatus ? (
                  <span
                    style={{
                      fontSize: '0.59rem', fontFamily: 'var(--font-mono)', fontWeight: '700', padding: '0.04rem 0.28rem', borderRadius: '4px',
                      background: isFound ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.12)',
                      color: isFound ? '#047857' : '#dc2626'
                    }}
                  >
                    {st.httpStatus}
                  </span>
                ) : null}
              <ExternalLink size={9} style={{ color: '#94a3b8', flexShrink: 0 }} />
            </a>
          );
        })}
      </div>
      {rateLimitedCount > 0 && !isChecking && (
        <div style={{ fontSize: '0.74rem', color: '#b45309', padding: '0 0.8rem 0.6rem' }}>
          {rateLimitedCount} file{rateLimitedCount === 1 ? ' was' : 's were'} not checked: the SignerApp backend is limiting requests from you (HTTP 429).
          This says nothing about whether {rateLimitedCount === 1 ? 'it is' : 'they are'} published. Try &quot;Check hosting&quot; again in a moment.
        </div>
      )}
    </div>
  );
}

const styles = {
  box: {
    marginTop: '0.7rem',
    borderRadius: '10px',
    border: '1px solid #e2e8f0',
    background: '#ffffff',
    overflow: 'hidden',
    boxShadow: '0 2px 6px rgba(0, 0, 0, 0.04)'
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: '0.6rem',
    padding: '0.55rem 0.9rem',
    background: '#f8fafc',
    borderBottom: '1px solid #e2e8f0'
  },
  baseLink: { fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: '#0284c7', textDecoration: 'none', wordBreak: 'break-all' },
  count: { fontSize: '0.68rem', fontWeight: '700', padding: '0.14rem 0.5rem', borderRadius: '999px' },
  btn: {
    height: '26px',
    padding: '0 0.65rem',
    fontSize: '0.71rem',
    fontWeight: '600',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
    background: '#ffffff',
    color: '#334155',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.3rem'
  },
  pills: { display: 'flex', flexWrap: 'nowrap', alignItems: 'center', gap: '0.35rem', padding: '0.6rem 0.8rem', overflowX: 'auto' },
  pill: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.28rem',
    padding: '0.28rem 0.48rem',
    borderRadius: '6px',
    textDecoration: 'none',
    whiteSpace: 'nowrap',
    flexShrink: 0,
    transition: 'all 0.15s ease'
  }
};
