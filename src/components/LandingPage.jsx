// Josep's landing page and "Connect Identity" modal (b4290ec), restored by P1 (docs/RESTORE-SPEC.md
// D1, D2, D3, §9.1 S1-S10). Every login is a real wallet identity: MetaMask and Trezor connect an
// EIP-6963 browser wallet (eth_requestAccounts + eth_chainId, then his one login signature that
// unlocks the Vault Encryption Key, RESTORE-SPEC §2.4 OD1), Passkey and TPM open a software wallet
// sealed under a WebAuthn PRF passkey, Keystore opens or creates his keystore file. The Gaia-X
// Terms and Conditions box only records the acceptance for this session (signing credentials needs
// it, logging in does not); no credential is signed here.
// Look: the calm design rules of docs/DESIGN.md (neutrals, one accent, Inter, sentence case).
import React, { useState, useEffect } from 'react';
import {
  ShieldAlert, ArrowRight, Fingerprint, Key, Upload, Download, ArrowLeft, Eye,
  EyeOff, Lock, RefreshCw, X, Wallet, AlertCircle, ShieldCheck, ChevronRight,
  Cpu, Usb, CheckCircle, Globe, FileText, FileKey
} from 'lucide-react';
import { useApp } from '../context/AppContext';

// His texts, shortened to one sentence each (calm redesign). Credential sets live at
// https://<domain>/.well-known/danube/<org>/<sub>/ (OD2, 2026-12-15).
const translations = {
  en: {
    brandMotto: "by Zertifier",
    heroPrefix: "Sign Gaia-X credentials",
    heroHighlight: "with your EV-SSL certificate",
    heroSubtitle: "Your certificate becomes a did:web identity, and its own key signs the credential set you submit for compliance.",
    connectBtn: "Connect identity",

    card1Title: "Identity & keys",
    card1Desc: "Sign in with a passkey, a keystore or a browser wallet, and create or link your keys.",
    card2Title: "Corporate data & DID",
    card2Desc: "Upload your X.509 certificate to read your company data and publish did.json on your web server.",
    card3Title: "Signature & credentials",
    card3Desc: "Accept the Gaia-X terms and sign your verifiable credentials with your certificate's key.",
    card4Title: "Presentation & compliance",
    card4Desc: "Submit them as a Verifiable Presentation to a Gaia-X Danube v3 Dispatcher or a GXDCH v2 Clearing House.",

    frameworks: "Gaia-X CD4.0.0 · Danube v3 · W3C VC · did:web · eIDAS",

    footerText: "© 2026 SignerApp Platform by Zertifier",
    changelog: "Changelog",
    specs: "Technical specifications",
    langGroup: "Language"
  },
  ca: {
    brandMotto: "per Zertifier",
    heroPrefix: "Signa credencials Gaia-X",
    heroHighlight: "amb el teu certificat EV-SSL",
    heroSubtitle: "El certificat es converteix en una identitat did:web, i la seva pròpia clau signa el conjunt de credencials que envies a compliance.",
    connectBtn: "Connectar identitat",

    card1Title: "Identitat i claus",
    card1Desc: "Inicia sessió amb una passkey, un keystore o un wallet del navegador, i crea o vincula les teves claus.",
    card2Title: "Dades corporatives i DID",
    card2Desc: "Puja el certificat X.509 per llegir les dades de l'empresa i publica did.json al teu servidor web.",
    card3Title: "Signatura i credencials",
    card3Desc: "Accepta els termes de Gaia-X i signa les credencials verificables amb la clau del certificat.",
    card4Title: "Presentació i compliance",
    card4Desc: "Envia-les com a Presentació Verificable a un Dispatcher Gaia-X Danube v3 o a un Clearing House GXDCH v2.",

    frameworks: "Gaia-X CD4.0.0 · Danube v3 · W3C VC · did:web · eIDAS",

    footerText: "© 2026 Plataforma SignerApp per Zertifier",
    changelog: "Registre de canvis",
    specs: "Especificacions tècniques",
    langGroup: "Idioma"
  }
};

// App.jsx shows his "Pending signature acceptance" overlay over the dashboard while a wallet or
// passkey prompt is open, so this page is unmounted until the prompt ends. What the modal showed,
// and the error a failed login left, are kept here and shown again when the page comes back.
// Nothing secret is kept: a view name, a login kind and a message.
const loginResume = { open: false, view: 'select', error: '', passkeyKind: 'passkey' };
// The mounted page listens: a login that fails after the page came back (his login signature
// rejected behind the overlay) reports its error to the new instance, not to the unmounted one.
const resumeListeners = new Set();

function remember(patch) {
  Object.assign(loginResume, patch);
  for (const l of [...resumeListeners]) l();
}

function resetResume(open = false) {
  remember({ open, view: 'select', error: '' });
}

/** The message shown for a failed login (wallet rejection, cancel on the overlay, wrong password...). */
function loginErrorText(err) {
  if (err?.name === 'PendingCancelled') return 'Request cancelled.';
  if (err?.code === 4001) return 'You rejected the request in your wallet.';
  if (err?.code === -32002) return 'Your wallet already has a request open: check the wallet window.';
  if (err?.name === 'PasskeyError' && err?.code === 'cancelled') return 'The passkey request was cancelled or timed out.';
  return err?.message || 'Login failed.';
}

