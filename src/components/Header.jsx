// Josep's header (b4290ec) restored by P1 (docs/RESTORE-SPEC.md §9.1 S14, D11, D21, D31), merged with
// HEAD's safety pills: the DID the credentials are signed for and the signing key in use, told
// truthfully (tab-only key vs vault key, .cr/F1.md). Everything shown comes from real state: the
// session (wallet, chain), balances read through /signerapp/api/rpc (null until read: shown as "—"),
// the chains of /signerapp/api/config. Nothing here signs or sends anything; "+ MetaMask" asks the
// browser wallet to switch to (or add) the configured chain, or connects it as the main account.
import React, { useState, useRef, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import {
  Menu,
  ChevronDown, Check, Usb, Cpu, Fingerprint, Key, Fuel, KeyRound, ShieldCheck, X, LogOut, Download, AlertTriangle
} from 'lucide-react';
import GasRequestModal from './GasRequestModal';

// Conic-gradient web3 avatar blockie
const ConicAvatar = ({ address, className }) => {
  const hash = address || "0x0000000000000000000000000000000000000000";
  const c1 = `#${hash.slice(2, 8)}`;
  const c2 = `#${hash.slice(8, 14)}`;
  const c3 = `#${hash.slice(14, 20)}`;

  return (
    <div className={className} style={{
      width: '26px',
      height: '26px',
      borderRadius: '50%',
      background: `conic-gradient(${c1}, ${c2}, ${c3}, ${c1})`,
      border: '1.5px solid rgba(255, 255, 255, 0.25)',
      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.2)',
      flexShrink: 0
    }} />
  );
};

const EXTENSION_KINDS = ['metamask', 'trezor'];
const EXTENSION_CONNECTED = Symbol('extension-connected');

// His account labels and icons per login method (the identity, D2). The Trezor tile connects a
// browser-wallet (EIP-6963) account, which this app cannot check is held on a hardware device, so
// the label names the route, not a hardware claim (I10, §11.2).
const METHOD = {
  trezor: { label: 'Trezor login', Icon: Usb, color: '#10b981', title: 'Connected through the Trezor tile. This app cannot verify that the account is held on a hardware device.' },
  tpm: { label: 'TPM Device Passkey', Icon: Cpu, color: '#6366f1' },
  passkey: { label: 'Passkey Account', Icon: Fingerprint, color: '#8b5cf6' },
  keystore: { label: 'Keystore Account', Icon: Key, color: '#06b6d4' }
};

function chainName(chains, id) {
  if (chains?.[id]?.name) return id === 100 && /^gnosis$/i.test(chains[id].name) ? 'Gnosis Chain Mainnet' : chains[id].name;
  if (id === 100) return 'Gnosis Chain Mainnet';
  if (id === 10200) return 'Gnosis Chiado Testnet';
  return `Chain ${id}`;
}

/**
 * The chains the network dropdown lists: the chain this app uses, plus Chiado (10200) when the
 * server configures that test deployment (D31). Other /config chains are not the app's own: chain 1
 * is only the ENS read relay (D30), so it is never offered here nor called a test deployment (I10).
 */
const CHIADO_CHAIN_ID = 10200;
function headerChainIds(chains, defaultChainId) {
  const ids = [defaultChainId];
  if (defaultChainId !== CHIADO_CHAIN_ID && chains?.[CHIADO_CHAIN_ID]) ids.push(CHIADO_CHAIN_ID);
  return ids;
}

/** After "+ MetaMask" connected the browser wallet: ask for the switch only while it is on another chain. */
// eslint-disable-next-line react-refresh/only-export-components -- P1 owns only this file; a test hook, not used by other modules
export function extensionConnectedText(chainId, defaultChainId, chains) {
  return chainId && chainId !== defaultChainId
    ? `Browser wallet connected. Click "+ MetaMask" again to switch it to ${chainName(chains, defaultChainId)}.`
    : 'Browser wallet connected.';
}

