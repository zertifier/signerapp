// The Credentials page's progress (src/components/credentials/credentialsStage.js): which cards are
// unlocked at each step, how a loaded, restored or legacy set counts, what counts as a finished
// submission, and when the Clearing House card carries its own publish row. Pure: nothing is fetched.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { STAGES, credentialsStage, showsPublishRow, stageReached, submissionEndedFor } from '../src/components/credentials/credentialsStage.js';

const DID = 'did:web:acme.example:.well-known:danube:acme:main';
const VP1 = 'eyJhbGciOiJFUzI1NiJ9.eyJ2cCI6MX0.sig1';
const VP2 = 'eyJhbGciOiJFUzI1NiJ9.eyJ2cCI6Mn0.sig2';

/** The cards a stage shows, by title. */
const cardsOf = (stage) => [
  stageReached(stage, 'notary') && 'Gaia-X Registration Notary Service',
  stageReached(stage, 'clearingHouse') && 'Select Gaia-X Clearing House',
  stageReached(stage, 'credentials') && 'Signed Gaia-X Credentials'
].filter(Boolean);

test('the stages in order; stageReached compares them and refuses an unknown one', () => {
  assert.deepEqual(STAGES, ['terms', 'notary', 'clearingHouse', 'credentials']);
  assert.equal(stageReached('credentials', 'notary'), true);
  assert.equal(stageReached('notary', 'notary'), true);
  assert.equal(stageReached('notary', 'clearingHouse'), false);
  assert.equal(stageReached('terms', 'notary'), false);
  assert.equal(stageReached('credentials', 'nope'), false);
});

test('nothing below the Terms box until the terms are accepted', () => {
  assert.equal(credentialsStage({}), 'terms');
  assert.deepEqual(cardsOf(credentialsStage({ termsAccepted: false })), []);
});

test('terms accepted: the notary card only', () => {
  const stage = credentialsStage({ termsAccepted: true });
  assert.equal(stage, 'notary');
  assert.deepEqual(cardsOf(stage), ['Gaia-X Registration Notary Service']);
  // A finished submission or a compliance credential without a set shown unlocks nothing more.
  assert.equal(credentialsStage({ termsAccepted: true, submissionFinished: true, complianceShown: true }), 'notary');
});

test('a set signed here (notary or pasted notary credential): the Clearing House card unlocks', () => {
  const stage = credentialsStage({ termsAccepted: true, setShown: true });
  assert.equal(stage, 'clearingHouse');
  assert.deepEqual(cardsOf(stage), ['Gaia-X Registration Notary Service', 'Select Gaia-X Clearing House']);
});

test('a submission that ended, whatever its outcome (a 504 included): "Signed Gaia-X Credentials" unlocks', () => {
  const stage = credentialsStage({ termsAccepted: true, setShown: true, submissionFinished: true });
  assert.equal(stage, 'credentials');
  assert.deepEqual(cardsOf(stage), ['Gaia-X Registration Notary Service', 'Select Gaia-X Clearing House', 'Signed Gaia-X Credentials']);
});

test('a set loaded from its URL or restored from this browser counts as past the terms (they are in it)', () => {
  // Without compliance.jwt: up to the Clearing House card, the box unticked.
  assert.equal(credentialsStage({ termsAccepted: false, setShown: true }), 'clearingHouse');
  // With compliance.jwt (e.g. main or 10): everything.
  assert.equal(credentialsStage({ termsAccepted: false, setShown: true, complianceShown: true }), 'credentials');
});

test('the legacy set (shown and verified only, never submitted) shows its credentials at once', () => {
  assert.equal(credentialsStage({ setShown: true, legacy: true }), 'credentials');
});

test('submissionEndedFor: the set of the ended submission only; a set signed again starts over', () => {
  assert.equal(submissionEndedFor(null, { did: DID, vpJwt: VP1 }), false);
  assert.equal(submissionEndedFor({ did: DID, vpJwt: VP1 }, { did: DID, vpJwt: VP1 }), true);
  assert.equal(submissionEndedFor({ did: DID, vpJwt: VP1 }, { did: DID, vpJwt: VP2 }), false, 'signed again');
  assert.equal(submissionEndedFor({ did: DID, vpJwt: VP1 }, { did: `${DID}x`, vpJwt: VP1 }), false, 'another folder');
  assert.equal(submissionEndedFor({ did: DID, vpJwt: null }, { did: DID, vpJwt: VP2 }), true, 'presentation unknown: the DID decides');
  assert.equal(submissionEndedFor({ did: DID, vpJwt: VP1 }, { did: null, vpJwt: VP1 }), false);
});

test('the publish row in the Clearing House card: only while the toolbar is locked and the set is not (verifiably) published', () => {
  for (const readiness of ['not-published', 'blocked', 'publishing']) {
    assert.equal(showsPublishRow({ stage: 'clearingHouse', readiness }), true, readiness);
  }
  for (const readiness of ['ready', 'checking', 'submitting', 'unavailable']) {
    assert.equal(showsPublishRow({ stage: 'clearingHouse', readiness }), false, readiness);
  }
  assert.equal(showsPublishRow({ stage: 'credentials', readiness: 'not-published' }), false, 'the toolbar has them');
  assert.equal(showsPublishRow({ stage: 'notary', readiness: 'not-published' }), false);
  assert.equal(showsPublishRow({ stage: 'clearingHouse', readiness: 'not-published', legacy: true }), false);
});
