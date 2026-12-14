// Binding of DataSpaceRegistry (§5.2, D14; signerapp/contracts/src/DataSpaceRegistry.sol). Owner: F6.
// Requests, approvals, rejections and removals are read from the contract's events, which carry the
// full adhesion and approval VC-JWTs; the JWTs are decoded here (not verified: P8 verifies them with
// verifyAdhesionJwt / verifyApprovalJwt and shows a failing one as "invalid credential (not counted)").
import abi from './abis/DataSpaceRegistry.json' with { type: 'json' };
import { encodeBytes32String, decodeBytes32String } from 'ethers/abi';
import { contractOn, contractAddress, ctxOr, decodeJwt, sha256Hex, byteLength, checkAddress } from './common.js';
import { MAX_BATCH } from '../api/rpc.js';

export const KEY = 'dataSpaceRegistry';
export const NAME = 'DataSpaceRegistry';
export const STATUS = Object.freeze(['None', 'Pending', 'Approved', 'Rejected', 'Removed']);
export const MODES = Object.freeze(['Authority', 'Dao']);
export const MAX_JWT_BYTES = 16 * 1024;
export const MAX_REASON_BYTES = 1024;

export const configured = (config, chainId) => contractAddress(config, chainId, KEY) !== null;

/** bytes32 space id: his space names ("empower-x", "regenag-x") as a bytes32 string; ids pass through. */
export function spaceIdOf(space) {
  if (typeof space === 'string' && /^0x[0-9a-fA-F]{64}$/.test(space)) return space.toLowerCase();
  const name = String(space ?? '').trim().toLowerCase();
  if (!name) throw new Error('empty space name');
  return encodeBytes32String(name);
}

/** The space name back from its id when it is a bytes32 string, else the id. */
export function spaceNameOf(spaceId) {
  try {
    return decodeBytes32String(spaceId);
  } catch {
    return spaceId;
  }
}

const hex32 = (v) => (typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v) ? v.toLowerCase() : null);

function checkJwt(jwt, what, { allowEmpty = false } = {}) {
  const text = String(jwt ?? '');
  if (!text && !allowEmpty) throw new Error(`${what}: the signed JWT is required`);
  if (byteLength(text) > MAX_JWT_BYTES) throw new Error(`${what}: JWT longer than 16 KiB`);
  return text;
}

function checkReason(reason) {
  const text = String(reason ?? '');
  if (byteLength(text) > MAX_REASON_BYTES) throw new Error('reason longer than 1 KiB');
  return text;
}

/** One JWT as stored in an event: text, decoded parts, and whether its sha256 matches the chain's. */
function jwtRecord(jwt, onChainSha) {
  if (!jwt) return null;
  const decoded = decodeJwt(jwt);
  const sha = sha256Hex(jwt);
  return {
    jwt,
    header: decoded?.header ?? null,
    payload: decoded?.payload ?? null,
    sha256: sha,
    sha256Matches: onChainSha ? sha.toLowerCase() === String(onChainSha).toLowerCase() : null
  };
}

