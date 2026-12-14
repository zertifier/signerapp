// Josep's landing page and "Connect Identity" modal (b4290ec), restored by P1 (docs/RESTORE-SPEC.md
// D1, D2, D3, §9.1 S1-S10). Every login is a real wallet identity and none asks for a signature (I1):
// MetaMask and Trezor connect an EIP-6963 browser wallet (eth_requestAccounts + eth_chainId),
// Passkey and TPM open a software wallet sealed under a WebAuthn PRF passkey, Keystore opens or
// creates his keystore file. The Gaia-X Terms and Conditions box only records the acceptance for
// this session (signing needs it, logging in does not); nothing is signed here.
import React, { useState } from 'react';
import {
  ShieldAlert, ArrowRight, Fingerprint, Key, Upload, Download, ArrowLeft, Eye,
  EyeOff, Lock, RefreshCw, X, Wallet, AlertCircle, ShieldCheck,
  Cpu, Usb, Shield, CheckCircle, Code2, Copy, Check, Globe, FileText
} from 'lucide-react';
import { useApp } from '../context/AppContext';

// His sample, with the ids of the one-set-per-domain layout (https://<domain>/.well-known/, did:web:<domain>).
const LOIRE_SD_SCHEMA_JSON = `{
  "@context": [
    "https://www.w3.org/ns/credentials/v2",
    "https://w3id.org/gaia-x/2.5.0#",
    {
      "schema": "https://schema.org/",
      "vcard": "http://www.w3.org/2006/vcard/ns#"
    }
  ],
  "id": "https://zertifier.com/.well-known/legalPerson.jwt",
  "type": ["VerifiableCredential", "gx:LegalPerson"],
  "issuer": "did:web:zertifier.com",
  "validFrom": "2026-11-30T09:56:22Z",
  "validUntil": "2027-05-14T06:28:10Z",
  "credentialSubject": {
    "id": "https://zertifier.com/.well-known/legalPerson.jwt#cs",
    "type": "gx:LegalPerson",
    "schema:name": "Zertifier S.L.",
    "gx:headquartersAddress": {
      "type": "gx:Address",
      "gx:countryCode": "ES",
      "vcard:locality": "Cornellà del Terri"
    },
    "gx:legalAddress": {
      "type": "gx:Address",
      "gx:countryCode": "ES",
      "vcard:locality": "Cornellà del Terri"
    },
    "gx:registrationNumber": {
      "id": "https://zertifier.com/.well-known/legalRegistrationNumber.jwt#cs"
    }
  }
}`;

const translations = {
  en: {
    statusPill: "Gaia-X Danube Architecture Compliant (v3 + v2)",
    trustPortalBtn: "Trust Anchor Portal",
    brandMotto: "by Zertifier",
    heroPrefix: "Your Gateway to",
    heroHighlight: "Sovereign Identity & Data Spaces",
    heroSubtitle: "Transform enterprise EV-SSL certificates into sovereign W3C did:web identities, back up your keys encrypted on a smart contract, and issue verifiable credentials compliant with Gaia-X Danube, signed with your certificate's own key.",
    connectBtn: "Connect Identity",
    viewSpecBtn: "Inspect Danube SD (JSON-LD)",
    sectionTag: "WHAT DOES SIGNERAPP DO?",
    sectionTitle: "Three Pillars of Sovereign Trust & Interoperability",
    sectionDesc: "A complete toolkit connecting enterprise trust, Web3 cryptography, and European federated data ecosystems.",
    
    // Step 1
    card1Category: "STEP 1",
    card1Title: "1) Identity & Keys",
    card1Desc: "Sign in (Passkey, Keystore, or Web3) and generate or link your private cryptographic keys.",

    // Step 2
    card2Category: "STEP 2",
    card2Title: "2) Corporate Data & DID",
    card2Desc: "Upload your X.509 certificate to extract legal company data (VAT ID, company name) and publish the did.json file to your corporate web server.",

    // Step 3
    card3Category: "STEP 3",
    card3Title: "3) Signature & Credentials",
    card3Desc: "Sign official Gaia-X terms and conditions and generate your verifiable credentials with your certificate's own key.",

    // Step 4
    card4Category: "STEP 4",
    card4Title: "4) Presentation & Compliance",
    card4Desc: "Bundle credentials into a Verifiable Presentation (VP) and submit it to a Danube v3 Compliance Dispatcher or GXDCH v2 to obtain the compliance credential.",

    framework1: "Gaia-X Trust Framework CD4.0.0",
    framework2: "Danube Architecture (v3 + v2)",
    framework3: "W3C Verifiable Credentials & VP",
    framework4: "did:web",
    framework5: "Encrypted Key Backup on Gnosis",
    framework6: "EV-SSL (ES384) & eIDAS Compliant",

    footerText: "© 2026 SignerApp Platform by Zertifier · Enabling decentralized sovereign identity and trust for European Data Spaces.",
    specDesc: "This is the W3C Verifiable Credentials schema used by SignerApp under the Gaia-X Danube architecture (2.5.0#):",
    copyBtnLabel: "Copy JSON-LD",
    toastCopied: "JSON-LD copied to clipboard!",
    langToggle: "Català"
  },
  ca: {
    statusPill: "Compliment Arquitectura Gaia-X Danube (v3 + v2)",
    trustPortalBtn: "Portal Trust Anchor",
    brandMotto: "per Zertifier",
    heroPrefix: "La teva porta d'accés a la",
    heroHighlight: "Identitat Sobirana i Espais de Dades",
    heroSubtitle: "Transforma certificats corporatius EV-SSL en identitats sobiranes W3C did:web, fes una còpia xifrada de les teves claus en un smart contract i emet credencials verificables conformes amb Gaia-X Danube, signades amb la clau del teu certificat.",
    connectBtn: "Connectar Identitat",
    viewSpecBtn: "Inspeccionar SD Danube (JSON-LD)",
    sectionTag: "QUÈ FA LA PLATAFORMA SIGNERAPP?",
    sectionTitle: "Els tres pilars de confiança sobirana i interoperabilitat",
    sectionDesc: "Una solució completa per unir confiança corporativa, criptografia Web3 i l'ecosistema federat europeu d'espais de dades.",
    
    // Step 1
    card1Category: "PAS 1",
    card1Title: "1) Identitat i Claus",
    card1Desc: "Iniciar sessió (Passkey, Keystore o Web3) i generar o vincular les claus privades.",

    // Step 2
    card2Category: "PAS 2",
    card2Title: "2) Dades Corporatives i DID",
    card2Desc: "Pujar el certificat X.509 per extreure les dades legals (VATID, raó social) i publicar el fitxer did.json al servidor web corporatiu.",

    // Step 3
    card3Category: "PAS 3",
    card3Title: "3) Signatura i Credencials",
    card3Desc: "Signar els termes oficials de Gaia-X i generar les credencials verificables amb la clau del teu certificat.",

    // Step 4
    card4Category: "PAS 4",
    card4Title: "4) Presentació i Compliance",
    card4Desc: "Agrupar les credencials en una Presentació Verificable (VP) i enviar-la al Compliance Dispatcher v3 o GXDCH v2 per obtenir la credencial de compliance.",

    framework1: "Gaia-X Trust Framework CD4.0.0",
    framework2: "Arquitectura Danube (v3 + v2)",
    framework3: "Credencials Verificables W3C i VP",
    framework4: "did:web",
    framework5: "Còpia xifrada de claus a Gnosis",
    framework6: "Conforme a EV-SSL (ES384) i eIDAS",

    footerText: "© 2026 Plataforma SignerApp per Zertifier · Habilitant identitat sobirana i confiança descentralitzada per als Espais de Dades europeus.",
    specDesc: "Aquest és l'esquema de credencials verificables W3C utilitzat per SignerApp sota l'arquitectura Gaia-X Danube (2.5.0#):",
    copyBtnLabel: "Copiar JSON-LD",
    toastCopied: "JSON-LD copiat al porta-retalls!",
    langToggle: "English"
  }
};

