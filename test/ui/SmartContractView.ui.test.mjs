// P6: Josep's Smart Contract & IPFS Registry (src/components/SmartContractView.jsx), restored on his
// two real contracts (D27, D15). Run with `npm run test:ui`. Server renders only: nothing is read
// from or written to a chain here. The handler tests drive the view during the render (see
// GasRequestModal.ui.test.mjs): each step calls a handler of the tree just rendered, and the
// chain functions are recording stand-ins.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import React from 'react';
import * as ui from './.out/entry.js';

const { components, renderWithApp, textOf } = ui;
const h = React.createElement;
const SmartContractView = components['SmartContractView.jsx'].default;
const rules = SmartContractView.rules;

const CRED = '0x1111111111111111111111111111111111111111';
const DATA = '0x2222222222222222222222222222222222222222';
const WALLET = '0x3333333333333333333333333333333333333333';
const DID = 'did:web:acme.example:.well-known:danube:acme:main';
const sha = (s) => `0x${crypto.createHash('sha256').update(s, 'utf8').digest('hex')}`;
// Throwaway JWT-shaped strings (unsigned): the view only decodes the issuer, hashes and measures them.
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwtOf = (id, iss = DID, extra = {}) => `${b64({ alg: 'ES256', iss, kid: `${iss}#key-1` })}.${b64({ id, issuer: iss, ...extra })}.c2lnbmF0dXJl`;
const LP_JWT = jwtOf('lp');
const TC_JWT = jwtOf('tc');
const LRN_JWT = jwtOf('lrn', 'did:web:notary.example');
const BASE = 'https://acme.example/.well-known/danube/acme/main/';
const LP_URL = `${BASE}legalPerson.jwt`;
const TC_URL = `${BASE}termsAndConditions.jwt`;
const never = () => new Promise(() => {});

const chainCtx = ({ configured = true, wallet = true, records = {}, published = true, key = true, chain = {}, extra = {} } = {}) => {
  const contracts = configured ? { credentialRegistry: CRED, dataRegistry: DATA } : { credentialRegistry: null, dataRegistry: null };
  return {
    walletAddress: wallet ? WALLET : null,
    chainId: 100,
    jwts: { lp: LP_JWT, tc: TC_JWT, lrn: null, vp: null },
    complianceJwt: null,
    credentialSetInfo: { baseUrl: BASE, did: DID, ...(published ? { published: true } : {}) },
    activeSigningKey: key ? { alg: 'ES256', source: 'tab' } : null,
    registeredCredentials: records.credentials ?? [],
    registeredData: records.data ?? [],
    slices: {
      config: { defaultChainId: 100, chains: { 100: { name: 'Gnosis', contracts } } },
      chain: { chainId: 100, contracts, errors: {}, loading: false, ...chain }
    },
    ...extra
  };
};

function find(node, pred) {
  if (node === null || node === undefined || typeof node === 'boolean') return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const r = find(n, pred);
      if (r) return r;
    }
    return null;
  }
  if (typeof node !== 'object' || !node.props) return null;
  if (pred(node)) return node;
  return find(node.props.children, pred);
}
function textIn(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textIn).join('');
  return node.props ? textIn(node.props.children) : '';
}
const must = (tree, pred, what) => {
  const el = find(tree, pred);
  assert.ok(el, what);
  return el;
};
/** Renders the view; each step acts on the tree of one render (a state change re-renders). */
function drive(props, steps, ctx) {
  const queue = steps.map((act) => ({ act, done: false }));
  function Driver() {
    const tree = SmartContractView(props);
    const next = queue.find((s) => !s.done);
    if (next) {
      next.done = true;
      next.act(tree);
    }
    return tree;
  }
  const html = renderWithApp(h(Driver), ctx);
  assert.ok(queue.every((s) => s.done), 'every step ran');
  return html;
}
const hasOption = (el, value) => Boolean(find(el.props.children, (o) => o.type === 'option' && o.props.value === value));
const chooseJwt = (value, nth = 0) => (tree) => {
  const selects = [];
  find(tree, (e) => {
    if (e.type === 'select' && hasOption(e, 'lp')) selects.push(e);
    return false;
  });
  assert.ok(selects[nth], `JWT select #${nth}`);
  selects[nth].props.onChange({ target: { value } });
};
const typeInto = (placeholderStart, value) => (tree) => {
  must(tree, (e) => typeof e.props.placeholder === 'string' && e.props.placeholder.startsWith(placeholderStart), placeholderStart)
    .props.onChange({ target: { value } });
};
const tick = (id) => (tree) => must(tree, (e) => e.props.id === id, id).props.onChange({ target: { checked: true } });
const submitForm = (nth = 0) => (tree) => {
  const forms = [];
  find(tree, (e) => {
    if (e.type === 'form') forms.push(e);
    return false;
  });
  assert.ok(forms[nth], `form #${nth}`);
  forms[nth].props.onSubmit({ preventDefault() {} });
};
const clickButton = (label) => (tree) => must(tree, (e) => e.type === 'button' && textIn(e).includes(label), label).props.onClick();
const selectAll = (tree) => must(tree, (e) => e.type === 'input' && e.props.type === 'checkbox' && !e.props.id, 'select all').props.onChange();
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

