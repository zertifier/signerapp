// The "Verify it and sign the set" button (an existing notary credential) says why it is disabled
// right under it: a user clicked it with the Gaia-X Terms unticked and nothing happened (2026-12-15).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

test('notary paste: the disabled "Verify it and sign the set" button shows what it needs under it', () => {
  const src = fs.readFileSync(new URL('../src/components/DidCredentialsView.jsx', import.meta.url), 'utf8');
  const at = src.indexOf('Verify it and sign the set');
  assert.ok(at > 0);
  const after = src.slice(at, at + 900);
  assert.match(after, /data-notary-paste-hint/);
  assert.match(after, /Needs \{\[\.\.\.missing, \.\.\.\(notaryPaste\.trim\(\) \? \[\] : \["the notary's JWT pasted above"\]\)\]\.join\(', '\)\}/);
  // Its look follows its state, like the notary button above it.
  assert.match(src.slice(at - 700, at), /opacity: \(isSigning \|\| missing\.length > 0 \|\| !notaryPaste\.trim\(\)\) \? 0\.55 : 1/);
});
