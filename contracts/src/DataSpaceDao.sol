// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Checkpoints} from "@openzeppelin/contracts/utils/structs/Checkpoints.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

/// @notice The registry calls the DAO makes when an Admission proposal is executed (§5.3).
interface IDataSpaceRegistryDecider {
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

    function getRequest(uint256 id) external view returns (Request memory);
    function getSpace(bytes32 spaceId) external view returns (Space memory);
    function isApproved(bytes32 spaceId, address member) external view returns (bool);
    function approve(uint256 id, string calldata approvalJwt) external;
    function reject(uint256 id, string calldata reason, string calldata approvalJwt) external;
    function remove(bytes32 spaceId, address member, string calldata reason) external;
}

/**
 * @title DataSpaceDao
 * @notice Josep's DAO made real (§5.3, D14): an integer membership token (decimals 0) minted by the
 * DataSpaceRegistry on admission and burned on removal, his multi-option proposals with durations
 * in seconds, and one vote per address holding at least one token at the proposal snapshot.
 * Admission proposals (kind 1) decide adhesion requests, and Removal proposals (kind 2) remove
 * members, of spaces in Dao admission mode (in that mode the DAO is the space's only decider).
 * Decision proposals (kinds 1 and 2) last at least MIN_DECISION_DURATION, and each request / member
 * has at most one open decision proposal, so a quick proposal cannot pre-empt the members' vote;
 * an Admission proposal nobody voted on leaves the request Pending (J7/J8).
 * Nobody but the registry mints or burns; the owner can only switch token transfers on or off (J6).
 */
