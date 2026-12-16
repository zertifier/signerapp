// INT-B (wave 3), worker F-docs-guards-gates: proves the change requests applied to the docs, the
// eslint config and the guard tests (the guards themselves run in test/forgery-paths.test.mjs,
// test/p3a-credentials.test.mjs, test/parity.test.mjs and test/int-vault-signer.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const spec = read('docs/RESTORE-SPEC.md');
const gates = read('docs/SECURITY-GATES.md');
const section = (text, heading) => {
  const start = text.indexOf(heading);
  assert.ok(start >= 0, `missing ${heading}`);
  const next = text.indexOf('\n## ', start + heading.length);
  return text.slice(start, next < 0 ? undefined : next);
};
const rowOf = (text, id) => text.split('\n').find((l) => l.startsWith(`| ${id} |`)) ?? '';

test('eslint.config.js: the P3b override block is gone', () => {
  const config = read('eslint.config.js');
  assert.doesNotMatch(config, /TODO\(P3b|CertificateManagementView|set-state-in-effect|preserve-manual-memoization/);
});

test('guard tests: no todo left in forgery-paths and the P3a mount guard; parity has no pending package', () => {
  assert.doesNotMatch(read('test/forgery-paths.test.mjs'), /\btodo\s*:/);
  assert.doesNotMatch(read('test/p3a-credentials.test.mjs'), /\btodo\s*:|A todo until P3b lands/);
  assert.match(read('test/parity.test.mjs'), /export const PENDING_PACKAGES = new Set\(\[\]\);/);
  const forgery = read('test/forgery-paths.test.mjs');
  assert.match(forgery, /register\('\.\/fixtures\/f1\/slice-loader\.mjs', import\.meta\.url\)/);
  assert.match(forgery, /test\/f5-slice\.test\.mjs 'N-S3 at run time'/);
});

test('.cr/README.md: the wave-1/2 "Known gaps" section is gone, the rest is kept', () => {
  const readme = read('.cr/README.md');
  assert.doesNotMatch(readme, /Known gaps handed to wave-1\/2 owners/);
  assert.match(readme, /## Format of a request/);
  assert.match(readme, /## Conventions set by INT-A that packages rely on/);
});

test('.cr/ holds only README.md: every request was applied, or recorded as not applied in RESTORE-SPEC §2.3', () => {
  assert.deepEqual(fs.readdirSync(path.join(ROOT, '.cr')).filter(f => f !== '.DS_Store'), ['README.md']);
  const notApplied = spec.slice(spec.indexOf('### 2.3 Change requests not applied'), spec.indexOf('## 3. Architecture'));
  for (const id of ['F3b', 'F4', 'F5', 'F7', 'P2', 'P8', 'P10', 'P11', 'P12']) assert.match(notApplied, new RegExp(`\\| ${id}\\b`), `${id} recorded`);
});

test('SECURITY-GATES.md: one section per gate with its check, plus trust assumptions', () => {
  for (const g of ['G-TEST', 'G-DIST', 'G-CSP', 'G-ORIGIN', 'G-CONTRACTS', 'G-CONFIG', 'G-RPC', 'G-PUBLISH', 'G-BF', 'G-SO', 'G-AGREEMENT', 'G-MAIL', 'G-MYDID', 'G-LEGACY', 'G-COPY']) {
    const body = section(gates, `## ${g} `);
    assert.match(body, /\*\*Check:\*\*|\*\*Human step/, `${g} has a check or human step`);
  }
  assert.match(section(gates, '## G-CONTRACTS'), /slither is not installed on this machine \(H0\)/);
  const publish = section(gates, '## G-PUBLISH');
  assert.match(publish, /extraTrustAnchors/);
  assert.match(publish, /full chain \(leaf and intermediates\)/);
  assert.match(publish, /`features\.publish` stays false until item 1 has been checked against a real customer certificate/);
  assert.match(section(gates, '## G-CSP'), /docker build -f signerapp\/Dockerfile -t empowerx-signerapp \./);
  const trust = section(gates, '## Trust assumptions');
  assert.match(trust, /Registry owner \(Safe\) is trusted with membership/);
  assert.match(trust, /mint any number of DAO tokens/);
});

test('RESTORE-SPEC §3.3/§3.4/§3.5/§3.6/§3.7: interfaces recorded as built', () => {
  assert.match(spec, /TxError\{code:'rejected'\|'wrongChain'\|'reverted'\|'noEvent'\|'timeout'\|'mismatch'\}/);
  assert.match(spec, /sendTransaction\(tx:\{to,data\?,value\?\}, permit\)/);
  assert.match(spec, /accepts only the \/config defaultChainId/);
  assert.match(spec, /createJws\(\{signer, certPem, payload, typ:'signerapp-publish\+jwt'\}\)/);
  assert.match(spec, /exp \(integers, iat < exp <= iat\+300\), jti \(8-128 base64url\)/);
  assert.match(spec, /buildAdhesionVc\(\{domain, space, agreement:\{url,sha256,title\}, form, did, now\?, origin\?\}\)/);
  assert.match(spec, /serviceOffering-<slug>\.jwt\|\.vp\.jwt\|\.compliance\.jwt/);
  assert.match(spec, /expectedVcIds\?, complianceVcId\?, allowMissing=false/);
  assert.match(spec, /markCredentialSetPublished/);
  assert.match(spec, /F4 actual shapes \(compat binds `certPem`/);
  // The recovery code (§3.5 recoveryCode.js) was removed by the owner on 2026-12-14 (§2.4 OD1).
  assert.doesNotMatch(spec, /36 chars \(32 data \+ 4 checksum\)|recoveryCode\.js/);
  assert.match(spec, /sealForSession\(owner, text\)/);
  assert.match(spec, /probe:\{providerNodes:Array<\{id, name\}>\}/);
  assert.match(spec, /\{sent:false, mailto:string\|null, status:502\|503\}/);
  assert.match(spec, /requestTx\(spaceId, adhesionJwt, agreementSha256\)/);
  for (const name of ['removalPayload', 'REMOVAL_OPTIONS', 'openAdmissionOf', 'safeBatchOf', 'invalidContractAddresses', 'clearLogCache', 'setChainContext', 'authorityCodeKind', 'deletePem', 'snapshotBalance', 'daoBalances', 'makeSend', 'deleteCredentialsOnChain']) {
    assert.ok(spec.includes(name), name);
  }
});

test('RESTORE-SPEC §4: rpc, verify, vat, probe, publish and the test switch as built', () => {
  const rpc = rowOf(spec, '`rpc`');
  assert.match(rpc, /`eth_estimateGas` also accepts exactly what `eth_sendRawTransaction` would accept/);
  assert.match(rpc, /every request 120\/2400 per min \(counted before validation/);
  assert.match(rpc, /read calls 400\/2400 per min \(a batch of n costs n\)/);
  assert.match(rpc, /toBlock - fromBlock \+ 1 ≤ 50 000/);
  assert.match(rowOf(spec, '`verify`'), /Trust Anchor registry `trustAnchor\/chain` with the cert chain PEM/);
  assert.doesNotMatch(spec, /trustAnchor\/chain\/file/);
  assert.match(rowOf(spec, '`vat`'), /upstream/);
  const probe = rowOf(spec, '`probe`');
  assert.match(probe, /`truncated`/);
  assert.match(probe, /up to 64 KiB/);
  assert.match(probe, /no `download`, `computeResult` or free query/);
  assert.doesNotMatch(spec, /`lrn\.jwt`, `vp\.jwt`/);
  assert.match(spec, /`legalRegistrationNumber\.jwt`, `verifiablePresentation\.jwt`/);
  assert.match(spec, /`did\.json` is required in every upload/);
  assert.match(spec, /private\.publish\.extraTrustAnchors/);
  assert.match(spec, /private\.publish\.extraPorts/);
  assert.match(spec, /`vetted_ip` `testLoopback`/);
});

test('RESTORE-SPEC §2, §5.3, §9, §10: decisions and flags recorded', () => {
  assert.match(rowOf(spec, 'D24'), /'not-tested'/);
  assert.match(rowOf(spec, 'D24'), /not an access-control answer/);
  assert.match(rowOf(spec, 'D23'), /the mydid DID service, operated by a third party/);
  assert.match(rowOf(spec, 'D19'), /oceanPortalUrl/);
  assert.match(rowOf(spec, 'D17'), /inline:regenag-x/);
  assert.match(rowOf(spec, 'D18'), /optional `gx:endpoint` \(with ≥1 `gx:StandardConformity`\)/);
  assert.match(rowOf(spec, 'J7'), /10 s minimum applies to polls only/);
  assert.match(rowOf(spec, 'J8'), /DAO mode = Admission and Removal by vote, min decision duration \(1 day default\)/);
  assert.match(rowOf(spec, 'J9'), /Download Safe transaction/);
  assert.match(rowOf(spec, 'J9'), /EIP-7702-delegated EOA counts as an EOA/);
  for (const j of ['J29', 'J30', 'J31', 'J32']) assert.ok(rowOf(spec, j), j);
  assert.match(rowOf(spec, 'J29'), /Minimum 12 characters/);
  assert.match(spec, /uint64 minDecisionDuration/);
  assert.match(spec, /kind 2 = Removal/);
  assert.match(spec, /DecisionOpen\(proposalId\)/);
  assert.doesNotMatch(rowOf(spec, 'A5'), /; Withdraw \|/);
  assert.match(rowOf(spec, 'A5'), /the applicant may ask again after a rejection or removal/);
  assert.match(rowOf(spec, 'K2'), /"Create CSR" dropped/);
  assert.match(rowOf(spec, 'H4x'), /N\/A \(not in b4: four guides, no Catalan text\)/);
  assert.match(rowOf(spec, '**P11**'), /guides 1–4/);
  assert.match(rowOf(spec, 'P2x'), /Test Endpoint \(ODRL Enforcement Check\)/);
  assert.match(rowOf(spec, 'M5'), /no chain selector/);
  assert.match(spec.split('\n').find((l) => l.startsWith('| D4 | Admission vote')) ?? '', /Execute Result/);
  assert.match(rowOf(spec, 'H8'), /must serve `\/agreements\/` too/);
  assert.match(rowOf(spec, 'H12'), /must serve `\/agreements\/` too/);
  assert.match(rowOf(spec, 'H16'), /configureCommonPasswords/);
  // INT-B review: mydid ships off with an owner and a step to switch it on; ENS enabling is spelled out.
  assert.match(rowOf(spec, 'H17'), /J11/);
  assert.match(rowOf(spec, 'H17'), /features\.mydid=true/);
  assert.match(rowOf(spec, 'H13'), /rpcUpstreams\["1"\]/);
  assert.match(rowOf(spec, 'D30'), /src\/api\/ens\.js/);
  assert.match(spec, /`publish`: `client_max_body_size 1m`, `fastcgi_read_timeout 55s`/);
  assert.doesNotMatch(spec, /fastcgi_read_timeout 90s/);
  // §6.2 is his CredentialsStorage record since 2026-12-14 (§2.4 OD1), not the recovery code.
  assert.match(spec, /### 6\.2 His CredentialsStorage record and \.vault\.json/);
  assert.match(rowOf(spec, 'OD1'), /Exactly his original/);
});
