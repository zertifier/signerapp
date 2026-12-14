// P12: source checks of the shared chain widgets (common/ChainGuard.jsx, common/ExplorerLink.jsx).
// The rendering is checked in test/ui/ChainGuard.ui.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (name) => fs.readFileSync(new URL(`../src/components/common/${name}`, import.meta.url), 'utf8');
const guard = read('ChainGuard.jsx');
const link = read('ExplorerLink.jsx');
const code = (src) => src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

test('no RPC or explorer host in the widgets: both come from /signerapp/api/config (D12, I5)', () => {
  for (const src of [guard, link]) {
    assert.doesNotMatch(code(src), /https?:\/\//);
    assert.doesNotMatch(src, /gnosisscan|blockscout|rpc\.gnosischain/);
  }
});

test('the widgets import only the context and icons (§3.2 component rules)', () => {
  for (const src of [guard, link]) {
    const froms = [...src.matchAll(/from '([^']+)'/g)].map((m) => m[1]).sort();
    for (const f of froms) assert.ok(['react', 'lucide-react', '../../context/AppContext'].includes(f), f);
  }
});

test('ChainGuard switches only through the session slice (ensureChain with /config params), never a raw wallet call', () => {
  assert.match(guard, /switchToGnosis\(\)/);
  assert.doesNotMatch(guard, /wallet_switchEthereumChain|wallet_addEthereumChain|\.request\(/);
  assert.doesNotMatch(guard, /personal_sign|eth_sign/);
  // Fails closed: children only on an exact chain-id match.
  assert.match(guard, /ok: chainId === required/);
  assert.match(guard, /if \(ok\) return children;/);
});

test('ExplorerLink links only well-formed hashes/addresses on an https explorer, in a new tab without opener', () => {
  assert.match(link, /\^0x\[0-9a-fA-F\]\{64\}\$/);
  assert.match(link, /\^0x\[0-9a-fA-F\]\{40\}\$/);
  assert.match(link, /url\.protocol !== 'https:'/);
  assert.match(link, /rel="noopener noreferrer"/);
});

test('ChainGuard: a refused switch error is cleared whenever the wallet reports another chain', () => {
  assert.match(guard, /if \(errorChainId !== chainId\) \{\s*setErrorChainId\(chainId\);\s*if \(switchError\) setSwitchError\(null\);/);
  // The reset runs before the early return, so a detour through the right chain clears it too.
  assert.ok(guard.indexOf('setErrorChainId(chainId)') < guard.indexOf('if (ok) return children;'));
});
