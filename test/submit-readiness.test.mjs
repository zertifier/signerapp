// The submit button's readiness (src/components/credentials/submitReadiness.js): every state, the
// pre-flight of an older presentation or another DID never making it ready, the automatic
// pre-flight's key; and the extras slice's runPreflight naming the presentation it checked, reusing
// only a result of that presentation, and sharing one run between overlapping calls.
// Throwaway values only; the slice's fetches go to a stub that refuses them (nothing leaves).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

import {
  SUBMIT_LABEL, autoPreflightDue, autoPreflightKey, isPublishedSet, publishedAutoKey, preflightIsForSet, preflightVerdict, publishCompleted, setKeyOf, submitReadiness
} from '../src/components/credentials/submitReadiness.js';
import { credentialSetLocation } from '../src/services/credentialSet.js';

register('./fixtures/f1/slice-loader.mjs', import.meta.url);

const DID = 'did:web:acme.example:.well-known:danube:acme:main';
const location = credentialSetLocation('acme.example', 'main');
const legacy = { ...location, legacy: true };
const VP1 = 'eyJhbGciOiJFUzI1NiJ9.eyJ2cCI6MX0.sig1';
const VP2 = 'eyJhbGciOiJFUzI1NiJ9.eyJ2cCI6Mn0.sig2';
const CH = { id: 'ch', name: 'Clearing House' };

const checksWith = ({ published = 'ok', sameVp = 'ok', others = 'fail' } = {}) => [
  { id: 'published', name: 'Published set resolves and verifies', status: published, detail: published === 'ok' ? 'verify' : 'verifiablePresentation.jwt: HTTP 404' },
  { id: 'same-vp', name: 'Published presentation is the one shown here', status: sameVp, detail: sameVp === 'fail' ? 'The published verifiablePresentation.jwt differs: publish the files of the set shown here first.' : 'Byte for byte.' },
  { id: 'ev-ssl', name: 'EV-SSL certificate', status: others },
  { id: 'vat', name: 'VAT number (VIES)', status: others },
  { id: 'trust-anchor', name: 'Certificate chain in a Gaia-X Trust Anchor registry', status: 'error' },
  { id: 'bf-did', name: 'DID resolves (Basic Functions)', status: others },
  { id: 'clearing-house', name: 'Clearing House', status: 'skipped' }
];
const pre = (opts = {}, { did = DID, vpJwt = VP1 } = {}) => ({ checks: checksWith(opts), ranAt: '2026-12-15T10:00:00Z', did, vpJwt });
const base = { location, clearingHouse: CH, did: DID, vpJwt: VP1 };

test('readiness: submitting comes first, with the existing label and a spinner', () => {
  const r = submitReadiness({ ...base, isSubmitting: true, isPublishing: true, isCheckingPreflight: true, preflight: pre() });
  assert.deepEqual([r.state, r.clickable, r.busy, r.label], ['submitting', false, true, 'Connecting to Clearing House...']);
});

test('readiness: unavailable without a set folder, for the legacy set, without a Clearing House, or with no set shown', () => {
  for (const [args, re] of [
    [{ ...base, location: null, did: null }, /Load your certificate first/],
    [{ ...base, location: legacy }, /legacy set/],
    [{ ...base, clearingHouse: null }, /Select a Clearing House/],
    [{ ...base, vpJwt: null }, /Sign the credential set or load the published set first.*run the pre-flight checks/]
  ]) {
    const r = submitReadiness(args);
    assert.equal(r.state, 'unavailable');
    assert.equal(r.clickable, false);
    assert.equal(r.busy, false);
    assert.equal(r.label, SUBMIT_LABEL);
    assert.match(r.reason, re);
  }
  // A legacy set stays unavailable even with a passing pre-flight or a publish running.
  assert.equal(submitReadiness({ ...base, location: legacy, preflight: pre(), isPublishing: true }).state, 'unavailable');
});

