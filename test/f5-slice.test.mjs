// F5: the persistence slice run for real (login, restore, saves, wallet switch, logout, forget,
// pagehide, unmount) with N-S3 checked at run time: every signing primitive the app can reach is
// spied on, and a restore must make zero calls to any of them (§8.2 N-S3).
//
// No React renderer is installed (and SSR runs no effects), so the slice runs on a minimal hook
// runner: module hooks give src/context/slices/persistence.js a stand-in 'react' (useState,
// useEffect, useRef, useMemo, useCallback with React's ordering: render, then effects in order,
// cleanup before re-run, re-render while state changed) and a stub resolveDidDocument. The same
// hooks give src/ copies of @noble/curves p256/p384 whose sign() is counted (the real ones are
// frozen). Every key is throwaway; nothing is sent anywhere.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import forge from 'node-forge';
import { SigningKey } from 'ethers/crypto';

// --- Spies on every signing primitive (installed before any src/ module loads) ---

const signCalls = [];
const hit = (what) => signCalls.push(what);
globalThis.__f5Spy = { hit };

const SRC = new URL('../src/', import.meta.url).href;
const dataModule = (code) => `data:text/javascript,${encodeURIComponent(code)}`;
const curveModule = (name) => {
  const real = import.meta.resolve(`@noble/curves/${name}`);
  return dataModule(`import { ${name} as real } from ${JSON.stringify(real)};
export * from ${JSON.stringify(real)};
export const ${name} = { ...real, sign: (...args) => { globalThis.__f5Spy.hit('${name}.sign'); return real.sign(...args); } };`);
};
const CURVES = { '@noble/curves/p256': curveModule('p256'), '@noble/curves/p384': curveModule('p384') };
const FAKE_REACT = dataModule(`const H = () => globalThis.__f5Hooks;
export const useState = (init) => H().useState(init);
export const useEffect = (fn, deps) => H().useEffect(fn, deps);
export const useRef = (init) => H().useRef(init);
export const useMemo = (fn, deps) => H().useMemo(fn, deps);
export const useCallback = (fn, deps) => H().useCallback(fn, deps);
export default { useState, useEffect, useRef, useMemo, useCallback };`);
const API_STUB = dataModule('export const resolveDidDocument = (did) => globalThis.__f5Api.resolveDidDocument(did);');

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL || '';
    if (parent.startsWith(SRC)) {
      if (CURVES[specifier]) return { url: CURVES[specifier], shortCircuit: true };
      if (parent.endsWith('/context/slices/persistence.js')) {
        if (specifier === 'react') return { url: FAKE_REACT, shortCircuit: true };
        if (specifier === '../../services/api') return { url: API_STUB, shortCircuit: true };
        if (specifier === '../../persistence/publicStore') return nextResolve(`${specifier}.js`, context);
      }
    }
    return nextResolve(specifier, context);
  }
});

const subtle = globalThis.crypto.subtle;
const realSubtle = { sign: subtle.sign.bind(subtle), importKey: subtle.importKey.bind(subtle) };
Object.defineProperty(subtle, 'sign', { configurable: true, value: (...args) => { hit('subtle.sign'); return realSubtle.sign(...args); } });
Object.defineProperty(subtle, 'importKey', {
  configurable: true,
  value: (format, keyData, ...rest) => {
    if (format === 'pkcs8' || (format === 'jwk' && keyData?.d !== undefined)) hit('subtle.importKey(private)');
    return realSubtle.importKey(format, keyData, ...rest);
  }
});
const realForge = { fromPem: forge.pki.privateKeyFromPem, fromAsn1: forge.pki.privateKeyFromAsn1 };
forge.pki.privateKeyFromPem = (...args) => { hit('forge.privateKeyFromPem'); return realForge.fromPem(...args); };
forge.pki.privateKeyFromAsn1 = (...args) => { hit('forge.privateKeyFromAsn1'); return realForge.fromAsn1(...args); };
const realSigningKeySign = SigningKey.prototype.sign;
SigningKey.prototype.sign = function sign(...args) { hit('SigningKey.sign'); return realSigningKeySign.apply(this, args); };

after(() => {
  delete subtle.sign;
  delete subtle.importKey;
  forge.pki.privateKeyFromPem = realForge.fromPem;
  forge.pki.privateKeyFromAsn1 = realForge.fromAsn1;
  SigningKey.prototype.sign = realSigningKeySign;
  hooks.deregister();
});