const render = (props, ctx) => renderWithApp(h(SmartContractView, props), ctx);

test('his page: title, both contracts, four tabs; the Solidity tab shows the deployed source read-only', () => {
  const html = render({}, chainCtx({ configured: false }));
  const text = textOf(html);
  for (const label of ['Smart Contract & IPFS Registry', 'GaiaXCredentialRegistry (IPFS / VCs)', 'GaiaXDataRegistry (Base64 Texts)',
    'Smart Contract (Solidity)', 'Write & Delete', 'Batch Query', 'Ontologies', 'GaiaXCredentialRegistry.sol']) {
    assert.ok(text.includes(label), label);
  }
  assert.match(text, /contract GaiaXCredentialRegistry \{/);
  assert.match(text, /cap \(RESTORE-SPEC §5\.1\)/, 'the caps of the deployed source are visible');
  assert.match(text, /Not deployed on Gnosis yet: contract not configured/);
  assert.doesNotMatch(html, /<textarea/, 'the source is not editable');
  assert.doesNotMatch(text, /simulat/i, 'no "simulate" copy (§11)');
});

test('not configured (D15): truthful placeholder with deployment steps, no address input, nothing can be sent', () => {
  for (const mode of ['batch', 'single']) {
    const html = render({ initialTab: 'registry', initialWriteMode: mode }, chainCtx({ configured: false }));
    const text = textOf(html);
    assert.match(text, /GaiaXCredentialRegistry: contract not configured/);
    assert.match(text, /Deployment steps/);
    assert.doesNotMatch(html, /placeholder="[^"]*[Cc]ontract address/, 'no contract address input (D8, M5)');
    assert.match(html, /<button type="submit" class="btn-primary" disabled=""/, `${mode}: register disabled`);
  }
  const query = render({ initialTab: 'query' }, chainCtx({ configured: false }));
  assert.match(query, /<button type="submit" class="btn-cyan" disabled=""/);
});

