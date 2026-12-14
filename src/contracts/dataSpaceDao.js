// Binding of DataSpaceDao (§5.3, D14; signerapp/contracts/src/DataSpaceDao.sol). Owner: F6.
// Proposals, votes and executions are rebuilt from events into his proposal shape from b4
// (id, title, creator, options, votes {address → option}, createdAt, endTime, duration).
// Kinds: Poll (his), Admission (decides a request of a Dao-mode space), Removal (removes a member of
// a Dao-mode space). Admission/Removal last at least minDecisionDuration and only one may be open
// per request / member; an Admission nobody voted on leaves the request Pending (J7/J8).
import abi from './abis/DataSpaceDao.json' with { type: 'json' };
import { AbiCoder } from 'ethers/abi';
import { contractOn, contractAddress, ctxOr, byteLength, checkAddress } from './common.js';
import { spaceIdOf, spaceNameOf } from './dataSpaceRegistry.js';
import { MAX_BATCH } from '../api/rpc.js';

export const KEY = 'dataSpaceDao';
export const NAME = 'DataSpaceDao';
export const KIND = Object.freeze({ Poll: 0, Admission: 1, Removal: 2 });
export const KIND_NAMES = Object.freeze(['Poll', 'Admission', 'Removal']);
export const ADMISSION_OPTIONS = Object.freeze(['Approve', 'Reject']);
export const REMOVAL_OPTIONS = Object.freeze(['Remove', 'Keep']);
export const LIMITS = Object.freeze({ minOptions: 2, maxOptions: 10, maxOptionBytes: 100, maxTitleBytes: 200 });

export const configured = (config, chainId) => contractAddress(config, chainId, KEY) !== null;

/** abi.encode(requestId): the payload of an Admission proposal. */
export const admissionPayload = (requestId) => AbiCoder.defaultAbiCoder().encode(['uint256'], [BigInt(requestId)]);

/** abi.encode(spaceId, member): the payload of a Removal proposal (space name or bytes32 id). */
export const removalPayload = (space, member) =>
  AbiCoder.defaultAbiCoder().encode(['bytes32', 'address'], [spaceIdOf(space), checkAddress(member, 'member')]);

const kindOf = (kind) => {
  if (kind === undefined || kind === null) return KIND.Poll;
  if (typeof kind === 'string' && kind in KIND) return KIND[kind];
  const n = Number(kind);
  if (n === KIND.Poll || n === KIND.Admission || n === KIND.Removal) return n;
  throw new Error(`unknown proposal kind: ${kind}`);
};

/** Checks his create form (title, options, duration) against the contract's limits before sending. */
export function validateProposal(title, options, durationSeconds, { minDuration = 10, maxDuration = 365 * 24 * 3600 } = {}) {
  const t = String(title ?? '').trim();
  if (!t || byteLength(t) > LIMITS.maxTitleBytes) throw new Error('The title must have 1 to 200 bytes.');
  const opts = (options || []).map((o) => String(o).trim()).filter((o) => o !== '');
  if (opts.length < LIMITS.minOptions || opts.length > LIMITS.maxOptions) throw new Error('A proposal needs 2 to 10 options.');
  if (opts.some((o) => byteLength(o) > LIMITS.maxOptionBytes)) throw new Error('Each option must have at most 100 bytes.');
  const d = Number(durationSeconds);
  if (!Number.isSafeInteger(d) || d < minDuration || d > maxDuration) {
    throw new Error(`The duration must be between ${minDuration} seconds and ${maxDuration} seconds.`);
  }
  return { title: t, options: opts, durationSeconds: d };
}

