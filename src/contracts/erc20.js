// ERC-20 binding for USDC on Gnosis (D11, J18; address from /config chains.<id>.contracts.usdc).
// Owner: F6. The relay allows only balanceOf/decimals/symbol reads and transfer writes on the
// configured usdc address. verifyUsdc() is the runtime check behind N-W4: the address must hold
// code, report 6 decimals and the symbol USDC (or USDC.e); otherwise transfers stay disabled.
import abi from './abis/ERC20.json' with { type: 'json' };
import { parseUnits, formatUnits } from 'ethers/utils';
import { contractOn, contractAddress, ctxOr, checkAddress, defaultChainIdOf, transportOf } from './common.js';

export const KEY = 'usdc';
export const NAME = 'USDC';
export const EXPECTED_DECIMALS = 6;
export const ACCEPTED_SYMBOLS = Object.freeze(['USDC', 'USDC.e']);

export const configured = (config, chainId) => contractAddress(config, chainId, KEY) !== null;

/** The binding with an explicit chain context { config, chainId, transport? }. */
export function forChain(ctx) {
  const c = () => contractOn(ctxOr(ctx), { key: KEY, name: NAME, abi });
  return {
    get address() { return c().address; },
    configured: () => c().configured,

    /** Raw balance (base units, bigint) of `owner`. */
    async balanceOf(owner) {
      const [n] = await c().call('balanceOf', [owner]);
      return n;
    },

    /** transfer(to, amount): amount in base units (bigint), or a decimal string with `decimals`. */
    transferTx(to, amount, { decimals = EXPECTED_DECIMALS } = {}) {
      const value = typeof amount === 'bigint' ? amount : parseUnits(String(amount).trim(), decimals);
      if (value <= 0n) throw new Error('transferTx: amount must be positive');
      const recipient = checkAddress(to, 'recipient');
      return c().tx('transfer', [recipient, value], {
        describeArgs: [recipient, `${formatUnits(value, decimals)} ${NAME}`]
      });
    },

    /**
     * {ok, decimals, symbol, reason?}: code at the address, decimals 6, symbol USDC/USDC.e.
     * `address` defaults to the configured usdc.
     */
    async verifyUsdc(address) {
      const context = ctxOr(ctx);
      const chainId = context.chainId ?? defaultChainIdOf(context.config);
      const base = c();
      const at = address ? checkAddress(address, 'token address') : base.address;
      if (!at) return { ok: false, decimals: null, symbol: null, reason: 'not configured' };
      const token = at === base.address ? base : contractOn({
        ...context,
        chainId,
        config: { chains: { [chainId]: { contracts: { [KEY]: at } } } }
      }, { key: KEY, name: NAME, abi });
      const { rpc } = transportOf(context);
      try {
        const code = await rpc(chainId, 'eth_getCode', [at, 'latest']);
        if (!code || code === '0x') return { ok: false, decimals: null, symbol: null, reason: 'no contract code at this address' };
        const [[decimals], [symbol]] = await token.callBatch([{ fn: 'decimals' }, { fn: 'symbol' }]);
        const d = Number(decimals);
        const ok = d === EXPECTED_DECIMALS && ACCEPTED_SYMBOLS.includes(symbol);
        return { ok, decimals: d, symbol, ...(ok ? {} : { reason: `unexpected token: ${symbol}, ${d} decimals` }) };
      } catch (err) {
        return { ok: false, decimals: null, symbol: null, reason: err?.message || 'check failed' };
      }
    },

    expectEvent: (name) => c().expectEvent(name)
  };
}

const current = forChain(null);
export const balanceOf = (owner) => current.balanceOf(owner);
export const transferTx = (to, amount, opts) => current.transferTx(to, amount, opts);
export const verifyUsdc = (address) => current.verifyUsdc(address);
export { abi };
