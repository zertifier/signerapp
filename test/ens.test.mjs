// D30: the optional ENS lookup (src/api/ens.js). Off unless /config has features.ens and chain 1's
// contracts.ensUniversalResolver; one rpc eth_call on chain 1 to reverse(bytes) (the relay's only
// chain-1 call, §4.2); a name is kept only when it resolves back to the same address.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AbiCoder } from 'ethers/abi';
import { dnsEncode } from 'ethers/hash';
import { ensResolverOf, reverseCallData, lookupEnsName, ENS_CHAIN_ID } from '../src/api/ens.js';
import { normalizeConfig } from '../src/api/config.js';

const RESOLVER = '0xce01f8eee7E479C928F8919abD53E553a36CeF67';
const ADDR = '0x1111111111111111111111111111111111111111';
const OTHER = '0x2222222222222222222222222222222222222222';
const coder = AbiCoder.defaultAbiCoder();
const answer = (name, resolved) => coder.encode(['string', 'address', 'address', 'address'], [name, resolved, OTHER, OTHER]);
const on = (contracts = { ensUniversalResolver: RESOLVER }) =>
  normalizeConfig({ features: { ens: true }, chains: { 1: { name: 'Ethereum', contracts } } });

test('off by default: no resolver unless features.ens and chain 1 contracts.ensUniversalResolver', () => {
  assert.equal(ensResolverOf(normalizeConfig({})), null);
  assert.equal(ensResolverOf(normalizeConfig({ chains: { 1: { contracts: { ensUniversalResolver: RESOLVER } } } })), null);
  assert.equal(ensResolverOf(on({})), null);
  assert.equal(ensResolverOf(on({ ensUniversalResolver: 'nope' })), null);
  assert.equal(ensResolverOf(on()), RESOLVER);
  // The shipped server config keeps it off.
  const shipped = JSON.parse(fs.readFileSync(new URL('../../website/signerapp-api/server-config.json', import.meta.url), 'utf8'));
  assert.equal(shipped.public.features.ens, false);
});

test('reverse(bytes) call: the relay\'s ensRead selector and the DNS-encoded <addr>.addr.reverse', () => {
  const data = reverseCallData(ADDR);
  const allow = JSON.parse(fs.readFileSync(new URL('../../website/signerapp-api/rpc-allowlist.json', import.meta.url), 'utf8'));
  assert.ok(allow.ensRead.includes(data.slice(0, 10)), 'selector in rpc-allowlist ensRead');
  const [name] = coder.decode(['bytes'], '0x' + data.slice(10));
  assert.equal(name, dnsEncode(`${ADDR.slice(2)}.addr.reverse`));
});

test('lookup: one rpc eth_call on chain 1 to the resolver; the name only when it resolves back', async () => {
  const calls = [];
  const call = (result) => async (...args) => { calls.push(args); return result; };
  assert.equal(await lookupEnsName({ resolver: RESOLVER, address: ADDR, call: call(answer('alice.eth', ADDR)) }), 'alice.eth');
  assert.deepEqual(calls[0], [ENS_CHAIN_ID, 'eth_call', [{ to: RESOLVER, data: reverseCallData(ADDR) }, 'latest']]);
  assert.equal(calls.length, 1);
  // A reverse record that resolves to another address is not shown (no claim we cannot back, I10).
  assert.equal(await lookupEnsName({ resolver: RESOLVER, address: ADDR, call: call(answer('mallory.eth', OTHER)) }), null);
  assert.equal(await lookupEnsName({ resolver: RESOLVER, address: ADDR, call: call(answer('', ADDR)) }), null);
  assert.equal(await lookupEnsName({ resolver: RESOLVER, address: ADDR, call: call('0x') }), null);
  // No reverse record: the resolver reverts (JSON-RPC code 3) → no name; a refusal is an error.
  const revert = async () => { const e = new Error('execution reverted'); e.name = 'RpcError'; e.code = 3; throw e; };
  assert.equal(await lookupEnsName({ resolver: RESOLVER, address: ADDR, call: revert }), null);
  const refused = async () => { const e = new Error('chain 1 is relayed only for ENS lookups, when they are enabled'); e.name = 'RpcError'; e.status = 403; throw e; };
  await assert.rejects(lookupEnsName({ resolver: RESOLVER, address: ADDR, call: refused }), /only for ENS lookups/);
});
