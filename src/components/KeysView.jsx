// Keys page: Josep's "Cryptographic Key Vault" (b4290ec:signerapp/src/components/KeysView.jsx),
// restored in place by P2 (docs/RESTORE-SPEC.md §7.3, §9.2 K1-K14, D4-D10).
//
// His layout, styles, labels, modals and flows are kept. What changed, and why:
// - The key is random (WebCrypto) or imported, never derived from a wallet signature (I1); it lives
//   in the vault slice (F4) and is never in this component's state or the context value (I8).
// - "Save to Hard Drive" writes the v2 envelope under a passphrase (D6); "Load from Hard Drive"
//   opens it; his v1 files are refused as "treat the key as exposed".
// - The CredentialsStorage backup is sealed under an app-generated recovery code, after the red
//   warning tick and re-typing two groups (D7); legacy records are never decrypted. The contract
//   address comes from /signerapp/api/config and is read-only (D8); no simulated storage.
// - Every chain write goes through runTx (TxConfirmModal, chain re-check, I9); reads go through
//   /signerapp/api/rpc. Delete explains that the chain's history keeps the old record (K9).
// - The private key is shown, copied or downloaded only after typing the confirmation, for 30 s (D10).
// - The "Vault Encryption Key (AES)" card shows how stored copies are protected: no such key exists.
// - setPem/getPem keep the public certificate chain + DID on the contract (D9); a stored one is only
//   offered as a suggestion when its DID is did:web:<a name of that certificate>; nothing is signed.
// - His Advanced mode was unreachable (no toggle); his own toggle styles now switch it.
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Copy, Check, Download, Upload, Eye, EyeOff, Lock, Shield,
  CheckCircle2, Key, AlertCircle, ShieldCheck, X, Sparkles,
  HardDrive, RefreshCw, FileCode, Database, ChevronDown, ChevronUp,
  Trash2, AlertTriangle, Fuel, Unlock, Fingerprint, Printer
} from 'lucide-react';
import { formatEther, parseEther } from 'ethers/utils';
import { useApp } from '../context/AppContext';
import { rpc } from '../api/rpc';
import { parsePrivateKey, publicJwkFromPrivateKey, parseLeafCertificate, samePublicKey } from '../services/crypto';
import ContractNotConfigured from './common/ContractNotConfigured';
import ExplorerLink from './common/ExplorerLink';
import GasRequestModal from './GasRequestModal';

