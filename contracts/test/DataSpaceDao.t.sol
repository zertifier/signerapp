// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Base} from "./Base.t.sol";
import {DataSpaceRegistry} from "../src/DataSpaceRegistry.sol";
import {DataSpaceDao} from "../src/DataSpaceDao.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract DataSpaceDaoTest is Base {
    event Transfer(address indexed from, address indexed to, uint256 value);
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

    function _poll(address who, uint64 duration) internal returns (uint256 id) {
        vm.prank(who);
        id = dao.createProposal("Budget 2027", _options2(), duration, 0, "");
    }

    // ------------------------------------------------------------ deployment and token

    function test_metadataAndConfig() public view {
        assertEq(dao.name(), "EMPOWER-X DAO");
        assertEq(dao.symbol(), "EMPX-DAO");
        assertEq(dao.decimals(), 0);
        assertEq(dao.registry(), address(registry));
        assertEq(dao.mintAmount(), 1);
        assertEq(dao.MIN_DURATION(), MIN_D);
        assertEq(dao.MAX_DURATION(), MAX_D);
        assertEq(dao.MIN_DECISION_DURATION(), MIN_DEC);
        assertEq(dao.quorumBps(), 0);
        assertTrue(dao.transfersEnabled());
        assertEq(dao.owner(), owner);
    }

    function test_constructorGuards() public {
        vm.expectRevert(DataSpaceDao.InvalidConfig.selector);
        new DataSpaceDao("x", "x", address(registry), owner, 0, 10, 20, 0, 10);
        vm.expectRevert(DataSpaceDao.InvalidConfig.selector);
        new DataSpaceDao("x", "x", address(registry), owner, 1, 0, 20, 0, 10);
        vm.expectRevert(DataSpaceDao.InvalidConfig.selector);
        new DataSpaceDao("x", "x", address(registry), owner, 1, 30, 20, 0, 30);
        vm.expectRevert(DataSpaceDao.InvalidConfig.selector);
        new DataSpaceDao("x", "x", address(registry), owner, 1, 10, 20, 10_001, 10);
        // The decision minimum lies within [minDuration, maxDuration].
        vm.expectRevert(DataSpaceDao.InvalidConfig.selector);
        new DataSpaceDao("x", "x", address(registry), owner, 1, 10, 20, 0, 9);
        vm.expectRevert(DataSpaceDao.InvalidConfig.selector);
        new DataSpaceDao("x", "x", address(registry), owner, 1, 10, 20, 0, 21);
    }

    /// INV2 (unit): nobody but the registry mints or burns, the owner included.
    function test_onlyRegistryMintsAndBurns() public {
        address[3] memory who = [owner, authority, alice];
        for (uint256 i = 0; i < who.length; i++) {
            vm.startPrank(who[i]);
            vm.expectRevert(DataSpaceDao.OnlyRegistry.selector);
            dao.mintOnAdmission(who[i]);
            vm.expectRevert(DataSpaceDao.OnlyRegistry.selector);
            dao.burnAllOnRemoval(who[i]);
            vm.stopPrank();
        }
        vm.prank(address(registry));
        vm.expectRevert(DataSpaceDao.InvalidAddress.selector);
        dao.mintOnAdmission(address(0));
        // Burning an empty account is a no-op.
        vm.prank(address(registry));
        dao.burnAllOnRemoval(carol);
        assertEq(dao.totalSupply(), 0);
    }

    function test_mintAmountFromDeployment() public {
        DataSpaceRegistry reg = new DataSpaceRegistry(owner);
        DataSpaceDao big = new DataSpaceDao("D", "D", address(reg), owner, 3, MIN_D, MAX_D, 0, MIN_DEC);
        vm.startPrank(owner);
        reg.setDao(address(big));
        reg.configureSpace(EMPX, authority, AGREEMENT, "", DataSpaceRegistry.AdmissionMode.Authority, "", true);
        vm.stopPrank();
        vm.prank(alice);
        uint256 id = reg.requestAdhesion(EMPX, AGREEMENT, ADHESION_JWT);
        vm.expectEmit(true, true, false, true, address(big));
        emit Transfer(address(0), alice, 3);
        vm.prank(authority);
        reg.approve(id, "");
        assertEq(big.balanceOf(alice), 3);
    }

    function test_transfer() public {
        _admit(alice);
        vm.expectEmit(true, true, false, true, address(dao));
        emit Transfer(alice, bob, 1);
        vm.prank(alice);
        assertTrue(dao.transfer(bob, 1));
        assertEq(dao.balanceOf(alice), 0);
        assertEq(dao.balanceOf(bob), 1);
        assertEq(dao.totalSupply(), 1);
        vm.startPrank(bob);
        vm.expectRevert(DataSpaceDao.InsufficientBalance.selector);
        dao.transfer(alice, 2);
        vm.expectRevert(DataSpaceDao.InvalidAddress.selector);
        dao.transfer(address(0), 1);
        vm.stopPrank();
    }

    function test_transfersCanBeDisabledByOwnerOnly() public {
        _admit(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        dao.setTransfersEnabled(false);
        vm.prank(owner);
        dao.setTransfersEnabled(false);
        vm.prank(alice);
        vm.expectRevert(DataSpaceDao.TransfersDisabled.selector);
        dao.transfer(bob, 1);
        vm.prank(owner);
        dao.setTransfersEnabled(true);
        vm.prank(alice);
        dao.transfer(bob, 1);
    }

    function test_historyLookups() public {
        uint256 b0 = block.number;
        _admit(alice);
        _advance(5);
        uint256 b1 = block.number;
        vm.prank(alice);
        dao.transfer(bob, 1);
        _advance(5);
        assertEq(dao.balanceAt(alice, b0 - 1), 0);
        assertEq(dao.balanceAt(alice, b0), 1);
        assertEq(dao.balanceAt(alice, b1), 0);
        assertEq(dao.balanceAt(bob, b1), 1);
        assertEq(dao.supplyAt(b0 - 1), 0);
        assertEq(dao.supplyAt(b1), 1);
        vm.expectRevert(DataSpaceDao.FutureLookup.selector);
        dao.balanceAt(alice, block.number);
        vm.expectRevert(DataSpaceDao.FutureLookup.selector);
        dao.supplyAt(block.number);
    }

    // ------------------------------------------------------------ proposals

    function test_createPoll_emitsAndStores() public {
        _admit(alice);
        _advance(1);
        vm.expectEmit(true, true, false, true, address(dao));
        emit ProposalCreated(1, alice, "Budget 2027", _options2(), uint64(block.timestamp), uint64(block.timestamp + 60), 0, "");
        uint256 id = _poll(alice, 60);
        assertEq(id, 1);
        assertEq(dao.proposalCount(), 1);
        (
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
        ) = dao.getProposal(id);
        assertEq(creator, alice);
        assertEq(title, "Budget 2027");
        assertEq(options.length, 2);
        assertEq(options[1], "No");
        assertEq(end - start, 60);
        assertEq(snapshot, block.number - 1);
        assertEq(kind, 0);
        assertEq(requestId, 0);
        assertFalse(executed);
        assertEq(turnout, 0);
        uint256[] memory tally = dao.results(id);
        assertEq(tally.length, 2);
    }

    /// N-D1: a non-holder cannot create a proposal (J28).
    function test_ND1_nonHolderCannotCreate() public {
        vm.prank(mallory);
        vm.expectRevert(DataSpaceDao.NotHolder.selector);
        dao.createProposal("t", _options2(), 60, 0, "");
        vm.prank(owner);
        vm.expectRevert(DataSpaceDao.NotHolder.selector);
        dao.createProposal("t", _options2(), 60, 0, "");
    }

    function test_createProposal_validation() public {
        _admit(alice);
        string[] memory one = new string[](1);
        one[0] = "only";
        string[] memory eleven = new string[](11);
        for (uint256 i = 0; i < 11; i++) eleven[i] = "o";
        string[] memory emptyOpt = _options2();
        emptyOpt[1] = "";
        string[] memory longOpt = _options2();
        longOpt[0] = string(new bytes(101));
        vm.startPrank(alice);
        vm.expectRevert(DataSpaceDao.InvalidTitle.selector);
        dao.createProposal("", _options2(), 60, 0, "");
        vm.expectRevert(DataSpaceDao.InvalidTitle.selector);
        dao.createProposal(string(new bytes(201)), _options2(), 60, 0, "");
        vm.expectRevert(DataSpaceDao.InvalidOptions.selector);
        dao.createProposal("t", one, 60, 0, "");
        vm.expectRevert(DataSpaceDao.InvalidOptions.selector);
        dao.createProposal("t", eleven, 60, 0, "");
        vm.expectRevert(DataSpaceDao.InvalidOptions.selector);
        dao.createProposal("t", emptyOpt, 60, 0, "");
        vm.expectRevert(DataSpaceDao.InvalidOptions.selector);
        dao.createProposal("t", longOpt, 60, 0, "");
        vm.expectRevert(DataSpaceDao.InvalidDuration.selector);
        dao.createProposal("t", _options2(), MIN_D - 1, 0, "");
        vm.expectRevert(DataSpaceDao.InvalidDuration.selector);
        dao.createProposal("t", _options2(), MAX_D + 1, 0, "");
        vm.expectRevert(DataSpaceDao.InvalidKind.selector);
        dao.createProposal("t", _options2(), 60, 3, "");
        vm.expectRevert(DataSpaceDao.InvalidPayload.selector);
        dao.createProposal("t", _options2(), 60, 0, abi.encode(uint256(1)));
        // Bounds themselves are accepted, and ten options of 100 bytes.
        string[] memory ten = new string[](10);
        for (uint256 i = 0; i < 10; i++) ten[i] = string(new bytes(100));
        dao.createProposal(string(new bytes(200)), ten, MIN_D, 0, "");
        dao.createProposal("t", _options2(), MAX_D, 0, "");
        vm.stopPrank();
    }

    function test_vote_countsOnce() public {
        _admit(alice);
        _admit(bob);
        _advance(1);
        uint256 id = _poll(alice, 60);
        vm.expectEmit(true, true, false, true, address(dao));
        emit Voted(id, alice, 1);
        vm.prank(alice);
        dao.vote(id, 1);
        vm.prank(bob);
        dao.vote(id, 0);
        assertTrue(dao.hasVoted(id, alice));
        assertFalse(dao.hasVoted(id, carol));
        uint256[] memory tally = dao.results(id);
        assertEq(tally[0], 1);
        assertEq(tally[1], 1);
    }

    /// N-D2: a second vote by the same address reverts.
    function test_ND2_doubleVoteReverts() public {
        _admit(alice);
        _advance(1);
        uint256 id = _poll(alice, 60);
        vm.startPrank(alice);
        dao.vote(id, 0);
        vm.expectRevert(DataSpaceDao.AlreadyVoted.selector);
        dao.vote(id, 1);
        vm.stopPrank();
    }

    /// N-D3: tokens received after the snapshot do not vote (in the same block or later), and a
    /// holder who moves its token away after the snapshot still votes once.
    function test_ND3_tokensAfterSnapshotDoNotVote() public {
        _admit(alice);
        _advance(1);
        uint256 id = _poll(alice, 600);
        // Same block as the proposal: bob receives alice's token.
        vm.prank(alice);
        dao.transfer(bob, 1);
        vm.prank(bob);
        vm.expectRevert(DataSpaceDao.NoVotingPower.selector);
        dao.vote(id, 0);
        // Later block: carol is admitted after the snapshot.
        _advance(5);
        _admit(carol);
        vm.prank(carol);
        vm.expectRevert(DataSpaceDao.NoVotingPower.selector);
        dao.vote(id, 0);
        // alice held the token at the snapshot: she votes even with balance 0 now.
        vm.prank(alice);
        dao.vote(id, 0);
        assertEq(dao.results(id)[0], 1);
    }

    /// N-D4: voting at or after the end reverts.
    function test_ND4_voteAfterEndReverts() public {
        _admit(alice);
        _admit(bob);
        _advance(1);
        uint256 id = _poll(alice, 60);
        _advance(60);
        vm.prank(bob);
        vm.expectRevert(DataSpaceDao.VotingClosed.selector);
        dao.vote(id, 0);
    }

    function test_vote_badOptionOrProposal() public {
        _admit(alice);
        _advance(1);
        uint256 id = _poll(alice, 60);
        vm.startPrank(alice);
        vm.expectRevert(DataSpaceDao.InvalidOption.selector);
        dao.vote(id, 2);
        vm.expectRevert(DataSpaceDao.UnknownProposal.selector);
        dao.vote(id + 1, 0);
        vm.expectRevert(DataSpaceDao.UnknownProposal.selector);
        dao.vote(0, 0);
        vm.stopPrank();
        vm.expectRevert(DataSpaceDao.UnknownProposal.selector);
        dao.results(7);
    }

    // ------------------------------------------------------------ admission (Dao mode)

    function _admissionFor(address applicant) internal returns (uint256 requestId, uint256 proposalId) {
        requestId = _request(applicant, DAOSPACE, AGREEMENT);
        vm.prank(alice);
        proposalId = dao.createProposal("Admit", _admissionOptions(), MIN_DEC, 1, abi.encode(requestId));
    }

    function test_admission_approvedByVote() public {
        _admit(alice);
        _admit(bob);
        _advance(1);
        (uint256 requestId, uint256 pid) = _admissionFor(carol);
        vm.prank(alice);
        dao.vote(pid, 0);
        vm.prank(bob);
        dao.vote(pid, 0);
        vm.expectRevert(DataSpaceDao.VotingOpen.selector);
        dao.execute(pid);
        _advance(MIN_DEC);
        vm.expectEmit(true, false, false, true, address(dao));
        emit Executed(pid, true);
        vm.prank(mallory); // anyone may execute
        dao.execute(pid);
        assertTrue(registry.isApproved(DAOSPACE, carol));
        assertEq(dao.balanceOf(carol), 1);
        assertEq(registry.decisionSha256(requestId), bytes32(0));
        (,,,,,,,, bool executed,) = dao.getProposal(pid);
        assertTrue(executed);
        vm.expectRevert(DataSpaceDao.AlreadyExecuted.selector);
        dao.execute(pid);
    }

    function test_admission_rejectedOnTieOrMajority() public {
        _admit(alice);
        _admit(bob);
        _advance(1);
        (uint256 requestId, uint256 pid) = _admissionFor(carol);
        vm.prank(alice);
        dao.vote(pid, 0);
        vm.prank(bob);
        dao.vote(pid, 1);
        _advance(MIN_DEC);
        dao.execute(pid);
        assertEq(uint8(registry.getRequest(requestId).status), uint8(DataSpaceRegistry.Status.Rejected));
        assertEq(dao.balanceOf(carol), 0);
    }

    function test_admission_quorum() public {
        DataSpaceRegistry reg = new DataSpaceRegistry(owner);
        DataSpaceDao q = new DataSpaceDao("Q", "Q", address(reg), owner, 1, MIN_D, MAX_D, 5000, MIN_DEC);
        vm.startPrank(owner);
        reg.setDao(address(q));
        reg.configureSpace(EMPX, authority, AGREEMENT, "", DataSpaceRegistry.AdmissionMode.Authority, "", true);
        reg.configureSpace(DAOSPACE, authority, AGREEMENT, "", DataSpaceRegistry.AdmissionMode.Dao, "", true);
        vm.stopPrank();
        address[3] memory members = [alice, bob, carol];
        for (uint256 i = 0; i < 3; i++) {
            vm.prank(members[i]);
            uint256 rid = reg.requestAdhesion(EMPX, AGREEMENT, ADHESION_JWT);
            vm.prank(authority);
            reg.approve(rid, "");
        }
        _advance(1);
        vm.prank(mallory);
        uint256 r1 = reg.requestAdhesion(DAOSPACE, AGREEMENT, ADHESION_JWT);
        vm.prank(alice);
        uint256 p1 = q.createProposal("Admit", _admissionOptions(), MIN_DEC, 1, abi.encode(r1));
        vm.prank(alice);
        q.vote(p1, 0); // 1 of 3 < 50 %
        _advance(MIN_DEC);
        q.execute(p1);
        assertEq(uint8(reg.getRequest(r1).status), uint8(DataSpaceRegistry.Status.Rejected));

        vm.prank(mallory);
        uint256 r2 = reg.requestAdhesion(DAOSPACE, AGREEMENT, ADHESION_JWT);
        vm.prank(alice);
        uint256 p2 = q.createProposal("Admit", _admissionOptions(), MIN_DEC, 1, abi.encode(r2));
        vm.prank(alice);
        q.vote(p2, 0);
        vm.prank(bob);
        q.vote(p2, 0); // 2 of 3 >= 50 %
        _advance(MIN_DEC);
        q.execute(p2);
        assertTrue(reg.isApproved(DAOSPACE, mallory));
    }

    /// N-D5: execute on a Poll reverts.
    function test_ND5_executePollReverts() public {
        _admit(alice);
        _advance(1);
        uint256 id = _poll(alice, 60);
        _advance(MIN_DEC);
        vm.expectRevert(DataSpaceDao.NotAdmission.selector);
        dao.execute(id);
    }

    function test_admission_validation() public {
        _admit(alice);
        _advance(1);
        uint256 authorityModeReq = _request(bob, EMPX, AGREEMENT);
        uint256 daoReq = _request(carol, DAOSPACE, AGREEMENT);
        vm.startPrank(alice);
        vm.expectRevert(DataSpaceDao.InvalidPayload.selector);
        dao.createProposal("Admit", _admissionOptions(), MIN_DEC, 1, "");
        vm.expectRevert(DataSpaceDao.InvalidOptions.selector);
        dao.createProposal("Admit", _options2(), MIN_DEC, 1, abi.encode(daoReq));
        string[] memory swapped = _admissionOptions();
        swapped[1] = "Approve";
        vm.expectRevert(DataSpaceDao.InvalidOptions.selector);
        dao.createProposal("Admit", swapped, MIN_DEC, 1, abi.encode(daoReq));
        vm.expectRevert(DataSpaceDao.NotDaoAdmission.selector);
        dao.createProposal("Admit", _admissionOptions(), MIN_DEC, 1, abi.encode(authorityModeReq));
        vm.expectRevert(DataSpaceDao.NotDaoAdmission.selector);
        dao.createProposal("Admit", _admissionOptions(), MIN_DEC, 1, abi.encode(uint256(999)));
        // Decision proposals last at least MIN_DECISION_DURATION (a poll may be shorter).
        vm.expectRevert(DataSpaceDao.InvalidDuration.selector);
        dao.createProposal("Admit", _admissionOptions(), MIN_DEC - 1, 1, abi.encode(daoReq));
        vm.stopPrank();
        // Decided by an Admission proposal: a later one for the same request fails.
        vm.prank(alice);
        uint256 p1 = dao.createProposal("Admit", _admissionOptions(), MIN_DEC, 1, abi.encode(daoReq));
        vm.prank(alice);
        dao.vote(p1, 1);
        _advance(MIN_DEC);
        dao.execute(p1);
        assertEq(uint8(registry.getRequest(daoReq).status), uint8(DataSpaceRegistry.Status.Rejected));
        vm.prank(alice);
        vm.expectRevert(DataSpaceDao.NotDaoAdmission.selector);
        dao.createProposal("Admit", _admissionOptions(), MIN_DEC, 1, abi.encode(daoReq));
    }

    /// One open Admission proposal per request: a second (shorter or not) cannot pre-empt it.
    function test_admission_competingProposalRefused() public {
        _admit(alice);
        _admit(bob);
        _advance(1);
        (uint256 requestId, uint256 pid) = _admissionFor(carol);
        assertEq(dao.openAdmissionOf(requestId), pid);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(DataSpaceDao.DecisionOpen.selector, pid));
        dao.createProposal("Reject fast", _admissionOptions(), MIN_DEC, 1, abi.encode(requestId));
        vm.prank(bob);
        vm.expectRevert(DataSpaceDao.InvalidDuration.selector);
        dao.createProposal("Reject fast", _admissionOptions(), MIN_D, 1, abi.encode(requestId));
        // The open proposal decides; afterwards the slot is free again.
        vm.prank(alice);
        dao.vote(pid, 0);
        _advance(MIN_DEC);
        dao.execute(pid);
        assertEq(dao.openAdmissionOf(requestId), 0);
        assertTrue(registry.isApproved(DAOSPACE, carol));
    }

    /// An Admission proposal nobody voted on leaves the request Pending, and a new one can be opened.
    function test_admission_zeroVotesLeavesPending() public {
        _admit(alice);
        _advance(1);
        (uint256 requestId, uint256 pid) = _admissionFor(carol);
        _advance(MIN_DEC);
        vm.expectEmit(true, false, false, true, address(dao));
        emit Executed(pid, false);
        vm.prank(mallory);
        dao.execute(pid);
        assertEq(uint8(registry.getRequest(requestId).status), uint8(DataSpaceRegistry.Status.Pending));
        assertEq(dao.openAdmissionOf(requestId), 0);
        vm.prank(alice);
        uint256 again = dao.createProposal("Admit", _admissionOptions(), MIN_DEC, 1, abi.encode(requestId));
        vm.prank(alice);
        dao.vote(again, 0);
        _advance(MIN_DEC);
        dao.execute(again);
        assertTrue(registry.isApproved(DAOSPACE, carol));
    }

    /// A space switched to Authority mode while a proposal is open: execute calls nothing.
    function test_admission_notDecidableAnymore() public {
        _admit(alice);
        _advance(1);
        (uint256 requestId, uint256 pid) = _admissionFor(carol);
        vm.prank(alice);
        dao.vote(pid, 0);
        vm.prank(owner);
        registry.configureSpace(DAOSPACE, authority, AGREEMENT, "", DataSpaceRegistry.AdmissionMode.Authority, "", true);
        _advance(MIN_DEC);
        vm.expectEmit(true, false, false, true, address(dao));
        emit Executed(pid, false);
        dao.execute(pid);
        assertEq(uint8(registry.getRequest(requestId).status), uint8(DataSpaceRegistry.Status.Pending));
        assertEq(dao.openAdmissionOf(requestId), 0);
    }

    // ------------------------------------------------------------ removal (Dao mode)

    /// Admits `who` to the Dao-mode space through an Admission vote of alice (already a holder).
    function _admitDaoSpace(address who) internal {
        (, uint256 pid) = _admissionFor(who);
        vm.prank(alice);
        dao.vote(pid, 0);
        _advance(MIN_DEC);
        dao.execute(pid);
        assertTrue(registry.isApproved(DAOSPACE, who));
    }

    function test_removal_removesAndBurnsByVote() public {
        _admit(alice);
        _advance(1);
        _admitDaoSpace(carol);
        assertEq(dao.balanceOf(carol), 1);
        _advance(1);
        bytes memory payload = abi.encode(DAOSPACE, carol);
        vm.prank(alice);
        uint256 pid = dao.createProposal("Remove carol", _removalOptions(), MIN_DEC, 2, payload);
        (bytes32 spaceId, address member) = dao.removalOf(pid);
        assertEq(spaceId, DAOSPACE);
        assertEq(member, carol);
        assertEq(dao.openRemovalOf(keccak256(payload)), pid);
        // One open Removal per member.
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(DataSpaceDao.DecisionOpen.selector, pid));
        dao.createProposal("Remove carol again", _removalOptions(), MIN_DEC, 2, payload);
        vm.prank(alice);
        dao.vote(pid, 0);
        vm.prank(carol);
        dao.vote(pid, 1);
        vm.prank(alice);
        vm.expectRevert(DataSpaceDao.VotingOpen.selector);
        dao.execute(pid);
        // 1-1 tie: kept.
        _advance(MIN_DEC);
        vm.expectEmit(true, false, false, true, address(dao));
        emit Executed(pid, false);
        dao.execute(pid);
        assertTrue(registry.isApproved(DAOSPACE, carol));
        assertEq(dao.openRemovalOf(keccak256(payload)), 0);

        _admit(bob);
        _advance(1);
        vm.prank(bob);
        uint256 p2 = dao.createProposal("Remove carol", _removalOptions(), MIN_DEC, 2, payload);
        vm.prank(alice);
        dao.vote(p2, 0);
        vm.prank(bob);
        dao.vote(p2, 0);
        vm.prank(carol);
        dao.vote(p2, 1);
        _advance(MIN_DEC);
        vm.expectEmit(true, false, false, true, address(dao));
        emit Executed(p2, true);
        vm.prank(mallory); // anyone may execute
        dao.execute(p2);
        assertFalse(registry.isApproved(DAOSPACE, carol));
        assertEq(dao.balanceOf(carol), 0);
        vm.expectRevert(DataSpaceDao.AlreadyExecuted.selector);
        dao.execute(p2);
    }

    function test_removal_validation() public {
        _admit(alice);
        _advance(1);
        vm.startPrank(alice);
        // Authority-mode space: the authority removes, not the DAO.
        vm.expectRevert(DataSpaceDao.NotDaoRemoval.selector);
        dao.createProposal("Remove", _removalOptions(), MIN_DEC, 2, abi.encode(EMPX, alice));
        // Not an approved member of the Dao-mode space.
        vm.expectRevert(DataSpaceDao.NotDaoRemoval.selector);
        dao.createProposal("Remove", _removalOptions(), MIN_DEC, 2, abi.encode(DAOSPACE, bob));
        vm.expectRevert(DataSpaceDao.InvalidPayload.selector);
        dao.createProposal("Remove", _removalOptions(), MIN_DEC, 2, abi.encode(uint256(1)));
        vm.expectRevert(DataSpaceDao.InvalidOptions.selector);
        dao.createProposal("Remove", _admissionOptions(), MIN_DEC, 2, abi.encode(DAOSPACE, alice));
        vm.expectRevert(DataSpaceDao.InvalidKind.selector);
        dao.createProposal("Remove", _removalOptions(), MIN_DEC, 3, abi.encode(DAOSPACE, alice));
        vm.stopPrank();
        uint256 poll = _poll(alice, 60);
        (bytes32 spaceId, address member) = dao.removalOf(poll);
        assertEq(spaceId, bytes32(0));
        assertEq(member, address(0));
        vm.expectRevert(DataSpaceDao.UnknownProposal.selector);
        dao.removalOf(poll + 1);
    }

    /// The authority cannot remove from a Dao-mode space; only the DAO can (registry onlyDecider).
    function test_removal_authorityCannotRemoveInDaoMode() public {
        _admit(alice);
        _advance(1);
        _admitDaoSpace(carol);
        vm.prank(authority);
        vm.expectRevert(DataSpaceRegistry.NotDecider.selector);
        registry.remove(DAOSPACE, carol, "no");
    }

    /// Removed meanwhile (space switched to Authority mode and removed there): execute calls nothing.
    function test_removal_memberGoneMeanwhile() public {
        _admit(alice);
        _advance(1);
        _admitDaoSpace(carol);
        _advance(1);
        vm.prank(alice);
        uint256 pid = dao.createProposal("Remove", _removalOptions(), MIN_DEC, 2, abi.encode(DAOSPACE, carol));
        vm.prank(alice);
        dao.vote(pid, 0);
        vm.prank(owner);
        registry.configureSpace(DAOSPACE, authority, AGREEMENT, "", DataSpaceRegistry.AdmissionMode.Authority, "", true);
        vm.prank(authority);
        registry.remove(DAOSPACE, carol, "by authority");
        _advance(MIN_DEC);
        vm.expectEmit(true, false, false, true, address(dao));
        emit Executed(pid, false);
        dao.execute(pid);
    }

    // ------------------------------------------------------------ fuzz

    function testFuzz_durationBounds(uint64 d) public {
        _admit(alice);
        vm.prank(alice);
        if (d < MIN_D || d > MAX_D) {
            vm.expectRevert(DataSpaceDao.InvalidDuration.selector);
            dao.createProposal("t", _options2(), d, 0, "");
        } else {
            uint256 id = dao.createProposal("t", _options2(), d, 0, "");
            (,,, uint64 start, uint64 end,,,,,) = dao.getProposal(id);
            assertEq(end - start, d);
        }
    }

    function testFuzz_transferConservesSupply(uint8 n, address to) public {
        vm.assume(to != address(0));
        _admit(alice);
        _admitRegen(alice);
        uint256 amount = bound(n, 0, 2);
        vm.prank(alice);
        dao.transfer(to, amount);
        assertEq(dao.totalSupply(), 2);
        if (to != alice) assertEq(dao.balanceOf(alice) + dao.balanceOf(to), 2);
    }
}