/** Saves text as a file the user downloads (his keystore download). */
function downloadText(fileName, text) {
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

// An EIP-6963 wallet icon is a data: image URI (CSP img-src 'self' data:); anything else is not shown.
const safeIcon = (icon) => (typeof icon === 'string' && /^data:image\/(png|svg\+xml|webp|jpeg|gif);/i.test(icon) ? icon : null);

/** Keeps hyphenated names (Gaia-X, EV-SSL) on one line in the title: "Gaia-" / "X" reads badly. */
function keepWhole(text) {
  return text.split(/(\S+-\S+)/).map((part, i) => (i % 2 ? <span key={i} className="nowrap">{part}</span> : part));
}

function LandingPage({ connectWallet }) {
  const app = useApp();
  const session = app.slices?.session ?? {};
  const vault = app.slices?.vault ?? {};
  // His names first; the session/vault slice fields until compat.js names them (.cr/F2.md, .cr/F4.md).
  const connect = app.connectWallet ?? connectWallet;
  const discoverWallets = app.discoverWallets ?? session.discoverWallets;
  const createKeystore = app.createKeystore ?? session.createKeystore;
  const passkeyLogin = app.passkeyLogin ?? vault.passkeyLogin;
  const passkeyWallets = app.passkeyWallets ?? vault.passkeyWallets ?? [];
  const passkeyWalletNotice = app.passkeyWalletNotice ?? vault.passkeyWalletNotice;
  const prfAvailable = Boolean(app.prfAvailable ?? vault.prfAvailable);
  const platformAvailable = Boolean(app.platformAuthenticatorAvailable ?? vault.platformAuthenticatorAvailable);
  const passphraseStrength = app.passphraseStrength ?? vault.passphraseStrength;
  const { termsAccepted, setTermsAccepted } = app;

  const [lang, setLang] = useState('en');
  const t = translations[lang];

  const [isModalOpen, setIsModalOpen] = useState(() => loginResume.open);

  // 'select' | 'keystore' | 'trezor' | 'tpm' | 'picker' (EIP-6963 wallets) | 'passkey-notice'
  const [modalView, setModalView] = useState(() => (loginResume.open ? loginResume.view : 'select'));
  const [keystoreTab, setKeystoreTab] = useState('import'); // 'import' | 'create'

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [keystoreJson, setKeystoreJson] = useState('');
  const [keystoreFileName, setKeystoreFileName] = useState('');

  // Trezor & TPM Connection States
  const [isTrezorConnecting, setIsTrezorConnecting] = useState(false);
  const [isTpmConnecting, setIsTpmConnecting] = useState(false);

  // EIP-6963 picker and passkey wallet creation
  const [walletChoices, setWalletChoices] = useState([]);
  const [pickerKind, setPickerKind] = useState('metamask');
  const [passkeyKind, setPasskeyKind] = useState(() => loginResume.passkeyKind);

  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState(() => (loginResume.open ? loginResume.error : ''));
  const [successMessage, setSuccessMessage] = useState('');
  // A failed login's error recorded while this instance is mounted (also before its effect ran).
  useEffect(() => {
    const sync = () => {
      if (!loginResume.open || !loginResume.error) return;
      setIsModalOpen(true);
      setModalView(loginResume.view);
      setErrorMessage(loginResume.error);
    };
    resumeListeners.add(sync);
    sync();
    return () => { resumeListeners.delete(sync); };
  }, []);
  // Once per render (the common-password check is not free): the strength line and the Create check.
  const strength = keystoreTab === 'create' && password && typeof passphraseStrength === 'function'
    ? passphraseStrength(password) : null;

  const openConnectModal = () => {
    resetResume(true);
    setIsModalOpen(true);
    setModalView('select');
    setErrorMessage('');
    setSuccessMessage('');
  };

  const closeConnectModal = () => {
    resetResume(false);
    setIsModalOpen(false);
  };

  const showView = (view) => {
    remember({ view, error: '' });
    setModalView(view);
    setErrorMessage('');
    setSuccessMessage('');
  };

  /**
   * Runs one login. On success App.jsx leaves the landing page; on failure the error is shown in
   * `view` (also after the page was unmounted behind the pending overlay, see loginResume).
   */
  const runLogin = async (view, login) => {
    remember({ open: true, view, error: '' });
    setErrorMessage('');
    try {
      await login();
      resetResume(false);
      return true;
    } catch (err) {
      if (err?.name === 'VaultError' && err?.code === 'cancelled') {
        // F4's confirmCreate refusal: no passkey wallet to open and the notice was not confirmed yet.
        // (A PasskeyError 'cancelled' is the WebAuthn prompt cancelled or timed out: reported below.)
        remember({ view: 'passkey-notice' });
        setModalView('passkey-notice');
        return false;
      }
      const message = loginErrorText(err);
      remember({ error: message });
      setErrorMessage(message);
      return false;
    }
  };

  // MetaMask tile and Trezor panel: an EIP-6963 browser wallet (Trezor/Ledger as a hardware account
  // inside it). Several wallets announced → his tile grid lists them; one → it is used.
  const handleExtensionLogin = async (kind, fromView) => {
    setErrorMessage('');
    let wallets = [];
    try {
      wallets = typeof discoverWallets === 'function' ? await discoverWallets() : [];
    } catch {
      wallets = [];
    }
    if (wallets.length > 1) {
      setWalletChoices(wallets);
      setPickerKind(kind);
      showView('picker');
      return;
    }
    await runLogin(fromView, () => connect(kind, wallets.length === 1 ? { uuid: wallets[0].uuid } : {}));
  };

  // Passkey tile and TPM panel: unlock this browser's passkey wallet, or create one after the
  // notice (the wallet lives in this browser only; F4's PASSKEY_WALLET_NOTICE).
  const handlePasskeyLogin = async (kind, fromView, { confirmed = false } = {}) => {
    setPasskeyKind(kind);
    remember({ passkeyKind: kind });
    const hasWallet = passkeyWallets.some((w) => (kind === 'tpm' ? w.attachment === 'platform' : true));
    if (!hasWallet && !confirmed) {
      showView('passkey-notice');
      return;
    }
    await runLogin(fromView, () => connect(kind, {
      unlock: (opts) => passkeyLogin({ ...opts, kind, confirmCreate: async () => confirmed })
    }));
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setKeystoreFileName(file.name);
    setErrorMessage('');
    setSuccessMessage('');
    
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target.result;
        JSON.parse(text); // Basic JSON check
        setKeystoreJson(text);
      } catch (err) {
        setErrorMessage('The file does not have a valid JSON format.');
        setKeystoreJson('');
      }
    };
    reader.readAsText(file);
  };

  const handleCreateKeystore = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');
    
    if (!password) {
      setErrorMessage('Please enter a password.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }
    // The same rule as every other file this app encrypts (D6): ≥ 12 characters, not a common one.
    if (strength ? !strength.acceptable : password.length < 12) {
      setErrorMessage(strength?.reasons?.[0] || 'Password must be at least 12 characters and not a common one.');
      return;
    }
    
    setIsProcessing(true);
    try {
      // A new random wallet, encrypted (scrypt N=2^17) for download only: it is not unlocked here,
      // you log in by importing the file.
      const { fileName, json } = await createKeystore(password);
      downloadText(fileName, json);

      setSuccessMessage(`Keystore created successfully! The file "${fileName}" has been downloaded. Import it to connect.`);
      setPassword('');
      setConfirmPassword('');
      setKeystoreTab('import');
    } catch (err) {
      setErrorMessage('Error encrypting keystore: ' + err.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleImportKeystore = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');
    
    if (!keystoreJson) {
      setErrorMessage('Please select your KEYSTORE file.');
      return;
    }
    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }
    
    setIsProcessing(true);
    // Decrypted in this page; no signature is asked (I1). A wrong password leaves nothing open (N-L4).
    const ok = await runLogin('keystore', () => connect('keystore', { json: keystoreJson, password }));
    if (ok) setPassword('');
    setIsProcessing(false);
  };


  const steps = [
    { Icon: Key, title: t.card1Title, desc: t.card1Desc },
    { Icon: Globe, title: t.card2Title, desc: t.card2Desc },
    { Icon: FileText, title: t.card3Title, desc: t.card3Desc },
    { Icon: ShieldCheck, title: t.card4Title, desc: t.card4Desc }
  ];

  // The one error box of a view (status colour, icon + message).
  const errorBox = errorMessage ? (
    <div className="status-err">
      <AlertCircle size={15} className="shrink-0" style={{ marginTop: '1px' }} />
      <span>{errorMessage}</span>
    </div>
  ) : null;

  const backButton = (onClick) => (
    <button type="button" onClick={onClick} className="btn-ghost btn-sm lp-back">
      <ArrowLeft size={14} /> Back to options
    </button>
  );

  // One row of the login list: gray icon, name, optional one-line hint, then a chevron or a state pill.
  const optionBody = (icon, title, hint, badge) => (
    <>
      <span className="lp-option-icon" aria-hidden="true">{icon}</span>
      <span className="lp-option-text">
        <span className="lp-option-title">{title}</span>
        {hint && <span className="lp-option-hint">{hint}</span>}
      </span>
      {badge
        ? <span className="pill">{badge}</span>
        : <ChevronRight size={16} className="lp-option-chevron" aria-hidden="true" />}
    </>
  );

  return (
    <div className="signerapp-landing min-h-screen flex flex-col w-full relative overflow-x-hidden">
      <style>{`
        .signerapp-landing {
          background: var(--bg);
          color: var(--text);
          font-family: var(--font-sans);
          font-size: 14px;
        }
        /* Tailwind runs without preflight: give borders a style, with no specificity so the shared classes win. */
        :where(.signerapp-landing *, .signerapp-landing ::before, .signerapp-landing ::after) {
          border-width: 0;
          border-style: solid;
          border-color: var(--border);
        }
        :where(.signerapp-landing) :where(a) { color: inherit; text-decoration: none; }
        :where(.signerapp-landing) :where(button) { font-family: inherit; cursor: pointer; background-color: transparent; }

        .lp-wrap { width: 100%; max-width: 1120px; margin: 0 auto; padding: 0 1.5rem; }
        .lp-top { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding-top: 1rem; padding-bottom: 1rem; }
        .lp-brand { display: flex; align-items: center; gap: 0.6rem; min-width: 0; }
        :root:not([data-theme="light"]) .lp-brand img { filter: invert(1); } /* the black Z on the dark page */
        .lp-brand-name { font-size: 15px; font-weight: 600; color: var(--text); }
        .lp-brand-motto { font-size: 13px; color: var(--text-muted); }
        .lp-lang { display: inline-flex; align-items: center; gap: 2px; padding: 2px 2px 2px 8px; border: 1px solid var(--border); border-radius: var(--radius-sm); color: var(--text-muted); }
        .lp-lang svg { margin-right: 4px; }
        .lp-lang-btn { min-height: 26px; min-width: 34px; padding: 0 0.5rem; border: 0; border-radius: 4px; background: transparent; color: var(--text-muted); font: 500 12px/1 var(--font-sans); letter-spacing: 0.02em; cursor: pointer; }
        .lp-lang-btn:hover:not(.is-current) { color: var(--text); background: var(--surface-hover); }
        .lp-lang-btn.is-current { background: var(--accent); color: #fff; cursor: default; }
        .lp-lang-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }

        .lp-hero { text-align: center; max-width: 640px; margin: 0 auto; padding: 4.5rem 0 3rem; }
        .lp-hero h1 .nowrap { white-space: nowrap; }
        .lp-hero h1 { text-wrap: balance; font-size: 34px; font-weight: 600; line-height: 1.2; letter-spacing: -0.02em; color: var(--text); }
        .lp-hero p { margin: 0.9rem auto 0; max-width: 520px; font-size: 15px; line-height: 1.55; color: var(--text-secondary); }
        .lp-cta { margin-top: 1.75rem; min-height: 44px; padding: 0.6rem 1.25rem; font-size: 15px; }

        .lp-steps { list-style: none; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 1rem; }
        .lp-step { padding: 1.25rem; }
        .lp-step-head { display: flex; flex-direction: column; align-items: flex-start; gap: 0.6rem; }
        .lp-step-icon { color: var(--text-muted); flex-shrink: 0; }
        .lp-step-title { font-size: 15px; font-weight: 600; color: var(--text); }
        .lp-step-desc { margin-top: 0.5rem; font-size: 13px; line-height: 1.5; color: var(--text-secondary); }

        .lp-std { text-align: center; margin-top: 2.5rem; padding-top: 1.5rem; border-top: 1px solid var(--border); font-size: 13px; color: var(--text-muted); }
        .lp-footer { padding: 1.5rem 0; text-align: center; font-size: 13px; color: var(--text-muted); }
        .lp-footer-link { text-decoration: underline; text-underline-offset: 2px; }
        .lp-footer-link:hover { color: var(--text); }

        .lp-backdrop { background: rgba(15, 23, 42, 0.5); }
        .lp-modal { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow-md); }
        .lp-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.9rem 1rem 0.9rem 1.25rem; border-bottom: 1px solid var(--border); flex-shrink: 0; }
        .lp-modal-body { padding: 1.25rem; overflow-y: auto; flex: 1; text-align: left; }
        .lp-close { padding: 0.35rem; min-height: 32px; }

        .lp-stack { display: flex; flex-direction: column; gap: 1rem; }
        .lp-heading .hint { margin-top: 0.2rem; }
        .lp-back { align-self: flex-start; margin-left: -0.5rem; }
        .lp-block { width: 100%; min-height: 40px; }

        .lp-terms { display: flex; align-items: flex-start; gap: 0.6rem; padding: 0.75rem 0.85rem; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-subtle); font-size: 13px; line-height: 1.5; color: var(--text-secondary); cursor: pointer; }
        .lp-terms strong { font-weight: 600; color: var(--text); }
        .lp-check { margin-top: 0.2rem; flex-shrink: 0; width: 15px; height: 15px; accent-color: var(--accent); }

        .lp-options { border: 1px solid var(--border); border-radius: var(--radius-sm); overflow: hidden; }
        .lp-option { display: flex; align-items: center; gap: 0.75rem; width: 100%; min-height: 52px; padding: 0.65rem 0.85rem; text-align: left; background: var(--surface); color: var(--text); font-family: inherit; }
        .lp-option + .lp-option { border-top: 1px solid var(--border); }
        button.lp-option:hover { background: var(--surface-hover); }
        .lp-option.is-disabled { cursor: not-allowed; user-select: none; background: var(--surface-subtle); }
        .lp-option.is-disabled .lp-option-title { color: var(--text-secondary); }
        .lp-option-icon { width: 22px; height: 22px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; color: var(--text-muted); }
        .lp-option-icon img { width: 22px; height: 22px; object-fit: contain; border-radius: 4px; }
        .lp-option-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
        .lp-option-title { font-size: 14px; font-weight: 500; color: var(--text); }
        .lp-option-hint { font-size: 12.5px; color: var(--text-muted); overflow-wrap: anywhere; }
        .lp-option-chevron { color: var(--text-muted); flex-shrink: 0; }

        .lp-tabs { display: flex; gap: 2px; padding: 3px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-subtle); }
        .lp-tab { flex: 1; min-height: 32px; border-radius: 6px; font-size: 13px; font-weight: 500; color: var(--text-secondary); }
        .lp-tab:hover { color: var(--text); }
        .lp-tab.is-active { background: var(--surface); color: var(--text); box-shadow: var(--shadow-sm); border: 1px solid var(--border); }

        .lp-file { display: flex; align-items: center; justify-content: center; gap: 0.5rem; min-width: 0; padding: 0.9rem; border: 1px dashed var(--border-strong); border-radius: var(--radius-sm); background: var(--surface-subtle); color: var(--text-secondary); font-size: 13px; cursor: pointer; }
        .lp-file:hover { background: var(--surface-hover); }
        .lp-file span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .lp-pass { padding-right: 2.75rem; }
        .lp-eye { position: absolute; right: 0.25rem; top: 50%; transform: translateY(-50%); display: flex; padding: 0.5rem; color: var(--text-muted); border-radius: 6px; }
        .lp-eye:hover { color: var(--text); }
        .lp-processing { display: flex; flex-direction: column; align-items: center; gap: 0.75rem; padding: 2rem 0; color: var(--text-muted); }

        .lp-kv { display: grid; grid-template-columns: max-content 1fr; gap: 0.35rem 1rem; font-size: 13px; }
        .lp-kv dt { color: var(--text-muted); }
        .lp-kv dd { color: var(--text-secondary); }
        .lp-ol { margin: 0 0 0.75rem 1.1rem; display: flex; flex-direction: column; gap: 0.3rem; }

        @media (max-width: 1023px) {
          .lp-steps { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .lp-option, .lp-block { min-height: 48px; }
          .lp-tab { min-height: 40px; }
          .lp-back, .lp-close, .lp-lang-btn { min-height: 40px; }
        }
        @media (max-width: 639px) {
          .lp-wrap { padding-left: 1rem; padding-right: 1rem; }
          .lp-hero { padding: 2.5rem 0 2rem; }
          .lp-hero h1 { font-size: 26px; }
          .lp-steps { grid-template-columns: minmax(0, 1fr); }
          .lp-step-head { flex-direction: row; align-items: center; gap: 0.5rem; }
          .lp-brand-motto { display: none; }
          .lp-modal-body { padding: 1rem; }
          .lp-kv { grid-template-columns: minmax(0, 1fr); gap: 0 0; }
          .lp-kv dd { margin-bottom: 0.4rem; }
        }
      `}</style>

      {/* Top bar: brand and the language switch (EN / CA) */}
      <header className="lp-wrap lp-top">
        <div className="lp-brand">
          <img
            src={`${import.meta.env.BASE_URL}zertifier-z.png`}
            alt=""
            style={{ width: '24px', height: '24px', objectFit: 'contain', display: 'block', flexShrink: 0 }}
          />
          <span className="lp-brand-name">SignerApp</span>
          <span className="lp-brand-motto">{t.brandMotto}</span>
        </div>
        {/* Both languages, the current one highlighted, so the switch never reads as the page's language. */}
        <div className="lp-lang" role="group" aria-label={t.langGroup}>
          <Globe size={14} aria-hidden="true" />
          {[['en', 'EN', 'English'], ['ca', 'CA', 'Català']].map(([code, short, name]) => (
            <button
              key={code}
              type="button"
              id={`btn-lang-${code}`}
              lang={code}
              title={name}
              aria-label={name}
              aria-pressed={lang === code}
              onClick={() => setLang(code)}
              className={lang === code ? 'lp-lang-btn is-current' : 'lp-lang-btn'}
            >
              {short}
            </button>
          ))}
        </div>
      </header>

      <main className="lp-wrap flex-1">
        {/* Hero: one title, one sentence, one action */}
        <section className="lp-hero">
          <h1>
            <span>{keepWhole(t.heroPrefix)}</span>{' '}
            <span>{keepWhole(t.heroHighlight)}</span>
          </h1>
          <p>{t.heroSubtitle}</p>
          <button
            type="button"
            id="btn-open-connect-modal"
            onClick={openConnectModal}
            className="btn-primary lp-cta"
          >
            <span>{t.connectBtn}</span>
            <ArrowRight size={16} />
          </button>
        </section>

        {/* The four steps */}
        <ol className="lp-steps">
          {steps.map(({ Icon, title, desc }) => (
            <li key={title} className="card lp-step">
              <div className="lp-step-head">
                <Icon size={16} className="lp-step-icon" aria-hidden="true" />
                <h3 className="lp-step-title">{title}</h3>
              </div>
              <p className="lp-step-desc">{desc}</p>
            </li>
          ))}
        </ol>

        {/* Supported frameworks: one muted line */}
        <p className="lp-std">{t.frameworks}</p>
      </main>

      <footer className="lp-wrap lp-footer">
        <p>{t.footerText} · <a href="/specs" className="lp-footer-link">{t.specs}</a> · <a href="/changelog" className="lp-footer-link">{t.changelog}</a></p>
      </footer>

      {/* ======================================================== */}
      {/* MODAL: Identity Onboarding ("Connect Identity")          */}
      {/* ======================================================== */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          {/* Backdrop */}
          <div onClick={closeConnectModal} className="absolute inset-0 lp-backdrop"></div>

          {/* Modal Box */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="lp-modal relative z-10 flex flex-col w-full max-w-md overflow-hidden max-h-[90vh] max-lg:!max-h-[90dvh]"
          >
            <div className="lp-modal-head">
              <h3 className="card-title">Connect identity</h3>
              <button
                type="button"
                onClick={closeConnectModal}
                aria-label="Close"
                className="btn-ghost lp-close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="lp-modal-body">
              {modalView === 'select' ? (
                <div className="lp-stack">
                  {errorBox}
                  {/* Gaia-X Terms and Conditions (D3): unticked by default; the login options below stay greyed out until it is ticked */}
                  <label htmlFor="login-terms-accepted" className="lp-terms">
                    <input
                      id="login-terms-accepted"
                      type="checkbox"
                      checked={Boolean(termsAccepted)}
                      onChange={(e) => setTermsAccepted?.(e.target.checked)}
                      className="lp-check"
                    />
                    <span>
                      <strong>I accept the Gaia-X Terms and Conditions</strong> for the credentials
                      my organisation signs in this session. Tick it to choose how to log in.
                    </span>
                  </label>
                  {/* Every login option is disabled (a disabled fieldset disables its buttons) until the terms are accepted */}
                  <fieldset
                    id="login-options"
                    disabled={!termsAccepted}
                    className="m-0 p-0 border-0 min-w-0 w-full"
                    style={{ opacity: termsAccepted ? 1 : 0.45, filter: termsAccepted ? 'none' : 'grayscale(1)', pointerEvents: termsAccepted ? 'auto' : 'none', transition: 'opacity 0.2s, filter 0.2s' }}
                  >
                    <div className="lp-options">
                      {/* MetaMask */}
                      <button
                        id="tile-metamask"
                        type="button"
                        onClick={() => handleExtensionLogin('metamask', 'select')}
                        className="lp-option"
                      >
                        {optionBody(<Wallet size={20} />, 'MetaMask wallet')}
                      </button>

                      {/* Passkey (needs WebAuthn PRF, J23) */}
                      {prfAvailable ? (
                        <button
                          id="tile-passkey"
                          type="button"
                          onClick={() => handlePasskeyLogin('passkey', 'select')}
                          className="lp-option"
                        >
                          {optionBody(<Fingerprint size={20} />, 'Passkey session')}
                        </button>
                      ) : (
                        <div id="tile-passkey" aria-disabled="true" className="lp-option is-disabled" title="Passkey session — this browser does not offer the WebAuthn PRF extension">
                          {optionBody(<Fingerprint size={20} />, 'Passkey session', 'Needs a browser with passkey PRF support', 'Not supported here')}
                        </div>
                      )}

                      {/* Keystore */}
                      <button
                        id="tile-keystore"
                        type="button"
                        onClick={() => showView('keystore')}
                        className="lp-option"
                      >
                        {optionBody(<FileKey size={20} />, 'Keystore backup file')}
                      </button>

                      {/* Trezor (his panel, now reachable): a hardware account inside a browser wallet */}
                      <button
                        id="tile-trezor"
                        type="button"
                        onClick={() => showView('trezor')}
                        className="lp-option"
                      >
                        {optionBody(<Usb size={20} />, 'Trezor hardware wallet')}
                      </button>

                      {/* TPM (his panel, now reachable): this device's platform passkey */}
                      {prfAvailable && platformAvailable ? (
                        <button
                          id="tile-tpm"
                          type="button"
                          onClick={() => showView('tpm')}
                          className="lp-option"
                        >
                          {optionBody(<Cpu size={20} />, 'TPM 2.0 device passkey')}
                        </button>
                      ) : (
                        <div id="tile-tpm" aria-disabled="true" className="lp-option is-disabled" title="TPM 2.0 device passkey — needs this device's passkey with the WebAuthn PRF extension">
                          {optionBody(<Cpu size={20} />, 'TPM 2.0 device passkey', "Needs this device's passkey with PRF support", 'Not supported here')}
                        </div>
                      )}

                      {/* EUDI Wallet Europa (Coming Soon - Disabled) */}
                      <div className="lp-option is-disabled" title="EUDI Wallet Europa — Coming soon">
                        {optionBody(
                          <svg viewBox="0 0 60 60" width="22" height="22" aria-label="EU Stars Emblem">
                            {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => {
                              const rad = (deg * Math.PI) / 180;
                              return <circle key={deg} cx={30 + 22 * Math.sin(rad)} cy={30 - 22 * Math.cos(rad)} r="3.6" fill="currentColor" />;
                            })}
                          </svg>,
                          'EUDI Wallet Europa',
                          'European Digital Identity Wallet (eIDAS 2.0)',
                          'Coming soon'
                        )}
                      </div>
                    </div>
                  </fieldset>
                </div>
              ) : modalView === 'picker' ? (
                <div className="lp-stack">
                  {backButton(() => showView(pickerKind === 'trezor' ? 'trezor' : 'select'))}
                  <div className="lp-heading">
                    <h3 className="card-title">Choose your browser wallet</h3>
                    <p className="hint">
                      {pickerKind === 'trezor'
                        ? 'Pick the wallet that holds your Trezor or Ledger account. It asks you to share the address and sign one login message.'
                        : 'Several wallets are installed. The one you pick asks you to share your address and sign one login message.'}
                    </p>
                  </div>
                  {errorBox}
                  <div className="lp-options">
                    {walletChoices.map((w) => (
                      <button
                        key={w.uuid}
                        type="button"
                        onClick={() => runLogin(pickerKind === 'trezor' ? 'trezor' : 'select', () => connect(pickerKind, { uuid: w.uuid }))}
                        className="lp-option"
                      >
                        {optionBody(
                          safeIcon(w.icon) ? <img src={safeIcon(w.icon)} alt="" /> : <Wallet size={20} />,
                          w.name || 'Browser wallet',
                          w.rdns ? <span className="mono-id">{w.rdns}</span> : null
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              ) : modalView === 'passkey-notice' ? (
                <div className="lp-stack">
                  {backButton(() => showView(passkeyKind === 'tpm' ? 'tpm' : 'select'))}
                  <div className="lp-heading">
                    <h3 className="card-title">Create a passkey wallet</h3>
                    <p className="hint">
                      {passkeyKind === 'tpm' ? "This device's passkey (TPM / platform authenticator)" : 'A passkey on this device or a security key'}
                    </p>
                  </div>
                  <div className="status-warn">
                    <ShieldAlert size={15} className="shrink-0" style={{ marginTop: '1px' }} />
                    <span>{passkeyWalletNotice || 'The wallet key is kept, encrypted under your passkey, only in this browser. Download a keystore backup of this wallet before you send funds to it.'}</span>
                  </div>
                  <details className="details">
                    <summary>Details</summary>
                    <p className="hint">
                      A new random wallet key is made in this page and sealed under your passkey. Your browser asks you to
                      create the passkey and confirm with your PIN or biometrics. After logging in, use{' '}
                      <strong>Backup</strong> in the header to download a keystore backup.
                    </p>
                  </details>
                  {errorBox}
                  <button
                    type="button"
                    id="btn-create-passkey-wallet"
                    onClick={() => handlePasskeyLogin(passkeyKind, 'passkey-notice', { confirmed: true })}
                    className="btn-primary lp-block"
                  >
                    {passkeyKind === 'tpm' ? <Cpu size={15} /> : <Fingerprint size={15} />}
                    I understand: create the passkey wallet
                  </button>
                </div>
              ) : modalView === 'trezor' ? (
                <div className="lp-stack">
                  {backButton(() => showView('select'))}
                  <div className="lp-heading">
                    <h3 className="card-title">Connect Trezor cold wallet</h3>
                    <p className="hint">Use your Trezor or Ledger as a hardware account in MetaMask, Rabby or Frame.</p>
                  </div>
                  <details className="details">
                    <summary>How it works</summary>
                    <ol className="lp-ol hint">
                      <li>Connecta el Trezor (o Ledger) per cable USB i afegeix-lo com a compte de maquinari a MetaMask, Rabby o Frame.</li>
                      <li>Fes clic a <strong>&quot;Connect Trezor via your wallet&quot;</strong>.</li>
                      <li>Tria el compte al teu wallet. Per iniciar sessió no es signa res: el dispositiu només et demanarà confirmació quan enviïs una transacció.</li>
                    </ol>
                    <dl className="lp-kv">
                      <dt>Device protocol</dt>
                      <dd>Browser wallet (EIP-6963 / EIP-1193)</dd>
                      <dt>Account</dt>
                      <dd>Chosen in your wallet</dd>
                      <dt>Key protection</dt>
                      <dd>Key stays on the device (you confirm on it)</dd>
                    </dl>
                  </details>
                  {errorBox}
                  <button
                    type="button"
                    id="btn-connect-trezor"
                    disabled={isTrezorConnecting}
                    onClick={async () => {
                      setIsTrezorConnecting(true);
                      try {
                        await handleExtensionLogin('trezor', 'trezor');
                      } finally {
                        setIsTrezorConnecting(false);
                      }
                    }}
                    className="btn-primary lp-block"
                  >
                    {isTrezorConnecting ? (
                      <>
                        <RefreshCw className="animate-spin" size={14} />
                        Waiting for your wallet...
                      </>
                    ) : (
                      <>
                        <Usb size={15} />
                        Connect Trezor via your wallet
                      </>
                    )}
                  </button>
                </div>
              ) : modalView === 'tpm' ? (
                <div className="lp-stack">
                  {backButton(() => showView('select'))}
                  <div className="lp-heading">
                    <h3 className="card-title">Authenticate with TPM 2.0</h3>
                    <p className="hint">This device&apos;s platform passkey (Windows Hello, Touch ID, Android screen lock).</p>
                  </div>
                  <details className="details">
                    <summary>Details</summary>
                    <dl className="lp-kv">
                      <dt>Authenticator</dt>
                      <dd>Platform passkey (WebAuthn PRF)</dd>
                      <dt>User verification</dt>
                      <dd>PIN or biometrics at every login</dd>
                      <dt>Wallet key</dt>
                      <dd>Random key, encrypted in this browser under the passkey</dd>
                    </dl>
                  </details>
                  {errorBox}
                  <button
                    type="button"
                    id="btn-connect-tpm"
                    disabled={isTpmConnecting || !prfAvailable || !platformAvailable}
                    onClick={async () => {
                      setIsTpmConnecting(true);
                      try {
                        await handlePasskeyLogin('tpm', 'tpm');
                      } finally {
                        setIsTpmConnecting(false);
                      }
                    }}
                    className="btn-primary lp-block"
                  >
                    {isTpmConnecting ? (
                      <>
                        <RefreshCw className="animate-spin" size={14} />
                        Waiting for your device passkey...
                      </>
                    ) : (
                      <>
                        <Cpu size={15} />
                        Authenticate with device passkey (TPM)
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <div className="lp-stack">
                  {backButton(() => {
                    showView('select');
                    setPassword('');
                    setConfirmPassword('');
                    setKeystoreFileName('');
                    setKeystoreJson('');
                  })}

                  <h3 className="card-title">Connect with keystore</h3>

                  {/* Tabs */}
                  <div className="lp-tabs">
                    <button
                      type="button"
                      onClick={() => { setKeystoreTab('import'); setErrorMessage(''); setSuccessMessage(''); }}
                      className={`lp-tab${keystoreTab === 'import' ? ' is-active' : ''}`}
                    >
                      Import keystore
                    </button>
                    <button
                      type="button"
                      onClick={() => { setKeystoreTab('create'); setErrorMessage(''); setSuccessMessage(''); }}
                      className={`lp-tab${keystoreTab === 'create' ? ' is-active' : ''}`}
                    >
                      Create keystore
                    </button>
                  </div>

                  {errorBox}

                  {successMessage && (
                    <div className="status-ok">
                      <CheckCircle size={15} className="shrink-0" style={{ marginTop: '1px' }} />
                      <span>{successMessage}</span>
                    </div>
                  )}

                  {isProcessing ? (
                    <div className="lp-processing">
                      <RefreshCw className="animate-spin" size={24} />
                      <span className="hint">
                        {keystoreTab === 'create' ? 'Encrypting and downloading locally...' : 'Decrypting keystore locally...'}
                      </span>
                    </div>
                  ) : (
                    <>
                      {keystoreTab === 'import' ? (
                        <form onSubmit={handleImportKeystore} className="lp-stack">
                          <div>
                            <label className="form-label">Keystore file</label>
                            <input
                              type="file"
                              onChange={handleFileChange}
                              className="hidden"
                              id="keystore-file-input"
                              accept="*"
                            />
                            <label htmlFor="keystore-file-input" className="lp-file">
                              <Upload size={16} className="shrink-0" />
                              <span>{keystoreFileName ? keystoreFileName : 'Select keystore file'}</span>
                            </label>
                          </div>

                          <div>
                            <label className="form-label">Keystore password</label>
                            <div className="relative">
                              <input
                                type={showPassword ? 'text' : 'password'}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Enter your password"
                                className="form-input lp-pass"
                              />
                              <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                className="lp-eye"
                              >
                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </div>
                          </div>

                          <button type="submit" className="btn-primary lp-block">
                            <Lock size={15} />
                            Unlock & connect
                          </button>
                        </form>
                      ) : (
                        <form onSubmit={handleCreateKeystore} className="lp-stack">
                          <div className="status-warn">
                            <ShieldAlert size={15} className="shrink-0" style={{ marginTop: '1px' }} />
                            <span>If you forget this password, the wallet cannot be recovered. It is encrypted in your browser.</span>
                          </div>

                          <div>
                            <label className="form-label">New password</label>
                            <div className="relative">
                              <input
                                type={showPassword ? 'text' : 'password'}
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Minimum 12 characters"
                                className="form-input lp-pass"
                              />
                              <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                className="lp-eye"
                              >
                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </div>
                            {strength && (
                              <span className="hint block mt-1.5">
                                Strength: {strength.label}
                                {strength.reasons[0] ? ` · ${strength.reasons[0]}` : ''}
                              </span>
                            )}
                          </div>

                          <div>
                            <label className="form-label">Confirm password</label>
                            <input
                              type="password"
                              value={confirmPassword}
                              onChange={(e) => setConfirmPassword(e.target.value)}
                              placeholder="Repeat password"
                              className="form-input"
                            />
                          </div>

                          <button type="submit" className="btn-primary lp-block">
                            <Download size={15} />
                            Generate & download keystore
                          </button>
                        </form>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default LandingPage;
