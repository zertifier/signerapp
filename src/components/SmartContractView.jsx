import React, { useMemo, useState } from 'react';
import { FileCode, Database, Trash2, Plus, Copy, Server, Check, UploadCloud, Search, ShieldCheck, X, BookOpen, Terminal, AlertTriangle } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { hashKeyOf } from '../contracts/index.js';
import { checkAddress } from '../contracts/common.js';
import { CAPS } from '../contracts/gaiaxRegistries.js';
import { HOSTED_FILE_NAMES, credentialFileUrl, decodeJwt, locationFromBaseUrl } from '../services/credentialSet.js';
import { fetchPublicText } from '../services/api';
import ContractNotConfigured from './common/ContractNotConfigured.jsx';
import ExplorerLink from './common/ExplorerLink.jsx';
import ChainGuard from './common/ChainGuard.jsx';
// The deployed sources (signerapp/contracts/src/): Josep's contracts as he wrote them in this view,
// plus the caps marked `// cap (RESTORE-SPEC §5.1)` (D27). Shown read-only.
import solidityCode from '../../contracts/src/GaiaXCredentialRegistry.sol?raw';
import dataRegistryCode from '../../contracts/src/GaiaXDataRegistry.sol?raw';

// Josep's Smart Contract & IPFS Registry (b4290ec), restored by P6 (RESTORE-SPEC §7.3, D27, D15).
// His two contracts are written for real on the configured chain (runTx: TxConfirmModal, chain
// re-check, receipt + event, I9/I10); the mapping tables come from the contracts' events and the
// batch query from eth_call, both through /signerapp/api/rpc. Removed: randomly generated hash keys and
// CIDs, the "simulate" copy and the local stand-in records. hashKey = 0x + SHA-256 of
// the exact bytes of one of the JWTs of your set; the "IPFS CID" is a CID you type or the
// URL of the file in the set's /.well-known/danube/<org>/<sub>/ folder (OD2), offered only once that URL is known to serve those exact bytes.
// Addresses come only from the server configuration (D8).

// The JWTs of the loaded credential set this page can register (D27).
// `selfIssued`: a kind the set's own DID issues (the notary's and the Clearing House's are not);
// whether a given JWT is yours is then checked from its issuer (see jwtOptionsOf).
const JWT_SOURCES = [
  { id: 'lp', label: 'Legal Person VC', file: HOSTED_FILE_NAMES.lp, selfIssued: true },
  { id: 'tc', label: 'T&C VC', file: HOSTED_FILE_NAMES.tc, selfIssued: true },
  { id: 'lrn', label: 'Registration Number VC (notary)', file: HOSTED_FILE_NAMES.notary, selfIssued: false },
  { id: 'vp', label: 'Verifiable Presentation', file: HOSTED_FILE_NAMES.vp, selfIssued: true },
  { id: 'compliance', label: 'Compliance VC (Clearing House)', file: HOSTED_FILE_NAMES.compliance, selfIssued: false }
];

// The batch writes and reads of the two registries, as the chain slice provides them (slices.chain.gaiax).
const REGISTRY_FUNCTIONS = ['deleteCredentialsOnChain', 'registerDatasOnChain', 'deleteDatasOnChain', 'getCredentials', 'getDatas', 'getCredential', 'getData'];

const HASH_KEY_RE = /^0x[0-9a-fA-F]{64}$/;
const CID_RE = /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{58,}|z[1-9A-HJ-NP-Za-km-z]{40,})$/;
// A file of a credential set's folder: https://<domain>/.well-known/danube/<org>/<sub>/<file> (OD2).
const WELL_KNOWN_URL_RE = /^https:\/\/[A-Za-z0-9.-]+(:\d+)?\/\.well-known\/danube\/[a-z0-9_-]+\/[a-z0-9_-]+\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
/** URL of `file` in the folder of the set at `baseUrl` (its location), or null. */
function fileUrlOf(baseUrl, file) {
  try {
    return baseUrl ? credentialFileUrl(locationFromBaseUrl(baseUrl), file) : null;
  } catch {
    return null;
  }
}
const utf8Length = (text) => new TextEncoder().encode(String(text ?? '')).length;

/** The issuer DID of a compact JWT (header iss, payload iss or issuer), or null. */
function issuerOfJwt(jwt) {
  try {
    const { header, payload } = decodeJwt(jwt);
    const issuer = typeof payload?.issuer === 'object' ? payload.issuer?.id : payload?.issuer;
    return issuer ?? payload?.iss ?? header?.iss ?? null;
  } catch {
    return null;
  }
}

/**
 * The JWTs of the loaded set, each with its hashKey, size, issuer and URL in the set's folder.
 * - `own`: a kind the set's DID issues, whose issuer is the set's DID, and the set is yours: signed in
 *   this session (`holdsKey` true) or, for a set loaded from a domain, a key for its certificate is loaded.
 * - `publication`: 'published' when the set was loaded from its published files (`setPublished`) or
 *   a fetch of the URL returned this exact JWT; else the state of that check ('checking', 'differs',
 *   'missing', 'unchecked'). `published` is true only for 'published'.
 */
function jwtOptionsOf({ jwts, complianceJwt, baseUrl, did = null, holdsKey = false, setPublished = false, publication = {} }) {
  const text = { lp: jwts?.lp, tc: jwts?.tc, lrn: jwts?.lrn, vp: jwts?.vp, compliance: complianceJwt };
  return JWT_SOURCES.filter((s) => typeof text[s.id] === 'string' && text[s.id].length > 0).map((s) => {
    const jwt = text[s.id];
    const hashKey = hashKeyOf(jwt);
    const issuer = issuerOfJwt(jwt);
    const candidate = fileUrlOf(baseUrl, s.file);
    const url = candidate && WELL_KNOWN_URL_RE.test(candidate) ? candidate : null;
    const check = setPublished ? { state: 'published' } : (publication[hashKey] ?? { state: 'unchecked' });
    return {
      ...s,
      jwt,
      hashKey,
      issuer,
      own: s.selfIssued && Boolean(did) && issuer === did && Boolean(holdsKey),
      bytes: utf8Length(jwt),
      url,
      publication: check.state,
      publicationDetail: check.detail ?? null,
      published: check.state === 'published'
    };
  });
}

/** Short words for an option's publication state (select labels and row notes). */
function publicationNote(option) {
  if (!option) return '';
  switch (option.publication) {
    case 'published': return 'published';
    case 'checking': return 'checking the published file…';
    case 'differs': return 'signed; the published file is a different JWT';
    case 'missing': return 'signed, not yet published';
    default: return option.url ? 'signed; publication not checked yet' : 'signed, not yet published';
  }
}

/**
 * The registry value actually used for a row: the typed value, or (auto mode) the option's
 * published URL when that URL is known to serve this JWT, else empty.
 */
function cidValueOf({ auto, typed }, option) {
  if (!auto) return String(typed ?? '');
  return option?.published && option.url ? option.url : '';
}

/**
 * null when `value` is a CID or the published https URL of `option` within the contract's cap,
 * else why not. A published URL must be the chosen JWT's own URL and must serve that JWT (D27, I10).
 */
function cidProblem(value, option = null) {
  const v = String(value ?? '').trim();
  if (!v) {
    if (option?.url && !option.published) return `${option.file} is ${publicationNote(option)} at ${option.url}: type an IPFS CID you pinned, or publish your set first.`;
    return 'Enter an IPFS CID or the published URL of the file (https://<domain>/.well-known/danube/<org>/<folder>/<file>).';
  }
  if (utf8Length(v) > CAPS.cidBytes) return `Longer than ${CAPS.cidBytes} bytes.`;
  if (CID_RE.test(v)) return null;
  if (!WELL_KNOWN_URL_RE.test(v)) return 'Not an IPFS CID (Qm…, b…) nor an https://<domain>/.well-known/danube/<org>/<folder>/<file> URL.';
  if (!option) return null;
  if (v !== option.url) return `This URL is not where ${option.file} of your set is published${option.url ? ` (${option.url})` : ''}.`;
  if (!option.published) return `${option.url}: ${publicationNote(option)}${option.publicationDetail ? ` (${option.publicationDetail})` : ''}.`;
  return null;
}

/** The data registry stores the JWT text itself: only your own published JWTs, within the 8 KiB cap (D27). */
function dataProblem(option) {
  if (!option) return 'Choose a JWT.';
  if (!option.own) return 'Only JWTs issued by your own DID (with your key) can be stored as text.';
  if (option.bytes > CAPS.dataBytes) return `Too large for the contract (${option.bytes} bytes, max ${CAPS.dataBytes}).`;
  if (!option.published) return `Publish it first: ${option.file} is ${publicationNote(option)}${option.url ? ` at ${option.url}` : ''}.`;
  return null;
}

/** Hash keys typed by the user: one per line or comma separated, 0x added when missing. */
function parseHashKeys(text) {
  return String(text ?? '')
    .split(/[\n,;]+/)
    .map((k) => k.trim())
    .filter((k) => k.length > 0)
    .map((k) => (k.startsWith('0x') ? k : '0x' + k));
}

/** Whether a register button may be pressed (D27): a JWT chosen, its value valid, the tick ticked. */
function canRegister({ configured, hasWallet, rows, ticked, busy }) {
  if (!configured || !hasWallet || busy || !ticked) return false;
  if (!rows.length || rows.length > CAPS.batch) return false;
  return rows.every((r) => r.option && !r.problem);
}

/**
 * His single delete: a well-formed key, then "does the record exist for your address?" read from the
 * contract, then the write. Returns { refused } with his message, or { write } to run.
 */
async function deletePlan({ key, owner, read, remove }) {
  if (!HASH_KEY_RE.test(key)) return { refused: 'A hash key is 0x followed by 64 hexadecimal characters.' };
  let exists;
  try {
    exists = Boolean((await read(owner, key))?.exists);
  } catch (err) {
    return { refused: `Could not read the contract: ${err?.message || err}` };
  }
  if (!exists) return { refused: 'No record was found for this hash key or you are not the owner.' };
  return { write: () => remove(key) };
}