test('readiness: publishing and checking show a spinner and are not clickable', () => {
  const publishing = submitReadiness({ ...base, isPublishing: true, isCheckingPreflight: true, published: true, preflight: pre() });
  assert.deepEqual([publishing.state, publishing.clickable, publishing.busy, publishing.label], ['publishing', false, true, 'Publishing the set…']);
  assert.match(publishing.reason, /https:\/\/acme\.example\/\.well-known\/danube\/acme\/main\//);
  const checking = submitReadiness({ ...base, isCheckingPreflight: true, published: true, preflight: pre() });
  assert.deepEqual([checking.state, checking.clickable, checking.busy, checking.label], ['checking', false, true, 'Running the pre-flight checks…']);
});

test('readiness: a signed set that is not published asks to publish it, or to run the pre-flight checks', () => {
  const r = submitReadiness(base);
  assert.equal(r.state, 'not-published');
  assert.equal(r.clickable, false);
  assert.match(r.reason, /^Publish the set at https:\/\/acme\.example\/\.well-known\/danube\/acme\/main\/ first\. If you published it yourself \(ZIP or FTP\), run the pre-flight checks to continue\.$/);
});

test('readiness: ready when marked published, or when the pre-flight of this set found it', () => {
  assert.equal(submitReadiness({ ...base, published: true }).state, 'ready');
  const r = submitReadiness({ ...base, preflight: pre() });
  assert.deepEqual([r.state, r.clickable, r.busy, r.reason], ['ready', true, false, null]);
  // Published by hand, nothing shown here: a passing pre-flight (same-vp skipped) makes it ready.
  const noVp = { checks: checksWith({ sameVp: 'skipped' }), ranAt: 'x', did: DID, vpJwt: null };
  assert.equal(submitReadiness({ ...base, vpJwt: null, preflight: noVp }).state, 'ready');
});

test('readiness: the other pre-flight lines (EV-SSL, VIES, registries, Basic Functions) never block', () => {
  assert.equal(submitReadiness({ ...base, preflight: pre({ others: 'fail' }) }).state, 'ready');
  assert.equal(submitReadiness({ ...base, preflight: pre({ others: 'error' }) }).state, 'ready');
});

test('readiness: blocked when the published set does not verify or its presentation differs, even if marked published', () => {
  const missing = submitReadiness({ ...base, published: true, preflight: pre({ published: 'fail', sameVp: 'skipped' }) });
  assert.equal(missing.state, 'blocked');
  assert.equal(missing.clickable, false);
  assert.match(missing.reason, /^Published set resolves and verifies: verifiablePresentation\.jwt: HTTP 404\. Fix it, then run the pre-flight checks again\.$/);
  const differs = submitReadiness({ ...base, preflight: pre({ sameVp: 'fail' }) });
  assert.equal(differs.state, 'blocked');
  assert.match(differs.reason, /Published presentation is the one shown here: The published verifiablePresentation\.jwt differs/);
  // Re-running the pre-flight (now passing) makes it ready again.
  assert.equal(submitReadiness({ ...base, published: true, preflight: pre() }).state, 'ready');
});

test('readiness: a pre-flight of an older presentation or another DID is ignored', () => {
  // Passing, but for the presentation signed before: the set signed again is not published yet.
  const older = pre({}, { vpJwt: VP2 });
  assert.equal(preflightIsForSet(older, { did: DID, vpJwt: VP1 }), false);
  assert.equal(submitReadiness({ ...base, preflight: older }).state, 'not-published');
  // Failing, but for the older presentation: it does not block the published new one.
  assert.equal(submitReadiness({ ...base, published: true, preflight: pre({ published: 'fail' }, { vpJwt: VP2 }) }).state, 'ready');
  // Another DID (another folder or domain).
  const otherDid = pre({}, { did: 'did:web:acme.example:.well-known:danube:acme:7' });
  assert.equal(submitReadiness({ ...base, preflight: otherDid }).state, 'not-published');
  // A result without the presentation it checked (vpJwt missing) is not taken for any set.
  const unnamed = { checks: checksWith(), ranAt: 'x', did: DID };
  assert.equal(preflightIsForSet(unnamed, { did: DID, vpJwt: VP1 }), false);
  assert.equal(preflightIsForSet(unnamed, { did: DID, vpJwt: null }), false);
  assert.equal(preflightIsForSet(null, { did: DID }), false);
});

test('preflightVerdict: only the published-set lines decide', () => {
  assert.equal(preflightVerdict(pre()).verdict, 'passed');
  assert.equal(preflightVerdict(pre({ published: 'fail' })).verdict, 'blocked');
  assert.equal(preflightVerdict(pre({ published: 'error' })).verdict, 'blocked');
  assert.equal(preflightVerdict(pre({ sameVp: 'fail' })).check.id, 'same-vp');
  assert.equal(preflightVerdict({ checks: [{ id: 'vat', status: 'fail' }] }).verdict, null);
  assert.equal(preflightVerdict(null).verdict, null);
});

test('isPublishedSet: this DID, not legacy, and the published presentation is the one shown', () => {
  const info = { did: DID, published: true, publishedJwts: { verifiablePresentation: VP1 } };
  assert.equal(isPublishedSet(info, { did: DID, vpJwt: VP1 }), true);
  assert.equal(isPublishedSet(info, { did: DID, vpJwt: VP2 }), false, 'signed again after it was published');
  assert.equal(isPublishedSet(info, { did: 'did:web:other.example', vpJwt: VP1 }), false);
  assert.equal(isPublishedSet({ ...info, legacy: true }, { did: DID, vpJwt: VP1 }), false);
  assert.equal(isPublishedSet({ did: DID, restored: true }, { did: DID, vpJwt: VP1 }), false, 'a restored set is not known to be published');
  assert.equal(isPublishedSet({ did: DID, published: true }, { did: DID, vpJwt: VP1 }), true);
  assert.equal(isPublishedSet(null, { did: DID }), false);
});

test('publishCompleted: every file read back and the published set verified', () => {
  const ok = { host: 'acme.example', checks: [{ ok: true }, { ok: true }], set: { jwts: {} } };
  assert.equal(publishCompleted(ok), true);
  assert.equal(publishCompleted({ ...ok, set: null }), false, 'not the whole set, or it did not verify');
  assert.equal(publishCompleted({ ...ok, checks: [{ ok: true }, { ok: false }] }), false);
  assert.equal(publishCompleted({ ...ok, checks: [] }), false, 'nothing was saved');
  assert.equal(publishCompleted(undefined), false);
});

test('autoPreflightKey: once per published set and presentation, once more per in-app publish of that set', () => {
  assert.equal(autoPreflightKey({ did: DID, vpJwt: VP1, location, published: false }), null, 'never for an unpublished set');
  assert.equal(autoPreflightKey({ did: DID, vpJwt: VP1, location: legacy, published: true }), null, 'never for the legacy set');
  assert.equal(autoPreflightKey({ did: null, location: null, published: true }), null);
  const published = autoPreflightKey({ did: DID, vpJwt: VP1, location, published: true });
  assert.equal(published, autoPreflightKey({ did: DID, vpJwt: VP1, location, published: true }), 'stable between renders');
  assert.notEqual(published, autoPreflightKey({ did: DID, vpJwt: VP2, location, published: true }), 'signing again is another key');
  const request = { setKey: setKeyOf(DID, VP1), n: 1 };
  const afterPublish = autoPreflightKey({ did: DID, vpJwt: VP1, location, published: true, request });
  assert.notEqual(afterPublish, published, 'a publish of an already published set runs it again');
  assert.equal(autoPreflightKey({ did: DID, vpJwt: VP1, location, published: false, request }), afterPublish, 'a publish that put the set online, even unmarked');
  assert.notEqual(autoPreflightKey({ did: DID, vpJwt: VP1, location, published: true, request: { ...request, n: 2 } }), afterPublish);
  // A request made for the presentation signed before is not this set's.
  assert.equal(autoPreflightKey({ did: DID, vpJwt: VP2, location, published: false, request }), null);
});

test('readiness: an automatic pre-flight that is due but not started shows the checking spinner, not ready or blocked', () => {
  // The set was just marked published (loaded from its URL or read back after an in-app publish):
  // the effect starts the run after this render, so the button never shows 'ready' meanwhile.
  const due = submitReadiness({ ...base, published: true, autoPreflightDue: true });
  assert.deepEqual([due.state, due.clickable, due.busy, due.label], ['checking', false, true, 'Running the pre-flight checks…']);
  // Nor a stale 'blocked' from a pre-flight run before the set was online.
  assert.equal(submitReadiness({ ...base, published: true, autoPreflightDue: true, preflight: pre({ published: 'fail' }) }).state, 'checking');
  // A publish or a submission running still comes first.
  assert.equal(submitReadiness({ ...base, autoPreflightDue: true, isPublishing: true }).state, 'publishing');
  assert.equal(submitReadiness({ ...base, autoPreflightDue: true, isSubmitting: true }).state, 'submitting');
  // Unavailable stays unavailable (no set folder, the legacy set).
  assert.equal(submitReadiness({ ...base, location: legacy, autoPreflightDue: true }).state, 'unavailable');
});

test('autoPreflightDue: once per key for the app session; a passing pre-flight of the published set is not run again', () => {
  const ran = new Set();
  const published = autoPreflightKey({ did: DID, vpJwt: VP1, location, published: true });
  assert.equal(publishedAutoKey({ did: DID, vpJwt: VP1, location }), published);
  assert.equal(autoPreflightDue({ autoKey: null, ran }), false, 'nothing to run (unpublished set)');
  assert.equal(autoPreflightDue({ autoKey: published, ran, did: DID, vpJwt: VP1 }), true);
  // Coming back to the page (the view mounted again): the slice still knows the key ran.
  ran.add(published);
  assert.equal(autoPreflightDue({ autoKey: published, ran, did: DID, vpJwt: VP1 }), false);
  // Not run yet, but a pre-flight of this very set and presentation already passed: not again.
  const fresh = new Set();
  assert.equal(autoPreflightDue({ autoKey: published, ran: fresh, preflight: pre(), did: DID, vpJwt: VP1 }), false);
  // One that failed (run before the set was online), or one of the presentation signed before, or
  // another DID: it runs.
  assert.equal(autoPreflightDue({ autoKey: published, ran: fresh, preflight: pre({ published: 'fail' }), did: DID, vpJwt: VP1 }), true);
  assert.equal(autoPreflightDue({ autoKey: published, ran: fresh, preflight: pre({}, { vpJwt: VP2 }), did: DID, vpJwt: VP1 }), true);
  assert.equal(autoPreflightDue({ autoKey: published, ran: fresh, preflight: pre({}, { did: 'did:web:other.example' }), did: DID, vpJwt: VP1 }), true);
  // An in-app publish request runs it even after a passing pre-flight (the files were just replaced).
  const request = autoPreflightKey({ did: DID, vpJwt: VP1, location, published: true, request: { setKey: setKeyOf(DID, VP1), n: 7 } });
  assert.equal(autoPreflightDue({ autoKey: request, ran: fresh, preflight: pre(), did: DID, vpJwt: VP1 }), true);
  fresh.add(request);
  assert.equal(autoPreflightDue({ autoKey: request, ran: fresh, preflight: pre(), did: DID, vpJwt: VP1 }), false);
});

// ---------------------------------------------------------------- the slice's runPreflight

test('runPreflight: names the DID and presentation it checked, reuses only that presentation, shares overlapping runs', async () => {
  const realFetch = globalThis.fetch;
  let fetches = 0;
  globalThis.fetch = async () => { fetches++; throw new Error('offline (test stub)'); };
  try {
    const { renderHook } = await import('./fixtures/f1/fake-react.mjs');
    const extras = await import('../src/context/slices/gaiaxExtras.js');
    let gaiax = { didWeb: DID, lrnType: 'leiCode', presentationVP: { _jwt: { jwt: VP1 } } };
    const hook = renderHook(() => extras.useGaiaxExtrasSlice({ gaiax, session: {} }));
    assert.equal(hook.current.preflight, null, 'nothing runs on mount');
    // The automatic runs' keys outlive the view: one object for the slice's lifetime.
    const runs = hook.current.autoPreflightRuns;
    runs.add('k1');
    hook.rerender();
    assert.equal(hook.current.autoPreflightRuns, runs);
    assert.equal(hook.current.autoPreflightRuns.has('k1'), true);
    assert.equal(hook.current.autoPreflightRuns.has('k2'), false);

    // The ended submission (it unlocks "Signed Gaia-X Credentials") outlives the view too, and is
    // dropped with the set.
    assert.equal(hook.current.submissionEnded, null);
    gaiax = { ...gaiax, isCredentialsSigned: true };
    hook.rerender();
    hook.current.recordSubmissionEnded({ did: DID, vpJwt: VP1 });
    hook.rerender();
    assert.deepEqual(hook.current.submissionEnded, { did: DID, vpJwt: VP1 });
    gaiax = { ...gaiax, isCredentialsSigned: false };
    hook.rerender();
    assert.equal(hook.current.submissionEnded, null, 'cleared with the set');
    gaiax = { ...gaiax, isCredentialsSigned: undefined };
    hook.rerender();

    const first = hook.current.runPreflight();
    const second = hook.current.runPreflight();
    assert.equal(first, second, 'a second call while the first runs gets the same run');
    assert.equal(hook.current.isRunningPreflight, true);
    const result = await first;
    assert.equal(result.did, DID);
    assert.equal(result.vpJwt, VP1);
    assert.equal(result.checks.find(c => c.id === 'published').status, 'fail', 'offline: the published set is not found');
    assert.equal(hook.current.preflight, result);
    assert.equal(hook.current.isRunningPreflight, false);

    const used = fetches;
    assert.equal(await hook.current.runPreflight({ reuseRecent: true }), result, 'a submission reuses it');
    assert.equal(fetches, used, 'without asking again');

    // Signed again in the same folder: the earlier result is not reused for the new presentation.
    gaiax = { ...gaiax, presentationVP: { _jwt: { jwt: VP2 } } };
    hook.rerender();
    const again = await hook.current.runPreflight({ reuseRecent: true });
    assert.notEqual(again, result);
    assert.equal(again.vpJwt, VP2);
    assert.ok(fetches > used);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('recentPreflight: with vpJwt, only a result of that presentation', async () => {
  const extras = await import('../src/context/slices/gaiaxExtras.js');
  const now = Date.parse('2026-12-15T10:02:00Z');
  const p = pre();
  assert.equal(extras.recentPreflight(p, DID, { now, vpJwt: VP1 }), p);
  assert.equal(extras.recentPreflight(p, DID, { now, vpJwt: VP2 }), null);
  assert.equal(extras.recentPreflight(p, DID, { now, vpJwt: null }), null);
  assert.equal(extras.recentPreflight(p, DID, { now }), p, 'without vpJwt: as before');
});
