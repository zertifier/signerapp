// Josep's header (b4290ec) restored by P1, restyled to the calm shell of docs/DESIGN.md (docs/RESTORE-SPEC.md §9.1 S14, D11, D21, D31), merged with
// HEAD's safety pills: the DID the credentials are signed for and the signing key in use, told
// truthfully (tab-only key vs vault key, .cr/F1.md). Everything shown comes from real state: the
// session (wallet, chain), balances read through /signerapp/api/rpc (null until read: shown as "—"),
// the chains of /signerapp/api/config. Nothing here signs or sends anything; "+ MetaMask" asks the
// browser wallet to switch to (or add) the configured chain, or connects it as the main account.
import React, { useState, useRef, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import {
  Menu,
  ChevronDown, Check, CircleUser, Usb, Cpu, Fingerprint, Key, Fuel, KeyRound, ShieldCheck, X, LogOut, Download, AlertTriangle
} from 'lucide-react';
import GasRequestModal from './GasRequestModal';

const EXTENSION_KINDS = ['metamask', 'trezor'];
const EXTENSION_CONNECTED = Symbol('extension-connected');

// His account labels and icons per login method (the identity, D2). The Trezor tile connects a
// browser-wallet (EIP-6963) account, which this app cannot check is held on a hardware device, so
// the label names the route, not a hardware claim (I10, §11.2).
const METHOD = {
  trezor: { label: 'Trezor login', Icon: Usb, title: 'Connected through the Trezor tile. This app cannot verify that the account is held on a hardware device.' },
  tpm: { label: 'TPM device passkey', Icon: Cpu },
  passkey: { label: 'Passkey account', Icon: Fingerprint },
  keystore: { label: 'Keystore account', Icon: Key }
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
    walletAddress, walletType, chainId, connectWallet, switchToGnosis, logout, disconnectWallet,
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
  // Phones (< 768 px): the status and the chain/gas/account controls fold into one panel behind the
  // account button, so the header is one row before the page content.
  const [isAccountPanelOpen, setIsAccountPanelOpen] = useState(false);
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

  const baseMethod = METHOD[walletType] ?? { label: 'Web3 account', Icon: null };
  const method = walletType === 'trezor'
    ? { ...baseMethod, label: `${baseMethod.label} via ${providerName || 'browser wallet'}` }
    : baseMethod;
  const networkText = networkMessage === EXTENSION_CONNECTED
    ? extensionConnectedText(chainId, defaultChainId, chains)
    : networkMessage;
  const dropdownChains = headerChainIds(chains, defaultChainId);

  return (
    <header className="max-lg:!mb-4" style={styles.header}>
      {/* Narrow screens (< 1024 px): menu button and product name. On desktop the sidebar shows the name. */}
      <div className="lg:!hidden" style={styles.mobileBar}>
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
            <Menu size={18} />
          </button>
        )}
        <span style={styles.brand}>Gaia-X DANUBE</span>
        <span className="md:!hidden" style={styles.mobileRight}>
          <span
            className={`dot ${key ? 'dot-ok' : ''}`}
            title={keyLabel}
            aria-hidden="true"
          />
          <button
            type="button"
            className="btn-ghost"
            onClick={() => setIsAccountPanelOpen((open) => !open)}
            aria-label="Account and network"
            aria-controls="header-account-panel"
            aria-expanded={isAccountPanelOpen}
            title="Account and network"
          >
            <CircleUser size={18} style={styles.icon} />
          </button>
        </span>
      </div>

      <div
        id="header-account-panel"
        className={isAccountPanelOpen
          ? 'max-md:!flex-col max-md:!items-start max-md:!p-3 max-md:!gap-2 max-md:border max-md:border-solid max-md:border-[color:var(--border)] max-md:rounded-lg max-md:bg-[var(--surface)]'
          : 'max-md:!hidden xl:!flex-nowrap'}
        style={styles.bar}
      >
        {/* What signs: the DID the credentials are signed for, and the key that signs (HEAD's safety pills) */}
        <div className="max-xl:!basis-full max-md:!flex-wrap max-md:!overflow-visible" style={styles.status}>
          <span style={{ ...styles.statusItem, minWidth: '7rem' }} title="The DID the credentials are signed for">
            <ShieldCheck size={14} style={styles.icon} />
            {didWeb
              ? <span className="mono-id" style={styles.text} title={didWeb}>{didWeb}</span>
              : <span style={styles.text}>No certificate loaded</span>}
          </span>

          <span
            style={{ ...styles.statusItem, flexShrink: 0.2 }}
            title={keyFromVault
              ? 'The certificate key from the key vault signs the credentials.'
              : 'Software key held in this browser tab only; it is not stored and is lost on reload.'}
          >
            <KeyRound size={14} style={styles.icon} />
            {key && <span className="dot dot-ok" />}
            <span style={styles.text} title={keyLabel}>{keyLabel}</span>
            {key && typeof forgetKey === 'function' && (
              <button type="button" onClick={forgetKey} className="btn-ghost" style={styles.forget} title="Forget the private key now" aria-label="Forget the private key now">
                <X size={13} />
              </button>
            )}
          </span>

          {networkMessage && (
            <span className="text-warn" style={styles.statusItem}>
              <AlertTriangle size={14} style={{ flexShrink: 0 }} />
              <span style={styles.wrapText}>{networkText}</span>
            </span>
          )}
        </div>

        {/* Chain, browser wallet, gas, account */}
        <div className="max-xl:!ml-0 lg:!flex-nowrap" style={styles.controls}>
          {/* Network indicator + dropdown (chains of /signerapp/api/config) */}
          <div ref={dropdownRef} style={styles.networkSelectorContainer}>
            <button
              type="button"
              id="header-network"
              className="btn-ghost"
              onClick={() => setIsDropdownOpen((open) => !open)}
              title={walletAddress && chainId ? `Wallet on chain ${chainId}; this app uses chain ${defaultChainId}` : `This app uses chain ${defaultChainId}`}
              style={isNetworkMismatch ? { color: 'var(--danger-text)' } : undefined}
            >
              <span className={`dot ${isNetworkMismatch ? 'dot-err' : 'dot-ok'}`} />
              <span style={styles.text}>{networkLabel}</span>
              <ChevronDown size={14} style={styles.icon} />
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
                      <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 500, color: 'var(--text)' }}>
                        {chainName(chains, id)}
                        {active && <Check size={13} style={{ color: 'var(--accent)' }} />}
                      </span>
                      <span style={styles.networkInfoText}>
                        Chain ID {id}
                        {usable
                          ? (hasExtension && chainId !== id ? ' · click to switch your wallet' : ' · used by this app')
                          : ' · test deployment, not used for signing here' /* only Chiado, D31 */}
                      </span>
                    </button>
                  );
                })}
                {!hasExtension && walletAddress && (
                  <span style={{ ...styles.networkInfoText, padding: '0.4rem 0.6rem' }}>
                    Your software wallet always signs for chain {defaultChainId}.
                  </span>
                )}
              </div>
            )}
          </div>

          {/* "+ MetaMask": switch (or add) the configured chain in the browser wallet, or connect it */}
          <button
            type="button"
            id="header-add-metamask"
            className="btn-secondary btn-sm"
            onClick={handleAddMetaMask}
            title={hasExtension
              ? 'Canviar o afegir la xarxa Gnosis Chain a MetaMask (EIP-3085)'
              : 'Connectar MetaMask (o un altre wallet del navegador) com a compte principal'}
            style={styles.nowrap}
          >
            + MetaMask
          </button>

          {/* Gas balance (4 decimals): opens his gas request form (D21) */}
          {walletAddress && (
            <button
              type="button"
              id="header-gas-pill"
              className="btn-ghost"
              onClick={() => setIsFaucetModalOpen(true)}
              title={`Available Gas Balance: ${gasUnits} ${gasSymbol}${usdc !== null && usdc !== undefined ? ` · USDC ${usdc}` : ''} — click to request xDAI`}
              style={styles.nowrap}
            >
              <Fuel size={14} style={styles.icon} />
              <span className="max-xl:hidden">Gas:</span>
              <span style={{ color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{gasUnits}</span>
              <span>{gasSymbol}</span>
            </button>
          )}

          {/* Account: login method and short address; click copies the address */}
          {walletAddress && (
            <div className="btn-ghost" style={styles.account} onClick={handleCopy} title={`${method.label}: copy the address`}>
              {method.Icon && <method.Icon size={14} style={styles.icon} />}
              <span className="max-2xl:hidden" style={{ ...styles.text, color: 'var(--text)' }} title={method.title}>{method.label}</span>
              <span className="mono-id" style={styles.nowrap}>{truncateAddress(walletAddress)}</span>
              <div style={{
                ...styles.copyIndicator,
                opacity: isCopied ? 1 : 0,
                transform: isCopied ? 'translateX(-50%) scale(1)' : 'translateX(-50%) scale(0.95)',
              }}>
                <Check size={12} style={{ color: 'var(--success-text)' }} />
                <span>Copied</span>
              </div>
            </div>
          )}

          {/* Passkey wallets live in this browser only: offer the keystore backup (F4 notice) */}
          {walletAddress && isPasskeyLogin && typeof exportPasskeyWallet === 'function' && (
            <button
              type="button"
              id="header-passkey-backup"
              className="btn-ghost"
              onClick={() => { setIsBackupOpen((open) => !open); setBackupMessage(''); }}
              title="Download keystore backup of this passkey wallet"
            >
              <Download size={14} />
              <span>Backup</span>
            </button>
          )}

          {walletAddress && (
            <button
              type="button"
              onClick={logout || disconnectWallet}
              title="Disconnect"
              aria-label="Disconnect"
              className="btn-ghost"
            >
              <LogOut size={15} />
            </button>
          )}
        </div>
      </div>

      {isBackupOpen && isPasskeyLogin && (
        <form onSubmit={handleBackup} className="max-lg:!p-3" style={styles.backupPanel}>
          <strong style={{ fontSize: '14px', fontWeight: 600 }} title="Keystore file: scrypt + AES-128-CTR, Web3 Secret Storage">Download keystore backup</strong>
          <span className="hint">
            This passkey wallet exists only in this browser. The backup opens with the password you choose here (at least 12 characters, not a common one).
          </span>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <input type="password" className="form-input" placeholder="New password" value={backupPassword}
              onChange={(e) => setBackupPassword(e.target.value)} style={{ flex: '1 1 160px' }} />
            <input type="password" className="form-input" placeholder="Repeat password" value={backupConfirm}
              onChange={(e) => setBackupConfirm(e.target.value)} style={{ flex: '1 1 160px' }} />
            <button type="submit" className="btn-primary max-sm:!w-full" disabled={isBackingUp || !backupPassword}>
              <Download size={14} /> {isBackingUp ? 'Encrypting...' : 'Download'}
            </button>
          </div>
          {backupMessage && <span className="hint">{backupMessage}</span>}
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
    gap: '0.5rem',
    width: '100%',
    paddingBottom: '0.75rem',
    marginBottom: '1.75rem',
    borderBottom: '1px solid var(--border)',
    position: 'relative',
    boxSizing: 'border-box',
  },
  mobileBar: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
  },
  mobileRight: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem',
    marginLeft: 'auto',
  },
  brand: {
    fontSize: '15px',
    fontWeight: 600,
    color: 'var(--text)',
    whiteSpace: 'nowrap',
  },
  bar: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '0.5rem 1.25rem',
    width: '100%',
    minWidth: 0,
  },
  status: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'nowrap',
    flex: '1 1 0',
    gap: '0.25rem 1.25rem',
    minWidth: 0,
    maxWidth: '100%',
    overflow: 'hidden',
    fontSize: '13px',
    color: 'var(--text-secondary)',
  },
  statusItem: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.4rem',
    minWidth: 0,
    maxWidth: '100%',
    fontSize: '13px',
  },
  controls: {
    display: 'flex',
    alignItems: 'center',
    flexWrap: 'wrap',
    flex: '0 1 auto',
    gap: '0.25rem',
    marginLeft: 'auto',
    minWidth: 0,
    maxWidth: '100%',
  },
  icon: {
    flexShrink: 0,
    color: 'var(--text-muted)',
  },
  text: {
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    minWidth: 0,
  },
  wrapText: {
    minWidth: 0,
    overflowWrap: 'anywhere',
  },
  nowrap: {
    whiteSpace: 'nowrap',
  },
  networkSelectorContainer: {
    position: 'relative',
    minWidth: 0,
    maxWidth: '100%',
  },
  dropdownMenu: {
    position: 'absolute',
    top: 'calc(100% + 6px)',
    left: 0,
    width: '260px',
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    boxShadow: 'var(--shadow-md)',
    padding: '0.25rem',
    zIndex: 9999,
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
  },
  dropdownItem: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    width: '100%',
    padding: '0.5rem 0.6rem',
    background: 'none',
    border: 'none',
    borderRadius: '6px',
    cursor: 'pointer',
    color: 'var(--text-secondary)',
    textAlign: 'left',
    fontSize: '13px',
  },
  dropdownItemActive: {
    backgroundColor: 'var(--surface-hover)',
  },
  networkInfoText: {
    fontSize: '12px',
    color: 'var(--text-muted)',
    marginTop: '0.1rem',
  },
  account: {
    position: 'relative',
    minWidth: 0,
    maxWidth: '100%',
    userSelect: 'none',
  },
  backupPanel: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
    padding: '1rem',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius)',
    background: 'var(--surface)',
  },
  forget: {
    minHeight: 0,
    padding: '0.15rem',
    color: 'var(--text-muted)',
  },
  copyIndicator: {
    position: 'absolute',
    left: '50%',
    top: 'calc(100% + 6px)',
    background: 'var(--surface)',
    border: '1px solid var(--border)',
    borderRadius: '6px',
    padding: '0.2rem 0.5rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.25rem',
    boxShadow: 'var(--shadow-md)',
    pointerEvents: 'none',
    transition: 'opacity 0.15s ease, transform 0.15s ease',
    zIndex: 10,
    whiteSpace: 'nowrap',
    fontSize: '12px',
    color: 'var(--success-text)',
  }
};