test('configured: address from /config with its explorer link; register disabled until a JWT is chosen and the tick ticked', () => {
  const html = render({ initialTab: 'registry', initialWriteMode: 'single' }, chainCtx());
  const text = textOf(html);
  assert.match(text, new RegExp(`GaiaXCredentialRegistry on Gnosis \\(chain 100\\): ${CRED}`));
  assert.doesNotMatch(text, /contract not configured/);
  for (const label of ['Single Registration', 'Hash Key (bytes32 / Identity Hash)', 'IPFS CID (Registry Value)',
    'Encryption State (Marking Variables)', 'Single Deletion', 'Hash Key to Delete', 'Delete from Smart Contract', 'Blockchain Mapping State']) {
    assert.ok(text.includes(label), label);
  }
  assert.match(text, /Public and permanent/);
  assert.match(html, /<input type="checkbox" id="public-single"/);
  assert.doesNotMatch(html, /id="public-single" checked=""/, 'the tick starts unticked');
  assert.match(html, /<button type="submit" class="btn-primary" disabled=""[^>]*>.*Register \(registerCredential\)/s);
  // The hash key is computed, never typed; no CID is generated.
  assert.match(html, /<input type="text" class="form-input" readOnly="" placeholder="SHA-256 of the chosen JWT \(computed\)" value=""\/>/);
  assert.match(html, /placeholder="An IPFS CID you pinned[^"]*" value=""\/>/, 'the CID starts empty');
  assert.doesNotMatch(html, /value="Qm/, 'no generated CID');
  assert.doesNotMatch(text, /Encrypted with SHA/, 'a hash marking is not encryption');
  assert.match(html, /<option value="lp">Legal Person VC \(legalPerson\.jwt, \d+ bytes\) — published<\/option>/);
  assert.match(text, /I confirm it contains no personal data\./, 'the tick is your attestation, not a claim of the app');
});

test('rules: register needs a JWT, a valid CID or /.well-known/ URL and the tick (D27)', () => {
  const [lp] = rules.jwtOptionsOf({ jwts: { lp: LP_JWT }, complianceJwt: null, baseUrl: BASE, did: DID, holdsKey: true, setPublished: true });
  assert.equal(lp.hashKey, sha(LP_JWT), 'hashKey = 0x + SHA-256 of the exact JWT bytes');
  assert.equal(lp.url, LP_URL);
  assert.equal(lp.issuer, DID);
  const base = { configured: true, hasWallet: true, busy: null };
  const ok = { option: lp, problem: rules.cidProblem(lp.url, lp) };
  assert.equal(ok.problem, null);
  assert.equal(rules.canRegister({ ...base, rows: [ok], ticked: false }), false, 'tick missing');
  assert.equal(rules.canRegister({ ...base, rows: [{ option: null, problem: 'Choose a JWT.' }], ticked: true }), false, 'no JWT');
  assert.equal(rules.canRegister({ ...base, rows: [ok], ticked: true }), true);
  assert.equal(rules.canRegister({ ...base, configured: false, rows: [ok], ticked: true }), false, 'not configured');
  assert.equal(rules.canRegister({ ...base, hasWallet: false, rows: [ok], ticked: true }), false, 'no wallet');
  assert.equal(rules.canRegister({ ...base, rows: Array(51).fill(ok), ticked: true }), false, 'batch > 50');

  assert.equal(rules.cidProblem('QmXoypizjW3WknFixtdKL9641SGt1a67gXW573Y8D2KAbCd'.slice(0, 46)), null, 'CIDv0');
  assert.equal(rules.cidProblem(`b${'a'.repeat(58)}`), null, 'CIDv1 base32');
  assert.ok(rules.cidProblem('hello'), 'free text refused');
  assert.ok(rules.cidProblem(LP_URL.replace('https:', 'http:')), 'plain http refused');
  assert.ok(rules.cidProblem(`${BASE}${'x'.repeat(600)}`), 'over 512 bytes refused');
  // OD2: the withdrawn one-set-per-domain URL is not a file of a set's folder.
  assert.match(rules.cidProblem('https://acme.example/.well-known/legalPerson.jwt'), /Not an IPFS CID/);
  assert.ok(rules.cidProblem(''), 'empty refused');
});

test('data registry: only your own JWTs as text, within 8 KiB; isEncrypted is false for a published JWT', () => {
  const big = jwtOf('vp', DID, { pad: 'A'.repeat(9000) });
  const options = rules.jwtOptionsOf({ jwts: { lp: LP_JWT, lrn: LRN_JWT, vp: big }, complianceJwt: null, baseUrl: BASE, did: DID, holdsKey: true, setPublished: true });
  assert.deepEqual(options.map((o) => [o.id, o.own]), [['lp', true], ['lrn', false], ['vp', true]]);
  assert.ok(options.find((o) => o.id === 'vp').bytes > 8192);

  const html = render({ initialContract: 'data', initialTab: 'registry', initialWriteMode: 'single' },
    { ...chainCtx(), jwts: { lp: LP_JWT, tc: TC_JWT, lrn: LRN_JWT, vp: big } });
  const text = textOf(html);
  for (const label of ['Base64 Data (Decentralized Text)', 'Encrypt Data (isEncrypted)']) assert.ok(text.includes(label), label);
  assert.match(html, /<option value="lrn" disabled="">[^<]*not issued by you<\/option>/);
  assert.match(html, /<option value="vp" disabled="">[^<]*over 8 KiB<\/option>/);
  assert.match(html, /id="encrypt-single" disabled=""/);
  assert.match(text, /the whole JWT text is written to a public chain/);
});

test('mapping table from the events of your address; batch tab labels', () => {
  const key = sha(LP_JWT);
  const html = render({ initialTab: 'registry' }, chainCtx({
    records: { credentials: [{ hashKey: key, ipfsCID: `${BASE}legalPerson.jwt`, encryption: 1, blockNumber: 7, transactionHash: `0x${'ab'.repeat(32)}` }] }
  }));
  const text = textOf(html);
  for (const label of ['Batch Registration', 'Auto-load LP & TC VCs', 'Add Row', 'Submit (registerCredentials)']) assert.ok(text.includes(label), label);
  assert.ok(text.includes(key), 'record hash key listed');
  assert.match(text, /SHA256 \(1\)/);
  assert.match(text, /CredentialRegistered \/ CredentialDeleted events/);
  assert.match(html, /id="public-batch"/);
});

test('batch query: real eth_call result panel, no simulated output', () => {
  const text = textOf(render({ initialTab: 'query' }, chainCtx()));
  for (const label of ['Owner Address (msg.sender)', 'Hash Keys to Query (One per line or comma-separated)',
    'Execute Batch Query (getCredentials)', 'Query Results (Blockchain Output)']) {
    assert.ok(text.includes(label), label);
  }
  assert.doesNotMatch(text, /Simulated/);
  assert.deepEqual(rules.parseHashKeys(`abc, 0xdef\n\n;0x1`), ['0xabc', '0xdef', '0x1']);
});

test('ontologies: his hashes recomputed as SHA-256 of the name; the mismatch is marked (M4)', () => {
  const rows = rules.ontologyRows();
  assert.equal(rows.length, 8);
  for (const r of rows) assert.equal(r.recomputed, sha(r.name));
  assert.deepEqual(rows.filter((r) => !r.matches).map((r) => r.name), ['FTP Server']);
  const text = textOf(render({ initialTab: 'ontologies' }, chainCtx()));
  assert.ok(text.includes('Gaia-X Core Ontologies & Certificates Reference'));
  assert.equal((text.match(/SHA-256 of the name: matches/g) || []).length, 7);
  assert.match(text, /Mismatch: SHA-256 of the name is 0x/);
  assert.doesNotMatch(text, /to simulate contract registrations/);
});

test('write errors keep the node\'s reason; cancelling is worded as what happened; block numbers in decimal', () => {
  assert.equal(rules.writeErrorMessage({ code: 'rejected', stage: 'confirm', message: 'Transaction cancelled' }), 'You cancelled the transaction. Nothing was sent.');
  assert.match(rules.writeErrorMessage({ code: 'rejected', stage: 'send' }), /declined in the wallet/);
  const reverted = rules.writeErrorMessage({ code: 'reverted', message: 'The transaction would fail: execution reverted: Record does not exist', stage: 'estimate' });
  assert.match(reverted, /reverted by the contract/);
  assert.match(reverted, /Record does not exist/, 'the revert reason is shown');
  assert.match(rules.writeErrorMessage({ code: 'reverted', message: 'Transaction 0xabc reverted (receipt status 0x0)', hash: '0xabc' }), /reverted.*\n.*receipt status.*\nTransaction: 0xabc/s);
  assert.equal(rules.writeErrorMessage({ code: 'mismatch', message: 'describe mismatch' }), 'describe mismatch');
  assert.equal(rules.blockNumberText('0x2a3f1'), '173041');
  assert.equal(rules.blockNumberText(7n), '7');
  assert.equal(rules.blockNumberText(undefined), '?');
});

// ---- Handlers (review of P6): what each form sends, with recording stand-ins for the chain. ----

test('single register: LP, then T&C, tick, submit sends hash(T&C) with the T&C URL, never the LP URL', async () => {
  const calls = [];
  const ctx = chainCtx({ extra: { registerCredentialOnChain: (...a) => { calls.push(a); return never(); } } });
  const html = drive({ initialTab: 'registry', initialWriteMode: 'single' }, [
    chooseJwt('lp'), chooseJwt('tc'), tick('public-single'), submitForm(0)
  ], ctx);
  await flush();
  assert.deepEqual(calls, [[sha(TC_JWT), TC_URL, 0]]);
  assert.doesNotMatch(html, new RegExp(`value="${LP_URL}"`), 'the LP URL is not left in the field');
});

test('single register: a value typed for one JWT is dropped when another JWT is chosen', async () => {
  const calls = [];
  const ctx = chainCtx({ extra: { registerCredentialOnChain: (...a) => { calls.push(a); return never(); } } });
  const cid = `Qm${'a'.repeat(44)}`;
  drive({ initialTab: 'registry', initialWriteMode: 'single' }, [
    chooseJwt('lp'), typeInto('An IPFS CID you pinned', cid), chooseJwt('tc'), tick('public-single'), submitForm(0)
  ], ctx);
  await flush();
  assert.deepEqual(calls, [[sha(TC_JWT), TC_URL, 0]], 'the CID typed for LP is not registered for T&C');
});

test('single register: a CID typed before choosing a JWT is kept for that JWT', async () => {
  const calls = [];
  const ctx = chainCtx({ published: false, extra: { registerCredentialOnChain: (...a) => { calls.push(a); return never(); } } });
  const cid = `Qm${'b'.repeat(44)}`;
  drive({ initialTab: 'registry', initialWriteMode: 'single', fetchText: never }, [
    typeInto('An IPFS CID you pinned', cid), chooseJwt('lp'), tick('public-single'), submitForm(0)
  ], ctx);
  await flush();
  assert.deepEqual(calls, [[sha(LP_JWT), cid, 0]]);
});

test('a /.well-known/ URL of another file or domain is refused', () => {
  const [lp] = rules.jwtOptionsOf({ jwts: { lp: LP_JWT }, baseUrl: BASE, did: DID, holdsKey: true, setPublished: true });
  assert.equal(rules.cidProblem(LP_URL, lp), null);
  assert.match(rules.cidProblem(TC_URL, lp), /not where legalPerson\.jwt of your set is published/);
  assert.match(rules.cidProblem('https://other.example/.well-known/danube/other/main/legalPerson.jwt', lp), /not where/);
  assert.match(rules.cidProblem('https://acme.example/.well-known/danube/acme/2/legalPerson.jwt', lp), /not where/, 'another folder of the domain');
});

test('signed this session, not published: no URL offered, the URL is fetched and compared, register stays disabled', async () => {
  const calls = [];
  const fetched = [];
  const ctx = chainCtx({ published: false, extra: { registerCredentialOnChain: (...a) => { calls.push(a); return never(); } } });
  const first = render({ initialTab: 'registry', initialWriteMode: 'single' }, ctx);
  assert.match(first, /<option value="lp">Legal Person VC \(legalPerson\.jwt, \d+ bytes\) — signed; publication not checked yet<\/option>/);
  assert.doesNotMatch(first, /Choose one of your published JWTs/);

  const html = drive({ initialTab: 'registry', initialWriteMode: 'single', fetchText: (url) => { fetched.push(url); return never(); } }, [
    chooseJwt('lp'), tick('public-single'), submitForm(0)
  ], ctx);
  await flush();
  assert.deepEqual(fetched, [LP_URL], 'the published file is checked through the resolve relay');
  assert.deepEqual(calls, [], 'nothing is registered for an unconfirmed URL');
  assert.match(html, /placeholder="An IPFS CID you pinned[^"]*" value=""/, 'no URL pre-filled');
  assert.match(textOf(html), new RegExp(`Checking ${LP_URL.replace(/\./g, '\\.')}`));

  // The check's outcome: only the exact bytes make the URL usable.
  const [lp] = rules.jwtOptionsOf({ jwts: { lp: LP_JWT }, baseUrl: BASE, did: DID, holdsKey: true, publication: { [sha(LP_JWT)]: { state: 'published' } } });
  assert.equal(rules.cidValueOf({ auto: true, typed: '' }, lp), LP_URL);
  const [differs] = rules.jwtOptionsOf({ jwts: { lp: LP_JWT }, baseUrl: BASE, did: DID, holdsKey: true, publication: { [sha(LP_JWT)]: { state: 'differs' } } });
  assert.equal(rules.cidValueOf({ auto: true, typed: '' }, differs), '');
  assert.match(rules.cidProblem(LP_URL, differs), /different JWT/);
  assert.match(rules.publicationNote(differs), /different JWT/);
});

test('batch register: switching a row from LP to T&C keeps hash and URL together', async () => {
  const calls = [];
  const ctx = chainCtx({ extra: { registerCredentialsOnChain: (...a) => { calls.push(a); return never(); } } });
  drive({ initialTab: 'registry', initialWriteMode: 'batch' }, [
    chooseJwt('lp'), chooseJwt('tc'), tick('public-batch'), submitForm(0)
  ], ctx);
  await flush();
  assert.deepEqual(calls, [[[sha(TC_JWT)], [TC_URL], [1]]]);
});

test('data registry: your own published JWT is sent as text; a set loaded without its key is not yours', async () => {
  const calls = [];
  const ctx = chainCtx({ extra: { registerData: (...a) => { calls.push(a); return never(); } } });
  drive({ initialContract: 'data', initialTab: 'registry', initialWriteMode: 'single' }, [
    chooseJwt('lp'), tick('public-single'), submitForm(0)
  ], ctx);
  await flush();
  assert.deepEqual(calls, [[sha(LP_JWT), LP_JWT, false]]);

  const foreign = render({ initialContract: 'data', initialTab: 'registry', initialWriteMode: 'single' }, chainCtx({ key: false }));
  assert.match(foreign, /<option value="lp" disabled="">[^<]*not issued by you<\/option>/);
  const [lp] = rules.jwtOptionsOf({ jwts: { lp: LP_JWT }, baseUrl: BASE, did: DID, holdsKey: false, setPublished: true });
  assert.match(rules.dataProblem(lp), /issued by your own DID/);
  const [other] = rules.jwtOptionsOf({ jwts: { lp: jwtOf('lp', 'did:web:other.example') }, baseUrl: BASE, did: DID, holdsKey: true, setPublished: true });
  assert.equal(other.own, false, 'the issuer decides, not the category');
  const [unpublished] = rules.jwtOptionsOf({ jwts: { lp: LP_JWT }, baseUrl: BASE, did: DID, holdsKey: true });
  assert.match(rules.dataProblem(unpublished), /Publish it first/);
});

test('data registry batch: the chain slice\'s registerDatasOnChain(keys, texts, encrypted) (runTx in the slice)', async () => {
  const calls = [];
  const ctx = chainCtx({ chain: { gaiax: { registerDatasOnChain: (keys, texts, enc) => { calls.push([keys, texts, enc]); return never(); } } } });
  drive({ initialContract: 'data', initialTab: 'registry', initialWriteMode: 'batch' }, [
    chooseJwt('tc'), tick('public-batch'), submitForm(0)
  ], ctx);
  await flush();
  assert.deepEqual(calls, [[[sha(TC_JWT)], [TC_JWT], [false]]]);
});

const records = (n) => Array.from({ length: n }, (_, i) => ({
  hashKey: `0x${(i + 1).toString(16).padStart(64, '0')}`, ipfsCID: LP_URL, encryption: 1, blockNumber: 7
}));

test('Delete Selected: the chain slice\'s deleteCredentialsOnChain(selected keys)', async () => {
  const calls = [];
  const ctx = chainCtx({ records: { credentials: records(2) }, chain: { gaiax: { deleteCredentialsOnChain: (keys) => { calls.push(keys); return never(); } } } });
  drive({ initialTab: 'registry' }, [selectAll, clickButton('Delete Selected')], ctx);
  await flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].map((k) => k.toLowerCase()), records(2).map((r) => r.hashKey));
});