// --- Modules under test (loaded through the hooks) ---

const fx = await import('./f5-fixtures.mjs');
after(fx.cleanup);
const signedByFixtures = signCalls.splice(0);
const { usePersistenceSlice } = await import('../src/context/slices/persistence.js');
const { storageKey, parseBlob, snapshotFromState } = await import('../src/persistence/publicStore.js');

globalThis.__f5Api = { resolveDidDocument: fx.resolveDidDocument };
const hadWindow = 'window' in globalThis;
if (!hadWindow) globalThis.window = new EventTarget();
after(() => { if (!hadWindow) delete globalThis.window; });

// --- A minimal hook runner ---

function createRunner(render) {
  const slots = [];
  let index = 0;
  let value;
  let dirty = false;
  let pending = [];
  const changed = (prev, next) => !prev || !next || prev.length !== next.length || prev.some((v, k) => !Object.is(v, next[k]));
  const api = {
    useState(init) {
      const k = index++;
      if (!slots[k]) {
        const slot = { value: typeof init === 'function' ? init() : init };
        slot.set = (v) => {
          const next = typeof v === 'function' ? v(slot.value) : v;
          if (!Object.is(next, slot.value)) {
            slot.value = next;
            dirty = true;
          }
        };
        slots[k] = slot;
      }
      return [slots[k].value, slots[k].set];
    },
    useRef(init) {
      const k = index++;
      slots[k] ??= { current: init };
      return slots[k];
    },
    useMemo(fn, deps) {
      const k = index++;
      if (!slots[k] || changed(slots[k].deps, deps)) slots[k] = { value: fn(), deps };
      return slots[k].value;
    },
    useCallback(fn, deps) {
      return api.useMemo(() => fn, deps);
    },
    useEffect(fn, deps) {
      const k = index++;
      const slot = (slots[k] ??= { effect: true, ran: false, deps: null, cleanup: null });
      if (deps === undefined || !slot.ran || changed(slot.deps, deps)) {
        pending.push(() => {
          slot.cleanup?.();
          slot.ran = true;
          slot.deps = deps;
          const cleanup = fn();
          slot.cleanup = typeof cleanup === 'function' ? cleanup : null;
        });
      }
    }
  };
  const run = () => {
    let rounds = 0;
    do {
      if (++rounds > 50) throw new Error('render loop');
      dirty = false;
      index = 0;
      globalThis.__f5Hooks = api;
      value = render();
      const effects = pending;
      pending = [];
      effects.forEach(effect => effect());
    } while (dirty);
  };
  return {
    get current() { return value; },
    render: run,
    invalidate() { dirty = true; },
    async settle(until = () => true) {
      for (let n = 0; n < 5000; n++) {
        await new Promise(resolve => setImmediate(resolve));
        if (dirty) run();
        if (!dirty && until(value)) return value;
      }
      throw new Error('the slice did not settle');
    },
    unmount() {
      slots.forEach(slot => { if (slot?.effect) slot.cleanup?.(); });
    }
  };
}

// --- The environment: storage, the gaiax slice's public setters as spies, the session ---

const A = fx.wallet.address;
const B = '0x00000000000000000000000000000000000000b2';
const SIGNING_SETTERS = ['signCredential', 'signCredentialSet', 'generateCredentials', 'loadSigningKey', 'getCertificateSigner', 'submitToClearingHouse'];

