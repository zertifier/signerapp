// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

/// @notice The two calls the registry makes into the DAO token (§5.3 of signerapp/docs/RESTORE-SPEC.md).
interface IDataSpaceDaoMembership {
    function mintOnAdmission(address to) external;
    function burnAllOnRemoval(address from) external;
}

/**
 * @title DataSpaceRegistry
 * @notice Adhesion requests to EMPOWER-X data spaces and their decisions (§5.2, D14).
 * The full adhesion and approval VC-JWTs are emitted in events (shared, verifiable without hosting);
 * only their SHA-256 is stored. The JWT signatures are verified by the app, not here: on-chain
 * authorisation is msg.sender (the space authority, or the DAO for spaces in Dao admission mode).
 * In Dao mode the DAO is the only decider: it approves and rejects through Admission proposals and
 * removes members through Removal proposals (DataSpaceDao kinds 1 and 2); the space authority has no
 * on-chain power there.
 * Owner = Ownable2Step (a Safe), trusted: it sets the DAO once and configures spaces, which includes
 * choosing each space's authority and mode. It has no direct approve or mint function, but by
 * configuring a space with itself (or an address it controls) as authority it can approve any
 * number of addresses and so mint any number of DAO tokens. Its power is bounded only by being a
 * multisig whose transactions are public (SECURITY-GATES, J9).
 */
