// Parity with Josep's app (docs/RESTORE-SPEC.md §7.0, §9): per view, his labels taken from
// b4290ec (page titles, tabs, buttons, modal titles, section headers, form labels) must be in the
// view's source, or in the sub-component folder its package restores into.
//
// Owner: INT-A (list, wave 0) and INT-B (wave 3). W2 packages make their rows pass and never edit
// the list: a label that must change goes to signerapp/.cr/<pkg>.md.
//
// Rows of a package still in PENDING_PACKAGES run as `todo`: they are reported (✔ or ✖ # TODO) but
// do not fail the run. INT-B emptied PENDING_PACKAGES in wave 3: every row is strict now (a view
// file that still says @restore-stub stays a todo unless PARITY_STRICT=1).
//
// Labels changed for accuracy on 2026-12-15 (Danube v3 is really used since then; every other
// Gaia-X claim names the component and release it is about): his "Select Danube Clearing House (v3
// Dispatcher & v2 GXDCH)" is "Gaia-X Clearing House" (its select groups the Danube v3
// dispatchers and the GXDCH v2 (Loire) engines); the hosting guide headings name the W3C did:web
// rule and the .well-known/danube/ folder instead of "(Gaia-X Danube)" / "(Danube)"; "DID Document
// (did.json Danube)" is "DID Document (did.json)".
//
// Not in the lists (§11 and the decisions of §2): labels of removed or false features, e.g.
// "Zero Private Keys" (Certificate), the sub-identifier folder selector (J12), the BIP-44
// derivation path and the TPM address input (D2), "Generic" simulated IPFS upload and "Query Results
// (Simulated Blockchain Output)" (Smart Contract), "Publish to Marketplace" / "Delete from
// Marketplace" (D19: hand-off, no in-app publish), "Open Chiado Faucet" (D31), and generic words
// (Cancel, Close, PEM, JSON...) that prove nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const COMPONENTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'components');
const STRICT = process.env.PARITY_STRICT === '1';
export const PENDING_PACKAGES = new Set([]);