test('Delete Selected on the data registry: the chain slice\'s deleteDatasOnChain(selected keys)', async () => {
  const calls = [];
  const data = records(2).map(({ hashKey, blockNumber }) => ({ hashKey, data: TC_JWT, isEncrypted: false, blockNumber }));
  const ctx = chainCtx({ records: { data }, chain: { gaiax: { deleteDatasOnChain: (keys) => { calls.push(keys); return never(); } } } });
  drive({ initialContract: 'data', initialTab: 'registry' }, [selectAll, clickButton('Delete Selected')], ctx);
  await flush();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].map((k) => k.toLowerCase()), records(2).map((r) => r.hashKey));
});

test('Delete Selected above 50 records is refused before anything is sent', async () => {
  const sent = [];
  const ctx = chainCtx({ records: { credentials: records(51) }, chain: { gaiax: { deleteCredentialsOnChain: (keys) => { sent.push(keys); return never(); } } } });
  const html = drive({ initialTab: 'registry' }, [selectAll, clickButton('Delete Selected')], ctx);
  await flush();
  assert.deepEqual(sent, []);
  assert.match(textOf(html), /Select at most 50 records per transaction\./);
});

test('without the chain slice\'s gaiax functions nothing is sent: the view never builds or sends a transaction itself', async () => {
  const sent = [];
  const ctx = chainCtx({ records: { credentials: records(2) }, chain: { sendTx: (tx) => { sent.push(tx); return never(); } } });
  const html = drive({ initialTab: 'registry' }, [selectAll, clickButton('Delete Selected')], ctx);
  await flush();
  assert.deepEqual(sent, [], 'no chainSlice.sendTx fallback');
  assert.ok(html);
});