function setup(initial = {}) {
  const log = [];
  const storage = fx.memoryStorage(initial);
  const setItem = storage.setItem;
  storage.setItem = (k, v) => { log.push(['setItem', k]); setItem(k, v); };
  const removeItem = storage.removeItem;
  storage.removeItem = (k) => { log.push(['removeItem', k]); removeItem(k); };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });

  const env = { session: { walletAddress: A }, extras: {} };
  let runner = null;
  const blank = () => ({ notaries: fx.notaries, clearingHouses: fx.clearingHouses, x509Cert: null, certDomain: '' });
  const spies = {
    clearCredentials: () => {
      log.push(['clearCredentials']);
      env.gaiax = { ...blank(), ...spies };
      runner?.invalidate();
    },
    handleCertUpload: (filename, pem, { domain } = {}) => {
      log.push(['handleCertUpload', filename, domain]);
      env.gaiax = { ...env.gaiax, x509Cert: { filename, content: pem, fingerprint: 'fp' }, certDomain: domain };
      runner?.invalidate();
    },
    restoreCredentialSet: (arg) => {
      log.push(['restoreCredentialSet', arg.domain]);
      env.gaiax = {
        ...env.gaiax,
        legalPersonVC: fx.vcOf(arg.jwts.legalPerson),
        issuerTermsVC: fx.vcOf(arg.jwts.termsAndConditions),
        notaryVC: fx.vcOf(arg.jwts.legalRegistrationNumber),
        presentationVP: fx.vcOf(arg.jwts.verifiablePresentation),
        complianceVC: arg.compliance ? fx.vcOf(arg.compliance) : null,
        credentialSetInfo: { validity: arg.validity }
      };
      runner?.invalidate();
    }
  };
  for (const name of SIGNING_SETTERS) spies[name] = () => { log.push([name]); throw new Error(`${name} must not be called`); };
  env.gaiax = { ...blank(), ...spies };
  runner = createRunner(() => usePersistenceSlice({ session: env.session, gaiax: env.gaiax, extras: env.extras }));
  const set = (change) => {
    Object.assign(env, change(env));
    runner.render();
  };
  const stored = (address) => {
    const text = storage.getItem(storageKey(address));
    return text ? parseBlob(text) : null;
  };
  const ready = () => runner.settle(v => !v.restoring && v.restoredAt !== null);
  return { log, storage, env, runner, set, stored, ready, names: () => log.map(entry => entry[0]) };
}

const fullBlob = () => fx.storedText(snapshotFromState({ gaiax: fx.gaiaxSigned, web3: { legalPerson: fx.web3Lp }, sections: fx.sections }));
const withTimers = (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  return (ms) => t.mock.timers.tick(ms);
};

test('the spies see the signing path: signing the fixtures went through them', () => {
  assert.ok(signedByFixtures.includes('p256.sign'), 'signCredentialSet (certificate key) was observed');
  assert.ok(signedByFixtures.includes('SigningKey.sign'), 'the wallet signature of the web3 variant was observed');
});

test('N-S3 at run time: login restores and re-verifies with zero signing calls, through the gaiax setters only', async (t) => {
  const tick = withTimers(t);
  const { runner, log, names, stored, ready } = setup({ [storageKey(A)]: fullBlob() });
  fx.counters.lookups = 0;
  signCalls.length = 0;

  runner.render();
  assert.equal(runner.current.restoring, true, 'the loader shows from the first frame');
  await ready();
  assert.deepEqual(signCalls, [], 'no signing primitive was called while restoring');
  assert.ok(fx.counters.lookups > 0, 'the notary and the Clearing House were resolved: the restore really verified');
  assert.deepEqual(names(), ['handleCertUpload', 'restoreCredentialSet']);
  assert.deepEqual(log[0], ['handleCertUpload', 'zertifier.pem', 'zertifier.com']);
  assert.deepEqual(log[1], ['restoreCredentialSet', 'zertifier.com']);
  const p = runner.current;
  assert.deepEqual(p.dropped, []);
  assert.equal(p.notice, null);
  assert.deepEqual(p.restored.so.signed['weather-api'], { vc: fx.soVc, vp: fx.soVp, compliance: fx.soCompliance });
  assert.deepEqual(p.restored.adhesion, fx.sections.adhesion);
  assert.deepEqual(p.restored.web3.legalPerson, fx.web3Lp);

  // The first write after the restore holds what was restored (debounced 1 s), still without signing.
  tick(1000);
  const blob = stored(A);
  assert.equal(blob.jwts.vp, fx.set.verifiablePresentation.jwt);
  assert.equal(blob.compliance, fx.compliance);
  assert.deepEqual(blob.web3.legalPerson, fx.web3Lp);
  assert.deepEqual(blob.so.signed['weather-api'], { vc: fx.soVc, vp: fx.soVp, compliance: fx.soCompliance });
  assert.deepEqual(signCalls, []);
  runner.unmount();
});