/** { view, pkg, files: paths under src/components (a folder means every .jsx in it), labels } */
export const ROWS = [
  {
    view: 'App (shell)', pkg: 'INT-A', files: ['../App.jsx'],
    labels: ['Verifying Identity and restoring data', 'Pending signature acceptance', 'Please check your wallet and accept the request',
      'System Runtime Error', 'Ignore & Continue', 'Reload Page']
  },
  // Josep, 2026-12-15: SERVICE OFFERING and DATA SPACES say SOON and are not clickable, so the
  // sidebar no longer lists EMPOWER-X / REGENAG-X › Adhesion / Governance, and How To no longer links
  // into Data Spaces ("Go to Data Spaces (Adhesion) →" is now "Data Spaces (Adhesion) · SOON").
  {
    view: 'Sidebar', pkg: 'INT-A', files: ['Sidebar.jsx'],
    // Josep's items, in sentence case since the calm redesign (docs/DESIGN.md).
    labels: ['Gaia-X DANUBE', 'Verifiable credentials generator', 'How to', 'Keys', 'Certificate', 'Credentials', 'DID verifier',
      'Service offering', 'Data spaces', 'Light mode', 'Dark mode', 'Disconnect', 'Forget this browser']
  },
  {
    view: 'LandingPage', pkg: 'P1', files: ['LandingPage.jsx'],
    // Josep's labels, in sentence case since the calm redesign (docs/DESIGN.md).
    labels: ['Sign Gaia-X credentials', 'with your EV-SSL certificate', 'MetaMask wallet', 'Passkey session', 'Keystore backup file',
      'Back to options', 'Connect Trezor cold wallet', 'Authenticate with TPM 2.0', 'Connect with keystore', 'Import keystore',
      'Create keystore', 'Keystore file', 'Keystore password', 'Unlock & connect', 'New password', 'Confirm password',
      'Generate & download keystore']
  },
  { view: 'Header', pkg: 'P1', files: ['Header.jsx'], labels: ['+ MetaMask'] },
  {
    view: 'GasRequestModal', pkg: 'P1', files: ['GasRequestModal.jsx'],
    labels: ['Petició de Gas xDAI', 'Petició enviada correctament!', 'Tancar', 'DID del sol·licitant (Sub-identificador / did:web)',
      'Wallet actual (Adreça Gnosis Chain) *', 'Correu electrònic de contacte *', 'Quantitat sol·licitada (xDAI)',
      'Motiu o comentaris addicionals (opcional)', 'Cancel·lar']
  },
  {
    view: 'KeysView', pkg: 'P2', files: ['KeysView.jsx'],
    labels: ['Key vault', 'Recover Key from Smart Contract', 'Delete Key from Smart Contract', 'Load Encrypted Key from Disk',
      'CredentialsStorage.sol (Gnosis)', 'Key Sourcing & Cryptographic Storage Architecture', 'Save Encrypted', 'Restore a stored key',
      'Recover from smart contract', 'Load from hard drive', 'Delete on-chain', 'Create or import a key', 'Generate random key',
      'Enter key manually', 'Random Private Key Generator', 'Import raw PEM / JWK', 'Save Encrypted Key (Vault Key)',
      'Vault Encryption Key (AES-256-GCM)', 'Active Keypair:', 'Go to Certificate →', 'Save Encrypted Private Key',
      'Save to hard drive', 'CredentialsStorage Contract Address', 'Canviar o afegir Gnosis Chain a MetaMask',
      'Danger: Permanent Key Deletion', 'Download Backup (.pem / .json)', 'Cancel (Keep Key)',
      'Gnosis Chain · CredentialsStorage.sol Smart Contract', 'Deployed Contract Address on', 'Delete Key from Contract',
      'Enter Private Key Manually', '1. Select Private Key Type', 'secp256r1 NIST P-256', 'secp384r1 NIST P-384',
      '2. Paste Private Key (PEM / JWK / Hex)', 'Load .pem / .key file', 'Apply Key & Derive Public Key']
  },
  {
    view: 'CertificateManagementView', pkg: 'P3b', files: ['CertificateManagementView.jsx'],
    labels: ['Certificate', 'Upload certificate', 'Choose file',
      'fullchain.pem', 'Full Chain', 'Change', 'Remove', 'Inspect public certificate chain',
      'Go to Credentials →']
  },
  {
    view: 'DidCredentialsView', pkg: 'P3a', files: ['DidCredentialsView.jsx', 'credentials'],
    labels: ['Credentials management', 'Check hosting', 'Gaia-X Terms & Conditions', 'Registration notary',
      'Gaia-X Clearing House', 'Signed credentials', 'Download (.zip)',
      'Where to host did.json?', 'View logs', 'Cryptographic Signatures & Integrity Lab', 'Digital Fingerprint (SHA-256 Hashing)',
      'Restore Official', 'The Digital Signature', 'Integrity & Authenticity Verification', 'Close Lab', 'Copiar Header',
      'Copiar Payload', 'Copiar JWT', 'Download .jwt', 'Verification Report', 'Standard Report', 'Mathematical Step-by-Step',
      'Close Report', 'Gaia-X compliance engine', 'Web Hosting Publication Instructions',
      '1. Where should the did.json file be hosted? (W3C did:web)', '2. Server Directory Structure (.well-known/danube/)',
      '3. Mandatory Web Server Requirements', '4. Web Server Configuration', '5. Pre-submission Check', 'Download ZIP Package',
      'Download did.json', 'Credential Details', 'Template de la Credencial LegalPerson (gx:LegalPerson)', 'Template amb Tags',
      'Vista Prèvia Reemplaçada', 'Guia de Tags', 'Format JWT (3 parts)', 'DID Document (did.json)', 'Copiar Template',
      'Copiar JSON', 'Copiar Signatura', 'Descarregar .jwt', 'Copiar did.json']
  },
  {
    view: 'DidVerifierView', pkg: 'P4', files: ['DidVerifierView.jsx'],
    // His labels, in sentence case since the calm redesign (docs/DESIGN.md).
    labels: ['DID certification verifier', 'More information', 'Verified hosting paths', 'Basic Functions v3',
      'Trust Anchor Registries v2', 'Certified credentials']
  },
  {
    view: 'TokensView', pkg: 'P5', files: ['TokensView.jsx'],
    labels: ['Identity Tokens Wallet', 'Refresh', 'MetaMask Network Mismatch', 'Sync MetaMask Network', 'Transfer', 'Child Wallet',
      'Transfer To', 'External', 'Use Max']
  },
  {
    view: 'SmartContractView', pkg: 'P6', files: ['SmartContractView.jsx'],
    labels: ['Smart Contract & IPFS Registry', 'GaiaXCredentialRegistry (IPFS / VCs)', 'GaiaXDataRegistry (Base64 Texts)',
      'Smart Contract (Solidity)', 'Write & Delete', 'Batch Query', 'Ontologies', 'Batch (Simultaneous)', 'Single Registry',
      'Batch Registration', 'Encrypt Data (isEncrypted)', 'Add Row', 'Single Registration', 'Hash Key (bytes32 / Identity Hash)',
      'IPFS CID (Registry Value)', 'Encryption State (Marking Variables)', 'Base64 Data (Decentralized Text)', 'Single Deletion',
      'Hash Key to Delete', 'Delete from Smart Contract', 'Blockchain Mapping State', 'Delete Selected', 'Owner Address (msg.sender)',
      'Hash Keys to Query (One per line or comma-separated)', 'Execute Batch Query', 'Gaia-X Core Ontologies & Certificates Reference']
  },
  {
    view: 'DaoGovernanceView', pkg: 'P7', files: ['DaoGovernanceView.jsx'],
    labels: ['DAO governance', 'DAO smart contract not active', 'DAO smart contract active', 'Decisions & Proposals',
      'Members & Ledgers', 'DAO Token Ledger & Members', 'Governance Decisions', 'New Proposal', 'Create Voting Proposal',
      'Proposal Question / Text', 'Options (comma separated)', 'Voting Duration (in seconds)', 'Submit Proposal',
      'Transfer DAO Tokens', 'Select Recipient Member', 'Recipient Ethereum Address (0x...)', 'Send Tokens']
  },
  {
    view: 'DataSpaceAdhesionView', pkg: 'P8', files: ['DataSpaceAdhesionView.jsx', 'dataspaces'],
    labels: ['Data Spaces, Sovereign Adhesion & Decentralized Governance (DAO)', 'Key Architecture Goals',
      '1. Prerequisites (Web3 + Clearing House)', '2. Digital Framework Adhesion Contract', '3. Manager Approval & DAO Token Minting',
      '4. DAO Governance: Deciding New Admissions', 'The Two Pilot Data Spaces', 'Implementation Roadmap', 'Participant Portal',
      'Zertifier Governance Portal', '1. Select the Data Space', '2. Official Adhesion Contract', 'View Contract (You)',
      'View Approval (Zertifier)', 'Sign with my Gaia-X Identity and Request Access', 'Your Adhesion Contracts', 'View Contract VC',
      'View Approval VC', 'Zertifier Data Space Governance', 'Approve & Co-sign', 'Reject']
  },
  {
    view: 'ServiceOfferingView', pkg: 'P9', files: ['ServiceOfferingView.jsx', 'serviceoffering'],
    labels: ['Service Offering Catalog', 'What does this feature do? (Vision & Goals for Service Offering)', 'Registered Services',
      'View Catalog', 'Exportar Catàleg (DCAT/AP)', 'Cancel Edit', 'Identifier URI (ID)', 'Service Offering Name', 'Location (Country)',
      'Target Data Space', 'Endpoint URL', 'Service Description', 'ODRL Access Policy Design', 'Policy ID', 'Policy Contract Title',
      'Target Dataset', 'Permission Action (odrl:action)', 'Left Operand (leftOperand)', 'Operator', 'Right Operand (rightOperand)',
      'Prohibition Action (odrl:action)', 'Duty Action', 'Duty Constraint', 'JSON-LD Inspection', 'ODRL Access Policy',
      'Verifiable Credential', 'Signature Origin (Proof)', 'Sign now', 'Catalog Export Preview', 'Catalog JSON-LD',
      'Terms Explanation (DCAT/AP)', 'Download Catalog (catalog.jsonld)', 'Ocean Enterprise Marketplace Integration',
      'SERVICE ASSET DETAILS', 'MARKETPLACE SETTINGS', 'Datatoken Name', 'Datatoken Symbol', 'Pricing Model', 'Price (EUROC / xDai)']
  },
  { view: 'DataProviderView', pkg: 'P10', files: ['DataProviderView.jsx'], labels: ['Data Provider Integration', 'Test →'] },
  {
    view: 'HowToView', pkg: 'P11', files: ['HowToView.jsx'],
    // His guides, in sentence case and shorter since the calm redesign (docs/DESIGN.md).
    labels: ['How-to guides', 'Request an EV SSL certificate and generate fullchain.pem',
      'Open Keys to export your public key →', 'Open Certificate to upload and generate fullchain.pem →',
      'Configure your domain and publish did.json', 'Encrypt, save and recover keys (Vault Key and Gnosis Chain)',
      'Adhesion contract and Data Space DAO governance', 'Open DAO governance →']
  }
];