contract DataSpaceRegistry is Ownable2Step {
    enum Status { None, Pending, Approved, Rejected, Removed }
    enum AdmissionMode { Authority, Dao }

    struct Space {
        address authority;
        bytes32 agreementSha256;
        string agreementUri;
        AdmissionMode mode;
        bool enabled;
        string authorityDid;
    }

    struct Request {
        bytes32 spaceId;
        address applicant;
        bytes32 adhesionSha256;
        Status status;
        uint64 createdAt;
        uint64 decidedAt;
    }

    uint256 public constant MAX_JWT_BYTES = 16 * 1024;
    uint256 public constant MAX_URI_BYTES = 512;
    uint256 public constant MAX_REASON_BYTES = 1024;

    address public dao;
    uint256 public requestCount;
    /// @notice Number of spaces in which an address is currently Approved (INV7: burn only at 0).
    mapping(address => uint256) public approvedSpaceCount;
    /// @notice SHA-256 of the approval VC-JWT (or of the rejection's JWT) of a decided request.
    mapping(uint256 => bytes32) public decisionSha256;

    mapping(bytes32 => Space) private _spaces;
    mapping(uint256 => Request) private _requests;
    mapping(bytes32 => mapping(address => uint256)) private _requestOf;

    event SpaceConfigured(
        bytes32 indexed spaceId,
        address indexed authority,
        bytes32 agreementSha256,
        string agreementUri,
        AdmissionMode mode,
        string authorityDid,
        bool enabled
    );
    event DaoSet(address indexed dao);
    event AdhesionRequested(
        uint256 indexed id, bytes32 indexed spaceId, address indexed applicant, bytes32 adhesionSha256, string adhesionJwt
    );
    event AdhesionApproved(uint256 indexed id, bytes32 approvalSha256, string approvalJwt);
    event AdhesionRejected(uint256 indexed id, string reason, bytes32 approvalSha256, string approvalJwt);
    event MemberRemoved(uint256 indexed id, bytes32 indexed spaceId, address indexed member, string reason);

    error InvalidAddress();
    error InvalidAgreement();
    error StringTooLong();
    error DaoModeNeedsEmptyAuthorityDid();
    error DaoAlreadySet();
    error DaoNotSet();
    error SpaceNotEnabled();
    error AgreementMismatch();
    error AlreadyRequested(uint256 id);
    error EmptyJwt();
    error UnknownRequest();
    error NotPending();
    error NotApproved();
    error NotDecider();
    error ApprovalJwtRequired();

    constructor(address initialOwner) Ownable(initialOwner) {}

    modifier onlyDecider(bytes32 spaceId) {
        Space storage s = _spaces[spaceId];
        address decider = s.mode == AdmissionMode.Dao ? dao : s.authority;
        if (decider == address(0) || msg.sender != decider) revert NotDecider();
        _;
    }

    /// @notice Creates or updates a space. A space in Dao mode has no authorityDid (DAO executions
    /// approve with an empty approval JWT).
    function configureSpace(
        bytes32 spaceId,
        address authority,
        bytes32 agreementSha256,
        string calldata agreementUri,
        AdmissionMode mode,
        string calldata authorityDid,
        bool enabled
    ) external onlyOwner {
        if (spaceId == bytes32(0) || authority == address(0)) revert InvalidAddress();
        if (agreementSha256 == bytes32(0)) revert InvalidAgreement();
        if (bytes(agreementUri).length > MAX_URI_BYTES || bytes(authorityDid).length > MAX_URI_BYTES) {
            revert StringTooLong();
        }
        if (mode == AdmissionMode.Dao && bytes(authorityDid).length != 0) revert DaoModeNeedsEmptyAuthorityDid();
        _spaces[spaceId] = Space({
            authority: authority,
            agreementSha256: agreementSha256,
            agreementUri: agreementUri,
            mode: mode,
            enabled: enabled,
            authorityDid: authorityDid
        });
        emit SpaceConfigured(spaceId, authority, agreementSha256, agreementUri, mode, authorityDid, enabled);
    }

    /// @notice Sets the DAO token once; approvals need it (the token is minted on approval).
    function setDao(address dao_) external onlyOwner {
        if (dao != address(0)) revert DaoAlreadySet();
        if (dao_ == address(0)) revert InvalidAddress();
        dao = dao_;
        emit DaoSet(dao_);
    }

    /// @notice Requests adhesion to an enabled space with the signed adhesion VC-JWT, for the
    /// agreement version the space is configured with.
    function requestAdhesion(bytes32 spaceId, bytes32 agreementSha256, string calldata adhesionJwt)
        external
        returns (uint256 id)
    {
        Space storage s = _spaces[spaceId];
        if (!s.enabled) revert SpaceNotEnabled();
        if (agreementSha256 != s.agreementSha256) revert AgreementMismatch();
        uint256 len = bytes(adhesionJwt).length;
        if (len == 0) revert EmptyJwt();
        if (len > MAX_JWT_BYTES) revert StringTooLong();
        uint256 previous = _requestOf[spaceId][msg.sender];
        if (previous != 0) {
            Status st = _requests[previous].status;
            if (st == Status.Pending || st == Status.Approved) revert AlreadyRequested(previous);
        }
        id = ++requestCount;
        bytes32 sha = sha256(bytes(adhesionJwt));
        _requests[id] = Request({
            spaceId: spaceId,
            applicant: msg.sender,
            adhesionSha256: sha,
            status: Status.Pending,
            createdAt: SafeCast.toUint64(block.timestamp),
            decidedAt: 0
        });
        _requestOf[spaceId][msg.sender] = id;
        emit AdhesionRequested(id, spaceId, msg.sender, sha, adhesionJwt);
    }

    /// @notice Approves a pending request and mints the membership token. When the space has an
    /// authorityDid, the approval VC-JWT signed with the Authority's certificate key is required.
    function approve(uint256 id, string calldata approvalJwt) external onlyDecider(_spaceOf(id)) {
        Request storage r = _requests[id];
        if (r.status != Status.Pending) revert NotPending();
        uint256 len = bytes(approvalJwt).length;
        if (len > MAX_JWT_BYTES) revert StringTooLong();
        if (len == 0 && bytes(_spaces[r.spaceId].authorityDid).length != 0) revert ApprovalJwtRequired();
        address daoAddress = dao;
        if (daoAddress == address(0)) revert DaoNotSet();
        bytes32 sha = len == 0 ? bytes32(0) : sha256(bytes(approvalJwt));
        r.status = Status.Approved;
        r.decidedAt = SafeCast.toUint64(block.timestamp);
        decisionSha256[id] = sha;
        approvedSpaceCount[r.applicant] += 1;
        emit AdhesionApproved(id, sha, approvalJwt);
        IDataSpaceDaoMembership(daoAddress).mintOnAdmission(r.applicant);
    }

    /// @notice Rejects a pending request (nothing was minted for it). The applicant may ask again.
    function reject(uint256 id, string calldata reason, string calldata approvalJwt)
        external
        onlyDecider(_spaceOf(id))
    {
        Request storage r = _requests[id];
        if (r.status != Status.Pending) revert NotPending();
        uint256 len = bytes(approvalJwt).length;
        if (len > MAX_JWT_BYTES || bytes(reason).length > MAX_REASON_BYTES) revert StringTooLong();
        bytes32 sha = len == 0 ? bytes32(0) : sha256(bytes(approvalJwt));
        r.status = Status.Rejected;
        r.decidedAt = SafeCast.toUint64(block.timestamp);
        decisionSha256[id] = sha;
        emit AdhesionRejected(id, reason, sha, approvalJwt);
    }

    /// @notice Removes an approved member from a space; its DAO tokens are burned only when it is
    /// no longer Approved in any other space (J19, INV7).
    function remove(bytes32 spaceId, address member, string calldata reason) external onlyDecider(spaceId) {
        if (bytes(reason).length > MAX_REASON_BYTES) revert StringTooLong();
        uint256 id = _requestOf[spaceId][member];
        Request storage r = _requests[id];
        if (id == 0 || r.status != Status.Approved) revert NotApproved();
        r.status = Status.Removed;
        r.decidedAt = SafeCast.toUint64(block.timestamp);
        uint256 remaining = approvedSpaceCount[member] - 1;
        approvedSpaceCount[member] = remaining;
        emit MemberRemoved(id, spaceId, member, reason);
        if (remaining == 0) IDataSpaceDaoMembership(dao).burnAllOnRemoval(member);
    }

    function isApproved(bytes32 spaceId, address member) external view returns (bool) {
        uint256 id = _requestOf[spaceId][member];
        return id != 0 && _requests[id].status == Status.Approved;
    }

    /// @notice The latest request id of `member` for `spaceId` (0 = none).
    function requestOf(bytes32 spaceId, address member) external view returns (uint256) {
        return _requestOf[spaceId][member];
    }

    function getSpace(bytes32 spaceId) external view returns (Space memory) {
        return _spaces[spaceId];
    }

    function getRequest(uint256 id) external view returns (Request memory) {
        return _requests[id];
    }

    function _spaceOf(uint256 id) private view returns (bytes32) {
        if (id == 0 || id > requestCount) revert UnknownRequest();
        return _requests[id].spaceId;
    }
}
