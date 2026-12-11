import React, { useState } from 'react';
import { Coins, Copy, Check, RefreshCw, PlusCircle, ExternalLink, Globe, Server, Activity, X, ArrowRight, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
const confetti = () => {};
import { ethers } from 'ethers';

export default function TokensView() {
  const { tokens, childTokens, walletAddress, web3Keys, isMockMode, isPasskeyMode, isKeystoreMode, authMethod, updateTokenBalances, selectedNetwork, claimMockFaucet, actualChainId, switchNetwork, transferTokens } = useApp();
  const [copiedAddress, setCopiedAddress] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Transfer States
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [transferToken, setTransferToken] = useState(null);
  const [transferSource, setTransferSource] = useState('metamask'); // 'metamask' or 'child'
  const [transferDest, setTransferDest] = useState('child'); // 'metamask', 'child', 'external'
  const [externalDestAddress, setExternalDestAddress] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferStatus, setTransferStatus] = useState('idle'); // 'idle', 'submitting', 'success', 'error'
  const [transferError, setTransferError] = useState('');
  const [transferTxHash, setTransferTxHash] = useState('');

  const handleOpenTransferModal = (token, source) => {
    setTransferToken(token);
    setTransferSource(source);
    setTransferDest(source === 'metamask' ? 'child' : 'metamask');
    setExternalDestAddress('');
    setTransferAmount('');
    setTransferStatus('idle');
    setTransferError('');
    setTransferTxHash('');
    setIsTransferModalOpen(true);
  };

  const handleExecuteTransfer = async () => {
    if (!transferToken || !transferAmount) {
      setTransferError('Amount is required');
      return;
    }

    const amountNum = parseFloat(transferAmount);
    const balanceNum = parseFloat(transferToken.balance);
    if (isNaN(amountNum) || amountNum <= 0) {
      setTransferError('Please enter a valid amount greater than 0');
      return;
    }
    if (amountNum > balanceNum) {
      setTransferError('Amount exceeds available balance');
      return;
    }

    let targetAddress = '';
    if (transferDest === 'metamask') {
      targetAddress = walletAddress;
    } else if (transferDest === 'child') {
      targetAddress = childAddress;
    } else if (transferDest === 'external') {
      const cleanAddress = externalDestAddress.trim();
      if (!ethers.isAddress(cleanAddress)) {
        setTransferError('Please enter a valid Ethereum address');
        return;
      }
      targetAddress = cleanAddress;
    }

    if (!targetAddress) {
      setTransferError('Destination address is required');
      return;
    }

    if (targetAddress.toLowerCase() === (transferSource === 'metamask' ? walletAddress : childAddress).toLowerCase()) {
      setTransferError('Cannot transfer to the same address');
      return;
    }

    setTransferStatus('submitting');
    setTransferError('');
    
    try {
      const txHash = await transferTokens(transferSource, targetAddress, transferToken.symbol, transferAmount);
      setTransferTxHash(txHash);
      setTransferStatus('success');
      confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
    } catch (err) {
      console.error('Transfer failed:', err);
      setTransferStatus('error');
      
      // Parse common MetaMask/ethers errors to make them user-friendly
      let readableError = err.message || 'Transaction failed. Please try again.';
      if (err.code === 'ACTION_REJECTED' || (err.message && err.message.includes('user rejected'))) {
        readableError = 'Transaction was rejected in your wallet.';
      } else if (err.message && err.message.includes('insufficient funds')) {
        readableError = 'Insufficient funds to cover transaction and gas.';
      }
      
      setTransferError(readableError);
    }
  };

  const copyToClipboard = (text, sym) => {
    navigator.clipboard.writeText(text);
    setCopiedAddress(sym);
    setTimeout(() => setCopiedAddress(''), 2000);
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      let injectedProvider = window.ethereum;
      if (window.ethereum && window.ethereum.providers) {
        injectedProvider = window.ethereum.providers.find(p => p.isMetaMask) || window.ethereum;
      }
      await updateTokenBalances((isPasskeyMode || isKeystoreMode || authMethod !== 'metamask') ? null : injectedProvider, walletAddress);
    } catch (err) {
      console.error('Error refreshing token balances:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  const truncateAddress = (addr) => {
    if (!addr) return '';
    if (addr === 'Native') return 'Native Token';
    return `${addr.slice(0, 8)}...${addr.slice(-6)}`;
  };

  const expectedChainId = selectedNetwork === 'gnosis-mainnet' ? 100 : 10200;
  const isNetworkMismatch = walletAddress && !isMockMode && actualChainId && actualChainId !== expectedChainId;
  const childAddress = web3Keys?.address ?? '';
  const explorerBaseUrl = selectedNetwork === 'gnosis-mainnet' ? 'https://gnosisscan.io' : 'https://gnosis-chiado.blockscout.com';


  return (
    <div style={styles.container}>
      {/* Header */}
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>Identity Tokens Wallet</h1>
          <p style={styles.subtitle}>
            Monitor ERC-20 token balances on your decentralized identity.
          </p>
        </div>
        <div style={styles.actionHeader}>
          <button 
            onClick={handleRefresh} 
            className="btn-secondary" 
            style={styles.refreshBtn}
            disabled={isRefreshing}
          >
            <RefreshCw size={16} className={isRefreshing ? 'pulse-glow' : ''} style={{ animation: isRefreshing ? 'spin 1s linear infinite' : 'none' }} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Wallet Summary Card */}
      <div className="glass-panel" style={styles.summaryCard}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '2rem' }}>

          {/* Left: stacked addresses */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', flex: 1, minWidth: 0 }}>

            {/* MetaMask Wallet Address */}
            <div>
              <span style={styles.summaryLabel}>MetaMask Wallet Address</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.3rem' }}>
                <div style={{
                  flex: 1, display: 'flex', alignItems: 'center',
                  background: 'rgba(99,102,241,0.04)',
                  border: '1px solid var(--border-color)',
                  borderLeft: '3px solid hsl(var(--color-primary))',
                  borderRadius: '6px', padding: '0.45rem 0.75rem', minWidth: 0,
                }}>
                  <span className="mono-display" style={{ fontSize: '0.82rem', color: 'hsl(var(--color-primary))', wordBreak: 'break-all', lineHeight: 1.4 }}>
                    {walletAddress}
                  </span>
                </div>
                <button
                  onClick={() => copyToClipboard(walletAddress, 'wallet')}
                  style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', color: 'hsl(var(--color-text-muted))', cursor: 'pointer', padding: '0.4rem', display: 'flex', alignItems: 'center', borderRadius: '6px', flexShrink: 0, transition: 'all 0.15s ease' }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.08)'; e.currentTarget.style.color = 'hsl(var(--color-text-primary))'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.03)'; e.currentTarget.style.color = 'hsl(var(--color-text-muted))'; }}
                  title="Copy MetaMask address"
                >
                  {copiedAddress === 'wallet' ? <Check size={14} style={{ color: '#10b981' }} /> : <Copy size={14} />}
                </button>
              </div>
            </div>

            {/* Child Wallet Address */}
            {web3Keys && (
              <div>
                <span style={styles.summaryLabel}>Child Wallet Address</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.3rem' }}>
                  <div style={{
                    flex: 1, display: 'flex', alignItems: 'center',
                    background: 'rgba(6,182,212,0.04)',
                    border: '1px solid var(--border-color)',
                    borderLeft: '3px solid #06b6d4',
                    borderRadius: '6px', padding: '0.45rem 0.75rem', minWidth: 0,
                  }}>
                    <span className="mono-display" style={{ fontSize: '0.82rem', color: '#06b6d4', wordBreak: 'break-all', lineHeight: 1.4 }}>
                      {childAddress}
                    </span>
                  </div>
                  <button
                    onClick={() => copyToClipboard(childAddress, 'child-wallet')}
                    style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', color: 'hsl(var(--color-text-muted))', cursor: 'pointer', padding: '0.4rem', display: 'flex', alignItems: 'center', borderRadius: '6px', flexShrink: 0, transition: 'all 0.15s ease' }}
                    onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.08)'; e.currentTarget.style.color = 'hsl(var(--color-text-primary))'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.03)'; e.currentTarget.style.color = 'hsl(var(--color-text-muted))'; }}
                    title="Copy Child Wallet address"
                  >
                    {copiedAddress === 'child-wallet' ? <Check size={14} style={{ color: '#10b981' }} /> : <Copy size={14} />}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right: Detected Network */}
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <span style={styles.summaryLabel}>Detected Network</span>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.4rem', marginTop: '0.3rem' }}>
              <span style={{
                ...styles.netIndicator,
                backgroundColor: selectedNetwork === 'gnosis-mainnet' ? '#10b981' : '#fbbf24',
                boxShadow: selectedNetwork === 'gnosis-mainnet' ? '0 0 8px #10b981' : '0 0 8px #fbbf24',
              }}></span>
              <span style={styles.summaryNet}>
                {selectedNetwork === 'gnosis-mainnet' ? 'Gnosis Chain Mainnet' : 'Gnosis Chiado Testnet'}
              </span>
            </div>
          </div>
        </div>
      </div>


      {/* Network Mismatch Warning Banner */}
      {isNetworkMismatch && (
        <div className="glass-panel" style={{
          ...styles.summaryCard,
          borderLeft: '4px solid #ef4444',
          backgroundColor: 'rgba(239, 68, 68, 0.03)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1rem',
          flexWrap: 'wrap',
          marginTop: '-0.5rem',
        }}>
          <div>
            <h4 style={{ fontSize: '0.9rem', fontWeight: '700', color: '#f87171' }}>
              MetaMask Network Mismatch
            </h4>
            <p style={{ fontSize: '0.8rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem', lineHeight: '1.4' }}>
              Your UI is showing <strong>{selectedNetwork === 'gnosis-mainnet' ? 'Gnosis Chain Mainnet' : 'Gnosis Chiado Testnet'}</strong>, but MetaMask is still connected to <strong>{actualChainId === 100 ? 'Gnosis Chain Mainnet' : actualChainId === 10200 ? 'Gnosis Chiado Testnet' : `Chain ID ${actualChainId}`}</strong>.
            </p>
          </div>
          <button 
            onClick={() => switchNetwork(selectedNetwork)}
            className="btn-primary" 
            style={{ fontSize: '0.8rem', padding: '0.5rem 1.25rem', background: '#ef4444', border: 'none', boxShadow: 'none' }}
          >
            Sync MetaMask Network
          </button>
        </div>
      )}

      {/* Chiado Faucet Box */}
      {selectedNetwork === 'gnosis-testnet' && (
        <div className="glass-panel" style={{
          ...styles.summaryCard, 
          borderLeft: '4px solid #fbbf24', 
          backgroundColor: 'rgba(251, 191, 36, 0.03)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '1.5rem',
          flexWrap: 'wrap',
          marginTop: '-0.5rem',
        }}>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            <span style={{ fontSize: '1.75rem', alignSelf: 'center' }}>🚰</span>
            <div>
              <h4 style={{ fontSize: '0.92rem', fontWeight: '700', color: 'hsl(var(--color-text-primary))' }}>
                {isMockMode ? 'Simulation Faucet' : 'Official Gnosis Chiado Testnet Faucet'}
              </h4>
              <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem', lineHeight: '1.4', maxWidth: '580px' }}>
                {isMockMode 
                  ? 'Request mock testnet funds instantly to test compliance registry and token operations.'
                  : `Get real Chiado testnet xDAI. Clicking the button copies your address to the clipboard and opens the official Chiado Faucet.`}
              </p>
            </div>
          </div>
          <div>
            {isMockMode ? (
              <button 
                onClick={() => {
                  claimMockFaucet();
                  confetti({ particleCount: 60, spread: 50, origin: { y: 0.8 } });
                }} 
                className="btn-primary" 
                style={{ fontSize: '0.8rem', padding: '0.5rem 1.25rem', background: 'linear-gradient(135deg, #fbbf24 0%, #d97706 100%)', boxShadow: '0 0 15px rgba(251, 191, 36, 0.2)' }}
              >
                Request 0.1 xDAI
              </button>
            ) : (
              <button 
                onClick={() => {
                  navigator.clipboard.writeText(walletAddress);
                  window.open('https://faucet.gnosischain.com/?chain=chiado', '_blank', 'noopener,noreferrer');
                }} 
                className="btn-primary" 
                style={{ fontSize: '0.8rem', padding: '0.5rem 1.25rem', background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)', display: 'inline-flex', gap: '0.35rem', alignItems: 'center' }}
              >
                <span>Open Chiado Faucet</span>
                <ExternalLink size={12} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Grid of Tokens */}
      <div style={styles.grid}>
        {tokens.map((token) => (
          <div key={token.symbol} className="glass-panel" style={styles.tokenCard}>
            <div style={styles.tokenHeader}>
              <div style={styles.tokenLogoBox}>
                <Coins size={28} className={token.iconColor} />
              </div>
              <div>
                <h3 style={styles.tokenName}>{token.name}</h3>
                <span style={styles.tokenSymbol}>{token.symbol}</span>
              </div>
            </div>

            <div style={styles.balanceSection}>
              <span style={styles.balanceLabel}>Available Balance</span>
              <span style={styles.balanceVal}>
                {token.balance} <span style={{ fontSize: '1.2rem', color: 'hsl(var(--color-text-secondary))' }}>{token.symbol}</span>
              </span>
            </div>


            
            {/* Quick action buttons on token card */}
            <div style={styles.cardFooter}>
              <button
                onClick={() => handleOpenTransferModal(token, 'metamask')}
                className="btn-secondary"
                style={{ padding: '0.35rem 0.75rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.25rem', border: '1px solid var(--border-color)', borderRadius: '6px', cursor: 'pointer', background: 'rgba(255,255,255,0.02)' }}
              >
                <span>Transfer</span>
              </button>
              {token.address !== 'Native' ? (
                <a 
                  href={`${explorerBaseUrl}/token/${token.address}`} 
                  target="_blank" 
                  rel="noopener noreferrer" 
                  style={styles.etherscanLink}
                >
                  <ExternalLink size={12} />
                  Gnosis Explorer
                </a>
              ) : (
                <span style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', display: 'flex', alignItems: 'center' }}>Native Gas Token</span>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Simulation Box for sandbox */}
      {isMockMode && (
        <div className="glass-panel" style={styles.simulationNotice}>
          <PlusCircle size={20} style={{ color: 'hsl(var(--color-secondary))' }} />
          <div>
            <h4 style={{ fontSize: '0.9rem', fontWeight: '700' }}>
              {isPasskeyMode ? 'Passkey Cryptographic Wallet (Test Balances)' : 'Active Simulation Mode'}
            </h4>
            <p style={{ fontSize: '0.8rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem' }}>
              {isPasskeyMode 
                ? 'Your Gaia-X private and public keys are real and secure, generated on your device. The token balances are fictitious to allow you to test the platform without gas costs.'
                : 'Balances are derived via a high-fidelity simulation based on your address. Transactions will not consume real gas.'}
            </p>
          </div>
        </div>
      )}

      {/* Child Wallet Token Grid */}
      {web3Keys && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.75rem' }}>
            <div style={{
              width: '32px', height: '32px', borderRadius: '50%',
              background: 'rgba(6, 182, 212, 0.12)',
              border: '1px solid rgba(6, 182, 212, 0.3)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
            }}>
              <Coins size={16} style={{ color: '#06b6d4' }} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.1rem', fontWeight: '800', fontFamily: 'var(--font-display)', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                Child Wallet
              </h2>
              <p style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', margin: 0, fontFamily: 'var(--font-mono)' }}>
                {childAddress}
              </p>
            </div>
          </div>

          <div style={styles.grid}>
            {childTokens.map((token) => (
              <div key={`child-${token.symbol}`} className="glass-panel" style={styles.tokenCard}>
                <div style={styles.tokenHeader}>
                  <div style={{ ...styles.tokenLogoBox, background: 'rgba(6, 182, 212, 0.07)', border: '1px solid rgba(6, 182, 212, 0.2)' }}>
                    <Coins size={28} className={token.iconColor} />
                  </div>
                  <div>
                    <h3 style={styles.tokenName}>{token.name}</h3>
                    <span style={styles.tokenSymbol}>{token.symbol}</span>
                  </div>
                </div>

                <div style={styles.balanceSection}>
                  <span style={styles.balanceLabel}>Available Balance</span>
                  <span style={styles.balanceVal}>
                    {token.balance} <span style={{ fontSize: '1.2rem', color: 'hsl(var(--color-text-secondary))' }}>{token.symbol}</span>
                  </span>
                </div>



                <div style={styles.cardFooter}>
                  <button
                    onClick={() => handleOpenTransferModal(token, 'child')}
                    className="btn-secondary"
                    style={{ padding: '0.35rem 0.75rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.25rem', border: '1px solid var(--border-color)', borderRadius: '6px', cursor: 'pointer', background: 'rgba(255,255,255,0.02)' }}
                  >
                    <span>Transfer</span>
                  </button>
                  {token.address !== 'Native' ? (
                    <a
                      href={`${explorerBaseUrl}/token/${token.address}?a=${childAddress}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={styles.etherscanLink}
                    >
                      <ExternalLink size={12} />
                      Gnosis Explorer
                    </a>
                  ) : (
                    <a
                      href={`${explorerBaseUrl}/address/${childAddress}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={styles.etherscanLink}
                    >
                      <ExternalLink size={12} />
                      View on Gnosis Explorer
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}


      {/* Transfer Modal Overlay */}
      {isTransferModalOpen && transferToken && (
        <div style={styles.modalOverlay} onClick={() => transferStatus !== 'submitting' && setIsTransferModalOpen(false)}>
          <div 
            className="glass-panel" 
            style={styles.modalContent} 
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{
                  width: '36px', height: '36px', borderRadius: '50%',
                  background: 'rgba(167, 139, 250, 0.1)',
                  border: '1px solid rgba(167, 139, 250, 0.2)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  <Coins size={18} className={transferToken.iconColor} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.2rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                    Transfer {transferToken.symbol}
                  </h3>
                  <span style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))' }}>
                    {transferToken.name}
                  </span>
                </div>
              </div>
              <button 
                onClick={() => setIsTransferModalOpen(false)}
                disabled={transferStatus === 'submitting'}
                style={{ background: 'transparent', border: 'none', color: 'hsl(var(--color-text-muted))', cursor: 'pointer', padding: '0.25rem', display: 'flex', alignItems: 'center' }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', marginTop: '0.5rem' }}>
              
              {/* Route Indicator (Source -> Destination) */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', background: 'rgba(255,255,255,0.01)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '0.75rem' }}>
                <div style={{ flex: 1 }}>
                  <span style={{ display: 'block', fontSize: '0.65rem', color: 'hsl(var(--color-text-muted))', textTransform: 'uppercase', fontWeight: '700' }}>Source</span>
                  <span style={{ fontSize: '0.85rem', fontWeight: '600', color: transferSource === 'metamask' ? 'hsl(var(--color-primary))' : '#06b6d4' }}>
                    {transferSource === 'metamask' ? 'MetaMask Wallet' : 'Child Wallet'}
                  </span>
                  <span style={{ display: 'block', fontSize: '0.7rem', color: 'hsl(var(--color-text-secondary))', fontFamily: 'var(--font-mono)', marginTop: '0.1rem' }}>
                    {truncateAddress(transferSource === 'metamask' ? walletAddress : childAddress)}
                  </span>
                </div>
                <ArrowRight size={20} style={{ color: 'hsl(var(--color-text-muted))' }} />
                <div style={{ flex: 1, textAlign: 'right' }}>
                  <span style={{ display: 'block', fontSize: '0.65rem', color: 'hsl(var(--color-text-muted))', textTransform: 'uppercase', fontWeight: '700' }}>Destination</span>
                  <span style={{ fontSize: '0.85rem', fontWeight: '600', color: transferDest === 'metamask' ? 'hsl(var(--color-primary))' : transferDest === 'child' ? '#06b6d4' : 'hsl(var(--color-secondary))' }}>
                    {transferDest === 'metamask' ? 'MetaMask Wallet' : transferDest === 'child' ? 'Child Wallet' : 'External Address'}
                  </span>
                  <span style={{ display: 'block', fontSize: '0.7rem', color: 'hsl(var(--color-text-secondary))', fontFamily: 'var(--font-mono)', marginTop: '0.1rem' }}>
                    {transferDest === 'metamask' ? truncateAddress(walletAddress) : transferDest === 'child' ? truncateAddress(childAddress) : truncateAddress(externalDestAddress || '0x...')}
                  </span>
                </div>
              </div>

              {/* Available Balance */}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'hsl(var(--color-text-secondary))', background: 'var(--bg-mono)', padding: '0.5rem 0.75rem', borderRadius: '6px' }}>
                <span>Available Balance:</span>
                <span style={{ fontWeight: '700', color: 'hsl(var(--color-text-primary))' }}>{transferToken.balance} {transferToken.symbol}</span>
              </div>

              {/* Destination Selector */}
              <div>
                <label className="form-label">Transfer To</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem', marginBottom: '0.75rem' }}>
                  
                  {/* MetaMask Tab */}
                  <button
                    type="button"
                    onClick={() => setTransferDest('metamask')}
                    disabled={transferSource === 'metamask' || transferStatus === 'submitting'}
                    style={{
                      padding: '0.6rem 0.25rem',
                      borderRadius: '8px',
                      border: transferDest === 'metamask' ? '1px solid hsl(var(--color-primary))' : '1px solid var(--border-color)',
                      backgroundColor: transferDest === 'metamask' ? 'rgba(167, 139, 250, 0.08)' : 'transparent',
                      color: transferDest === 'metamask' ? 'hsl(var(--color-primary))' : 'hsl(var(--color-text-secondary))',
                      cursor: transferSource === 'metamask' ? 'not-allowed' : 'pointer',
                      opacity: transferSource === 'metamask' ? 0.35 : 1,
                      fontWeight: '700',
                      fontSize: '0.72rem',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '0.2rem',
                      transition: 'all 0.2s ease',
                    }}
                  >
                    <span>MetaMask</span>
                  </button>

                  {/* Child Wallet Tab */}
                  <button
                    type="button"
                    onClick={() => setTransferDest('child')}
                    disabled={transferSource === 'child' || transferStatus === 'submitting'}
                    style={{
                      padding: '0.6rem 0.25rem',
                      borderRadius: '8px',
                      border: transferDest === 'child' ? '1px solid #06b6d4' : '1px solid var(--border-color)',
                      backgroundColor: transferDest === 'child' ? 'rgba(6, 182, 212, 0.08)' : 'transparent',
                      color: transferDest === 'child' ? '#06b6d4' : 'hsl(var(--color-text-secondary))',
                      cursor: transferSource === 'child' ? 'not-allowed' : 'pointer',
                      opacity: transferSource === 'child' ? 0.35 : 1,
                      fontWeight: '700',
                      fontSize: '0.72rem',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '0.2rem',
                      transition: 'all 0.2s ease',
                    }}
                  >
                    <span>Child Wallet</span>
                  </button>

                  {/* External Tab */}
                  <button
                    type="button"
                    onClick={() => setTransferDest('external')}
                    disabled={transferStatus === 'submitting'}
                    style={{
                      padding: '0.6rem 0.25rem',
                      borderRadius: '8px',
                      border: transferDest === 'external' ? '1px solid hsl(var(--color-secondary))' : '1px solid var(--border-color)',
                      backgroundColor: transferDest === 'external' ? 'rgba(190, 90, 50, 0.08)' : 'transparent',
                      color: transferDest === 'external' ? 'hsl(var(--color-secondary))' : 'hsl(var(--color-text-secondary))',
                      cursor: 'pointer',
                      fontWeight: '700',
                      fontSize: '0.72rem',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '0.2rem',
                      transition: 'all 0.2s ease',
                    }}
                  >
                    <span>External</span>
                  </button>
                </div>

                {/* External Address Input Field */}
                {transferDest === 'external' && (
                  <div style={{ animation: 'fadeIn 0.2s ease-out' }}>
                    <input
                      type="text"
                      className="form-input"
                      style={{ fontSize: '0.82rem', fontFamily: 'var(--font-mono)' }}
                      placeholder="Enter external address (0x...)"
                      value={externalDestAddress}
                      onChange={(e) => {
                        setExternalDestAddress(e.target.value);
                        setTransferError('');
                      }}
                      disabled={transferStatus === 'submitting'}
                    />
                  </div>
                )}
              </div>

              {/* Amount Input */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <label className="form-label" style={{ margin: 0 }}>Amount</label>
                  <button
                    type="button"
                    onClick={() => setTransferAmount(transferToken.balance)}
                    disabled={transferStatus === 'submitting'}
                    style={{ background: 'transparent', border: 'none', color: 'hsl(var(--color-secondary))', fontSize: '0.75rem', fontWeight: '700', cursor: 'pointer' }}
                  >
                    Use Max
                  </button>
                </div>
                <div style={{ position: 'relative' }}>
                  <input
                    type="number"
                    step="any"
                    className="form-input"
                    placeholder="0.00"
                    value={transferAmount}
                    onChange={(e) => {
                      setTransferAmount(e.target.value);
                      setTransferError('');
                    }}
                    disabled={transferStatus === 'submitting'}
                  />
                  <span style={{ position: 'absolute', right: '1rem', top: '50%', transform: 'translateY(-50%)', fontWeight: '700', fontSize: '0.9rem', color: 'hsl(var(--color-text-muted))' }}>
                    {transferToken.symbol}
                  </span>
                </div>
              </div>

              {/* Status / Receipts / Errors */}
              {transferError && (
                <div style={{ display: 'flex', gap: '0.5rem', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.2)', padding: '0.75rem', borderRadius: '8px', color: '#f87171', fontSize: '0.8rem', alignItems: 'flex-start' }}>
                  <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
                  <span>{transferError}</span>
                </div>
              )}

              {transferStatus === 'success' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.2)', padding: '0.75rem', borderRadius: '8px', color: '#34d399', fontSize: '0.8rem' }}>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontWeight: '700' }}>
                    <CheckCircle2 size={16} />
                    <span>Transfer Successful!</span>
                  </div>
                  <p style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                    Successfully transferred {transferAmount} {transferToken.symbol} from your {transferSource === 'metamask' ? 'MetaMask Wallet' : 'Child Wallet'}.
                  </p>
                  {transferTxHash && !transferTxHash.startsWith('0xmock_') && (
                    <a
                      href={`${explorerBaseUrl}/tx/${transferTxHash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: '#06b6d4', textDecoration: 'none', fontWeight: '700', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', marginTop: '0.25rem' }}
                    >
                      <span>View transaction on explorer</span>
                      <ExternalLink size={12} />
                    </a>
                  )}
                </div>
              )}

              {transferStatus === 'submitting' && (
                <div style={{ display: 'flex', gap: '0.75rem', background: 'rgba(255,255,255,0.01)', border: '1px solid var(--border-color)', padding: '0.75rem', borderRadius: '8px', fontSize: '0.8rem', alignItems: 'center' }}>
                  <Loader2 size={18} style={{ color: 'hsl(var(--color-primary))', animation: 'spin 1s linear infinite' }} />
                  <div>
                    <span style={{ fontWeight: '700', display: 'block' }}>
                      {transferSource === 'metamask' ? 'Waiting for MetaMask signature...' : 'Generating & signing transaction...'}
                    </span>
                    <span style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))' }}>
                      Please check your wallet extension or wait for block verification.
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem', marginTop: '0.5rem' }}>
              <button
                type="button"
                className="btn-secondary"
                disabled={transferStatus === 'submitting'}
                onClick={() => setIsTransferModalOpen(false)}
                style={{ padding: '0.5rem 1.25rem', fontSize: '0.82rem' }}
              >
                {transferStatus === 'success' ? 'Close' : 'Cancel'}
              </button>
              {transferStatus !== 'success' && (
                <button
                  type="button"
                  className={transferSource === 'metamask' ? 'btn-primary' : 'btn-cyan'}
                  disabled={transferStatus === 'submitting'}
                  onClick={handleExecuteTransfer}
                  style={{ padding: '0.5rem 1.5rem', fontSize: '0.82rem' }}
                >
                  {transferStatus === 'submitting' ? 'Confirming...' : 'Transfer Funds'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2rem',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '0.5rem',
  },
  actionHeader: {
    display: 'flex',
    gap: '0.5rem',
  },
  title: {
    fontSize: '2rem',
    fontWeight: '800',
    fontFamily: 'var(--font-display)',
    marginBottom: '0.5rem',
  },
  subtitle: {
    color: 'hsl(var(--color-text-secondary))',
    fontSize: '1rem',
  },
  refreshBtn: {
    padding: '0.6rem 1.2rem',
    fontSize: '0.85rem',
  },
  summaryCard: {
    padding: '1.25rem 1.5rem',
    borderLeft: '4px solid hsl(var(--color-primary))',
  },
  summaryGrid: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '2rem',
    flexWrap: 'wrap',
  },
  summaryLabel: {
    display: 'block',
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-muted))',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    marginBottom: '0.25rem',
  },
  summaryVal: {
    fontSize: '0.9rem',
    padding: '0.35rem 0.6rem',
    display: 'inline-block',
  },
  summaryNet: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    fontSize: '0.9rem',
    fontWeight: '600',
    color: 'hsl(var(--color-text-primary))',
  },
  netIndicator: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    backgroundColor: '#10b981',
    boxShadow: '0 0 8px #10b981',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
    gap: '1.75rem',
  },
  tokenCard: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
    padding: '1.5rem',
    boxShadow: 'var(--card-shadow)',
  },
  tokenHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
  },
  tokenLogoBox: {
    width: '46px',
    height: '46px',
    borderRadius: '50%',
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tokenName: {
    fontSize: '1rem',
    fontWeight: '700',
    fontFamily: 'var(--font-display)',
    color: 'hsl(var(--color-text-primary))',
  },
  tokenSymbol: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-muted))',
    textTransform: 'uppercase',
  },
  balanceSection: {
    backgroundColor: 'var(--bg-mono)',
    borderRadius: '8px',
    padding: '1rem',
    border: '1px solid var(--border-color)',
  },
  balanceLabel: {
    display: 'block',
    fontSize: '0.7rem',
    color: 'hsl(var(--color-text-secondary))',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    marginBottom: '0.25rem',
  },
  balanceVal: {
    fontSize: '1.8rem',
    fontWeight: '800',
    fontFamily: 'var(--font-display)',
    color: 'hsl(var(--color-text-primary))',
    display: 'block',
  },
  addressSection: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25rem',
  },
  addrLabel: {
    fontSize: '0.7rem',
    color: 'hsl(var(--color-text-secondary))',
  },
  addrRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '0.5rem',
  },
  addrVal: {
    fontSize: '0.75rem',
    padding: '0.25rem 0.5rem',
    flex: 1,
  },
  copyBtn: {
    background: 'transparent',
    border: 'none',
    color: 'hsl(var(--color-text-muted))',
    cursor: 'pointer',
    padding: '0.25rem',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardFooter: {
    borderTop: '1px solid var(--border-color)',
    paddingTop: '0.75rem',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  etherscanLink: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.25rem',
    fontSize: '0.7rem',
    color: 'hsl(var(--color-secondary))',
    textDecoration: 'none',
    fontWeight: '600',
  },
  simulationNotice: {
    display: 'flex',
    alignItems: 'center',
    gap: '1rem',
    borderLeft: '4px solid hsl(var(--color-secondary))',
    padding: '1rem 1.25rem',
    marginTop: '1rem',
  },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(5, 7, 15, 0.85)',
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
  modalContent: {
    width: '90%',
    maxWidth: '520px',
    padding: '1.75rem',
    borderRadius: '16px',
    boxShadow: '0 20px 50px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255, 255, 255, 0.05)',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
    position: 'relative',
  },
};