/**
 * The source text of a row's files without comments (a label only in a comment is not shown), inline
 * markup tags (<code>, <strong>, ...) removed as the rendered text has them, whitespace collapsed and
 * the JSX entities decoded.
 */
export function sourceOf(files) {
  let text = '';
  for (const rel of files) {
    const p = path.join(COMPONENTS, rel);
    if (!fs.existsSync(p)) continue;
    const paths = fs.statSync(p).isDirectory()
      ? fs.readdirSync(p, { recursive: true }).filter(f => f.endsWith('.jsx')).map(f => path.join(p, f))
      : [p];
    for (const f of paths) text += `\n${stripComments(fs.readFileSync(f, 'utf8'))}`;
  }
  return text.replace(/<\/?(?:code|strong|em|b|i|kbd|span)(?:\s[^>]*)?>/g, '').replace(/&amp;/g, '&').replace(/&apos;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');
}

/** Block and JSX comments, and line comments (a `//` after white space or at a line start: not a URL). */
export function stripComments(src) {
  return src.replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
}

const isStub = (files) => files.slice(0, 1).some((rel) => {
  const p = path.join(COMPONENTS, rel);
  return fs.existsSync(p) && fs.statSync(p).isFile() && fs.readFileSync(p, 'utf8').includes('@restore-stub');
});

for (const row of ROWS) {
  const pending = !STRICT && (PENDING_PACKAGES.has(row.pkg) || isStub(row.files));
  test(`${row.view} (${row.pkg}): his labels from b4290ec`, { todo: pending && `${row.pkg} not landed yet` }, () => {
    const source = sourceOf(row.files);
    const missing = row.labels.filter(label => !source.includes(label));
    assert.deepEqual(missing, [], `${row.view} lacks: ${missing.map(l => JSON.stringify(l)).join(', ')}`);
  });
}

test('a label only in a comment is not found; one split by <code> in the rendered heading is', () => {
  assert.equal(stripComments('a // X.509 label\n{/* Card label */}\n/* block label */ b'), 'a \n\n b');
  assert.equal(stripComments("const u = 'https://example.com/x'; // note"), "const u = 'https://example.com/x'; ");
  const src = sourceOf(['CertificateManagementView.jsx']);
  assert.ok(src.includes('Upload certificate'), 'the rendered <h2>');
  assert.ok(!src.includes('Generator Card'), 'the JSX comment above it is not searched');
});

test('the list names every restored view file exactly once and no label twice in a row', () => {
  const files = ROWS.flatMap(r => r.files.filter(f => f.endsWith('.jsx')));
  assert.equal(new Set(files).size, files.length);
  for (const r of ROWS) assert.equal(new Set(r.labels).size, r.labels.length, r.view);
});