const KEY_STORAGE_SOLIDITY_CODE = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract CredentialsStorage {
    struct KeyRecord {
        string keyData;
        string encType;
        string keyType;
    }

    struct PemStorage {
        string pemData;
        string encType;
        string did;
    }

    mapping(address => KeyRecord) private userKeys;
    mapping(address => PemStorage) private userPems;

    // --- KeyRecord Functions ---

    function setKey(
        string calldata keyData,
        string calldata encType,
        string calldata keyType
    ) external {
        userKeys[msg.sender] = KeyRecord({
            keyData: keyData,
            encType: encType,
            keyType: keyType
        });
    }

    function getKey(address owner) external view returns (
        string memory keyData,
        string memory encType,
        string memory keyType
    ) {
        KeyRecord storage record = userKeys[owner];
        return (record.keyData, record.encType, record.keyType);
    }

    // --- PemStorage Functions ---

    function setPem(
        string calldata pemData,
        string calldata encType,
        string calldata did
    ) external {
        userPems[msg.sender] = PemStorage({
            pemData: pemData,
            encType: encType,
            did: did
        });
    }

    function getPem(address owner) external view returns (
        string memory pemData,
        string memory encType,
        string memory did
    ) {
        PemStorage storage record = userPems[owner];
        return (record.pemData, record.encType, record.did);
    }
}`;

// encType of a v2 backup (§6.1) and of his b4 records (never decrypted, J1).
const CHAIN_ENC_TYPE = 'ZX-RC-SCRYPT-A256GCM-v2';
const REVEAL_SECONDS = 30;

// The vault names this page uses: his §3.2 names on the context value first (compat.js), the rest
// of the vault slice (F4) through `slices.vault`.
const VAULT_NAMES = [
  'hasGaiaKey', 'gaiaKeyPem', 'gaiaPublicJwk', 'alg', 'jwkThumbprint', 'keySource', 'extractable', 'protection',
  'protectionLabel', 'revealConfirmation', 'prfAvailable', 'deviceVaultAvailable', 'storeDeviceKey', 'entries', 'generateGaiaKey', 'importGaiaKey', 'exportVault',
  'importVault', 'saveKeyToChain', 'recoverKeyFromChain', 'deleteKeyFromChain', 'revealKey', 'passphraseStrength',
  'storeInVault', 'unlockFromVault', 'removeFromVault', 'entriesFor', 'newRecoveryCode', 'recoveryConfirmationGroups',
  'checkRecoveryConfirmation', 'chainBackupOwner', 'readChainBackup', 'loadSigner', 'clearKey'
];

// Where the key in this tab came from (vault slice keySource) → his badges (basic, advanced).
const SOURCE_BADGES = {
  chain: ['Smart Contract', 'Recovered from Smart Contract'],
  file: ['Hard Drive', 'Recovered from Hard Drive'],
  generated: ['Randomly Generated', 'Randomly Generated (CSPRNG)'],
  imported: ['Manually Entered', 'Imported Custom Key'],
  vault: ['This Browser', 'Unlocked from this browser (vault)'],
  loaded: ['Certificate Page', 'Loaded on the Certificate page']
};

const keyTypeOfJwk = (jwk) => {
  if (jwk?.kty === 'RSA') return 'rsa';
  if (jwk?.crv === 'P-384') return 'secp384r1';
  if (jwk?.crv === 'P-256') return 'secp256r1';
  return null;
};
const curveNameOf = (type) => (type === 'secp384r1' ? 'NIST P-384' : type === 'rsa' ? 'RSA' : 'NIST P-256');
const algNameOf = (type) => (type === 'secp384r1' ? 'NIST P-384 / ES384' : type === 'rsa' ? 'RSA / PS256' : 'NIST P-256 / ES256');
const short = (a) => (a ? `${a.slice(0, 6)}...${a.slice(-4)}` : '');

/** The text to show for an error from the vault, the relay or runTx (TxError codes, F2). */
function errorText(err) {
  if (err?.code === 'rejected') return 'The request was rejected in the wallet.';
  return err?.message || String(err || 'Unknown error');
}

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * What the user pasted in "Enter Private Key Manually" (his PEM PKCS#8, SEC1 EC PEM, JWK or Hex),
 * read without keeping it: { algo, input } where input is what the vault's importGaiaKey takes
 * (PEM text or a private JWK; a hex scalar becomes a JWK of the selected curve's size).
 */
function readPrivateKeyInput(raw) {
  const text = String(raw || '').trim();
  if (!text) throw new Error('Paste a private key.');
  const hex = text.replace(/^0x/i, '');
  if (/^[0-9a-f]+$/i.test(hex) && (hex.length === 64 || hex.length === 96)) {
    const d = Uint8Array.from(hex.match(/../g).map((b) => parseInt(b, 16)));
    const pub = publicJwkFromPrivateKey(parsePrivateKey(d));
    return { algo: keyTypeOfJwk(pub), input: { ...pub, d: b64url(d) } };
  }
  if (text.startsWith('{')) {
    let jwk;
    try {
      jwk = JSON.parse(text);
    } catch {
      throw new Error('Invalid JWK JSON.');
    }
    if (typeof jwk?.d !== 'string') throw new Error('This JWK has no private part (d).');
    const algo = keyTypeOfJwk(jwk);
    if (!algo) throw new Error('Only P-256, P-384 and RSA keys can sign Gaia-X credentials.');
    return { algo, input: jwk };
  }
  if (!text.includes('-----BEGIN')) throw new Error('Invalid private key format: paste a PEM, a private JWK or a 32/48-byte hex key.');
  const parsed = parsePrivateKey(text);
  return { algo: parsed.kty === 'RSA' ? 'rsa' : keyTypeOfJwk({ crv: parsed.crv }), input: text };
}

/** The private JWK (JSON text) of a revealed PKCS#8 PEM, for his JSON view. */
async function privateJwkJson(pem, publicJwk) {
  const der = Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  const algorithm = publicJwk?.kty === 'RSA' ? { name: 'RSA-PSS', hash: 'SHA-256' } : { name: 'ECDSA', namedCurve: publicJwk?.crv };
  const key = await globalThis.crypto.subtle.importKey('pkcs8', der, algorithm, true, ['sign']);
  der.fill(0);
  const { key_ops: keyOps, ext, ...jwk } = await globalThis.crypto.subtle.exportKey('jwk', key);
  void keyOps;
  void ext;
  return JSON.stringify(jwk, null, 2);
}

/** Prints the recovery code (D7 "shown once with copy/print") from a blank window: text only, nothing stored. */
function printRecoveryCode(code) {
  const w = window.open('', '_blank', 'width=520,height=360');
  if (!w) return;
  const doc = w.document;
  doc.title = 'CredentialsStorage recovery code';
  const heading = doc.createElement('h3');
  heading.textContent = 'CredentialsStorage recovery code';
  const pre = doc.createElement('pre');
  pre.style.fontSize = '18px';
  pre.textContent = code;
  const note = doc.createElement('p');
  note.textContent = 'Keep it offline: anyone who has it can open the key backup stored on-chain.';
  doc.body.append(heading, pre, note);
  w.focus();
  w.print();
  w.close();
}

/** A certificate stored with setPem is offered only when its DID is did:web:<one of its own names> (D9). */
function storedCertificateFits({ pemData, encType, did }) {
  if (!pemData || encType !== 'PLAIN' || typeof did !== 'string') return false;
  try {
    return parseLeafCertificate(pemData).dnsNames.some((name) => `did:web:${name}` === did);
  } catch {
    return false;
  }
}

/** His `.vault.json` of b4 (keyData encrypted under a signature-derived key): never opened (D6). */
function isLegacyVaultFile(text) {
  try {
    const obj = JSON.parse(text);
    return Boolean(obj && typeof obj === 'object' && ('keyData' in obj || obj.contract === 'KeyStorage'));
  } catch {
    return /^[A-Za-z0-9+/=:._-]{40,}$/.test(String(text).trim());
  }
}

/**
 * His private-key box (PEM PKCS#8 / JSON), controlled by the page. The key is shown only after the
 * exact confirmation text is typed and the vault's revealKey accepted it (D10, N-K8); copy and
 * download work only while it is shown; a key the device keeps is never shown.
 */
export function PrivateKeyPanel({
  keyType, format, onFormat, extractable, confirmation, typed, onTyped, confirmOpen, onToggleConfirm,
  revealed, secondsLeft, onReveal, onHide, onDownload, onCopy, copied, height = '140px', iconSize = 14, wrapStyle
}) {
  const value = revealed ? (format === 'json' ? revealed.jwkJson : revealed.pem) : '';
  const canReveal = Boolean(extractable && confirmation && typed === confirmation);
  return (
    <div style={wrapStyle}>
      <div style={styles.rowLabel}>
        <span>{keyType.toUpperCase()} Private Key ({format === 'json' ? 'JSON / JWK' : 'PEM PKCS#8'})</span>
        <div style={styles.btnGroup}>
          <div style={styles.modeToggleGroup}>
            <button
              type="button"
              onClick={() => onFormat('pem')}
              style={{ ...(format === 'pem' ? styles.modeToggleBtnActive : styles.modeToggleBtn), padding: '0.18rem 0.5rem', fontSize: '0.68rem' }}
            >
              PEM
            </button>
            <button
              type="button"
              onClick={() => onFormat('json')}
              style={{ ...(format === 'json' ? styles.modeToggleBtnActive : styles.modeToggleBtn), padding: '0.18rem 0.5rem', fontSize: '0.68rem' }}
            >
              JSON
            </button>
          </div>
          <button
            type="button"
            onClick={revealed ? onHide : onToggleConfirm}
            disabled={!extractable}
            style={styles.iconActionBtn}
            title={revealed ? 'Hide Private Key' : 'Reveal Private Key'}
          >
            {revealed ? <EyeOff size={iconSize - 1} /> : <Eye size={iconSize - 1} />}
          </button>
          <button
            type="button"
            onClick={onDownload}
            disabled={!revealed}
            style={{ ...styles.iconActionBtn, opacity: revealed ? 1 : 0.5 }}
            title={revealed ? `Download Private Key (${format.toUpperCase()})` : 'Reveal the private key first'}
          >
            <Download size={iconSize - 1} />
          </button>
          <button
            type="button"
            onClick={onCopy}
            disabled={!revealed}
            style={{ ...styles.copyBtn, opacity: revealed ? 1 : 0.5 }}
            title={revealed ? 'Copy Private Key' : 'Reveal the private key first'}
          >
            {copied ? <Check size={iconSize - 1} style={{ color: '#10b981' }} /> : <Copy size={iconSize - 1} />}
          </button>
        </div>
      </div>
      {revealed ? (
        <>
          <textarea readOnly value={value} style={{ ...styles.textareaDisplay, height }} className="mono-display" />
          <span style={{ fontSize: '0.7rem', color: '#ef4444', fontWeight: '700' }}>
            Private key visible: hidden again in {secondsLeft} s. Anyone who sees or copies it can sign as you.
          </span>
        </>
      ) : (
        <div style={{ ...styles.valDisplay, height, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.4rem', color: 'hsl(var(--color-text-muted))', textAlign: 'center' }}>
          <Lock size={iconSize + 4} style={{ color: 'hsl(var(--color-text-muted))' }} />
          {!extractable ? (
            <span>This key is kept by the device: it cannot be revealed, copied or downloaded.</span>
          ) : !confirmOpen ? (
            <span>Click the eye icon to reveal the {keyType} private key ({format.toUpperCase()}).</span>
          ) : (
            <>
              <span style={{ fontSize: '0.75rem' }}>
                Type <code className="mono-display">{confirmation}</code> to reveal the private key (hidden again after {REVEAL_SECONDS} s):
              </span>
              <div style={{ display: 'flex', gap: '0.4rem', width: '100%', maxWidth: '360px' }}>
                <input
                  type="text"
                  value={typed}
                  onChange={(e) => onTyped(e.target.value)}
                  placeholder={confirmation || ''}
                  autoComplete="off"
                  spellCheck={false}
                  style={{ ...styles.contractInput, padding: '0.35rem 0.6rem' }}
                  className="mono-display"
                />
                <button
                  type="button"
                  data-action="reveal"
                  onClick={onReveal}
                  disabled={!canReveal}
                  style={{ ...styles.smallCardBtn, opacity: canReveal ? 1 : 0.5, cursor: canReveal ? 'pointer' : 'not-allowed' }}
                >
                  <Eye size={12} />
                  <span>Reveal</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** What is stored on CredentialsStorage for the owner (read only; nothing is decrypted here). */
export function ChainRecordNotice({ record }) {
  if (!record) return null;
  const box = (color, children) => (
    <div style={{ padding: '0.6rem 0.8rem', borderRadius: '8px', fontSize: '0.74rem', lineHeight: '1.45', backgroundColor: `rgba(${color}, 0.08)`, border: `1px solid rgba(${color}, 0.3)`, color: 'hsl(var(--color-text-primary))' }}>
      {children}
    </div>
  );
  if (record.status === 'legacy') {
    return box('239, 68, 68', (
      <>
        <strong style={{ color: '#ef4444', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
          <AlertTriangle size={13} /> Legacy record: treat the key as exposed
        </strong>
        The record of {short(record.owner)} uses encType <code>{record.encType || 'AES-256-GCM'}</code>: its encryption key was
        derived from a wallet signature, so it is not opened here. Treat the key as exposed: create a new key, get a new
        certificate for it, and clear this record.
      </>
    ));
  }
  if (record.status === 'v2') {
    return box('16, 185, 129', (
      <>Encrypted backup found for {short(record.owner)} ({record.keyType || 'key'}, <code>{record.encType || CHAIN_ENC_TYPE}</code>). It opens with your recovery code.</>
    ));
  }
  if (record.status === 'none') {
    return box('100, 116, 139', <>No key is stored for {short(record.owner)} on this contract.</>);
  }
  if (record.status === 'error') {
    return box('239, 68, 68', <>Could not read the contract: {record.error}</>);
  }
  return box('245, 158, 11', <>Unknown record format (encType <code>{record.encType || '—'}</code>): not opened.</>);
}

/**
 * "Save to CredentialsStorage Smart Contract (Gnosis Chain)" of his save modal: contract, gas,
 * then the recovery-code steps of D7. Nothing is sent before the red-warning tick, the "I wrote
 * it down" tick and the two re-typed groups; the vault refuses the same way (saveKeyToChain).
 */
export function ChainBackupPanel({
  viewMode, chainId, chainName, contractAddress, configured, owner, keyType, certLoaded, keyMatchesCert, hasExplorer,
  gas, canSwitchChain, onSwitchChain, canRequestGas, onRequestGas, isSaving, onCreateCode, checkConfirmation, onSave
}) {
  const [acknowledged, setAcknowledged] = useState(false);
  const [backup, setBackup] = useState(null); // { code, indices }: the code is shown once
  const [wroteDown, setWroteDown] = useState(false);
  const [answers, setAnswers] = useState(['', '']);
  const [copied, setCopied] = useState(false);
  const { isCheckingGas, hasNoGas, formattedGas, gasCheckError, onRefresh } = gas;

  const confirmed = Boolean(backup && answers.every(Boolean) && checkConfirmation?.(backup.code, backup.indices, answers));
  const blockedReason = !configured ? 'contract not configured'
    : !owner ? 'Connect a wallet first'
      : !certLoaded ? 'Load the certificate first: the backup is bound to it'
        : !keyMatchesCert ? 'The key in this tab does not match the loaded certificate'
          : null;
  const ready = !blockedReason && acknowledged && backup && wroteDown && confirmed && !hasNoGas && !isCheckingGas && !isSaving;

  const createCode = () => {
    const code = onCreateCode();
    setBackup(code);
    setWroteDown(false);
    setAnswers(['', '']);
  };

  return (
    <div style={{ ...styles.storageDestinationCard, flexDirection: 'column', alignItems: 'stretch', cursor: 'default' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
        <div style={{ ...styles.cardIconBox, background: 'rgba(16, 185, 129, 0.12)' }}>
          <Database size={22} style={{ color: '#10b981' }} />
        </div>
        <div style={{ flex: 1, textAlign: 'left' }}>
          <div style={{ fontWeight: '800', fontSize: '0.95rem', color: 'hsl(var(--color-text-primary))' }}>
            Save to CredentialsStorage Smart Contract (Gnosis Chain)
          </div>
          <div style={{ fontSize: '0.76rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem' }}>
            {viewMode === 'basic'
              ? 'Saves your encrypted key on-chain in the Gnosis Chain CredentialsStorage contract, protected by a recovery code'
              : <>Executes <code>setKey(keyData, "{CHAIN_ENC_TYPE}", "{keyType}")</code> on Gnosis Chain</>}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.35rem', flexWrap: 'wrap' }}>
            <span className="badge badge-success" style={{ fontSize: '0.68rem', backgroundColor: 'rgba(16, 185, 129, 0.12)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
              Contract: CredentialsStorage
            </span>
            {contractAddress && (
              <>
                <code style={{ fontSize: '0.72rem', color: '#10b981' }}>
                  {contractAddress.slice(0, 10)}...{contractAddress.slice(-6)}
                </code>
                {hasExplorer && (
                  <span style={{ fontSize: '0.72rem', fontWeight: '700', textDecoration: 'underline' }}>
                    <ExplorerLink chainId={chainId} address={contractAddress}>Gnosisscan</ExplorerLink>
                  </span>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {!configured ? (
        <div style={{ marginTop: '0.75rem' }}>
          <ContractNotConfigured name="CredentialsStorage" chainId={chainId} />
        </div>
      ) : (
        <div style={{ marginTop: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {viewMode === 'advanced' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label style={{ fontSize: '0.7rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-muted))' }}>
                  {chainName} CredentialsStorage Contract Address
                </label>
                <span style={{ fontSize: '0.7rem', fontWeight: '700', color: '#10b981' }}>
                  {hasExplorer
                    ? <ExplorerLink chainId={chainId} address={contractAddress}>View on Explorer</ExplorerLink>
                    : 'From the server configuration'}
                </span>
              </div>
              <div style={{ ...styles.contractInput, wordBreak: 'break-all' }} className="mono-display" title="From the server configuration">
                {contractAddress}
              </div>
            </>
          )}
          {/* Gas Verification Status Box */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0.65rem 0.85rem',
            borderRadius: '10px',
            backgroundColor: hasNoGas ? 'rgba(239, 68, 68, 0.08)' : 'rgba(16, 185, 129, 0.08)',
            border: `1px solid ${hasNoGas ? 'rgba(239, 68, 68, 0.25)' : 'rgba(16, 185, 129, 0.25)'}`,
            fontSize: '0.78rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              {isCheckingGas ? (
                <RefreshCw size={14} className="animate-spin" style={{ color: 'hsl(var(--color-text-muted))' }} />
              ) : hasNoGas ? (
                <AlertCircle size={15} style={{ color: '#ef4444' }} />
              ) : (
                <CheckCircle2 size={15} style={{ color: '#10b981' }} />
              )}
              <div>
                <span style={{ color: 'hsl(var(--color-text-secondary))' }}>
                  Saldo de Gas ({chainName}):{' '}
                </span>
                <strong style={{ color: hasNoGas ? '#ef4444' : '#10b981' }} className="mono-display">
                  {isCheckingGas ? 'Comprovant saldo...' : `${formattedGas} xDAI`}
                </strong>
                {gasCheckError && !isCheckingGas && (
                  <span style={{ display: 'block', fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))' }}>
                    No s'ha pogut comprovar el saldo: {gasCheckError}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onRefresh}
              disabled={isCheckingGas}
              style={{
                background: 'none',
                border: 'none',
                color: 'hsl(var(--color-text-secondary))',
                cursor: isCheckingGas ? 'default' : 'pointer',
                padding: '0.2rem',
                display: 'flex',
                alignItems: 'center'
              }}
              title="Torna a comprovar el saldo de gas a la xarxa"
            >
              <RefreshCw size={13} className={isCheckingGas ? 'animate-spin' : ''} />
            </button>
          </div>

          {/* Warning Box if hasNoGas */}
          {hasNoGas && !isCheckingGas && (
            <div style={{
              padding: '0.65rem 0.85rem',
              borderRadius: '8px',
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.3)',
              color: '#ef4444',
              fontSize: '0.74rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.25rem'
            }}>
              <strong style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <AlertCircle size={13} />
                Transacció bloquejada: No hi ha gas disponible a la wallet
              </strong>
              <span>
                El teu saldo és de <strong>{formattedGas} xDAI</strong>. Per poder registrar la teva clau xifrada al Smart Contract necessites tenir xDAI a la teva wallet per pagar les comissions de la xarxa ({chainName}).
              </span>
              {canRequestGas && (
                <div style={{ marginTop: '0.35rem' }}>
                  <button type="button" onClick={onRequestGas} style={styles.dangerSmallBtn}>
                    <Fuel size={12} />
                    <span>Sol·licitar gas xDAI</span>
                  </button>
                </div>
              )}
            </div>
          )}
          {(hasNoGas || canSwitchChain) && onSwitchChain && (
            <div style={{ marginTop: '0.1rem' }}>
              <button type="button" onClick={onSwitchChain} style={styles.dangerSmallBtn}>
                <span>🦊 Canviar o afegir Gnosis Chain a MetaMask</span>
              </button>
            </div>
          )}

          {/* D7: red warning, recovery code shown once, two groups re-typed */}
          <div style={styles.redWarning}>
            <strong style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: '#ef4444' }}>
              <AlertTriangle size={14} /> Public and permanent
            </strong>
            <span>
              The encrypted key is written to a public blockchain. Anyone can copy the ciphertext, forever; only the
              recovery code protects it. Deleting it later clears the current record but does not remove it from the
              chain's history.
            </span>
            <label style={styles.checkRow}>
              <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
              <span>I understand: public, permanent, protected only by the recovery code.</span>
            </label>
          </div>

          {blockedReason && (
            <div style={{ fontSize: '0.74rem', color: '#d97706', fontWeight: '600' }}>{blockedReason}.</div>
          )}

          {!backup ? (
            <button
              type="button"
              onClick={createCode}
              disabled={Boolean(blockedReason) || !acknowledged}
              style={{ ...styles.secondaryActionBtn, justifyContent: 'center', opacity: blockedReason || !acknowledged ? 0.55 : 1 }}
            >
              <Fingerprint size={14} />
              <span>Create recovery code</span>
            </button>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <span style={{ fontSize: '0.7rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-muted))' }}>
                Your recovery code (shown once)
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <div style={{ ...styles.valDisplay, flex: 1, fontWeight: '700', letterSpacing: '0.04em' }} className="mono-display">{backup.code}</div>
                <button
                  type="button"
                  onClick={() => { navigator.clipboard?.writeText(backup.code); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
                  style={styles.copyBtn}
                  title="Copy recovery code"
                >
                  {copied ? <Check size={14} style={{ color: '#10b981' }} /> : <Copy size={14} />}
                </button>
                <button
                  type="button"
                  onClick={() => printRecoveryCode(backup.code)}
                  style={styles.copyBtn}
                  title="Print recovery code"
                >
                  <Printer size={14} />
                </button>
              </div>
              <span style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-secondary))' }}>
                Write it down or keep it in a password manager. Without it the backup cannot be opened; this app cannot show it again.
              </span>
              <label style={styles.checkRow}>
                <input type="checkbox" checked={wroteDown} onChange={(e) => setWroteDown(e.target.checked)} />
                <span>I wrote it down.</span>
              </label>
              {wroteDown && (
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {backup.indices.map((idx, k) => (
                    <label key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', fontSize: '0.7rem', fontWeight: '700', color: 'hsl(var(--color-text-muted))' }}>
                      Re-type group {idx + 1}
                      <input
                        type="text"
                        value={answers[k]}
                        onChange={(e) => setAnswers((prev) => prev.map((a, j) => (j === k ? e.target.value : a)))}
                        maxLength={6}
                        autoComplete="off"
                        spellCheck={false}
                        style={{ ...styles.contractInput, width: '7rem' }}
                        className="mono-display"
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            data-action="chain-save"
            disabled={!ready}
            onClick={() => onSave({ indices: backup.indices, answers, acknowledged })}
            style={{
              ...styles.saveEncryptedBtn,
              ...(hasNoGas ? {
                backgroundColor: 'rgba(239, 68, 68, 0.12)',
                borderColor: 'rgba(239, 68, 68, 0.3)',
                color: '#ef4444',
                cursor: 'not-allowed',
                opacity: 0.8
              } : !ready ? { opacity: 0.55, cursor: 'not-allowed' } : {})
            }}
          >
            {isSaving ? (
              <RefreshCw size={15} className="animate-spin" />
            ) : hasNoGas ? (
              <AlertCircle size={15} />
            ) : (
              <Database size={15} />
            )}
            <span>
              {isSaving
                ? 'Guardant al Smart Contract...'
                : isCheckingGas
                ? 'Verificant gas...'
                : hasNoGas
                ? `Bloquejat: Sense Gas (${formattedGas} xDAI)`
                : viewMode === 'basic'
                ? `Save to ${chainName} Smart Contract`
                : `Send setKey() Transaction to ${chainName} (${(contractAddress || '').slice(0, 8)}...)`}
            </span>
          </button>
          <span style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))' }}>
            Owner (msg.sender): <span className="mono-display">{owner || 'Wallet not connected'}</span>. A confirmation window shows the transaction before anything is sent.
          </span>
        </div>
      )}
    </div>
  );
}

export default function KeysView({ setCurrentView }) {
  const app = useApp();
  const vaultSlice = app.slices?.vault ?? {};
  const vault = Object.fromEntries(VAULT_NAMES.map((name) => [name, app[name] ?? vaultSlice[name]]));
  const chainSlice = app.slices?.chain ?? {};
  const storage = chainSlice.storage ?? {};
  const config = app.slices?.config ?? {};
  const session = app.slices?.session ?? {};

  // Gnosis Chain CredentialsStorage: chain and address from /signerapp/api/config only (D8).
  const chainId = Number(config.defaultChainId ?? chainSlice.chainId ?? 100);
  const activeChainName = config.chains?.[chainId]?.name || 'Gnosis Chain';
  // His "Gnosisscan" / "View on Explorer" links only when /signerapp/api/config names an explorer (I10)
  const hasExplorer = Boolean(config.chains?.[chainId]?.explorer);
  const contractAddress = storage.storageAddress ?? chainSlice.contracts?.credentialsStorage ?? null;
  const storageConfigured = Boolean(contractAddress);
  const owner = vault.chainBackupOwner?.() ?? null;
  const hasExtension = Boolean(session.extensionAddress) && typeof app.switchToGnosis === 'function';
  const extensionOnWrongChain = hasExtension && app.chainId != null && Number(app.chainId) !== chainId;
  const canRequestGas = Boolean(app.gasRequestAvailable || app.gasRequestMailto);

  // The loaded certificate (Certificate page): the chain backup and the browser vault are bound to it.
  const certPem = app.certPem ?? app.x509Cert?.content ?? null;
  const certJwk = app.x509Cert?.publicKeyJwk ?? null;
  const keyMatchesCert = Boolean(vault.gaiaPublicJwk && certJwk && samePublicKey(vault.gaiaPublicJwk, certJwk));
  const hasKey = Boolean(vault.hasGaiaKey && vault.gaiaKeyPem);
  // setPem stores did:web:<domain> (D9): the DID domain chosen on the Certificate page, only when the
  // certificate names it (never a legacy set DID did:web:<domain>:credentials:<n>).
  const pemDid = useMemo(() => {
    const domain = typeof app.domain === 'string' ? app.domain.trim().toLowerCase() : '';
    if (!certPem || !domain) return null;
    try {
      return parseLeafCertificate(certPem).dnsNames.includes(domain) ? `did:web:${domain}` : null;
    } catch {
      return null;
    }
  }, [certPem, app.domain]);

  // Real-time gas balance verification state (through /signerapp/api/rpc)
  const [gasState, setGasState] = useState({ owner: null, balance: null });
  const [isCheckingGas, setIsCheckingGas] = useState(false);
  const [gasCheckError, setGasCheckError] = useState('');
  const gasBalance = gasState.owner === owner ? gasState.balance : null;

  const minGasThreshold = useMemo(() => parseEther('0.0001'), []);
  const hasNoGas = useMemo(() => {
    if (gasBalance === null) return false;
    return gasBalance < minGasThreshold;
  }, [gasBalance, minGasThreshold]);

  const formattedGas = useMemo(() => {
    if (gasBalance === null) return '...';
    return parseFloat(formatEther(gasBalance)).toFixed(5);
  }, [gasBalance]);

  const verifyGasBalance = useCallback(async () => {
    if (!owner) {
      setGasState({ owner: null, balance: 0n });
      return 0n;
    }
    setIsCheckingGas(true);
    setGasCheckError('');
    try {
      const bal = BigInt(await rpc(chainId, 'eth_getBalance', [owner, 'latest']));
      setGasState({ owner, balance: bal });
      return bal;
    } catch (err) {
      setGasCheckError(errorText(err));
      setGasState({ owner, balance: null });
      return null;
    } finally {
      setIsCheckingGas(false);
    }
  }, [owner, chainId]);

  // The page's "no gas" banner (K14) uses the balance the chain slice already read.
  const pageNoGas = useMemo(() => {
    if (!storageConfigured || !owner) return false;
    const isChild = session.softWallet?.address && session.softWallet.address.toLowerCase() === owner.toLowerCase();
    const bal = isChild ? app.childXDaiBalance : app.xDaiBalance;
    if (bal === null || bal === undefined) return false;
    try {
      return parseEther(String(bal)) < minGasThreshold;
    } catch {
      return false;
    }
  }, [storageConfigured, owner, session.softWallet, app.childXDaiBalance, app.xDaiBalance, minGasThreshold]);

  // View Mode: 'basic' | 'advanced'
  const [viewMode, setViewMode] = useState('basic');

  // Algorithm selector for random generation ('secp256r1' | 'secp384r1')
  const [selectedAlgo, setSelectedAlgo] = useState(() => (vault.gaiaPublicJwk?.crv === 'P-384' ? 'secp384r1' : 'secp256r1'));

  const [showBasicKeys, setShowBasicKeys] = useState(false);
  const [showAesKey, setShowAesKey] = useState(false); // Hidden by default
  const [pubKeyFormat, setPubKeyFormat] = useState('pem'); // 'pem' | 'json'
  const [privKeyFormat, setPrivKeyFormat] = useState('pem'); // 'pem' | 'json'
  const [copiedKey, setCopiedKey] = useState('');
  const [isArchInfoOpen, setIsArchInfoOpen] = useState(false);

  // Save & Delete Encrypted Key Modal / Menu State
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isContractCodeModalOpen, setIsContractCodeModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isRecoverModalOpen, setIsRecoverModalOpen] = useState(false);
  const [isGasModalOpen, setIsGasModalOpen] = useState(false);
  const [importInputText, setImportInputText] = useState('');
  const [importModalError, setImportModalError] = useState('');

  const [isSavingOnChain, setIsSavingOnChain] = useState(false);
  const [isRecoveringOnChain, setIsRecoveringOnChain] = useState(false);
  const [isDeletingOnChain, setIsDeletingOnChain] = useState(false);
  const [recoverCode, setRecoverCode] = useState('');

  // Save to hard drive / keep in this browser (passphrase forms inside his save modal)
  const [saveTarget, setSaveTarget] = useState(null); // null | 'disk' | 'browser'
  const [filePass, setFilePass] = useState('');
  const [filePass2, setFilePass2] = useState('');
  const [isSavingFile, setIsSavingFile] = useState(false);
  const [isStoringBrowser, setIsStoringBrowser] = useState(false);
  // Thumbprint of the key a backup (Save Encrypted, setKey, browser store) succeeded for in this session
  const [backedUpThumbprint, setBackedUpThumbprint] = useState(null);

  // Load from hard drive: the file chosen, then its passphrase
  const [diskFile, setDiskFile] = useState(null); // { name, text }
  const [diskPass, setDiskPass] = useState('');
  const [isOpeningDisk, setIsOpeningDisk] = useState(false);

  // Keys kept in this browser (D5): unlock form
  const [unlockEntry, setUnlockEntry] = useState(null); // { id, passphrase }

  // The private key, shown after the typed confirmation (D10): component memory only, 30 s
  const [revealOpen, setRevealOpen] = useState(false);
  const [revealTyped, setRevealTyped] = useState('');
  const [revealed, setRevealed] = useState(null); // { tp, pem, jwkJson }
  const [revealSeconds, setRevealSeconds] = useState(REVEAL_SECONDS);
  const shownReveal = revealed && revealed.tp === vault.jwkThumbprint ? revealed : null;

  // The CredentialsStorage record of the owner (status only; read through the relay)
  const [chainRecord, setChainRecord] = useState(null);
  const [recordGeneration, setRecordGeneration] = useState(0);
  const [recordDetail, setRecordDetail] = useState(null); // his "Stored Record in userKeys[...]" (keyData preview)
  const [storedCert, setStoredCert] = useState(null); // getPem result for the "Load it?" suggestion (D9)
  const [isPublishingPem, setIsPublishingPem] = useState(false);

  const [statusBanner, setStatusBanner] = useState(null); // { text, tx? }
  const [errorBanner, setErrorBanner] = useState('');

  const readChainBackup = vault.readChainBackup;
  useEffect(() => {
    if (!owner || !storageConfigured || typeof readChainBackup !== 'function') return undefined;
    let live = true;
    readChainBackup({ owner }).then(
      (r) => { if (live) setChainRecord({ ...r, owner }); },
      (err) => { if (live) setChainRecord({ owner, status: 'error', error: errorText(err) }); }
    );
    return () => { live = false; };
  }, [owner, storageConfigured, readChainBackup, recordGeneration]);
  const lastContractRecord = chainRecord && owner && chainRecord.owner === owner ? chainRecord : null;

  // The revealed key hides itself after REVEAL_SECONDS (D10); hiding or unmounting stops the timers.
  useEffect(() => {
    if (!revealed) return undefined;
    const interval = setInterval(() => setRevealSeconds((sec) => Math.max(0, sec - 1)), 1000);
    const timeout = setTimeout(() => {
      setRevealed(null);
      setRevealTyped('');
      setRevealOpen(false);
    }, REVEAL_SECONDS * 1000);
    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [revealed]);

  // A generated or imported key is wiped when another replaces it or on Lock (vault slice): without a
  // backup made in this session it is lost for good, and so is a certificate issued for it.
  const keyAtRisk = hasKey && (vault.keySource === 'generated' || vault.keySource === 'imported')
    && backedUpThumbprint !== vault.jwkThumbprint;
  const confirmKeyLoss = (action) => {
    if (!hasKey) return true;
    if (keyAtRisk) {
      return window.confirm(`${action} The current ${vault.keySource === 'generated' ? 'generated' : 'imported'} key has no backup saved in this session (Save Encrypted to hard drive, the CredentialsStorage contract or this browser). It will be lost for good, and so will any certificate issued for its public key. Continue without a backup?`);
    }
    if (keyMatchesCert) {
      return window.confirm(`${action} The key in this tab belongs to your certificate. Make sure you have a backup. Continue?`);
    }
    return true;
  };

  const hideReveal = () => {
    setRevealed(null);
    setRevealTyped('');
    setRevealOpen(false);
  };

  const activeKeyType = useMemo(() => keyTypeOfJwk(vault.gaiaPublicJwk) ?? selectedAlgo, [vault.gaiaPublicJwk, selectedAlgo]);

  const publicKeyJsonString = useMemo(() => {
    if (!vault.gaiaPublicJwk) return '';
    return JSON.stringify(vault.gaiaPublicJwk || {}, null, 2);
  }, [vault.gaiaPublicJwk]);

  const showTempBanner = (msg, tx = null) => {
    setErrorBanner('');
    setStatusBanner({ text: msg, tx });
    setTimeout(() => setStatusBanner(null), tx ? 15000 : 5500);
  };

  const showTempError = (msg) => {
    setStatusBanner(null);
    setErrorBanner(msg);
    setTimeout(() => setErrorBanner(''), 8000);
  };

  const copyToClipboard = (text, keyName) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(keyName);
    setTimeout(() => setCopiedKey(''), 2000);
  };

  const downloadFile = (content, filename) => {
    const element = document.createElement("a");
    const file = new Blob([content], { type: 'text/plain' });
    element.href = URL.createObjectURL(file);
    element.download = filename;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    setTimeout(() => URL.revokeObjectURL(element.href), 1000);
  };

  // Closing a modal forgets what was typed in it: a pasted private key, the passphrases (D10)
  const closeSaveModal = () => {
    setIsSaveModalOpen(false);
    setFilePass('');
    setFilePass2('');
  };
  const closeImportModal = () => {
    setIsImportModalOpen(false);
    setImportInputText('');
    setImportModalError('');
  };

  const openSaveModal = () => {
    setSaveTarget(null);
    setIsSaveModalOpen(true);
    if (storageConfigured) verifyGasBalance();
  };

  const handleSelectAlgo = (targetAlgo) => {
    // Choosing a curve only chooses what "Generate" and "Enter Key Manually" use: nothing is
    // derived, recovered or signed on a click here (I1, I3).
    setSelectedAlgo(targetAlgo);
  };

  // 1. Generate a brand-new random keypair for the chosen algorithm (WebCrypto, in the vault slice)
  const handleGenerateRandomKeypair = async () => {
    if (!confirmKeyLoss('Generating a new key replaces the key in this tab.')) return;
    try {
      await vault.generateGaiaKey(selectedAlgo === 'secp384r1' ? 'ES384' : 'ES256');
      hideReveal();
      showTempBanner(
        `New random ${selectedAlgo} (${selectedAlgo === 'secp384r1' ? 'NIST P-384 / ES384' : 'NIST P-256 / ES256'}) keypair generated! It signs Gaia-X credentials once a certificate is issued for its public key.`
      );
    } catch (err) {
      showTempError(errorText(err) || 'Error generating random keypair.');
    }
  };

  // 2A. Save Encrypted Key to Hard Drive (.vault.json, v2 envelope under a passphrase, D6)
  const handleSaveEncryptedToDisk = async (e) => {
    e.preventDefault();
    if (!hasKey) return;
    if (filePass !== filePass2) {
      showTempError('The two passphrases are different.');
      return;
    }
    setIsSavingFile(true);
    try {
      const { fileName, text } = await vault.exportVault(filePass, { certPem: certPem || undefined });
      downloadFile(text, fileName);
      setBackedUpThumbprint(vault.jwkThumbprint);
      setIsSaveModalOpen(false);
      setFilePass('');
      setFilePass2('');
      showTempBanner(
        `Encrypted ${activeKeyType} private key saved to hard drive (${fileName}): AES-256-GCM under your passphrase (scrypt N=2^17).`
      );
    } catch (err) {
      showTempError(errorText(err) || 'Error encrypting key for disk storage.');
    } finally {
      setIsSavingFile(false);
    }
  };

  // 2B. Save Encrypted Key to Gnosis Chain CredentialsStorage Smart Contract (recovery code, D7)
  const handleSaveEncryptedToSmartContract = async ({ indices, answers, acknowledged }) => {
    if (!hasKey) return;
    setIsSavingOnChain(true);
    try {
      // 1. Verify gas balance: if no gas, do NOT proceed!
      const currentGas = await verifyGasBalance();
      if (currentGas !== null && currentGas < minGasThreshold) {
        const currentFormatted = parseFloat(formatEther(currentGas)).toFixed(5);
        throw new Error(`Sense gas suficient a ${activeChainName} (${currentFormatted} xDAI). Cal disposar de gas (xDAI) a la teva wallet (${owner ? short(owner) : 'connectada'}) per pagar les comissions de la xarxa abans d'executar aquesta transacció.`);
      }
      const { hash } = await vault.saveKeyToChain({ certPem, confirmation: { indices, answers }, acknowledged });
      setBackedUpThumbprint(vault.jwkThumbprint);
      setIsSaveModalOpen(false);
      setRecordGeneration((g) => g + 1);
      showTempBanner(`Key stored on ${activeChainName} CredentialsStorage Smart Contract! Tx: ${hash.slice(0, 12)}...`, hash);
    } catch (err) {
      showTempError(errorText(err) || 'Error saving key to Smart Contract.');
    } finally {
      setIsSavingOnChain(false);
    }
  };

  // 2C. Keep the key in this browser (IndexedDB, wrapped under a passphrase or a passkey, D5)
  const handleStoreInBrowser = async ({ passkey, device }) => {
    setIsStoringBrowser(true);
    try {
      if (device) await vault.storeDeviceKey({ certPem });
      else await vault.storeInVault(passkey ? { certPem, passkey: true } : { certPem, passphrase: filePass });
      setBackedUpThumbprint(vault.jwkThumbprint);
      setIsSaveModalOpen(false);
      setFilePass('');
      setFilePass2('');
      showTempBanner(device
        ? 'Key kept on this device as a non-extractable key (dedicated signer origin).'
        : `Key kept in this browser, encrypted under your ${passkey ? 'passkey' : 'passphrase'}. Unlock it here in a later session.`);
    } catch (err) {
      showTempError(errorText(err));
    } finally {
      setIsStoringBrowser(false);
    }
  };

  // A certificate stored on the contract with setPem (public data): offered, never signed with (D9)
  const checkStoredCertificate = async () => {
    if (!owner || typeof storage.getPem !== 'function') return;
    try {
      const r = await storage.getPem(owner);
      setStoredCert({ owner, ...r, fits: storedCertificateFits(r) });
    } catch (err) {
      setStoredCert({ owner, error: errorText(err) });
    }
  };

  const loadStoredCertificate = () => {
    try {
      const domain = storedCert.did.replace(/^did:web:/, '');
      if (certPem && !window.confirm(`A certificate is already loaded. Loading the stored one (${storedCert.did}) replaces it; if the DID changes, the signed credentials of the current DID are dropped. Continue?`)) return;
      // The DID loaded is the one just checked and shown (storedCertificateFits), not the default name
      app.handleCertUpload(`${domain}-fullchain.pem`, storedCert.pemData, { domain });
      setStoredCert(null);
      showTempBanner(`Certificate of ${storedCert.did} loaded from CredentialsStorage. Nothing was signed.`);
    } catch (err) {
      showTempError(errorText(err));
    }
  };

  const handlePublishPem = async () => {
    setIsPublishingPem(true);
    try {
      if (!pemDid) throw new Error('The DID domain is not one of the certificate\'s names.');
      const { hash } = await storage.setPem(certPem, pemDid);
      showTempBanner(`Certificate chain and ${pemDid} stored with setPem on ${activeChainName}. Tx: ${hash.slice(0, 12)}...`, hash);
    } catch (err) {
      showTempError(errorText(err));
    } finally {
      setIsPublishingPem(false);
    }
  };

  // 3A. Recover Private Key from Gnosis Chain CredentialsStorage Smart Contract (getKey(address owner))
  const handleRecoverFromSmartContract = () => {
    setRecoverCode('');
    setStoredCert(null);
    setIsRecoverModalOpen(true);
    setRecordGeneration((g) => g + 1);
    if (!certPem && storageConfigured) checkStoredCertificate();
  };

  const executeRecoverFromSmartContract = async (e) => {
    e.preventDefault();
    setIsRecoveringOnChain(true);
    try {
      if (!confirmKeyLoss('Recovering a key replaces the key in this tab.')) return;
      const recovered = await vault.recoverKeyFromChain(recoverCode, { certPem });
      const label = keyTypeOfJwk(recovered?.publicJwk) ?? activeKeyType;
      if (label !== 'rsa') setSelectedAlgo(label);
      hideReveal();
      setRecoverCode('');
      setIsRecoverModalOpen(false);
      showTempBanner(
        `Recovered & decrypted ${label} keypair from CredentialsStorage Smart Contract (encType: ${CHAIN_ENC_TYPE})!`
      );
    } catch (err) {
      showTempError(errorText(err) || 'Could not recover private key from Smart Contract.');
    } finally {
      setIsRecoveringOnChain(false);
    }
  };

  // 3B. Open Confirmation Modal to Delete Key from Smart Contract
  const handleDeleteKeyFromSmartContract = () => {
    setIsDeleteModalOpen(true);
    if (storageConfigured) verifyGasBalance();
  };

  // Execute setKey("", "", "") after user confirms understanding the critical danger
  const executeDeleteKeyFromSmartContract = async () => {
    setIsDeletingOnChain(true);
    try {
      const { hash } = await vault.deleteKeyFromChain();
      setRecordGeneration((g) => g + 1);
      setRecordDetail(null);
      setIsDeleteModalOpen(false);
      showTempBanner(
        `Key record cleared on ${activeChainName} Smart Contract (Tx: ${hash.slice(0, 12)}...). Earlier transactions stay in the chain's history.`,
        hash
      );
    } catch (err) {
      showTempError(errorText(err) || 'Error deleting key from Smart Contract.');
    } finally {
      setIsDeletingOnChain(false);
    }
  };

  const openContractCodeModal = async () => {
    setIsContractCodeModalOpen(true);
    setRecordDetail(null);
    if (!owner || !storageConfigured || typeof storage.getKey !== 'function') return;
    try {
      const r = await storage.getKey(owner);
      setRecordDetail(r?.empty ? null : { owner, ...r });
    } catch {
      setRecordDetail(null);
    }
  };

  // 3C. Recover Encrypted Key from Hard Drive file (asks for its passphrase)
  const handleRecoverFromDiskFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const rawText = String(ev.target.result || '');
      if (isLegacyVaultFile(rawText)) {
        showTempError('Legacy file, cannot be opened here; treat the key as exposed.');
        return;
      }
      setDiskPass('');
      setDiskFile({ name: file.name, text: rawText });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const executeOpenDiskFile = async (e) => {
    e.preventDefault();
    setIsOpeningDisk(true);
    try {
      if (!confirmKeyLoss('Opening this file replaces the key in this tab.')) return;
      const recovered = await vault.importVault(diskFile.text, diskPass);
      const label = keyTypeOfJwk(recovered?.publicJwk) ?? activeKeyType;
      if (label !== 'rsa') setSelectedAlgo(label);
      hideReveal();
      setDiskFile(null);
      setDiskPass('');
      showTempBanner(
        `Recovered & decrypted ${label} keypair from hard drive (${diskFile.name})!`
      );
    } catch (err) {
      showTempError(errorText(err) || 'Failed to decrypt key file.');
    } finally {
      setIsOpeningDisk(false);
    }
  };

  // Keys kept in this browser for the loaded certificate (D5)
  const browserEntries = certPem && typeof vault.entriesFor === 'function' ? vault.entriesFor(certPem) : [];

  const handleUnlockEntry = async (entry, passphrase) => {
    try {
      if (!confirmKeyLoss('Unlocking this copy replaces the key in this tab.')) return;
      await vault.unlockFromVault(entry.id, entry.protection === 'passkey' ? {} : { passphrase });
      hideReveal();
      setUnlockEntry(null);
      showTempBanner(`Key unlocked from this browser (${entry.protection === 'passkey' ? 'passkey' : 'passphrase'}).`);
    } catch (err) {
      showTempError(errorText(err));
    }
  };

  const handleRemoveEntry = async (entry) => {
    if (!window.confirm('Remove this encrypted copy from this browser? Other backups are not affected.')) return;
    try {
      await vault.removeFromVault(entry.id);
      showTempBanner('Encrypted copy removed from this browser.');
    } catch (err) {
      showTempError(errorText(err));
    }
  };

  const handleLock = () => {
    if (!confirmKeyLoss('Locking wipes the key from this tab.')) return;
    hideReveal();
    vault.clearKey();
    showTempBanner('Key locked: it is no longer held in this tab.');
  };

  // The key loaded on the Certificate page (SigningKeyCard) can be used here to back it up
  const certPageKey = !hasKey && app.activeSigningKey?.source === 'tab' && typeof app.getCertificateSigner === 'function' && typeof vault.loadSigner === 'function';
  const handleUseCertPageKey = async () => {
    try {
      await vault.loadSigner(app.getCertificateSigner(), { source: 'loaded' });
      showTempBanner('The key loaded on the Certificate page is now shown here: you can save an encrypted backup of it.');
    } catch (err) {
      showTempError(errorText(err));
    }
  };

  // Reveal (D10): exact typed confirmation, checked again by the vault's revealKey; 30 s
  const handleReveal = async () => {
    try {
      const pem = await vault.revealKey(revealTyped);
      let jwkJson = '';
      try {
        jwkJson = await privateJwkJson(pem, vault.gaiaPublicJwk);
      } catch {
        jwkJson = '';
      }
      setRevealSeconds(REVEAL_SECONDS);
      setRevealed({ tp: vault.jwkThumbprint, pem, jwkJson });
      setRevealTyped('');
    } catch (err) {
      showTempError(errorText(err));
    }
  };

  const revealedText = (format) => (shownReveal ? (format === 'json' ? shownReveal.jwkJson : shownReveal.pem) : '');

  const privateKeyPanelProps = (copyKey) => ({
    keyType: activeKeyType,
    format: privKeyFormat,
    onFormat: setPrivKeyFormat,
    extractable: Boolean(vault.extractable && vault.revealConfirmation),
    confirmation: vault.revealConfirmation,
    typed: revealTyped,
    onTyped: setRevealTyped,
    confirmOpen: revealOpen,
    onToggleConfirm: () => setRevealOpen((o) => !o),
    revealed: shownReveal,
    secondsLeft: revealSeconds,
    onReveal: handleReveal,
    onHide: hideReveal,
    onDownload: () => downloadFile(revealedText(privKeyFormat), `${activeKeyType}_private_key.${privKeyFormat === 'json' ? 'json' : 'pem'}`),
    onCopy: () => copyToClipboard(revealedText(privKeyFormat), copyKey),
    copied: copiedKey === copyKey
  });

  // Live validation of the manually entered private key against selectedAlgo (P-256 vs P-384)
  const manualKeyValidation = useMemo(() => {
    const raw = importInputText.trim();
    if (!raw) return null;
    try {
      const { algo: detectedAlgo } = readPrivateKeyInput(raw);
      if (detectedAlgo === 'rsa') {
        return { valid: true, mismatch: false, detectedAlgo, message: 'Verified: Valid RSA private key (PS256).' };
      }
      const detectedCurveName = curveNameOf(detectedAlgo);
      const selectedCurveName = curveNameOf(selectedAlgo);

      if (detectedAlgo !== selectedAlgo) {
        return {
          valid: false,
          mismatch: true,
          detectedAlgo,
          message: `Curve mismatch: You selected ${selectedAlgo} (${selectedCurveName}), but the private key entered is ${detectedAlgo} (${detectedCurveName}).`
        };
      }
      return {
        valid: true,
        mismatch: false,
        detectedAlgo,
        message: `Verified: Valid ${detectedAlgo} (${detectedCurveName}) private key.`
      };
    } catch (err) {
      return {
        valid: false,
        mismatch: false,
        message: err.message || 'Invalid private key format.'
      };
    }
  }, [importInputText, selectedAlgo]);

  // Manual raw PEM / JWK / Hex private key entry
  const handleRawPrivateKeyImport = async (e) => {
    e.preventDefault();
    setImportModalError('');
    try {
      const { algo, input } = readPrivateKeyInput(importInputText);
      if (algo !== 'rsa' && algo !== selectedAlgo) throw new Error(`Curve mismatch: the key is ${algo}.`);
      if (!confirmKeyLoss('Importing another key replaces the key in this tab.')) return;
      await vault.importGaiaKey(input);
      hideReveal();
      setIsImportModalOpen(false);
      setImportInputText('');
      showTempBanner(`Manual ${algo} private key applied and public key derived!`);
    } catch (err) {
      setImportModalError(errorText(err) || 'Invalid private key format.');
    }
  };

  const handleManualKeyFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setImportInputText(String(ev.target.result || ''));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // A device-kept key (vault.storeDeviceKey) is a non-extractable CryptoKey of this browser, not an
  // AES-256-GCM envelope: the encryption claims say so whenever that option is offered.
  const deviceKeyNote = vault.deviceVaultAvailable
    ? ' Except a key kept on this device: that one is a non-extractable key of this browser, with no AES envelope.'
    : '';

  const sourceBadge = (advanced) => (SOURCE_BADGES[vault.keySource] ?? ['In This Tab', 'Held in this tab'])[advanced ? 1 : 0];
  const certBadge = certJwk && hasKey ? (
    <span style={{
      ...styles.badgeImported,
      ...(keyMatchesCert ? {} : { backgroundColor: 'rgba(245, 158, 11, 0.1)', color: '#d97706', borderColor: 'rgba(245, 158, 11, 0.3)' })
    }}>
      {keyMatchesCert ? 'Matches certificate' : 'Does not match the loaded certificate'}
    </span>
  ) : null;
  const passStrength = typeof vault.passphraseStrength === 'function' && filePass ? vault.passphraseStrength(filePass) : null;
  const passOk = Boolean(passStrength?.acceptable && filePass === filePass2);

  return (
    <div style={styles.container}>
      {/* Hidden file input shared by both Basic and Advanced modes */}
      <input
        type="file"
        id="recover-disk-key-input"
        accept=".json,.txt"
        onChange={handleRecoverFromDiskFile}
        style={{ display: 'none' }}
      />

      {/* Top Header, Mode Switcher & Recovery Actions */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
        <div style={styles.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
            <h1 style={styles.title}>Cryptographic Key Vault</h1>
            <div style={styles.modeToggleGroup}>
              <button type="button" onClick={() => setViewMode('basic')} style={viewMode === 'basic' ? styles.modeToggleBtnActive : styles.modeToggleBtn}>
                Basic
              </button>
              <button type="button" onClick={() => setViewMode('advanced')} style={viewMode === 'advanced' ? styles.modeToggleBtnActive : styles.modeToggleBtn}>
                Advanced
              </button>
            </div>
          </div>
          <p style={styles.subtitle}>
            {viewMode === 'basic'
              ? 'Generate your cryptographic key, save it encrypted to your Hard Drive or Gnosis Chain, or recover an existing key.'
              : <>Generate random <strong>secp256r1</strong> or <strong>secp384r1</strong> keys, encrypt them with a passphrase or a recovery code, and store or recover them from your Hard Drive or the <strong>Gnosis Chain CredentialsStorage Smart Contract</strong>.</>}
          </p>
        </div>

        {/* Top-Right Recovery Buttons (Full toolbar in Advanced mode) */}
        {viewMode === 'advanced' && (
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button
              onClick={handleRecoverFromSmartContract}
              disabled={isRecoveringOnChain || isDeletingOnChain}
              style={styles.recoverContractBtn}
              title="Calls getKey(owner) on the Gnosis Chain CredentialsStorage contract and decrypts it with your recovery code"
            >
              {isRecoveringOnChain ? <RefreshCw size={15} className="animate-spin" /> : <Database size={15} />}
              <span>Recover Key from Smart Contract</span>
            </button>

            <button
              onClick={handleDeleteKeyFromSmartContract}
              disabled={isDeletingOnChain || isRecoveringOnChain}
              style={styles.deleteContractBtn}
              title="Sends an on-chain transaction to setKey('', '', '') to empty your stored key record on the Smart Contract"
            >
              {isDeletingOnChain ? <RefreshCw size={15} className="animate-spin" /> : <Trash2 size={15} />}
              <span>Delete Key from Smart Contract</span>
            </button>

            <label
              htmlFor="recover-disk-key-input"
              style={styles.secondaryActionBtn}
              title="Load and decrypt an encrypted .vault.json key file from your hard drive"
            >
              <HardDrive size={15} />
              <span>Load Encrypted Key from Disk</span>
            </label>

            <button
              onClick={openContractCodeModal}
              style={styles.secondaryActionBtn}
              title="View CredentialsStorage.sol Smart Contract and its Gnosis Chain address"
            >
              <FileCode size={15} />
              <span>CredentialsStorage.sol (Gnosis)</span>
            </button>
          </div>
        )}
      </div>

      {statusBanner && (
        <div style={styles.toastBanner}>
          <CheckCircle2 size={16} style={{ color: '#10b981', flexShrink: 0 }} />
          <span>{statusBanner.text}</span>
          {statusBanner.tx && hasExplorer && (
            <span style={{ fontWeight: '700', whiteSpace: 'nowrap' }}>
              <ExplorerLink chainId={chainId} tx={statusBanner.tx}>View on Explorer</ExplorerLink>
            </span>
          )}
        </div>
      )}

      {errorBanner && (
        <div style={styles.errorBox}>
          <AlertCircle size={16} style={{ color: '#ef4444', flexShrink: 0 }} />
          <span>{errorBanner}</span>
        </div>
      )}

      {/* "No gas" banner (K14): the CredentialsStorage actions need xDAI for the network fee */}
      {pageNoGas && (
        <div style={{ ...styles.errorBox, justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Fuel size={16} style={{ flexShrink: 0 }} />
            No xDAI for gas on {activeChainName}: saving or deleting your key on the CredentialsStorage contract needs a small amount of xDAI in {short(owner)}.
          </span>
          {canRequestGas && (
            <button type="button" onClick={() => setIsGasModalOpen(true)} style={styles.dangerSmallBtn}>
              <Fuel size={12} />
              <span>Request xDAI gas</span>
            </button>
          )}
        </div>
      )}

      {lastContractRecord?.status === 'legacy' && <ChainRecordNotice record={lastContractRecord} />}

      {/* ================================================================= */}
      {/* INFORMATIONAL CARD: Shown only in Advanced Mode                   */}
      {/* ================================================================= */}
      {viewMode === 'advanced' && (
      <div className="glass-panel" style={{
        padding: '1.15rem 1.4rem',
        borderRadius: '16px',
        border: '1px solid var(--border-color)',
        backgroundColor: 'var(--bg-card-subtle)',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.85rem'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: 'rgba(99, 102, 241, 0.12)',
              color: '#6366f1',
              flexShrink: 0
            }}>
              <ShieldCheck size={18} />
            </div>
            <div>
              <h2 style={{ fontSize: '0.98rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                Key Sourcing & Cryptographic Storage Architecture
              </h2>
              <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', margin: '0.15rem 0 0' }}>
                Three ways to obtain or restore your private key. Every stored copy is encrypted with AES-256-GCM.{deviceKeyNote}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsArchInfoOpen(!isArchInfoOpen)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.4rem',
              padding: '0.35rem 0.75rem',
              borderRadius: '8px',
              border: '1px solid var(--border-color)',
              background: 'transparent',
              color: 'hsl(var(--color-text-muted))',
              fontSize: '0.75rem',
              fontWeight: '600',
              cursor: 'pointer'
            }}
          >
            <span>{isArchInfoOpen ? 'Hide Architecture Guide' : 'Show Architecture Guide'}</span>
            {isArchInfoOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>

        {isArchInfoOpen && (
          <>
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
              gap: '0.85rem'
            }}>
              {/* Source 1: Generated or imported in this browser */}
              <div style={{
                padding: '0.95rem 1rem',
                borderRadius: '12px',
                background: 'var(--bg-mono)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '6px',
                    background: 'rgba(59, 130, 246, 0.15)',
                    color: '#2563eb',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}>
                    <Sparkles size={13} />
                  </div>
                  <span style={{ fontWeight: '700', fontSize: '0.84rem', color: 'hsl(var(--color-text-primary))' }}>
                    1. Generated or Imported in this Browser
                  </span>
                </div>
                <p style={{ fontSize: '0.77rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.45', margin: 0 }}>
                  A <strong>random</strong> P-256 or P-384 key made by your browser (WebCrypto), or the certificate's key you import. It is never derived from a wallet signature, so <strong>back it up</strong>: there is no way to reproduce it.
                </p>
              </div>

              {/* Source 2: Smart Contract */}
              <div style={{
                padding: '0.95rem 1rem',
                borderRadius: '12px',
                background: 'var(--bg-mono)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '6px',
                    background: 'rgba(99, 102, 241, 0.15)',
                    color: '#6366f1',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}>
                    <Database size={13} />
                  </div>
                  <span style={{ fontWeight: '700', fontSize: '0.84rem', color: 'hsl(var(--color-text-primary))' }}>
                    2. Recovered from Smart Contract
                  </span>
                </div>
                <p style={{ fontSize: '0.77rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.45', margin: 0 }}>
                  Recovered from the on-chain <code>CredentialsStorage.sol</code> smart contract on Gnosis Chain with the <strong>recovery code</strong> shown when you saved it. The record is public and permanent: only the code protects it.
                </p>
              </div>

              {/* Source 3: Hard Drive Keystore */}
              <div style={{
                padding: '0.95rem 1rem',
                borderRadius: '12px',
                background: 'var(--bg-mono)',
                border: '1px solid var(--border-color)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '6px',
                    background: 'rgba(16, 185, 129, 0.15)',
                    color: '#10b981',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}>
                    <HardDrive size={13} />
                  </div>
                  <span style={{ fontWeight: '700', fontSize: '0.84rem', color: 'hsl(var(--color-text-primary))' }}>
                    3. Keystore File on Hard Drive
                  </span>
                </div>
                <p style={{ fontSize: '0.77rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.45', margin: 0 }}>
                  Saved locally to your hard drive as an encrypted keystore file (<code>.vault.json</code>) under a passphrase. You can safely keep it offline, store it in cold storage, and load it on any machine whenever needed.
                </p>
              </div>
            </div>

            {/* AES-256 Encryption Banner */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              padding: '0.7rem 0.95rem',
              borderRadius: '10px',
              backgroundColor: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.25)'
            }}>
              <Lock size={16} style={{ color: '#10b981', flexShrink: 0 }} />
              <div style={{ fontSize: '0.77rem', color: 'hsl(var(--color-text-primary))', lineHeight: '1.4' }}>
                <strong style={{ color: '#10b981' }}>AES-256 Encryption at Rest:</strong> before it is written to the smart contract, saved to your disk or kept in this browser, your private key is encrypted with <strong>AES-256-GCM</strong> under a key derived from your recovery code or passphrase (scrypt N=2^17) or from a passkey.{deviceKeyNote} The plain key leaves this tab only if you reveal, copy or download it after typing the confirmation.
              </div>
            </div>
          </>
        )}
      </div>
      )}

      {/* ================================================================= */}
      {/* BASIC MODE VIEW (Clean & Streamlined)                             */}
      {/* ================================================================= */}
      {viewMode === 'basic' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', width: '100%' }}>
          {/* Card 1: Active Signing Key */}
          {hasKey && (
            <div
              className="glass-panel"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '1.15rem',
                padding: '1.35rem 1.5rem',
                borderRadius: '16px',
                borderTop: activeKeyType === 'secp384r1' ? '4px solid #2563eb' : '4px solid #10b981'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                  <div style={{ ...styles.cardIconBox, background: activeKeyType === 'secp384r1' ? 'rgba(59, 130, 246, 0.12)' : 'rgba(16, 185, 129, 0.12)' }}>
                    <ShieldCheck size={22} style={{ color: activeKeyType === 'secp384r1' ? '#2563eb' : '#10b981' }} />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: '800', fontSize: '1.05rem', color: 'hsl(var(--color-text-primary))' }}>
                        {activeKeyType} ({curveNameOf(activeKeyType)})
                      </span>
                      <span style={styles.badgeImported}>{sourceBadge(false)}</span>
                      {certBadge}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !showBasicKeys;
                      setShowBasicKeys(next);
                      if (next) hideReveal();
                    }}
                    style={styles.secondaryActionBtn}
                  >
                    {showBasicKeys ? <EyeOff size={14} /> : <Eye size={14} />}
                    <span>{showBasicKeys ? 'Hide Keys' : 'View Keys'}</span>
                  </button>

                  <button type="button" onClick={handleLock} style={styles.secondaryActionBtn} title="Forget the key in this tab (also on the Certificate page)">
                    <Lock size={14} />
                    <span>Lock</span>
                  </button>

                  <button
                    type="button"
                    onClick={openSaveModal}
                    style={{ ...styles.saveEncryptedBtn, height: '38px', padding: '0 1rem', fontSize: '0.82rem' }}
                  >
                    <Lock size={14} />
                    <span>Save Encrypted</span>
                  </button>
                </div>
              </div>

              {/* Full Public Key (no truncation) */}
              <div
                className="mono-display"
                style={{
                  fontSize: '0.74rem',
                  color: 'hsl(var(--color-text-secondary))',
                  background: 'var(--bg-mono)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  padding: '0.55rem 0.85rem',
                  wordBreak: 'break-all',
                  lineHeight: '1.45',
                  width: '100%',
                  boxSizing: 'border-box'
                }}
              >
                <strong style={{ color: 'hsl(var(--color-text-muted))', marginRight: '0.45rem' }}>Public Key:</strong>
                {vault.gaiaKeyPem.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\s+/g, '')}
              </div>

              {showBasicKeys && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
                  {/* Public Key (PEM / JSON) */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <div style={styles.rowLabel}>
                      <span>{activeKeyType.toUpperCase()} Public Key ({pubKeyFormat === 'json' ? 'JSON / JWK' : 'PEM'})</span>
                      <div style={styles.btnGroup}>
                        <div style={styles.modeToggleGroup}>
                          <button
                            type="button"
                            onClick={() => setPubKeyFormat('pem')}
                            style={{
                              ...(pubKeyFormat === 'pem' ? styles.modeToggleBtnActive : styles.modeToggleBtn),
                              padding: '0.18rem 0.5rem',
                              fontSize: '0.68rem'
                            }}
                          >
                            PEM
                          </button>
                          <button
                            type="button"
                            onClick={() => setPubKeyFormat('json')}
                            style={{
                              ...(pubKeyFormat === 'json' ? styles.modeToggleBtnActive : styles.modeToggleBtn),
                              padding: '0.18rem 0.5rem',
                              fontSize: '0.68rem'
                            }}
                          >
                            JSON
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            downloadFile(
                              pubKeyFormat === 'json' ? publicKeyJsonString : vault.gaiaKeyPem,
                              `${activeKeyType}_public_key.${pubKeyFormat === 'json' ? 'json' : 'pem'}`
                            )
                          }
                          style={styles.iconActionBtn}
                          title={`Download Public Key (${pubKeyFormat.toUpperCase()})`}
                        >
                          <Download size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            copyToClipboard(
                              pubKeyFormat === 'json' ? publicKeyJsonString : vault.gaiaKeyPem,
                              'basic-full-pub'
                            )
                          }
                          style={styles.copyBtn}
                        >
                          {copiedKey === 'basic-full-pub' ? <Check size={13} style={{ color: '#10b981' }} /> : <Copy size={13} />}
                        </button>
                      </div>
                    </div>
                    <textarea
                      readOnly
                      value={pubKeyFormat === 'json' ? publicKeyJsonString : vault.gaiaKeyPem}
                      style={{ ...styles.textareaDisplay, height: '130px' }}
                      className="mono-display"
                    />
                  </div>

                  {/* Private Key (PEM PKCS#8 / JSON) — Hidden by default, typed confirmation (D10) */}
                  <PrivateKeyPanel
                    {...privateKeyPanelProps('basic-full-priv')}
                    height="130px"
                    iconSize={14}
                    wrapStyle={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Card 2: Structured 2-Column Actions (Restore vs Create/Import) */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
            gap: '1.25rem',
            width: '100%'
          }}>
            {/* Left Panel: Restore or Manage Stored Key */}
            <div className="glass-panel" style={{ padding: '1.25rem 1.4rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: '800', color: 'hsl(var(--color-text-primary))' }}>
                  Restore Stored Key
                </h3>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))' }}>
                  Decrypt a key previously saved on Gnosis Chain, on local disk or in this browser.
                </p>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.15rem' }}>
                <button
                  type="button"
                  onClick={handleRecoverFromSmartContract}
                  disabled={isRecoveringOnChain || isDeletingOnChain}
                  style={{ ...styles.recoverContractBtn, width: '100%', justifyContent: 'center' }}
                >
                  {isRecoveringOnChain ? <RefreshCw size={15} className="animate-spin" /> : <Database size={15} />}
                  <span>Recover from Smart Contract</span>
                </button>

                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <label
                    htmlFor="recover-disk-key-input"
                    style={{ ...styles.secondaryActionBtn, flex: 1, justifyContent: 'center' }}
                  >
                    <HardDrive size={15} />
                    <span>Load from Hard Drive</span>
                  </label>

                  <button
                    type="button"
                    onClick={handleDeleteKeyFromSmartContract}
                    disabled={isDeletingOnChain || isRecoveringOnChain}
                    style={{ ...styles.deleteContractBtn, flex: 1, justifyContent: 'center' }}
                    title="Clears your encrypted key record on the Gnosis Chain Smart Contract (its history stays on the chain)"
                  >
                    {isDeletingOnChain ? <RefreshCw size={15} className="animate-spin" /> : <Trash2 size={15} />}
                    <span>Delete On-Chain</span>
                  </button>
                </div>

                {/* Kept in this browser (D5): only this certificate's entries are offered */}
                {browserEntries.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', borderTop: '1px solid var(--border-color)', paddingTop: '0.6rem' }}>
                    <span style={{ fontSize: '0.7rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-muted))' }}>
                      Kept in this browser
                    </span>
                    {browserEntries.map((entry) => (
                      <div key={entry.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.75rem' }}>
                        <span style={{ flex: 1 }}>
                          {entry.alg} · {entry.protection === 'passkey' ? 'passkey' : entry.mode === 'device' ? 'this device' : 'passphrase'} · {String(entry.createdAt || '').slice(0, 10)}
                        </span>
                        {unlockEntry?.id === entry.id ? (
                          <form
                            onSubmit={(e) => { e.preventDefault(); handleUnlockEntry(entry, unlockEntry.passphrase); }}
                            style={{ display: 'flex', gap: '0.35rem' }}
                          >
                            <input
                              type="password"
                              value={unlockEntry.passphrase}
                              onChange={(e) => setUnlockEntry({ id: entry.id, passphrase: e.target.value })}
                              placeholder="Passphrase"
                              autoComplete="current-password"
                              style={{ ...styles.contractInput, padding: '0.3rem 0.5rem', width: '10rem' }}
                            />
                            <button type="submit" style={styles.smallCardBtn}><Unlock size={12} /><span>Unlock</span></button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => (entry.protection === 'passkey' || entry.mode === 'device' ? handleUnlockEntry(entry) : setUnlockEntry({ id: entry.id, passphrase: '' }))}
                            style={styles.smallCardBtn}
                          >
                            <Unlock size={12} />
                            <span>Unlock</span>
                          </button>
                        )}
                        <button type="button" onClick={() => handleRemoveEntry(entry)} style={styles.copyBtn} title="Remove from this browser">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {certPageKey && (
                  <button type="button" onClick={handleUseCertPageKey} style={{ ...styles.secondaryActionBtn, justifyContent: 'center' }}>
                    <Key size={15} />
                    <span>Use the key loaded on the Certificate page</span>
                  </button>
                )}
              </div>
            </div>

            {/* Right Panel: Create or Import Key */}
            <div className="glass-panel" style={{ padding: '1.25rem 1.4rem', borderRadius: '14px', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '0.92rem', fontWeight: '800', color: 'hsl(var(--color-text-primary))' }}>
                    Create or Import Key
                  </h3>
                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))' }}>
                    Generate a new keypair or paste an existing PEM/JWK key.
                  </p>
                </div>
                {/* Compact Segmented Curve Toggle */}
                <div style={{
                  display: 'inline-flex',
                  padding: '3px',
                  borderRadius: '9px',
                  background: 'var(--bg-mono)',
                  border: '1px solid var(--border-color)',
                  gap: '2px'
                }}>
                  <button
                    type="button"
                    onClick={() => handleSelectAlgo('secp256r1')}
                    style={{
                      padding: '0.28rem 0.65rem',
                      borderRadius: '6px',
                      border: 'none',
                      fontSize: '0.74rem',
                      fontWeight: '700',
                      cursor: 'pointer',
                      background: selectedAlgo === 'secp256r1' ? '#2563eb' : 'transparent',
                      color: selectedAlgo === 'secp256r1' ? '#ffffff' : 'hsl(var(--color-text-secondary))'
                    }}
                  >
                    P-256
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectAlgo('secp384r1')}
                    style={{
                      padding: '0.28rem 0.65rem',
                      borderRadius: '6px',
                      border: 'none',
                      fontSize: '0.74rem',
                      fontWeight: '700',
                      cursor: 'pointer',
                      background: selectedAlgo === 'secp384r1' ? '#2563eb' : 'transparent',
                      color: selectedAlgo === 'secp384r1' ? '#ffffff' : 'hsl(var(--color-text-secondary))'
                    }}
                  >
                    P-384
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.15rem' }}>
                <button
                  type="button"
                  onClick={handleGenerateRandomKeypair}
                  style={{ ...styles.generateBtn, width: '100%', justifyContent: 'center' }}
                  title="Generate Random Key (WebCrypto, the curve selected above)"
                >
                  <Sparkles size={15} />
                  <span>Generate Random {selectedAlgo} Key</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsImportModalOpen(true);
                    setImportInputText('');
                  }}
                  style={{ ...styles.secondaryActionBtn, width: '100%', justifyContent: 'center' }}
                  title="Enter Key Manually (PEM / JWK / Hex)"
                >
                  <Key size={15} />
                  <span>Enter {selectedAlgo} Key Manually</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* ================================================================= */}
          {/* ADVANCED MODE VIEW (Full Technical Details)                       */}
          {/* ================================================================= */}
          {/* 1. KEY CREATION MENU (Choose Algorithm & Generate Random Keypair) */}
          <div className="glass-panel" style={styles.generatorMenuCard}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                <div style={{ ...styles.cardIconBox, background: 'rgba(59, 130, 246, 0.12)' }}>
                  <Sparkles size={20} style={{ color: '#2563eb' }} />
                </div>
                <div>
                  <h3 style={styles.cardTitle}>Random Private Key Generator</h3>
                  <span style={styles.cardSubtitle}>
                    Select your cryptographic curve and generate a brand-new random keypair (CSPRNG) on every click
                  </span>
                </div>
              </div>

              <button
                onClick={() => {
                  setIsImportModalOpen(true);
                  setImportInputText('');
                }}
                style={styles.smallCardBtn}
              >
                <Upload size={13} />
                <span>Import Raw PEM / JWK</span>
              </button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem', paddingTop: '0.25rem' }}>
              {/* Algorithm Selector Pills */}
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', flex: 1 }}>
                <button
                  type="button"
                  onClick={() => handleSelectAlgo('secp256r1')}
                  style={selectedAlgo === 'secp256r1' ? styles.algoOptionActive : styles.algoOption}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span style={{ fontWeight: '800', fontSize: '0.92rem' }}>secp256r1 (NIST P-256)</span>
                    <span style={styles.algoTag}>ES256 · 256-bit</span>
                  </div>
                  <span style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
                    Standard Gaia-X Danube PKCS#8 ECDSA P-256 curve
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSelectAlgo('secp384r1')}
                  style={selectedAlgo === 'secp384r1' ? styles.algoOptionActive : styles.algoOption}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span style={{ fontWeight: '800', fontSize: '0.92rem' }}>secp384r1 (NIST P-384)</span>
                    <span style={styles.algoTag}>ES384 · 384-bit</span>
                  </div>
                  <span style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
                    High-security Gaia-X Danube PKCS#8 ECDSA P-384 curve (ES384)
                  </span>
                </button>
              </div>

              {/* Action Buttons: Generate Random Key & Save Encrypted Key */}
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleGenerateRandomKeypair}
                  style={styles.generateBtn}
                >
                  <Sparkles size={16} />
                  <span>Generate Random {selectedAlgo} Key</span>
                </button>

                <button
                  type="button"
                  onClick={openSaveModal}
                  disabled={!hasKey}
                  style={{ ...styles.saveEncryptedBtn, opacity: hasKey ? 1 : 0.55 }}
                >
                  <Lock size={16} />
                  <span>Save Encrypted Key (Vault Key)</span>
                </button>
              </div>
            </div>
          </div>

          {/* ================================================================= */}
          {/* 2. VAULT ENCRYPTION KEY: how stored copies are protected (D10)    */}
          {/* ================================================================= */}
          <div className="glass-panel" style={styles.aesCard}>
            <div style={styles.aesHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                <div style={{ ...styles.cardIconBox, background: 'rgba(16, 185, 129, 0.12)' }}>
                  <ShieldCheck size={20} style={{ color: '#10b981' }} />
                </div>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <h3 style={styles.cardTitle}>Vault Encryption Key (AES-256-GCM)</h3>
                    <span style={styles.badgeImported}>{vault.protectionLabel || 'No key loaded'}</span>
                  </div>
                  <span style={styles.cardSubtitle}>
                    There is no single vault key: each stored copy has its own AES-256-GCM key, derived from your passphrase (disk, this browser), your recovery code (smart contract) or a passkey.{deviceKeyNote}
                  </span>
                </div>
              </div>

              <div style={styles.btnGroup}>
                <button
                  onClick={() => setShowAesKey(!showAesKey)}
                  style={styles.iconActionBtn}
                  title={showAesKey ? 'Hide protection details' : 'Show protection details'}
                >
                  {showAesKey ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            {showAesKey ? (
              <div style={styles.aesRevealedContainer}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.75rem' }}>
                  {[
                    ['Key in this tab', vault.protectionLabel || 'No key loaded'],
                    ['Hard drive (.vault.json)', 'Passphrase (12+ characters) → scrypt N=2^17, r=8, p=1 → AES-256-GCM'],
                    ['Smart contract (setKey)', `160-bit recovery code → scrypt N=2^17 → AES-256-GCM, encType ${CHAIN_ENC_TYPE}`],
                    ['This browser (IndexedDB)', 'Passphrase (scrypt) or passkey PRF (HKDF) → AES-256-GCM'],
                    ...(vault.deviceVaultAvailable ? [['This device (non-extractable)', 'Non-extractable WebCrypto key in IndexedDB: no AES envelope, usable only on this browser']] : [])
                  ].map(([label, value]) => (
                    <div key={label} style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                      <span style={{ fontSize: '0.68rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-muted))' }}>
                        {label}
                      </span>
                      <div style={{ ...styles.valDisplay, fontSize: '0.76rem' }} className="mono-display">
                        {value}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div style={{ ...styles.valDisplay, textAlign: 'center', padding: '1rem', color: 'hsl(var(--color-text-muted))' }}>
                <Lock size={18} style={{ margin: '0 auto 0.3rem', display: 'block', color: 'hsl(var(--color-text-muted))' }} />
                Click the eye icon to see how each stored copy of your key is protected.
              </div>
            )}
          </div>

          {/* ================================================================= */}
          {/* 3. ACTIVE KEYPAIR DISPLAY (Public + Private Key PEM)              */}
          {/* ================================================================= */}
          {hasKey && (
            <div className="glass-panel" style={styles.card}>
              <div style={styles.cardHeader}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
                  <div style={{ ...styles.cardIconBox, background: activeKeyType === 'secp384r1' ? 'rgba(59, 130, 246, 0.12)' : 'rgba(167, 139, 250, 0.12)' }}>
                    <Shield size={20} style={{ color: activeKeyType === 'secp384r1' ? '#2563eb' : '#8b5cf6' }} />
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <h3 style={styles.cardTitle}>
                        Active Keypair: {activeKeyType} ({algNameOf(activeKeyType)})
                      </h3>
                      <span style={styles.badgeImported}>{sourceBadge(true)}</span>
                      {certBadge}
                    </div>
                    <span style={styles.cardSubtitle}>
                      PKCS#8 Private Key & Auto-Derived SPKI Public Key PEM for Gaia-X Verifiable Credentials
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <button type="button" onClick={handleLock} style={styles.secondaryActionBtn} title="Forget the key in this tab (also on the Certificate page)">
                    <Lock size={15} />
                    <span>Lock</span>
                  </button>
                  <button
                    onClick={openSaveModal}
                    style={styles.saveEncryptedBtn}
                  >
                    <Lock size={15} />
                    <span>Save Encrypted Key (Vault Key)</span>
                  </button>
                </div>
              </div>

              <div style={styles.grid}>
                {/* Public Key (PEM / JSON) */}
                <div style={styles.keyRow}>
                  <div style={styles.rowLabel}>
                    <span>{activeKeyType.toUpperCase()} Public Key ({pubKeyFormat === 'json' ? 'JSON / JWK' : 'PEM'})</span>
                    <div style={styles.btnGroup}>
                      <div style={styles.modeToggleGroup}>
                        <button
                          type="button"
                          onClick={() => setPubKeyFormat('pem')}
                          style={{
                            ...(pubKeyFormat === 'pem' ? styles.modeToggleBtnActive : styles.modeToggleBtn),
                            padding: '0.18rem 0.5rem',
                            fontSize: '0.68rem'
                          }}
                        >
                          PEM
                        </button>
                        <button
                          type="button"
                          onClick={() => setPubKeyFormat('json')}
                          style={{
                            ...(pubKeyFormat === 'json' ? styles.modeToggleBtnActive : styles.modeToggleBtn),
                            padding: '0.18rem 0.5rem',
                            fontSize: '0.68rem'
                          }}
                        >
                          JSON
                        </button>
                      </div>
                      <button
                        onClick={() =>
                          downloadFile(
                            pubKeyFormat === 'json' ? publicKeyJsonString : vault.gaiaKeyPem,
                            `${activeKeyType}_public_key.${pubKeyFormat === 'json' ? 'json' : 'pem'}`
                          )
                        }
                        style={styles.iconActionBtn}
                        title={`Download Public Key (${pubKeyFormat.toUpperCase()})`}
                      >
                        <Download size={14} />
                      </button>
                      <button
                        onClick={() =>
                          copyToClipboard(
                            pubKeyFormat === 'json' ? publicKeyJsonString : vault.gaiaKeyPem,
                            'active-pub'
                          )
                        }
                        style={styles.copyBtn}
                      >
                        {copiedKey === 'active-pub' ? <Check size={14} style={{ color: '#10b981' }} /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                  <textarea
                    readOnly
                    value={pubKeyFormat === 'json' ? publicKeyJsonString : vault.gaiaKeyPem}
                    style={styles.textareaDisplay}
                    className="mono-display"
                  />
                </div>

                {/* Private Key (PEM PKCS#8 / JSON — Hidden by default, typed confirmation) */}
                <PrivateKeyPanel {...privateKeyPanelProps('active-priv')} height="140px" iconSize={15} wrapStyle={styles.keyRow} />
              </div>
            </div>
          )}
        </>
      )}

      {/* Centered Action Button between Key Vault and EV SSL Guide */}
      {setCurrentView && (
        <div style={{ display: 'flex', justifyContent: 'center', margin: '0.15rem 0' }}>
          <button
            type="button"
            onClick={() => setCurrentView('certificate')}
            style={{
              ...styles.generateBtn,
              padding: '0.85rem 1.75rem',
              fontSize: '0.9rem'
            }}
          >
            <FileCode size={16} />
            <span>Go to Certificate Management →</span>
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: Save Encrypted Key (Hard Drive, Gnosis Smart Contract, this browser) */}
      {/* ================================================================= */}
      {isSaveModalOpen && hasKey && (
        <div style={styles.modalOverlay} onClick={closeSaveModal}>
          <div style={{ ...styles.modalBox, maxHeight: '92vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0 }}>
                  Save Encrypted Private Key ({activeKeyType})
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
                  Your private key will be encrypted with <strong>AES-256-GCM</strong> before it leaves this tab, under a passphrase or a recovery code that only you hold.{deviceKeyNote} Choose where to store it:
                </p>
              </div>
              <button onClick={closeSaveModal} style={styles.closeBtn}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1.1rem' }}>
              {/* Preview of KeyRecord parameters (only in Advanced mode) */}
              {viewMode === 'advanced' && (
                <div style={{ padding: '0.75rem 1rem', borderRadius: '10px', backgroundColor: 'var(--bg-mono)', border: '1px solid var(--border-color)', fontSize: '0.76rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem' }}>
                    <span style={{ color: 'hsl(var(--color-text-muted))' }}>keyType:</span>
                    <strong className="mono-display">{activeKeyType}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem' }}>
                    <span style={{ color: 'hsl(var(--color-text-muted))' }}>encType:</span>
                    <strong className="mono-display">{CHAIN_ENC_TYPE} (recovery code)</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'hsl(var(--color-text-muted))' }}>owner (msg.sender):</span>
                    <strong className="mono-display">{owner || 'Connected Wallet'}</strong>
                  </div>
                </div>
              )}

              {/* Option 1: Save to Hard Drive */}
              <div style={{ ...styles.storageDestinationCard, flexDirection: 'column', alignItems: 'stretch', cursor: 'default' }}>
                <button
                  type="button"
                  onClick={() => setSaveTarget(saveTarget === 'disk' ? null : 'disk')}
                  style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'inherit', width: '100%' }}
                >
                  <div style={{ ...styles.cardIconBox, background: 'rgba(2, 132, 199, 0.12)' }}>
                    <HardDrive size={22} style={{ color: '#0284c7' }} />
                  </div>
                  <div style={{ flex: 1, textAlign: 'left' }}>
                    <div style={{ fontWeight: '800', fontSize: '0.95rem', color: 'hsl(var(--color-text-primary))' }}>
                      Save to Hard Drive (.vault.json)
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem' }}>
                      Downloads the encrypted key record to your computer disk, protected by a passphrase
                    </div>
                  </div>
                  <Download size={18} style={{ color: '#0284c7' }} />
                </button>
                {saveTarget === 'disk' && (
                  <form onSubmit={handleSaveEncryptedToDisk} style={styles.passForm}>
                    <PassphraseFields
                      pass={filePass} pass2={filePass2} onPass={setFilePass} onPass2={setFilePass2} strength={passStrength}
                    />
                    <button type="submit" disabled={!passOk || isSavingFile} style={{ ...styles.saveEncryptedBtn, opacity: passOk ? 1 : 0.55 }}>
                      {isSavingFile ? <RefreshCw size={15} className="animate-spin" /> : <Download size={15} />}
                      <span>{isSavingFile ? 'Encrypting (scrypt)...' : 'Encrypt & Download .vault.json'}</span>
                    </button>
                  </form>
                )}
              </div>

              {/* Option 2: Save to Gnosis Chain CredentialsStorage Smart Contract */}
              <ChainBackupPanel
                viewMode={viewMode}
                chainId={chainId}
                chainName={activeChainName}
                hasExplorer={hasExplorer}
                contractAddress={contractAddress}
                configured={storageConfigured}
                owner={owner}
                keyType={activeKeyType}
                certLoaded={Boolean(certPem)}
                keyMatchesCert={keyMatchesCert}
                gas={{ isCheckingGas, hasNoGas, formattedGas, gasCheckError, onRefresh: verifyGasBalance }}
                canSwitchChain={extensionOnWrongChain}
                onSwitchChain={hasExtension ? () => app.switchToGnosis().catch((err) => showTempError(errorText(err))) : null}
                canRequestGas={canRequestGas}
                onRequestGas={() => setIsGasModalOpen(true)}
                isSaving={isSavingOnChain}
                onCreateCode={() => ({ code: vault.newRecoveryCode(), indices: vault.recoveryConfirmationGroups() })}
                checkConfirmation={vault.checkRecoveryConfirmation}
                onSave={handleSaveEncryptedToSmartContract}
              />

              {/* Option 3: Keep in this browser (D5): IndexedDB, wrapped, bound to the certificate */}
              <div style={{ ...styles.storageDestinationCard, flexDirection: 'column', alignItems: 'stretch', cursor: 'default' }}>
                <button
                  type="button"
                  onClick={() => setSaveTarget(saveTarget === 'browser' ? null : 'browser')}
                  style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'inherit', width: '100%' }}
                >
                  <div style={{ ...styles.cardIconBox, background: 'rgba(99, 102, 241, 0.12)' }}>
                    <Shield size={22} style={{ color: '#6366f1' }} />
                  </div>
                  <div style={{ flex: 1, textAlign: 'left' }}>
                    <div style={{ fontWeight: '800', fontSize: '0.95rem', color: 'hsl(var(--color-text-primary))' }}>
                      Keep in this browser (encrypted)
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem' }}>
                      Stores the encrypted key in this browser for this certificate; unlock it with the passphrase or passkey in a later session
                    </div>
                  </div>
                  <Lock size={18} style={{ color: '#6366f1' }} />
                </button>
                {saveTarget === 'browser' && (
                  !certPem || !keyMatchesCert ? (
                    <div style={{ marginTop: '0.6rem', fontSize: '0.74rem', color: '#d97706', fontWeight: '600' }}>
                      {!certPem ? 'Load the certificate first: the browser copy is kept for its key only.' : 'The key in this tab does not match the loaded certificate.'}
                    </div>
                  ) : (
                    <div style={styles.passForm}>
                      <PassphraseFields
                        pass={filePass} pass2={filePass2} onPass={setFilePass} onPass2={setFilePass2} strength={passStrength}
                      />
                      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => handleStoreInBrowser({ passkey: false })}
                          disabled={!passOk || isStoringBrowser}
                          style={{ ...styles.saveEncryptedBtn, opacity: passOk ? 1 : 0.55 }}
                        >
                          <Lock size={15} />
                          <span>Keep with passphrase</span>
                        </button>
                        {vault.prfAvailable && (
                          <button type="button" onClick={() => handleStoreInBrowser({ passkey: true })} disabled={isStoringBrowser} style={styles.secondaryActionBtn}>
                            <Fingerprint size={15} />
                            <span>Keep with a passkey</span>
                          </button>
                        )}
                        {vault.deviceVaultAvailable && (
                          <button type="button" onClick={() => handleStoreInBrowser({ device: true })} disabled={isStoringBrowser} style={styles.secondaryActionBtn}>
                            <Shield size={15} />
                            <span>Keep on this device (non-extractable)</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: Recover Key from Smart Contract (recovery code, D7)         */}
      {/* ================================================================= */}
      {isRecoverModalOpen && (
        <div style={styles.modalOverlay} onClick={() => !isRecoveringOnChain && setIsRecoverModalOpen(false)}>
          <div style={styles.modalBox} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0 }}>
                  Recover Key from Smart Contract
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
                  Reads <code>getKey(owner)</code> on the {activeChainName} CredentialsStorage contract and decrypts it in this tab with your recovery code.
                </p>
              </div>
              <button onClick={() => setIsRecoverModalOpen(false)} style={styles.closeBtn} disabled={isRecoveringOnChain}>
                <X size={18} />
              </button>
            </div>
            {!storageConfigured ? (
              <div style={{ marginTop: '1rem' }}><ContractNotConfigured name="CredentialsStorage" chainId={chainId} /></div>
            ) : (
              <form onSubmit={executeRecoverFromSmartContract} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', marginTop: '1rem' }}>
                <div style={{ fontSize: '0.74rem', color: 'hsl(var(--color-text-secondary))' }}>
                  Owner: <span className="mono-display">{owner || 'Wallet not connected'}</span>
                </div>
                <ChainRecordNotice record={lastContractRecord} />
                {!certPem && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', fontSize: '0.75rem', color: '#d97706', fontWeight: '600' }}>
                    <span>Load the certificate first: the backup opens only for the certificate it was saved with.</span>
                    {storedCert?.pemData && storedCert.fits && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', color: 'hsl(var(--color-text-primary))', fontWeight: '500' }}>
                        <span>A certificate for <code>{storedCert.did}</code> is stored on the contract for this address. Load it?</span>
                        <button type="button" onClick={loadStoredCertificate} style={styles.smallCardBtn}>
                          <FileCode size={12} />
                          <span>Load it</span>
                        </button>
                      </div>
                    )}
                    {storedCert?.pemData && !storedCert.fits && (
                      <span style={{ color: 'hsl(var(--color-text-secondary))', fontWeight: '500' }}>
                        A certificate is stored for this address, but its DID is not did:web of one of its own names: not offered.
                      </span>
                    )}
                    {setCurrentView && (
                      <button type="button" onClick={() => { setIsRecoverModalOpen(false); setCurrentView('certificate'); }} style={{ ...styles.smallCardBtn, alignSelf: 'flex-start' }}>
                        <span>Go to Certificate Management →</span>
                      </button>
                    )}
                  </div>
                )}
                <label style={{ fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-secondary))' }}>
                  Recovery code
                  <input
                    type="text"
                    value={recoverCode}
                    onChange={(e) => setRecoverCode(e.target.value)}
                    placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-CCCC"
                    autoComplete="off"
                    spellCheck={false}
                    style={{ ...styles.contractInput, marginTop: '0.35rem' }}
                    className="mono-display"
                  />
                </label>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
                  <button type="button" onClick={() => setIsRecoverModalOpen(false)} style={styles.secondaryActionBtn}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isRecoveringOnChain || !certPem || !recoverCode.trim() || lastContractRecord?.status === 'legacy' || lastContractRecord?.status === 'none'}
                    style={{ ...styles.recoverContractBtn, opacity: !certPem || !recoverCode.trim() ? 0.55 : 1 }}
                  >
                    {isRecoveringOnChain ? <RefreshCw size={15} className="animate-spin" /> : <Database size={15} />}
                    <span>{isRecoveringOnChain ? 'Decrypting (scrypt)...' : 'Recover from Smart Contract'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: Load Encrypted Key from Disk (passphrase of the .vault.json) */}
      {/* ================================================================= */}
      {diskFile && (
        <div style={styles.modalOverlay} onClick={() => !isOpeningDisk && setDiskFile(null)}>
          <div style={styles.modalBox} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0 }}>
                  Load Encrypted Key from Disk
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
                  <span className="mono-display">{diskFile.name}</span>: enter the passphrase it was saved with.
                </p>
              </div>
              <button onClick={() => setDiskFile(null)} style={styles.closeBtn} disabled={isOpeningDisk}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={executeOpenDiskFile} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', marginTop: '1rem' }}>
              <input
                type="password"
                value={diskPass}
                onChange={(e) => setDiskPass(e.target.value)}
                placeholder="Passphrase"
                autoComplete="current-password"
                style={styles.contractInput}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
                <button type="button" onClick={() => setDiskFile(null)} style={styles.secondaryActionBtn}>
                  Cancel
                </button>
                <button type="submit" disabled={!diskPass || isOpeningDisk} style={{ ...styles.generateBtn, opacity: diskPass ? 1 : 0.55 }}>
                  {isOpeningDisk ? <RefreshCw size={15} className="animate-spin" /> : <HardDrive size={15} />}
                  <span>{isOpeningDisk ? 'Decrypting (scrypt)...' : 'Load from Hard Drive'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: Delete Key Confirmation & Critical Danger Warning          */}
      {/* ================================================================= */}
      {isDeleteModalOpen && (
        <div style={styles.modalOverlay} onClick={() => !isDeletingOnChain && setIsDeleteModalOpen(false)}>
          <div style={{ ...styles.modalBox, maxWidth: '580px', border: '1px solid rgba(239, 68, 68, 0.45)', maxHeight: '92vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '10px',
                  backgroundColor: 'rgba(239, 68, 68, 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#ef4444',
                  flexShrink: 0
                }}>
                  <AlertTriangle size={22} />
                </div>
                <div>
                  <h3 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0, color: '#ef4444' }}>
                    Danger: Permanent Key Deletion
                  </h3>
                  <p style={{ fontSize: '0.76rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.15rem' }}>
                    This empties your key record on the contract. It cannot be undone, and it does not erase the chain's history.
                  </p>
                </div>
              </div>
              <button
                onClick={() => !isDeletingOnChain && setIsDeleteModalOpen(false)}
                style={styles.closeBtn}
                disabled={isDeletingOnChain}
              >
                <X size={18} />
              </button>
            </div>

            {!storageConfigured ? (
              <div style={{ marginTop: '1rem' }}><ContractNotConfigured name="CredentialsStorage" chainId={chainId} /></div>
            ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1.1rem' }}>
              {/* Critical Alert Warning Box */}
              <div style={{
                padding: '1.1rem',
                borderRadius: '12px',
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.65rem'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#ef4444', fontWeight: '800', fontSize: '0.9rem' }}>
                  <AlertCircle size={20} style={{ flexShrink: 0 }} />
                  <span>CRITICAL WARNING: WITHOUT ANOTHER BACKUP YOU CAN LOSE THIS PRIVATE KEY</span>
                </div>
                <p style={{ fontSize: '0.82rem', lineHeight: '1.5', color: 'hsl(var(--color-text-primary))', margin: 0 }}>
                  You are about to send a transaction to the <strong>CredentialsStorage.sol</strong> Smart Contract on {activeChainName} executing <code>setKey("", "", "")</code>. This will clear and empty the current storage fields (<code>keyData</code>, <code>encType</code>, and <code>keyType</code>) registered for your address.
                </p>
                <p style={{ fontSize: '0.78rem', lineHeight: '1.45', color: 'hsl(var(--color-text-primary))', margin: 0 }}>
                  <strong>History is kept:</strong> the earlier <code>setKey</code> transactions, with the encrypted key, stay readable on the chain forever, still protected only by your recovery code. If the key or the code may be exposed, rotate the key (new key and certificate) instead of relying on this deletion.
                </p>
                <div style={{
                  padding: '0.65rem 0.85rem',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  color: '#dc2626',
                  fontSize: '0.82rem',
                  fontWeight: '800',
                  lineHeight: '1.4'
                }}>
                  ⚠️ IF YOU DO NOT HAVE A BACKUP SAVED, THIS APP WILL NO LONGER FIND THIS PRIVATE KEY FOR YOUR ADDRESS.
                </div>
                <p style={{ fontSize: '0.76rem', lineHeight: '1.4', color: 'hsl(var(--color-text-secondary))', margin: 0 }}>
                  All Gaia-X credentials, digital signatures, and services linked to this public key need its matching private key. Without a copy you will no longer be able to sign or manage credentials under this identity.
                </p>
              </div>

              {/* Safety Recommendation & Quick Download */}
              {hasKey && (
                <div style={{
                  padding: '0.85rem 1rem',
                  borderRadius: '10px',
                  backgroundColor: 'var(--bg-mono)',
                  border: '1px solid var(--border-color)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  flexWrap: 'wrap'
                }}>
                  <div style={{ flex: 1, minWidth: '200px' }}>
                    <div style={{ fontWeight: '700', fontSize: '0.78rem', color: 'hsl(var(--color-text-primary))' }}>
                      Security Recommendation
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'hsl(var(--color-text-secondary))' }}>
                      Download a secure backup copy of your key before deleting it from the contract.
                      {!shownReveal && ' Reveal the private key first (eye icon, typed confirmation), or use Save Encrypted for a .vault.json file.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={!shownReveal}
                    onClick={() =>
                      downloadFile(
                        revealedText(privKeyFormat),
                        `${activeKeyType}_private_key_backup.${privKeyFormat === 'json' ? 'json' : 'pem'}`
                      )
                    }
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      padding: '0.45rem 0.8rem',
                      borderRadius: '8px',
                      background: 'rgba(37, 99, 235, 0.1)',
                      border: '1px solid rgba(37, 99, 235, 0.3)',
                      color: '#2563eb',
                      fontSize: '0.75rem',
                      fontWeight: '700',
                      cursor: shownReveal ? 'pointer' : 'not-allowed',
                      opacity: shownReveal ? 1 : 0.55
                    }}
                  >
                    <Download size={13} />
                    <span>Download Backup (.pem / .json)</span>
                  </button>
                </div>
              )}

              {/* Contract target details */}
              <div style={{
                padding: '0.65rem 0.85rem',
                borderRadius: '8px',
                backgroundColor: 'var(--bg-card-subtle)',
                border: '1px solid var(--border-color)',
                fontSize: '0.72rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.25rem'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'hsl(var(--color-text-muted))' }}>Network / Contract:</span>
                  <strong className="mono-display">{activeChainName} · {(contractAddress || '').slice(0, 10)}...</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'hsl(var(--color-text-muted))' }}>Sender Wallet (msg.sender):</span>
                  <strong className="mono-display">{owner || 'Wallet not connected'}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'hsl(var(--color-text-muted))' }}>Gas Balance (xDAI):</span>
                  <strong style={{ color: hasNoGas ? '#ef4444' : '#10b981' }} className="mono-display">{formattedGas} xDAI</strong>
                </div>
              </div>

              {hasNoGas && canRequestGas && (
                <button type="button" onClick={() => setIsGasModalOpen(true)} style={{ ...styles.dangerSmallBtn, alignSelf: 'flex-start' }}>
                  <Fuel size={12} />
                  <span>Sol·licitar gas xDAI</span>
                </button>
              )}

              {/* Action Buttons */}
              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setIsDeleteModalOpen(false)}
                  disabled={isDeletingOnChain}
                  style={{
                    padding: '0.65rem 1.25rem',
                    borderRadius: '10px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-card-subtle)',
                    color: 'hsl(var(--color-text-primary))',
                    fontSize: '0.82rem',
                    fontWeight: '700',
                    cursor: 'pointer'
                  }}
                >
                  Cancel (Keep Key)
                </button>

                <button
                  type="button"
                  onClick={executeDeleteKeyFromSmartContract}
                  disabled={isDeletingOnChain || hasNoGas || !owner}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.65rem 1.25rem',
                    borderRadius: '10px',
                    border: 'none',
                    background: 'linear-gradient(98deg, #dc2626 0%, #ef4444 100%)',
                    color: '#ffffff',
                    fontSize: '0.82rem',
                    fontWeight: '800',
                    cursor: (isDeletingOnChain || hasNoGas || !owner) ? 'not-allowed' : 'pointer',
                    opacity: (isDeletingOnChain || hasNoGas || !owner) ? 0.7 : 1,
                    boxShadow: '0 4px 14px rgba(239, 68, 68, 0.4)'
                  }}
                >
                  {isDeletingOnChain ? (
                    <RefreshCw size={15} className="animate-spin" />
                  ) : (
                    <Trash2 size={15} />
                  )}
                  <span>
                    {isDeletingOnChain ? 'Clearing Smart Contract...' : 'I Understand the Danger, Delete Key'}
                  </span>
                </button>
              </div>
            </div>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: CredentialsStorage.sol Solidity Contract Viewer            */}
      {/* ================================================================= */}
      {isContractCodeModalOpen && (
        <div style={styles.modalOverlay} onClick={() => setIsContractCodeModalOpen(false)}>
          <div style={{ ...styles.modalBox, maxWidth: '680px', maxHeight: '92vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0 }}>
                  Gnosis Chain · CredentialsStorage.sol Smart Contract
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
                  Deployed on Gnosis Chain (Chain ID {chainId}). Its address comes from the server configuration and is not edited here.
                </p>
              </div>
              <button onClick={() => setIsContractCodeModalOpen(false)} style={styles.closeBtn}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1rem' }}>
              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-secondary))', display: 'block', marginBottom: '0.35rem' }}>
                  Deployed Contract Address on {activeChainName}
                </label>
                {storageConfigured ? (
                  <div style={{ ...styles.contractInput, wordBreak: 'break-all' }} className="mono-display">
                    <ExplorerLink chainId={chainId} address={contractAddress} />
                  </div>
                ) : (
                  <ContractNotConfigured name="CredentialsStorage" chainId={chainId} />
                )}
              </div>

              {lastContractRecord && lastContractRecord.status !== 'none' && (
                <div style={{ padding: '0.75rem 1rem', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)', fontSize: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <div style={{ fontWeight: '700', color: '#10b981' }}>
                      Stored Record in userKeys[{owner?.slice(0, 10)}...]:
                    </div>
                    <button
                      type="button"
                      onClick={handleDeleteKeyFromSmartContract}
                      disabled={isDeletingOnChain}
                      style={styles.dangerSmallBtn}
                      title="Empties the stored key record by calling setKey('', '', '') (history stays on the chain)"
                    >
                      {isDeletingOnChain ? <RefreshCw size={12} className="animate-spin" /> : <Trash2 size={12} />}
                      <span>Delete Key from Contract</span>
                    </button>
                  </div>
                  <ChainRecordNotice record={lastContractRecord} />
                  {recordDetail?.keyData && (
                    <div className="mono-display" style={{ fontSize: '0.72rem', wordBreak: 'break-all' }}>
                      <strong>keyType:</strong> {recordDetail.keyType} | <strong>encType:</strong> {recordDetail.encType}
                      <br />
                      <strong>keyData:</strong> {recordDetail.keyData.slice(0, 64)}...
                    </div>
                  )}
                </div>
              )}

              {/* Public certificate chain + DID (setPem / getPem, D9): public data, no encryption */}
              {storageConfigured && (
                <div style={{ padding: '0.75rem 1rem', borderRadius: '10px', background: 'var(--bg-mono)', border: '1px solid var(--border-color)', fontSize: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <strong>Public certificate (setPem / getPem)</strong>
                  <span style={{ color: 'hsl(var(--color-text-secondary))' }}>
                    Stores your certificate chain and its DID as public data (<code>setPem(fullchain, "PLAIN", did)</code>), so you can find them again from any browser. Public and permanent; it never contains a private key.
                  </span>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={handlePublishPem}
                      disabled={!certPem || !pemDid || !owner || isPublishingPem}
                      style={{ ...styles.smallCardBtn, opacity: certPem && pemDid && owner ? 1 : 0.55 }}
                    >
                      {isPublishingPem ? <RefreshCw size={12} className="animate-spin" /> : <Upload size={12} />}
                      <span>Store certificate on-chain (setPem)</span>
                    </button>
                    <button type="button" onClick={checkStoredCertificate} disabled={!owner} style={styles.smallCardBtn}>
                      <Database size={12} />
                      <span>Read stored certificate (getPem)</span>
                    </button>
                  </div>
                  {storedCert && (
                    storedCert.error ? <span style={{ color: '#ef4444' }}>{storedCert.error}</span>
                      : !storedCert.pemData ? <span>No certificate is stored for {short(storedCert.owner)}.</span>
                        : storedCert.fits ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <span>Stored: <code>{storedCert.did}</code>. Load it?</span>
                            <button type="button" onClick={loadStoredCertificate} style={styles.smallCardBtn}>
                              <FileCode size={12} />
                              <span>Load it</span>
                            </button>
                          </div>
                        ) : <span>A certificate is stored, but its DID ({storedCert.did || 'none'}) is not did:web of one of its own names: not offered.</span>
                  )}
                </div>
              )}

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                  <span style={{ fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-secondary))' }}>
                    Solidity Source Code (CredentialsStorage.sol)
                  </span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(KEY_STORAGE_SOLIDITY_CODE, 'sol-code')}
                    style={styles.smallCardBtn}
                  >
                    {copiedKey === 'sol-code' ? <Check size={13} style={{ color: '#10b981' }} /> : <Copy size={13} />}
                    <span>{copiedKey === 'sol-code' ? 'Copied!' : 'Copy Solidity'}</span>
                  </button>
                </div>
                <pre style={{ ...styles.textareaDisplay, height: '240px', overflowY: 'auto', margin: 0 }} className="mono-display">
                  {KEY_STORAGE_SOLIDITY_CODE}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: Manual Private Key Entry (Choose Type + Paste or Load File) */}
      {/* ================================================================= */}
      {isImportModalOpen && (
        <div style={styles.modalOverlay} onClick={closeImportModal}>
          <div style={styles.modalBox} onClick={(e) => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <div>
                <h3 style={{ fontSize: '1.15rem', fontWeight: '800', margin: 0 }}>
                  Enter Private Key Manually ({selectedAlgo})
                </h3>
                <p style={{ fontSize: '0.78rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.2rem' }}>
                  Select the key type (<strong>secp256r1</strong> or <strong>secp384r1</strong>) and paste your Private Key (PEM PKCS#8, SEC1 EC PEM, JWK, or Hex) to derive its Public Key. It stays in this tab until you save an encrypted copy.
                </p>
              </div>
              <button onClick={closeImportModal} style={styles.closeBtn}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleRawPrivateKeyImport} style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1rem' }}>
              {/* Algorithm Selector inside Manual Entry Modal */}
              <div>
                <label style={{ fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-secondary))', display: 'block', marginBottom: '0.4rem' }}>
                  1. Select Private Key Type
                </label>
                <div style={{ display: 'flex', gap: '0.65rem' }}>
                  <button
                    type="button"
                    aria-label="secp256r1 NIST P-256"
                    onClick={() => setSelectedAlgo('secp256r1')}
                    style={{
                      ...(selectedAlgo === 'secp256r1' ? styles.algoOptionActive : styles.algoOption),
                      minWidth: 'auto',
                      padding: '0.65rem 0.9rem'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                      <span style={{ fontWeight: '800', fontSize: '0.88rem' }}>secp256r1</span>
                      <span style={styles.algoTag}>NIST P-256</span>
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label="secp384r1 NIST P-384"
                    onClick={() => setSelectedAlgo('secp384r1')}
                    style={{
                      ...(selectedAlgo === 'secp384r1' ? styles.algoOptionActive : styles.algoOption),
                      minWidth: 'auto',
                      padding: '0.65rem 0.9rem'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                      <span style={{ fontWeight: '800', fontSize: '0.88rem' }}>secp384r1</span>
                      <span style={styles.algoTag}>NIST P-384</span>
                    </div>
                  </button>
                </div>
              </div>

              {/* Paste or Upload Private Key */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                  <label
                    htmlFor="manual-privkey-textarea"
                    title="2. Paste Private Key (PEM / JWK / Hex)"
                    style={{ fontSize: '0.72rem', fontWeight: '700', textTransform: 'uppercase', color: 'hsl(var(--color-text-secondary))' }}
                  >
                    2. Paste {selectedAlgo} Private Key (PEM / JWK / Hex)
                  </label>
                  <input
                    type="file"
                    id="manual-privkey-file-input"
                    accept=".pem,.key,.txt,.json"
                    onChange={handleManualKeyFileUpload}
                    style={{ display: 'none' }}
                  />
                  <label
                    htmlFor="manual-privkey-file-input"
                    style={styles.smallCardBtn}
                  >
                    <Upload size={12} />
                    <span>Load .pem / .key File</span>
                  </label>
                </div>
                <textarea
                  id="manual-privkey-textarea"
                  value={importInputText}
                  onChange={(e) => {
                    setImportInputText(e.target.value);
                    setImportModalError('');
                  }}
                  placeholder={`-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n\n(or raw Hex / JWK JSON)`}
                  autoComplete="off"
                  spellCheck={false}
                  style={{
                    ...styles.textareaDisplay,
                    height: '140px',
                    borderColor: manualKeyValidation
                      ? manualKeyValidation.valid
                        ? 'rgba(16, 185, 129, 0.55)'
                        : 'rgba(239, 68, 68, 0.65)'
                      : undefined
                  }}
                  className="mono-display"
                />
              </div>

              {/* Live Curve Verification Notification Box inside Modal */}
              {(importModalError || manualKeyValidation) && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.75rem',
                    padding: '0.75rem 1rem',
                    borderRadius: '10px',
                    fontSize: '0.82rem',
                    fontWeight: '600',
                    backgroundColor:
                      !importModalError && manualKeyValidation?.valid
                        ? 'rgba(16, 185, 129, 0.1)'
                        : 'rgba(239, 68, 68, 0.1)',
                    border:
                      !importModalError && manualKeyValidation?.valid
                        ? '1px solid rgba(16, 185, 129, 0.35)'
                        : '1px solid rgba(239, 68, 68, 0.35)',
                    color:
                      !importModalError && manualKeyValidation?.valid
                        ? '#10b981'
                        : '#ef4444'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                    {!importModalError && manualKeyValidation?.valid ? (
                      <CheckCircle2 size={17} style={{ color: '#10b981', flexShrink: 0 }} />
                    ) : (
                      <AlertCircle size={17} style={{ color: '#ef4444', flexShrink: 0 }} />
                    )}
                    <span>{importModalError || manualKeyValidation?.message}</span>
                  </div>

                  {manualKeyValidation?.mismatch && manualKeyValidation?.detectedAlgo && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAlgo(manualKeyValidation.detectedAlgo);
                        setImportModalError('');
                      }}
                      style={{
                        ...styles.smallCardBtn,
                        backgroundColor: '#ef4444',
                        color: '#ffffff',
                        border: 'none',
                        flexShrink: 0
                      }}
                    >
                      Switch to {manualKeyValidation.detectedAlgo}
                    </button>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
                <button type="button" onClick={closeImportModal} style={styles.secondaryActionBtn}>
                  Cancel
                </button>
                <button
                  type="submit"
                  title="Apply Key & Derive Public Key"
                  disabled={Boolean(manualKeyValidation && !manualKeyValidation.valid)}
                  style={{
                    ...styles.generateBtn,
                    opacity: manualKeyValidation && !manualKeyValidation.valid ? 0.5 : 1,
                    cursor: manualKeyValidation && !manualKeyValidation.valid ? 'not-allowed' : 'pointer'
                  }}
                >
                  <Key size={15} />
                  <span>Apply {selectedAlgo} Key & Derive Public Key</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Gas request (D21, K14): his GasRequestModal, opened from the "no gas" banners */}
      <GasRequestModal isOpen={isGasModalOpen} onClose={() => setIsGasModalOpen(false)} address={owner || undefined} />
    </div>
  );
}

/** Passphrase + confirmation + strength meter (D6: 12+ characters, common passwords refused). */
function PassphraseFields({ pass, pass2, onPass, onPass2, strength }) {
  const colors = ['#ef4444', '#f97316', '#eab308', '#22c55e', '#10b981'];
  return (
    <>
      <input
        type="password"
        value={pass}
        onChange={(e) => onPass(e.target.value)}
        placeholder="Passphrase (at least 12 characters)"
        autoComplete="new-password"
        style={styles.contractInput}
      />
      <input
        type="password"
        value={pass2}
        onChange={(e) => onPass2(e.target.value)}
        placeholder="Repeat the passphrase"
        autoComplete="new-password"
        style={styles.contractInput}
      />
      {strength && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.72rem' }}>
          <div style={{ height: '6px', borderRadius: '3px', background: 'var(--border-color)', overflow: 'hidden' }}>
            <div style={{ width: `${(strength.score + 1) * 20}%`, height: '100%', background: colors[strength.score] }} />
          </div>
          <span style={{ color: strength.acceptable ? '#10b981' : '#ef4444', fontWeight: '700' }}>
            {strength.label}{strength.reasons?.length ? `: ${strength.reasons.join('; ')}` : ''}
          </span>
        </div>
      )}
      {pass2 && pass !== pass2 && (
        <span style={{ fontSize: '0.72rem', color: '#ef4444', fontWeight: '700' }}>The two passphrases are different.</span>
      )}
      <span style={{ fontSize: '0.7rem', color: 'hsl(var(--color-text-muted))' }}>
        Nobody can open the copy without this passphrase, and nobody can recover it for you.
      </span>
    </>
  );
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  header: {
    marginBottom: '0.25rem',
    maxWidth: 'none',
  },
  title: {
    fontSize: '2rem',
    fontWeight: '800',
    fontFamily: 'var(--font-display)',
    margin: 0,
  },
  modeToggleGroup: {
    display: 'inline-flex',
    alignItems: 'center',
    padding: '0.22rem',
    borderRadius: '10px',
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    gap: '0.2rem',
  },
  modeToggleBtn: {
    padding: '0.35rem 0.85rem',
    borderRadius: '8px',
    fontSize: '0.76rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-secondary))',
    backgroundColor: 'transparent',
    border: 'none',
    cursor: 'pointer',
  },
  modeToggleBtnActive: {
    padding: '0.35rem 0.85rem',
    borderRadius: '8px',
    fontSize: '0.76rem',
    fontWeight: '800',
    color: '#ffffff',
    background: 'linear-gradient(98deg, #0284c7 0%, #2563eb 100%)',
    border: 'none',
    cursor: 'pointer',
    boxShadow: '0 2px 8px rgba(37, 99, 235, 0.3)',
  },
  subtitle: {
    color: 'hsl(var(--color-text-secondary))',
    fontSize: '0.92rem',
    lineHeight: '1.5',
    whiteSpace: 'nowrap',
  },
  generatorMenuCard: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.15rem',
    padding: '1.35rem 1.5rem',
    border: '1px solid rgba(59, 130, 246, 0.3)',
  },
  algoOption: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    padding: '0.85rem 1.1rem',
    borderRadius: '12px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-card-subtle)',
    color: 'hsl(var(--color-text-primary))',
    cursor: 'pointer',
    minWidth: '240px',
    flex: 1,
    textAlign: 'left',
  },
  algoOptionActive: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-start',
    padding: '0.85rem 1.1rem',
    borderRadius: '12px',
    border: '2px solid #2563eb',
    backgroundColor: 'rgba(37, 99, 235, 0.08)',
    color: 'hsl(var(--color-text-primary))',
    cursor: 'pointer',
    minWidth: '240px',
    flex: 1,
    textAlign: 'left',
  },
  algoTag: {
    fontSize: '0.68rem',
    fontWeight: '700',
    padding: '0.15rem 0.45rem',
    borderRadius: '6px',
    backgroundColor: 'rgba(37, 99, 235, 0.12)',
    color: '#2563eb',
  },
  generateBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.5rem',
    padding: '0.75rem 1.2rem',
    borderRadius: '12px',
    fontSize: '0.84rem',
    fontWeight: '700',
    background: 'linear-gradient(98deg, #0284c7 0%, #2563eb 52%, #6366f1 100%)',
    color: '#ffffff',
    border: 'none',
    cursor: 'pointer',
    boxShadow: '0 6px 18px -4px rgba(37, 99, 235, 0.4)',
  },
  saveEncryptedBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '0.5rem',
    padding: '0.75rem 1.2rem',
    borderRadius: '12px',
    fontSize: '0.84rem',
    fontWeight: '700',
    background: 'linear-gradient(98deg, #059669 0%, #10b981 100%)',
    color: '#ffffff',
    border: 'none',
    cursor: 'pointer',
    boxShadow: '0 6px 18px -4px rgba(16, 185, 129, 0.35)',
  },
  recoverContractBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.45rem',
    padding: '0.6rem 1.05rem',
    borderRadius: '10px',
    fontSize: '0.8rem',
    fontWeight: '700',
    background: 'linear-gradient(98deg, #4f46e5 0%, #7c3aed 100%)',
    color: '#ffffff',
    border: 'none',
    cursor: 'pointer',
    boxShadow: '0 4px 14px rgba(79, 70, 229, 0.3)',
  },
  deleteContractBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.45rem',
    padding: '0.6rem 1.05rem',
    borderRadius: '10px',
    fontSize: '0.8rem',
    fontWeight: '700',
    background: 'rgba(239, 68, 68, 0.08)',
    color: '#ef4444',
    border: '1px solid rgba(239, 68, 68, 0.3)',
    cursor: 'pointer',
    transition: 'all 0.2s ease',
  },
  secondaryActionBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.4rem',
    padding: '0.6rem 0.95rem',
    borderRadius: '10px',
    fontSize: '0.8rem',
    fontWeight: '600',
    background: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    color: 'hsl(var(--color-text-primary))',
    cursor: 'pointer',
  },
  aesCard: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.9rem',
    padding: '1.15rem 1.5rem',
    border: '1px solid rgba(16, 185, 129, 0.3)',
  },
  aesHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '1rem',
    flexWrap: 'wrap',
  },
  aesRevealedContainer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
    paddingTop: '0.5rem',
    borderTop: '1px solid var(--border-color)',
  },
  toastBanner: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    padding: '0.75rem 1rem',
    borderRadius: '10px',
    background: 'rgba(16, 185, 129, 0.12)',
    border: '1px solid rgba(16, 185, 129, 0.3)',
    color: 'var(--color-success-text)',
    fontSize: '0.84rem',
    fontWeight: '600',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
    gap: '1.5rem',
  },
  card: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.35rem',
  },
  cardHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '1rem',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '1rem',
    flexWrap: 'wrap',
  },
  cardIconBox: {
    width: '42px',
    height: '42px',
    borderRadius: '10px',
    background: 'rgba(6, 182, 212, 0.1)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardTitle: {
    fontSize: '1.08rem',
    fontWeight: '700',
    fontFamily: 'var(--font-display)',
    margin: 0,
  },
  cardSubtitle: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-muted))',
  },
  badgeImported: {
    fontSize: '0.66rem',
    fontWeight: '700',
    padding: '0.15rem 0.5rem',
    borderRadius: '999px',
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    color: '#059669',
    border: '1px solid',
    borderColor: 'rgba(16, 185, 129, 0.3)',
  },
  smallCardBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem',
    padding: '0.35rem 0.7rem',
    borderRadius: '8px',
    fontSize: '0.74rem',
    fontWeight: '600',
    background: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    color: 'hsl(var(--color-text-primary))',
    cursor: 'pointer',
  },
  keyRow: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
  },
  rowLabel: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    fontSize: '0.76rem',
    fontWeight: '600',
    color: 'hsl(var(--color-text-secondary))',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
  },
  valDisplay: {
    padding: '0.75rem 1rem',
    borderRadius: '8px',
    backgroundColor: 'var(--bg-mono)',
    border: '1px solid var(--border-color)',
    fontSize: '0.82rem',
    wordBreak: 'break-all',
  },
  textareaDisplay: {
    width: '100%',
    height: '140px',
    padding: '0.75rem 1rem',
    borderRadius: '8px',
    backgroundColor: 'var(--bg-mono)',
    border: '1px solid var(--border-color)',
    fontSize: '0.75rem',
    color: 'var(--color-mono)',
    resize: 'none',
    outline: 'none',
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
  iconActionBtn: {
    background: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '4px',
    color: 'hsl(var(--color-text-secondary))',
    cursor: 'pointer',
    padding: '0.25rem 0.5rem',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnGroup: {
    display: 'flex',
    gap: '0.5rem',
    alignItems: 'center',
  },
  modalOverlay: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    backdropFilter: 'blur(6px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
    padding: '1rem',
  },
  modalBox: {
    width: '100%',
    maxWidth: '580px',
    backgroundColor: 'hsl(var(--bg-card))',
    border: '1px solid var(--border-color)',
    borderRadius: '18px',
    padding: '1.5rem',
    boxShadow: '0 20px 40px rgba(0, 0, 0, 0.25)',
  },
  modalHeader: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: '1rem',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '0.85rem',
  },
  closeBtn: {
    background: 'transparent',
    border: 'none',
    color: 'hsl(var(--color-text-muted))',
    cursor: 'pointer',
    padding: '0.25rem',
  },
  storageDestinationCard: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.85rem',
    width: '100%',
    padding: '1rem 1.15rem',
    borderRadius: '14px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-card-subtle)',
    cursor: 'pointer',
  },
  contractInput: {
    width: '100%',
    padding: '0.65rem 0.85rem',
    borderRadius: '8px',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-mono)',
    color: 'hsl(var(--color-text-primary))',
    fontSize: '0.78rem',
    outline: 'none',
  },
  errorBox: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    padding: '0.65rem 0.85rem',
    borderRadius: '8px',
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    border: '1px solid rgba(239, 68, 68, 0.3)',
    color: '#ef4444',
    fontSize: '0.78rem',
    fontWeight: '600',
  },
  // P2 additions for the restored flows (D6, D7), in his palette.
  dangerSmallBtn: {
    background: 'rgba(239, 68, 68, 0.08)',
    border: '1px solid rgba(239, 68, 68, 0.4)',
    borderRadius: '6px',
    padding: '0.3rem 0.65rem',
    color: '#ef4444',
    fontSize: '0.72rem',
    fontWeight: '700',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.35rem',
  },
  redWarning: {
    padding: '0.75rem 0.9rem',
    borderRadius: '10px',
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    border: '1px solid rgba(239, 68, 68, 0.35)',
    fontSize: '0.76rem',
    lineHeight: '1.45',
    color: 'hsl(var(--color-text-primary))',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.4rem',
  },
  checkRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.45rem',
    fontSize: '0.76rem',
    fontWeight: '600',
    cursor: 'pointer',
    color: 'hsl(var(--color-text-primary))',
  },
  passForm: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
    marginTop: '0.75rem',
  },
};
