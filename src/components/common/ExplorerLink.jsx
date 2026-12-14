import React from 'react';
import { ExternalLink } from 'lucide-react';
import { useApp } from '../../context/AppContext';

// Link to a transaction or address on the chain's block explorer (P12, §7.3). Josep built these
// links inline from a hard-coded host (`${explorerBaseUrl}/tx/${hash}`, `/address/${addr}`,
// `b4:TokensView.jsx:130, 455, 691`, `b4:KeysView.jsx:122, 2014`); the explorer now comes from
// /signerapp/api/config (`chains.<id>.explorer`, F3a), so no explorer host is in the bundle.
//
//   <ExplorerLink chainId={100} tx="0x…" />          the hash, linked to <explorer>/tx/<hash>
//   <ExplorerLink chainId={100} address="0x…" />     the address, linked to <explorer>/address/<addr>
//   <ExplorerLink chainId={100} tx="0x…">View transaction on explorer</ExplorerLink>   his own label
//
// Always an inline element (it is used inside sentences). The link is made only for a well-formed
// hash (0x + 64 hex) or address (0x + 40 hex) and an https explorer from the configuration;
// otherwise the value itself (hash or address, never the label) is shown as plain text with the
// reason in its tooltip, never as a guessed link (I10).

const TX_RE = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

// A plain https base URL only: no credentials, query or fragment (not even a bare '?' or '#', which
// URL parsing reports as empty). Rebuilt from origin + path so nothing else can leak into the link.
function explorerBase(value) {
  if (typeof value !== 'string' || !value || /[?#]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export default function ExplorerLink({ chainId, tx, address, children }) {
  const app = useApp();
  const config = app.slices?.config || {};
  const id = chainId ?? config.defaultChainId ?? 100;
  const chain = config.chains?.[id];
  const base = explorerBase(chain?.explorer);

  const value = tx || address || '';
  if (!value) return null;
  const kind = tx ? 'tx' : 'address';
  const wellFormed = kind === 'tx' ? TX_RE.test(value) : ADDRESS_RE.test(value);

  if (!base || !wellFormed) {
    const why = !wellFormed
      ? `not a valid ${kind === 'tx' ? 'transaction hash' : 'address'}`
      : `no block explorer configured for chain ${id}`;
    return (
      <span className="mono-display" title={`chain ${id}: ${why}`} style={styles.text}>
        {value}
      </span>
    );
  }

  const href = `${base}/${kind}/${value}`;
  const explorerName = chain?.name ? `${chain.name} explorer` : 'block explorer';
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={children ? undefined : 'mono-display'}
      title={`View ${kind === 'tx' ? 'transaction' : 'address'} ${value} on the ${explorerName}`}
      style={styles.link}
    >
      {children ?? value}
      <ExternalLink size={11} style={styles.icon} aria-hidden="true" />
    </a>
  );
}

const styles = {
  text: { wordBreak: 'break-all' },
  link: { wordBreak: 'break-all', color: 'hsl(var(--color-primary))', textDecoration: 'none' },
  icon: { display: 'inline', verticalAlign: '-1px', marginLeft: '0.2rem' }
};