/** His "Gas: 0.0000 xDAI" figure: 4 decimals of a decimal string, or "—" while not read. */
function gasFigure(balance) {
  if (balance === null || balance === undefined || balance === '') return '—';
  const n = Number.parseFloat(balance);
  return Number.isFinite(n) ? n.toFixed(4) : '—';
}

// Narrow screens (< 1024 px, the drawer layout): tighter chips, about 38 px high, text at 12 px.
// The inline styles stay the desktop look; these utilities only apply below lg.
const CHIP = 'max-lg:min-h-[38px] max-lg:!py-0 max-lg:!px-3 max-lg:!text-xs';
const ICON_CHIP = 'max-lg:min-h-[38px] max-lg:min-w-[38px] max-lg:justify-center max-lg:!py-0';
const SAFETY_PILL = 'max-lg:!shrink-0 max-lg:min-h-[34px] max-lg:!py-0 max-lg:!px-3 max-lg:!text-xs max-lg:!max-w-[min(340px,100%)]';

function download(fileName, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function Header({ onOpenNav, isNavOpen = false } = {}) {
  const app = useApp();
  const {
    walletAddress, walletType, chainId, connectWallet, switchToGnosis, logout, disconnectWallet, theme,
    xDaiBalance, childXDaiBalance, usdcBalance, childUsdcBalance,
    didWeb, activeSigningKey, signingKey, clearSigningKey
  } = app;
  const sessionSlice = app.slices?.session ?? {};
  const vaultSlice = app.slices?.vault ?? {};
  const configSlice = app.slices?.config ?? {};
  const defaultChainId = Number(app.defaultChainId ?? sessionSlice.defaultChainId ?? configSlice.defaultChainId) || 100;
  const chains = configSlice.chains ?? {};
  const extensionAddress = app.mainWalletAddress ?? sessionSlice.extensionAddress ?? null;
  const exportPasskeyWallet = app.exportPasskeyWallet ?? vaultSlice.exportPasskeyWallet;
  const providerName = (app.providerInfo ?? sessionSlice.providerInfo)?.name || null;

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isFaucetModalOpen, setIsFaucetModalOpen] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [networkMessage, setNetworkMessage] = useState('');
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [backupPassword, setBackupPassword] = useState('');
  const [backupConfirm, setBackupConfirm] = useState('');
  const [backupMessage, setBackupMessage] = useState('');
  const [isBackingUp, setIsBackingUp] = useState(false);
  const dropdownRef = useRef(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handleCopy = () => {
    if (!walletAddress) return;
    navigator.clipboard.writeText(walletAddress);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  const truncateAddress = (addr) => {
    if (!addr) return '';
    return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  };

  const hasExtension = EXTENSION_KINDS.includes(walletType) || Boolean(extensionAddress);
  const isNetworkMismatch = Boolean(walletAddress && chainId && chainId !== defaultChainId);
  const networkLabel = !walletAddress || !chainId || chainId === defaultChainId
    ? chainName(chains, defaultChainId)
    : `Wrong network (${chainName(chains, chainId)})`;

  // "+ MetaMask" (his EIP-3085 button): switch the browser wallet to the configured chain (it adds
  // the chain when missing, parameters from /signerapp/api/config); with a software login and no
  // browser wallet yet, connect it as the main account first (D11).
  const handleAddMetaMask = async () => {
    setNetworkMessage('');
    try {
      if (!hasExtension) {
        await connectWallet('metamask');
        // Worded on the next render from the wallet's chain (session chainId follows the browser wallet).
        setNetworkMessage(EXTENSION_CONNECTED);
        return;
      }
      await switchToGnosis();
    } catch (err) {
      setNetworkMessage(err?.code === 4001 ? 'You rejected the request in your wallet.' : (err?.message || 'The wallet did not switch network.'));
    }
  };

  const handleNetworkSelect = async (id) => {
    setIsDropdownOpen(false);
    if (id === defaultChainId && hasExtension && chainId !== defaultChainId) await handleAddMetaMask();
  };

  // Native gas balance of the identity (his "Gas" pill): the browser wallet's for an extension
  // login, the software wallet's ("child") for keystore/passkey/TPM logins.
  const identityIsExtension = EXTENSION_KINDS.includes(walletType);
  const gasBalance = identityIsExtension ? xDaiBalance : childXDaiBalance;
  const usdc = identityIsExtension ? usdcBalance : childUsdcBalance;
  const gasUnits = gasFigure(gasBalance);
  const gasSymbol = 'xDAI';

  // The key signing uses (.cr/F1.md): the vault's, else the SigningKeyCard's tab-only key.
  const key = activeSigningKey ?? signingKey ?? null;
  const keyFromVault = key?.source === 'vault';
  // A key loaded on the Keys page (his "Smart Contract" key at login, an imported one...) that does not
  // sign because no certificate, or another certificate, is loaded: shown as such, not as "no key".
  const keyOnlyInVault = !key && Boolean(vaultSlice.hasGaiaKey);
  const keyLabel = !key
    ? (keyOnlyInVault
      ? `${vaultSlice.alg || 'A'} key loaded${vaultSlice.keySource === 'chain' ? ' (Smart Contract)' : ''}, ${app.x509Cert?.content ? 'not this certificate\'s key' : 'no matching certificate'}`
      : 'No signing key loaded')
    : keyFromVault
      ? `${key.alg} key from the vault${vaultSlice.protectionLabel ? ` (${vaultSlice.protectionLabel})` : ''}`
      : `${key.alg} signing key loaded (this tab only)`;
  const forgetKey = keyFromVault ? vaultSlice.clearKey : clearSigningKey;

  const isPasskeyLogin = walletType === 'passkey' || walletType === 'tpm';
  const handleBackup = async (e) => {
    e.preventDefault();
    setBackupMessage('');
    if (backupPassword !== backupConfirm) {
      setBackupMessage('Passwords do not match.');
      return;
    }
    setIsBackingUp(true);
    try {
      const { fileName, text } = await exportPasskeyWallet(backupPassword);
      download(fileName, text);
      setBackupPassword('');
      setBackupConfirm('');
      setBackupMessage(`Downloaded ${fileName}. Keep it with its password: it opens this wallet on any device (Keystore login).`);
    } catch (err) {
      setBackupMessage(err?.message || 'The backup could not be made.');
    } finally {
      setIsBackingUp(false);
    }
  };

  // Theme-aware variables for pill styles to support both light and dark mode seamlessly
  const isDark = theme === 'dark';
  const pillBg = isDark ? 'rgba(255, 255, 255, 0.08)' : '#f1f3f5';
  const pillBorder = isDark ? 'rgba(255, 255, 255, 0.15)' : '#ced4da';
  const pillTextColor = isDark ? '#ffffff' : '#000000';
  const innerPillBg = isDark ? 'rgba(255, 255, 255, 0.12)' : '#e2e8f0';
  const innerPillTextColor = isDark ? '#d1d5db' : '#4b5563';
  const smallPill = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.45rem',
    backgroundColor: pillBg,
    border: `1px solid ${pillBorder}`,
    borderRadius: '9999px',
    padding: '0.4rem 0.9rem',
    fontSize: '0.78rem',
    fontWeight: '700',
    color: pillTextColor,
    minWidth: 0,
    maxWidth: '340px'
  };

  const baseMethod = METHOD[walletType] ?? { label: 'Web3 Account', Icon: null, color: '' };
  const method = walletType === 'trezor'
    ? { ...baseMethod, label: `${baseMethod.label} via ${providerName || 'browser wallet'}` }
    : baseMethod;
  const networkText = networkMessage === EXTENSION_CONNECTED
    ? extensionConnectedText(chainId, defaultChainId, chains)
    : networkMessage;
  const dropdownChains = headerChainIds(chains, defaultChainId);

  return (
    <header className="max-lg:!mb-4 max-lg:!gap-2 max-lg:!pt-0" style={styles.header}>
      <div className="max-lg:!gap-2" style={styles.row}>
        {/* Left Brand and logo */}
        <div className="max-lg:!gap-2.5" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          {onOpenNav && (
            <button
              type="button"
              className="nav-toggle"
              onClick={onOpenNav}
              aria-label="Open menu"
              aria-controls="app-sidebar"
              aria-expanded={isNavOpen}
              title="Menu"
            >
              <Menu size={20} />
            </button>
          )}
          <span className="max-lg:!text-[1.05rem]" style={{ fontSize: '1.2rem', fontWeight: '800', fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', color: 'hsl(var(--color-text-primary))' }}>
            Gaia-X DANUBE
          </span>
        </div>

        {/* Network Selector & Wallet Box flex container */}
        <div className="max-lg:!w-full max-lg:!justify-start max-lg:!gap-1.5" style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>

          {/* Network indicator + dropdown (chains of /signerapp/api/config) + Add to MetaMask Button */}
          <div className="max-lg:!gap-1.5 max-lg:flex-wrap max-lg:max-w-full max-lg:min-w-0" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <div ref={dropdownRef} className="max-lg:max-w-full max-lg:min-w-0" style={styles.networkSelectorContainer}>
              <button
                type="button"
                id="header-network"
                className={`${CHIP} max-lg:!gap-2 max-lg:max-w-full max-lg:min-w-0`}
                onClick={() => setIsDropdownOpen((open) => !open)}
                title={walletAddress && chainId ? `Wallet on chain ${chainId}; this app uses chain ${defaultChainId}` : `This app uses chain ${defaultChainId}`}
                style={{
                  ...styles.selectorBtn,
                  borderColor: isNetworkMismatch ? '#ef4444' : pillBorder,
                  backgroundColor: isNetworkMismatch ? 'rgba(239, 68, 68, 0.05)' : pillBg,
                  color: pillTextColor,
                  borderRadius: '9999px',
                  padding: '0.45rem 1rem',
                }}
              >
                <span style={{
                  width: '8px',
                  height: '8px',
                  borderRadius: '50%',
                  backgroundColor: isNetworkMismatch ? '#ef4444' : '#10b981',
                  boxShadow: isNetworkMismatch ? '0 0 8px rgba(239, 68, 68, 0.6)' : '0 0 8px rgba(16, 185, 129, 0.6)',
                }} />
                <span className="max-lg:min-w-0 max-lg:overflow-hidden max-lg:text-ellipsis" style={{ ...styles.networkLabel, color: isNetworkMismatch ? '#ef4444' : pillTextColor }}>
                  {networkLabel}
                </span>
                <ChevronDown size={14} className="shrink-0" />
              </button>

              {isDropdownOpen && (
                <div className="max-lg:max-w-[calc(100vw-2rem)]" style={styles.dropdownMenu} role="menu">
                  {dropdownChains.map((id) => {
                    const usable = id === defaultChainId;
                    const active = walletAddress ? chainId === id : usable;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="menuitem"
                        disabled={!usable}
                        onClick={() => handleNetworkSelect(id)}
                        style={{
                          ...styles.dropdownItem,
                          ...(active ? styles.dropdownItemActive : {}),
                          cursor: usable ? 'pointer' : 'not-allowed',
                          opacity: usable ? 1 : 0.6
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: '700' }}>
                          {active && <Check size={12} />}
                          {chainName(chains, id)}
                        </span>
                        <span className="max-lg:!text-xs" style={styles.networkInfoText}>
                          Chain ID {id}
                          {usable
                            ? (hasExtension && chainId !== id ? ' · click to switch your wallet' : ' · used by this app')
                            : ' · test deployment, not used for signing here' /* only Chiado, D31 */}
                        </span>
                      </button>
                    );
                  })}
                  {!hasExtension && walletAddress && (
                    <span className="max-lg:!text-xs" style={{ ...styles.networkInfoText, padding: '0.4rem 0.85rem' }}>
                      Your software wallet always signs for chain {defaultChainId}.
                    </span>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              id="header-add-metamask"
              className={CHIP}
              onClick={handleAddMetaMask}
              title={hasExtension
                ? 'Canviar o afegir la xarxa Gnosis Chain a MetaMask (EIP-3085)'
                : 'Connectar MetaMask (o un altre wallet del navegador) com a compte principal'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                backgroundColor: pillBg,
                border: `1px solid ${pillBorder}`,
                borderRadius: '9999px',
                padding: '0.45rem 0.85rem',
                fontSize: '0.78rem',
                fontWeight: '700',
                color: pillTextColor,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                whiteSpace: 'nowrap'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.borderColor = '#f97316';
                e.currentTarget.style.backgroundColor = isDark ? 'rgba(249, 115, 22, 0.12)' : 'rgba(249, 115, 22, 0.08)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.borderColor = pillBorder;
                e.currentTarget.style.backgroundColor = pillBg;
              }}
            >
              <span style={{ fontSize: '0.85rem', lineHeight: '1' }}>🦊</span>
              <span>+ MetaMask</span>
            </button>
          </div>

          {/* Gas Balance Pill (4 Decimals): opens his gas request form (D21) */}
          {walletAddress && (
            <button
              type="button"
              id="header-gas-pill"
              className={`${CHIP} max-lg:!gap-1.5`}
              onClick={() => setIsFaucetModalOpen(true)}
              title={`Available Gas Balance: ${gasUnits} ${gasSymbol}${usdc !== null && usdc !== undefined ? ` · USDC ${usdc}` : ''} — click to request xDAI`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                backgroundColor: pillBg,
                border: `1px solid ${pillBorder}`,
                borderRadius: '9999px',
                padding: '0.45rem 1rem',
                fontSize: '0.82rem',
                fontWeight: '700',
                color: pillTextColor,
                boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <Fuel size={14} style={{ color: '#10b981' }} />
              <span className="max-lg:!text-xs" style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: isDark ? 'rgba(255, 255, 255, 0.6)' : '#64748b', fontWeight: '700' }}>
                Gas:
              </span>
              <span style={{ fontFamily: 'var(--font-mono)', fontWeight: '800', letterSpacing: '-0.01em', color: '#10b981' }}>
                {gasUnits}
              </span>
              <span className="max-lg:!text-xs" style={{ fontSize: '0.72rem', color: isDark ? 'rgba(255, 255, 255, 0.6)' : '#64748b', fontWeight: '600' }}>
                {gasSymbol}
              </span>
            </button>
          )}

          {/* Wallet Box */}
          {walletAddress && (
            <div
              className="max-lg:min-h-[38px] max-lg:!py-0 max-lg:!pl-1.5 max-lg:!pr-1 max-lg:!gap-2 max-lg:max-w-full max-lg:min-w-0"
              style={{
                ...styles.walletBox,
                backgroundColor: pillBg,
                borderColor: pillBorder,
                borderRadius: '9999px',
                padding: '0.3rem 0.3rem 0.3rem 0.4rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.65rem',
              }}
              onClick={handleCopy}
              title="Copy the address"
            >
              <ConicAvatar address={walletAddress} className="max-lg:!w-[22px] max-lg:!h-[22px]" />
              <span className="max-lg:!text-xs max-lg:min-w-0" style={{
                fontSize: '0.85rem',
                fontWeight: '700',
                color: pillTextColor,
                whiteSpace: 'nowrap',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem'
              }} title={method.title}>
                {method.Icon && <method.Icon size={14} style={{ color: method.color }} />}
                <span className="max-lg:min-w-0 max-lg:overflow-hidden max-lg:text-ellipsis">{method.label}</span>
              </span>

              <div style={{
                backgroundColor: innerPillBg,
                color: innerPillTextColor,
                borderRadius: '9999px',
                padding: '0.2rem 0.6rem',
                fontSize: '0.75rem',
                fontWeight: '600',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                whiteSpace: 'nowrap',
              }} className="shrink-0 max-lg:!text-xs">
                {truncateAddress(walletAddress)}
              </div>

              <div style={{
                ...styles.copyIndicator,
                opacity: isCopied ? 1 : 0,
                transform: isCopied ? 'scale(1)' : 'scale(0.8)',
              }}>
                <Check size={12} style={{ color: '#10b981', marginRight: '4px' }} />
                <span style={{ color: '#10b981', fontSize: '0.75rem', fontWeight: '700' }}>Copied</span>
              </div>
            </div>
          )}

          {/* Passkey wallets live in this browser only: offer the keystore backup (F4 notice) */}
          {walletAddress && isPasskeyLogin && typeof exportPasskeyWallet === 'function' && (
            <button
              type="button"
              id="header-passkey-backup"
              className={ICON_CHIP}
              onClick={() => { setIsBackupOpen((open) => !open); setBackupMessage(''); }}
              title="Download keystore backup of this passkey wallet"
              style={{ ...styles.iconBtn, borderColor: pillBorder, backgroundColor: pillBg, color: pillTextColor }}
            >
              <Download size={14} />
              <span style={{ fontSize: '0.75rem', fontWeight: '700' }} className="max-lg:!text-xs">Backup</span>
            </button>
          )}

          {walletAddress && (
            <button
              type="button"
              onClick={logout || disconnectWallet}
              title="Disconnect"
              aria-label="Disconnect"
              className={ICON_CHIP}
              style={{ ...styles.iconBtn, borderColor: pillBorder, backgroundColor: pillBg, color: pillTextColor }}
            >
              <LogOut size={14} />
            </button>
          )}
        </div>
      </div>

      {/* HEAD's safety pills: the DID signed for, and the key that signs */}
      <div className="max-lg:!gap-1.5 max-lg:max-w-full" style={{ ...styles.row, justifyContent: 'flex-start' }}>
        <div className={SAFETY_PILL} style={smallPill} title="The DID the credentials are signed for">
          <ShieldCheck size={15} style={{ color: 'hsl(var(--color-primary))', flexShrink: 0 }} />
          <span className="mono-display" style={styles.text}>{didWeb || 'No certificate loaded'}</span>
        </div>

        <div
          className={SAFETY_PILL}
          style={{ ...smallPill, borderColor: key ? 'rgba(16, 185, 129, 0.45)' : pillBorder }}
          title={keyFromVault
            ? 'The certificate key from the key vault signs the credentials.'
            : 'Software key held in this browser tab only; it is not stored and is lost on reload.'}
        >
          <KeyRound size={15} style={{ color: key ? '#10b981' : 'hsl(var(--color-text-muted))', flexShrink: 0 }} />
          <span style={styles.text}>{keyLabel}</span>
          {key && typeof forgetKey === 'function' && (
            <button type="button" onClick={forgetKey} className="max-lg:min-w-[36px] max-lg:min-h-[34px] max-lg:justify-center max-lg:!-my-2 max-lg:!-mr-3" style={styles.forget} title="Forget the private key now">
              <X size={13} />
            </button>
          )}
        </div>

        {networkMessage && (
          <span className={`${SAFETY_PILL} max-lg:!py-1.5 max-lg:!rounded-2xl`} style={{ ...smallPill, color: '#d97706', borderColor: 'rgba(245, 158, 11, 0.45)' }}>
            <AlertTriangle size={14} style={{ flexShrink: 0 }} />
            <span className="max-lg:!whitespace-normal max-lg:[overflow-wrap:anywhere]" style={styles.text}>{networkText}</span>
          </span>
        )}
      </div>

      {isBackupOpen && isPasskeyLogin && (
        <form onSubmit={handleBackup} className="max-lg:!p-3" style={{ ...styles.backupPanel, borderColor: pillBorder }}>
          <strong style={{ fontSize: '0.82rem' }}>Download keystore backup</strong>
          <span style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-secondary))' }}>
            This passkey wallet exists only in this browser. The backup is a keystore file (scrypt + AES-128-CTR, Web3 Secret Storage), opened with the
            password you choose here (at least 12 characters, not a common one).
          </span>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <input type="password" className="form-input" placeholder="New password" value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)} style={{ flex: '1 1 160px', fontSize: '0.8rem' }} />
            <input type="password" className="form-input" placeholder="Repeat password" value={backupConfirm}
              onChange={(e) => setBackupConfirm(e.target.value)} style={{ flex: '1 1 160px', fontSize: '0.8rem' }} />
            <button type="submit" className="btn-primary max-lg:min-h-[40px] max-sm:!w-full max-sm:justify-center" disabled={isBackingUp || !backupPassword}
              style={{ fontSize: '0.8rem', padding: '0.45rem 1rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <Download size={14} /> {isBackingUp ? 'Encrypting...' : 'Download'}
            </button>
          </div>
          {backupMessage && <span style={{ fontSize: '0.75rem' }}>{backupMessage}</span>}
        </form>
      )}

      {/* Gas Request Modal */}
      <GasRequestModal
        isOpen={isFaucetModalOpen}
        onClose={() => setIsFaucetModalOpen(false)}
      />
    </header>
  );
}

const styles = {
  header: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.6rem',
    width: '100%',
    padding: '0.5rem 0',
    marginBottom: '2rem',
    borderBottom: '1px solid var(--border-color)',
    position: 'relative',
    minHeight: '56px',
    boxSizing: 'border-box',
  },
  row: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '0.75rem',
    flexWrap: 'wrap',
    width: '100%',
  },
  networkSelectorContainer: {
    position: 'relative',
  },
  selectorBtn: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.65rem',
    padding: '0.45rem 1rem',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '12px',
    cursor: 'pointer',
    color: 'hsl(var(--color-text-primary))',
    fontSize: '0.82rem',
    fontWeight: '700',
    transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
    outline: 'none',
  },
  networkLabel: {
    letterSpacing: '-0.01em',
    whiteSpace: 'nowrap',
  },
  dropdownMenu: {
    position: 'absolute',
    top: 'calc(100% + 8px)',
    left: 0,
    width: '260px',
    background: 'var(--glass-bg)',
    border: '1px solid var(--border-color)',
    borderRadius: '12px',
    boxShadow: 'var(--card-shadow)',
    padding: '0.4rem',
    zIndex: 9999,
    display: 'flex',
    flexDirection: 'column',
    gap: '0.2rem',
    backdropFilter: 'blur(16px)',
    WebkitBackdropFilter: 'blur(16px)',
  },
  dropdownItem: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    width: '100%',
    padding: '0.6rem 0.85rem',
    background: 'none',
    border: 'none',
    borderRadius: '8px',
    cursor: 'pointer',
    color: 'hsl(var(--color-text-secondary))',
    textAlign: 'left',
    transition: 'all 0.15s ease',
    fontSize: '0.8rem',
  },
  dropdownItemActive: {
    backgroundColor: 'rgba(139, 92, 246, 0.12)',
    color: 'hsl(var(--color-primary))',
  },
  networkInfoText: {
    fontSize: '0.65rem',
    color: 'hsl(var(--color-text-muted))',
    paddingLeft: '1rem',
    marginTop: '0.1rem',
  },
  walletBox: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.75rem',
    padding: '0.45rem 1rem',
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '12px',
    cursor: 'pointer',
    position: 'relative',
    transition: 'all 0.2s ease',
    userSelect: 'none',
  },
  iconBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '9999px',
    padding: '0.45rem 0.7rem',
    cursor: 'pointer',
  },
  backupPanel: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
    padding: '0.85rem 1rem',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderRadius: '12px',
    background: 'var(--bg-card-subtle)',
  },
  text: {
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  forget: {
    display: 'inline-flex',
    alignItems: 'center',
    border: 'none',
    background: 'transparent',
    color: 'hsl(var(--color-text-muted))',
    cursor: 'pointer',
    padding: 0,
  },
  copyIndicator: {
    position: 'absolute',
    left: '50%',
    top: 'calc(100% + 6px)',
    transform: 'translateX(-50%)',
    background: 'var(--glass-bg)',
    border: '1px solid var(--border-color)',
    borderRadius: '6px',
    padding: '0.25rem 0.6rem',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: 'var(--card-shadow)',
    pointerEvents: 'none',
    transition: 'all 0.2s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
    zIndex: 10,
    whiteSpace: 'nowrap',
  }
};
