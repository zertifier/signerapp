// The gaiax slice's Clearing House list (Danube v3 dispatchers and GXDCH v2 engines) and its default
// selection, at runtime through the f1 hook runner. Nothing is sent anywhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('./fixtures/f1/slice-loader.mjs', import.meta.url);

const memoryStorage = () => {
  const data = new Map();
  return {
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    clear: () => data.clear()
  };
};
globalThis.localStorage = memoryStorage();
globalThis.sessionStorage = memoryStorage();
globalThis.window ??= globalThis;

const { renderHook } = await import('./fixtures/f1/fake-react.mjs');
const { useGaiaxSlice, DEFAULT_CLEARING_HOUSE_ID } = await import('../src/context/slices/gaiax.js');

test('gaiax slice: the Danube v3 Circular dispatcher is selected by default; the user can pick another', () => {
  assert.equal(DEFAULT_CLEARING_HOUSE_ID, 'dsp-circular-v3');
  const hook = renderHook(() => useGaiaxSlice({ session: {}, vault: null }));
  assert.equal(hook.current.selectedCH, 'dsp-circular-v3');
  hook.current.setSelectedCH('ch-deltadao-v2');
  assert.equal(hook.current.selectedCH, 'ch-deltadao-v2');
});

test('gaiax slice: each Clearing House says its release honestly, and what it issues', () => {
  const hook = renderHook(() => useGaiaxSlice({ session: {}, vault: null }));
  const ch = Object.fromEntries(hook.current.clearingHouses.map(c => [c.id, c]));
  assert.equal(ch['dsp-circular-v3'].apiVersion, 'Danube v3 · Compliance Dispatcher');
  assert.equal(ch['dsp-ade-v3'].apiVersion, 'Danube v3 · Compliance Dispatcher');
  for (const id of ['ch-deltadao-v2', 'ch-tsystems-v2', 'ch-cispe-v2']) {
    assert.equal(ch[id].apiVersion, 'GXDCH v2 (Loire)', id);
    assert.equal(ch[id].release, 'loire-v2', id);
  }
  assert.match(ch['dsp-circular-v3'].credentialType, /^gx:ParticipantComplianceCredential \(engine 2\.16\.0\)$/);
  assert.match(ch['ch-deltadao-v2'].credentialType, /^gx:LabelCredential \(engine 2\.15\.0\)$/);
  // Nothing observed for the other v2 engines: no Danube-format prediction under a GXDCH v2 badge.
  assert.equal(ch['ch-tsystems-v2'].credentialType, 'not observed (unverified, 2026-12-15)');
  assert.equal(ch['ch-cispe-v2'].credentialType, 'not observed (unverified, 2026-12-15)');
  assert.doesNotMatch(ch['ch-tsystems-v2'].credentialType + ch['ch-cispe-v2'].credentialType, /ParticipantComplianceCredential/);
  assert.equal(ch['dsp-ade-v3'].credentialType, "the forwarded engine's credential (not tried yet)");
  assert.ok(hook.current.notaries.every(n => n.apiVersion === 'Notary v2'));
});
