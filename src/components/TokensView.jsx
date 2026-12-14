// Josep's Identity Tokens Wallet (b4290ec:signerapp/src/components/TokensView.jsx), restored in place
// by P5 (docs/RESTORE-SPEC.md §7.3, §9.7 T1–T4, D11). His layout, styles, cards, transfer modal and
// copy are kept; what changed is the mechanism behind them:
//  - "MetaMask wallet" = the browser-extension account of the session, "Child wallet" = the software
//    wallet (keystore or passkey), no longer a key derived from a wallet signature (§11.1);
//  - xDAI and USDC balances are read through /signerapp/api/rpc by the chain slice (D12), the
//    USDC contract comes from /signerapp/api/config and must pass verifyUsdc (code, 6 decimals,
//    symbol USDC) or its transfers stay disabled (J18, N-W4);
//  - transfers go through runTx (TxConfirmModal with chain, amounts and fee; chain re-checked right
//    before sending; success only after the receipt, I9/I10), from the wallet he chose as source;
//  - explorer links come from /config (no explorer host in the bundle);
//  - the simulation notice, the mock faucet and the Chiado faucet box are gone (§1.1 rule 4, D31);
//    a "no gas" banner opens the gas request (D21);
//  - after a MetaMask/Trezor login (no landing page any more) "Add child wallet" opens a keystore or
//    passkey wallet as the child, so his main↔child transfers are reachable from either login (D11).
import React, { useState } from 'react';
import { Coins, Copy, Check, RefreshCw, ExternalLink, X, ArrowRight, Loader2, AlertCircle, CheckCircle2, Fuel } from 'lucide-react';
import { isAddress, getAddress } from 'ethers/address';
import { parseUnits, parseEther } from 'ethers/utils';
import { useApp } from '../context/AppContext';
import { celebrate as confetti } from '../services/confetti.js';
import ExplorerLink from './common/ExplorerLink.jsx';
import GasRequestModal from './GasRequestModal.jsx';
import AddChildWallet from './tokens/AddChildWallet.jsx';

// His threshold for "no gas" (b4 KeysView): 0.0001 xDAI.
const MIN_GAS_WEI = parseEther('0.0001');

const lower = (a) => (typeof a === 'string' ? a.toLowerCase() : '');

/** Network names as he wrote them; any other chain by its configured name. */
function networkNameOf(chainId, configuredName) {
  if (chainId === 100) return 'Gnosis Chain Mainnet';
  if (chainId === 10200) return 'Gnosis Chiado Testnet';
  return configuredName || `Chain ID ${chainId}`;
}

/** A balance string for display: at most `decimals` decimals, cut (never rounded up). */
function displayBalance(value, decimals = 6) {
  if (value === null || value === undefined || value === '') return '—';
  const [whole, frac = ''] = String(value).split('.');
  const cut = frac.slice(0, decimals).replace(/0+$/, '');
  return cut ? `${whole}.${cut}` : whole;
}

/** Base units of a decimal string, or null when it is not a valid amount for `decimals`. */
function toUnits(value, decimals) {
  try {
    const s = String(value ?? '').trim();
    if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return null;
    return parseUnits(s, decimals);
  } catch {
    return null;
  }
}

/** True when an xDAI balance is known and below his gas threshold. */
function hasNoGas(xDaiBalance) {
  const wei = toUnits(xDaiBalance, 18);
  return wei !== null && wei < MIN_GAS_WEI;
}

/** A readable message for a failed transfer (his wording for the common cases). */
function transferErrorMessage(err) {
  if (err?.code === 'rejected' && err?.stage === 'confirm') return 'Transaction cancelled: nothing was sent.';
  if (err?.code === 'rejected' || err?.code === 'ACTION_REJECTED' || (err?.message && err.message.includes('user rejected'))) {
    return 'Transaction was rejected in your wallet.';
  }
  if (err?.message && err.message.includes('insufficient funds')) return 'Insufficient funds to cover transaction and gas.';
  return err?.message || 'Transaction failed. Please try again.';
}

const TX_RE = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/** The configured explorer as a plain https base URL (no credentials, query or fragment), else null.
 *  Same check as common/ExplorerLink.jsx, for his links that ExplorerLink does not build (/token/…). */
