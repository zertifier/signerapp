import React, { useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { useApp } from '../../context/AppContext';

// Network/chain status UI (P12, §7.3, §9.1 S14). Restored from Josep's b4 network snippets: his
// header network pill (green dot + "Gnosis Chain Mainnet", red border on a mismatch,
// `b4:Header.jsx:94-117`) and his "MetaMask Network Mismatch" banner with its switch button
// (`b4:TokensView.jsx:238-266`). What changed: the switch goes through `switchToGnosis()` of the
// session slice (F2), i.e. `ensureChain` with the chain parameters served by
// /signerapp/api/config (D12), so no RPC host is in the bundle; there is no network selector
// (D31: production chain only) and no mock mode.
//
//   <ChainGuard requiredChainId={100}>…content that needs chain 100…</ChainGuard>
//   <ChainGuard requiredChainId={100} />     a status line only (nothing while on the right chain)
//   <ChainBadge requiredChainId={100} />     his network pill (the Header keeps its own copy, P1)
//
// ChainGuard fails closed: its children render only while `useApp().chainId` is exactly
// `requiredChainId` (a number). Otherwise it shows the wrong-network banner and, when the wallet is
// a browser extension and the required chain is the configured one, the switch button. runTx still
// re-checks the chain immediately before every send (I9); this is defence in depth and guidance.

// His labels (`b4:TokensView.jsx:230, 256`).
const HIS_LABELS = { 100: 'Gnosis Chain Mainnet', 10200: 'Gnosis Chiado Testnet' };

function chainLabel(id, chains) {
  if (id === null || id === undefined || id === '') return 'no network';
  if (typeof id === 'number' && HIS_LABELS[id]) return HIS_LABELS[id];
  const name = typeof id === 'number' ? chains?.[id]?.name : null;
  return name ? `${name} (chain ${id})` : `Chain ID ${id}`;
}

function shortName(id, chains) {
  const name = chains?.[id]?.name;
  if (name) return name;
  return id === 100 ? 'Gnosis' : `chain ${id}`;
}

// Everything the two components need, from the context (no wallet import: §3.2 rules).
function useChainStatus(requiredChainId) {
  const app = useApp();
  const session = app.slices?.session || {};
  const config = app.slices?.config || {};
  const chains = config.chains || {};
  const defaultChainId = Number(session.defaultChainId ?? config.defaultChainId ?? 100);
  const required = requiredChainId ?? defaultChainId;
  const chainId = app.chainId ?? null;
  const connected = Boolean(app.walletAddress ?? app.isWalletConnected);
  const hasExtension = typeof session.getProvider === 'function' ? Boolean(session.getProvider()) : Boolean(session.extensionAddress);
  return {
    required,
    chainId,
    chains,
    connected,
    theme: app.theme,
    ok: chainId === required,
    // switchToGnosis() switches to the configured chain only, and only an extension can switch.
    canSwitch: connected && hasExtension && required === defaultChainId && typeof app.switchToGnosis === 'function',
    switchToGnosis: app.switchToGnosis
  };
}

/**
 * His header network pill (`b4:Header.jsx:74-117`): green dot and the app's network label always;
 * on a mismatch only the border (and a faint red fill) turns red, as in his pill. The wallet's chain
 * goes in the tooltip. Theme-aware colours are his pillBg / pillBorder / pillTextColor.
 */
export function ChainBadge({ requiredChainId }) {
  const { required, chainId, chains, connected, ok, theme } = useChainStatus(requiredChainId);
  const mismatch = connected && !ok;
  const isDark = theme === 'dark';
  const pillBg = isDark ? 'rgba(255, 255, 255, 0.08)' : '#f1f3f5';
  const pillBorder = isDark ? 'rgba(255, 255, 255, 0.15)' : '#ced4da';
  const pillTextColor = isDark ? '#ffffff' : '#000000';
  const tip = mismatch
    ? `Your wallet is on ${chainLabel(chainId, chains)}; ${chainLabel(required, chains)} is required`
    : chainLabel(required, chains);
  return (
    <span
      role="status"
      aria-label={tip}
      title={tip}
      style={{
        ...styles.pill,
        borderColor: mismatch ? '#ef4444' : pillBorder,
        backgroundColor: mismatch ? 'rgba(239, 68, 68, 0.05)' : pillBg,
        color: pillTextColor
      }}
    >
      <span style={styles.dot} />
      <span style={{ ...styles.networkLabel, color: pillTextColor }}>{chainLabel(required, chains)}</span>
    </span>
  );
}

function errorText(err) {
  if (err?.code === 4001) return 'Request rejected in your wallet.';
  return err?.message || String(err);
}

export default function ChainGuard({ requiredChainId, children = null }) {
  const status = useChainStatus(requiredChainId);
  const [isSwitching, setIsSwitching] = useState(false);
  const [switchError, setSwitchError] = useState(null);
  const { required, chainId, chains, connected, ok, canSwitch } = status;
  // A refused switch is reported for the network it was tried from only: any chain change reported
  // by the wallet (including a detour through the right chain) starts the banner clean.
  const [errorChainId, setErrorChainId] = useState(chainId);
  if (errorChainId !== chainId) {
    setErrorChainId(chainId);
    if (switchError) setSwitchError(null);
  }

  if (ok) return children;

  const handleSwitch = async () => {
    setSwitchError(null);
    setIsSwitching(true);
    try {
      await status.switchToGnosis();
    } catch (err) {
      setSwitchError(errorText(err));
    } finally {
      setIsSwitching(false);
    }
  };

  let explanation;
  if (!connected) {
    explanation = <>No wallet is connected. Log in with a wallet on <strong>{chainLabel(required, chains)}</strong> to continue.</>;
  } else if (chainId === null) {
    explanation = <>Your wallet did not report a network. Open it and select <strong>{chainLabel(required, chains)}</strong>.</>;
  } else {
    explanation = (
      <>
        This page needs <strong>{chainLabel(required, chains)}</strong>, but your wallet is connected to <strong>{chainLabel(chainId, chains)}</strong>.
        {!canSwitch && <> Switch the network in your wallet.</>}
      </>
    );
  }

  return (
    <div className="glass-panel max-sm:!px-4" role="status" style={styles.banner}>
      <div className="max-lg:min-w-0">
        <h4 style={styles.title}>{`Wrong network: chain ${required} required`}</h4>
        <p style={styles.text}>{explanation}</p>
        {switchError && <p style={{ ...styles.text, color: '#f87171' }}>Network not switched: {switchError}</p>}
      </div>
      {canSwitch && (
        <button
          type="button"
          onClick={handleSwitch}
          disabled={isSwitching}
          className="btn-primary max-lg:min-h-[40px]"
          style={{ ...styles.button, opacity: isSwitching ? 0.7 : 1, cursor: isSwitching ? 'wait' : 'pointer' }}
        >
          {isSwitching ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
          <span>{isSwitching ? 'Switching…' : `Switch to ${shortName(required, chains)}`}</span>
        </button>
      )}
    </div>
  );
}

const styles = {
  // His mismatch banner (b4:TokensView.jsx:240-250).
  banner: {
    padding: '1rem 1.25rem',
    borderLeft: '4px solid #ef4444',
    backgroundColor: 'rgba(239, 68, 68, 0.03)',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '1rem',
    flexWrap: 'wrap'
  },
  title: { fontSize: '0.9rem', fontWeight: '700', color: '#f87171', margin: 0 },
  text: { fontSize: '0.8rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem', marginBottom: 0, lineHeight: '1.4' },
  button: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.4rem',
    fontSize: '0.8rem',
    padding: '0.5rem 1.25rem',
    background: '#ef4444',
    border: 'none',
    boxShadow: 'none'
  },
  // His header pill (b4:Header.jsx:96-117, styles.selectorBtn / networkLabel).
  pill: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.65rem',
    padding: '0.45rem 1rem',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '9999px',
    fontSize: '0.82rem',
    fontWeight: '700'
  },
  dot: { width: '8px', height: '8px', borderRadius: '50%', flexShrink: 0, backgroundColor: '#10b981', boxShadow: '0 0 8px rgba(16, 185, 129, 0.6)' },
  networkLabel: { letterSpacing: '-0.01em', whiteSpace: 'nowrap' }
};
