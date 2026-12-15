import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  CheckCircle2, ChevronDown, ChevronUp, Download, RefreshCw, AlertTriangle, XCircle,
  KeyRound, Building, Server, Blocks
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { didWebToDocumentUrl, generateZipBlob, normalizeCredentialSub, parseLeafCertificate } from '../services/crypto';
import {
  CREDENTIAL_FILES,
  HOSTED_FILE_NAMES,
  adhesionExtraFiles,
  checkComplianceCredential,
  computeValidity,
  credentialFileUrl,
  credentialSetFiles,
  credentialSetLocation,
  decodeJwt,
  locationFromDid,
  verifyJwsWithJwk,
  verifyNotaryCredential,
  REGISTRATION_NUMBER_FIELDS
} from '../services/credentialSet';
import { resolvePublic, resolveDidDocument } from '../services/api';
import { hostedFileStatus, mapWithConcurrency, MAX_CONCURRENT_REQUESTS } from '../services/rateLimit';
import { celebrate } from '../services/confetti';
import { verify } from '../api/verify';
import { assertSignerFitsRoute, followAssessment, needsReclassification, submissionCounter, LABELS as RELEASE_LABELS } from '../services/danube';
import PublishModal from './common/PublishModal';
import UploaderPublishModal from './common/UploaderPublishModal';
import { uploaderEligible } from '../api/publishUploader';
import DomainSelector from './credentials/DomainSelector';
import HostedFilesRow from './credentials/HostedFilesRow';
import TermsDetails from './credentials/TermsDetails';
import NotaryCard from './credentials/NotaryCard';
import ClearingHouseCard from './credentials/ClearingHouseCard';
import DidInspector from './credentials/DidInspector';
import CredentialsToolbar from './credentials/CredentialsToolbar';
import CredentialCard from './credentials/CredentialCard';
import ComplianceCardPlaceholder from './credentials/ComplianceCardPlaceholder';
import ComplianceLogModal from './credentials/ComplianceLogModal';
import ComplianceClassification from './credentials/ComplianceClassification';
import CredentialInfoModal from './credentials/CredentialInfoModal';
import TemplateModal from './credentials/TemplateModal';
import JwtViewer from './credentials/JwtViewer';
import VerificationReport from './credentials/VerificationReport';
import CryptoLabModal from './credentials/CryptoLabModal';
import HostingGuide from './credentials/HostingGuide';
import Web3Tab from './credentials/Web3Tab';
import Preflight from './credentials/Preflight';
import SubmitPresentationButton from './credentials/SubmitPresentationButton';
import { autoPreflightDue, autoPreflightKey, isPublishedSet, publishCompleted, publishedAutoKey, setKeyOf, submitReadiness } from './credentials/submitReadiness';
import OnChainTab from './credentials/OnChainTab';
import PublishRow, { ClearSetButton } from './credentials/PublishRow';
import { credentialsStage, showsPublishRow, stageReached, submissionEndedFor } from './credentials/credentialsStage';

// Josep's Credentials Management page (b4290ec DidCredentialsView) on HEAD's signing, notary,
// compliance and publishing logic (§1.1 rule 2): his banner, terms box, notary and Clearing House
// cards, credential cards, modals and tabs are the panels of ./credentials/ (P3a); this file wires
// them (P3b). Nothing is signed, sent or written without a click on a control naming the action
// (I3): loading the page, a certificate, a restored set, a domain or an expiry signs nothing (F6).
// Gaia-X material is signed only with the certificate's key (I2); the did:pkh variants with the
// wallet (D26); the published presentation is submitted unchanged (F1).

const TERMS_URL = 'https://gaia-x.gitlab.io/technical-committee/service-characteristics-working-group/service-characteristics/enums/GaiaXTermsAndConditions/';

const COUNTRIES = [
  { code: 'ES', name: 'ES — Spain' },
  { code: 'DE', name: 'DE — Germany' },
  { code: 'FR', name: 'FR — France' },
  { code: 'IT', name: 'IT — Italy' },
  { code: 'BE', name: 'BE — Belgium' }
];

// His card names (b4 renderCredentialCard) and HEAD's credential titles.
const CREDENTIAL_INFO = {
  lp: { name: 'LegalPerson Verifiable Credential', title: 'LegalPerson Verifiable Credential (gx:LegalPerson)', signer: 'own' },
  tc: { name: 'Issuer Verifiable Credential (Gaia-X Terms & Conditions)', title: 'Issuer Verifiable Credential (Gaia-X Terms & Conditions)', signer: 'own' },
  notary: { name: 'LegalRegistrationNumber Verifiable Credential', title: 'LegalRegistrationNumber Verifiable Credential', signer: 'notary' },
  vp: { name: 'Signed Verifiable Presentation (VP)', title: 'Verifiable Presentation Document', signer: 'own' },
  compliance: { name: 'Gaia-X Compliance Verifiable Credential (GXDCH)', title: 'Gaia-X Compliance Verifiable Credential (GXDCH)', signer: 'ch' }
};
const WEB3_FILES = {
  legalPerson: 'legalPerson.web3.json',
  termsAndConditions: 'termsAndConditions.web3.json',
  verifiablePresentation: 'verifiablePresentation.web3.json'
};
const WEB3_TITLES = {
  legalPerson: 'LegalPerson Verifiable Credential (did:pkh)',
  termsAndConditions: 'Issuer Verifiable Credential (did:pkh)',
  verifiablePresentation: 'Verifiable Presentation (did:pkh)'
};
const WEB3_README = [
  'did:pkh "web3" variants (SignerApp)',
  '',
  'These JSON credentials are copies of your LegalPerson, Terms and Conditions and presentation,',
  'issued by your wallet\'s did:pkh and signed with an EIP-712 signature (EthereumEip712Signature2021)',
  'over each credential\'s id, the SHA-256 of its contents and its issuer, on Gnosis Chain (chain 100).',
  '',
  'They are NOT Gaia-X compliance material: do not publish them in /.well-known/danube/ and do not submit',
  'them to a Clearing House. Your Gaia-X credentials are the .jwt files at the top of this ZIP.',
  ''
].join('\n');

const downloadBlob = (blob, filename) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(a.href);
};

const jwtOf = (vc) => vc?._jwt?.jwt ?? null;

// Delay before the hosted files of a new set URL are checked (a folder name is typed key by key).
const HOSTING_CHECK_DEBOUNCE_MS = 600;
// The number of the latest in-app publish that asked for the automatic pre-flight (handlePublished):
// for the app session, so it never repeats when the view is mounted again.
const publishRequests = { n: 0 };