/** Rows of the batch query table from getCredentials / getDatas. */
function queryRowsOf(isCredential, rows) {
  return isCredential
    ? rows.map((r) => ({ hashKey: r.hashKey, ipfsCID: r.exists ? r.ipfsCID : 'N/A', encryption: r.exists ? r.encryption : 0, exists: r.exists }))
    : rows.map((r) => ({ hashKey: r.hashKey, base64Data: r.exists ? r.data : 'N/A', isEncrypted: r.exists ? r.isEncrypted : false, exists: r.exists }));
}

/** A receipt's block number (RPC hex quantity, bigint or number) as a decimal string. */
function blockNumberText(blockNumber) {
  try {
    return blockNumber === undefined || blockNumber === null ? '?' : BigInt(blockNumber).toString();
  } catch {
    return String(blockNumber);
  }
}

/** Text of a failed write (TxError codes from src/wallet/txFlow.js), keeping the node's reason. */
function writeErrorMessage(err) {
  const tx = err?.hash ? `\nTransaction: ${err.hash}` : '';
  if (err?.code === 'rejected') {
    return err.stage === 'confirm'
      ? 'You cancelled the transaction. Nothing was sent.'
      : 'The transaction was not signed (declined in the wallet). Nothing was sent.';
  }
  if (err?.code === 'wrongChain') return err.message || 'Your wallet is on another network. Nothing was sent.';
  if (err?.code === 'reverted') return `The transaction was reverted by the contract. Nothing was written.${err.message ? `\n${err.message}` : ''}${tx}`;
  if (err?.code === 'timeout') return `No receipt yet. Check the transaction on the explorer before trying again.${tx}`;
  return err?.message || String(err);
}

// His reference table; each example hash is the SHA-256 of the name (checked on screen, M4).
const ONTOLOGIES = [
  {
    no: 1,
    name: 'Legal Person Certificate',
    type: 'gx:LegalPerson',
    desc: 'The self-description of the company containing legal name, fiscal addresses, and country of jurisdiction.',
    hash: '0x6dc92699a6c2c0411e914035b18227668ac827631a76e0bcecef293a0ec7b9a7'
  },
  {
    no: 2,
    name: 'Issuer Terms & Conditions Certificate',
    type: 'gx:Issuer',
    desc: 'A signed declaration linking the hash of the accepted Gaia-X general Terms and Conditions document.',
    hash: '0x9e90390fff51b48864211f38bf3bf48416cac2faa062e6305e117a6f861edacb'
  },
  {
    no: 3,
    name: 'Notary Registration Certificate',
    type: 'gx:VatID',
    desc: 'A credential issued and signed by the Gaia-X notary service validating the legal company identifier (e.g., VAT, EORI).',
    hash: '0xc886dba61c1a57d1536e353862a67ef680047d00c9c4282cd750594b411c0ce5'
  },
  {
    no: 4,
    name: 'Service Offering Certificate',
    type: 'gx:ServiceOffering',
    desc: 'The detailed description of the service or dataset being cataloged, its usage terms, policies, and geo-locations.',
    hash: '0xcab8e2d0c005b778740bc1efc59cad74a930c2d6b2129e0f80f551b747a95b7f'
  },
  {
    no: 5,
    name: 'Compliance Label Certificate',
    type: 'gx:LabelCredential',
    desc: 'The compliance credential a GXDCH v2 (Loire) Clearing House such as deltaDAO signs, stating that the self-descriptions comply with the rules version it names (gx:rulesVersion). Through a Gaia-X Danube v3 Compliance Dispatcher the compliance credential is a gx:ParticipantComplianceCredential instead.',
    hash: '0x7cd78a460aa66383a2e280530e19cdd62f353c2756cab1690ba5209029300058'
  },
  {
    no: 6,
    name: 'X.509 Certificate Metadata',
    type: 'gx:X509Certificate',
    desc: 'The metadata and public key information of the X.509 certificate used by the participant for digital signatures.',
    hash: '0x3633ae7b769b807f767ad3d49c2b527083dd38d5a14128de673039d53e4aca85'
  },
  {
    no: 7,
    name: 'Contract Agreement',
    type: 'gx:ContractAgreement',
    desc: 'The instance of a usage policy agreement signed by both the provider and the consumer to authorize data transactions.',
    hash: '0x1e2b5dc117ccd102bb98a037ea6357a46cb820e0e641582a3242e1d3788ddc42'
  },
  {
    no: 8,
    name: 'FTP Server',
    type: '',
    desc: 'To save the ftp server in a decentralized way',
    hash: '0x8f7d98342ca2c88fd353a8626e2a67ef880047d0cc9c4282cd75c59fb11cce58'
  }
];

/** His rows with the recomputed SHA-256 of each name and whether it matches his hash. */
function ontologyRows() {
  return ONTOLOGIES.map((item) => {
    const recomputed = hashKeyOf(item.name);
    return { ...item, recomputed, matches: recomputed.toLowerCase() === item.hash.toLowerCase() };
  });
}

/**
 * `fetchText` reads a public https URL through the resolve relay (I5); a prop only so the tests can
 * stand in for it.
 */