// App.jsx shows his "Pending signature acceptance" overlay over the dashboard while a wallet or
// passkey prompt is open, so this page is unmounted until the prompt ends. What the modal showed,
// and the error a failed login left, are kept here and shown again when the page comes back.
// Nothing secret is kept: a view name, a login kind and a message.
const loginResume = { open: false, view: 'select', error: '', passkeyKind: 'passkey' };

function remember(patch) {
  Object.assign(loginResume, patch);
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

// The disabled look of his EUDI tile, for the tiles this browser cannot use.
const disabledTileStyle = {
  cursor: 'not-allowed',
  opacity: 0.72,
  position: 'relative',
  background: '#f8fafc',
  border: '1px solid #e2e8f0',
  borderRadius: '20px',
  padding: '1.5rem 1rem',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  width: '100%',
  textAlign: 'center',
  userSelect: 'none',
  boxShadow: 'none'
};

const disabledBadgeStyle = {
  position: 'absolute',
  top: '10px',
  right: '10px',
  fontSize: '0.60rem',
  fontWeight: '800',
  padding: '0.2rem 0.55rem',
  borderRadius: '999px',
  background: 'rgba(245, 158, 11, 0.15)',
  color: '#d97706',
  border: '1px solid rgba(245, 158, 11, 0.35)',
  textTransform: 'uppercase',
  letterSpacing: '0.04em'
};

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
  const [isSpecModalOpen, setIsSpecModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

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
  // Once per render (the common-password check is not free): the strength line and the Create check.
  const strength = keystoreTab === 'create' && password && typeof passphraseStrength === 'function'
    ? passphraseStrength(password) : null;

  const toggleLanguage = () => {
    setLang((prev) => (prev === 'en' ? 'ca' : 'en'));
  };

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage('');
    }, 3000);
  };

  const handleCopySpecJson = () => {
    navigator.clipboard.writeText(LOIRE_SD_SCHEMA_JSON);
    showToast(t.toastCopied);
  };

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

  return (
    <div className="signerapp-landing min-h-screen text-slate-800 flex flex-col justify-between selection:bg-blue-100 selection:text-blue-900 font-sans antialiased w-full relative overflow-x-hidden">
      <style>{`
        .signerapp-landing {
          background-color: #f8fafc;
          background-image: 
            radial-gradient(at 50% 0%, rgba(224, 238, 255, 0.7) 0px, transparent 60%),
            radial-gradient(at 100% 30%, rgba(238, 242, 255, 0.6) 0px, transparent 40%),
            radial-gradient(at 0% 40%, rgba(239, 246, 255, 0.6) 0px, transparent 40%);
          background-repeat: no-repeat;
          background-attachment: fixed;
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        }
        .signerapp-landing *,
        .signerapp-landing ::before,
        .signerapp-landing ::after {
          border-width: 0;
          border-style: solid;
          border-color: #e2e8f0;
        }
        .signerapp-landing h1,
        .signerapp-landing h2,
        .signerapp-landing h3,
        .signerapp-landing h4 {
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        }
        .signerapp-landing a {
          color: inherit;
          text-decoration: none;
        }
        .signerapp-landing button {
          font-family: inherit;
          cursor: pointer;
          background-color: transparent;
        }
        .signerapp-landing .brand-btn-gradient {
          background: linear-gradient(98deg, #0284c7 0%, #2563eb 52%, #6366f1 100%);
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
        }
        .signerapp-landing .brand-btn-gradient:hover {
          background: linear-gradient(98deg, #0369a1 0%, #1d4ed8 52%, #4f46e5 100%);
          transform: translateY(-1px);
        }
        .signerapp-landing .modal-backdrop {
          background: rgba(15, 23, 42, 0.45);
          backdrop-filter: blur(8px);
          -webkit-backdrop-filter: blur(8px);
        }
        .signerapp-landing .zx-mosaic-card {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          width: 100%;
          padding: 1.5rem 1rem;
          background: #ffffff;
          border: 1px solid #e2e8f0;
          border-radius: 20px;
          cursor: pointer;
          text-align: center;
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
          box-sizing: border-box;
          box-shadow: 0 4px 15px -3px rgba(15, 23, 42, 0.05);
        }
        .signerapp-landing .zx-mosaic-card:hover {
          transform: translateY(-3px);
          box-shadow: 0 12px 25px -5px rgba(37, 99, 235, 0.12);
          border-color: #3b82f6;
          background: linear-gradient(180deg, #ffffff 0%, #f8faff 100%);
        }
        .signerapp-landing .zx-option-icon-wrapper {
          width: 52px;
          height: 52px;
          border-radius: 14px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .signerapp-landing .zx-option-title {
          font-weight: 800;
          font-size: 1.05rem;
          color: #0f172a;
          letter-spacing: -0.02em;
        }
      `}</style>

      {/* Language toggle (EN / CA) */}
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 pt-4 flex justify-end shrink-0">
        <button
          type="button"
          id="btn-toggle-language"
          onClick={toggleLanguage}
          title="English / Català"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-slate-600 bg-white/80 border border-slate-200/80 shadow-sm hover:border-blue-300 hover:text-blue-700 transition"
        >
          <Globe className="w-3.5 h-3.5" />
          <span>{t.langToggle}</span>
        </button>
      </div>

      {/* Main Hero Container */}
      <main className="w-full max-w-7xl mx-auto px-4 sm:px-6 py-6 flex-1 flex flex-col items-center justify-center text-center">

        {/* Big Stylized Brand Logo: Full name SignerApp with vibrant cyan-blue-violet gradient */}
        <div className="mb-4 relative flex flex-col items-center">
          <div className="inline-flex items-center justify-center relative select-none">
            <h2 className="text-5xl md:text-7xl font-black tracking-tight flex items-center leading-tight pt-1 pb-2">
              <span className="bg-gradient-to-r from-sky-500 via-blue-600 to-indigo-600 bg-clip-text text-transparent inline-block pb-2">Signer</span>
              <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 bg-clip-text text-transparent inline-block pb-2">App</span>
            </h2>
            {/* Subtle back glow */}
            <div className="absolute -inset-6 bg-gradient-to-r from-sky-400/15 via-blue-500/15 to-purple-500/15 blur-2xl rounded-full -z-10 pointer-events-none"></div>
          </div>
          
          {/* Brand Subtitle / Naming rationale pill */}
          <div className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold text-slate-500 bg-white/80 border border-slate-200/80 shadow-sm backdrop-blur">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-600"></span>
            <span className="tracking-wide">{t.brandMotto}</span>
          </div>
        </div>

        {/* Hero Title & Explanations */}
        <div className="max-w-2xl mx-auto mb-6">
          <h1 className="text-lg md:text-2xl font-bold text-slate-800 tracking-tight leading-snug">
            <span>{t.heroPrefix}</span>{' '}
            <span className="bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 bg-clip-text text-transparent font-extrabold">
              {t.heroHighlight}
            </span>
          </h1>
          <p className="mt-2 text-xs md:text-sm text-slate-500 font-normal leading-relaxed max-w-xl mx-auto">
            {t.heroSubtitle}
          </p>
        </div>

        {/* Main CTA Button & Secondary Spec Inspector */}
        <div className="mb-8 flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            id="btn-open-connect-modal"
            onClick={openConnectModal}
            className="brand-btn-gradient group px-8 py-3.5 rounded-2xl text-white font-medium text-base shadow-glow flex items-center gap-3 cursor-pointer"
          >
            <Wallet className="w-5 h-5 text-sky-200" />
            <span className="font-bold tracking-wide">{t.connectBtn}</span>
            <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
          </button>
          <button
            id="btn-open-spec-modal"
            type="button"
            onClick={() => setIsSpecModalOpen(true)}
            className="px-6 py-3.5 rounded-2xl text-slate-700 font-semibold text-sm bg-white/90 border border-slate-200/80 shadow-sm hover:border-blue-300 hover:text-blue-700 flex items-center gap-2 transition"
          >
            <Code2 className="w-4 h-4 text-blue-600" />
            <span>{t.viewSpecBtn}</span>
          </button>
        </div>

        {/* 4 Step Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 xl:gap-5 w-full text-left">
          
          {/* Card 1: Identitat i Claus */}
          <div className="bg-white/95 rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-card hover:shadow-soft hover:border-sky-300 transition-all duration-300 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3.5">
                <div className="w-10 h-10 rounded-xl bg-sky-100/70 text-sky-600 flex items-center justify-center">
                  <Key className="w-5 h-5" />
                </div>
                <span className="text-[10px] font-bold tracking-wider uppercase text-sky-700 bg-sky-50 border border-sky-200/60 px-2.5 py-0.5 rounded-full">
                  {t.card1Category}
                </span>
              </div>
              <h3 className="text-[15px] sm:text-base font-bold text-slate-900 tracking-tight whitespace-nowrap">{t.card1Title}</h3>
              <p className="mt-2 text-xs md:text-sm leading-relaxed text-slate-600">
                {t.card1Desc}
              </p>
            </div>
          </div>

          {/* Card 2: Dades Corporatives i DID */}
          <div className="bg-white/95 rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-card hover:shadow-soft hover:border-blue-300 transition-all duration-300 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3.5">
                <div className="w-10 h-10 rounded-xl bg-blue-100/70 text-blue-600 flex items-center justify-center">
                  <Globe className="w-5 h-5" />
                </div>
                <span className="text-[10px] font-bold tracking-wider uppercase text-blue-700 bg-blue-50 border border-blue-200/60 px-2.5 py-0.5 rounded-full">
                  {t.card2Category}
                </span>
              </div>
              <h3 className="text-[15px] sm:text-base font-bold text-slate-900 tracking-tight whitespace-nowrap">{t.card2Title}</h3>
              <p className="mt-2 text-xs md:text-sm leading-relaxed text-slate-600">
                {t.card2Desc}
              </p>
            </div>
          </div>

          {/* Card 3: Signatura i Credencials */}
          <div className="bg-white/95 rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-card hover:shadow-soft hover:border-indigo-300 transition-all duration-300 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3.5">
                <div className="w-10 h-10 rounded-xl bg-indigo-100/70 text-indigo-600 flex items-center justify-center">
                  <FileText className="w-5 h-5" />
                </div>
                <span className="text-[10px] font-bold tracking-wider uppercase text-indigo-700 bg-indigo-50 border border-indigo-200/60 px-2.5 py-0.5 rounded-full">
                  {t.card3Category}
                </span>
              </div>
              <h3 className="text-[15px] sm:text-base font-bold text-slate-900 tracking-tight whitespace-nowrap">{t.card3Title}</h3>
              <p className="mt-2 text-xs md:text-sm leading-relaxed text-slate-600">
                {t.card3Desc}
              </p>
            </div>
          </div>

          {/* Card 4: Presentació i Compliance */}
          <div className="bg-white/95 rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-card hover:shadow-soft hover:border-purple-300 transition-all duration-300 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-3.5">
                <div className="w-10 h-10 rounded-xl bg-purple-100/70 text-purple-600 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <span className="text-[10px] font-bold tracking-wider uppercase text-purple-700 bg-purple-50 border border-purple-200/60 px-2.5 py-0.5 rounded-full">
                  {t.card4Category}
                </span>
              </div>
              <h3 className="text-[15px] sm:text-base font-bold text-slate-900 tracking-tight whitespace-nowrap">{t.card4Title}</h3>
              <p className="mt-2 text-xs md:text-sm leading-relaxed text-slate-600">
                {t.card4Desc}
              </p>
            </div>
          </div>

        </div>

        {/* Supported Trust Frameworks Row */}
        <div className="mt-10 pt-6 border-t border-slate-200/60 w-full flex flex-wrap items-center justify-center gap-x-6 gap-y-2.5 text-xs font-semibold text-slate-400 uppercase tracking-wider">
          <span className="flex items-center gap-1.5">
            <CheckCircle className="w-4 h-4 text-emerald-500" /> {t.framework1}
          </span>
          <span className="flex items-center gap-1.5">
            <CheckCircle className="w-4 h-4 text-emerald-500" /> {t.framework2}
          </span>
          <span className="flex items-center gap-1.5">
            <CheckCircle className="w-4 h-4 text-emerald-500" /> {t.framework3}
          </span>
          <span className="flex items-center gap-1.5">
            <CheckCircle className="w-4 h-4 text-emerald-500" /> {t.framework4}
          </span>
          <span className="flex items-center gap-1.5">
            <CheckCircle className="w-4 h-4 text-emerald-500" /> {t.framework5}
          </span>
          <span className="flex items-center gap-1.5">
            <CheckCircle className="w-4 h-4 text-emerald-500" /> {t.framework6}
          </span>
        </div>

      </main>

      {/* Footer Matching Reference Tone */}
      <footer className="w-full py-4 text-center text-xs text-slate-400 font-normal shrink-0">
        <p>{t.footerText}</p>
      </footer>

      {/* ======================================================== */}
      {/* MODAL: Identity Onboarding ("Connect Identity")          */}
      {/* ======================================================== */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5">
          {/* Backdrop */}
          <div onClick={closeConnectModal} className="absolute inset-0 modal-backdrop transition-opacity"></div>

          {/* Modal Box */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative bg-slate-50/95 rounded-3xl shadow-2xl border border-slate-200/80 overflow-hidden z-10 transform transition-all flex flex-col w-full max-w-xl max-h-[90vh]"
          >
            {/* Modal Header */}
            <div className="px-6 py-4 bg-white border-b border-slate-200/70 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3 text-left">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-sm">
                  <Shield className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 leading-none">
                    Signer<span className="text-indigo-600">App</span> Identity Onboarding
                  </h3>
                  <span className="text-xs text-slate-500">
                    Select an identity method to authenticate your organization
                  </span>
                </div>
              </div>
              <button
                onClick={closeConnectModal}
                aria-label="Close"
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className={`p-5 sm:p-6 overflow-y-auto text-left flex-1 flex flex-col ${modalView === 'select' ? '' : 'bg-white'}`}>
              {modalView === 'select' ? (
                <div className="flex flex-col gap-4 w-full">
                {errorMessage && (
                  <div className="p-3 text-xs font-medium bg-red-50 border border-red-200 rounded-xl flex gap-2">
                    <AlertCircle size={14} className="shrink-0 mt-0.5" style={{ color: '#ef4444' }} />
                    <span style={{ color: '#ef4444' }}>{errorMessage}</span>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 w-full">
                  
                  {/* MetaMask */}
                  <button 
                    id="tile-metamask"
                    onClick={() => handleExtensionLogin('metamask', 'select')}
                    className="zx-mosaic-card group"
                  >
                    <div className="zx-option-icon-wrapper shadow-sm mb-3" style={{ overflow: 'hidden', border: '1px solid rgba(0, 0, 0, 0.06)' }}>
                      <img 
                        src={`${import.meta.env.BASE_URL}metamask-logo.png`} 
                        alt="MetaMask Logo" 
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }} 
                      />
                    </div>
                    <div className="zx-option-title">MetaMask Wallet</div>
                  </button>

                  {/* Passkey (needs WebAuthn PRF, J23) */}
                  {prfAvailable ? (
                    <button 
                      id="tile-passkey"
                      onClick={() => handlePasskeyLogin('passkey', 'select')}
                      className="zx-mosaic-card group"
                    >
                      <div className="zx-option-icon-wrapper shadow-sm mb-3" style={{ background: 'rgba(79, 70, 229, 0.08)', border: '1px solid rgba(79, 70, 229, 0.15)' }}>
                        <Fingerprint size={28} style={{ color: '#4f46e5' }} />
                      </div>
                      <div className="zx-option-title">Passkey Session</div>
                    </button>
                  ) : (
                    <div id="tile-passkey" aria-disabled="true" style={disabledTileStyle} title="Passkey Session — this browser does not offer the WebAuthn PRF extension">
                      <div style={disabledBadgeStyle}>Not supported here</div>
                      <div className="zx-option-icon-wrapper shadow-sm mb-3" style={{ background: 'rgba(79, 70, 229, 0.08)', border: '1px solid rgba(79, 70, 229, 0.15)' }}>
                        <Fingerprint size={28} style={{ color: '#94a3b8' }} />
                      </div>
                      <div className="zx-option-title" style={{ color: '#475569' }}>Passkey Session</div>
                      <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginTop: '0.2rem', fontWeight: '500' }}>
                        Needs a browser with passkey PRF support
                      </div>
                    </div>
                  )}

                  {/* Keystore */}
                  <button 
                    id="tile-keystore"
                    onClick={() => showView('keystore')}
                    className="zx-mosaic-card group"
                  >
                    <div className="zx-option-icon-wrapper shadow-sm mb-3" style={{ background: 'rgba(6, 182, 212, 0.08)', border: '1px solid rgba(6, 182, 212, 0.15)' }}>
                      <Key size={28} style={{ color: '#06b6d4' }} />
                    </div>
                    <div className="zx-option-title">Keystore Backup File</div>
                  </button>

                  {/* Trezor (his panel, now reachable): a hardware account inside a browser wallet */}
                  <button 
                    id="tile-trezor"
                    onClick={() => showView('trezor')}
                    className="zx-mosaic-card group"
                  >
                    <div className="zx-option-icon-wrapper shadow-sm mb-3" style={{ overflow: 'hidden', border: '1px solid rgba(0, 0, 0, 0.06)', background: '#ffffff', padding: '6px' }}>
                      <img 
                        src={`${import.meta.env.BASE_URL}trezor-logo.png`} 
                        alt="Trezor Logo" 
                        style={{ width: '100%', height: '100%', objectFit: 'contain' }} 
                      />
                    </div>
                    <div className="zx-option-title">Trezor Hardware Wallet</div>
                  </button>

                  {/* TPM (his panel, now reachable): this device's platform passkey */}
                  {prfAvailable && platformAvailable ? (
                    <button 
                      id="tile-tpm"
                      onClick={() => showView('tpm')}
                      className="zx-mosaic-card group"
                    >
                      <div className="zx-option-icon-wrapper shadow-sm mb-3" style={{ background: 'rgba(99, 102, 241, 0.08)', border: '1px solid rgba(99, 102, 241, 0.15)' }}>
                        <Cpu size={28} style={{ color: '#6366f1' }} />
                      </div>
                      <div className="zx-option-title">TPM 2.0 Device Passkey</div>
                    </button>
                  ) : (
                    <div id="tile-tpm" aria-disabled="true" style={disabledTileStyle} title="TPM 2.0 Device Passkey — needs this device's passkey with the WebAuthn PRF extension">
                      <div style={disabledBadgeStyle}>Not supported here</div>
                      <div className="zx-option-icon-wrapper shadow-sm mb-3" style={{ background: 'rgba(99, 102, 241, 0.08)', border: '1px solid rgba(99, 102, 241, 0.15)' }}>
                        <Cpu size={28} style={{ color: '#94a3b8' }} />
                      </div>
                      <div className="zx-option-title" style={{ color: '#475569' }}>TPM 2.0 Device Passkey</div>
                      <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginTop: '0.2rem', fontWeight: '500' }}>
                        Needs this device&apos;s passkey with PRF support
                      </div>
                    </div>
                  )}

                  {/* EUDI Wallet Europa (Coming Soon - Disabled) */}
                  <div 
                    style={{
                      cursor: 'not-allowed',
                      opacity: 0.72,
                      position: 'relative',
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: '20px',
                      padding: '1.5rem 1rem',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '100%',
                      textAlign: 'center',
                      userSelect: 'none',
                      boxShadow: 'none'
                    }}
                    title="EUDI Wallet Europa — Coming Soon"
                  >
                    <div style={{
                      position: 'absolute',
                      top: '10px',
                      right: '10px',
                      fontSize: '0.60rem',
                      fontWeight: '800',
                      padding: '0.2rem 0.55rem',
                      borderRadius: '999px',
                      background: 'rgba(245, 158, 11, 0.15)',
                      color: '#d97706',
                      border: '1px solid rgba(245, 158, 11, 0.35)',
                      textTransform: 'uppercase',
                      letterSpacing: '0.04em'
                    }}>
                      Coming Soon
                    </div>

                    <div className="zx-option-icon-wrapper shadow-sm mb-3" style={{ overflow: 'hidden', border: '1px solid rgba(0, 51, 153, 0.2)', background: '#003399', padding: '6px' }}>
                      <svg viewBox="0 0 60 60" width="36" height="36" aria-label="EU Stars Emblem">
                        <rect width="60" height="60" rx="10" fill="#003399" />
                        {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((deg) => {
                          const rad = (deg * Math.PI) / 180;
                          const cx = 30 + 18 * Math.sin(rad);
                          const cy = 30 - 18 * Math.cos(rad);
                          return (
                            <circle key={deg} cx={cx} cy={cy} r="2.3" fill="#FFCC00" />
                          );
                        })}
                      </svg>
                    </div>
                    <div className="zx-option-title" style={{ color: '#475569' }}>
                      EUDI Wallet Europa
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginTop: '0.2rem', fontWeight: '500' }}>
                      European Digital Identity Wallet (eIDAS 2.0)
                    </div>
                  </div>

                </div>

                {/* Gaia-X Terms and Conditions (D3): unticked by default, needed to sign, not to log in */}
                <label
                  htmlFor="login-terms-accepted"
                  className="flex items-start gap-2.5 p-3.5 bg-white border border-slate-200/80 rounded-2xl text-xs text-slate-600 leading-relaxed cursor-pointer shadow-sm"
                >
                  <input
                    id="login-terms-accepted"
                    type="checkbox"
                    checked={Boolean(termsAccepted)}
                    onChange={(e) => setTermsAccepted?.(e.target.checked)}
                    className="mt-0.5 shrink-0"
                  />
                  <span>
                    <strong className="text-slate-800">I accept the Gaia-X Terms and Conditions</strong> for the credentials
                    my organisation signs in this session. Not needed to log in: you can also accept them on the Credentials
                    page before signing. Logging in never signs anything.
                  </span>
                </label>
                </div>
              ) : modalView === 'picker' ? (
                <div>
                  <button 
                    onClick={() => showView(pickerKind === 'trezor' ? 'trezor' : 'select')}
                    className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 hover:text-slate-800 mb-5 cursor-pointer bg-slate-100/60 hover:bg-slate-200/60 px-2.5 py-1.5 rounded-lg border border-slate-200/30 transition-all w-fit"
                  >
                    <ArrowLeft size={12} /> Back to options
                  </button>

                  <h3 className="font-bold text-xl text-slate-900 mb-1 tracking-tight">
                    Choose your browser wallet
                  </h3>
                  <p className="text-xs text-slate-500 mb-4">
                    {pickerKind === 'trezor'
                      ? 'Pick the wallet that holds your Trezor or Ledger account. It will only ask you to share the account address.'
                      : 'Several wallets are installed. It will only ask you to share your account address.'}
                  </p>

                  {errorMessage && (
                    <div className="p-3 mb-4 text-xs font-medium bg-red-50 border border-red-200 rounded-xl flex gap-2">
                      <AlertCircle size={14} className="shrink-0 mt-0.5" style={{ color: '#ef4444' }} />
                      <span style={{ color: '#ef4444' }}>{errorMessage}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 w-full">
                    {walletChoices.map((w) => (
                      <button
                        key={w.uuid}
                        type="button"
                        onClick={() => runLogin(pickerKind === 'trezor' ? 'trezor' : 'select', () => connect(pickerKind, { uuid: w.uuid }))}
                        className="zx-mosaic-card group"
                      >
                        <div className="zx-option-icon-wrapper shadow-sm mb-3" style={{ overflow: 'hidden', border: '1px solid rgba(0, 0, 0, 0.06)', background: '#ffffff' }}>
                          {safeIcon(w.icon)
                            ? <img src={safeIcon(w.icon)} alt="" style={{ width: '80%', height: '80%', objectFit: 'contain' }} />
                            : <Wallet size={26} style={{ color: '#2563eb' }} />}
                        </div>
                        <div className="zx-option-title">{w.name || 'Browser wallet'}</div>
                        {w.rdns && <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginTop: '0.2rem', fontWeight: '500' }}>{w.rdns}</div>}
                      </button>
                    ))}
                  </div>
                </div>
              ) : modalView === 'passkey-notice' ? (
                <div>
                  <button 
                    onClick={() => showView(passkeyKind === 'tpm' ? 'tpm' : 'select')}
                    className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 hover:text-slate-800 mb-5 cursor-pointer bg-slate-100/60 hover:bg-slate-200/60 px-2.5 py-1.5 rounded-lg border border-slate-200/30 transition-all w-fit"
                  >
                    <ArrowLeft size={12} /> Back to options
                  </button>

                  <div className="flex items-center gap-3 mb-4">
                    <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl border border-indigo-200/60">
                      {passkeyKind === 'tpm' ? <Cpu size={22} /> : <Fingerprint size={22} />}
                    </div>
                    <div>
                      <h3 className="font-bold text-xl text-slate-900 tracking-tight">
                        Create a passkey wallet
                      </h3>
                      <p className="text-xs text-slate-500">
                        {passkeyKind === 'tpm' ? "This device's passkey (TPM / platform authenticator)" : 'A passkey on this device or a security key'}
                      </p>
                    </div>
                  </div>

                  <div className="p-3.5 mb-4 bg-amber-50/80 border border-amber-200/60 text-amber-800 text-xs leading-relaxed rounded-xl flex gap-2 shadow-sm">
                    <ShieldAlert size={16} className="shrink-0 mt-0.5" />
                    <span>{passkeyWalletNotice || 'The wallet key is kept, encrypted under your passkey, only in this browser. Download a keystore backup of this wallet before you send funds to it.'}</span>
                  </div>

                  <p className="text-xs text-slate-600 mb-4">
                    A new random wallet key is made in this page and sealed under your passkey. Your browser will ask you to
                    create the passkey and confirm with your PIN or biometrics. After logging in, use{' '}
                    <strong>Download keystore backup</strong> in the header.
                  </p>

                  {errorMessage && (
                    <div className="p-3 mb-4 text-xs font-medium bg-red-50 border border-red-200 rounded-xl flex gap-2">
                      <AlertCircle size={14} className="shrink-0 mt-0.5" style={{ color: '#ef4444' }} />
                      <span style={{ color: '#ef4444' }}>{errorMessage}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    id="btn-create-passkey-wallet"
                    onClick={() => handlePasskeyLogin(passkeyKind, 'passkey-notice', { confirmed: true })}
                    className="w-full py-3.5 brand-btn-gradient text-white font-bold rounded-xl text-xs transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    {passkeyKind === 'tpm' ? <Cpu size={15} /> : <Fingerprint size={15} />}
                    I understand: create the passkey wallet
                  </button>
                </div>
              ) : modalView === 'trezor' ? (
                <div>
                  <button 
                    onClick={() => showView('select')}
                    className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 hover:text-slate-800 mb-5 cursor-pointer bg-slate-100/60 hover:bg-slate-200/60 px-2.5 py-1.5 rounded-lg border border-slate-200/30 transition-all w-fit"
                  >
                    <ArrowLeft size={12} /> Back to options
                  </button>
                  
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200/80 shadow-sm shrink-0 bg-white p-1 flex items-center justify-center">
                      <img 
                        src={`${import.meta.env.BASE_URL}trezor-logo.png`} 
                        alt="Trezor Hardware" 
                        style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                      />
                    </div>
                    <div>
                      <h3 className="font-bold text-xl text-slate-900 tracking-tight">
                        Connect Trezor Cold Wallet
                      </h3>
                      <p className="text-xs text-slate-500">Use your Trezor or Ledger as a hardware account in MetaMask, Rabby or Frame</p>
                    </div>
                  </div>

                  {/* Device Visual & Protocol Info Card */}
                  <div className="flex flex-col sm:flex-row gap-3.5 p-3.5 bg-emerald-50/60 border border-emerald-200/60 rounded-2xl my-4 items-center">
                    <div className="w-20 h-20 rounded-xl overflow-hidden border border-slate-200/80 shrink-0 shadow-sm bg-white p-2 flex items-center justify-center">
                      <img 
                        src={`${import.meta.env.BASE_URL}trezor-device.png`} 
                        alt="Trezor Official" 
                        style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                      />
                    </div>
                    <div className="flex-1 w-full text-xs text-slate-700 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-medium border-b border-emerald-100/80 pb-1">
                        <span className="text-slate-500">Device Protocol</span>
                        <span className="font-bold text-emerald-800">Browser wallet (EIP-6963 / EIP-1193)</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-medium border-b border-emerald-100/80 pb-1">
                        <span className="text-slate-500">Account</span>
                        <span className="font-bold text-slate-800">Chosen in your wallet</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-medium">
                        <span className="text-slate-500">Key Protection</span>
                        <span className="font-bold text-emerald-700">Key stays on the device (you confirm on it)</span>
                      </div>
                    </div>
                  </div>

                  {errorMessage && (
                    <div className="p-3 mb-4 text-xs font-medium bg-red-50 border border-red-200 rounded-xl flex gap-2">
                      <AlertCircle size={14} className="shrink-0 mt-0.5" style={{ color: '#ef4444' }} />
                      <span style={{ color: '#ef4444' }}>{errorMessage}</span>
                    </div>
                  )}

                  <div className="space-y-4">
                    <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl text-xs text-slate-600 space-y-1.5">
                      <p className="font-bold text-slate-800 flex items-center gap-1.5">
                        <Usb size={14} className="text-emerald-600" /> Connexió amb Trezor a través del teu wallet:
                      </p>
                      <ol className="list-decimal list-inside space-y-1 text-slate-600 text-[11px]">
                        <li>Connecta el Trezor (o Ledger) per cable USB i afegeix-lo com a compte de maquinari a MetaMask, Rabby o Frame.</li>
                        <li>Fes clic a <strong>"Connect Trezor via your wallet"</strong>.</li>
                        <li>Tria el compte al teu wallet. Per iniciar sessió no es signa res: el dispositiu només et demanarà confirmació quan enviïs una transacció.</li>
                      </ol>
                    </div>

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
                      className="w-full py-3.5 bg-gradient-to-r from-emerald-600 to-teal-700 hover:shadow-lg hover:shadow-emerald-500/20 text-white font-bold rounded-xl text-xs transition-all cursor-pointer flex items-center justify-center gap-2 mt-2"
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
                </div>
              ) : modalView === 'tpm' ? (
                <div>
                  <button 
                    onClick={() => showView('select')}
                    className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 hover:text-slate-800 mb-5 cursor-pointer bg-slate-100/60 hover:bg-slate-200/60 px-2.5 py-1.5 rounded-lg border border-slate-200/30 transition-all w-fit"
                  >
                    <ArrowLeft size={12} /> Back to options
                  </button>
                  
                  <div className="flex items-center gap-3 mb-2">
                    <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl border border-indigo-200/60">
                      <Cpu size={22} />
                    </div>
                    <div>
                      <h3 className="font-bold text-xl text-slate-900 tracking-tight">
                        Authenticate with TPM 2.0
                      </h3>
                      <p className="text-xs text-slate-500">This device&apos;s platform passkey (Windows Hello, Touch ID, Android screen lock)</p>
                    </div>
                  </div>

                  <div className="p-4 bg-indigo-50/50 border border-indigo-200/50 rounded-xl my-4 text-xs text-slate-700 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-medium border-b border-indigo-100/80 pb-2">
                      <span className="text-slate-500">Authenticator</span>
                      <span className="font-bold text-indigo-800">Platform passkey (WebAuthn PRF)</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-medium border-b border-indigo-100/80 pb-2">
                      <span className="text-slate-500">User Verification</span>
                      <span className="font-bold text-emerald-600">PIN or biometrics at every login</span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-medium">
                      <span className="text-slate-500">Wallet Key</span>
                      <span className="font-bold text-slate-800">Random key, encrypted in this browser under the passkey</span>
                    </div>
                  </div>

                  {errorMessage && (
                    <div className="p-3 mb-4 text-xs font-medium bg-red-50 border border-red-200 rounded-xl flex gap-2">
                      <AlertCircle size={14} className="shrink-0 mt-0.5" style={{ color: '#ef4444' }} />
                      <span style={{ color: '#ef4444' }}>{errorMessage}</span>
                    </div>
                  )}

                  <div className="space-y-4">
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
                      className="w-full py-3.5 bg-gradient-to-r from-indigo-600 to-sky-700 hover:shadow-lg hover:shadow-indigo-500/20 text-white font-bold rounded-xl text-xs transition-all cursor-pointer flex items-center justify-center gap-2 mt-2"
                    >
                      {isTpmConnecting ? (
                        <>
                          <RefreshCw className="animate-spin" size={14} />
                          Waiting for your device passkey...
                        </>
                      ) : (
                        <>
                          <Cpu size={15} />
                          Authenticate with Device Passkey (TPM)
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <button 
                    onClick={() => {
                      showView('select');
                      setPassword('');
                      setConfirmPassword('');
                      setKeystoreFileName('');
                      setKeystoreJson('');
                    }}
                    className="flex items-center gap-1.5 text-[10px] font-bold text-slate-500 hover:text-slate-800 mb-5 cursor-pointer bg-slate-100/60 hover:bg-slate-200/60 px-2.5 py-1.5 rounded-lg border border-slate-200/30 transition-all w-fit"
                  >
                    <ArrowLeft size={12} /> Back to options
                  </button>
                  
                  <h3 className="font-bold text-xl text-slate-900 mb-4 tracking-tight">
                    Connect with Keystore
                  </h3>

                  {/* Tabs */}
                  <div className="flex bg-slate-100/80 p-1 rounded-xl mb-5">
                    <button 
                      onClick={() => { setKeystoreTab('import'); setErrorMessage(''); setSuccessMessage(''); }}
                      className={`flex-1 py-2 text-xs font-bold text-center rounded-lg transition-all cursor-pointer ${keystoreTab === 'import' ? 'bg-white text-indigo-600 shadow-sm border border-slate-200/50' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                      Import Keystore
                    </button>
                    <button 
                      onClick={() => { setKeystoreTab('create'); setErrorMessage(''); setSuccessMessage(''); }}
                      className={`flex-1 py-2 text-xs font-bold text-center rounded-lg transition-all cursor-pointer ${keystoreTab === 'create' ? 'bg-white text-indigo-600 shadow-sm border border-slate-200/50' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                      Create Keystore
                    </button>
                  </div>

                  {errorMessage && (
                    <div className="p-3 mb-4 text-xs font-medium bg-red-50 border border-red-200 rounded-xl flex gap-2">
                      <AlertCircle size={14} className="shrink-0 mt-0.5" style={{ color: '#ef4444' }} />
                      <span style={{ color: '#ef4444' }}>{errorMessage}</span>
                    </div>
                  )}
                  
                  {successMessage && (
                    <div className="p-3 mb-4 text-xs font-medium bg-green-50 border border-green-200 rounded-xl flex gap-2">
                      <ShieldCheck size={14} className="shrink-0 mt-0.5" style={{ color: '#10b981' }} />
                      <span style={{ color: '#10b981' }}>{successMessage}</span>
                    </div>
                  )}

                  {isProcessing ? (
                    <div className="flex flex-col items-center justify-center py-8 gap-3">
                      <RefreshCw className="animate-spin text-indigo-600" size={32} />
                      <span className="text-xs font-semibold text-slate-600">
                        {keystoreTab === 'create' ? 'Encrypting and downloading locally...' : 'Decrypting keystore locally...'}
                      </span>
                    </div>
                  ) : (
                    <>
                      {keystoreTab === 'import' ? (
                        <form onSubmit={handleImportKeystore} className="flex flex-col gap-4">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-1.5 uppercase tracking-wider">Keystore File</label>
                            <div className="relative">
                              <input 
                                type="file" 
                                onChange={handleFileChange}
                                className="hidden" 
                                id="keystore-file-input"
                                accept="*"
                              />
                              <label 
                                htmlFor="keystore-file-input"
                                className="flex items-center justify-center gap-2 border border-dashed border-slate-300 hover:border-blue-400 p-4 rounded-xl cursor-pointer bg-slate-50/70 hover:bg-blue-50/40 transition-all shadow-sm"
                              >
                                <Upload size={16} className="text-slate-500" />
                                <span className="text-xs font-semibold text-slate-600 truncate max-w-[250px]">
                                  {keystoreFileName ? keystoreFileName : 'Select KEYSTORE file'}
                                </span>
                              </label>
                            </div>
                          </div>
                          
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-1.5 uppercase tracking-wider">Keystore Password</label>
                            <div className="relative">
                              <input 
                                type={showPassword ? 'text' : 'password'} 
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Enter your password"
                                className="w-full border border-slate-200 p-3.5 rounded-xl pr-10 text-xs bg-white focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all font-sans font-medium"
                              />
                              <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                              >
                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </div>
                          </div>
                          
                          <button 
                            type="submit"
                            className="w-full py-3.5 brand-btn-gradient text-white font-bold rounded-xl text-xs transition-all cursor-pointer flex items-center justify-center gap-2"
                          >
                            <Lock size={14} />
                            Unlock & Connect
                          </button>
                        </form>
                      ) : (
                        <form onSubmit={handleCreateKeystore} className="flex flex-col gap-4">
                          <div className="p-3 bg-amber-50/80 border border-amber-200/60 text-amber-800 text-[10px] leading-relaxed rounded-xl flex gap-2 shadow-sm">
                            <ShieldAlert size={14} className="shrink-0 mt-0.5" />
                            <span>This password is critical. If you forget it, you will not be able to recover the wallet generated below. Everything is encrypted locally in your browser.</span>
                          </div>
                          
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-1.5 uppercase tracking-wider">New Password</label>
                            <div className="relative">
                              <input 
                                type={showPassword ? 'text' : 'password'} 
                                value={password}
                                onChange={(e) => setPassword(e.target.value)}
                                placeholder="Minimum 12 characters"
                                className="w-full border border-slate-200 p-3.5 rounded-xl pr-10 text-xs bg-white focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all font-sans font-medium"
                              />
                              <button
                                type="button"
                                onClick={() => setShowPassword(!showPassword)}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                              >
                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </div>
                            {strength && (
                              <span className="block mt-1.5 text-[10px] font-semibold text-slate-500">
                                Strength: {strength.label}
                                {strength.reasons[0] ? ` · ${strength.reasons[0]}` : ''}
                              </span>
                            )}
                          </div>
                          
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-1.5 uppercase tracking-wider">Confirm Password</label>
                            <input 
                              type="password" 
                              value={confirmPassword}
                              onChange={(e) => setConfirmPassword(e.target.value)}
                              placeholder="Repeat password"
                              className="w-full border border-slate-200 p-3.5 rounded-xl text-xs bg-white focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 transition-all font-sans font-medium"
                            />
                          </div>
                          
                          <button 
                            type="submit"
                            className="w-full py-3.5 brand-btn-gradient text-white font-bold rounded-xl text-xs transition-all cursor-pointer flex items-center justify-center gap-2"
                          >
                            <Download size={14} />
                            Generate & Download KEYSTORE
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

      {/* ======================================================== */}
      {/* MODAL: Technical Self-Description Specification Viewer   */}
      {/* ======================================================== */}
      {isSpecModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div onClick={() => setIsSpecModalOpen(false)} className="absolute inset-0 modal-backdrop"></div>
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden z-10 flex flex-col max-h-[85vh] text-left"
          >
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Code2 className="w-5 h-5 text-blue-600" />
                <span className="font-bold text-sm text-slate-800">Gaia-X Danube Self-Description Schema (2.5.0#)</span>
              </div>
              <button
                onClick={() => setIsSpecModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto">
              <p className="text-xs text-slate-500 mb-3">
                {t.specDesc}
              </p>
              <div className="bg-slate-900 text-emerald-400 p-4 rounded-xl text-xs font-mono leading-relaxed overflow-x-auto">
                <pre className="m-0">{LOIRE_SD_SCHEMA_JSON}</pre>
              </div>
              <div className="flex items-center justify-end gap-3 pt-4">
                <button
                  onClick={handleCopySpecJson}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center gap-1.5 transition"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{t.copyBtnLabel}</span>
                </button>
                <button
                  onClick={() => setIsSpecModalOpen(false)}
                  className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 transition"
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Temporary Toast Notification */}
      <div
        className={`fixed bottom-6 right-6 transform transition-all duration-300 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-3 rounded-xl shadow-xl flex items-center gap-2 pointer-events-none ${
          toastMessage ? 'translate-y-0 opacity-100' : 'translate-y-20 opacity-0'
        }`}
      >
        <Check className="w-4 h-4 text-emerald-400" />
        <span>{toastMessage}</span>
      </div>

    </div>
  );
}

export default LandingPage;