function explorerBaseOf(value) {
  if (typeof value !== 'string' || !value || /[?#]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

/** His explorer links, only for a valid base and well-formed values (else null: no guessed link, I10). */
function explorerUrl(base, kind, value, holder) {
  if (!base) return null;
  if (kind === 'tx') return TX_RE.test(value ?? '') ? `${base}/tx/${value}` : null;
  if (kind === 'address') return ADDRESS_RE.test(value ?? '') ? `${base}/address/${value}` : null;
  if (kind === 'token') {
    if (!ADDRESS_RE.test(value ?? '')) return null;
    if (holder === undefined) return `${base}/token/${value}`;
    return ADDRESS_RE.test(holder ?? '') ? `${base}/token/${value}?a=${holder}` : null;
  }
  return null;
}

/**
 * Checks his transfer form and names the transfer: { error } or { symbol, to, amount, from }, where
 * `from` is his source ('metamask' | 'child') passed on to transferXdai / transferUsdc.
 */
function transferPlan({ token, amount, source, dest, mainAddress, childAddress, externalDestAddress }) {
  if (!token || !amount) return { error: 'Amount is required' };
  const amountUnits = toUnits(amount, token.decimals);
  const balanceUnits = toUnits(token.balance, token.decimals);
  if (amountUnits === null || amountUnits <= 0n) return { error: 'Please enter a valid amount greater than 0' };
  if (balanceUnits === null) return { error: 'The balance of this wallet is not loaded yet: press Refresh.' };
  if (amountUnits > balanceUnits) return { error: 'Amount exceeds available balance' };
  if (!token.transferable) return { error: token.blockedReason || 'Transfers of this token are disabled.' };

  let to = '';
  if (dest === 'metamask') {
    to = mainAddress;
  } else if (dest === 'child') {
    to = childAddress;
  } else if (dest === 'external') {
    const cleanAddress = String(externalDestAddress ?? '').trim();
    if (!isAddress(cleanAddress)) return { error: 'Please enter a valid Ethereum address' };
    to = getAddress(cleanAddress);
  }
  if (!to) return { error: 'Destination address is required' };
  const from = source === 'metamask' ? mainAddress : childAddress;
  if (lower(to) === lower(from)) return { error: 'Cannot transfer to the same address' };
  return { symbol: token.symbol, to, amount: String(amount).trim(), from: source };
}

/** Sends a checked transfer through the chain slice (runTx), from his source wallet. */
function sendTransfer(plan, { transferXdai, transferUsdc }) {
  const send = plan.symbol === 'USDC' ? transferUsdc : transferXdai;
  return send(plan.to, plan.amount, plan.from);
}

// The checks behind his links and transfer button, for test/ui/TokensView.ui.test.mjs.
// eslint-disable-next-line react-refresh/only-export-components -- P5 owns only this file; a test hook, not used by other modules
export const tokensViewChecks = Object.freeze({ explorerBaseOf, explorerUrl, transferPlan, sendTransfer });

/** Why the USDC contract cannot be used yet (null when it passed verifyUsdc). */
function usdcBlockedReason({ usdcAddress, usdcCheck, loading, checkError }) {
  if (!usdcAddress) return 'USDC contract not configured on this server.';
  if (usdcCheck) return usdcCheck.ok ? null : `USDC check failed: ${usdcCheck.reason || 'unexpected token'}. Transfers are disabled.`;
  if (loading) return 'Checking the USDC contract (code, decimals, symbol)…';
  return `USDC check not available: ${checkError || 'the chain data was not read'}. Transfers are disabled.`;
}

/** His token list, built from the chain slice's balances and the configured USDC contract. */
function tokensOf({ xDai, usdc, usdcAddress, usdcCheck, usdcBlocked }) {
  return [
    { symbol: 'xDAI', name: 'xDAI (Gas)', address: 'Native', iconColor: 'text-emerald-400', decimals: 18, balance: xDai, transferable: true },
    {
      symbol: 'USDC', name: 'USD Coin (Gnosis)', address: usdcAddress || null, iconColor: 'text-blue-500', decimals: 6, balance: usdc,
      transferable: Boolean(usdcAddress && usdcCheck?.ok),
      blockedReason: usdcBlocked
    }
  ];
}

export default function TokensView() {
  const app = useApp();
  const {
    walletAddress, chainId: walletChainId, switchToGnosis, refreshBalances, transferXdai, transferUsdc,
    xDaiBalance, usdcBalance, childXDaiBalance, childUsdcBalance, childWalletAddress, gasRequestAvailable, gasRequestMailto
  } = app;
  const slices = app.slices ?? {};
  const chainSlice = slices.chain ?? {};
  const configSlice = slices.config ?? {};
  const chainId = chainSlice.chainId ?? configSlice.defaultChainId ?? 100;
  const chainConfig = configSlice.chains?.[chainId] ?? null;
  const explorerBaseUrl = explorerBaseOf(chainConfig?.explorer);
  const usdcAddress = chainSlice.contracts?.usdc ?? null;
  const usdcCheck = chainSlice.usdcCheck ?? null;
  const balanceErrors = chainSlice.errors ?? {};
  const chainLoading = Boolean(chainSlice.loading);
  // The whole read failed (the slice then has no data at all) / a configured address is unusable.
  const chainError = !chainLoading && chainSlice.error ? String(chainSlice.error) : null;
  const configError = balanceErrors.config ? String(balanceErrors.config) : null;
  const usdcBlocked = usdcBlockedReason({ usdcAddress, usdcCheck, loading: chainLoading, checkError: balanceErrors.usdcCheck || chainError });
  const childAddress = childWalletAddress ?? '';
  // His "MetaMask wallet": the extension account (null with a software-only login).
  const mainAddress = app.mainWalletAddress ?? slices.session?.extensionAddress
    ?? (walletAddress && lower(walletAddress) !== lower(childAddress) ? walletAddress : null);

  const [copiedAddress, setCopiedAddress] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [gasModalFor, setGasModalFor] = useState(null);
  const [networkSwitchError, setNetworkSwitchError] = useState('');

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

  const tokens = tokensOf({ xDai: xDaiBalance, usdc: usdcBalance, usdcAddress, usdcCheck, usdcBlocked });
  const childTokens = tokensOf({ xDai: childXDaiBalance, usdc: childUsdcBalance, usdcAddress, usdcCheck, usdcBlocked });

  const handleOpenTransferModal = (token, source) => {
    setTransferToken(token);
    setTransferSource(source);
    setTransferDest(source === 'metamask' ? (childAddress ? 'child' : 'external') : (mainAddress ? 'metamask' : 'external'));
    setExternalDestAddress('');
    setTransferAmount('');
    setTransferStatus('idle');
    setTransferError('');
    setTransferTxHash('');
    setIsTransferModalOpen(true);
  };

  const handleCloseTransferModal = () => {
    setIsTransferModalOpen(false);
    setTransferStatus('idle');
    setTransferError('');
    setTransferTxHash('');
  };

  const handleExecuteTransfer = async () => {
    const plan = transferPlan({
      token: transferToken, amount: transferAmount, source: transferSource, dest: transferDest,
      mainAddress, childAddress, externalDestAddress
    });
    if (plan.error) {
      setTransferError(plan.error);
      return;
    }

    setTransferStatus('submitting');
    setTransferError('');

    try {
      const result = await sendTransfer(plan, { transferXdai, transferUsdc });
      setTransferTxHash(result?.hash ?? '');
      setTransferStatus('success');
      confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
    } catch (err) {
      console.error('Transfer failed:', err);
      setTransferStatus('error');
      // A transaction that was sent but did not succeed keeps its hash, shown with an explorer link (I10).
      setTransferTxHash(err?.hash ?? '');
      setTransferError(transferErrorMessage(err));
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
      await refreshBalances?.();
    } catch (err) {
      console.error('Error refreshing token balances:', err);
    } finally {
      setIsRefreshing(false);
    }
  };

  const isNetworkMismatch = Boolean(mainAddress && walletChainId && walletChainId !== chainId);
  const networkName = networkNameOf(chainId, chainConfig?.name);
  const isMainnet = chainId === 100;
  const canRequestGas = Boolean(gasRequestAvailable || gasRequestMailto);
  const noGasWallets = [
    mainAddress && hasNoGas(xDaiBalance) ? { label: 'MetaMask Wallet', address: mainAddress, balance: xDaiBalance } : null,
    childAddress && hasNoGas(childXDaiBalance) ? { label: 'Child Wallet', address: childAddress, balance: childXDaiBalance } : null
  ].filter(Boolean);
  const isBusy = isRefreshing || chainLoading;
  // No contract configured on the chain. The slice still reads the xDAI balances whenever there is a
  // wallet (chain.js shouldLoad), so the banner says "nothing read" only when no balance was read and
  // none failed; a failed xDAI read is said with its own error, never blamed on the missing contracts (I10).
  const noContracts = !chainLoading && !chainError && chainSlice.configured === false;
  const xDaiReadErrors = [...new Set([balanceErrors.xDaiBalance, balanceErrors.childXDaiBalance].filter(Boolean).map(String))];
  const nothingRead = noContracts && xDaiReadErrors.length === 0
    && [xDaiBalance, childXDaiBalance].every((v) => v === null || v === undefined);
  const xDaiNotRead = noContracts && xDaiReadErrors.length > 0 ? xDaiReadErrors.join('; ') : null;

  return (
    <div style={styles.container}>
      {/* Header */}
      <div style={styles.header} className="max-sm:!flex-wrap max-sm:!gap-3">
        <div className="max-lg:!min-w-0">
          <h1 style={styles.title} className="max-md:!text-[1.6rem] max-md:!leading-tight">Identity Tokens Wallet</h1>
          <p style={styles.subtitle}>
            Monitor ERC-20 token balances on your decentralized identity.
          </p>
        </div>
        <div style={styles.actionHeader}>
          <button
            onClick={handleRefresh}
            className="btn-secondary max-lg:!min-h-[40px]"
            style={styles.refreshBtn}
            disabled={isBusy}
          >
            <RefreshCw size={16} className={isBusy ? 'pulse-glow' : ''} style={{ animation: isBusy ? 'spin 1s linear infinite' : 'none' }} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Wallet Summary Card */}
      <div className="glass-panel max-sm:!p-4" style={styles.summaryCard}>
        <div className="max-md:!flex-col max-md:!gap-4" style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '2rem' }}>

          {/* Left: stacked addresses */}
          <div className="max-md:!w-full max-md:!flex-none" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', flex: 1, minWidth: 0 }}>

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
                  <span className="mono-display" style={{ fontSize: '0.82rem', color: mainAddress ? 'hsl(var(--color-primary))' : 'hsl(var(--color-text-muted))', wordBreak: 'break-all', lineHeight: 1.4 }}>
                    {mainAddress || 'No browser wallet connected in this session'}
                  </span>
                </div>
                {mainAddress && (
                  <button
                    onClick={() => copyToClipboard(mainAddress, 'wallet')}
                    className="max-lg:!min-w-[40px] max-lg:!min-h-[40px] max-lg:!justify-center"
                    style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', color: 'hsl(var(--color-text-muted))', cursor: 'pointer', padding: '0.4rem', display: 'flex', alignItems: 'center', borderRadius: '6px', flexShrink: 0, transition: 'all 0.15s ease' }}
                    onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.08)'; e.currentTarget.style.color = 'hsl(var(--color-text-primary))'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.03)'; e.currentTarget.style.color = 'hsl(var(--color-text-muted))'; }}
                    title="Copy MetaMask address"
                  >
                    {copiedAddress === 'wallet' ? <Check size={14} style={{ color: '#10b981' }} /> : <Copy size={14} />}
                  </button>
                )}
              </div>
            </div>

            {/* Child Wallet Address (after a browser-wallet login: "Add child wallet", D11) */}
            {childAddress ? (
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
                    className="max-lg:!min-w-[40px] max-lg:!min-h-[40px] max-lg:!justify-center"
                    style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid var(--border-color)', color: 'hsl(var(--color-text-muted))', cursor: 'pointer', padding: '0.4rem', display: 'flex', alignItems: 'center', borderRadius: '6px', flexShrink: 0, transition: 'all 0.15s ease' }}
                    onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.08)'; e.currentTarget.style.color = 'hsl(var(--color-text-primary))'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.03)'; e.currentTarget.style.color = 'hsl(var(--color-text-muted))'; }}
                    title="Copy Child Wallet address"
                  >
                    {copiedAddress === 'child-wallet' ? <Check size={14} style={{ color: '#10b981' }} /> : <Copy size={14} />}
                  </button>
                </div>
              </div>
            ) : mainAddress ? (
              <AddChildWallet />
            ) : null}
          </div>

          {/* Right: Detected Network */}
          <div className="max-md:!text-left" style={{ textAlign: 'right', flexShrink: 0 }}>
            <span style={styles.summaryLabel}>Detected Network</span>
            <div className="max-md:!justify-start" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.4rem', marginTop: '0.3rem' }}>
              <span style={{
                ...styles.netIndicator,
                backgroundColor: isMainnet ? '#10b981' : '#fbbf24',
                boxShadow: isMainnet ? '0 0 8px #10b981' : '0 0 8px #fbbf24',
              }}></span>
              <span style={styles.summaryNet}>
                {networkName}
              </span>
            </div>
            <span className="max-lg:!text-xs" style={{ display: 'block', fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', marginTop: '0.2rem' }}>
              chain {chainId}
            </span>
          </div>
        </div>
      </div>

      {/* Chain data that could not be read: said, not hidden behind "—" (I10) */}
      {(chainError || configError || nothingRead || xDaiNotRead) && (
        <div className="max-lg:![overflow-wrap:anywhere]" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.2)', padding: '0.75rem', borderRadius: '8px', color: '#f87171', fontSize: '0.8rem', marginTop: '-0.5rem' }}>
          {chainError && (
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
              <span>Balances not read on chain {chainId}: {chainError}. Press Refresh to try again.</span>
            </div>
          )}
          {configError && (
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
              <span>Server configuration: {configError}</span>
            </div>
          )}
          {nothingRead && (
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
              <span>Balances not read: this server configures no contract on chain {chainId}.</span>
            </div>
          )}
          {xDaiNotRead && (
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
              <span>xDAI balance not read: {xDaiNotRead}.</span>
            </div>
          )}
        </div>
      )}

      {/* Network Mismatch Warning Banner */}
      {isNetworkMismatch && (
        <div className="glass-panel max-sm:!p-4" style={{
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
              Your UI is showing <strong>{networkName}</strong>, but MetaMask is still connected to <strong>{networkNameOf(walletChainId)}</strong>.
            </p>
            {networkSwitchError && (
              <p style={{ display: 'flex', gap: '0.4rem', alignItems: 'flex-start', fontSize: '0.78rem', color: '#f87171', marginTop: '0.35rem', lineHeight: '1.4' }}>
                <AlertCircle size={14} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
                <span>Network not switched: {networkSwitchError}</span>
              </p>
            )}
          </div>
          <button
            onClick={() => {
              setNetworkSwitchError('');
              Promise.resolve().then(() => switchToGnosis()).catch((err) => setNetworkSwitchError(err?.message || String(err)));
            }}
            className="btn-primary max-lg:!min-h-[40px]"
            style={{ fontSize: '0.8rem', padding: '0.5rem 1.25rem', background: '#ef4444', border: 'none', boxShadow: 'none' }}
          >
            Sync MetaMask Network
          </button>
        </div>
      )}

      {/* No gas: the wallet cannot pay network fees (opens his gas request, D21) */}
      {noGasWallets.length > 0 && (
        <div className="glass-panel max-sm:!p-4" style={{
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
          <div className="max-sm:!items-start" style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            <Fuel size={26} style={{ color: '#d97706', flexShrink: 0 }} />
            <div>
              <h4 style={{ fontSize: '0.92rem', fontWeight: '700', color: 'hsl(var(--color-text-primary))' }}>
                No gas available
              </h4>
              <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem', lineHeight: '1.4', maxWidth: '580px' }}>
                {noGasWallets.map((w) => `${w.label}: ${displayBalance(w.balance)} xDAI`).join(' · ')}. Every transfer and on-chain action needs xDAI to pay the network fees on {networkName}.
              </p>
            </div>
          </div>
          {canRequestGas && (
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {noGasWallets.map((w) => (
                <button
                  key={w.address}
                  onClick={() => setGasModalFor(w.address)}
                  className="btn-primary max-lg:!min-h-[40px]"
                  style={{ fontSize: '0.8rem', padding: '0.5rem 1.25rem', background: 'linear-gradient(135deg, #fbbf24 0%, #d97706 100%)', boxShadow: '0 0 15px rgba(251, 191, 36, 0.2)' }}
                >
                  {noGasWallets.length > 1 ? `Request xDAI (${w.label})` : 'Request xDAI'}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Grid of Tokens */}
      {mainAddress && (
        <div style={styles.grid} className="max-sm:!grid-cols-1 max-sm:!gap-4">
          {tokens.map((token) => (
            <TokenCard
              key={token.symbol}
              token={token}
              source="metamask"
              walletAddress={mainAddress}
              explorerBaseUrl={explorerBaseUrl}
              balanceError={balanceErrors[token.symbol === 'USDC' ? 'usdcBalance' : 'xDaiBalance']}
              onTransfer={handleOpenTransferModal}
            />
          ))}
        </div>
      )}

      {/* Child Wallet Token Grid */}
      {childAddress && (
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
            <div className="max-lg:!min-w-0">
              <h2 style={{ fontSize: '1.1rem', fontWeight: '800', fontFamily: 'var(--font-display)', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                Child Wallet
              </h2>
              <p className="max-lg:![overflow-wrap:anywhere]" style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', margin: 0, fontFamily: 'var(--font-mono)' }}>
                {childAddress}
              </p>
            </div>
          </div>

          <div style={styles.grid} className="max-sm:!grid-cols-1 max-sm:!gap-4">
            {childTokens.map((token) => (
              <TokenCard
                key={`child-${token.symbol}`}
                token={token}
                source="child"
                walletAddress={childAddress}
                explorerBaseUrl={explorerBaseUrl}
                balanceError={balanceErrors[token.symbol === 'USDC' ? 'childUsdcBalance' : 'childXDaiBalance']}
                onTransfer={handleOpenTransferModal}
              />
            ))}
          </div>
        </div>
      )}


      {/* Transfer Modal Overlay */}
      {isTransferModalOpen && transferToken && (
        <TransferModal
          token={transferToken}
          source={transferSource}
          dest={transferDest}
          onDestChange={setTransferDest}
          mainAddress={mainAddress}
          childAddress={childAddress}
          externalDestAddress={externalDestAddress}
          onExternalDestAddressChange={(v) => { setExternalDestAddress(v); setTransferError(''); }}
          amount={transferAmount}
          onAmountChange={(v) => { setTransferAmount(v); setTransferError(''); }}
          status={transferStatus}
          error={transferError}
          txHash={transferTxHash}
          chainId={chainId}
          networkName={networkName}
          explorerBaseUrl={explorerBaseUrl}
          onClose={handleCloseTransferModal}
          onExecute={handleExecuteTransfer}
        />
      )}

      <GasRequestModal isOpen={Boolean(gasModalFor)} onClose={() => setGasModalFor(null)} address={gasModalFor} />
    </div>
  );
}

/** One of his token cards (MetaMask grid or Child Wallet grid). */
export function TokenCard({ token, source, walletAddress, explorerBaseUrl, balanceError, onTransfer }) {
  const isChild = source === 'child';
  const loaded = token.balance !== null && token.balance !== undefined;
  const canTransfer = token.transferable && loaded;
  // His links: token page (child: filtered on the wallet), child wallet's address page; none for the
  // MetaMask xDAI card. Only from a valid /config explorer and well-formed addresses.
  const link = token.address === 'Native'
    ? (isChild ? explorerUrl(explorerBaseUrl, 'address', walletAddress) : null)
    : explorerUrl(explorerBaseUrl, 'token', token.address, isChild ? walletAddress : undefined);
  return (
    <div className="glass-panel max-sm:!p-4" style={styles.tokenCard}>
      <div style={styles.tokenHeader}>
        <div style={isChild ? { ...styles.tokenLogoBox, background: 'rgba(6, 182, 212, 0.07)', border: '1px solid rgba(6, 182, 212, 0.2)' } : styles.tokenLogoBox}>
          <Coins size={28} className={token.iconColor} />
        </div>
        <div>
          <h3 style={styles.tokenName}>{token.name}</h3>
          <span style={styles.tokenSymbol}>{token.symbol}</span>
        </div>
      </div>

      <div style={styles.balanceSection}>
        <span style={styles.balanceLabel} className="max-lg:!text-xs">Available Balance</span>
        <span style={styles.balanceVal} className="max-sm:!text-[1.5rem] max-lg:![overflow-wrap:anywhere]">
          {displayBalance(token.balance)} <span style={{ fontSize: '1.2rem', color: 'hsl(var(--color-text-secondary))' }}>{token.symbol}</span>
        </span>
        {balanceError && (
          <span className="max-lg:!text-xs" style={{ display: 'block', fontSize: '0.72rem', color: '#f87171', marginTop: '0.35rem' }}>
            Balance not read: {balanceError}
          </span>
        )}
      </div>

      {token.blockedReason && (
        <div style={{ display: 'flex', gap: '0.4rem', fontSize: '0.74rem', color: '#d97706', alignItems: 'flex-start' }}>
          <AlertCircle size={13} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
          <span>{token.blockedReason}</span>
        </div>
      )}

      {/* Quick action buttons on token card */}
      <div style={styles.cardFooter} className="max-sm:!flex-wrap max-sm:!gap-2">
        <button
          onClick={() => onTransfer(token, source)}
          className="btn-secondary max-lg:!min-h-[40px] max-lg:!px-4"
          disabled={!canTransfer}
          title={canTransfer ? undefined : (token.blockedReason || 'Balance not loaded yet')}
          style={{ padding: '0.35rem 0.75rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.25rem', border: '1px solid var(--border-color)', borderRadius: '6px', cursor: canTransfer ? 'pointer' : 'not-allowed', opacity: canTransfer ? 1 : 0.5, background: 'rgba(255,255,255,0.02)' }}
        >
          <span>Transfer</span>
        </button>
        {!token.address ? (
          <span className="max-lg:!text-xs" style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', display: 'flex', alignItems: 'center' }}>Contract not configured</span>
        ) : !link ? (
          <span className="max-lg:!text-xs" style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))', display: 'flex', alignItems: 'center' }}>
            {token.address === 'Native' ? 'Native Gas Token' : 'No explorer configured'}
          </span>
        ) : token.address !== 'Native' ? (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="max-lg:!inline-flex max-lg:!items-center max-lg:!min-h-[40px] max-lg:!text-xs"
            style={styles.etherscanLink}
          >
            <ExternalLink size={12} />
            Gnosis Explorer
          </a>
        ) : (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="max-lg:!inline-flex max-lg:!items-center max-lg:!min-h-[40px] max-lg:!text-xs"
            style={styles.etherscanLink}
          >
            <ExternalLink size={12} />
            View on Gnosis Explorer
          </a>
        )}
      </div>
    </div>
  );
}

const truncateAddress = (addr) => {
  if (!addr) return '';
  if (addr === 'Native') return 'Native Token';
  return `${addr.slice(0, 8)}...${addr.slice(-6)}`;
};

/** His transfer modal: source → destination, amount, then runTx's confirmation (chain, amounts, fee). */
export function TransferModal({
  token: transferToken, source: transferSource, dest: transferDest, onDestChange, mainAddress, childAddress,
  externalDestAddress, onExternalDestAddressChange, amount: transferAmount, onAmountChange,
  status: transferStatus, error: transferError, txHash: transferTxHash, chainId, networkName, explorerBaseUrl, onClose, onExecute
}) {
  const sourceAddress = transferSource === 'metamask' ? mainAddress : childAddress;
  const amountUnits = toUnits(transferAmount, transferToken.decimals);
  const destAddress = transferDest === 'metamask' ? mainAddress : transferDest === 'child' ? childAddress : externalDestAddress.trim();
  const txUrl = transferTxHash ? explorerUrl(explorerBaseUrl, 'tx', transferTxHash) : null;
  return (
    <div style={styles.modalOverlay} className="max-lg:!p-4" onClick={() => transferStatus !== 'submitting' && onClose()}>
      <div
        className="glass-panel max-lg:!w-[calc(100vw-2rem)] max-lg:!max-h-[90dvh] max-lg:!overflow-y-auto max-sm:!p-5 max-sm:!gap-4"
        role="dialog"
        aria-modal="true"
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
            onClick={onClose}
            disabled={transferStatus === 'submitting'}
            aria-label="Close"
            className="max-lg:!min-w-[40px] max-lg:!min-h-[40px] max-lg:!justify-center max-lg:!shrink-0"
            style={{ background: 'transparent', border: 'none', color: 'hsl(var(--color-text-muted))', cursor: 'pointer', padding: '0.25rem', display: 'flex', alignItems: 'center' }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', marginTop: '0.5rem' }}>

          {/* Route Indicator (Source -> Destination) */}
          <div className="max-sm:!gap-2" style={{ display: 'flex', alignItems: 'center', gap: '1rem', background: 'rgba(255,255,255,0.01)', border: '1px solid var(--border-color)', borderRadius: '8px', padding: '0.75rem' }}>
            <div className="max-lg:!min-w-0" style={{ flex: 1 }}>
              <span className="max-lg:!text-xs" style={{ display: 'block', fontSize: '0.65rem', color: 'hsl(var(--color-text-muted))', textTransform: 'uppercase', fontWeight: '700' }}>Source</span>
              <span style={{ fontSize: '0.85rem', fontWeight: '600', color: transferSource === 'metamask' ? 'hsl(var(--color-primary))' : '#06b6d4' }}>
                {transferSource === 'metamask' ? 'MetaMask Wallet' : 'Child Wallet'}
              </span>
              <span className="max-lg:!text-xs" style={{ display: 'block', fontSize: '0.7rem', color: 'hsl(var(--color-text-secondary))', fontFamily: 'var(--font-mono)', marginTop: '0.1rem' }}>
                {truncateAddress(sourceAddress)}
              </span>
            </div>
            <ArrowRight size={20} className="max-lg:!shrink-0" style={{ color: 'hsl(var(--color-text-muted))' }} />
            <div className="max-lg:!min-w-0" style={{ flex: 1, textAlign: 'right' }}>
              <span className="max-lg:!text-xs" style={{ display: 'block', fontSize: '0.65rem', color: 'hsl(var(--color-text-muted))', textTransform: 'uppercase', fontWeight: '700' }}>Destination</span>
              <span style={{ fontSize: '0.85rem', fontWeight: '600', color: transferDest === 'metamask' ? 'hsl(var(--color-primary))' : transferDest === 'child' ? '#06b6d4' : 'hsl(var(--color-secondary))' }}>
                {transferDest === 'metamask' ? 'MetaMask Wallet' : transferDest === 'child' ? 'Child Wallet' : 'External Address'}
              </span>
              <span className="max-lg:!text-xs" style={{ display: 'block', fontSize: '0.7rem', color: 'hsl(var(--color-text-secondary))', fontFamily: 'var(--font-mono)', marginTop: '0.1rem' }}>
                {transferDest === 'metamask' ? truncateAddress(mainAddress) : transferDest === 'child' ? truncateAddress(childAddress) : truncateAddress(externalDestAddress || '0x...')}
              </span>
            </div>
          </div>

          {/* Available Balance */}
          <div className="max-sm:!gap-2" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'hsl(var(--color-text-secondary))', background: 'var(--bg-mono)', padding: '0.5rem 0.75rem', borderRadius: '6px' }}>
            <span>Available Balance:</span>
            <span style={{ fontWeight: '700', color: 'hsl(var(--color-text-primary))' }}>{displayBalance(transferToken.balance)} {transferToken.symbol}</span>
          </div>

          {/* Network the transfer is sent on (runTx refuses any other chain) */}
          <div className="max-sm:!gap-2" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: 'hsl(var(--color-text-secondary))', background: 'var(--bg-mono)', padding: '0.5rem 0.75rem', borderRadius: '6px', marginTop: '-0.75rem' }}>
            <span className="max-lg:!shrink-0">Network:</span>
            <span className="max-sm:!text-right" style={{ fontWeight: '700', color: 'hsl(var(--color-text-primary))' }}>{networkName} (chain {chainId})</span>
          </div>

          {/* Destination Selector */}
          <div>
            <label className="form-label">Transfer To</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem', marginBottom: '0.75rem' }}>

              {/* MetaMask Tab */}
              <button
                type="button"
                className="max-lg:!min-h-[40px] max-lg:!justify-center max-lg:!text-xs"
                onClick={() => onDestChange('metamask')}
                disabled={transferSource === 'metamask' || !mainAddress || transferStatus === 'submitting'}
                style={{
                  padding: '0.6rem 0.25rem',
                  borderRadius: '8px',
                  border: transferDest === 'metamask' ? '1px solid hsl(var(--color-primary))' : '1px solid var(--border-color)',
                  backgroundColor: transferDest === 'metamask' ? 'rgba(167, 139, 250, 0.08)' : 'transparent',
                  color: transferDest === 'metamask' ? 'hsl(var(--color-primary))' : 'hsl(var(--color-text-secondary))',
                  cursor: transferSource === 'metamask' || !mainAddress ? 'not-allowed' : 'pointer',
                  opacity: transferSource === 'metamask' || !mainAddress ? 0.35 : 1,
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
                className="max-lg:!min-h-[40px] max-lg:!justify-center max-lg:!text-xs"
                onClick={() => onDestChange('child')}
                disabled={transferSource === 'child' || !childAddress || transferStatus === 'submitting'}
                style={{
                  padding: '0.6rem 0.25rem',
                  borderRadius: '8px',
                  border: transferDest === 'child' ? '1px solid #06b6d4' : '1px solid var(--border-color)',
                  backgroundColor: transferDest === 'child' ? 'rgba(6, 182, 212, 0.08)' : 'transparent',
                  color: transferDest === 'child' ? '#06b6d4' : 'hsl(var(--color-text-secondary))',
                  cursor: transferSource === 'child' || !childAddress ? 'not-allowed' : 'pointer',
                  opacity: transferSource === 'child' || !childAddress ? 0.35 : 1,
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
                className="max-lg:!min-h-[40px] max-lg:!justify-center max-lg:!text-xs"
                onClick={() => onDestChange('external')}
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
                  onChange={(e) => onExternalDestAddressChange(e.target.value)}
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
                onClick={() => onAmountChange(transferToken.balance ?? '')}
                disabled={transferStatus === 'submitting'}
                title={transferToken.symbol === 'xDAI' ? 'The whole balance: leave some xDAI for the network fee' : undefined}
                className="max-lg:!min-h-[40px] max-lg:!px-2"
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
                onChange={(e) => onAmountChange(e.target.value)}
                disabled={transferStatus === 'submitting'}
              />
              <span style={{ position: 'absolute', right: '1rem', top: '50%', transform: 'translateY(-50%)', fontWeight: '700', fontSize: '0.9rem', color: 'hsl(var(--color-text-muted))' }}>
                {transferToken.symbol}
              </span>
            </div>
          </div>

          {/* What will be sent: confirmed again in the transaction window (amount, chain, fee) before anything leaves */}
          {amountUnits !== null && amountUnits > 0n && transferStatus !== 'success' && (
            <p className="max-lg:![overflow-wrap:anywhere]" style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-secondary))', margin: 0, lineHeight: 1.5 }}>
              You send <strong>{transferAmount.trim()} {transferToken.symbol}</strong> from {truncateAddress(sourceAddress)} to {truncateAddress(destAddress) || '…'} on <strong>{networkName} (chain {chainId})</strong>.
              The next window shows the network fee; nothing is sent before you confirm it.
            </p>
          )}

          {/* Status / Receipts / Errors */}
          {transferError && (
            <div className="max-lg:![overflow-wrap:anywhere]" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.2)', padding: '0.75rem', borderRadius: '8px', color: '#f87171', fontSize: '0.8rem' }}>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start' }}>
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
                <span>{transferError}</span>
              </div>
              {transferTxHash && transferStatus === 'error' && (
                <span className="max-lg:!text-xs" style={{ fontSize: '0.72rem' }}>Transaction: <ExplorerLink chainId={chainId} tx={transferTxHash} /></span>
              )}
            </div>
          )}

          {transferStatus === 'success' && (
            <div className="max-lg:![overflow-wrap:anywhere]" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.2)', padding: '0.75rem', borderRadius: '8px', color: '#34d399', fontSize: '0.8rem' }}>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontWeight: '700' }}>
                <CheckCircle2 size={16} />
                <span>Transfer Successful!</span>
              </div>
              <p style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                Successfully transferred {transferAmount} {transferToken.symbol} from your {transferSource === 'metamask' ? 'MetaMask Wallet' : 'Child Wallet'} (receipt confirmed on chain {chainId}).
              </p>
              {transferTxHash && !txUrl && (
                <span className="max-lg:!text-xs" style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-secondary))' }}>
                  Transaction: <ExplorerLink chainId={chainId} tx={transferTxHash} />
                </span>
              )}
              {txUrl && (
                <a
                  href={txUrl}
                  title={`View transaction ${transferTxHash} on the explorer`}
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
                <span className="max-lg:!text-xs" style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-muted))' }}>
                  Please check your wallet extension or wait for block verification.
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Modal Actions */}
        <div className="max-sm:!flex-wrap" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem', marginTop: '0.5rem' }}>
          <button
            type="button"
            className="btn-secondary max-lg:!min-h-[40px]"
            disabled={transferStatus === 'submitting'}
            onClick={onClose}
            style={{ padding: '0.5rem 1.25rem', fontSize: '0.82rem' }}
          >
            {transferStatus === 'success' ? 'Close' : 'Cancel'}
          </button>
          {transferStatus !== 'success' && (
            <button
              type="button"
              className={`${transferSource === 'metamask' ? 'btn-primary' : 'btn-cyan'} max-lg:!min-h-[40px]`}
              disabled={transferStatus === 'submitting' || !transferToken.transferable}
              onClick={onExecute}
              style={{ padding: '0.5rem 1.5rem', fontSize: '0.82rem' }}
            >
              {transferStatus === 'submitting' ? 'Confirming...' : 'Transfer Funds'}
            </button>
          )}
        </div>
      </div>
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
  summaryLabel: {
    display: 'block',
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-muted))',
    textTransform: 'uppercase',
    letterSpacing: '0.05em',
    marginBottom: '0.25rem',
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
