// Optional ENS name lookup (D30; replaces b4:AppContext.jsx:1940-1963, which asked a public
// Ethereum node directly and hard-coded one name). Off by default: only while /config has
// features.ens and chain 1's contracts.ensUniversalResolver, and only when the user asks ("Look up
// ENS name"). One eth_call through the same-origin rpc relay (I5), chain 1, to the ENS Universal
// Resolver's reverse(bytes); the relay accepts nothing else on chain 1 (§4.2). The name is shown
// only when it resolves forward to the same address (the resolver returns that address).
import { getAddress, isAddress } from 'ethers/address';
import { AbiCoder } from 'ethers/abi';
import { dnsEncode } from 'ethers/hash';
import { rpc } from './rpc.js';

export const ENS_CHAIN_ID = 1;
const REVERSE_SELECTOR = '0xec11c823'; // reverse(bytes), the relay's ensRead selector
const coder = AbiCoder.defaultAbiCoder();

/** The ENS Universal Resolver of the server config when the lookup is enabled, else null. */
export function ensResolverOf(config) {
  if (config?.features?.ens !== true) return null;
  const address = config?.chains?.[ENS_CHAIN_ID]?.contracts?.ensUniversalResolver;
  return typeof address === 'string' && isAddress(address) ? getAddress(address) : null;
}

/** eth_call data of reverse(dnsEncode("<addr>.addr.reverse")). */
export function reverseCallData(address) {
  const name = `${getAddress(address).slice(2).toLowerCase()}.addr.reverse`;
  return REVERSE_SELECTOR + coder.encode(['bytes'], [dnsEncode(name)]).slice(2);
}

/**
 * The verified primary ENS name of `address`, or null when it has none or it does not resolve back
 * to that address. Throws RpcError when the relay or the chain refuses (the caller shows it).
 * @param {{ resolver: string, address: string, call?: typeof rpc }} args
 */
export async function lookupEnsName({ resolver, address, call = rpc }) {
  if (!isAddress(resolver) || !isAddress(address)) throw new Error('ENS lookup needs a resolver and an address');
  let out;
  try {
    out = await call(ENS_CHAIN_ID, 'eth_call', [{ to: getAddress(resolver), data: reverseCallData(address) }, 'latest']);
  } catch (err) {
    // The resolver reverts when the address has no reverse record: no name, not an error.
    if (err?.name === 'RpcError' && err.code === 3) return null;
    throw err;
  }
  if (typeof out !== 'string' || !/^0x[0-9a-fA-F]*$/.test(out) || out.length < 2 + 64 * 4) return null;
  const [name, resolved] = coder.decode(['string', 'address', 'address', 'address'], out);
  if (typeof name !== 'string' || name === '' || name.length > 255 || [...name].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) return null;
  return getAddress(resolved) === getAddress(address) ? name : null;
}