contract DataSpaceDao is Ownable2Step {
    using Checkpoints for Checkpoints.Trace208;

    uint8 public constant KIND_POLL = 0;
    uint8 public constant KIND_ADMISSION = 1;
    uint8 public constant KIND_REMOVAL = 2;
    uint256 public constant MAX_OPTIONS = 10;
    uint256 public constant MAX_OPTION_BYTES = 100;
    uint256 public constant MAX_TITLE_BYTES = 200;

    string public name;
    string public symbol;
    uint8 public constant decimals = 0;

    address public immutable registry;
    uint256 public immutable mintAmount;
    uint64 public immutable MIN_DURATION;
    uint64 public immutable MAX_DURATION;
    /// @notice Minimum duration of Admission and Removal proposals (members must be able to react).
    uint64 public immutable MIN_DECISION_DURATION;
    uint16 public immutable quorumBps;

    bool public transfersEnabled = true;

    struct Proposal {
        address creator;
        uint64 start;
        uint64 end;
        uint48 snapshot;
        uint8 kind;
        bool executed;
        uint256 requestId;
        string title;
        string[] options;
        uint256[] tally;
        uint256 turnout;
    }

    struct Removal {
        bytes32 spaceId;
        address member;
    }

    uint256 public proposalCount;
    /// @notice The open (not yet executed) Admission proposal of a request, 0 = none.
    mapping(uint256 => uint256) public openAdmissionOf;
    /// @notice The open Removal proposal of keccak256(abi.encode(spaceId, member)), 0 = none.
    mapping(bytes32 => uint256) public openRemovalOf;

    mapping(uint256 => Proposal) private _proposals;
    mapping(uint256 => Removal) private _removals;
    mapping(uint256 => mapping(address => bool)) private _voted;
    mapping(address => Checkpoints.Trace208) private _balances;
    Checkpoints.Trace208 private _supply;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event TransfersEnabled(bool enabled);
    event ProposalCreated(
        uint256 indexed id,
        address indexed creator,
        string title,
        string[] options,
        uint64 start,
        uint64 end,
        uint8 kind,
        bytes payload
    );
    event Voted(uint256 indexed id, address indexed voter, uint8 option);
    event Executed(uint256 indexed id, bool approved);

    error OnlyRegistry();
    error InvalidConfig();
    error TransfersDisabled();
    error InvalidAddress();
    error InsufficientBalance();
    error NotHolder();
    error InvalidTitle();
    error InvalidOptions();
    error InvalidDuration();
    error InvalidKind();
    error InvalidPayload();
    error NotDaoAdmission();
    error NotDaoRemoval();
    error DecisionOpen(uint256 proposalId);
    error UnknownProposal();
    error VotingClosed();
    error VotingOpen();
    error InvalidOption();
    error AlreadyVoted();
    error NoVotingPower();
    error NotAdmission();
    error AlreadyExecuted();
    error FutureLookup();

    constructor(
        string memory name_,
        string memory symbol_,
        address registry_,
        address initialOwner,
        uint256 mintAmount_,
        uint64 minDuration,
        uint64 maxDuration,
        uint16 quorumBps_,
        uint64 minDecisionDuration
    ) Ownable(initialOwner) {
        if (registry_ == address(0) || mintAmount_ == 0 || minDuration == 0 || maxDuration < minDuration) {
            revert InvalidConfig();
        }
        if (minDecisionDuration < minDuration || minDecisionDuration > maxDuration) revert InvalidConfig();
        if (quorumBps_ > 10_000) revert InvalidConfig();
        name = name_;
        symbol = symbol_;
        registry = registry_;
        mintAmount = mintAmount_;
        MIN_DURATION = minDuration;
        MAX_DURATION = maxDuration;
        MIN_DECISION_DURATION = minDecisionDuration;
        quorumBps = quorumBps_;
    }

    modifier onlyRegistry() {
        if (msg.sender != registry) revert OnlyRegistry();
        _;
    }

    // ---------------------------------------------------------------- token

    function totalSupply() external view returns (uint256) {
        return _supply.latest();
    }

    function balanceOf(address account) public view returns (uint256) {
        return _balances[account].latest();
    }

    /// @notice Balance at the end of block `blockNumber` (must be in the past).
    function balanceAt(address account, uint256 blockNumber) public view returns (uint256) {
        if (blockNumber >= block.number) revert FutureLookup();
        return _balances[account].upperLookupRecent(SafeCast.toUint48(blockNumber));
    }

    /// @notice Total supply at the end of block `blockNumber` (must be in the past).
    function supplyAt(uint256 blockNumber) public view returns (uint256) {
        if (blockNumber >= block.number) revert FutureLookup();
        return _supply.upperLookupRecent(SafeCast.toUint48(blockNumber));
    }

    function mintOnAdmission(address to) external onlyRegistry {
        if (to == address(0)) revert InvalidAddress();
        _move(address(0), to, mintAmount);
    }

    function burnAllOnRemoval(address from) external onlyRegistry {
        uint256 amount = balanceOf(from);
        if (amount != 0) _move(from, address(0), amount);
    }

    function transfer(address to, uint256 n) external returns (bool) {
        if (!transfersEnabled) revert TransfersDisabled();
        if (to == address(0)) revert InvalidAddress();
        if (balanceOf(msg.sender) < n) revert InsufficientBalance();
        _move(msg.sender, to, n);
        return true;
    }

    function setTransfersEnabled(bool enabled) external onlyOwner {
        transfersEnabled = enabled;
        emit TransfersEnabled(enabled);
    }

    function _move(address from, address to, uint256 n) private {
        uint48 key = SafeCast.toUint48(block.number);
        if (from == address(0)) {
            _supply.push(key, SafeCast.toUint208(_supply.latest() + n));
        } else {
            _balances[from].push(key, SafeCast.toUint208(_balances[from].latest() - n));
        }
        if (to == address(0)) {
            _supply.push(key, SafeCast.toUint208(_supply.latest() - n));
        } else {
            _balances[to].push(key, SafeCast.toUint208(_balances[to].latest() + n));
        }
        emit Transfer(from, to, n);
    }

    // ---------------------------------------------------------------- proposals

    /// @notice Creates a proposal (token holders only, J28). Kind 0 = Poll (his free options);
    /// kind 1 = Admission: payload = abi.encode(requestId) of a Pending request in a Dao-mode
    /// space, options exactly ["Approve", "Reject"]; kind 2 = Removal: payload =
    /// abi.encode(spaceId, member) of an Approved member of a Dao-mode space, options exactly
    /// ["Remove", "Keep"]. Kinds 1 and 2 last at least MIN_DECISION_DURATION and only one may be
    /// open per request / member.
    function createProposal(
        string calldata title,
        string[] calldata options,
        uint64 durationSeconds,
        uint8 kind,
        bytes calldata payload
    ) external returns (uint256 id) {
        if (balanceOf(msg.sender) == 0) revert NotHolder();
        _checkText(title, options);
        if (kind > KIND_REMOVAL) revert InvalidKind();
        uint64 minimum = kind == KIND_POLL ? MIN_DURATION : MIN_DECISION_DURATION;
        if (durationSeconds < minimum || durationSeconds > MAX_DURATION) revert InvalidDuration();

        id = ++proposalCount;
        uint256 requestId = _checkKind(id, options, kind, payload);
        Proposal storage p = _proposals[id];
        p.creator = msg.sender;
        p.start = SafeCast.toUint64(block.timestamp);
        p.end = SafeCast.toUint64(block.timestamp) + durationSeconds;
        p.snapshot = SafeCast.toUint48(block.number - 1);
        p.kind = kind;
        p.requestId = requestId;
        p.title = title;
        for (uint256 i = 0; i < options.length; i++) {
            p.options.push(options[i]);
            p.tally.push(0);
        }
        emit ProposalCreated(id, msg.sender, title, options, p.start, p.end, kind, payload);
    }

    function _checkText(string calldata title, string[] calldata options) private pure {
        uint256 titleLen = bytes(title).length;
        if (titleLen == 0 || titleLen > MAX_TITLE_BYTES) revert InvalidTitle();
        uint256 n = options.length;
        if (n < 2 || n > MAX_OPTIONS) revert InvalidOptions();
        for (uint256 i = 0; i < n; i++) {
            uint256 len = bytes(options[i]).length;
            if (len == 0 || len > MAX_OPTION_BYTES) revert InvalidOptions();
        }
    }

    /// Checks the kind and payload and reserves the request / member for proposal `id`.
    function _checkKind(uint256 id, string[] calldata options, uint8 kind, bytes calldata payload)
        private
        returns (uint256 requestId)
    {
        if (kind == KIND_POLL) {
            if (payload.length != 0) revert InvalidPayload();
            return 0;
        }
        IDataSpaceRegistryDecider reg = IDataSpaceRegistryDecider(registry);
        if (kind == KIND_ADMISSION) {
            if (payload.length != 32) revert InvalidPayload();
            requestId = abi.decode(payload, (uint256));
            _checkOptions(options, "Approve", "Reject");
            IDataSpaceRegistryDecider.Request memory r = reg.getRequest(requestId);
            if (r.status != IDataSpaceRegistryDecider.Status.Pending) revert NotDaoAdmission();
            if (reg.getSpace(r.spaceId).mode != IDataSpaceRegistryDecider.AdmissionMode.Dao) revert NotDaoAdmission();
            uint256 open = openAdmissionOf[requestId];
            if (open != 0) revert DecisionOpen(open);
            openAdmissionOf[requestId] = id;
            return requestId;
        }
        if (payload.length != 64) revert InvalidPayload();
        (bytes32 spaceId, address member) = abi.decode(payload, (bytes32, address));
        _checkOptions(options, "Remove", "Keep");
        if (reg.getSpace(spaceId).mode != IDataSpaceRegistryDecider.AdmissionMode.Dao) revert NotDaoRemoval();
        if (!reg.isApproved(spaceId, member)) revert NotDaoRemoval();
        bytes32 target = keccak256(abi.encode(spaceId, member));
        uint256 openRemoval = openRemovalOf[target];
        if (openRemoval != 0) revert DecisionOpen(openRemoval);
        openRemovalOf[target] = id;
        _removals[id] = Removal({spaceId: spaceId, member: member});
        return 0;
    }

    function _checkOptions(string[] calldata options, string memory first, string memory second) private pure {
        if (
            options.length != 2 || keccak256(bytes(options[0])) != keccak256(bytes(first))
                || keccak256(bytes(options[1])) != keccak256(bytes(second))
        ) revert InvalidOptions();
    }

    /// @notice One vote per address holding at least one token at the proposal's snapshot block.
    function vote(uint256 id, uint8 option) external {
        Proposal storage p = _proposal(id);
        if (block.timestamp >= p.end) revert VotingClosed();
        if (option >= p.options.length) revert InvalidOption();
        if (_voted[id][msg.sender]) revert AlreadyVoted();
        if (_balances[msg.sender].upperLookupRecent(p.snapshot) == 0) revert NoVotingPower();
        _voted[id][msg.sender] = true;
        p.tally[option] += 1;
        p.turnout += 1;
        emit Voted(id, msg.sender, option);
    }

    /// @notice Executes an Admission or Removal proposal after its end. The first option (Approve /
    /// Remove) wins when it has more votes than the second and the turnout reaches quorumBps of the
    /// supply at the snapshot. Admission: approved → registry.approve; voted down → registry.reject;
    /// nobody voted → the request stays Pending (a new proposal may be opened). Removal: approved →
    /// registry.remove; otherwise nothing. When the request / member is no longer decidable by the
    /// DAO (space switched to Authority mode, already decided), nothing is called. Anyone may execute.
    function execute(uint256 id) external {
        Proposal storage p = _proposal(id);
        if (p.kind == KIND_POLL) revert NotAdmission();
        if (block.timestamp < p.end) revert VotingOpen();
        if (p.executed) revert AlreadyExecuted();
        p.executed = true;
        uint256 supply = _supply.upperLookupRecent(p.snapshot);
        bool passed = p.tally[0] > p.tally[1] && p.turnout * 10_000 >= uint256(quorumBps) * supply;
        IDataSpaceRegistryDecider reg = IDataSpaceRegistryDecider(registry);
        if (p.kind == KIND_ADMISSION) {
            uint256 requestId = p.requestId;
            delete openAdmissionOf[requestId];
            IDataSpaceRegistryDecider.Request memory r = reg.getRequest(requestId);
            bool decidable = r.status == IDataSpaceRegistryDecider.Status.Pending
                && reg.getSpace(r.spaceId).mode == IDataSpaceRegistryDecider.AdmissionMode.Dao;
            bool approve_ = decidable && passed;
            emit Executed(id, approve_);
            if (!decidable || p.turnout == 0) return;
            if (approve_) {
                reg.approve(requestId, "");
            } else {
                reg.reject(requestId, "Rejected by DAO vote", "");
            }
            return;
        }
        Removal memory m = _removals[id];
        delete openRemovalOf[keccak256(abi.encode(m.spaceId, m.member))];
        bool remove_ = passed && reg.getSpace(m.spaceId).mode == IDataSpaceRegistryDecider.AdmissionMode.Dao
            && reg.isApproved(m.spaceId, m.member);
        emit Executed(id, remove_);
        if (remove_) reg.remove(m.spaceId, m.member, "Removed by DAO vote");
    }

    /// @notice The space and member of a Removal proposal (zero for other kinds).
    function removalOf(uint256 id) external view returns (bytes32 spaceId, address member) {
        Removal memory m = _removals[_proposalId(id)];
        return (m.spaceId, m.member);
    }

    function hasVoted(uint256 id, address account) external view returns (bool) {
        return _voted[id][account];
    }

    function results(uint256 id) external view returns (uint256[] memory) {
        return _proposal(id).tally;
    }

    function getProposal(uint256 id)
        external
        view
        returns (
            address creator,
            string memory title,
            string[] memory options,
            uint64 start,
            uint64 end,
            uint48 snapshot,
            uint8 kind,
            uint256 requestId,
            bool executed,
            uint256 turnout
        )
    {
        Proposal storage p = _proposal(id);
        return (p.creator, p.title, p.options, p.start, p.end, p.snapshot, p.kind, p.requestId, p.executed, p.turnout);
    }

    function _proposal(uint256 id) private view returns (Proposal storage p) {
        return _proposals[_proposalId(id)];
    }

    function _proposalId(uint256 id) private view returns (uint256) {
        if (id == 0 || id > proposalCount) revert UnknownProposal();
        return id;
    }
}