/** The binding with an explicit chain context { config, chainId, transport? }. */
export function forChain(ctx) {
  const c = () => contractOn(ctxOr(ctx), { key: KEY, name: NAME, abi });
  return {
    get address() { return c().address; },
    configured: () => c().configured,

    /** {name, symbol, decimals, totalSupply, transfersEnabled, minDuration, maxDuration, minDecisionDuration, quorumBps, registry} */
    async info() {
      const r = await c().callBatch([
        { fn: 'name' }, { fn: 'symbol' }, { fn: 'totalSupply' }, { fn: 'transfersEnabled' },
        { fn: 'MIN_DURATION' }, { fn: 'MAX_DURATION' }, { fn: 'quorumBps' }, { fn: 'registry' },
        { fn: 'MIN_DECISION_DURATION' }
      ]);
      return {
        name: r[0][0], symbol: r[1][0], decimals: 0, totalSupply: Number(r[2][0]), transfersEnabled: r[3][0],
        minDuration: Number(r[4][0]), maxDuration: Number(r[5][0]), quorumBps: Number(r[6][0]), registry: r[7][0],
        minDecisionDuration: Number(r[8][0])
      };
    },

    /** The open Admission proposal of a request (0 = none: one may be created). */
    async openAdmissionOf(requestId) {
      const [id] = await c().call('openAdmissionOf', [BigInt(requestId)]);
      return Number(id);
    },

    /** Proposals rebuilt from events, newest first (his list order). */
    async proposals({ fromBlock, toBlock } = {}) {
      const { events, toBlock: last } = await c().logs(['ProposalCreated', 'Voted', 'Executed'], { fromBlock, toBlock });
      const byId = new Map();
      for (const ev of events) {
        const id = Number(ev.args.id);
        if (ev.name === 'ProposalCreated') {
          const kind = Number(ev.args.kind);
          const start = Number(ev.args.start);
          const end = Number(ev.args.end);
          let requestId = null;
          let removal = null;
          try {
            if (kind === KIND.Admission) {
              requestId = Number(AbiCoder.defaultAbiCoder().decode(['uint256'], ev.args.payload)[0]);
            } else if (kind === KIND.Removal) {
              const [spaceId, member] = AbiCoder.defaultAbiCoder().decode(['bytes32', 'address'], ev.args.payload);
              removal = { spaceId, spaceName: spaceNameOf(spaceId), member };
            }
          } catch {
            requestId = null;
            removal = null;
          }
          const options = [...ev.args.options];
          byId.set(id, {
            id,
            title: ev.args.title,
            creator: ev.args.creator,
            options,
            votes: {},
            tally: options.map(() => 0),
            createdAt: start * 1000,
            endTime: end * 1000,
            duration: end - start,
            kind: KIND_NAMES[kind] ?? 'Poll',
            requestId,
            removal,
            executed: false,
            approved: null,
            created: { blockNumber: ev.blockNumber, transactionHash: ev.transactionHash }
          });
          continue;
        }
        const p = byId.get(id);
        if (!p) continue;
        if (ev.name === 'Voted') {
          const option = Number(ev.args.option);
          const voter = ev.args.voter.toLowerCase();
          if (p.votes[voter] === undefined && option < p.tally.length) {
            p.votes[voter] = option;
            p.tally[option] += 1;
          }
        } else if (ev.name === 'Executed') {
          p.executed = true;
          p.approved = ev.args.approved;
          p.executedAt = { blockNumber: ev.blockNumber, transactionHash: ev.transactionHash };
        }
      }
      return { proposals: [...byId.values()].reverse(), toBlock: last };
    },

    createProposalTx(title, options, durationSeconds, kind = KIND.Poll, payload = '0x') {
      const k = kindOf(kind);
      const opts = k === KIND.Admission ? [...ADMISSION_OPTIONS] : k === KIND.Removal ? [...REMOVAL_OPTIONS] : options;
      const v = validateProposal(title, opts, durationSeconds, { minDuration: 1, maxDuration: Number.MAX_SAFE_INTEGER });
      const data = k === KIND.Poll ? '0x' : payload;
      if (k === KIND.Admission && !/^0x[0-9a-fA-F]{64}$/.test(String(data))) {
        throw new Error('createProposalTx: an Admission proposal needs admissionPayload(requestId)');
      }
      if (k === KIND.Removal && !/^0x[0-9a-fA-F]{128}$/.test(String(data))) {
        throw new Error('createProposalTx: a Removal proposal needs removalPayload(space, member)');
      }
      return c().tx('createProposal', [v.title, v.options, BigInt(v.durationSeconds), k, data], {
        describeArgs: [v.title, v.options, `${v.durationSeconds} s`, KIND_NAMES[k], data],
        writesData: true
      });
    },

    voteTx(id, optionIndex) {
      return c().tx('vote', [BigInt(id), Number(optionIndex)]);
    },

    executeTx(id) {
      return c().tx('execute', [BigInt(id)]);
    },

    async balanceOf(account) {
      const [n] = await c().call('balanceOf', [account]);
      return Number(n);
    },

    /** Voting power of `account` at `blockNumber` (J6: a proposal's snapshot is created.blockNumber - 1). */
    async balanceAt(account, blockNumber) {
      const [n] = await c().call('balanceAt', [account, BigInt(blockNumber)]);
      return Number(n);
    },

    /** balanceOf of several accounts, in relay batches of ≤ MAX_BATCH eth_calls; any failure throws. */
    async balancesOf(accounts) {
      const out = [];
      for (let i = 0; i < accounts.length; i += MAX_BATCH) {
        const r = await c().callBatch(accounts.slice(i, i + MAX_BATCH).map((a) => ({ fn: 'balanceOf', args: [a] })));
        out.push(...r.map(([n]) => Number(n)));
      }
      return out;
    },

    /** balanceAt(account, block) for several blocks, in relay batches of ≤ MAX_BATCH eth_calls; any failure throws. */
    async balancesAt(account, blockNumbers) {
      const out = [];
      for (let i = 0; i < blockNumbers.length; i += MAX_BATCH) {
        const r = await c().callBatch(blockNumbers.slice(i, i + MAX_BATCH).map((n) => ({ fn: 'balanceAt', args: [account, BigInt(n)] })));
        out.push(...r.map(([n]) => Number(n)));
      }
      return out;
    },

    transferTx(to, n) {
      const amount = BigInt(n);
      if (amount <= 0n) throw new Error('transferTx: amount must be a positive whole number of tokens');
      return c().tx('transfer', [checkAddress(to, 'recipient'), amount]);
    },

    async hasVoted(id, account) {
      const [v] = await c().call('hasVoted', [BigInt(id), account]);
      return v;
    },

    async results(id) {
      const [tally] = await c().call('results', [BigInt(id)]);
      return [...tally].map(Number);
    },

    expectEvent: (name) => c().expectEvent(name)
  };
}

const current = forChain(null);
export const info = () => current.info();
export const proposals = (opts) => current.proposals(opts);
export const createProposalTx = (title, options, durationSeconds, kind, payload) =>
  current.createProposalTx(title, options, durationSeconds, kind, payload);
export const voteTx = (id, optionIndex) => current.voteTx(id, optionIndex);
export const executeTx = (id) => current.executeTx(id);
export const balanceOf = (account) => current.balanceOf(account);
export const balanceAt = (account, block) => current.balanceAt(account, block);
export const transferTx = (to, n) => current.transferTx(to, n);
export const hasVoted = (id, account) => current.hasVoted(id, account);
export const results = (id) => current.results(id);
export const openAdmissionOf = (requestId) => current.openAdmissionOf(requestId);
export { abi };
