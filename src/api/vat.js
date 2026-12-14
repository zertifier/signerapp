// Client for POST /signerapp/api/vat: VIES check with a server-side fallback (D22). Owner: F3b.
// Same-origin requests to /signerapp/api/* only (I5); VIES and the fallback are reached by the relay.
import { relayPost } from './verify.js';

/**
 * Splits and cleans what a user typed: country code (2 letters) and the number without spaces,
 * dots, dashes or a repeated country prefix. Throws when it cannot be a VAT number.
 */
export function normalizeVat(countryCode, number) {
  const cc = String(countryCode ?? '').trim().toUpperCase();
  let n = String(number ?? '').toUpperCase().replace(/[\s.\-/]/g, '');
  if (cc && n.startsWith(cc) && n.length > cc.length + 1) n = n.slice(cc.length);
  if (!/^[A-Z]{2}$/.test(cc)) throw new Error('countryCode must be two letters');
  if (!/^[A-Z0-9]{2,14}$/.test(n)) throw new Error('the VAT number must be 2 to 14 letters or digits');
  return { countryCode: cc, number: n };
}

/**
 * @returns {Promise<{ valid: boolean, name?: string|null, address?: string|null, source: 'vies'|'vatcomply', upstream: string, checkedAt: string }>}
 * Throws RelayError (verify.js) when no service answered (502), on bad input (400) or the limit (429).
 */
export async function checkVat(countryCode, number) {
  return relayPost('vat', { json: normalizeVat(countryCode, number) });
}