export default function SmartContractView({ initialContract = 'credential', initialTab = 'contract', initialWriteMode = 'batch', fetchText = fetchPublicText } = {}) {
  const {
    registeredCredentials,
    registeredData,
    registerCredentialOnChain,
    registerCredentialsOnChain,
    deleteCredentialOnChain,
    registerData,
    deleteData,
    walletAddress,
    jwts,
    complianceJwt,
    credentialSetInfo,
    activeSigningKey,
    slices
  } = useApp();

  const configSlice = slices?.config ?? {};
  const chainSlice = slices?.chain ?? {};
  const chainId = chainSlice.chainId ?? configSlice.defaultChainId ?? 100;
  const chainName = configSlice.chains?.[chainId]?.name ?? (chainId === 100 ? 'Gnosis' : `chain ${chainId}`);
  const contracts = chainSlice.contracts ?? {};
  const smartContractRecords = registeredCredentials ?? [];
  const smartContractDataRecords = registeredData ?? [];

  const [selectedContract, setSelectedContract] = useState(initialContract); // 'credential', 'data'
  const [singleJwtId, setSingleJwtId] = useState('');
  // The single form's registry value: typed by you (auto false) or the chosen JWT's URL (auto true).
  const [ipfsCID, setIpfsCID] = useState('');
  const [ipfsAuto, setIpfsAuto] = useState(true);
  const [encryptionVal, setEncryptionVal] = useState('0'); // 0, 1, 2

  const [deleteHashKey, setDeleteHashKey] = useState('');
  const [activeTab, setActiveTab] = useState(initialTab); // contract, registry, query, ontologies
  const [activeWriteMode, setActiveWriteMode] = useState(initialWriteMode); // single, batch

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedHashId, setCopiedHashId] = useState(null);
  const [showDeploySteps, setShowDeploySteps] = useState(false);

  // Batch Registry Rows state (Credential): a JWT of the set, its CID / URL (typed, or auto: the
  // JWT's published URL), his hash marking
  const emptyCredentialRow = () => ({ jwtId: '', ipfsCID: '', auto: true, encryptionVal: '1' });
  const [batchRows, setBatchRows] = useState([emptyCredentialRow()]);

  // Batch Registry Rows state (Data): a JWT of the set as the text
  const [batchDataRows, setBatchDataRows] = useState([
    { jwtId: '' }
  ]);

  // "Public and permanent" acknowledgements (D27), one per form
  const [singleTicked, setSingleTicked] = useState(false);
  const [batchTicked, setBatchTicked] = useState(false);
  const [busy, setBusy] = useState(null);
  // Result of fetching each JWT's published URL, by hashKey: { state, detail? }
  const [publication, setPublication] = useState({});

  // Selected records for batch deletion
  const [selectedRecordKeys, setSelectedRecordKeys] = useState([]);
  const [selectedDataRecordKeys, setSelectedDataRecordKeys] = useState([]);

  // Batch Query state
  const [queryHashKeysText, setQueryHashKeysText] = useState('');
  const [queryOwnerAddress, setQueryOwnerAddress] = useState(walletAddress || '');
  const [queryResults, setQueryResults] = useState(null);
  const [querySource, setQuerySource] = useState(null);

  const [modalConfig, setModalConfig] = useState({
    isOpen: false,
    title: '',
    message: '',
    tx: null,
    onConfirm: null
  });

  const customAlert = (title, message, tx = null) => {
    return new Promise((resolve) => {
      setModalConfig({
        isOpen: true,
        title,
        message,
        tx,
        onConfirm: () => resolve(true)
      });
    });
  };

  const isCredential = selectedContract === 'credential';
  const contractName = isCredential ? 'GaiaXCredentialRegistry' : 'GaiaXDataRegistry';
  const contractAddress = (isCredential ? contracts.credentialRegistry : contracts.dataRegistry) ?? null;
  const configured = Boolean(contractAddress);
  const hasWallet = Boolean(walletAddress);
  const readError = chainSlice.errors?.[isCredential ? 'registeredCredentials' : 'registeredData'] ?? null;

  // A set loaded from a domain (credentialSetInfo.published) is yours only with a key for its
  // certificate; a set signed in this session was signed with your key.
  const setPublished = credentialSetInfo?.published === true;
  const holdsKey = setPublished ? Boolean(activeSigningKey) : Boolean(credentialSetInfo);
  const jwtOptions = useMemo(
    () => jwtOptionsOf({
      jwts,
      complianceJwt,
      baseUrl: credentialSetInfo?.baseUrl ?? null,
      did: credentialSetInfo?.did ?? null,
      holdsKey,
      setPublished,
      publication
    }),
    [jwts, complianceJwt, credentialSetInfo?.baseUrl, credentialSetInfo?.did, holdsKey, setPublished, publication]
  );
  const optionById = (id) => jwtOptions.find((o) => o.id === id) ?? null;

  /** Fetches the option's published URL (resolve relay) and keeps whether it serves this exact JWT. */
  const checkPublication = (option) => {
    if (!option?.url || option.publication === 'published' || option.publication === 'checking') return;
    const { hashKey, url, jwt } = option;
    setPublication((prev) => ({ ...prev, [hashKey]: { state: 'checking' } }));
    Promise.resolve()
      .then(() => fetchText(url))
      .then(
        (served) => setPublication((prev) => ({
          ...prev,
          [hashKey]: String(served ?? '').trim() === jwt ? { state: 'published' } : { state: 'differs' }
        })),
        (err) => setPublication((prev) => ({ ...prev, [hashKey]: { state: 'missing', detail: err?.message || String(err) } }))
      );
  };

  const singleOption = optionById(singleJwtId);
  const singleCid = cidValueOf({ auto: ipfsAuto, typed: ipfsCID }, singleOption);
  const singleRow = isCredential
    ? { option: singleOption, problem: singleOption ? cidProblem(singleCid, singleOption) : 'Choose a JWT.' }
    : { option: singleOption, problem: dataProblem(singleOption) };
  const batchRowStates = isCredential
    ? batchRows.map((row) => {
      const option = optionById(row.jwtId);
      const cid = cidValueOf({ auto: row.auto, typed: row.ipfsCID }, option);
      return { option, cid, problem: option ? cidProblem(cid, option) : 'Choose a JWT.' };
    })
    : batchDataRows.map((row) => {
      const option = optionById(row.jwtId);
      return { option, problem: dataProblem(option) };
    });
  const batchKeys = batchRowStates.map((r) => r.option?.hashKey).filter(Boolean);
  const batchDuplicate = new Set(batchKeys).size !== batchKeys.length;
  const singleEnabled = canRegister({ configured, hasWallet, rows: [singleRow], ticked: singleTicked, busy });
  const batchEnabled = !batchDuplicate && canRegister({ configured, hasWallet, rows: batchRowStates, ticked: batchTicked, busy });

  // His batch writes and reads of the two registries: the chain slice's own functions only
  // (slices.chain.gaiax: runTx with TxConfirmModal, chain re-check, receipt + event for the writes,
  // I9/I10; eth_call through /signerapp/api/rpc for the reads, D12). One it does not provide fails
  // with a message; the view never builds or sends a transaction itself.
  const registries = () => {
    const g = chainSlice.gaiax ?? {};
    return Object.fromEntries(REGISTRY_FUNCTIONS.map((name) => [name, typeof g[name] === 'function'
      ? g[name]
      : () => Promise.reject(new Error(`${name}: not available from the chain slice.`))]));
  };

  const copyCode = () => {
    const codeToCopy = isCredential ? solidityCode : dataRegistryCode;
    navigator.clipboard.writeText(codeToCopy);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  /** Runs one chain write and reports it: success only after the receipt and the event (I10). */
  const runWrite = async (label, write) => {
    setBusy(label);
    try {
      const result = await write();
      await customAlert('Success', `${label}: confirmed in block ${blockNumberText(result?.receipt?.blockNumber)} on ${chainName}.`, result?.hash ?? null);
      return true;
    } catch (err) {
      await customAlert('Error', writeErrorMessage(err));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    if (!singleEnabled) return;
    const option = singleRow.option;
    if (isCredential) {
      const ok = await runWrite('Credential registered', () => registerCredentialOnChain(option.hashKey, singleCid.trim(), Number(encryptionVal)));
      if (ok) {
        setSingleJwtId('');
        setIpfsCID('');
        setIpfsAuto(true);
        setSingleTicked(false);
      }
    } else {
      const ok = await runWrite('Data registered', () => registerData(option.hashKey, option.jwt, false));
      if (ok) {
        setSingleJwtId('');
        setSingleTicked(false);
      }
    }
  };

  const handleBatchRegisterSubmit = async (e) => {
    e.preventDefault();
    if (!batchEnabled) return;
    if (isCredential) {
      const keys = batchRowStates.map((r) => r.option.hashKey);
      const cids = batchRowStates.map((r) => r.cid.trim());
      const encs = batchRows.map((r) => Number(r.encryptionVal));
      const ok = await runWrite(`Batch of ${keys.length} credentials registered`, () => registerCredentialsOnChain(keys, cids, encs));
      if (ok) {
        setBatchRows([emptyCredentialRow()]);
        setBatchTicked(false);
      }
    } else {
      const keys = batchRowStates.map((r) => r.option.hashKey);
      const datas = batchRowStates.map((r) => r.option.jwt);
      const encs = batchRowStates.map(() => false);
      const ok = await runWrite(`Batch of ${keys.length} data records registered`, () => registries().registerDatasOnChain(keys, datas, encs));
      if (ok) {
        setBatchDataRows([{ jwtId: '' }]);
        setBatchTicked(false);
      }
    }
  };

  /** Deletes one of your records after checking it exists for your address (his "not found" message). */
  const deleteOne = async (key) => {
    const r = registries();
    const plan = await deletePlan({
      key,
      owner: walletAddress,
      read: isCredential ? r.getCredential : r.getData,
      remove: isCredential ? deleteCredentialOnChain : deleteData
    });
    if (plan.refused) {
      await customAlert(HASH_KEY_RE.test(key) ? 'Error' : 'Input Required', plan.refused);
      return false;
    }
    return runWrite('Record deleted', plan.write);
  };

  const handleDelete = async (e) => {
    e.preventDefault();
    if (!deleteHashKey || !configured || !hasWallet || busy) return;

    let formattedHashKey = deleteHashKey.trim();
    if (!formattedHashKey.startsWith('0x')) {
      formattedHashKey = '0x' + formattedHashKey;
    }
    if (await deleteOne(formattedHashKey)) setDeleteHashKey('');
  };

  const handleBatchDeleteSelected = async () => {
    const keys = isCredential ? selectedRecordKeys : selectedDataRecordKeys;
    if (keys.length === 0 || busy) return;
    if (keys.length > CAPS.batch) {
      await customAlert('Too many records', `Select at most ${CAPS.batch} records per transaction.`);
      return;
    }
    const ok = await runWrite(`Batch of ${keys.length} records deleted`, () => (isCredential
      ? registries().deleteCredentialsOnChain(keys)
      : registries().deleteDatasOnChain(keys)));
    if (ok) {
      if (isCredential) setSelectedRecordKeys([]);
      else setSelectedDataRecordKeys([]);
    }
  };

  const handleSelectRecord = (hashKey) => {
    if (isCredential) {
      setSelectedRecordKeys(prev => {
        if (prev.includes(hashKey)) {
          return prev.filter(k => k !== hashKey);
        } else {
          return [...prev, hashKey];
        }
      });
    } else {
      setSelectedDataRecordKeys(prev => {
        if (prev.includes(hashKey)) {
          return prev.filter(k => k !== hashKey);
        } else {
          return [...prev, hashKey];
        }
      });
    }
  };

  // Every record listed is yours: the lists come from the events of your address.
  const handleSelectAllRecords = () => {
    if (isCredential) {
      if (selectedRecordKeys.length === smartContractRecords.length) {
        setSelectedRecordKeys([]);
      } else {
        setSelectedRecordKeys(smartContractRecords.map(r => r.hashKey));
      }
    } else {
      if (selectedDataRecordKeys.length === smartContractDataRecords.length) {
        setSelectedDataRecordKeys([]);
      } else {
        setSelectedDataRecordKeys(smartContractDataRecords.map(r => r.hashKey));
      }
    }
  };

  const handleAddBatchRow = () => {
    if (isCredential) {
      setBatchRows(prev => (prev.length >= CAPS.batch ? prev : [...prev, emptyCredentialRow()]));
    } else {
      setBatchDataRows(prev => (prev.length >= CAPS.batch ? prev : [...prev, { jwtId: '' }]));
    }
  };

  const handleRemoveBatchRow = (index) => {
    if (isCredential) {
      setBatchRows(prev => prev.filter((_, i) => i !== index));
    } else {
      setBatchDataRows(prev => prev.filter((_, i) => i !== index));
    }
  };

  const handleBatchRowChange = (index, field, value) => {
    if (isCredential) {
      setBatchRows(prev => prev.map((row, i) => {
        if (i !== index) return row;
        if (field === 'ipfsCID') return { ...row, ipfsCID: value, auto: !value.trim() };
        if (field !== 'jwtId') return { ...row, [field]: value };
        // Another JWT: the value follows it (its published URL, or empty) unless you typed it before
        // choosing any JWT. A value meant for the previous JWT is never kept (D27, I10).
        const keepTyped = !row.auto && row.jwtId === '' && row.ipfsCID.trim() !== '';
        return keepTyped ? { ...row, jwtId: value } : { ...row, jwtId: value, ipfsCID: '', auto: true };
      }));
    } else {
      setBatchDataRows(prev => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
    }
    if (field === 'jwtId') checkPublication(optionById(value));
  };

  const handleSingleJwtChange = (id) => {
    const keepTyped = !ipfsAuto && singleJwtId === '' && ipfsCID.trim() !== '';
    if (!keepTyped) {
      setIpfsCID('');
      setIpfsAuto(true);
    }
    setSingleJwtId(id);
    checkPublication(optionById(id));
  };

  // His "Auto-load LP & TC VCs": the real hash of each JWT and its URL in the set's folder once published.
  const autofillBatchWithVCs = async () => {
    const lp = optionById('lp');
    const tc = optionById('tc');
    const rows = [lp, tc].filter(Boolean);

    if (rows.length === 0) {
      await customAlert("Credentials Not Found", "No signed credentials found in active memory. Please upload your X.509 certificate and generate them in the 'Credentials' tab first.");
      return;
    }

    if (isCredential) {
      setBatchRows(rows.map((o) => ({ jwtId: o.id, ipfsCID: '', auto: true, encryptionVal: '1' /* SHA-256 */ })));
    } else {
      setBatchDataRows(rows.map((o) => ({ jwtId: o.id })));
    }
    rows.forEach(checkPublication);
  };

  // His "Quick Upload": fills the form from one of your JWTs (real hash; its URL once it is known to
  // serve this JWT; nothing is uploaded).
  const quickFill = (id) => {
    const option = optionById(id);
    if (!option) return;
    setSingleJwtId(id);
    setIpfsCID('');
    setIpfsAuto(true);
    if (isCredential) setEncryptionVal('1'); // the hashKey is a SHA-256 digest
    checkPublication(option);
  };

  const handleBatchQuery = async (e) => {
    e.preventDefault();
    if (!queryHashKeysText.trim()) {
      await customAlert('Input Required', 'Please enter at least one Hash Key.');
      return;
    }

    const keys = parseHashKeys(queryHashKeysText);
    const bad = keys.find((k) => !HASH_KEY_RE.test(k));
    if (bad) {
      await customAlert('Input Required', `Not a hash key (0x + 64 hexadecimal characters): ${bad}`);
      return;
    }
    if (keys.length > CAPS.batch) {
      await customAlert('Input Required', `Query at most ${CAPS.batch} hash keys at a time.`);
      return;
    }

    let owner;
    try {
      owner = checkAddress(queryOwnerAddress.trim() || walletAddress, 'owner address');
    } catch (err) {
      await customAlert('Input Required', err.message);
      return;
    }

    setBusy('query');
    try {
      const r = registries();
      const rows = await (isCredential ? r.getCredentials(owner, keys) : r.getDatas(owner, keys));
      setQueryResults(queryRowsOf(isCredential, rows));
      setQuerySource({ fn: isCredential ? 'getCredentials' : 'getDatas', owner, address: contractAddress, at: new Date().toISOString() });
    } catch (err) {
      setQueryResults(null);
      setQuerySource(null);
      await customAlert('Error', `The query failed: ${err?.message || err}`);
    } finally {
      setBusy(null);
    }
  };

  const publicNotice = (ticked, setTicked, id) => (
    <div style={styles.publicNotice}>
      <input
        type="checkbox"
        id={id}
        checked={ticked}
        onChange={(e) => setTicked(e.target.checked)}
        style={{ cursor: 'pointer', marginTop: '0.2rem' }}
      />
      <label htmlFor={id} style={{ fontSize: '0.78rem', cursor: 'pointer', color: 'hsl(var(--color-text-secondary))', lineHeight: 1.45 }}>
        {isCredential
          ? 'Public and permanent: the hash key and the CID / URL are written to a public chain, anyone can read them forever, and deleting the record later does not remove it from the chain history. I confirm it contains no personal data.'
          : 'Public and permanent: the whole JWT text is written to a public chain, anyone can read it forever, and deleting the record later does not remove it from the chain history. I confirm it contains no personal data.'}
      </label>
    </div>
  );

  /** Where the chosen JWT is published, as far as this page knows (I10). */
  const publicationLine = (option) => {
    if (option.published) return option.url ? `Published: ${option.url} serves this exact JWT.` : 'Loaded from your published set.';
    if (!option.url) return 'Signed, not yet published: no published URL to reference. Type an IPFS CID you pinned.';
    if (option.publication === 'checking') return `Checking ${option.url}…`;
    if (option.publication === 'differs') return `${option.url} serves a different JWT: publish this set first, or type an IPFS CID you pinned.`;
    if (option.publication === 'missing') return `Not published at ${option.url}${option.publicationDetail ? ` (${option.publicationDetail})` : ''}: publish your set first, or type an IPFS CID you pinned.`;
    return `Not checked yet whether ${option.url} serves this JWT.`;
  };

  const jwtSelect = (value, onChange, compact = false) => (
    <select
      className="form-select"
      style={compact ? { fontSize: '0.75rem', padding: '0.5rem' } : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{jwtOptions.length ? 'Choose one of the JWTs of your set…' : 'No signed credentials loaded'}</option>
      {jwtOptions.map((o) => {
        const tooBig = !isCredential && o.bytes > CAPS.dataBytes;
        const notOwn = !isCredential && !o.own;
        return (
          <option key={o.id} value={o.id} disabled={tooBig || notOwn}>
            {`${o.label} (${o.file}, ${o.bytes} bytes) — ${publicationNote(o)}${tooBig ? ' — over 8 KiB' : ''}${notOwn ? ' — not issued by you' : ''}`}
          </option>
        );
      })}
    </select>
  );

  const deploymentSteps = (
    <div style={{ marginTop: '0.75rem' }}>
      <button type="button" className="btn-secondary max-lg:!min-h-[40px]" onClick={() => setShowDeploySteps((v) => !v)} style={{ fontSize: '0.78rem', padding: '0.4rem 0.8rem' }}>
        <Terminal size={14} />
        <span>{showDeploySteps ? 'Hide deployment steps' : 'Deployment steps'}</span>
      </button>
      {showDeploySteps && (
        <div style={{ marginTop: '0.75rem', fontSize: '0.8rem', color: 'hsl(var(--color-text-secondary))', lineHeight: 1.5 }}>
          <p style={{ margin: '0 0 0.5rem' }}>
            The contracts are deployed by the operator from a hardware wallet, never from this page. From <span className="mono-display">signerapp/contracts</span>:
          </p>
          <pre style={{ ...styles.codePre, maxHeight: 'none', padding: '1rem', whiteSpace: 'pre-wrap' }} className="mono-display max-lg:!max-w-full max-lg:![overflow-wrap:anywhere] max-sm:!p-3">
            {`# 1. build and test (Foundry)
forge build && forge test

# 2. deploy GaiaXCredentialRegistry, GaiaXDataRegistry (and the data-space contracts)
#    GNOSIS_RPC_URL and GNOSISSCAN_API_KEY set in the environment
OWNER=<Safe address> forge script script/Deploy.s.sol --rpc-url gnosis --ledger --broadcast --verify

# 3. record the addresses and the deploy block
#    config.d/chains.json: contracts.credentialRegistry, contracts.dataRegistry, deployBlock
#    (or the Portainer override file /srv/signerapp-config/override.json)

# 4. regenerate the relay allowlist, then redeploy the site
node script/gen-allowlist.mjs`}
          </pre>
          <p style={{ margin: '0.5rem 0 0' }}>
            This page reads the addresses from the server configuration (<span className="mono-display">/signerapp/api/config</span>); there is no address to paste here.
          </p>
        </div>
      )}
    </div>
  );

  const contractStatus = configured ? (
    <div style={styles.addressLine} className="max-lg:![overflow-wrap:anywhere] max-lg:!min-w-0">
      <span>{contractName} on {chainName} (chain {chainId}):</span>
      <ExplorerLink chainId={chainId} address={contractAddress} />
    </div>
  ) : (
    <ContractNotConfigured name={contractName} chainId={chainId}>
      {deploymentSteps}
    </ContractNotConfigured>
  );

  const ontologies = ontologyRows();

  return (
    <div style={styles.container}>
      {/* Header */}
      <div>
        <h1 style={styles.title} className="max-md:!text-[1.6rem] max-md:!leading-tight">Smart Contract & IPFS Registry</h1>
        <p style={styles.subtitle}>
          View the Solidity code and register the SHA-256 hashes of your published Gaia-X credentials on {chainName}, referenced to IPFS or to your published files (/.well-known/danube/…).
        </p>
      </div>

      {/* Contract Switcher */}
      <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
        <button
          className="max-lg:!min-h-[40px] max-sm:!text-left"
          onClick={() => {
            setSelectedContract('credential');
            setQueryResults(null);
            setQuerySource(null);
            setSingleJwtId('');
            setIpfsCID('');
            setIpfsAuto(true);
          }}
          style={{
            padding: '0.6rem 1.2rem',
            borderRadius: '20px',
            border: selectedContract === 'credential' ? '1px solid hsl(var(--color-primary))' : '1px solid var(--border-color)',
            backgroundColor: selectedContract === 'credential' ? 'rgba(167, 139, 250, 0.1)' : 'rgba(255, 255, 255, 0.02)',
            color: selectedContract === 'credential' ? 'hsl(var(--color-primary))' : 'hsl(var(--color-text-secondary))',
            cursor: 'pointer',
            fontWeight: '700',
            fontSize: '0.82rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            transition: 'all 0.2s ease',
            boxShadow: selectedContract === 'credential' ? '0 0 15px rgba(167, 139, 250, 0.15)' : 'none'
          }}
        >
          <FileCode size={14} />
          <span>GaiaXCredentialRegistry (IPFS / VCs)</span>
        </button>
        <button
          className="max-lg:!min-h-[40px] max-sm:!text-left"
          onClick={() => {
            setSelectedContract('data');
            setQueryResults(null);
            setQuerySource(null);
            setSingleJwtId('');
            setIpfsCID('');
            setIpfsAuto(true);
          }}
          style={{
            padding: '0.6rem 1.2rem',
            borderRadius: '20px',
            border: selectedContract === 'data' ? '1px solid hsl(var(--color-secondary))' : '1px solid var(--border-color)',
            backgroundColor: selectedContract === 'data' ? 'rgba(6, 182, 212, 0.1)' : 'rgba(255, 255, 255, 0.02)',
            color: selectedContract === 'data' ? 'hsl(var(--color-secondary))' : 'hsl(var(--color-text-secondary))',
            cursor: 'pointer',
            fontWeight: '700',
            fontSize: '0.82rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            transition: 'all 0.2s ease',
            boxShadow: selectedContract === 'data' ? '0 0 15px rgba(6, 182, 212, 0.15)' : 'none'
          }}
        >
          <Database size={14} />
          <span>GaiaXDataRegistry (Base64 Texts)</span>
        </button>
      </div>

      {/* Tabs */}
      <div style={styles.tabContainer} className="max-lg:!overflow-x-auto max-lg:!max-w-full max-lg:!gap-1 max-sm:!flex-wrap max-sm:!overflow-x-visible">
        <button
          onClick={() => setActiveTab('contract')}
          className="max-lg:!shrink-0 max-lg:!whitespace-nowrap max-lg:!min-h-[40px] max-sm:!px-3"
          style={{ ...styles.tabBtn, ...(activeTab === 'contract' ? styles.tabBtnActive : {}) }}
        >
          <FileCode size={16} />
          <span>Smart Contract (Solidity)</span>
        </button>
        <button
          onClick={() => setActiveTab('registry')}
          className="max-lg:!shrink-0 max-lg:!whitespace-nowrap max-lg:!min-h-[40px] max-sm:!px-3"
          style={{ ...styles.tabBtn, ...(activeTab === 'registry' ? styles.tabBtnActive : {}) }}
        >
          <Database size={16} />
          <span>Write & Delete</span>
        </button>
        <button
          onClick={() => setActiveTab('query')}
          className="max-lg:!shrink-0 max-lg:!whitespace-nowrap max-lg:!min-h-[40px] max-sm:!px-3"
          style={{ ...styles.tabBtn, ...(activeTab === 'query' ? styles.tabBtnActive : {}) }}
        >
          <Search size={16} />
          <span>Batch Query</span>
        </button>
        <button
          onClick={() => setActiveTab('ontologies')}
          className="max-lg:!shrink-0 max-lg:!whitespace-nowrap max-lg:!min-h-[40px] max-sm:!px-3"
          style={{ ...styles.tabBtn, ...(activeTab === 'ontologies' ? styles.tabBtnActive : {}) }}
        >
          <BookOpen size={16} />
          <span>Ontologies</span>
        </button>
      </div>

      {(activeTab === 'registry' || activeTab === 'query') && (
        <>
          {contractStatus}
          {configured && hasWallet && <ChainGuard requiredChainId={chainId} />}
        </>
      )}

      {activeTab === 'contract' ? (
        <div className="glass-panel max-sm:!p-4" style={styles.codePanel}>
          <div style={styles.panelHeader} className="max-sm:!flex-wrap max-sm:!gap-2">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Server size={18} style={{ color: isCredential ? '#a78bfa' : '#06b6d4' }} />
              <span style={{ fontWeight: '600', fontSize: '0.9rem', color: 'hsl(var(--color-text-primary))' }}>
                {isCredential ? 'GaiaXCredentialRegistry.sol' : 'GaiaXDataRegistry.sol'}
              </span>
            </div>
            <button onClick={copyCode} className="btn-secondary max-lg:!min-h-[40px]" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }}>
              {copiedCode ? <Check size={14} style={{ color: '#10b981' }} /> : <Copy size={14} />}
              <span>{copiedCode ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <div style={styles.addressLine} className="max-lg:![overflow-wrap:anywhere] max-lg:!min-w-0">
            {configured ? (
              <>
                <span>Deployed on {chainName} (chain {chainId}) at</span>
                <ExplorerLink chainId={chainId} address={contractAddress} />
              </>
            ) : (
              <span>Not deployed on {chainName} yet: contract not configured. Lines marked <span className="mono-display">// cap</span> are the size limits added to the original source.</span>
            )}
          </div>
          <pre style={styles.codePre} className="mono-display max-lg:!max-w-full max-sm:!p-3 max-sm:!text-[0.75rem]">
            {isCredential ? solidityCode : dataRegistryCode}
          </pre>
        </div>
      ) : activeTab === 'registry' ? (
        <div style={styles.registryLayout} className="max-lg:!flex-col max-lg:!items-stretch max-lg:!gap-6">
          {/* Controls Panel */}
          <div className="glass-panel max-lg:!flex-none max-lg:!w-full max-lg:!min-w-0 max-sm:!p-4" style={{ flex: '1.2' }}>
            {/* Toggle Modes */}
            <div className="max-lg:[&>button]:!min-h-[40px]" style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem', backgroundColor: 'var(--bg-card-subtle)', padding: '0.25rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
              <button
                type="button"
                onClick={() => setActiveWriteMode('batch')}
                style={{
                  flex: 1,
                  padding: '0.45rem',
                  borderRadius: '6px',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '0.8rem',
                  fontWeight: '700',
                  backgroundColor: activeWriteMode === 'batch' ? 'hsl(var(--color-primary))' : 'transparent',
                  color: activeWriteMode === 'batch' ? '#fff' : 'hsl(var(--color-text-secondary))',
                  transition: 'all 0.15s ease'
                }}
              >
                Batch (Simultaneous)
              </button>
              <button
                type="button"
                onClick={() => setActiveWriteMode('single')}
                style={{
                  flex: 1,
                  padding: '0.45rem',
                  borderRadius: '6px',
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: '0.8rem',
                  fontWeight: '700',
                  backgroundColor: activeWriteMode === 'single' ? 'hsl(var(--color-primary))' : 'transparent',
                  color: activeWriteMode === 'single' ? '#fff' : 'hsl(var(--color-text-secondary))',
                  transition: 'all 0.15s ease'
                }}
              >
                Single Registry
              </button>
            </div>

            {!hasWallet && (
              <p style={styles.hint}>Log in with a wallet to write to the contract: the records belong to the address that sends them.</p>
            )}

            {activeWriteMode === 'batch' ? (
              <form onSubmit={handleBatchRegisterSubmit} style={styles.form}>
                <h3 style={styles.sectionTitle}>
                  <Plus size={18} style={{ color: 'hsl(var(--color-primary))' }} />
                  Batch Registration
                </h3>

                <div style={styles.quickUploadContainer}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <span style={styles.helperLabel}>
                      {isCredential ? 'Load generated Gaia-X Credentials:' : 'Load credentials as Base64:'}
                    </span>
                    <button
                      type="button"
                      onClick={autofillBatchWithVCs}
                      className="btn-primary max-lg:!min-h-[40px] max-lg:!text-xs"
                      style={{ fontSize: '0.72rem', padding: '0.3rem 0.6rem', background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)', border: 'none', boxShadow: 'none' }}
                    >
                      {isCredential ? 'Auto-load LP & TC VCs' : 'Auto-load VCs as Base64'}
                    </button>
                  </div>
                </div>

                <div className="max-lg:!max-h-none max-lg:!overflow-y-visible" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '280px', overflowY: 'auto', paddingRight: '0.25rem', marginBottom: '0.5rem' }}>
                  {isCredential ? (
                    batchRows.map((row, index) => {
                      const state = batchRowStates[index];
                      return (
                        <div key={index} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(255,255,255,0.01)', position: 'relative' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'hsl(var(--color-text-secondary))' }}>Row #{index + 1} (Credential)</span>
                            {batchRows.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveBatchRow(index)}
                                className="max-lg:!min-w-[40px] max-lg:!min-h-[40px] max-lg:!inline-flex max-lg:!items-center max-lg:!justify-center"
                                style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer', padding: '0.2rem' }}
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>

                          <div className="max-sm:!grid-cols-1 max-lg:[&>div]:!min-w-0" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                            <div>
                              {jwtSelect(row.jwtId, (v) => handleBatchRowChange(index, 'jwtId', v), true)}
                            </div>
                            <div>
                              <input
                                type="text"
                                className="form-input"
                                style={{ fontSize: '0.75rem', padding: '0.5rem' }}
                                value={state.cid}
                                onChange={(e) => handleBatchRowChange(index, 'ipfsCID', e.target.value)}
                                placeholder="IPFS CID or https://…/.well-known/danube/… URL"
                              />
                            </div>
                          </div>
                          <div className="mono-display max-lg:!text-xs" style={styles.rowHash}>
                            {state.option ? `hashKey ${state.option.hashKey}` : 'hashKey: choose a JWT'}
                          </div>
                          {state.option && <span style={styles.hint} className="max-lg:![overflow-wrap:anywhere]">{publicationLine(state.option)}</span>}
                          <div>
                            <select
                              className="form-select"
                              style={{ fontSize: '0.75rem', padding: '0.5rem' }}
                              value={row.encryptionVal}
                              onChange={(e) => handleBatchRowChange(index, 'encryptionVal', e.target.value)}
                            >
                              <option value="0">NONE (no hash marking)</option>
                              <option value="1">SHA-256 (hash marking)</option>
                              <option value="2">SHA-512 (hash marking)</option>
                            </select>
                          </div>
                          {state.option && state.problem && <span style={styles.rowProblem} className="max-lg:![overflow-wrap:anywhere] max-lg:!text-xs">{state.problem}</span>}
                        </div>
                      );
                    })
                  ) : (
                    batchDataRows.map((row, index) => {
                      const state = batchRowStates[index];
                      return (
                        <div key={index} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'rgba(255,255,255,0.01)', position: 'relative' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: '0.75rem', fontWeight: '700', color: 'hsl(var(--color-text-secondary))' }}>Row #{index + 1} (Data)</span>
                            {batchDataRows.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemoveBatchRow(index)}
                                className="max-lg:!min-w-[40px] max-lg:!min-h-[40px] max-lg:!inline-flex max-lg:!items-center max-lg:!justify-center"
                                style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer', padding: '0.2rem' }}
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>

                          <div>
                            {jwtSelect(row.jwtId, (v) => handleBatchRowChange(index, 'jwtId', v), true)}
                          </div>
                          <div className="mono-display max-lg:!text-xs" style={styles.rowHash}>
                            {state.option ? `hashKey ${state.option.hashKey} · ${state.option.jwt.slice(0, 40)}…` : 'hashKey: choose a JWT'}
                          </div>
                          {state.option && <span style={styles.hint} className="max-lg:![overflow-wrap:anywhere]">{publicationLine(state.option)}</span>}
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.25rem' }}>
                            <input
                              type="checkbox"
                              id={`encrypt-batch-${index}`}
                              checked={false}
                              disabled
                              readOnly
                              style={{ cursor: 'not-allowed' }}
                            />
                            <label htmlFor={`encrypt-batch-${index}`} style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))' }}>
                              Encrypt Data (isEncrypted) — false: a published JWT is plain text
                            </label>
                          </div>
                          {state.option && state.problem && <span style={styles.rowProblem} className="max-lg:![overflow-wrap:anywhere] max-lg:!text-xs">{state.problem}</span>}
                        </div>
                      );
                    })
                  )}
                </div>

                {batchDuplicate && <span style={styles.rowProblem} className="max-lg:!text-xs">The same JWT is in two rows.</span>}
                {publicNotice(batchTicked, setBatchTicked, 'public-batch')}

                <div className="max-lg:[&>button]:!min-h-[40px]" style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={handleAddBatchRow}
                    className="btn-secondary"
                    style={{ flex: 1, justifyContent: 'center', fontSize: '0.8rem', padding: '0.5rem' }}
                  >
                    <Plus size={14} />
                    <span>Add Row</span>
                  </button>

                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={!batchEnabled}
                    style={{ flex: 2, justifyContent: 'center', fontSize: '0.8rem', padding: '0.5rem', ...(!batchEnabled ? styles.disabled : {}) }}
                  >
                    <UploadCloud size={14} />
                    <span>Submit ({isCredential ? 'registerCredentials' : 'registerDatas'})</span>
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleRegister} style={styles.form}>
                <h3 style={styles.sectionTitle}>
                  <Plus size={18} style={{ color: 'hsl(var(--color-primary))' }} />
                  Single Registration
                </h3>

                <div style={styles.quickUploadContainer}>
                  <span style={styles.helperLabel}>Quick Upload of Generated Credentials:</span>
                  <div style={styles.helperBtns} className="max-sm:!flex-wrap max-lg:[&>button]:!min-h-[40px]">
                    {[['lp', 'LP VC'], ['tc', 'T&C VC'], ['vp', 'VP']].map(([id, label]) => {
                      const available = Boolean(optionById(id));
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => quickFill(id)}
                          disabled={!available}
                          className="btn-secondary"
                          style={{ ...styles.helperBtn, ...( !available ? { opacity: 0.5, cursor: 'not-allowed' } : {} ) }}
                        >
                          <UploadCloud size={14} />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div style={styles.formGroup}>
                  <label className="form-label">Credential (a JWT of your set)</label>
                  {jwtSelect(singleJwtId, handleSingleJwtChange)}
                  {singleOption && <span style={{ ...styles.hint, marginTop: '0.35rem' }} className="max-lg:![overflow-wrap:anywhere]">{publicationLine(singleOption)}</span>}
                </div>

                <div style={styles.formGroup}>
                  <label className="form-label">Hash Key (bytes32 / Identity Hash)</label>
                  <input
                    type="text"
                    className="form-input"
                    value={singleOption?.hashKey ?? ''}
                    readOnly
                    placeholder="SHA-256 of the chosen JWT (computed)"
                  />
                </div>

                {isCredential ? (
                  <>
                    <div style={styles.formGroup}>
                      <label className="form-label">IPFS CID (Registry Value)</label>
                      <input
                        type="text"
                        className="form-input"
                        value={singleCid}
                        onChange={(e) => {
                          setIpfsCID(e.target.value);
                          setIpfsAuto(!e.target.value.trim());
                        }}
                        placeholder="An IPFS CID you pinned, or https://<domain>/.well-known/danube/<org>/<folder>/<file>.jwt"
                      />
                    </div>

                    <div style={styles.formGroup}>
                      <label className="form-label">Encryption State (Marking Variables)</label>
                      <select
                        className="form-select"
                        value={encryptionVal}
                        onChange={(e) => setEncryptionVal(e.target.value)}
                      >
                        <option value="0">0 — No hash marking</option>
                        <option value="1">1 — SHA-256 (hash marking)</option>
                        <option value="2">2 — SHA-512 (hash marking)</option>
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    <div style={styles.formGroup}>
                      <label className="form-label">Base64 Data (Decentralized Text)</label>
                      <input
                        type="text"
                        className="form-input"
                        value={singleOption?.jwt ?? ''}
                        readOnly
                        placeholder="The chosen JWT (base64url text, at most 8 KiB)"
                      />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '0.25rem 0' }}>
                      <input
                        type="checkbox"
                        id="encrypt-single"
                        checked={false}
                        disabled
                        readOnly
                        style={{ cursor: 'not-allowed' }}
                      />
                      <label htmlFor="encrypt-single" style={{ fontSize: '0.85rem', color: 'hsl(var(--color-text-muted))' }}>
                        Encrypt Data (isEncrypted) — false: a published JWT is plain text
                      </label>
                    </div>
                  </>
                )}

                {singleRow.option && singleRow.problem && <span style={styles.rowProblem} className="max-lg:![overflow-wrap:anywhere] max-lg:!text-xs">{singleRow.problem}</span>}
                {publicNotice(singleTicked, setSingleTicked, 'public-single')}

                <button
                  type="submit"
                  className="btn-primary"
                  disabled={!singleEnabled}
                  style={{ marginTop: '0.5rem', width: '100%', justifyContent: 'center', ...(!singleEnabled ? styles.disabled : {}) }}
                >
                  <Plus size={16} />
                  <span>Register ({isCredential ? 'registerCredential' : 'registerData'})</span>
                </button>
              </form>
            )}

            <div style={styles.divider} />

            <h3 style={styles.sectionTitle}>
              <Trash2 size={18} style={{ color: 'hsl(var(--color-danger))' }} />
              Single Deletion ({isCredential ? 'deleteCredential' : 'deleteData'})
            </h3>

            <form onSubmit={handleDelete} style={styles.form}>
              <div style={styles.formGroup}>
                <label className="form-label">Hash Key to Delete</label>
                <input
                  type="text"
                  className="form-input"
                  value={deleteHashKey}
                  onChange={(e) => setDeleteHashKey(e.target.value)}
                  placeholder="0x + 64 hexadecimal characters"
                />
              </div>
              <span style={styles.hint}>
                Deleting clears the record from the contract&apos;s current state; the registration stays in the chain history.
              </span>

              <button
                type="submit"
                className="btn-secondary max-lg:!min-h-[40px]"
                disabled={!configured || !hasWallet || Boolean(busy)}
                style={{ width: '100%', justifyContent: 'center', borderColor: '#f87171', color: '#f87171', backgroundColor: 'rgba(239, 68, 68, 0.05)', ...((!configured || !hasWallet || busy) ? styles.disabled : {}) }}
              >
                <Trash2 size={16} />
                <span>Delete from Smart Contract</span>
              </button>
            </form>
          </div>

          {/* Mapping State Viewer */}
          <div className="glass-panel max-lg:!flex-none max-lg:!w-full max-lg:!min-w-0 max-sm:!p-4" style={{ flex: '1.5', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h3 style={{ ...styles.sectionTitle, marginBottom: 0 }}>
                <Database size={18} style={{ color: 'hsl(var(--color-secondary))' }} />
                Blockchain Mapping State
              </h3>
              {((isCredential && selectedRecordKeys.length > 0) || (!isCredential && selectedDataRecordKeys.length > 0)) && (
                <button
                  type="button"
                  onClick={handleBatchDeleteSelected}
                  disabled={Boolean(busy)}
                  className="btn-secondary max-lg:!min-h-[40px]"
                  style={{
                    fontSize: '0.75rem',
                    padding: '0.4rem 0.8rem',
                    borderColor: '#ef4444',
                    color: '#f87171',
                    backgroundColor: 'rgba(239, 68, 68, 0.08)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem'
                  }}
                >
                  <Trash2 size={12} />
                  <span>Delete Selected ({isCredential ? selectedRecordKeys.length : selectedDataRecordKeys.length})</span>
                </button>
              )}
            </div>
            <span className="max-lg:![overflow-wrap:anywhere]" style={{ fontSize: '0.75rem', color: 'hsl(var(--color-text-muted))', display: 'block', marginBottom: '1rem' }}>
              {isCredential
                ? 'Queries mapping: msg.sender => hashkey => (ipfsCID, encryptionVal, exists)'
                : 'Queries mapping: msg.sender => hashkey => (base64Data, isEncrypted, exists)'}
              {' — your records, rebuilt from the contract’s '}
              {isCredential ? 'CredentialRegistered / CredentialDeleted' : 'DataRegistered / DataDeleted'}
              {' events read through the relay.'}
            </span>
            {chainSlice.loading && configured && hasWallet && <span style={styles.hint}>Reading events…</span>}
            {readError && <span style={styles.rowProblem} className="max-lg:![overflow-wrap:anywhere] max-lg:!text-xs">Could not read the events: {readError}</span>}

            <div style={styles.registryTableContainer} className="max-lg:!overflow-x-auto max-lg:!max-w-full">
              {isCredential ? (
                smartContractRecords.length === 0 ? (
                  <div style={styles.emptyTable}>
                    <Database size={32} style={{ color: 'var(--border-color)', marginBottom: '0.5rem' }} />
                    <p style={{ color: 'hsl(var(--color-text-muted))', fontSize: '0.85rem' }}>
                      {!configured ? 'Contract not configured: nothing to read.' : !hasWallet ? 'Log in with a wallet to see your records.' : 'No records saved in the smart contract.'}
                    </p>
                  </div>
                ) : (
                  <table className="custom-table max-lg:!min-w-[600px]" style={{ fontSize: '0.8rem' }}>
                    <thead>
                      <tr>
                        <th style={{ width: '40px' }}>
                          <input
                            type="checkbox"
                            checked={selectedRecordKeys.length > 0 && selectedRecordKeys.length === smartContractRecords.length}
                            onChange={handleSelectAllRecords}
                            style={{ cursor: 'pointer' }}
                            className="max-lg:!w-5 max-lg:!h-5"
                          />
                        </th>
                        <th>Sender</th>
                        <th>Hash Key</th>
                        <th>IPFS CID</th>
                        <th>Encryption</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {smartContractRecords.map((r) => (
                        <tr key={r.hashKey}>
                          <td>
                            <input
                              type="checkbox"
                              checked={selectedRecordKeys.includes(r.hashKey)}
                              onChange={() => handleSelectRecord(r.hashKey)}
                              style={{ cursor: 'pointer' }}
                              className="max-lg:!w-5 max-lg:!h-5"
                            />
                          </td>
                          <td className="mono-display" style={{ maxWidth: '90px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {walletAddress}
                          </td>
                          <td className="mono-display" title={r.transactionHash ? `registered in ${r.transactionHash}` : undefined} style={{ maxWidth: '110px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {r.hashKey}
                          </td>
                          <td className="mono-display max-lg:!whitespace-nowrap" title={r.ipfsCID} style={{ color: '#06b6d4' }}>
                            {r.ipfsCID.length > 15 ? r.ipfsCID.slice(0, 12) + '...' : r.ipfsCID}
                          </td>
                          <td>
                            <span className={`badge ${r.encryption === 0 ? 'badge-primary' : 'badge-warning'} max-lg:!text-xs`} style={{ fontSize: '0.65rem' }}>
                              {r.encryption === 0 ? 'NONE (0)' : r.encryption === 1 ? 'SHA256 (1)' : 'SHA512 (2)'}
                            </span>
                          </td>
                          <td>
                            <button
                              disabled={Boolean(busy)}
                              onClick={() => deleteOne(r.hashKey)}
                              className="max-lg:!min-w-[40px] max-lg:!min-h-[40px] max-lg:!inline-flex max-lg:!items-center max-lg:!justify-center"
                              style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer' }}
                              title="Delete record"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              ) : (
                smartContractDataRecords.length === 0 ? (
                  <div style={styles.emptyTable}>
                    <Database size={32} style={{ color: 'var(--border-color)', marginBottom: '0.5rem' }} />
                    <p style={{ color: 'hsl(var(--color-text-muted))', fontSize: '0.85rem' }}>
                      {!configured ? 'Contract not configured: nothing to read.' : !hasWallet ? 'Log in with a wallet to see your records.' : 'No data records saved in the smart contract.'}
                    </p>
                  </div>
                ) : (
                  <table className="custom-table max-lg:!min-w-[600px]" style={{ fontSize: '0.8rem' }}>
                    <thead>
                      <tr>
                        <th style={{ width: '40px' }}>
                          <input
                            type="checkbox"
                            checked={selectedDataRecordKeys.length > 0 && selectedDataRecordKeys.length === smartContractDataRecords.length}
                            onChange={handleSelectAllRecords}
                            style={{ cursor: 'pointer' }}
                            className="max-lg:!w-5 max-lg:!h-5"
                          />
                        </th>
                        <th>Sender</th>
                        <th>Hash Key</th>
                        <th>Base64 Data</th>
                        <th>Encrypted</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {smartContractDataRecords.map((r) => (
                        <tr key={r.hashKey}>
                          <td>
                            <input
                              type="checkbox"
                              checked={selectedDataRecordKeys.includes(r.hashKey)}
                              onChange={() => handleSelectRecord(r.hashKey)}
                              style={{ cursor: 'pointer' }}
                              className="max-lg:!w-5 max-lg:!h-5"
                            />
                          </td>
                          <td className="mono-display" style={{ maxWidth: '90px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {walletAddress}
                          </td>
                          <td className="mono-display" title={r.transactionHash ? `registered in ${r.transactionHash}` : undefined} style={{ maxWidth: '110px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {r.hashKey}
                          </td>
                          <td className="mono-display max-lg:!whitespace-nowrap" style={{ color: '#06b6d4' }}>
                            {r.data.length > 15 ? r.data.slice(0, 12) + '...' : r.data}
                          </td>
                          <td>
                            <span className={`badge ${r.isEncrypted ? 'badge-warning' : 'badge-primary'} max-lg:!text-xs`} style={{ fontSize: '0.65rem' }}>
                              {r.isEncrypted ? 'TRUE' : 'FALSE'}
                            </span>
                          </td>
                          <td>
                            <button
                              disabled={Boolean(busy)}
                              onClick={() => deleteOne(r.hashKey)}
                              className="max-lg:!min-w-[40px] max-lg:!min-h-[40px] max-lg:!inline-flex max-lg:!items-center max-lg:!justify-center"
                              style={{ background: 'transparent', border: 'none', color: '#f87171', cursor: 'pointer' }}
                              title="Delete record"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}
            </div>
          </div>
        </div>
      ) : activeTab === 'query' ? (
        <div style={styles.registryLayout} className="max-lg:!flex-col max-lg:!items-stretch max-lg:!gap-6">
          {/* Query Inputs Panel */}
          <div className="glass-panel max-lg:!flex-none max-lg:!w-full max-lg:!min-w-0 max-sm:!p-4" style={{ flex: '1.2' }}>
            <h3 style={styles.sectionTitle}>
              <Search size={18} style={{ color: 'hsl(var(--color-secondary))' }} />
              Query {isCredential ? 'Credentials (getCredentials)' : 'Data Records (getDatas)'}
            </h3>

            <form onSubmit={handleBatchQuery} style={styles.form}>
              <div style={styles.formGroup}>
                <label className="form-label">Owner Address (msg.sender)</label>
                <input
                  type="text"
                  className="form-input"
                  value={queryOwnerAddress}
                  onChange={(e) => setQueryOwnerAddress(e.target.value)}
                  placeholder="Defaults to active connected wallet"
                />
              </div>

              <div style={styles.formGroup}>
                <label className="form-label">Hash Keys to Query (One per line or comma-separated)</label>
                <textarea
                  className="form-input"
                  style={{ minHeight: '140px', fontFamily: 'var(--font-mono)', fontSize: '0.8rem', resize: 'vertical' }}
                  value={queryHashKeysText}
                  onChange={(e) => setQueryHashKeysText(e.target.value)}
                  placeholder={`One 0x + 64-hex hash key per line (at most ${CAPS.batch})`}
                />
              </div>

              <button
                type="submit"
                className="btn-cyan"
                disabled={!configured || Boolean(busy)}
                style={{ width: '100%', justifyContent: 'center', ...((!configured || busy) ? styles.disabled : {}) }}
              >
                <Search size={16} />
                <span>Execute Batch Query ({isCredential ? 'getCredentials' : 'getDatas'})</span>
              </button>
            </form>
          </div>

          {/* Query Results Panel */}
          <div className="glass-panel max-lg:!flex-none max-lg:!w-full max-lg:!min-w-0 max-sm:!p-4" style={{ flex: '1.5', display: 'flex', flexDirection: 'column' }}>
            <h3 style={styles.sectionTitle}>
              <ShieldCheck size={18} style={{ color: '#10b981' }} />
              Query Results (Blockchain Output)
            </h3>
            {querySource && (
              <div style={{ ...styles.addressLine, marginBottom: '0.75rem' }} className="max-lg:![overflow-wrap:anywhere] max-lg:!min-w-0">
                <span>{`${querySource.fn}(${querySource.owner}, …) by eth_call on ${chainName} at ${querySource.at}, contract`}</span>
                <ExplorerLink chainId={chainId} address={querySource.address} />
              </div>
            )}

            <div style={styles.registryTableContainer} className="max-lg:!overflow-x-auto max-lg:!max-w-full">
              {!queryResults ? (
                <div style={styles.emptyTable}>
                  <Search size={32} style={{ color: 'var(--border-color)', marginBottom: '0.5rem' }} />
                  <p style={{ color: 'hsl(var(--color-text-muted))', fontSize: '0.85rem' }}>Enter hash keys and execute query to view blockchain states.</p>
                </div>
              ) : (
                <table className="custom-table max-lg:!min-w-[480px]" style={{ fontSize: '0.8rem' }}>
                  <thead>
                    <tr>
                      <th>Hash Key</th>
                      <th>{isCredential ? 'IPFS CID' : 'Base64 Data'}</th>
                      <th>{isCredential ? 'Encryption' : 'Encrypted'}</th>
                      <th>Exists</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queryResults.map((r, i) => (
                      <tr key={i}>
                        <td className="mono-display" style={{ maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {r.hashKey}
                        </td>
                        {isCredential ? (
                          <td className="mono-display max-lg:!whitespace-nowrap" title={r.exists ? r.ipfsCID : undefined} style={{ color: r.exists ? '#06b6d4' : 'hsl(var(--color-text-muted))' }}>
                            {r.exists ? (r.ipfsCID.length > 20 ? r.ipfsCID.slice(0, 15) + '...' : r.ipfsCID) : 'N/A'}
                          </td>
                        ) : (
                          <td className="mono-display max-lg:!whitespace-nowrap" style={{ color: r.exists ? '#06b6d4' : 'hsl(var(--color-text-muted))' }}>
                            {r.exists ? (r.base64Data.length > 20 ? r.base64Data.slice(0, 15) + '...' : r.base64Data) : 'N/A'}
                          </td>
                        )}
                        <td>
                          {r.exists ? (
                            isCredential ? (
                              <span className={`badge ${r.encryption === 0 ? 'badge-primary' : 'badge-warning'} max-lg:!text-xs`} style={{ fontSize: '0.65rem' }}>
                                {r.encryption === 0 ? 'NONE (0)' : r.encryption === 1 ? 'SHA256 (1)' : 'SHA512 (2)'}
                              </span>
                            ) : (
                              <span className={`badge ${r.isEncrypted ? 'badge-warning' : 'badge-primary'} max-lg:!text-xs`} style={{ fontSize: '0.65rem' }}>
                                {r.isEncrypted ? 'TRUE' : 'FALSE'}
                              </span>
                            )
                          ) : (
                            <span className="badge badge-danger max-lg:!text-xs" style={{ fontSize: '0.65rem', backgroundColor: 'rgba(239, 68, 68, 0.05)', color: '#f87171' }}>
                              N/A
                            </span>
                          )}
                        </td>
                        <td>
                          <span
                            className="badge max-lg:!text-xs"
                            style={{
                              fontSize: '0.65rem',
                              backgroundColor: r.exists ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                              color: r.exists ? '#34d399' : '#f87171',
                              border: r.exists ? '1px solid rgba(16, 185, 129, 0.2)' : '1px solid rgba(239, 68, 68, 0.2)'
                            }}
                          >
                            {r.exists ? 'TRUE' : 'FALSE'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="glass-panel max-sm:!p-4" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div>
            <h3 style={styles.sectionTitle}>
              <BookOpen size={18} style={{ color: 'hsl(var(--color-primary))' }} />
              Gaia-X Core Ontologies & Certificates Reference
            </h3>
            <p style={{ fontSize: '0.85rem', color: 'hsl(var(--color-text-secondary))', lineHeight: '1.5', marginBottom: '0.5rem' }}>
              These are the primary Verifiable Credentials (certificates) generated and validated within the Gaia-X Trust Framework ecosystem. Each example hash is the SHA-256 of the name in the second column, recomputed here; a row whose hash does not match is marked. Registrations on the Write & Delete tab use the SHA-256 of your own published JWT instead.
            </p>
          </div>

          <div style={styles.registryTableContainer} className="max-lg:!overflow-x-auto max-lg:!max-w-full">
            <table className="custom-table max-lg:!min-w-[900px]" style={{ fontSize: '0.8rem' }}>
              <thead>
                <tr>
                  <th style={{ width: '40px', textAlign: 'center' }}>No.</th>
                  <th>Certificate / Credential Name</th>
                  <th>Ontology Type (`@type`)</th>
                  <th>Description</th>
                  <th>Example SHA-256 Hash (`hashKey`)</th>
                </tr>
              </thead>
              <tbody>
                {ontologies.map((item) => (
                  <tr key={item.no}>
                    <td style={{ fontWeight: '700', textAlign: 'center' }}>{item.no}</td>
                    <td style={{ fontWeight: '600', color: 'hsl(var(--color-text-primary))' }}>{item.name}</td>
                    <td>
                      <span className="mono-display max-lg:!whitespace-nowrap" style={{ color: 'hsl(var(--color-secondary))', display: 'inline-block' }}>
                        {item.type}
                      </span>
                    </td>
                    <td style={{ color: 'hsl(var(--color-text-secondary))', lineHeight: '1.4', maxWidth: '280px' }}>{item.desc}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <span className="mono-display" style={{ maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.hash}
                        </span>
                        <button
                          type="button"
                          className="max-lg:!min-w-[40px] max-lg:!min-h-[40px]"
                          onClick={() => {
                            navigator.clipboard.writeText(item.hash);
                            setCopiedHashId(item.no);
                            setTimeout(() => setCopiedHashId(null), 2000);
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: 'hsl(var(--color-text-muted))',
                            cursor: 'pointer',
                            padding: '0.2rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                          title="Copy Hash"
                        >
                          {copiedHashId === item.no ? (
                            <Check size={14} style={{ color: '#10b981' }} />
                          ) : (
                            <Copy size={14} />
                          )}
                        </button>
                      </div>
                      {item.matches ? (
                        <span className="badge badge-primary max-lg:!text-xs" style={{ fontSize: '0.62rem', marginTop: '0.3rem', display: 'inline-flex', gap: '0.25rem', alignItems: 'center' }}>
                          <Check size={10} /> SHA-256 of the name: matches
                        </span>
                      ) : (
                        <span className="badge badge-warning max-lg:!text-xs" title={`SHA-256 of "${item.name}" is ${item.recomputed}`} style={{ fontSize: '0.62rem', marginTop: '0.3rem', display: 'inline-flex', gap: '0.25rem', alignItems: 'center' }}>
                          <AlertTriangle size={10} /> Mismatch: SHA-256 of the name is {item.recomputed.slice(0, 18)}…
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Custom React Modal */}
      {modalConfig.isOpen && (
        <div className="max-lg:!p-4" style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.65)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999
        }}>
          <div className="glass-panel max-lg:!w-[calc(100vw-2rem)] max-lg:!max-h-[90dvh] max-lg:!overflow-y-auto max-sm:!p-5" style={{
            width: '90%',
            maxWidth: '450px',
            padding: '1.75rem',
            boxShadow: '0 20px 40px rgba(0,0,0,0.5)',
            border: '1px solid var(--border-color)',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.25rem'
          }}>
            <div>
              <h3 style={{ fontSize: '1.2rem', fontWeight: '800', margin: 0, color: 'hsl(var(--color-text-primary))' }}>
                {modalConfig.title}
              </h3>
              <p className="max-lg:![overflow-wrap:anywhere]" style={{ fontSize: '0.9rem', color: 'hsl(var(--color-text-secondary))', marginTop: '0.75rem', lineHeight: '1.5', whiteSpace: 'pre-wrap' }}>
                {modalConfig.message}
              </p>
              {modalConfig.tx && (
                <div style={{ ...styles.addressLine, marginTop: '0.5rem' }} className="max-lg:![overflow-wrap:anywhere] max-lg:!min-w-0">
                  <span>Transaction:</span>
                  <ExplorerLink chainId={chainId} tx={modalConfig.tx} />
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '0.5rem' }}>
              <button
                type="button"
                className="btn-primary max-lg:!min-h-[40px]"
                onClick={() => {
                  setModalConfig(prev => ({ ...prev, isOpen: false }));
                  if (modalConfig.onConfirm) modalConfig.onConfirm();
                }}
                style={{ padding: '0.5rem 1.25rem', fontSize: '0.85rem' }}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Pure rules of this view, for its tests (test/p6-*.test.mjs, test/ui/SmartContractView.ui.test.mjs).
SmartContractView.rules = Object.freeze({
  jwtOptionsOf, cidProblem, cidValueOf, dataProblem, publicationNote, parseHashKeys, canRegister, deletePlan, queryRowsOf,
  ontologyRows, writeErrorMessage, blockNumberText
});

const styles = {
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
  tabContainer: {
    display: 'flex',
    gap: '1rem',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '0.5rem',
  },
  tabBtn: {
    background: 'transparent',
    border: 'none',
    color: 'hsl(var(--color-text-muted))',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    cursor: 'pointer',
    fontSize: '0.9rem',
    fontWeight: '600',
    padding: '0.5rem 1rem',
    borderBottom: '2px solid transparent',
  },
  tabBtnActive: {
    color: 'hsl(var(--color-text-primary))',
    borderBottomColor: 'hsl(var(--color-primary))',
  },
  codePanel: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
  },
  panelHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottom: '1px solid var(--border-color)',
    paddingBottom: '0.75rem',
  },
  codePre: {
    backgroundColor: 'var(--bg-code-panel)',
    padding: '1.5rem',
    borderRadius: '10px',
    overflowX: 'auto',
    maxHeight: '520px',
    fontSize: '0.8rem',
    color: 'var(--color-code-panel)',
    border: '1px solid var(--border-code-panel)',
  },
  registryLayout: {
    display: 'flex',
    gap: '2rem',
    alignItems: 'flex-start',
  },
  sectionTitle: {
    fontSize: '1.1rem',
    fontWeight: '700',
    fontFamily: 'var(--font-display)',
    display: 'flex',
    alignItems: 'center',
    gap: '0.5rem',
    marginBottom: '1rem',
    color: 'hsl(var(--color-text-primary))'
  },
  quickUploadContainer: {
    backgroundColor: 'var(--bg-card-subtle)',
    border: '1px solid var(--border-color)',
    padding: '0.75rem 1rem',
    borderRadius: '8px',
    marginBottom: '1.25rem',
  },
  helperLabel: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-secondary))',
    display: 'block',
    fontWeight: '600',
  },
  helperBtns: {
    display: 'flex',
    gap: '0.5rem',
    marginTop: '0.5rem'
  },
  helperBtn: {
    fontSize: '0.75rem',
    padding: '0.4rem 0.8rem',
  },
  form: {
    display: 'flex',
    flexDirection: 'column',
    gap: '1rem',
  },
  formGroup: {
    display: 'flex',
    flexDirection: 'column',
  },
  divider: {
    height: '1px',
    backgroundColor: 'var(--border-color)',
    margin: '1.5rem 0',
  },
  registryTableContainer: {
    flex: 1,
    overflowY: 'auto',
    maxHeight: '400px',
  },
  emptyTable: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    height: '200px',
    textAlign: 'center',
  },
  addressLine: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: '0.4rem',
    fontSize: '0.78rem',
    color: 'hsl(var(--color-text-secondary))',
  },
  hint: {
    fontSize: '0.75rem',
    color: 'hsl(var(--color-text-muted))',
    display: 'block',
    lineHeight: 1.45,
  },
  rowHash: {
    fontSize: '0.68rem',
    color: 'hsl(var(--color-text-muted))',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  rowProblem: {
    fontSize: '0.72rem',
    color: '#f87171',
    display: 'block',
  },
  publicNotice: {
    display: 'flex',
    gap: '0.5rem',
    alignItems: 'flex-start',
    padding: '0.6rem 0.75rem',
    borderRadius: '8px',
    border: '1px solid rgba(239, 68, 68, 0.35)',
    backgroundColor: 'rgba(239, 68, 68, 0.05)',
  },
  disabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
  },
};
