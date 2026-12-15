// When the "Submit the published presentation to a GXDCH" button of the Credentials view can be
// clicked, decided in one place (pure: no React, no fetch). The button shows a spinner while the set
// is being published or the pre-flight checks run, and stays disabled, with the reason under it,
// until the published set is known to be there.
//
// States, in the order they are decided:
//   submitting     a submission runs (spinner, "Connecting to Clearing House...")
//   unavailable    no set folder (no certificate), the legacy set, no Clearing House, or no set
//                  shown and no passing pre-flight for the DID
//   publishing     a publish (Zertifier uploader or FTPS/SFTP) runs (spinner)
//   checking       the pre-flight checks run, automatically or from their Run button, or the
//                  automatic run is due and has not started yet (spinner)
//   blocked        the latest pre-flight of the CURRENT set says the published set does not
//                  resolve / verify, or the published presentation is not the one shown here
//   ready          the latest pre-flight of the current set found the published set (and, if a
//                  presentation is shown, the same one), or the set is marked published
//   not-published  signed here, not marked published, no passing pre-flight for it
// Only the pre-flight lines 'published' and 'same-vp' decide; the others (Trust Anchor registries,
// Basic Functions, VIES, EV-SSL, validity) are information only: the Clearing House decides.
// A pre-flight belongs to the set shown now only if it names the same DID and the same presentation
// JWT (null when none is shown): one made before the set was signed again never makes it ready.

export const SUBMIT_LABEL = 'Submit the published presentation to a GXDCH for compliance checking';

/** The key of the set shown now: its DID and its presentation JWT ('' when none is shown). */
export const setKeyOf = (did, vpJwt) => (did ? `${did}\n${vpJwt ?? ''}` : null);

/** Whether `preflight` ({ checks, ranAt, did, vpJwt }) was made for this DID and this presentation. */
export function preflightIsForSet(preflight, { did, vpJwt = null } = {}) {
  if (!preflight || !Array.isArray(preflight.checks) || !did) return false;
  return preflight.did === did && preflight.vpJwt === (vpJwt ?? null);
}

/**
 * What a pre-flight says about the published set: 'blocked' (with the check that failed), 'passed'
 * (the set resolves and verifies, and is the one shown here), or null (it says neither).
 */
export function preflightVerdict(preflight) {
  const checks = Array.isArray(preflight?.checks) ? preflight.checks : [];
  const published = checks.find(c => c?.id === 'published');
  const sameVp = checks.find(c => c?.id === 'same-vp');
  if (published && (published.status === 'fail' || published.status === 'error')) return { verdict: 'blocked', check: published };
  if (sameVp && sameVp.status === 'fail') return { verdict: 'blocked', check: sameVp };
  if (published && published.status === 'ok') return { verdict: 'passed', check: published };
  return { verdict: null, check: null };
}

/**
 * Whether the set shown now is marked published (gaiax.credentialSetInfo.published: loaded from its
 * URL, or read back after an in-app publish) and the published presentation is the one shown.
 */
export function isPublishedSet(credentialSetInfo, { did, vpJwt = null } = {}) {
  const info = credentialSetInfo;
  if (!info?.published || info.legacy || !did || info.did !== did) return false;
  const publishedVp = info.publishedJwts?.verifiablePresentation;
  return publishedVp === undefined || publishedVp === (vpJwt ?? null);
}

/**
 * Whether an in-app publish (PublishModal / UploaderPublishModal onPublished({ host, results,
 * checks, set })) put the whole set online: every file read back as uploaded and the published set verified.
 */
export function publishCompleted(result) {
  const checks = result?.checks;
  return Array.isArray(checks) && checks.length > 0 && checks.every(c => c?.ok === true) && Boolean(result?.set);
}

/**
 * The key of the pre-flight to run on its own now, or null: once per set/presentation that is
 * marked published ('#0'), and once more for each successful in-app publish of that set
 * (`request` { setKey, n } from the view, ignored when it was made for another set). Never for a
 * set that is not published, a legacy set or no set folder.
 */
