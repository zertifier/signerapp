// How far the Credentials page has progressed, decided in one place (pure: no React). Its cards
// unlock in order, each one once the step before it is done:
//
//   terms          nothing below the Terms box: the terms are not accepted and no set is shown
//   notary         "Gaia-X Registration Notary Service": the terms box is ticked
//   clearingHouse  + "Select Gaia-X Clearing House": a signed set is shown (signed here with the
//                  notary, signed with a pasted notary credential, loaded from its URL or restored
//                  from this browser; a shown set includes its terms credential, so the box need
//                  not be ticked again)
//   credentials    + "Signed Gaia-X Credentials" (toolbar, credential cards, tabs): a submission of
//                  the shown set to a Clearing House ended in this session (whatever its outcome),
//                  or a compliance credential is shown for it, or the set is the legacy one (shown
//                  and verified only: it is never submitted)

export const STAGES = Object.freeze(['terms', 'notary', 'clearingHouse', 'credentials']);

/**
 * The stage reached:
 *   termsAccepted       the terms checkbox (this session's acceptance)
 *   setShown            a signed set is shown (isCredentialsSigned)
 *   legacy              the shown set is a legacy credentials/<n>/ set
 *   complianceShown     a compliance credential is shown for the set
 *   submissionFinished  a Clearing House submission of the shown set ended in this session
 */
export function credentialsStage({ termsAccepted = false, setShown = false, legacy = false, complianceShown = false, submissionFinished = false } = {}) {
  if (setShown) return legacy || complianceShown || submissionFinished ? 'credentials' : 'clearingHouse';
  return termsAccepted ? 'notary' : 'terms';
}

/** Whether `stage` has reached (or passed) `wanted`. */
export const stageReached = (stage, wanted) => STAGES.includes(wanted) && STAGES.indexOf(stage) >= STAGES.indexOf(wanted);

/**
 * Whether the record of an ended submission ({ did, vpJwt }) is for the set shown now: same DID and,
 * when the submission knew its presentation, the same one (a set signed again starts over).
 */
export function submissionEndedFor(record, { did, vpJwt = null } = {}) {
  if (!record || !did || record.did !== did) return false;
  return record.vpJwt === null || record.vpJwt === undefined || record.vpJwt === (vpJwt ?? null);
}

/**
 * Whether the Clearing House card shows its own publish row (Download ZIP, Publish to <host>, FTPS,
 * hosting guide): only while "Signed Gaia-X Credentials" (which holds the same actions) is still
 * locked and the set cannot be submitted because it is not published (yet), or the published one
 * does not verify or differs (submitReadiness 'not-published' / 'blocked'), or a publish runs.
 */
export function showsPublishRow({ stage, readiness, legacy = false } = {}) {
  if (stage !== 'clearingHouse' || legacy) return false;
  return ['not-published', 'blocked', 'publishing'].includes(readiness);
}