export default function DidCredentialsView({ setCurrentView }) {
  const app = useApp();
  const {
    orgName, setOrgName,
    lrnType, setLrnType,
    lrnValue, setLrnValue,
    hqCountry, setHqCountry,
    setLegalCountry,
    certDomain, certDomains, setDidDomain,
    credentialSubpath, setCredentialSubpath,
    x509Cert,
    didWeb,
    activeSigningKey,
    termsAccepted, setTermsAccepted,
    termsHash,
    legalPersonVC,
    issuerTermsVC,
    notaryVC,
    presentationVP,
    complianceVC, setComplianceVC,
    isCredentialsSigned,
    credentialSetInfo,
    credentialError,
    credentialNotice,
    clearingHouses = [], selectedCH, setSelectedCH,
    notaries = [], selectedNotary, setSelectedNotary,
    credentialValidityMonths, setCredentialValidityMonths,
    generateCredentials,
    importNotaryCredential,
    loadPublishedCredentialSet,
    markCredentialSetPublished,
    clearCredentials,
    walletAddress,
    web3Variants, web3VariantsForSet, signWeb3Variants, isSigningWeb3, web3Error, checkWeb3Variant,
    preflight, runPreflight, isRunningPreflight, preflightError, autoPreflightRuns, submitPublishedPresentation: submitPublished,
    submissionEnded: storedSubmissionEnded, recordSubmissionEnded,
    complianceAssessment, isAssessingCompliance, assessCompliance,
    registeredCredentials, registerCredentialOnChain, deleteCredentialOnChain,
    slices
  } = app;
  const config = slices?.config;
  const chainSlice = slices?.chain;
  const publishEnabled = config?.features?.publish === true;
  const chainId = chainSlice?.chainId ?? config?.defaultChainId ?? 100;

  const location = (() => {
    try {
      return didWeb ? locationFromDid(didWeb) : null;
    } catch {
      return null;
    }
  })();

  // The set signing creates (the chosen domain and folder), also while a legacy set is shown.
  const ownSetLocation = (() => {
    try {
      return location ? credentialSetLocation(location.domain, credentialSubpath) : null;
    } catch {
      return null;
    }
  })();

  const [statusBanner, setStatusBanner] = useState('');
  const showTempStatus = (msg) => {
    setStatusBanner(msg);
    setTimeout(() => setStatusBanner(''), 6000);
  };

  // ---------------------------------------------------------------- hosting status (read-only GETs)
  // { [filename]: { status: 'checking'|'found'|'missing'|'rate-limited'|'error', httpStatus } }
  // At most MAX_CONCURRENT_REQUESTS checks run at once (nginx allows two per visitor); a newer check
  // (another domain or set) stops an older one from starting further requests.
  const [hosting, setHosting] = useState({});
  const [isCheckingHosting, setIsCheckingHosting] = useState(false);
  const hostingRun = useRef(0);
  const checkHosting = useCallback(async (baseUrl) => {
    if (!baseUrl) return;
    const run = ++hostingRun.current;
    const current = () => hostingRun.current === run;
    setIsCheckingHosting(true);
    setHosting(Object.fromEntries(CREDENTIAL_FILES.map(f => [f, { status: 'checking' }])));
    await mapWithConcurrency(CREDENTIAL_FILES, MAX_CONCURRENT_REQUESTS, async (name) => {
      let entry;
      try {
        const res = await resolvePublic(`${baseUrl}${name}`);
        entry = { status: hostedFileStatus(res), httpStatus: res.status };
      } catch {
        entry = { status: 'error', httpStatus: 0 };
      }
      if (current()) setHosting(prev => ({ ...prev, [name]: entry }));
    }, () => !current());
    if (current()) setIsCheckingHosting(false);
  }, []);
  const baseUrl = location?.baseUrl;
  useEffect(() => {
    if (!baseUrl) return undefined;
    const runs = hostingRun;
    // Checked once the URL changes (another domain, folder or certificate). While a folder name is
    // being typed every key changes the URL: only the one that stays HOSTING_CHECK_DEBOUNCE_MS is checked.
    const timer = setTimeout(() => checkHosting(baseUrl), HOSTING_CHECK_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      runs.current++; // stop the check of the previous set
      setIsCheckingHosting(false);
      setHosting({}); // the previous folder's results are not this one's
    };
  }, [baseUrl, checkHosting]);

  const [isLoadingPublished, setIsLoadingPublished] = useState(false);
  // Loads and verifies the set published at its folder https://<domain>/.well-known/danube/<org>/<sub>/ (nothing is signed).
  const handleLoadPublishedSet = async () => {
    if (!location) return;
    setIsLoadingPublished(true);
    try {
      await loadPublishedCredentialSet(location.baseUrl);
      showTempStatus(`Loaded and verified the credential set published at ${location.baseUrl}`);
    } catch (err) {
      showTempStatus(`Could not load the published set: ${err.message}`);
    } finally {
      setIsLoadingPublished(false);
    }
  };

  // ---------------------------------------------------------------- fullchain.pem & DID on Gnosis (C6, D9)
  // His "Update fullchain.pem & DID on Blockchain" / "Delete fullchain.pem from Blockchain" buttons, on
  // CredentialsStorage.setPem exactly as his signer wrote it (owner's decision 2026-12-14, D9):
  // setPem(encrypt(fullchain.pem), "AES-256-GCM", encrypt(did)) with the wallet's AES key unlocked at
  // login. The record of the logged-in wallet is read and decrypted (readPem) to show whether one is
  // stored; writing needs a click and the wallet's confirmation (TxConfirmModal, I9).
  const storageAddress = chainSlice?.contracts?.credentialsStorage ?? null;
  const pemKey = storageAddress && walletAddress ? `${chainId}|${storageAddress}|${walletAddress.toLowerCase()}` : null;
  const [pemRead, setPemRead] = useState({ key: null, record: null, error: null });
  const [pemGeneration, setPemGeneration] = useState(0);
  const getPem = chainSlice?.storage?.readPem;
  useEffect(() => {
    if (!pemKey || typeof getPem !== 'function') return undefined;
    let live = true;
    getPem(walletAddress).then(
      (record) => { if (live) setPemRead({ key: pemKey, record, error: null }); },
      (err) => { if (live) setPemRead({ key: pemKey, record: null, error: err.message }); }
    );
    return () => { live = false; };
  }, [pemKey, getPem, walletAddress, pemGeneration]);
  const pemRecord = pemRead.key === pemKey ? pemRead.record : null;
  const [pemAction, setPemAction] = useState(null); // 'save' | 'delete' | null
  // Only the own DID of a set on one of the certificate's names (D9, OD2: did:web:<SAN>:.well-known:danube:<org>:<sub>)
  // that is not the read-only legacy one is written.
  const pemDidOk = Boolean(didWeb && certDomain && location && !location.legacy && location.did === didWeb && location.domain === certDomain);
  const handleSavePem = async () => {
    if (!x509Cert?.content || !pemDidOk) return;
    setPemAction('save');
    try {
      await chainSlice.storage.setPem(x509Cert.content, didWeb);
      showTempStatus(`fullchain.pem and ${didWeb} encrypted (AES-256-GCM) and stored on Gnosis Chain (CredentialsStorage.setPem).`);
      setPemGeneration(g => g + 1);
    } catch (err) {
      showTempStatus(`Not stored on-chain: ${err.message}`);
    } finally {
      setPemAction(null);
    }
  };
  const handleDeletePem = async () => {
    if (!window.confirm('Are you sure you want to delete fullchain.pem and DID from the smart contract?\n\nThis will send a transaction executing setPem("", "", "") on Gnosis Chain. The earlier (encrypted) values stay in the chain\'s history.')) return;
    setPemAction('delete');
    try {
      await chainSlice.storage.deletePem();
      showTempStatus('Your fullchain.pem & DID record on Gnosis Chain was emptied (the earlier values stay in the chain\'s history).');
      setPemGeneration(g => g + 1);
    } catch (err) {
      showTempStatus(`Not deleted on-chain: ${err.message}`);
    } finally {
      setPemAction(null);
    }
  };
  const pemPanel = {
    stored: Boolean(pemRecord && !pemRecord.empty),
    did: pemRecord?.did || undefined,
    state: !x509Cert?.content ? 'no-certificate' : !storageAddress ? 'not-configured' : !walletAddress ? 'no-wallet' : !pemDidOk ? 'legacy' : 'ready',
    onSave: handleSavePem,
    onDelete: handleDeletePem,
    isSaving: pemAction === 'save',
    isDeleting: pemAction === 'delete'
  };

  // ---------------------------------------------------------------- signing (only on a button press)
  const [isSigning, setIsSigning] = useState(false);
  const [showNotaryPaste, setShowNotaryPaste] = useState(false);
  const [notaryPaste, setNotaryPaste] = useState('');
  const [isOrgDataExpanded, setIsOrgDataExpanded] = useState(true);
  // His "Fail" badges: the cards whose last verification failed (a new set starts clean).
  const [failedCredentials, setFailedCredentials] = useState([]);

  // The key signing uses: the vault's when it is this certificate's, else the Signing key card's (F1).
  const missing = [
    !x509Cert?.content && 'the X.509 certificate',
    !activeSigningKey && "the certificate's private key",
    !didWeb && 'a DID (the certificate names no domain)',
    !termsAccepted && 'your acceptance of the Gaia-X Terms and Conditions'
  ].filter(Boolean);

  // Another folder is another DID: a set signed here for this one is dropped (never re-labelled).
  // A signed set that is not published (it cannot be loaded back from the server) is dropped only
  // after a confirmation. Returns what setCredentialSubpath returns, or '' when cancelled.
  const chooseFolder = (sub) => {
    const leaf = normalizeCredentialSub(sub);
    if (leaf && leaf !== credentialSubpath && isCredentialsSigned && !credentialSetInfo?.published && !credentialSetInfo?.legacy
      && !window.confirm(`The credential set signed for ${didWeb} is not published. The folder "${leaf}" gives another DID, so that signed set is dropped here (you can sign a new one). Continue?`)) {
      return '';
    }
    return setCredentialSubpath(sub);
  };

  const handleSign = async () => {
    if (presentationVP?._fromProdBundle
      && !window.confirm('The published set is loaded. Signing creates a new set (new dates, a new notary credential) that replaces it here and must be published before it is submitted. Continue?')) {
      return;
    }
    setIsSigning(true);
    try {
      const vp = await generateCredentials();
      if (vp) {
        setFailedCredentials([]);
        showTempStatus(`Credential set signed. Download the ZIP and publish its files at ${ownSetLocation?.baseUrl || 'its folder'} before submitting it.`);
        // A set for a host the server publishes through Zertifier's uploader: ask right away (§4.4b).
        if (uploaderEligible(config, ownSetLocation)) setUploaderPrompt('signed');
      }
    } finally {
      setIsSigning(false);
    }
  };

  const handleImportNotary = async () => {
    setIsSigning(true);
    try {
      const res = await importNotaryCredential(notaryPaste);
      if (res.success) {
        setNotaryPaste('');
        setShowNotaryPaste(false);
        setFailedCredentials([]);
        showTempStatus('Credential set signed with the pasted notary credential.');
        if (uploaderEligible(config, ownSetLocation)) setUploaderPrompt('signed');
      } else if (res.error) {
        showTempStatus(res.error);
      }
    } finally {
      setIsSigning(false);
    }
  };

  // The validity that was signed, or (before signing) the preview from the months and the certificate's notAfter.
  const effectiveValidity = (() => {
    if (credentialSetInfo?.validity && credentialSetInfo.did === didWeb) return credentialSetInfo.validity;
    try {
      const certNotAfter = x509Cert?.notAfter || parseLeafCertificate(x509Cert?.content).notAfter;
      return computeValidity({ months: credentialValidityMonths, certNotAfter });
    } catch {
      return null;
    }
  })();
  const signedMonthsDiffer = isCredentialsSigned && credentialSetInfo && !credentialSetInfo.published
    && credentialSetInfo.monthsRequested !== undefined && credentialSetInfo.monthsRequested !== credentialValidityMonths;

  // ---------------------------------------------------------------- notary / Clearing House status (C9)
  // The real health of every allowlisted notary and Clearing House, on click (D22, J17).
  const [health, setHealth] = useState({ results: null, checkedAt: null, cached: false, error: null });
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);
  const handleCheckHealth = async () => {
    setIsCheckingHealth(true);
    try {
      const r = await verify('health', {});
      const results = Object.fromEntries((r.results || []).map(x => [x.id, { ok: Boolean(x.ok), status: x.status, error: x.error, upstream: x.upstream }]));
      setHealth({ results, checkedAt: r.checkedAt ?? null, cached: Boolean(r.cached), error: null });
    } catch (err) {
      setHealth(prev => ({ ...prev, error: err.message }));
      showTempStatus(`Status not checked: ${err.message}`);
    } finally {
      setIsCheckingHealth(false);
    }
  };
  const [inspecting, setInspecting] = useState(null); // actor whose did.json is shown
  const actorProps = {
    health: health.results, healthCheckedAt: health.checkedAt, healthCached: health.cached,
    isCheckingHealth, onCheckHealth: handleCheckHealth, onInspect: setInspecting
  };

  // ---------------------------------------------------------------- export
  const setJwts = {
    legalPerson: jwtOf(legalPersonVC),
    termsAndConditions: jwtOf(issuerTermsVC),
    legalRegistrationNumber: jwtOf(notaryVC),
    verifiablePresentation: jwtOf(presentationVP),
    compliance: jwtOf(complianceVC)
  };
  const setFiles = () => credentialSetFiles({
    did: didWeb,
    didDocument: credentialSetInfo?.didDocument,
    certPem: credentialSetInfo?.certPem || x509Cert?.content,
    jwts: setJwts,
    clearingHouses,
    // D18: the wallet's signed Service Offerings (serviceOffering-<slug>.jwt, .vp.jwt,
    // .compliance.jwt) go next to the set, in the ZIP and in PublishModal's list; D16: so do its
    // signed adhesions (adhesion-<space>.jwt), served at the URL each one names as its id.
    extraFiles: [
      ...(slices?.so?.extraFiles ?? []),
      ...adhesionExtraFiles(slices?.persist?.adhesions, { did: didWeb })
    ]
  });

  // The did:pkh variants signed in this session, or those restored for this wallet (F5); in both cases
  // only the copies of the LegalPerson, Terms and presentation shown now (web3VariantsForSet).
  const restoredWeb3 = slices?.persist?.restored?.web3;
  const shownWeb3 = location?.legacy ? {} : Object.keys(web3Variants || {}).length
    ? web3Variants
    : (restoredWeb3 && typeof web3VariantsForSet === 'function' ? web3VariantsForSet(restoredWeb3) : {});

  // The ZIP: the set's files, and (D26) the web3 variants apart under web3/, never among the files
  // to publish.
  const zipFilesOf = () => {
    const files = setFiles();
    const web3Names = Object.keys(WEB3_FILES).filter(k => shownWeb3?.[k]);
    if (web3Names.length) {
      files.push(...web3Names.map(k => ({ name: `web3/${WEB3_FILES[k]}`, content: `${JSON.stringify(shownWeb3[k], null, 2)}\n` })));
      files.push({ name: 'web3/README.txt', content: WEB3_README });
    }
    return files;
  };
  const handleDownloadZip = () => {
    if (!isCredentialsSigned || !location || location.legacy) return;
    try {
      downloadBlob(generateZipBlob(zipFilesOf()), `gaiax_credentials_${location.domain.replace(/[^a-zA-Z0-9_-]/g, '_')}.zip`);
    } catch (err) {
      alert(`Cannot export the credential set: ${err.message}`);
    }
  };

  // Publish over FTPS/SFTP (D20): only when the server has it on; the ZIP stays the default.
  const [showPublish, setShowPublish] = useState(false);
  const ftpPublishOn = isCredentialsSigned && publishEnabled && location && !location.legacy;
  const publishFiles = (() => {
    if (!showPublish) return [];
    try {
      return setFiles();
    } catch {
      return [];
    }
  })();

  // Publish through Zertifier's uploader (§4.4b): when the server has it on (features.uploader:
  // the flag and its API key) and this set's host is one of config.uploader.hosts. Asked after
  // signing ('signed'), after a compliance credential arrives ('compliance', once the submission
  // log is closed) and from the standing button ('button'). The ZIP stays.
  const [uploaderPrompt, setUploaderPrompt] = useState(null);
  const [pendingUploaderPrompt, setPendingUploaderPrompt] = useState(null);
  const uploaderOn = isCredentialsSigned && uploaderEligible(config, location);
  // The ZIP and the publish actions, shared by the toolbar and the Clearing House card's publish row.
  const zipAction = location && !location.legacy ? handleDownloadZip : undefined;
  const uploaderAction = uploaderOn ? () => setUploaderPrompt('button') : undefined;
  // The files at the moment the prompt shows (state of this render, so compliance.jwt is in once
  // issued). After a compliance credential only did.json and compliance.jwt: the Clearing House
  // issues one only for the presentation already published in this folder, so the rest of the set
  // is online as it is; sending the local copies again could only overwrite those files. did.json
  // goes with it because the relay and the uploader take no upload without it (it names the folder).
  const uploaderFiles = (() => {
    if (!uploaderPrompt || !uploaderOn) return [];
    try {
      const files = setFiles();
      return uploaderPrompt === 'compliance' ? files.filter(f => f.name === 'did.json' || f.name === 'compliance.jwt') : files;
    } catch {
      return [];
    }
  })();

  // ---------------------------------------------------------------- Clearing House submission
  const [isSubmittingCH, setIsSubmittingCH] = useState(false);
  const [submissionLogs, setSubmissionLogs] = useState([]);
  const [showLogsPopup, setShowLogsPopup] = useState(false);
  const [complianceError, setComplianceError] = useState(null);
  const [submissionIssued, setSubmissionIssued] = useState(false);
  const [submissionPreflight, setSubmissionPreflight] = useState(null);
  // The Clearing House entry the last submission went to (the log modal names its real route) and the
  // compliance JWT it issued (its Danube v3 / GXDCH v2 classification is shown only for that JWT).
  const [submissionCH, setSubmissionCH] = useState(null);
  const [submissionJwt, setSubmissionJwt] = useState(null);
  // Which submission is the latest: the [RELEASE] lines of an earlier one's classification that
  // arrive late are not appended to a newer submission's log.
  const [submissions] = useState(submissionCounter);
  // The set ({ did, vpJwt }) of the latest submission that ended (whatever its outcome): it unlocks
  // "Signed Gaia-X Credentials" for that set (credentialsStage). Kept in the extras slice, which
  // outlives this view (leaving the page and coming back keeps the panel open); a view-local
  // fallback only when the context has none.
  const [localSubmissionEnded, setLocalSubmissionEnded] = useState(null);
  const submissionEnded = recordSubmissionEnded ? storedSubmissionEnded : localSubmissionEnded;
  const setSubmissionEnded = recordSubmissionEnded || setLocalSubmissionEnded;

  // ---------------------------------------------------------------- submit readiness (one place)
  // The submit button is clickable only once the published set is known to be there
  // (submitReadiness): a spinner while a publish ('uploader' or 'ftp', from the modals'
  // onRunningChange) or the pre-flight checks run; disabled, with the reason, while the set is not
  // published or the latest pre-flight of this set says the published one does not verify or differs.
  const [publishingWith, setPublishingWith] = useState(null);
  const isPublishing = publishingWith !== null;
  const shownVpJwt = presentationVP?._jwt?.jwt ?? null;
  const publishedHere = isPublishedSet(credentialSetInfo, { did: didWeb, vpJwt: shownVpJwt });

  // The pre-flight runs on its own once per set and presentation that becomes published (loaded
  // from its URL, or read back after an in-app publish), and once more after each in-app publish
  // that put the whole set online (autoPreflightRequest, for the set it was made for). Never for
  // an unpublished set, never while a publish, a submission or another pre-flight runs (it waits
  // for them), never twice for one key: the keys that ran are kept in the extras slice
  // (autoPreflightRuns), which outlives this view, so re-renders, a failed run and coming back to
  // this page do not run it again and the relays' per-visitor limits are not spent. A set marked
  // published whose pre-flight already passed is not checked again (autoPreflightDue).
  const [autoPreflightRequest, setAutoPreflightRequest] = useState(null);
  const localAutoRuns = useRef(null);
  if (!autoPreflightRuns && !localAutoRuns.current) {
    const keys = new Set();
    localAutoRuns.current = { has: (key) => keys.has(key), add: (key) => { if (key) keys.add(key); } };
  }
  const autoRuns = autoPreflightRuns || localAutoRuns.current;
  const autoKey = autoPreflightKey({ did: didWeb, vpJwt: shownVpJwt, location, published: publishedHere, request: autoPreflightRequest });
  // Due until the effect below starts it: the button shows the checking spinner meanwhile, never
  // 'ready' (or a stale 'blocked') for the frame between this render and the effect.
  const autoDue = typeof runPreflight === 'function'
    && autoPreflightDue({ autoKey, ran: autoRuns, preflight, did: didWeb, vpJwt: shownVpJwt });
  useEffect(() => {
    if (!autoDue) return;
    if (isRunningPreflight || isSubmittingCH || isPublishing) return;
    autoRuns.add(autoKey);
    // The set is published now: its '#0' key counts as run too (a later visit to this page, with
    // no in-app publish request, does not run it again).
    autoRuns.add(publishedAutoKey({ did: didWeb, vpJwt: shownVpJwt, location }));
    runPreflight();
  }, [autoDue, autoKey, autoRuns, didWeb, shownVpJwt, location, isRunningPreflight, isSubmittingCH, isPublishing, runPreflight]);

  const submitState = submitReadiness({
    isSubmitting: isSubmittingCH,
    isPublishing,
    isCheckingPreflight: Boolean(isRunningPreflight),
    autoPreflightDue: autoDue,
    location,
    clearingHouse: clearingHouses.find(ch => ch.id === selectedCH) ?? null,
    did: didWeb,
    vpJwt: shownVpJwt,
    published: publishedHere,
    preflight
  });

  // How far the page has progressed: each card shows once the step before it is done.
  const stage = credentialsStage({
    termsAccepted,
    setShown: Boolean(isCredentialsSigned),
    legacy: Boolean(location?.legacy),
    complianceShown: Boolean(complianceVC),
    submissionFinished: submissionEndedFor(submissionEnded, { did: didWeb, vpJwt: shownVpJwt })
  });

  // onPublished of both publish modals: marks the set published (gaiax), checks the hosted files
  // again and, when the whole set went online and verified (publishCompleted: not after uploading
  // only compliance.jwt), asks for the automatic pre-flight. A set newly marked published gets it
  // through autoPreflightKey anyway; the request also covers a set published again. Its number is
  // unique for the app session (publishRequests), so a request made after coming back to this page
  // is never taken for one that already ran.
  const handlePublished = (result) => {
    markCredentialSetPublished?.(result);
    if (location) checkHosting(location.baseUrl);
    if (publishCompleted(result)) {
      setAutoPreflightRequest({ setKey: setKeyOf(didWeb, shownVpJwt), n: ++publishRequests.n });
    }
  };

  // Submits exactly the presentation published at <baseUrl>verifiablePresentation.jwt, after checking
  // the whole published set, and only if it is the presentation shown here (if one is shown).
  // The Clearing House's answer is kept only if it is a compliance credential for this set.
  const submitPublishedPresentation = async () => {
    const currentCH = clearingHouses.find(ch => ch.id === selectedCH);
    if (!currentCH || !location || location.legacy || !submitState.clickable) return;
    const submissionId = submissions.start();
    const isCurrent = () => submissions.isLatest(submissionId);
    setIsSubmittingCH(true);
    setComplianceError(null);
    setSubmissionIssued(false);
    setSubmissionLogs([]);
    setSubmissionPreflight(null);
    setSubmissionCH(currentCH);
    setSubmissionJwt(null);
    setShowLogsPopup(true);
    // posted: the presentation's POST started (gaiaxExtras logs "[HTTP] POST" just before it), so a
    // failure from then on is the Clearing House's (or the way to it); before it, nothing was sent.
    let posted = false;
    // The presentation submitted: the one shown, or the published one when none was shown.
    let submittedVp = shownVpJwt;
    const addLog = (text, type = 'info') => {
      if (/^\[HTTP\] POST /.test(String(text))) posted = true;
      setSubmissionLogs(prev => [...prev, { text, type }]);
    };

    try {
      // His flow printed pre-flight lines first: here the real read-only checks (C19), information
      // only. A result for this DID from the last 5 minutes is reused instead of asking again.
      const pre = await runPreflight?.({ reuseRecent: true });
      if (pre) setSubmissionPreflight(pre);
      // Reads and verifies the published set and POSTs its verifiablePresentation.jwt bytes unchanged
      // (gaiaxExtras.submitPublishedPresentationWith: no signer is involved, §11.1 F1).
      const { published, res, startAssessment } = await submitPublished({
        clearingHouse: currentCH,
        log: addLog,
        // No presentation shown here: show the published set once it verifies, before it is sent.
        // The pre-flight just reused checked this published set: its automatic run counts as done.
        onVerified: presentationVP?._jwt?.jwt ? undefined : (published) => {
          autoRuns.add(publishedAutoKey({ did: didWeb, vpJwt: published?.jwts?.verifiablePresentation ?? null, location }));
          return loadPublishedCredentialSet(location.baseUrl);
        }
      });
      submittedVp = published?.jwts?.verifiablePresentation ?? submittedVp;
      const body = res.text.trim();

      if (res.status !== 200 && res.status !== 201) {
        addLog(`[HTTP ${res.status}] ${currentCH.name} answered:`, 'warn');
        addLog(body.slice(0, 4000) || '(empty body)', 'error');
        setComplianceError({ chName: currentCH.name, status: res.status, message: body });
        return;
      }
      addLog(`[HTTP ${res.status}] ${currentCH.name} answered (${res.contentType || 'no content type'}).`, 'success');
      const issued = await checkComplianceCredential(body, { location, clearingHouses, resolveDidDocument, credentials: published.jwts });
      // GXDCH v2: signed by the Clearing House itself; Danube v3 dispatcher: by the accredited engine it forwarded to.
      assertSignerFitsRoute(currentCH, issued.header.iss);
      const types = [].concat(issued.payload.type).join(', ');
      addLog(`[COMPLIANCE VC] ${types}, signed by ${issued.header.iss} (signature verified), id ${issued.payload.id}, covering this set's three credentials. Valid until ${issued.payload.validUntil}.`, 'success');
      addLog(`Download the ZIP again (it now includes compliance.jwt) and publish compliance.jwt in ${location.baseUrl}`, 'info');
      if (uploaderEligible(config, location)) {
        // The prompt needs the certificate's key (it signs the authorisation): a set loaded from its
        // URL for this submission may have none, so then the log says how to publish later instead.
        if (activeSigningKey) {
          addLog(`When you close this log you are asked whether to publish compliance.jwt to ${location.domain} now.`, 'info');
          setPendingUploaderPrompt('compliance');
        } else {
          addLog(`To publish compliance.jwt to ${location.domain}, load the certificate's private key (Certificate page), then use "Publish to ${location.domain}" beside the ZIP download.`, 'info');
        }
      }
      setComplianceVC({ ...issued.payload, _jwt: { jwt: issued.jwt, header: issued.header, payload: issued.payload } });
      setSubmissionJwt(issued.jwt);
      setSubmissionIssued(true);
      celebrate({ particleCount: 120 });
      // The Danube v3 / GXDCH v2 classification (Basic Functions v3 asked through the relay) starts
      // only now that the credential is accepted; it is kept whatever the classification says. Its
      // result is logged when it comes.
      const assessment = startAssessment ? startAssessment(issued.jwt) : null;
      if (assessment) {
        addLog('[RELEASE] Asking the Basic Functions v3 nodes (compliance-verification) to classify the credential: Danube v3 or GXDCH v2 (Loire)...', 'info');
        followAssessment(assessment, {
          isCurrent,
          matches: (a) => a.jwt === issued.jwt,
          onResult: (a) => {
            if (!a) {
              addLog('[RELEASE] The classification could not be made.', 'warn');
              return;
            }
            for (const c of a.checks || []) {
              addLog(`[RELEASE] ${c.ok === true ? 'OK' : c.ok === false ? 'NOT MET' : 'UNKNOWN'} ${c.name}: ${c.detail}`, c.ok === true ? 'success' : c.ok === false ? 'warn' : 'info');
            }
            addLog(`[RELEASE] ${a.label}. ${a.detail}`, a.validated ? 'success' : 'info');
          }
        });
      }
    } catch (err) {
      addLog(`[ERROR] ${err.message}`, 'error');
      setComplianceError({ chName: currentCH.name, status: 0, message: err.message, notSent: !posted });
    } finally {
      setIsSubmittingCH(false);
      if (isCurrent()) setSubmissionEnded({ did: didWeb, vpJwt: submittedVp });
    }
  };

  // ---------------------------------------------------------------- viewing and verifying one credential
  const [viewing, setViewing] = useState(null); // { idKey, credential } or { web3: name }
  const [report, setReport] = useState(null); // { idKey, title, name, timestamp, checks, jwt, publicJwk, web3Variant }
  const [verifyingKey, setVerifyingKey] = useState(null);
  const [infoKey, setInfoKey] = useState(null);
  const [showTemplate, setShowTemplate] = useState(false);
  const [showLab, setShowLab] = useState(false);
  const [showHostingHelp, setShowHostingHelp] = useState(false);
  const [activeCredTab, setActiveCredTab] = useState('x509');
  const [showOnChain, setShowOnChain] = useState(false);
  // Clears the shown set after a confirm: the toolbar, the hosting guide and, while the toolbar is
  // still locked, the Clearing House card.
  const confirmClear = () => {
    if (window.confirm('Clear the certificate, the key and the credentials from this tab?')) {
      clearCredentials();
      setShowHostingHelp(false);
    }
  };

  const ownKey = credentialSetInfo?.didDocument?.verificationMethod?.[0]?.publicKeyJwk || x509Cert?.publicKeyJwk;

  // The PUBLIC key that signed a notary or Clearing House credential, from its live did.json (F5:
  // the report's point check uses public keys only).
  const issuerJwkOf = async (header) => {
    try {
      const doc = await resolveDidDocument(header.iss);
      const vm = (doc.verificationMethod || []).find(v => v.id === header.kid || `${doc.id}${v.id}` === header.kid);
      if (!vm?.publicKeyJwk) return { jwk: null, source: null };
      return { jwk: vm.publicKeyJwk, source: `${didWebToDocumentUrl(header.iss)} (${header.kid}), fetched ${new Date().toISOString()}` };
    } catch {
      return { jwk: null, source: null };
    }
  };
  const ownKeySource = credentialSetInfo?.didDocument?.verificationMethod?.[0]?.publicKeyJwk
    ? `did.json of ${didWeb} (#X509-JWK)`
    : 'certificate leaf (cert.pem)';

  const verifyCredential = async (idKey, credential) => {
    setVerifyingKey(idKey);
    const checks = [];
    const check = async (name, fn) => {
      try {
        const detail = await fn();
        checks.push({ name, ok: true, detail });
      } catch (err) {
        checks.push({ name, ok: false, detail: err.message });
      }
    };
    const jwt = credential?._jwt?.jwt;
    let publicJwk = null;
    let keySource = null;
    try {
      const { header, payload } = decodeJwt(jwt);
      if (CREDENTIAL_INFO[idKey].signer === 'own') {
        publicJwk = ownKey || null;
        keySource = ownKey ? ownKeySource : null;
        await check('Issuer', () => {
          if (header.iss !== didWeb || payload.issuer !== didWeb) throw new Error(`iss ${header.iss} / issuer ${payload.issuer}, expected ${didWeb}`);
          if (header.kid !== `${didWeb}#X509-JWK`) throw new Error(`kid ${header.kid}`);
          return `header.iss = issuer = ${didWeb}, kid ${header.kid}`;
        });
        await check(`${header.alg} signature`, async () => {
          if (!ownKey) throw new Error('No public key to check against');
          if (!(await verifyJwsWithJwk(jwt, ownKey))) throw new Error("Does not verify with the certificate's key");
          return "Verifies with the certificate's public key (did.json #X509-JWK)";
        });
      } else if (idKey === 'notary') {
        await check('Notary credential', async () => {
          const type = Object.keys(REGISTRATION_NUMBER_FIELDS).find(t => REGISTRATION_NUMBER_FIELDS[t].some(f => payload.credentialSubject?.[f] !== undefined));
          const value = REGISTRATION_NUMBER_FIELDS[type]?.map(f => payload.credentialSubject?.[f]).find(v => v !== undefined);
          const entry = notaries.find(n => n.did === header.iss);
          if (!entry) throw new Error(`${header.iss} is not an allowlisted notary`);
          await verifyNotaryCredential(jwt, { notaryDid: entry.did, vcId: location.notaryVcId, subjectId: location.notarySubjectId, type, value }, { resolveDidDocument });
          return `${header.alg} signature verified with ${header.kid} from ${entry.name}'s live did.json; id, subject and number match this set`;
        });
        ({ jwk: publicJwk, source: keySource } = await issuerJwkOf(header));
      } else {
        await check('Compliance credential', async () => {
          const ok = await checkComplianceCredential(jwt, {
            location, clearingHouses, resolveDidDocument,
            credentials: {
              legalPerson: setJwts.legalPerson,
              termsAndConditions: setJwts.termsAndConditions,
              legalRegistrationNumber: setJwts.legalRegistrationNumber,
              verifiablePresentation: setJwts.verifiablePresentation
            }
          });
          return `Signed by ${ok.clearingHouse.name} (verified with its live did.json), for ${location.complianceVcId}; issued after this presentation, and its digests match the credentials shown here`;
        });
        ({ jwk: publicJwk, source: keySource } = await issuerJwkOf(header));
      }
      await check('Validity period', () => {
        const from = Date.parse(payload.validFrom);
        const until = Date.parse(payload.validUntil);
        if (!(from <= Date.now() && Date.now() < until)) throw new Error(`Not valid now: ${payload.validFrom} to ${payload.validUntil}`);
        return `${payload.validFrom} to ${payload.validUntil}`;
      });
      if (idKey === 'vp') {
        await check('Enveloped credentials', () => {
          const envelopes = (payload.verifiableCredential || []).map(v => v.id);
          const ok = [legalPersonVC, issuerTermsVC, notaryVC].every(c => c?._jwt?.jwt && envelopes.includes(`data:application/vc+jwt,${c._jwt.jwt}`));
          if (!ok) throw new Error('The presentation does not contain the three credentials shown here');
          return 'Exactly the LegalPerson, Terms and Conditions and notary JWTs shown here';
        });
      }
    } catch (err) {
      checks.push({ name: 'JWT', ok: false, detail: err.message });
    }
    const failed = checks.some(c => !c.ok);
    setFailedCredentials(prev => (failed ? [...new Set([...prev, idKey])] : prev.filter(k => k !== idKey)));
    setVerifyingKey(null);
    setReport({
      idKey, title: CREDENTIAL_INFO[idKey].name, name: HOSTED_FILE_NAMES[idKey], timestamp: new Date().toISOString(),
      checks, jwt, publicJwk, keySource, web3Variant: null
    });
  };

  const verifyWeb3 = async (name) => {
    const variant = shownWeb3?.[name];
    if (!variant) return;
    setVerifyingKey(`web3:${name}`);
    const checks = await checkWeb3Variant(variant);
    const failed = checks.some(c => !c.ok);
    setFailedCredentials(prev => (failed ? [...new Set([...prev, `web3:${name}`])] : prev.filter(k => k !== `web3:${name}`)));
    setVerifyingKey(null);
    setReport({ idKey: name, title: WEB3_TITLES[name], name: WEB3_FILES[name], timestamp: new Date().toISOString(), checks, jwt: null, publicJwk: null, keySource: null, web3Variant: variant });
  };

  const [web3Notice, setWeb3Notice] = useState(null);
  const handleSignWeb3 = async () => {
    setWeb3Notice(null);
    try {
      await signWeb3Variants();
      setWeb3Notice('Signed with your wallet and checked: three did:pkh variants (not Gaia-X compliance material).');
    } catch {
      // web3Error says why
    }
  };

  // ---------------------------------------------------------------- on-chain registration (C21, D27)
  const credentialRegistryAddress = chainSlice?.contracts?.credentialRegistry ?? null;
  // The bytes the published set loaded with (credentialSetInfo.publishedJwts), never the current
  // state: a compliance credential issued by a later submission is offered once it is published and loaded.
  const publishedJwts = credentialSetInfo?.published ? credentialSetInfo.publishedJwts : null;
  const publishedForChain = publishedJwts && location && !location.legacy && credentialSetInfo.baseUrl === location.baseUrl
    ? Object.entries(HOSTED_FILE_NAMES)
      .map(([idKey, fileName]) => ({ idKey, fileName, jwt: { lp: publishedJwts.legalPerson, tc: publishedJwts.termsAndConditions, notary: publishedJwts.legalRegistrationNumber, vp: publishedJwts.verifiablePresentation, compliance: publishedJwts.compliance }[idKey], url: `${location.baseUrl}${fileName}` }))
      .filter(c => c.jwt)
    : [];
  const [chainTx, setChainTx] = useState({ pending: null, txHash: null, error: null });
  const handleRegister = async ({ hashKey, cid, encryption, fileName }) => {
    setChainTx({ pending: 'register', txHash: null, error: null });
    try {
      const r = await registerCredentialOnChain(hashKey, cid, encryption);
      setChainTx({ pending: null, txHash: r?.hash ?? null, error: null });
      showTempStatus(`${fileName} registered on Gnosis Chain (GaiaXCredentialRegistry).`);
    } catch (err) {
      setChainTx({ pending: null, txHash: null, error: err.message });
    }
  };
  const handleDeleteRegistration = async (hashKey) => {
    if (!window.confirm('Delete this record from GaiaXCredentialRegistry? The registration stays in the chain\'s history.')) return;
    setChainTx({ pending: hashKey, txHash: null, error: null });
    try {
      const r = await deleteCredentialOnChain(hashKey);
      setChainTx({ pending: null, txHash: r?.hash ?? null, error: null });
    } catch (err) {
      setChainTx({ pending: null, txHash: null, error: err.message });
    }
  };

  const currentCH = clearingHouses.find(ch => ch.id === selectedCH) || clearingHouses[0];
  const didHosting = hosting['did.json'] ? { status: hosting['did.json'].status, httpStatus: hosting['did.json'].httpStatus } : { status: 'idle' };
  const presentCards = [['lp', legalPersonVC], ['tc', issuerTermsVC], ['notary', notaryVC], ['vp', presentationVP], ['compliance', complianceVC]];
  const readyCount = presentCards.filter(([k, c]) => c && !failedCredentials.includes(k)).length;
  const keySourceText = activeSigningKey
    ? activeSigningKey.source === 'vault'
      ? `${activeSigningKey.alg} key from the vault (${slices?.vault?.protectionLabel || 'unlocked for this session'})`
      : `${activeSigningKey.alg} private key loaded for this tab`
    : "The certificate's private key is not loaded";
  const validityNote = credentialSetInfo?.published ? 'published set; the expiry setting applies only when you sign a new set' : null;

  return (
    <div className={`cred-view ${NARROW}`} style={styles.container}>
      <style>{NARROW_FONTS}</style>
      {/* Header */}
      <div>
        <h1 className="max-sm:!text-[1.55rem] max-sm:!leading-tight" style={styles.title}>Credentials Management</h1>
        <p className="max-sm:!text-[0.9rem]" style={styles.subtitle}>
          Configure the identity of the participant, sign the Gaia-X terms and conditions, and generate or manage your signed Verifiable Credentials.
        </p>
      </div>

      {/* Credential Set Selector Banner (his sub-identifier banner: domain and folder, OD2) */}
      <DomainSelector
        domains={certDomains || []}
        domain={certDomain}
        onDomainChange={setDidDomain}
        sub={credentialSubpath}
        onSubChange={setCredentialSubpath ? chooseFolder : undefined}
        didWeb={location ? didWeb : null}
        didJsonUrl={location ? location.didJsonUrl : null}
        validityMonths={credentialValidityMonths}
        onValidityChange={setCredentialValidityMonths}
        validity={effectiveValidity}
        validityNote={validityNote}
        didHosting={didHosting}
        onCheckDid={location ? () => checkHosting(location.baseUrl) : undefined}
        statusBanner={statusBanner}
        pem={pemPanel}
      >
        {location?.legacy && (
          <div style={styles.noticeLine}>
            <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              This set uses the legacy layout <code>credentials/&lt;n&gt;/</code>: it is shown and verified only, not exported, submitted,
              stored on-chain or signed again (no did:pkh copies).
              {ownSetLocation
                ? <>Signing creates the set of <code>{ownSetLocation.did}</code> at <code>{ownSetLocation.baseUrl}</code>.</>
                : <>Signing creates the set of the folder chosen above.</>}
            </span>
          </div>
        )}
        {signedMonthsDiffer && (
          <div style={styles.noticeLine}>The expiry setting changed: sign again to apply it.</div>
        )}
        {credentialNotice && (
          <div style={styles.noticeLine}>
            <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{credentialNotice}</span>
          </div>
        )}
        {credentialError && (
          <div style={styles.errorLine}>
            <XCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span className="min-w-0 [overflow-wrap:anywhere]">Credentials not signed: {credentialError}</span>
          </div>
        )}
        {pemRecord && !pemRecord.empty && pemRecord.did && pemRecord.did !== didWeb && (
          <div style={styles.noticeLine}>
            <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span className="min-w-0 [overflow-wrap:anywhere]">Your record on Gnosis Chain names {pemRecord.did}, not {didWeb || 'this certificate'}: update it if this is now your set.</span>
          </div>
        )}
        {pemRecord && !pemRecord.empty && pemRecord.readable === false && (
          <div style={styles.noticeLine}>
            <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span className="min-w-0 [overflow-wrap:anywhere]">Your fullchain.pem &amp; DID record on Gnosis Chain was encrypted by another wallet: it cannot be read with this login.</span>
          </div>
        )}
        <HostedFilesRow
          baseUrl={location?.baseUrl}
          files={CREDENTIAL_FILES}
          hosting={hosting}
          isChecking={isCheckingHosting}
          onCheck={() => checkHosting(location.baseUrl)}
          actions={(
            <button
              type="button"
              onClick={handleLoadPublishedSet}
              disabled={isLoadingPublished || CREDENTIAL_FILES.some(f => hosting[f]?.status !== 'found')}
              title="Downloads the published files, verifies every signature and shows them here (nothing is signed)"
              style={styles.miniBtn}
            >
              <Download size={11} />
              <span>{isLoadingPublished ? 'Loading...' : 'Load published set'}</span>
            </button>
          )}
        />
      </DomainSelector>

      <div style={styles.workspace}>
        {/* Left Form Panel */}
        <div className="glass-panel max-sm:!p-4" style={styles.formPanel}>
          <div>
            <h2 style={styles.sectionTitle}>
              <KeyRound size={20} className="shrink-0" style={{ color: 'hsl(var(--color-secondary))' }} />
              Certificate and signing key
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.75rem' }}>
              <StatusLine ok={Boolean(x509Cert?.content)} text={x509Cert ? `Certificate: ${x509Cert.filename}${x509Cert.isEvSsl ? ' (EV-SSL)' : ' (no EV-SSL OID: Clearing Houses will reject it)'}` : 'No certificate loaded'} />
              <StatusLine ok={Boolean(activeSigningKey)} text={keySourceText} />
              {(!x509Cert || !activeSigningKey) && setCurrentView && (
                <button type="button" className="btn-secondary" onClick={() => setCurrentView('certificate')} style={{ alignSelf: 'flex-start', fontSize: '0.8rem' }}>
                  Go to Certificate →
                </button>
              )}
            </div>
          </div>

          {/* Terms & conditions */}
          <div>
            <TermsDetails termsHash={termsHash} termsAccepted={termsAccepted} tcJwt={setJwts.termsAndConditions} onOpenLab={() => setShowLab(true)}>
              <p style={{ fontSize: '0.82rem', lineHeight: 1.5, margin: '0 0 0.6rem', color: 'hsl(var(--color-text-secondary))' }}>
                The issuer of Gaia-X credentials agrees to keep them up to date with any technical, organisational or legal change,
                and accepts that its certificate or key is marked untrusted if Gaia-X finds inaccurate statements in them.
                {' '}<a href={TERMS_URL} target="_blank" rel="noopener noreferrer" className="max-lg:relative max-lg:after:absolute max-lg:after:inset-x-0 max-lg:after:-inset-y-2.5 max-lg:after:content-['']" style={styles.link}>Official text</a>
              </p>
              <label style={styles.checkboxRow}>
                <input type="checkbox" checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} />
                <span>
                  On behalf of <strong>{orgName || 'the organisation'}</strong>, I accept the Gaia-X Terms and Conditions.
                  Signing the set includes a credential (termsAndConditions.jwt) that states this acceptance.
                </span>
              </label>
            </TermsDetails>
          </div>

          <div>
            <div onClick={() => setIsOrgDataExpanded(!isOrgDataExpanded)} style={{ ...styles.sectionTitle, cursor: 'pointer' }}>
              <Building size={20} className="shrink-0" style={{ color: '#0284c7' }} />
              <span style={{ flex: 1 }}>Organisation data (from the certificate)</span>
              {isOrgDataExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </div>
            {isOrgDataExpanded && (
              <div className="max-sm:!grid-cols-1" style={{ ...styles.formGrid, marginTop: '1rem' }}>
                <div className="max-sm:!col-span-1" style={styles.formGroupFull}>
                  <label className="form-label">Legal name</label>
                  <input className="form-input" value={orgName} onChange={(e) => setOrgName(e.target.value)} />
                </div>
                <div style={styles.formGroup}>
                  <label className="form-label">Registration number type</label>
                  <select className="form-select" value={lrnType} onChange={(e) => setLrnType(e.target.value)}>
                    <option value="vatID">VAT ID</option>
                    <option value="leiCode">LEI code</option>
                    <option value="EORI">EORI</option>
                    <option value="taxID">Tax ID</option>
                  </select>
                </div>
                <div style={styles.formGroup}>
                  <label className="form-label">Registration number</label>
                  <input className="form-input mono-display" value={lrnValue} onChange={(e) => setLrnValue(e.target.value)} placeholder="ESB05303755" />
                </div>
                <div className="max-sm:!col-span-1" style={styles.formGroupFull}>
                  <label className="form-label">Country (headquarters and legal address)</label>
                  <select
                    className="form-select"
                    value={hqCountry}
                    onChange={(e) => { setHqCountry(e.target.value); setLegalCountry(e.target.value); }}
                  >
                    {!COUNTRIES.some(c => c.code === hqCountry) && <option value={hqCountry}>{hqCountry || '—'}</option>}
                    {COUNTRIES.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
                  </select>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Output Panel: its cards unlock one by one as the steps are done (credentialsStage) */}
        {stageReached(stage, 'notary') && (
          <div style={styles.outputPanel}>
            {/* Gaia-X Registration Notary Service: the notary's credential, then the set signed with the certificate's key */}
            <div className="stage-unlock">
              <NotaryCard notaries={notaries} selectedNotary={selectedNotary} onSelect={setSelectedNotary} {...actorProps}>
                <button
                  type="button"
                  onClick={handleSign}
                  disabled={isSigning || missing.length > 0}
                  className="btn-primary max-sm:!h-auto max-sm:min-h-[50px] max-sm:!py-2"
                  style={{ ...styles.bigBtn, opacity: (isSigning || missing.length > 0) ? 0.55 : 1, cursor: (isSigning || missing.length > 0) ? 'not-allowed' : 'pointer' }}
                  title="Asks the notary for the registration number credential, then signs legal person, terms and presentation with the certificate's key"
                >
                  {isSigning ? <RefreshCw size={16} className="shrink-0" style={{ animation: 'spin 1s linear infinite' }} /> : <KeyRound size={16} className="shrink-0" />}
                  <span>{isSigning ? 'Asking the notary and signing...' : 'Ask the notary and sign the credential set'}</span>
                </button>
                {missing.length > 0 && (
                  <p style={styles.hint}>Needs {missing.join(', ')}.</p>
                )}
                <button type="button" onClick={() => setShowNotaryPaste(v => !v)} style={{ ...styles.linkBtn, marginTop: '0.5rem' }}>
                  {showNotaryPaste ? 'Hide' : 'Use a notary credential I already have'}
                </button>
                {showNotaryPaste && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.5rem' }}>
                    <textarea
                      className="form-input mono-display"
                      rows={3}
                      value={notaryPaste}
                      onChange={(e) => setNotaryPaste(e.target.value)}
                      placeholder="eyJhbGciOiJQUzI1NiIs... (the notary's JWT for this set)"
                      style={{ fontSize: '0.72rem' }}
                    />
                    <button type="button" className="btn-secondary" disabled={isSigning || missing.length > 0 || !notaryPaste.trim()} onClick={handleImportNotary} style={{ alignSelf: 'flex-start', fontSize: '0.8rem', opacity: (isSigning || missing.length > 0 || !notaryPaste.trim()) ? 0.55 : 1, cursor: (isSigning || missing.length > 0 || !notaryPaste.trim()) ? 'not-allowed' : 'pointer' }}>
                      Verify it and sign the set
                    </button>
                    {/* Say why the button is disabled right under it (a user clicked it without the Terms ticked and saw nothing). */}
                    {(missing.length > 0 || !notaryPaste.trim()) && (
                      <p data-notary-paste-hint style={styles.hint}>
                        Needs {[...missing, ...(notaryPaste.trim() ? [] : ["the notary's JWT pasted above"])].join(', ')}.
                      </p>
                    )}
                  </div>
                )}
              </NotaryCard>
            </div>

            {/* Clearing House Selection: once a set is signed (or loaded) */}
            {stageReached(stage, 'clearingHouse') && (
              <div className="stage-unlock">
                <ClearingHouseCard clearingHouses={clearingHouses} selectedCH={selectedCH} onSelect={setSelectedCH} {...actorProps}>
                  {/* The set must be online before it is submitted: its ZIP and publish actions, while the toolbar below is locked. */}
                  {showsPublishRow({ stage, readiness: submitState.state, legacy: location?.legacy }) ? (
                    <PublishRow
                      onDownloadZip={zipAction}
                      onPublishUploader={uploaderAction}
                      uploaderHost={uploaderOn ? location.domain : undefined}
                      onPublishFtp={ftpPublishOn ? () => setShowPublish(true) : undefined}
                      onHostingGuide={() => setShowHostingHelp(true)}
                      onClear={confirmClear}
                    />
                  ) : stage === 'clearingHouse' && (
                    // Published (or being checked or submitted): the toolbar's clear action is still locked.
                    <ClearSetButton onClick={confirmClear} />
                  )}
                  <div style={{ marginTop: '1rem' }}>
                    <Preflight
                      preflight={preflight}
                      onRun={() => runPreflight()}
                      isRunning={isRunningPreflight}
                      disabled={!location || location.legacy}
                      error={preflightError}
                    />
                  </div>
                  <SubmitPresentationButton
                    readiness={submitState}
                    onClick={submitPublishedPresentation}
                    style={{ ...styles.bigBtn, background: 'linear-gradient(135deg, #4f46e5 0%, #3b82f6 100%)' }}
                    title={location ? `Runs the pre-flight checks (Trust Anchor, Basic Functions, VIES), verifies the files at ${location.baseUrl} and submits ${location.presentationUrl} unchanged` : ''}
                  />
                  <p style={styles.hint}>
                    First the pre-flight checks above run (your certificate chain to the Trust Anchor registries, the presentation to Basic Functions nodes,
                    the VAT number to VIES; a result from the last 5 minutes is reused). They run on their own once the set is published or loaded from its URL
                    (the button shows a spinner meanwhile). The button is ready once the set is marked published or a pre-flight finds the published set;
                    only the published-set and same-presentation lines can hold it back, the others are information only. Then only the presentation published at {location ? <code>{location.presentationUrl}</code> : 'https://<domain>/.well-known/danube/<org>/<folder>/'} is submitted,
                    after the published files verify{presentationVP ? ' and match the ones shown here' : ''}.
                  </p>
                  {x509Cert && !x509Cert.isEvSsl && (
                    <div style={styles.warnBox}>
                      <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                      <span><strong>Clearing House Warning:</strong> This certificate has no EV-SSL OID (2.23.140.1.1). This is a local check of the certificate only: the Gaia-X Clearing Houses (Danube v3 dispatchers and GXDCH v2) expect an EV SSL certificate, so they are likely to reject the submission.</span>
                    </div>
                  )}
                  {complianceVC && (
                    <div style={styles.complianceAlert}>
                      <CheckCircle2 size={16} className="shrink-0" style={{ color: 'var(--color-success-text)' }} />
                      <span style={{ fontSize: '0.8rem', color: 'var(--color-success-text)', fontWeight: '600' }}>
                        Compliance credential for {location?.complianceVcId}: it is in the ZIP as compliance.jwt.
                      </span>
                    </div>
                  )}
                  {complianceVC && (() => {
                    // Danube v3 or GXDCH v2 (Loire): the classification of the compliance credential shown here
                    // (services/danube.js). One submitted from this page knows its route; one loaded from the
                    // published set, the chain or an import does not, so it can only be classified on click.
                    const shownJwt = jwtOf(complianceVC);
                    const assessment = complianceAssessment?.jwt === shownJwt ? complianceAssessment : null;
                    return (
                      <div style={{ marginTop: '0.5rem' }}>
                        {!assessment && !isAssessingCompliance && assessCompliance && (
                          <button
                            type="button"
                            className="btn-secondary"
                            onClick={() => assessCompliance(shownJwt, { route: null }).catch(() => {})}
                            style={{ fontSize: '0.76rem', padding: '0.35rem 0.8rem' }}
                            title="Sends this compliance.jwt to the Basic Functions v3 nodes (compliance-verification) through the SignerApp server"
                          >
                            Classify: {RELEASE_LABELS.danubeCredential} or {RELEASE_LABELS.loireCompliance}
                          </button>
                        )}
                        <ComplianceClassification
                          assessment={assessment}
                          isAssessing={isAssessingCompliance && !assessment}
                          publishedOnly={Boolean(assessment) && !assessment.routeKnown}
                        />
                        {/* The nodes could not be asked, or none could settle criterion 3: ask again, keeping the route that is known. */}
                        {assessment && needsReclassification(assessment) && assessCompliance && (
                          <button
                            type="button"
                            className="btn-secondary"
                            data-classify-again=""
                            disabled={isAssessingCompliance}
                            onClick={() => assessCompliance(shownJwt, { route: assessment.route ?? null }).catch(() => {})}
                            style={{ fontSize: '0.76rem', padding: '0.35rem 0.8rem', marginTop: '0.5rem', opacity: isAssessingCompliance ? 0.6 : 1 }}
                            title="Asks the Basic Functions v3 nodes (compliance-verification) again through the SignerApp server"
                          >
                            {isAssessingCompliance ? 'Classifying…' : 'Classify again'}
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </ClearingHouseCard>
              </div>
            )}

            {/* Credentials Visualization: once a submission of the set ended, or it has a compliance credential */}
            {stageReached(stage, 'credentials') && (
              <div className="glass-panel stage-unlock max-sm:!p-4" style={{ flex: 1 }}>
                <CredentialsToolbar
                  signed={isCredentialsSigned}
                  readyCount={readyCount}
                  totalCount={5}
                  onDownloadZip={zipAction}
                  onPublishUploader={uploaderAction}
                  uploaderHost={uploaderOn ? location.domain : undefined}
                  onHostingGuide={() => setShowHostingHelp(true)}
                  onClear={confirmClear}
                />
                {ftpPublishOn && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '1rem' }}>
                    <button
                      type="button"
                      onClick={() => setShowPublish(true)}
                      title={`Uploads the set to ${location.baseUrl} on your server over FTPS or SFTP, authorised with your certificate's key`}
                      className="max-sm:!h-auto max-sm:min-h-10 max-sm:!py-2 max-sm:text-left"
                      style={styles.publishBtn}
                    >
                      <Server size={15} className="shrink-0" />
                      <span>Publish to your server (FTPS / SFTP)</span>
                    </button>
                  </div>
                )}

                <Web3Tab
                  activeTab={activeCredTab}
                  onTabChange={setActiveCredTab}
                  walletAddress={walletAddress || null}
                  hasSignedSet={Boolean(setJwts.legalPerson && setJwts.termsAndConditions && setJwts.verifiablePresentation) && !location?.legacy}
                  variants={shownWeb3}
                  onSign={handleSignWeb3}
                  isSigning={isSigningWeb3}
                  signError={web3Error}
                  onVerify={verifyWeb3}
                  onView={(k) => setViewing({ web3: k })}
                  verifyingKey={verifyingKey?.startsWith?.('web3:') ? verifyingKey.slice(5) : null}
                  failedKeys={failedCredentials.filter(k => k.startsWith('web3:')).map(k => k.slice(5))}
                  zipHasWeb3
                >
                  <div style={styles.credentialsList}>
                    {presentCards.filter(([idKey, credential]) => credential && idKey !== 'compliance').map(([idKey, credential]) => renderCard(idKey, credential))}
                    {complianceVC
                      ? renderCard('compliance', complianceVC)
                      : (
                        <ComplianceCardPlaceholder
                          orgName={orgName}
                          error={complianceError ? {
                            status: complianceError.status || undefined,
                            detail: complianceError.message.slice(0, 400),
                            chName: complianceError.chName,
                            notSent: Boolean(complianceError.notSent)
                          } : null}
                          onViewLogs={complianceError ? () => setShowLogsPopup(true) : undefined}
                        />
                      )}
                  </div>
                </Web3Tab>
                {web3Notice && activeCredTab === 'web3' && <p style={{ ...styles.hint, color: 'var(--color-success-text)' }}>{web3Notice}</p>}

                {/* On-chain registration of the published credentials (C21, D27) */}
                <div style={{ marginTop: '1.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={showOnChain}
                    onClick={() => setShowOnChain(v => !v)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setShowOnChain(v => !v); } }}
                    style={{ ...styles.sectionTitle, borderBottom: 'none', paddingBottom: 0, cursor: 'pointer', fontSize: '0.95rem' }}
                  >
                    <Blocks size={17} className="shrink-0" style={{ color: '#8b5cf6' }} />
                    <span style={{ flex: 1 }}>On-chain registration (GaiaXCredentialRegistry)</span>
                    {showOnChain ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </div>
                  {showOnChain && (
                    <div style={{ marginTop: '0.85rem' }}>
                      {!credentialSetInfo?.published && credentialRegistryAddress && (
                        <p style={{ ...styles.hint, marginTop: 0, marginBottom: '0.6rem' }}>
                          Only published bytes are registered: publish the set, then &quot;Load published set&quot; above.
                        </p>
                      )}
                      <OnChainTab
                        configured={Boolean(credentialRegistryAddress)}
                        chainId={chainId}
                        baseUrl={location && !location.legacy ? location.baseUrl : null}
                        credentials={publishedForChain}
                        registered={walletAddress ? (registeredCredentials ?? null) : null}
                        isLoadingList={Boolean(chainSlice?.loading)}
                        listError={chainSlice?.errors?.registeredCredentials || null}
                        onRefresh={chainSlice?.refresh}
                        walletAddress={walletAddress || null}
                        onRegister={handleRegister}
                        onDelete={handleDeleteRegistration}
                        pending={chainTx.pending}
                        txHash={chainTx.txHash}
                        error={chainTx.error}
                      />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {viewing && (() => {
        if (viewing.web3) {
          return (
            <JwtViewer
              title={WEB3_TITLES[viewing.web3]}
              json={shownWeb3?.[viewing.web3] ?? null}
              fileName={WEB3_FILES[viewing.web3]}
              onClose={() => setViewing(null)}
            />
          );
        }
        return (
          <JwtViewer
            title={CREDENTIAL_INFO[viewing.idKey].name}
            jwt={jwtOf(viewing.credential)}
            fileName={HOSTED_FILE_NAMES[viewing.idKey]}
            hostedUrl={location && !location.legacy && HOSTED_FILE_NAMES[viewing.idKey] ? credentialFileUrl(location, HOSTED_FILE_NAMES[viewing.idKey]) : null}
            onClose={() => setViewing(null)}
          />
        );
      })()}

      {report && (
        <VerificationReport
          report={{ idKey: report.idKey, title: report.title, name: report.name, timestamp: report.timestamp, checks: report.checks }}
          jwt={report.jwt}
          publicJwk={report.publicJwk}
          keySource={report.keySource}
          web3Variant={report.web3Variant}
          onClose={() => setReport(null)}
        />
      )}

      {showLogsPopup && (
        <ComplianceLogModal
          logs={submissionLogs}
          preflight={submissionPreflight}
          isSubmitting={isSubmittingCH}
          issued={submissionIssued}
          chName={submissionCH?.name ?? currentCH?.name}
          clearingHouse={submissionCH ?? currentCH ?? null}
          assessment={submissionJwt && complianceAssessment?.jwt === submissionJwt ? complianceAssessment : null}
          isAssessing={Boolean(submissionJwt) && isAssessingCompliance}
          onClose={() => {
            setShowLogsPopup(false);
            if (pendingUploaderPrompt) {
              setUploaderPrompt(pendingUploaderPrompt);
              setPendingUploaderPrompt(null);
            }
          }}
        />
      )}

      {showHostingHelp && (
        <HostingGuide
          didWeb={location && !location.legacy ? didWeb : null}
          baseUrl={location && !location.legacy ? location.baseUrl : null}
          hasCompliance={Boolean(complianceVC)}
          zipFiles={isCredentialsSigned && location && !location.legacy ? (() => { try { return zipFilesOf().map(f => f.name); } catch { return null; } })() : null}
          onDownloadZip={handleDownloadZip}
          zipDisabled={!isCredentialsSigned || !location || location.legacy}
          onClear={isCredentialsSigned ? confirmClear : undefined}
          onClose={() => setShowHostingHelp(false)}
        />
      )}

      {inspecting && <DidInspector actor={inspecting} onClose={() => setInspecting(null)} />}

      {infoKey && (
        <CredentialInfoModal
          idKey={infoKey}
          didWeb={didWeb}
          issuerDid={{ notary: notaryVC?._jwt?.header?.iss, compliance: complianceVC?._jwt?.header?.iss }[infoKey] ?? null}
          rulesVersion={infoKey === 'compliance' ? (complianceVC?.credentialSubject?.['gx:rulesVersion'] ?? null) : null}
          engineVersion={infoKey === 'compliance' ? (complianceVC?.credentialSubject?.['gx:engineVersion'] ?? null) : null}
          onClose={() => setInfoKey(null)}
        />
      )}

      {showTemplate && (
        <TemplateModal
          didWeb={location && !location.legacy ? didWeb : null}
          baseUrl={location && !location.legacy ? location.baseUrl : null}
          companyName={orgName}
          countryCode={hqCountry}
          validFrom={effectiveValidity?.validFrom}
          validUntil={effectiveValidity?.validUntil}
          validityMonths={credentialValidityMonths}
          lpJwt={setJwts.legalPerson}
          didDocument={credentialSetInfo?.didDocument ?? null}
          certPem={x509Cert?.content ?? null}
          onClose={() => setShowTemplate(false)}
        />
      )}

      {showLab && <CryptoLabModal officialTermsHash={termsHash} onClose={() => setShowLab(false)} />}

      {showPublish && (
        <PublishModal
          open
          files={publishFiles}
          host={location?.domain}
          onClose={() => setShowPublish(false)}
          onPublished={handlePublished}
          onRunningChange={(running) => setPublishingWith(running ? 'ftp' : null)}
        />
      )}
      {uploaderPrompt && uploaderOn && (
        <UploaderPublishModal
          open
          files={uploaderFiles}
          location={location}
          reason={uploaderPrompt}
          onClose={() => setUploaderPrompt(null)}
          onPublished={handlePublished}
          onRunningChange={(running) => setPublishingWith(running ? 'uploader' : null)}
        />
      )}
    </div>
  );

  function renderCard(idKey, credential) {
    const info = CREDENTIAL_INFO[idKey];
    const issuer = idKey === 'notary' || idKey === 'compliance' ? credential._jwt?.header?.iss : didWeb;
    return (
      <CredentialCard
        key={idKey}
        idKey={idKey}
        name={info.name}
        title={idKey === 'vp' ? info.title : (orgName || info.title)}
        issuerText={`${idKey === 'vp' ? 'Signed' : 'Issued'} by ${issuer}`}
        jwt={jwtOf(credential)}
        fileName={HOSTED_FILE_NAMES[idKey]}
        badge={info.signer}
        failed={failedCredentials.includes(idKey)}
        onInfo={() => setInfoKey(idKey)}
        onTemplate={idKey === 'lp' ? () => setShowTemplate(true) : undefined}
        onVerify={() => verifyCredential(idKey, credential)}
        isVerifying={verifyingKey === idKey}
        verifyDisabled={verifyingKey !== null}
        onView={() => setViewing({ idKey, credential })}
      />
    );
  }
}

function StatusLine({ ok, text }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', fontWeight: '600', color: ok ? 'var(--color-success-text)' : '#b45309' }}>
      {ok ? <CheckCircle2 size={16} className="shrink-0" /> : <AlertTriangle size={16} className="shrink-0" />}
      <span>{text}</span>
    </div>
  );
}

// Below 1024 px only (phone and tablet). The panels and modals of this page (all rendered inside
// this root) set dozens of 22-28 px button heights and small inline font sizes for the desktop
// layout. These variants give about 40 px tap targets on narrow screens and keep icons from
// shrinking beside wrapped text; NARROW_FONTS raises the inline 0.59-0.74rem texts to 12 px (an
// attribute selector on the inline style, which Tailwind cannot express). Desktop is untouched.
const NARROW = [
  'max-lg:[&_button]:min-h-10 max-lg:[&_select]:min-h-10 max-lg:[&_input.form-input]:min-h-10 max-lg:[&_[role=button]]:min-h-10',
  'max-lg:[&_a.btn-cyan]:min-h-10 max-lg:[&_a.btn-secondary]:min-h-10 max-lg:[&_a[download]]:min-h-10',
  'max-lg:[&_button[aria-label]]:min-w-10 max-lg:[&_[data-credential]_a[download]]:min-w-10',
  'max-lg:[&_svg]:shrink-0'
].join(' ');
const NARROW_FONTS = `@media (max-width: 1023.98px) {
  ${['0.59rem', '0.65rem', '0.66rem', '0.68rem', '0.7rem', '0.71rem', '0.72rem', '0.74rem']
    .map(v => `.cred-view [style*="font-size: ${v}"]`).join(', ')} { font-size: 0.75rem !important; }
}`;

const styles = {
  noticeLine: {
    fontSize: '0.78rem',
    color: '#b45309',
    display: 'flex',
    gap: '0.4rem'
  },
  publishBtn: {
    height: '36px',
    padding: '0 1rem',
    fontSize: '0.8rem',
    fontWeight: '700',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.45rem',
    borderRadius: '8px',
    cursor: 'pointer',
    background: 'linear-gradient(98deg, #2563eb 0%, #7c3aed 100%)',
    color: '#ffffff',
    border: 'none'
  },
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2rem',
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
  workspace: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
    alignItems: 'stretch',
    width: '100%',
  },
  formPanel: {
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  outputPanel: {
    width: '100%',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.5rem',
  },
  sectionTitle: {
    fontSize: '1.15rem',
    fontWeight: '700',
    fontFamily: 'var(--font-display)',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '0.75rem',
  },
  formGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '1rem',
  },
  formGroup: {
    display: 'flex',
    flexDirection: 'column',
  },
  formGroupFull: {
    gridColumn: 'span 2',
    display: 'flex',
    flexDirection: 'column',
  },
  certMeta: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.25rem',
  },
  metaLabel: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-secondary))',
    fontWeight: '600',
  },
  metaVal: {
    fontSize: '0.8rem',
    padding: '0.25rem 0.5rem',
    borderRadius: '4px',
    backgroundColor: 'var(--bg-mono)',
  },
  termsBox: {
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '10px',
    padding: '1rem',
  },
  credentialsList: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
    marginTop: '1rem',
  },
  credCard: {
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '10px',
    padding: '1rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.75rem',
  },
  credCardHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: '1rem',
  },
  credCardTitle: {
    fontSize: '0.9rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-primary))',
  },
  credCardType: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-secondary))',
    display: 'block',
    marginTop: '0.15rem',
  },
  credCardIssuer: {
    fontSize: '0.7rem',
    color: 'hsl(var(--color-text-muted))',
    display: 'block',
    marginTop: '0.15rem',
    fontFamily: 'var(--font-mono)',
  },
  credCardRight: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: '0.5rem',
  },
  cardActions: {
    display: 'flex',
    gap: '0.35rem',
  },
  actionBtn: {
    background: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    borderRadius: '4px',
    color: 'hsl(var(--color-text-secondary))',
    cursor: 'pointer',
    padding: '0.3rem',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  complianceAlert: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    marginTop: '0.75rem',
    backgroundColor: 'var(--bg-success-badge)',
    border: '1px solid var(--border-success-badge)',
    padding: '0.5rem 0.75rem',
    borderRadius: '6px',
    justifyContent: 'center',
  },
  modalOverlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    backdropFilter: 'blur(8px)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
  modalContent: {
    backgroundColor: 'hsl(var(--bg-card))',
    border: '1px solid var(--border-color)',
    borderRadius: '16px',
    width: '90%',
    maxWidth: '520px',
    boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5), 0 0 25px rgba(139, 92, 246, 0.15)',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
  },
  modalHeader: {
    padding: '1.25rem 1.5rem',
    borderBottom: '1px solid var(--border-color)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: '1.15rem',
    fontWeight: '700',
    color: 'hsl(var(--color-text-primary))',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    fontFamily: 'var(--font-display)',
  },
  modalCloseBtn: {
    background: 'none',
    border: 'none',
    color: 'hsl(var(--color-text-muted))',
    fontSize: '1.5rem',
    cursor: 'pointer',
    padding: 0,
    lineHeight: 1,
  },
  modalBody: {
    padding: '1.5rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '1.25rem',
    maxHeight: '400px',
    overflowY: 'auto',
    textAlign: 'left',
  },
  banner: {
    padding: '1.2rem 1.4rem',
    backgroundColor: 'rgba(56, 189, 248, 0.05)',
    border: '1px solid rgba(56, 189, 248, 0.3)',
    borderRadius: '16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.85rem'
  },
  inlineLabel: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.5rem',
    flex: '1 1 260px',
    fontSize: '0.82rem',
    fontWeight: '700',
    color: '#334155'
  },
  expiryBox: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.5rem',
    backgroundColor: '#ffffff',
    padding: '3px 8px',
    borderRadius: '10px',
    border: '1px solid #cbd5e1',
    height: '40px',
    justifyContent: 'space-between'
  },
  expiryBtn: {
    border: 'none',
    outline: 'none',
    padding: '0.24rem 0.65rem',
    borderRadius: '5px',
    fontSize: '0.76rem',
    cursor: 'pointer',
    whiteSpace: 'nowrap'
  },
  statusBanner: {
    padding: '0.5rem 0.85rem',
    borderRadius: '8px',
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    border: '1px solid rgba(16, 185, 129, 0.3)',
    color: '#047857',
    fontSize: '0.78rem',
    fontWeight: '600',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem'
  },
  didBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: '0.45rem',
    backgroundColor: '#ffffff',
    padding: '0.75rem 1rem',
    borderRadius: '10px',
    fontSize: '0.8rem',
    border: '1px solid #e2e8f0'
  },
  didRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '0.6rem',
    wordBreak: 'break-all',
    flexWrap: 'wrap'
  },
  didLabel: {
    color: '#475569',
    minWidth: '150px'
  },
  link: {
    color: '#0284c7',
    fontWeight: '600',
    textDecoration: 'underline',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.25rem',
    wordBreak: 'break-all'
  },
  errorLine: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.5rem',
    color: '#dc2626',
    fontSize: '0.8rem',
    fontWeight: '600'
  },
  hostedBox: {
    borderRadius: '10px',
    border: '1px solid #e2e8f0',
    background: '#ffffff',
    overflow: 'hidden'
  },
  hostedHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: '0.6rem',
    padding: '0.55rem 0.9rem',
    background: '#f8fafc',
    borderBottom: '1px solid #e2e8f0'
  },
  countPill: {
    fontSize: '0.68rem',
    fontWeight: '700',
    padding: '0.14rem 0.5rem',
    borderRadius: '999px',
    background: 'rgba(245, 158, 11, 0.14)',
    color: '#b45309',
    border: '1px solid rgba(245, 158, 11, 0.35)'
  },
  countPillOk: {
    background: 'rgba(16, 185, 129, 0.12)',
    color: '#047857',
    border: '1px solid rgba(16, 185, 129, 0.3)'
  },
  miniBtn: {
    height: '26px',
    padding: '0 0.65rem',
    fontSize: '0.71rem',
    fontWeight: '600',
    borderRadius: '6px',
    border: '1px solid #cbd5e1',
    background: '#ffffff',
    color: '#334155',
    cursor: 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.3rem'
  },
  pills: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '0.35rem',
    padding: '0.6rem 0.8rem'
  },
  pill: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.28rem',
    padding: '0.28rem 0.48rem',
    borderRadius: '6px',
    background: '#f8fafc',
    border: '1px solid #e2e8f0',
    color: '#334155',
    textDecoration: 'none',
    whiteSpace: 'nowrap'
  },
  pillFound: {
    background: 'rgba(16, 185, 129, 0.06)',
    border: '1px solid rgba(16, 185, 129, 0.28)',
    color: '#0f172a'
  },
  pillMissing: {
    background: 'rgba(239, 68, 68, 0.06)',
    border: '1px solid rgba(239, 68, 68, 0.3)',
    color: '#b91c1c'
  },
  pillRateLimited: {
    background: 'rgba(245, 158, 11, 0.08)',
    border: '1px solid rgba(245, 158, 11, 0.4)',
    color: '#b45309'
  },
  checkboxRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.6rem',
    marginTop: '0.85rem',
    fontSize: '0.84rem',
    lineHeight: 1.45,
    cursor: 'pointer'
  },
  bigBtn: {
    width: '100%',
    justifyContent: 'center',
    marginTop: '1.25rem',
    height: '50px',
    fontSize: '0.84rem',
    fontWeight: '700',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem'
  },
  hint: {
    fontSize: '0.74rem',
    color: 'hsl(var(--color-text-muted))',
    marginTop: '0.5rem',
    marginBottom: 0,
    lineHeight: 1.45,
    wordBreak: 'break-word'
  },
  linkBtn: {
    background: 'none',
    border: 'none',
    padding: 0,
    color: '#0284c7',
    fontSize: '0.78rem',
    fontWeight: '600',
    textDecoration: 'underline',
    cursor: 'pointer'
  },
  credHeaderRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '1rem',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '0.85rem',
    marginBottom: '1.5rem'
  },
  zipBtn: {
    height: '38px',
    padding: '0 1.1rem',
    fontSize: '0.8rem',
    fontWeight: '700',
    display: 'inline-flex',
    alignItems: 'center',
    gap: '0.45rem',
    borderRadius: '8px',
    cursor: 'pointer',
    background: 'linear-gradient(135deg, #0284c7 0%, #06b6d4 100%)',
    color: '#ffffff',
    border: 'none'
  },
  trashBtn: {
    height: '38px',
    width: '38px',
    padding: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '8px',
    cursor: 'pointer',
    backgroundColor: 'rgba(239, 68, 68, 0.08)',
    color: '#ef4444',
    border: '1px solid rgba(239, 68, 68, 0.25)'
  },
  placeholderCard: {
    padding: '1rem 1.25rem',
    borderRadius: '10px',
    backgroundColor: '#f8fafc',
    border: '1px dashed #cbd5e1',
    color: '#475569',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '1rem',
    flexWrap: 'wrap'
  },
  placeholderCardError: {
    backgroundColor: 'rgba(239, 68, 68, 0.06)',
    border: '1px solid rgba(239, 68, 68, 0.35)',
    borderLeft: '4px solid #ef4444',
    color: '#991b1b'
  },
  warnBox: {
    marginTop: '0.75rem',
    padding: '0.65rem 0.9rem',
    borderRadius: '8px',
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    border: '1px solid rgba(239, 68, 68, 0.3)',
    color: '#ef4444',
    fontSize: '0.78rem',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem'
  },
  codeBlock: {
    margin: 0,
    padding: '0.75rem 1rem',
    borderRadius: '8px',
    backgroundColor: '#0f172a',
    border: '1px solid #334155',
    color: '#e2e8f0',
    fontSize: '0.72rem',
    lineHeight: '1.45',
    fontFamily: 'var(--font-mono)',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-all',
    maxHeight: '200px',
    overflowY: 'auto'
  },
  checkRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '0.6rem',
    padding: '0.6rem 0.8rem',
    borderRadius: '8px',
    border: '1px solid'
  },
  logBox: {
    backgroundColor: '#020617',
    borderRadius: '8px',
    padding: '0.85rem 1rem',
    fontFamily: 'var(--font-mono)',
    fontSize: '0.74rem',
    lineHeight: 1.55,
    display: 'flex',
    flexDirection: 'column',
    gap: '0.35rem',
    minHeight: '120px'
  },
  actorBox: {
    border: '1px solid rgba(139, 92, 246, 0.25)',
    borderRadius: '10px',
    padding: '0.6rem 0.9rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.65rem',
    marginTop: '0.6rem'
  },
  actorHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '0.5rem',
    cursor: 'pointer',
    userSelect: 'none'
  }
};