export function autoPreflightKey({ did, vpJwt = null, location, published = false, request = null } = {}) {
  if (!did || !location || location.legacy) return null;
  const setKey = setKeyOf(did, vpJwt);
  if (request && request.setKey === setKey) return `${setKey}\n#${request.n}`;
  return published ? `${setKey}\n#0` : null;
}

/** The '#0' key of the set shown now if it is published: also counted as run once any key of the set ran. */
export const publishedAutoKey = ({ did, vpJwt = null, location }) => autoPreflightKey({ did, vpJwt, location, published: true });

/**
 * Whether the automatic pre-flight of `autoKey` (autoPreflightKey) is due: not run yet in this app
 * session (`ran`: { has(key) }, kept by the extras slice so it outlives the view) and, for the
 * '#0' key of a set marked published, no passing pre-flight of this set exists already (one made
 * before it was published, which failed, is run again; an in-app publish ('#n') always runs it).
 */
export function autoPreflightDue({ autoKey, ran = null, preflight = null, did = null, vpJwt = null } = {}) {
  if (!autoKey || ran?.has?.(autoKey)) return false;
  if (autoKey.endsWith('\n#0') && preflightIsForSet(preflight, { did, vpJwt }) && preflightVerdict(preflight).verdict === 'passed') return false;
  return true;
}

/**
 * The submit button's state: { state, clickable, busy, label, reason }.
 *   isSubmitting, isPublishing, isCheckingPreflight: booleans
 *   location: locationFromDid(did) or null; clearingHouse: the selected entry or null
 *   did, vpJwt: the set shown now (vpJwt null when no presentation is shown)
 *   published: isPublishedSet(...); preflight: the latest pre-flight result or null
 *   autoPreflightDue: autoPreflightDue(...): the automatic run starts after this render (an effect),
 *   so until it does the button already shows the checking spinner instead of 'ready' or 'blocked'
 */
export function submitReadiness({
  isSubmitting = false, isPublishing = false, isCheckingPreflight = false, autoPreflightDue: autoDue = false,
  location = null, clearingHouse = null, did = null, vpJwt = null, published = false, preflight = null
} = {}) {
  const make = (state, reason = null, label = SUBMIT_LABEL) => ({
    state, clickable: state === 'ready', busy: state === 'submitting' || state === 'publishing' || state === 'checking', label, reason
  });
  if (isSubmitting) return make('submitting', null, 'Connecting to Clearing House...');
  if (!location || !did) return make('unavailable', 'Load your certificate first: the set is submitted from its folder https://<domain>/.well-known/danube/<org>/<folder>/.');
  if (location.legacy) return make('unavailable', 'The legacy set is shown and verified only: it is not submitted.');
  if (!clearingHouse) return make('unavailable', 'Select a Clearing House.');
  if (isPublishing) return make('publishing', `Publishing the set to ${location.baseUrl}: the button is ready once it is online.`, 'Publishing the set…');
  if (isCheckingPreflight || autoDue) return make('checking', 'Checking that the published set resolves and verifies before it can be submitted.', 'Running the pre-flight checks…');

  if (preflightIsForSet(preflight, { did, vpJwt })) {
    const { verdict, check } = preflightVerdict(preflight);
    if (verdict === 'blocked') {
      return make('blocked', `${check.name}: ${check.detail || check.status}. Fix it, then run the pre-flight checks again.`);
    }
    if (verdict === 'passed') return make('ready');
  }
  if (!vpJwt) {
    return make('unavailable', `Sign the credential set or load the published set first. If its files are already online at ${location.baseUrl}, run the pre-flight checks to continue.`);
  }
  if (published) return make('ready');
  return make('not-published', `Publish the set at ${location.baseUrl} first. If you published it yourself (ZIP or FTP), run the pre-flight checks to continue.`);
}
