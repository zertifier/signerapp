// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {DataSpaceRegistry} from "../src/DataSpaceRegistry.sol";
import {DataSpaceDao} from "../src/DataSpaceDao.sol";

/// Drives the registry and the DAO with random members, spaces and callers, and records any
/// observation that breaks §5.4 INV2–INV7 in ghost flags (INV1 is checked on the state).
contract Handler is Test {
    DataSpaceRegistry public registry;
    DataSpaceDao public dao;
    address public authority;
    address[] public actors;
    bytes32[] public spaces;
    bytes32 public constant AGREEMENT = keccak256("agreement");

    // Ghosts.
    uint256 public expectedSupply;
    bool public unauthorisedMint;
    bool public doubleVote;
    bool public voteWithoutSnapshotPower;
    bool public badTransition;
    bool public nonDeciderDecided;
    bool public burnWhileApprovedElsewhere;
    bool public tallyMismatch;
    mapping(uint256 => DataSpaceRegistry.Status) public lastStatus;
    mapping(uint256 => mapping(address => bool)) public ghostVoted;
    mapping(uint256 => uint256) public ghostVotes;

    constructor(DataSpaceRegistry registry_, DataSpaceDao dao_, address authority_, bytes32[] memory spaces_) {
        registry = registry_;
        dao = dao_;
        authority = authority_;
        spaces = spaces_;
        for (uint256 i = 0; i < 5; i++) actors.push(makeAddr(string(abi.encodePacked("actor", vm.toString(i)))));
        actors.push(authority_);
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    function _actor(uint256 seed) internal view returns (address) {
        return actors[seed % actors.length];
    }

    function _space(uint256 seed) internal view returns (bytes32) {
        return spaces[seed % spaces.length];
    }

    function _decider(bytes32 space) internal view returns (address) {
        DataSpaceRegistry.Space memory s = registry.getSpace(space);
        return s.mode == DataSpaceRegistry.AdmissionMode.Dao ? address(dao) : s.authority;
    }

    function _checkTransition(uint256 id) internal {
        DataSpaceRegistry.Status prev = lastStatus[id];
        DataSpaceRegistry.Status next = registry.getRequest(id).status;
        if (prev != next) {
            bool ok = (prev == DataSpaceRegistry.Status.None && next == DataSpaceRegistry.Status.Pending)
                || (prev == DataSpaceRegistry.Status.Pending && next == DataSpaceRegistry.Status.Approved)
                || (prev == DataSpaceRegistry.Status.Pending && next == DataSpaceRegistry.Status.Rejected)
                || (prev == DataSpaceRegistry.Status.Approved && next == DataSpaceRegistry.Status.Removed);
            if (!ok) badTransition = true;
            lastStatus[id] = next;
        }
    }

    function _checkAll() internal {
        uint256 n = registry.requestCount();
        for (uint256 id = 1; id <= n; id++) _checkTransition(id);
    }

    function advance(uint8 secs) external {
        vm.roll(block.number + 1);
        vm.warp(block.timestamp + uint256(secs) + 1);
    }

    function request(uint256 actorSeed, uint256 spaceSeed) external {
        address who = _actor(actorSeed);
        vm.prank(who);
        try registry.requestAdhesion(_space(spaceSeed), AGREEMENT, "eyJ.eyJ.sig") returns (uint256) {} catch {}
        _checkAll();
    }

    function approve(uint256 idSeed, uint256 callerSeed, bool asDecider) external {
        uint256 n = registry.requestCount();
        if (n == 0) return;
        uint256 id = idSeed % n + 1;
        DataSpaceRegistry.Request memory r = registry.getRequest(id);
        address decider = _decider(r.spaceId);
        address caller = asDecider ? decider : _actor(callerSeed);
        uint256 before = dao.balanceOf(r.applicant);
        vm.prank(caller);
        try registry.approve(id, "eyJ.approval.sig") {
            if (caller != decider) nonDeciderDecided = true;
            expectedSupply += dao.balanceOf(r.applicant) - before;
            if (dao.balanceOf(r.applicant) - before != dao.mintAmount()) unauthorisedMint = true;
        } catch {}
        _checkAll();
    }

    function reject(uint256 idSeed, uint256 callerSeed, bool asDecider) external {
        uint256 n = registry.requestCount();
        if (n == 0) return;
        uint256 id = idSeed % n + 1;
        address decider = _decider(registry.getRequest(id).spaceId);
        address caller = asDecider ? decider : _actor(callerSeed);
        vm.prank(caller);
        try registry.reject(id, "no", "") {
            if (caller != decider) nonDeciderDecided = true;
        } catch {}
        _checkAll();
    }

    function remove(uint256 actorSeed, uint256 spaceSeed, uint256 callerSeed, bool asDecider) external {
        address member = _actor(actorSeed);
        bytes32 space = _space(spaceSeed);
        address decider = _decider(space);
        address caller = asDecider ? decider : _actor(callerSeed);
        uint256 before = dao.balanceOf(member);
        bool approvedElsewhere;
        for (uint256 i = 0; i < spaces.length; i++) {
            if (spaces[i] != space && registry.isApproved(spaces[i], member)) approvedElsewhere = true;
        }
        vm.prank(caller);
        try registry.remove(space, member, "removed") {
            if (caller != decider) nonDeciderDecided = true;
            uint256 afterBal = dao.balanceOf(member);
            if (approvedElsewhere && afterBal != before) burnWhileApprovedElsewhere = true;
            expectedSupply -= before - afterBal;
        } catch {}
        _checkAll();
    }

    function transfer(uint256 fromSeed, uint256 toSeed, uint256 amount) external {
        address from = _actor(fromSeed);
        uint256 bal = dao.balanceOf(from);
        uint256 n = bal == 0 ? 0 : amount % (bal + 1);
        vm.prank(from);
        try dao.transfer(_actor(toSeed), n) {} catch {}
    }

    function tryMint(uint256 callerSeed, uint256 toSeed) external {
        vm.prank(_actor(callerSeed));
        try dao.mintOnAdmission(_actor(toSeed)) {
            unauthorisedMint = true;
        } catch {}
        vm.prank(_actor(callerSeed));
        try dao.burnAllOnRemoval(_actor(toSeed)) {
            unauthorisedMint = true;
        } catch {}
    }

    function createPoll(uint256 actorSeed, uint8 duration) external {
        string[] memory options = new string[](2);
        options[0] = "A";
        options[1] = "B";
        vm.prank(_actor(actorSeed));
        try dao.createProposal("poll", options, uint64(duration) + 10, 0, "") returns (uint256) {} catch {}
    }

    function vote(uint256 idSeed, uint256 actorSeed, uint8 option) external {
        uint256 n = dao.proposalCount();
        if (n == 0) return;
        uint256 id = idSeed % n + 1;
        address who = _actor(actorSeed);
        (,,,,, uint48 snapshot,,,,) = dao.getProposal(id);
        vm.prank(who);
        try dao.vote(id, option % 2) {
            if (ghostVoted[id][who]) doubleVote = true;
            ghostVoted[id][who] = true;
            ghostVotes[id] += 1;
            if (dao.balanceAt(who, snapshot) == 0) voteWithoutSnapshotPower = true;
        } catch {}
        uint256[] memory tally = dao.results(id);
        (,,,,,,,,, uint256 turnout) = dao.getProposal(id);
        if (tally[0] + tally[1] != ghostVotes[id] || turnout != ghostVotes[id]) tallyMismatch = true;
    }
}

contract InvariantsTest is Test {
    DataSpaceRegistry internal registry;
    DataSpaceDao internal dao;
    Handler internal handler;
    address internal owner = makeAddr("owner");
    address internal authority = makeAddr("authority");

    function setUp() public {
        vm.roll(10);
        vm.warp(1_800_000_000);
        registry = new DataSpaceRegistry(owner);
        dao = new DataSpaceDao("EMPOWER-X DAO", "EMPX-DAO", address(registry), owner, 1, 10, 365 days, 0, 1 days);
        bytes32[] memory spaces = new bytes32[](3);
        spaces[0] = bytes32("empower-x");
        spaces[1] = bytes32("regenag-x");
        spaces[2] = bytes32("dao-space");
        vm.startPrank(owner);
        registry.setDao(address(dao));
        registry.configureSpace(spaces[0], authority, keccak256("agreement"), "", DataSpaceRegistry.AdmissionMode.Authority, "did:web:a.example", true);
        registry.configureSpace(spaces[1], authority, keccak256("agreement"), "", DataSpaceRegistry.AdmissionMode.Authority, "", true);
        registry.configureSpace(spaces[2], authority, keccak256("agreement"), "", DataSpaceRegistry.AdmissionMode.Dao, "", true);
        vm.stopPrank();
        handler = new Handler(registry, dao, authority, spaces);
        targetContract(address(handler));
    }

    /// INV1: total supply equals the sum of balances (every holder is a handler actor).
    function invariant_INV1_supplyEqualsSumOfBalances() public view {
        uint256 sum;
        for (uint256 i = 0; i < handler.actorCount(); i++) sum += dao.balanceOf(handler.actors(i));
        assertEq(dao.totalSupply(), sum);
    }

    /// INV2: only the registry mints and burns (supply moves only with approvals and removals).
    function invariant_INV2_onlyRegistryMintsOrBurns() public view {
        assertFalse(handler.unauthorisedMint());
        assertEq(dao.totalSupply(), handler.expectedSupply());
    }

    /// INV3: one vote per address per proposal; tallies equal the votes cast.
    function invariant_INV3_oneVotePerAddress() public view {
        assertFalse(handler.doubleVote());
        assertFalse(handler.tallyMismatch());
    }

    /// INV4: a vote counts only with a token at the proposal's snapshot.
    function invariant_INV4_voteWeightUsesSnapshot() public view {
        assertFalse(handler.voteWithoutSnapshotPower());
    }

    /// INV5: request status moves only None→Pending→{Approved→Removed | Rejected}.
    function invariant_INV5_statusTransitions() public view {
        assertFalse(handler.badTransition());
    }

    /// INV6: only the space's decider approves, rejects or removes.
    function invariant_INV6_onlyDeciderDecides() public view {
        assertFalse(handler.nonDeciderDecided());
    }

    /// INV7: tokens are burned only when the member has no other Approved space.
    function invariant_INV7_burnOnlyWithoutOtherSpace() public view {
        assertFalse(handler.burnWhileApprovedElsewhere());
    }
}