test('single delete: the record is read first; a missing one is not deleted', async () => {
  const key = sha(LP_JWT);
  for (const exists of [false, true]) {
    const reads = [];
    const deletes = [];
    const ctx = chainCtx({
      chain: { gaiax: { getCredential: async (owner, k) => { reads.push([owner, k]); return { exists }; } } },
      extra: { deleteCredentialOnChain: (k) => { deletes.push(k); return never(); } }
    });
    drive({ initialTab: 'registry', initialWriteMode: 'single' }, [typeInto('0x + 64 hexadecimal', key.slice(2)), submitForm(1)], ctx);
    await flush();
    assert.deepEqual(reads, [[WALLET, key]]);
    assert.deepEqual(deletes, exists ? [key] : []);
  }
  const plan = await rules.deletePlan({ key, owner: WALLET, read: async () => ({ exists: false }), remove: () => {} });
  assert.equal(plan.refused, 'No record was found for this hash key or you are not the owner.');
  assert.match((await rules.deletePlan({ key: '0x12', owner: WALLET, read: async () => ({}), remove: () => {} })).refused, /64 hexadecimal/);
  assert.match((await rules.deletePlan({ key, owner: WALLET, read: async () => { throw new Error('relay down'); }, remove: () => {} })).refused, /relay down/);
});

test('batch query: getCredentials(owner, keys) by eth_call; rows shown as the contract returns them', async () => {
  const reads = [];
  const ctx = chainCtx({ chain: { gaiax: { getCredentials: (owner, keys) => { reads.push([owner, keys]); return never(); } } } });
  const k1 = sha(LP_JWT);
  const k2 = sha(TC_JWT);
  drive({ initialTab: 'query' }, [typeInto('One 0x + 64-hex hash key per line', `${k1}\n${k2.slice(2)}`), submitForm(0)], ctx);
  await flush();
  assert.deepEqual(reads, [[WALLET, [k1, k2]]]);
  assert.deepEqual(rules.queryRowsOf(true, [{ hashKey: k1, ipfsCID: LP_URL, encryption: 1, exists: true }, { hashKey: k2, ipfsCID: '', encryption: 0, exists: false }]), [
    { hashKey: k1, ipfsCID: LP_URL, encryption: 1, exists: true },
    { hashKey: k2, ipfsCID: 'N/A', encryption: 0, exists: false }
  ]);
});