test("wallet switch: the previous wallet's pending write goes first, under its own key; the next wallet starts empty", async (t) => {
  const tick = withTimers(t);
  const { runner, log, set, stored, ready, names } = setup({ [storageKey(A)]: fullBlob() });
  runner.render();
  await ready();
  tick(1000);

  // A change for A, not written yet; P3b still holds A's variant when the wallet changes.
  set(({ gaiax }) => ({ gaiax: { ...gaiax, credentialValidityMonths: 6 }, extras: { web3Variants: { legalPerson: fx.web3Lp } } }));
  log.length = 0;
  set(() => ({ session: { walletAddress: B } }));
  assert.deepEqual(log.slice(0, 2), [['setItem', storageKey(A)], ['clearCredentials']], "A's write happens before A's state is cleared");
  assert.equal(stored(A).validity.months, 6);
  assert.equal(runner.current.restoring, true);
  await ready();
  assert.equal(names().includes('handleCertUpload'), false, 'B has nothing saved');
  assert.equal(runner.current.restored.so.drafts.length, 0);

  tick(1000);
  const b = stored(B);
  assert.equal(b.cert, null);
  assert.deepEqual(b.jwts, { lp: null, tc: null, lrn: null, vp: null });
  assert.deepEqual(b.web3, {}, "A's web3 variant is not written under B's key");
  assert.deepEqual(b.so, { drafts: [], signed: {} });
  assert.equal(stored(A).jwts.vp, fx.set.verifiablePresentation.jwt, "A's data is untouched");
  runner.unmount();
});

test('logout keeps the data (flushed); pagehide and unmount flush; forget stops saving until the next login', async (t) => {
  const tick = withTimers(t);
  const { runner, set, stored, ready, names, storage } = setup({ [storageKey(A)]: fullBlob() });
  runner.render();
  await ready();
  tick(1000);
  const months = (m) => set(({ gaiax }) => ({ gaiax: { ...gaiax, credentialValidityMonths: m } }));

  // pagehide writes the pending change at once.
  months(6);
  assert.notEqual(stored(A).validity?.months, 6, 'debounced');
  window.dispatchEvent(new Event('pagehide'));
  assert.equal(stored(A).validity.months, 6);

  // Logout: the pending write is flushed, the data stays, the tab's state is cleared.
  months(12);
  set(() => ({ session: { walletAddress: null } }));
  assert.equal(stored(A).validity.months, 12);
  assert.equal(stored(A).jwts.vp, fx.set.verifiablePresentation.jwt);
  assert.ok(names().includes('clearCredentials'));
  assert.equal(runner.current.restoring, false);
  await runner.settle();

  // Log in again, then forget this browser's data: removed, and nothing is written afterwards.
  set(() => ({ session: { walletAddress: A } }));
  await ready();
  assert.equal(runner.current.restored.so.signed['weather-api'].vc, fx.soVc, 'restored again after logout');
  await runner.current.forgetBrowserData();
  await runner.settle();
  assert.equal(storage.getItem(storageKey(A)), null);
  assert.equal(runner.current.restored, null);
  months(3);
  tick(1000);
  window.dispatchEvent(new Event('pagehide'));
  assert.equal(storage.getItem(storageKey(A)), null, 'no write after forget');

  // The next login saves again; unmounting flushes a pending write.
  set(() => ({ session: { walletAddress: null } }));
  await runner.settle();
  set(() => ({ session: { walletAddress: A } }));
  await ready();
  months(6);
  assert.equal(storage.getItem(storageKey(A)), null, 'debounced');
  runner.unmount();
  assert.equal(stored(A).validity.months, 6, 'unmount flushed the pending write');
});

test('a draft holding private material is left out with a notice; the rest is saved', async (t) => {
  const tick = withTimers(t);
  const { runner, stored, ready } = setup({ [storageKey(A)]: fullBlob() });
  runner.render();
  await ready();
  runner.current.saveSection('so', { drafts: [{ slug: 'ftp', ftp: { host: 'ftp.example', password: 'hunter2' } }, { slug: 'ok' }], signed: {} });
  runner.render();
  tick(1000);
  runner.render();
  const blob = stored(A);
  assert.deepEqual(blob.so.drafts, [{ slug: 'ok' }]);
  assert.equal(blob.jwts.vp, fx.set.verifiablePresentation.jwt, 'the certificate and the set are still saved');
  assert.match(runner.current.notice, /Not saved: Service Offering draft 1 .*password: a field named like a secret/);
  assert.doesNotMatch(runner.current.notice, /hunter2/);
  runner.unmount();
});