/** The binding with an explicit chain context { config, chainId, transport? }. */
export function forChain(ctx) {
  const c = () => contractOn(ctxOr(ctx), { key: KEY, name: NAME, abi });
  return {
    get address() { return c().address; },
    configured: () => c().configured,

    /** @returns {Promise<{spaceId, name, authority, agreementSha256, agreementUri, mode, enabled, authorityDid, configured}>} */
    async getSpace(space) {
      const spaceId = spaceIdOf(space);
      const [s] = await c().call('getSpace', [spaceId]);
      const authority = s.authority;
      return {
        spaceId,
        name: spaceNameOf(spaceId),
        authority,
        agreementSha256: s.agreementSha256,
        agreementUri: s.agreementUri,
        mode: MODES[Number(s.mode)] ?? 'Authority',
        enabled: s.enabled,
        authorityDid: s.authorityDid,
        configured: authority !== '0x0000000000000000000000000000000000000000'
      };
    },

    async getRequest(id) {
      const [r] = await c().call('getRequest', [BigInt(id)]);
      return {
        id: Number(id),
        spaceId: r.spaceId,
        applicant: r.applicant,
        adhesionSha256: r.adhesionSha256,
        status: STATUS[Number(r.status)] ?? 'None',
        createdAt: Number(r.createdAt) * 1000,
        decidedAt: Number(r.decidedAt) * 1000
      };
    },

    async isApproved(space, member) {
      const [ok] = await c().call('isApproved', [spaceIdOf(space), member]);
      return ok;
    },

    async requestOf(space, member) {
      const [id] = await c().call('requestOf', [spaceIdOf(space), member]);
      return Number(id);
    },

    /**
     * Requests of a space (all spaces when `space` is null), rebuilt from events, oldest first, in
     * his shape (id, participantDid, participantAddress, spaceId, spaceName, status, adhesionVC,
     * govApprovalVC) plus the on-chain fields (tx hashes, blocks, sha256 checks, reason), and:
     *  - agreementSha256: the space's pin (last SpaceConfigured at or before the request's block and
     *    log index) that requestAdhesion checked; undefined when no SpaceConfigured is in range;
     *  - createdAt / decidedAt (ms) from getRequest(id), ≤ MAX_BATCH eth_calls per relay request;
     *    decidedAt is null while undecided; both stay undefined when the read failed (the view then
     *    shows 'Block #n').
     */
    async listRequests(space, { fromBlock, toBlock } = {}) {
      const contract = c();
      const spaceId = space == null ? null : spaceIdOf(space);
      const { events, toBlock: last } = await contract.logs(
        ['AdhesionRequested', 'AdhesionApproved', 'AdhesionRejected', 'MemberRemoved', 'SpaceConfigured'],
        { fromBlock, toBlock }
      );
      const byId = new Map();
      const pins = new Map(); // spaceId (lowercase) → agreementSha256 of its last SpaceConfigured so far
      for (const ev of events) {
        if (ev.name === 'SpaceConfigured') {
          pins.set(ev.args.spaceId.toLowerCase(), String(ev.args.agreementSha256).toLowerCase());
          continue;
        }
        const id = Number(ev.args.id);
        if (ev.name === 'AdhesionRequested') {
          if (spaceId && ev.args.spaceId.toLowerCase() !== spaceId) continue;
          const adhesion = jwtRecord(ev.args.adhesionJwt, ev.args.adhesionSha256);
          const subject = adhesion?.payload?.credentialSubject ?? adhesion?.payload?.vc?.credentialSubject ?? null;
          byId.set(id, {
            id,
            spaceId: ev.args.spaceId,
            spaceName: spaceNameOf(ev.args.spaceId),
            participantAddress: ev.args.applicant,
            participantDid: subject?.['gx:participantDid'] ?? (typeof adhesion?.payload?.iss === 'string' ? adhesion.payload.iss : null),
            adhesionSha256: ev.args.adhesionSha256,
            agreementSha256: pins.get(ev.args.spaceId.toLowerCase()),
            adhesionVC: adhesion,
            status: 'Pending',
            govApprovalVC: null,
            reason: null,
            requested: { blockNumber: ev.blockNumber, transactionHash: ev.transactionHash },
            decided: null
          });
          continue;
        }
        const req = byId.get(id);
        if (!req) continue; // another space, or before fromBlock
        const at = { blockNumber: ev.blockNumber, transactionHash: ev.transactionHash };
        if (ev.name === 'AdhesionApproved') {
          Object.assign(req, { status: 'Approved', govApprovalVC: jwtRecord(ev.args.approvalJwt, hex32(ev.args.approvalSha256)), decided: at });
        } else if (ev.name === 'AdhesionRejected') {
          Object.assign(req, {
            status: 'Rejected', reason: ev.args.reason,
            govApprovalVC: jwtRecord(ev.args.approvalJwt, hex32(ev.args.approvalSha256)), decided: at
          });
        } else if (ev.name === 'MemberRemoved') {
          Object.assign(req, { status: 'Removed', reason: ev.args.reason, removed: at });
        }
      }
      // Request dates from getRequest(id) (events carry blocks, not times). A failed chunk leaves its
      // requests without dates; the list itself never fails because of them.
      const requests = [...byId.values()];
      for (let i = 0; i < requests.length; i += MAX_BATCH) {
        const chunk = requests.slice(i, i + MAX_BATCH);
        let results;
        try {
          results = await contract.callBatch(chunk.map((r) => ({ fn: 'getRequest', args: [BigInt(r.id)] })));
        } catch {
          continue;
        }
        chunk.forEach((req, k) => {
          const r = results[k]?.[0];
          if (!r) return;
          const created = Number(r.createdAt);
          const decided = Number(r.decidedAt);
          req.createdAt = created > 0 ? created * 1000 : undefined;
          req.decidedAt = decided > 0 ? decided * 1000 : null;
        });
      }
      return { requests, toBlock: last };
    },

    /** requestAdhesion(spaceId, agreementSha256, adhesionJwt): the JWT is published permanently. */
    requestTx(space, adhesionJwt, agreementSha256) {
      const sha = hex32(agreementSha256) ?? hex32(`0x${String(agreementSha256 ?? '').replace(/^0x/, '')}`);
      if (!sha) throw new Error('requestTx: agreementSha256 (32 bytes hex) is required');
      const jwt = checkJwt(adhesionJwt, 'requestTx');
      return c().tx('requestAdhesion', [spaceIdOf(space), sha, jwt], {
        describeArgs: [spaceNameOf(spaceIdOf(space)), sha, `<adhesion VC-JWT, ${byteLength(jwt)} bytes>`],
        writesData: true
      });
    },

    /** approve(id, approvalJwt): the Authority's approval VC-JWT (empty only for spaces without authorityDid). */
    approveTx(requestId, approvalJwt = '') {
      const jwt = checkJwt(approvalJwt, 'approveTx', { allowEmpty: true });
      return c().tx('approve', [BigInt(requestId), jwt], {
        describeArgs: [Number(requestId), jwt ? `<approval VC-JWT, ${byteLength(jwt)} bytes>` : '""'],
        writesData: true
      });
    },

    rejectTx(requestId, reason, approvalJwt = '') {
      const jwt = checkJwt(approvalJwt, 'rejectTx', { allowEmpty: true });
      const text = checkReason(reason);
      return c().tx('reject', [BigInt(requestId), text, jwt], {
        describeArgs: [Number(requestId), text, jwt ? `<VC-JWT, ${byteLength(jwt)} bytes>` : '""'],
        writesData: true
      });
    },

    removeTx(space, member, reason) {
      const spaceId = spaceIdOf(space);
      return c().tx('remove', [spaceId, checkAddress(member, 'member'), checkReason(reason)], {
        describeArgs: [spaceNameOf(spaceId), checkAddress(member, 'member'), String(reason ?? '')],
        writesData: true
      });
    },

    expectEvent: (name) => c().expectEvent(name)
  };
}

const current = forChain(null);
export const getSpace = (space) => current.getSpace(space);
export const getRequest = (id) => current.getRequest(id);
export const isApproved = (space, member) => current.isApproved(space, member);
export const requestOf = (space, member) => current.requestOf(space, member);
export const listRequests = (space, opts) => current.listRequests(space, opts);
export const requestTx = (space, adhesionJwt, agreementSha256) => current.requestTx(space, adhesionJwt, agreementSha256);
export const approveTx = (requestId, approvalJwt) => current.approveTx(requestId, approvalJwt);
export const rejectTx = (requestId, reason, approvalJwt) => current.rejectTx(requestId, reason, approvalJwt);
export const removeTx = (space, member, reason) => current.removeTx(space, member, reason);
export { abi };
