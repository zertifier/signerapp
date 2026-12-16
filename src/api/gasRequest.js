// Client for POST /signerapp/api/gas-request: asks the EMPOWER-X team for a little xDAI by mail
// (D21, §3.6 of docs/RESTORE-SPEC.md). Owner: F3c. Same-origin requests to /signerapp/api/* only (I5).
//
// The server mails the request to its configured mailbox. When gas requests are not configured
// there (503) or the mail server failed (502) the answer carries the fallback address of the
// server configuration, and this returns {sent: false, mailto, status} so GasRequestModal can offer
// a mailto: link instead (or nothing when mailto is null) and say which of the two happened.
import { createApiFetch } from '../services/rateLimit.js';

export const GAS_REQUEST_URL = '/signerapp/api/gas-request';

// One request at a time: nginx gives gas requests one PHP worker per visitor (the gas-request pool).
const gasFetch = createApiFetch({ max: 1 });

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

/**
 * @param {{ name: string, email: string, address: string, reason: string, consent: true }} form
 * @returns {Promise<{ sent: true } | { sent: false, mailto: string|null, status: 502|503 }>}
 */
export async function requestGas(form) {
  // N-G3: nothing leaves the page without the consent tick.
  if (form?.consent !== true) throw new Error('Tick the consent box to send your name and e-mail to the EMPOWER-X team');
  const body = {
    name: String(form.name ?? '').trim(),
    email: String(form.email ?? '').trim(),
    address: String(form.address ?? '').trim(),
    reason: String(form.reason ?? '').trim(),
    consent: true
  };
  if (!body.name || !body.reason || !body.email) throw new Error('Name, e-mail and reason are required');
  // The server refuses longer fields (it never cuts them); counted in characters, as PHP's mb_strlen.
  for (const [field, label, max] of [['name', 'The name', 100], ['email', 'The e-mail address', 254], ['reason', 'The reason', 1000]]) {
    if ([...body[field]].length > max) throw new Error(`${label} may be at most ${max} characters`);
  }
  if (!ADDRESS.test(body.address)) throw new Error('The wallet address must be 0x followed by 40 hex digits');

  let res;
  try {
    res = await gasFetch(GAS_REQUEST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      credentials: 'same-origin'
    });
  } catch {
    throw new Error('The SignerApp backend could not be reached');
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    // not JSON: reported below with the status only
  }
  if (res.status === 200 && json?.sent === true) return { sent: true };
  if (res.status === 503 || res.status === 502) {
    return { sent: false, mailto: typeof json?.mailto === 'string' && json.mailto ? json.mailto : null, status: res.status };
  }
  const reason = typeof json?.error === 'string' ? json.error : `HTTP ${res.status}`;
  const err = new Error(res.status === 429 ? `Rate limited: ${reason}` : reason);
  err.status = res.status;
  throw err;
}
