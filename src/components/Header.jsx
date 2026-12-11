import React, { useState, useRef, useEffect } from 'react';
import { useApp, NETWORKS } from '../context/AppContext';
import { ChevronDown, Copy, Check, Shield, Usb, Cpu, Fingerprint, Key, ExternalLink, Droplets, Fuel, Mail } from 'lucide-react';
import GasRequestModal from './GasRequestModal';

// Conic-gradient web3 avatar blockie
const ConicAvatar = ({ address }) => {
  const hash = address || "0x0000000000000000000000000000000000000000";
  const c1 = `#${hash.slice(2, 8)}`;
  const c2 = `#${hash.slice(8, 14)}`;
  const c3 = `#${hash.slice(14, 20)}`;
  
  return (
    <div style={{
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

export default function Header() {
  const { 
    walletAddress, ensName, selectedNetwork, switchNetwork, actualChainId, isMockMode, theme,
    isTrezorMode, isTpmMode, isPasskeyMode, isKeystoreMode, authMethod, tokens, addGnosisToMetaMask
  } = useApp();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [isFaucetModalOpen, setIsFaucetModalOpen] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [hoveredItem, setHoveredItem] = useState(null);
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

  const handleNetworkSelect = (networkId) => {
    switchNetwork(networkId);
    setIsDropdownOpen(false);
  };

  const truncateAddress = (addr) => {
    if (!addr) return '';
    return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
  };

  const expectedChainId = selectedNetwork === 'gnosis-mainnet' ? 100 : 10200;
  const isNetworkMismatch = walletAddress && !isMockMode && actualChainId && actualChainId !== expectedChainId;

  // Native Gas balance with exact 4 decimals
  const nativeToken = tokens?.find(t => t.address === 'Native' || t.symbol === 'xDAI' || t.symbol === 'ETH');
  const gasRawBalance = nativeToken?.balance !== undefined ? parseFloat(nativeToken.balance) : 0;
  const gasUnits = (!isNaN(gasRawBalance) ? gasRawBalance : 0).toFixed(4);
  const gasSymbol = 'xDAI';

  // Theme-aware variables for pill styles to support both light and dark mode seamlessly
  const isDark = theme === 'dark';
  const pillBg = isDark ? 'rgba(255, 255, 255, 0.08)' : '#f1f3f5';
  const pillBorder = isDark ? 'rgba(255, 255, 255, 0.15)' : '#ced4da';
  const pillTextColor = isDark ? '#ffffff' : '#000000';
  const innerPillBg = isDark ? 'rgba(255, 255, 255, 0.12)' : '#e2e8f0';
  const innerPillTextColor = isDark ? '#d1d5db' : '#4b5563';

  return (
    <header style={styles.header}>
      {/* Left Brand and logo */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        <span style={{ fontSize: '1.2rem', fontWeight: '800', fontFamily: 'var(--font-display)', letterSpacing: '-0.02em', color: 'hsl(var(--color-text-primary))' }}>
          Gaia-X DANUBE
        </span>
      </div>

      {/* Network Selector & Wallet Box flex container */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
        
        {/* Network indicator (Gnosis Mainnet) + Add to MetaMask Button */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <div 
            style={{
              ...styles.selectorBtn,
              borderColor: isNetworkMismatch ? '#ef4444' : pillBorder,
              backgroundColor: isNetworkMismatch ? 'rgba(239, 68, 68, 0.05)' : pillBg,
              color: pillTextColor,
              borderRadius: '9999px',
              padding: '0.45rem 1rem',
              cursor: 'default',
            }}
          >
            <span style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              backgroundColor: '#10b981',
              boxShadow: '0 0 8px rgba(16, 185, 129, 0.6)',
            }} />
            <span style={{ ...styles.networkLabel, color: pillTextColor }}>
              Gnosis Chain Mainnet
            </span>
          </div>

          <button
            type="button"
            onClick={addGnosisToMetaMask}
            title="Afegir la xarxa Gnosis Chain a MetaMask (EIP-3085)"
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

        {/* Gas Balance Pill (4 Decimals) */}
        {walletAddress && (
          <div 
            title={`Available Gas Balance: ${gasUnits} ${gasSymbol}`}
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
              cursor: 'default',
              whiteSpace: 'nowrap',
            }}
          >
            <Fuel size={14} style={{ color: '#10b981' }} />
            <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: isDark ? 'rgba(255, 255, 255, 0.6)' : '#64748b', fontWeight: '700' }}>
              Gas:
            </span>
            <span style={{ fontFamily: 'var(--font-mono)', fontWeight: '800', letterSpacing: '-0.01em', color: '#10b981' }}>
              {gasUnits}
            </span>
            <span style={{ fontSize: '0.72rem', color: isDark ? 'rgba(255, 255, 255, 0.6)' : '#64748b', fontWeight: '600' }}>
              {gasSymbol}
            </span>
          </div>
        )}

        {/* Wallet Box */}
        {walletAddress && (
          <div 
            style={{
              ...styles.walletBox,
              backgroundColor: pillBg,
              borderColor: pillBorder,
              borderRadius: '9999px',
              padding: '0.3rem 0.3rem 0.3rem 1.0rem',
              display: 'flex',
              alignItems: 'center',
              gap: '0.65rem',
            }} 
            onClick={handleCopy}
          >
            {(() => {
              let accountLabel = 'Web3 Account';
              let MethodIcon = null;
              let methodBadgeColor = '';
              
              if (isTrezorMode || authMethod === 'trezor') {
                accountLabel = 'Trezor Cold Wallet';
                MethodIcon = Usb;
                methodBadgeColor = '#10b981';
              } else if (isTpmMode || authMethod === 'tpm') {
                accountLabel = 'TPM 2.0 Enclave';
                MethodIcon = Cpu;
                methodBadgeColor = '#6366f1';
              } else if (isPasskeyMode || authMethod === 'passkey') {
                accountLabel = 'Passkey Account';
                MethodIcon = Fingerprint;
                methodBadgeColor = '#8b5cf6';
              } else if (isKeystoreMode || authMethod === 'keystore') {
                accountLabel = 'Keystore Account';
                MethodIcon = Key;
                methodBadgeColor = '#06b6d4';
              }

              return (
                <span style={{
                  fontSize: '0.85rem',
                  fontWeight: '700',
                  color: pillTextColor,
                  whiteSpace: 'nowrap',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem'
                }}>
                  {MethodIcon && <MethodIcon size={14} style={{ color: methodBadgeColor }} />}
                  {accountLabel}
                </span>
              );
            })()}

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
            }}>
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

      </div>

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
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    padding: '0.5rem 0',
    marginBottom: '2rem',
    borderBottom: '1px solid var(--border-color)',
    position: 'relative',
    height: '56px',
    boxSizing: 'border-box',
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
  ensText: {
    fontSize: '0.82rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-primary))',
    lineHeight: '1.2',
  },
  addressText: {
    fontSize: '0.72rem',
    color: 'hsl(var(--color-text-secondary))',
    marginTop: '0.05rem',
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
