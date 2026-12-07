// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, Vm} from "forge-std/Test.sol";

import {Xeal} from "../src/Xeal.sol";
import {XealPass} from "../src/XealPass.sol";
import {XealDoor} from "../src/XealDoor.sol";
import {XealRenderer} from "../src/XealRenderer.sol";
import {IXealRenderer} from "../src/interfaces/IXealRenderer.sol";
import {ITapeFactory} from "../src/interfaces/ITapeOut.sol";
import {
    BIT_VALID,
    BIT_OPEN,
    BIT_FRESH,
    BIT_HOLDER,
    BIT_STAFF,
    BIT_ORIGINAL,
    BIT_VIP,
    BIT_RETURNING,
    CODE_TTL,
    CLOCK_SKEW,
    DELEGATE_TYPEHASH,
    CODE_TYPEHASH,
    INVITE_TYPEHASH,
    SCAN_TYPEHASH,
    EventConfig,
    EventInfo,
    Gate,
    Pass,
    Presentation,
    Invite,
    Decision
} from "../src/XealTypes.sol";
import {AcceptOKB, BurnGas, MockCPU, MockFactory, MockSmartWallet, MockUSD, RefuseOKB} from "./mocks/Mocks.sol";

contract XealTest is Test {
    Xeal internal xeal;
    XealPass internal passes;
    MockCPU internal cpu;
    MockFactory internal factory;
    MockUSD internal usd;

    address internal owner = makeAddr("owner");
    address internal treasury = makeAddr("treasury");
    uint256 internal orgKey = 0xA11CE;
    uint256 internal holderKey = 0xB0B;
    uint256 internal deviceKey = 0xDE71CE;
    uint256 internal staffKey = 0x57AFF;
    uint256 internal strangerKey = 0xBAD;
    address internal org;
    address internal holder;
    address internal device;
    address internal staff;
    address internal stranger;

    uint64 internal constant SINGLE = 1;
    uint64 internal constant REENTRY = 2;
    uint64 internal constant VIP_ONLY = 3;
    uint64 internal constant BOX = 4;
    uint64 internal constant NO_RESALE = 5;
    uint8 internal constant DOOR = BIT_VALID | BIT_OPEN | BIT_FRESH | BIT_HOLDER | BIT_STAFF;

    function setUp() public {
        vm.warp(1_760_000_000);
        org = vm.addr(orgKey);
        holder = vm.addr(holderKey);
        device = vm.addr(deviceKey);
        staff = vm.addr(staffKey);
        stranger = vm.addr(strangerKey);

        factory = new MockFactory();
        cpu = new MockCPU();
        factory.set(address(cpu), true);
        cpu.set(SINGLE, 8, 1, 0, 13, _table(DOOR, BIT_RETURNING));
        cpu.set(REENTRY, 8, 1, 0, 11, _table(DOOR, 0));
        cpu.set(VIP_ONLY, 8, 1, 0, 13, _table(DOOR | BIT_VIP, 0));
        cpu.set(BOX, 8, 1, 0, 9, _table(BIT_VALID | BIT_OPEN | BIT_STAFF, BIT_RETURNING));
        cpu.set(NO_RESALE, 8, 1, 0, 15, _table(DOOR | BIT_ORIGINAL, BIT_RETURNING));
        cpu.set(10, 4, 1, 0, 3, 0); // wrong number of inputs
        cpu.set(11, 8, 1, 1, 3, 0); // has state
        cpu.set(12, 8, 1, 0, 161, 0); // too many gates
        cpu.set(13, 8, 0, 0, 3, 0); // no output

        xeal = new Xeal(owner, ITapeFactory(address(factory)), treasury, 200);
        passes = xeal.passes();
        usd = new MockUSD();
        vm.deal(holder, 100 ether);
        vm.deal(stranger, 100 ether);
    }

    // ───────────────────────────── helpers ─────────────────────────────

    /// @dev Truth table of "every bit in `req` is 1 and every bit in `forbid` is 0".
    function _table(uint8 req, uint8 forbid) internal pure returns (uint256 t) {
        for (uint256 x; x < 256; ++x) {
            // forge-lint: disable-next-line(incorrect-shift) row x of the table
            if (x & req == req && x & forbid == 0) t |= 1 << x;
        }
    }

    function _config() internal view returns (EventConfig memory c) {
        c.startsAt = uint64(block.timestamp + 1 days);
        c.endsAt = uint64(block.timestamp + 2 days);
        c.price = 0.01 ether;
        c.vipPrice = 0.05 ether;
        c.capacity = 100;
        c.maxPerWallet = 4;
    }

    function _gate(uint64 rule) internal view returns (Gate memory g) {
        g.cpu = address(cpu);
        g.circuitId = rule;
        g.opensAt = uint64(block.timestamp + 1 days - 1 hours);
    }

    function _create(EventConfig memory c, uint64 rule) internal returns (uint256 id) {
        Gate[] memory gs = new Gate[](1);
        gs[0] = _gate(rule);
        vm.prank(org);
        id = xeal.createEvent("Night Shift", c, gs, bytes('{"venue":"Dock 7"}'));
        address[] memory s = new address[](1);
        s[0] = staff;
        vm.prank(org);
        xeal.setStaff(id, s, true);
    }

    function _buy(uint256 eventId, address to) internal returns (uint256 passId) {
        vm.prank(to);
        passId = xeal.claim{value: 0.01 ether}(eventId, 0, to, 1);
    }

    function _openDoors() internal {
        vm.warp(block.timestamp + 1 days - 1 hours + 1);
    }

    function _domain() internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("Xeal"),
                keccak256("1"),
                block.chainid,
                address(xeal)
            )
        );
    }

    function _sig(uint256 pk, bytes32 structHash) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, keccak256(abi.encodePacked("\x19\x01", _domain(), structHash)));
        return abi.encodePacked(r, s, v);
    }

    /// @dev The holder's own wallet shows the code (no delegation).
    function _direct(uint256 passId, uint256 pk) internal view returns (Presentation memory p) {
        p.device = vm.addr(pk);
        p.ts = uint64(block.timestamp);
        p.code = _sig(pk, keccak256(abi.encode(CODE_TYPEHASH, passId, p.ts)));
    }

    /// @dev A phone key approved once by `approverPk` shows the code.
    function _phone(uint256 passId, uint256 approverPk, uint64 validUntil)
        internal
        view
        returns (Presentation memory p)
    {
        p.device = device;
        p.validUntil = validUntil;
        p.delegation = _sig(approverPk, keccak256(abi.encode(DELEGATE_TYPEHASH, passId, device, validUntil)));
        p.ts = uint64(block.timestamp);
        p.code = _sig(deviceKey, keccak256(abi.encode(CODE_TYPEHASH, passId, p.ts)));
    }

    function _invite(uint256 eventId, address to, uint256 nonce, uint8 tier, uint96 price)
        internal
        view
        returns (Invite memory inv)
    {
        inv = Invite(eventId, to, nonce, tier, price, uint64(block.timestamp + 1 days));
    }

    function _signInvite(uint256 pk, Invite memory inv) internal view returns (bytes memory) {
        return _sig(
            pk,
            keccak256(abi.encode(INVITE_TYPEHASH, inv.eventId, inv.to, inv.nonce, inv.tier, inv.price, inv.deadline))
        );
    }

    // ───────────────────────────── events ─────────────────────────────

    function test_CreateEvent_StoresEverything() public {
        uint256 id = _create(_config(), SINGLE);
        EventInfo memory e = xeal.eventInfo(id);
        assertEq(e.creator, org);
        assertEq(e.feeBps, 200);
        assertEq(e.gateCount, 1);
        assertEq(e.price, 0.01 ether);
        assertEq(e.vipPrice, 0.05 ether);
        assertEq(e.capacity, 100);
        assertFalse(e.transferable);
        assertEq(xeal.eventName(id), "Night Shift");
        assertEq(string(xeal.eventData(id)), '{"venue":"Dock 7"}');
        assertEq(xeal.organizerOf(id), org);
        assertTrue(xeal.isStaff(id, staff));
        Gate[] memory gs = xeal.gatesOf(id);
        assertEq(gs.length, 1);
        assertEq(gs[0].cpu, address(cpu));
        assertEq(gs[0].circuitId, SINGLE);
    }

    function test_CreateEvent_RejectsRulesThatAreNotDoorCircuits() public {
        uint64[5] memory bad = [uint64(10), 11, 12, 13, 99];
        for (uint256 i; i < bad.length; ++i) {
            Gate[] memory gs = new Gate[](1);
            gs[0] = _gate(bad[i]);
            vm.prank(org);
            vm.expectRevert(XealDoor.BadRule.selector);
            xeal.createEvent("Bad", _config(), gs, "");
        }
        MockCPU fake = new MockCPU();
        fake.set(1, 8, 1, 0, 3, type(uint256).max);
        Gate[] memory g2 = new Gate[](1);
        g2[0] = _gate(1);
        g2[0].cpu = address(fake);
        vm.prank(org);
        vm.expectRevert(XealDoor.BadRule.selector);
        xeal.createEvent("Fake processor", _config(), g2, "");
    }

    function test_CreateEvent_ChecksNameTimesAndSize() public {
        Gate[] memory none = new Gate[](0);
        EventConfig memory c = _config();
        vm.expectRevert(Xeal.BadName.selector);
        xeal.createEvent("", c, none, "");
        vm.expectRevert(Xeal.BadName.selector);
        xeal.createEvent("This name is far too long for a pass and will be refused by the contract!", c, none, "");
        c.endsAt = c.startsAt;
        vm.expectRevert(Xeal.BadTimes.selector);
        xeal.createEvent("Ok", c, none, "");
        c = _config();
        vm.expectRevert(Xeal.TooLarge.selector);
        xeal.createEvent("Ok", c, none, new bytes(12_001));
        c.currency = address(usd);
        vm.expectRevert(Xeal.CurrencyNotAllowed.selector);
        xeal.createEvent("Ok", c, none, "");
    }

    function test_OnlyOrganizerManagesEvent() public {
        uint256 id = _create(_config(), SINGLE);
        address[] memory s = new address[](1);
        s[0] = stranger;
        vm.startPrank(stranger);
        vm.expectRevert(Xeal.NotOrganizer.selector);
        xeal.setStaff(id, s, true);
        vm.expectRevert(Xeal.NotOrganizer.selector);
        xeal.issue(id, s, 1);
        vm.expectRevert(Xeal.NotOrganizer.selector);
        xeal.cancelEvent(id);
        vm.expectRevert(Xeal.NotOrganizer.selector);
        xeal.announce(id, "hi");
        vm.expectRevert(Xeal.NotOrganizer.selector);
        xeal.setSale(id, 0, 0, 0, 0);
        vm.stopPrank();
        vm.expectRevert(Xeal.UnknownEvent.selector);
        xeal.cancelEvent(999);
    }

    function test_UpdateGate_OnlyBeforeDoorsOpen() public {
        uint256 id = _create(_config(), SINGLE);
        vm.prank(org);
        xeal.updateGate(id, 0, _gate(REENTRY));
        assertEq(xeal.gatesOf(id)[0].circuitId, REENTRY);
        _openDoors();
        vm.prank(org);
        vm.expectRevert(Xeal.GateLocked.selector);
        xeal.updateGate(id, 0, _gate(SINGLE));
    }

    /// The rule a buyer read is the rule at the door: once a pass is out, only the door's hours can move.
    function test_UpdateGate_RuleFrozenOncePassesAreOut() public {
        uint256 id = _create(_config(), SINGLE);
        _buy(id, holder);
        Gate memory g = _gate(REENTRY);
        vm.prank(org);
        vm.expectRevert(Xeal.GateLocked.selector);
        xeal.updateGate(id, 0, g);
        g = _gate(SINGLE);
        g.maxUses = 1;
        vm.prank(org);
        vm.expectRevert(Xeal.GateLocked.selector);
        xeal.updateGate(id, 0, g);

        g = _gate(SINGLE);
        g.opensAt -= 30 minutes;
        g.closesAt = g.opensAt + 3 hours;
        vm.prank(org);
        xeal.updateGate(id, 0, g);
        Gate memory now_ = xeal.gatesOf(id)[0];
        assertEq(now_.circuitId, SINGLE);
        assertEq(now_.opensAt, g.opensAt);
        assertEq(now_.closesAt, g.closesAt);

        // Nor can a new door with another rule stand in for the locked one.
        vm.prank(org);
        vm.expectRevert(Xeal.GateLocked.selector);
        xeal.addGate(id, _gate(REENTRY));
    }

    function test_AddGate_UpToEight() public {
        uint256 id = _create(_config(), SINGLE);
        vm.startPrank(org);
        for (uint256 i = 1; i < 8; ++i) {
            xeal.addGate(id, _gate(VIP_ONLY));
        }
        vm.expectRevert(Xeal.TooManyGates.selector);
        xeal.addGate(id, _gate(VIP_ONLY));
        vm.stopPrank();
        assertEq(xeal.gatesOf(id).length, 8);
    }

    function test_UpdateEvent_ReplacesDetails() public {
        uint256 id = _create(_config(), SINGLE);
        vm.prank(org);
        xeal.updateEvent(id, "Night Shift II", bytes('{"venue":"Pier 9"}'));
        assertEq(xeal.eventName(id), "Night Shift II");
        assertEq(string(xeal.eventData(id)), '{"venue":"Pier 9"}');
    }

    // ───────────────────────────── sales ─────────────────────────────

    function test_Claim_TakesExactPaymentAndMints() public {
        uint256 id = _create(_config(), SINGLE);
        vm.prank(holder);
        vm.expectRevert(Xeal.WrongPayment.selector);
        xeal.claim{value: 0.009 ether}(id, 0, holder, 1);

        vm.prank(holder);
        uint256 first = xeal.claim{value: 0.03 ether}(id, 0, holder, 3);
        assertEq(first, 1);
        assertEq(passes.balanceOf(holder), 3);
        assertEq(passes.ownerOf(3), holder);
        assertEq(address(xeal).balance, 0.03 ether);
        assertEq(xeal.eventInfo(id).revenue, 0.03 ether);
        assertEq(xeal.eventInfo(id).issued, 3);
        assertEq(xeal.claimedBy(id, holder), 3);
        Pass memory p = xeal.passInfo(2);
        assertEq(p.eventId, id);
        assertEq(p.paid, 0.01 ether);
        assertEq(p.tier, 0);

        vm.prank(holder);
        uint256 vip = xeal.claim{value: 0.05 ether}(id, 1, holder, 1);
        assertEq(xeal.passInfo(vip).tier, 1);
        (uint256[] memory ids, uint256 total) = xeal.passesOfEvent(id, 0, 10);
        assertEq(total, 4);
        assertEq(ids[3], vip);
    }

    function test_Claim_Limits() public {
        EventConfig memory c = _config();
        c.capacity = 5;
        c.maxPerWallet = 2;
        uint256 id = _create(c, SINGLE);
        vm.prank(holder);
        xeal.claim{value: 0.02 ether}(id, 0, holder, 2);
        vm.prank(holder);
        vm.expectRevert(Xeal.WalletLimit.selector);
        xeal.claim{value: 0.01 ether}(id, 0, holder, 1);
        vm.prank(stranger);
        xeal.claim{value: 0.02 ether}(id, 0, stranger, 2);
        vm.prank(stranger);
        vm.expectRevert(Xeal.BadQuantity.selector);
        xeal.claim{value: 0}(id, 0, stranger, 0);
        address late = makeAddr("late");
        vm.deal(late, 1 ether);
        vm.prank(late);
        xeal.claim{value: 0.01 ether}(id, 0, late, 1);
        vm.prank(org);
        vm.expectRevert(Xeal.SoldOut.selector);
        address[] memory to = new address[](1);
        to[0] = org;
        xeal.issue(id, to, 0);
        vm.prank(org);
        vm.expectRevert(Xeal.SoldOut.selector);
        xeal.setSale(id, 1, 1, 4, 0);
    }

    function test_Claim_InviteOnlyAndClosedSales() public {
        EventConfig memory c = _config();
        c.price = xeal.NOT_FOR_SALE();
        c.vipPrice = xeal.NOT_FOR_SALE();
        uint256 id = _create(c, SINGLE);
        vm.prank(holder);
        vm.expectRevert(Xeal.NotForSale.selector);
        xeal.claim{value: 0}(id, 0, holder, 1);
        vm.prank(holder);
        vm.expectRevert(Xeal.NotForSale.selector);
        xeal.claim{value: 0}(id, 2, holder, 1);

        uint256 id2 = _create(_config(), SINGLE);
        vm.warp(block.timestamp + 2 days);
        vm.prank(holder);
        vm.expectRevert(Xeal.SaleClosed.selector);
        xeal.claim{value: 0.01 ether}(id2, 0, holder, 1);
    }

    function test_Claim_PausedStopsSalesOnly() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 passId = _buy(id, holder);
        vm.prank(owner);
        xeal.setSalesPaused(true);
        vm.prank(holder);
        vm.expectRevert(Xeal.Paused.selector);
        xeal.claim{value: 0.01 ether}(id, 0, holder, 1);
        // The door keeps working while sales are paused.
        _openDoors();
        vm.prank(staff);
        xeal.checkIn(passId, 0, _direct(passId, holderKey));
    }

    function test_Claim_WithStablecoin() public {
        vm.prank(owner);
        xeal.setCurrency(address(usd), true);
        EventConfig memory c = _config();
        c.currency = address(usd);
        c.price = 25e6;
        uint256 id = _create(c, SINGLE);
        usd.mint(holder, 100e6);
        vm.startPrank(holder);
        usd.approve(address(xeal), 50e6);
        vm.expectRevert(Xeal.WrongPayment.selector);
        xeal.claim{value: 1}(id, 0, holder, 2);
        xeal.claim(id, 0, holder, 2);
        vm.stopPrank();
        assertEq(usd.balanceOf(address(xeal)), 50e6);
        vm.warp(c.endsAt);
        vm.prank(org);
        xeal.withdraw(id, org);
        assertEq(usd.balanceOf(org), 49e6);
        xeal.withdrawFees(address(usd));
        assertEq(usd.balanceOf(treasury), 1e6);
    }

    // ───────────────────────────── invites ─────────────────────────────

    function test_Invite_OpenLinkWorksOnce() public {
        uint256 id = _create(_config(), SINGLE);
        Invite memory inv = _invite(id, address(0), 7, 1, 0);
        bytes memory sig = _signInvite(orgKey, inv);
        vm.prank(stranger);
        uint256 passId = xeal.claimWithInvite(inv, stranger, sig);
        assertEq(passes.ownerOf(passId), stranger);
        assertEq(xeal.passInfo(passId).tier, 1);
        assertTrue(xeal.inviteUsed(id, 7));
        vm.prank(holder);
        vm.expectRevert(Xeal.InviteUsed.selector);
        xeal.claimWithInvite(inv, holder, sig);
    }

    function test_Invite_OnlyGeneralOrVip() public {
        uint256 id = _create(_config(), SINGLE);
        Invite memory inv = _invite(id, address(0), 8, 2, 0);
        bytes memory sig = _signInvite(orgKey, inv);
        vm.prank(stranger);
        vm.expectRevert(Xeal.NotForSale.selector);
        xeal.claimWithInvite(inv, stranger, sig);
    }

    function test_Invite_BoundExpiredPricedAndForged() public {
        uint256 id = _create(_config(), SINGLE);
        Invite memory inv = _invite(id, holder, 1, 0, 0.002 ether);
        bytes memory sig = _signInvite(orgKey, inv);
        vm.prank(stranger);
        vm.expectRevert(Xeal.InviteNotForYou.selector);
        xeal.claimWithInvite{value: 0.002 ether}(inv, stranger, sig);
        vm.prank(holder);
        vm.expectRevert(Xeal.WrongPayment.selector);
        xeal.claimWithInvite(inv, holder, sig);
        vm.prank(holder);
        xeal.claimWithInvite{value: 0.002 ether}(inv, holder, sig);

        Invite memory forged = _invite(id, stranger, 2, 1, 0);
        bytes memory bad = _signInvite(strangerKey, forged);
        vm.prank(stranger);
        vm.expectRevert(Xeal.BadSignature.selector);
        xeal.claimWithInvite(forged, stranger, bad);

        Invite memory old = _invite(id, address(0), 3, 0, 0);
        bytes memory oldSig = _signInvite(orgKey, old);
        vm.warp(old.deadline + 1);
        vm.prank(stranger);
        vm.expectRevert(Xeal.InviteExpired.selector);
        xeal.claimWithInvite(old, stranger, oldSig);
    }

    function test_Invite_DedicatedSigner() public {
        uint256 id = _create(_config(), SINGLE);
        vm.prank(org);
        xeal.setInviteSigner(id, staff);
        Invite memory inv = _invite(id, address(0), 1, 0, 0);
        vm.prank(stranger);
        vm.expectRevert(Xeal.BadSignature.selector);
        xeal.claimWithInvite(inv, stranger, _signInvite(orgKey, inv));
        vm.prank(stranger);
        xeal.claimWithInvite(inv, stranger, _signInvite(staffKey, inv));
    }

    /// @dev Wallets upgraded with EIP-7702 carry code (0xef0100 + implementation) but their key still signs
    /// for them. Found on an X Layer fork: such an organizer's invites were refused as "BadSignature".
    function test_Signatures_WalletsUpgradedWith7702StillSign() public {
        uint256 id = _create(_config(), SINGLE);
        bytes memory designator = abi.encodePacked(hex"ef0100", address(0xD1E));
        vm.etch(org, designator);
        vm.etch(holder, designator);
        vm.etch(staff, designator);

        // The organizer's invite.
        Invite memory inv = _invite(id, address(0), 1, 0, 0);
        vm.prank(stranger);
        xeal.claimWithInvite(inv, stranger, _signInvite(orgKey, inv));

        // The holder approves a phone; the staff wallet signs the scan; a relayer submits it.
        uint256 passId = _buy(id, holder);
        _openDoors();
        Presentation memory p = _phone(passId, holderKey, uint64(block.timestamp + 1 days));
        uint64 deadline = uint64(block.timestamp + 60);
        bytes memory scan =
            _sig(staffKey, keccak256(abi.encode(SCAN_TYPEHASH, passId, uint8(0), p.device, p.ts, deadline)));
        vm.prank(stranger);
        uint8 bits = xeal.checkInFor(passId, 0, p, staff, deadline, scan);
        assertEq(bits & (BIT_HOLDER | BIT_STAFF), BIT_HOLDER | BIT_STAFF);

        // Someone else's key still cannot sign for an upgraded wallet.
        Invite memory forged = _invite(id, address(0), 2, 1, 0);
        vm.prank(stranger);
        vm.expectRevert(Xeal.BadSignature.selector);
        xeal.claimWithInvite(forged, stranger, _signInvite(strangerKey, forged));
    }

    /// @dev Smart-contract wallets keep working through ERC-1271.
    function test_Signatures_SmartWalletsUseErc1271() public {
        uint256 id = _create(_config(), SINGLE);
        MockSmartWallet wallet = new MockSmartWallet(vm.addr(staffKey));
        vm.prank(org);
        xeal.setInviteSigner(id, address(wallet));
        Invite memory inv = _invite(id, address(0), 1, 0, 0);
        vm.prank(stranger);
        xeal.claimWithInvite(inv, stranger, _signInvite(staffKey, inv));
        Invite memory other = _invite(id, address(0), 2, 0, 0);
        vm.prank(stranger);
        vm.expectRevert(Xeal.BadSignature.selector);
        xeal.claimWithInvite(other, stranger, _signInvite(strangerKey, other));
    }

    // ───────────────────────────── the door ─────────────────────────────

    function test_Door_AdmitsHolderWithFreshCode() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 passId = _buy(id, holder);
        _openDoors();
        Presentation memory p = _direct(passId, holderKey);

        vm.expectEmit(true, true, true, true, address(xeal));
        emit Xeal.CheckedIn(passId, id, 0, holder, staff, DOOR | BIT_ORIGINAL, 1);
        vm.prank(staff);
        uint8 bits = xeal.checkIn(passId, 0, p);

        assertEq(bits, DOOR | BIT_ORIGINAL);
        Pass memory ps = xeal.passInfo(passId);
        assertEq(ps.uses & 0xff, 1);
        assertEq(ps.lastCodeTs, p.ts);
        assertEq(ps.firstEntryAt, block.timestamp);
        assertEq(xeal.eventInfo(id).attended, 1);
    }

    function test_Door_SameCodeTwiceIsDenied() public {
        uint256 id = _create(_config(), REENTRY);
        uint256 passId = _buy(id, holder);
        _openDoors();
        Presentation memory p = _direct(passId, holderKey);
        vm.prank(staff);
        xeal.checkIn(passId, 0, p);
        // A screenshot of the same code: no longer fresh.
        vm.prank(staff);
        vm.expectRevert(abi.encodeWithSelector(Xeal.Denied.selector, DOOR & ~BIT_FRESH | BIT_ORIGINAL | BIT_RETURNING));
        xeal.checkIn(passId, 0, p);
        // A new code a few seconds later is fine at a re-entry door.
        vm.warp(block.timestamp + 5);
        vm.prank(staff);
        xeal.checkIn(passId, 0, _direct(passId, holderKey));
        assertEq(xeal.passInfo(passId).uses & 0xff, 2);
        assertEq(xeal.eventInfo(id).attended, 1);
    }

    function test_Door_SingleEntryRuleRefusesSecondEntry() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 passId = _buy(id, holder);
        _openDoors();
        vm.prank(staff);
        xeal.checkIn(passId, 0, _direct(passId, holderKey));
        vm.warp(block.timestamp + 5);
        vm.prank(staff);
        vm.expectRevert(abi.encodeWithSelector(Xeal.Denied.selector, DOOR | BIT_ORIGINAL | BIT_RETURNING));
        xeal.checkIn(passId, 0, _direct(passId, holderKey));
    }

    function test_Door_PhoneApprovedByHolder() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 passId = _buy(id, holder);
        _openDoors();
        vm.prank(staff);
        uint8 bits = xeal.checkIn(passId, 0, _phone(passId, holderKey, uint64(block.timestamp + 1 days)));
        assertEq(bits & BIT_HOLDER, BIT_HOLDER);
    }

    function test_Door_PhoneNotApprovedByHolderIsDenied() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 passId = _buy(id, holder);
        _openDoors();
        // Approved by someone else.
        Presentation memory p = _phone(passId, strangerKey, uint64(block.timestamp + 1 days));
        Decision memory d = xeal.preview(passId, 0, p, staff);
        assertEq(d.bits & BIT_HOLDER, 0);
        assertEq(d.bits & BIT_FRESH, BIT_FRESH);
        assertFalse(d.admitted);
        // Approval expired.
        p = _phone(passId, holderKey, uint64(block.timestamp - 1));
        d = xeal.preview(passId, 0, p, staff);
        assertEq(d.bits & BIT_HOLDER, 0);
        // Code signed by a different key than the one approved.
        p = _phone(passId, holderKey, uint64(block.timestamp + 1 days));
        p.code = _sig(strangerKey, keccak256(abi.encode(CODE_TYPEHASH, passId, p.ts)));
        d = xeal.preview(passId, 0, p, staff);
        assertEq(d.bits & (BIT_HOLDER | BIT_FRESH), 0);
        vm.prank(staff);
        vm.expectRevert(abi.encodeWithSelector(Xeal.Denied.selector, d.bits));
        xeal.checkIn(passId, 0, p);
    }

    function test_Door_CodesExpire() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 passId = _buy(id, holder);
        _openDoors();
        Presentation memory p = _direct(passId, holderKey);
        vm.warp(block.timestamp + CODE_TTL + 1);
        assertEq(xeal.preview(passId, 0, p, staff).bits & BIT_FRESH, 0);
        // A code dated beyond the allowed clock drift is not fresh either.
        p.ts = uint64(block.timestamp + CLOCK_SKEW + 1);
        p.code = _sig(holderKey, keccak256(abi.encode(CODE_TYPEHASH, passId, p.ts)));
        assertEq(xeal.preview(passId, 0, p, staff).bits & BIT_FRESH, 0);
        p.ts = uint64(block.timestamp + CLOCK_SKEW);
        p.code = _sig(holderKey, keccak256(abi.encode(CODE_TYPEHASH, passId, p.ts)));
        assertEq(xeal.preview(passId, 0, p, staff).bits & BIT_FRESH, BIT_FRESH);
    }

    function test_Door_OnlyStaffCanScan() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 passId = _buy(id, holder);
        _openDoors();
        Presentation memory p = _direct(passId, holderKey);
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(Xeal.Denied.selector, (DOOR & ~BIT_STAFF) | BIT_ORIGINAL));
        xeal.checkIn(passId, 0, p);
        // The organizer counts as staff.
        vm.prank(org);
        xeal.checkIn(passId, 0, p);
    }

    function test_Door_TimeWindowAndEmergencyClose() public {
        uint256 id = _create(_config(), REENTRY);
        uint256 passId = _buy(id, holder);
        assertEq(xeal.preview(passId, 0, _direct(passId, holderKey), staff).bits & BIT_OPEN, 0);
        _openDoors();
        vm.prank(staff);
        xeal.checkIn(passId, 0, _direct(passId, holderKey));
        vm.prank(org);
        xeal.closeGate(id, 0, 0);
        vm.warp(block.timestamp + 1);
        Decision memory d = xeal.preview(passId, 0, _direct(passId, holderKey), staff);
        assertEq(d.bits & BIT_OPEN, 0);
        assertFalse(d.admitted);
    }

    function test_Door_RevokedPassIsInvalid() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 passId = _buy(id, holder);
        vm.prank(org);
        xeal.revoke(passId, false);
        _openDoors();
        Decision memory d = xeal.preview(passId, 0, _direct(passId, holderKey), staff);
        assertEq(d.bits & BIT_VALID, 0);
        assertFalse(d.admitted);
    }

    function test_Door_VipGate() public {
        uint256 id = _create(_config(), VIP_ONLY);
        uint256 ga = _buy(id, holder);
        vm.prank(holder);
        uint256 vip = xeal.claim{value: 0.05 ether}(id, 1, holder, 1);
        _openDoors();
        assertFalse(xeal.preview(ga, 0, _direct(ga, holderKey), staff).admitted);
        Decision memory d = xeal.preview(vip, 0, _direct(vip, holderKey), staff);
        assertTrue(d.admitted);
        assertEq(d.bits & BIT_VIP, BIT_VIP);
    }

    function test_Door_BoxOfficeWithoutPhone() public {
        uint256 id = _create(_config(), BOX);
        uint256 passId = _buy(id, holder);
        _openDoors();
        Presentation memory none;
        vm.prank(staff);
        uint8 bits = xeal.checkIn(passId, 0, none);
        assertEq(bits, BIT_VALID | BIT_OPEN | BIT_STAFF | BIT_ORIGINAL);
    }

    function test_Door_MaxUsesIsAHardCap() public {
        uint256 id = _create(_config(), REENTRY);
        Gate memory drinks = _gate(REENTRY);
        drinks.maxUses = 2;
        vm.prank(org);
        uint8 bar = xeal.addGate(id, drinks);
        uint256 passId = _buy(id, holder);
        _openDoors();
        for (uint256 i; i < 2; ++i) {
            vm.warp(block.timestamp + 3);
            vm.prank(staff);
            xeal.checkIn(passId, bar, _direct(passId, holderKey));
        }
        vm.warp(block.timestamp + 3);
        assertTrue(xeal.preview(passId, bar, _direct(passId, holderKey), staff).usedUp);
        vm.prank(staff);
        vm.expectRevert(Xeal.UsedUp.selector);
        xeal.checkIn(passId, bar, _direct(passId, holderKey));
        // Other gates keep their own count.
        vm.prank(staff);
        xeal.checkIn(passId, 0, _direct(passId, holderKey));
    }

    function test_Door_FailsClosedWhenTheCircuitFails() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 passId = _buy(id, holder);
        _openDoors();
        cpu.setReverts(SINGLE, true);
        vm.prank(staff);
        vm.expectRevert(abi.encodeWithSelector(Xeal.Denied.selector, DOOR | BIT_ORIGINAL));
        xeal.checkIn(passId, 0, _direct(passId, holderKey));
    }

    function test_Door_ScannerSignsRelayerSubmits() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 passId = _buy(id, holder);
        _openDoors();
        Presentation memory p = _direct(passId, holderKey);
        uint64 deadline = uint64(block.timestamp + 60);
        bytes memory scan =
            _sig(staffKey, keccak256(abi.encode(SCAN_TYPEHASH, passId, uint8(0), p.device, p.ts, deadline)));

        vm.prank(stranger); // the relayer pays the gas
        uint8 bits = xeal.checkInFor(passId, 0, p, staff, deadline, scan);
        assertEq(bits & BIT_STAFF, BIT_STAFF);

        vm.prank(stranger);
        vm.expectRevert(Xeal.ScanReplayed.selector);
        xeal.checkInFor(passId, 0, p, staff, deadline, scan);

        vm.warp(deadline + 1);
        vm.prank(stranger);
        vm.expectRevert(Xeal.ScanExpired.selector);
        xeal.checkInFor(passId, 0, p, staff, deadline, scan);
    }

    function test_Door_ScanSignatureMustMatchOperator() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 passId = _buy(id, holder);
        _openDoors();
        Presentation memory p = _direct(passId, holderKey);
        uint64 deadline = uint64(block.timestamp + 60);
        bytes memory scan =
            _sig(strangerKey, keccak256(abi.encode(SCAN_TYPEHASH, passId, uint8(0), p.device, p.ts, deadline)));
        vm.expectRevert(Xeal.BadSignature.selector);
        xeal.checkInFor(passId, 0, p, staff, deadline, scan);
        // A stranger can sign for themself, but is not staff.
        vm.expectRevert(abi.encodeWithSelector(Xeal.Denied.selector, (DOOR & ~BIT_STAFF) | BIT_ORIGINAL));
        xeal.checkInFor(passId, 0, p, stranger, deadline, scan);
    }

    function test_Pass_SoulboundByDefault() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 passId = _buy(id, holder);
        assertTrue(passes.locked(passId));
        assertTrue(passes.supportsInterface(0xb45a3c0e));
        vm.prank(holder);
        vm.expectRevert(XealPass.Soulbound.selector);
        passes.transferFrom(holder, stranger, passId);
        vm.expectRevert(XealPass.OnlyCore.selector);
        passes.mint(holder, 99, false);
    }

    function test_Pass_ResaleClearsOriginalAndOldPhone() public {
        EventConfig memory c = _config();
        c.transferable = true;
        uint256 id = _create(c, REENTRY);
        Gate memory g = _gate(NO_RESALE);
        vm.prank(org);
        xeal.addGate(id, g);
        uint256 passId = _buy(id, holder);
        assertFalse(passes.locked(passId));
        uint64 until = uint64(block.timestamp + 3 days);
        Presentation memory oldPhone = _phone(passId, holderKey, until);

        vm.prank(holder);
        passes.transferFrom(holder, stranger, passId);
        (, bool moved) = passes.holderOf(passId);
        assertTrue(moved);
        _openDoors();

        // The seller's approved phone no longer counts.
        oldPhone.ts = uint64(block.timestamp);
        oldPhone.code = _sig(deviceKey, keccak256(abi.encode(CODE_TYPEHASH, passId, oldPhone.ts)));
        assertEq(xeal.preview(passId, 0, oldPhone, staff).bits & BIT_HOLDER, 0);

        // The buyer gets in at the main door, but not at the "original holders only" door.
        Presentation memory p = _direct(passId, strangerKey);
        Decision memory d = xeal.preview(passId, 1, p, staff);
        assertEq(d.bits & BIT_ORIGINAL, 0);
        assertFalse(d.admitted);
        vm.prank(staff);
        xeal.checkIn(passId, 0, p);
    }

    // ───────────────────────────── money ─────────────────────────────

    function test_Withdraw_AfterTheEventWithPinnedFee() public {
        uint256 id = _create(_config(), SINGLE);
        _buy(id, holder);
        _buy(id, holder);
        _buy(id, stranger);
        vm.prank(owner);
        xeal.setProtocolFee(500); // does not touch existing events
        vm.prank(org);
        vm.expectRevert(Xeal.EventNotOver.selector);
        xeal.withdraw(id, org);
        vm.warp(xeal.eventInfo(id).endsAt);
        uint256 before = org.balance;
        vm.prank(org);
        xeal.withdraw(id, org);
        assertEq(org.balance - before, 0.0294 ether);
        assertEq(xeal.protocolFees(address(0)), 0.0006 ether);
        assertEq(xeal.eventInfo(id).revenue, 0);
        xeal.withdrawFees(address(0));
        assertEq(treasury.balance, 0.0006 ether);
        vm.prank(org);
        vm.expectRevert(Xeal.EventOver.selector);
        xeal.cancelEvent(id);
    }

    function test_Cancel_EveryoneGetsTheirMoneyBack() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 a = _buy(id, holder);
        vm.prank(stranger);
        uint256 b = xeal.claim{value: 0.05 ether}(id, 1, stranger, 1);
        vm.prank(holder);
        vm.expectRevert(Xeal.EventNotCancelled.selector);
        xeal.refund(a);
        vm.prank(org);
        xeal.cancelEvent(id);

        uint256 hb = holder.balance;
        uint256 sb = stranger.balance;
        xeal.refund(a); // anyone can push a refund; the money goes to the holder
        xeal.refund(b);
        assertEq(holder.balance - hb, 0.01 ether);
        assertEq(stranger.balance - sb, 0.05 ether);
        assertEq(address(xeal).balance, 0);
        assertEq(uint8(xeal.passInfo(a).paid), 0);
        assertTrue(xeal.passInfo(a).refunded);
        vm.expectRevert(Xeal.NothingToRefund.selector);
        xeal.refund(a);
        vm.warp(xeal.eventInfo(id).endsAt);
        vm.prank(org);
        vm.expectRevert(Xeal.EventIsCancelled.selector);
        xeal.withdraw(id, org);
        vm.prank(holder);
        vm.expectRevert(Xeal.EventIsCancelled.selector);
        xeal.claim{value: 0.01 ether}(id, 0, holder, 1);
    }

    function test_Revoke_WithRefundSetsMoneyAside() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 a = _buy(id, holder);
        uint256 b = _buy(id, stranger);
        vm.prank(org);
        xeal.revoke(a, true);
        vm.prank(org);
        xeal.revoke(b, false);
        assertEq(xeal.eventInfo(id).revenue, 0.01 ether);
        uint256 hb = holder.balance;
        xeal.refund(a);
        assertEq(holder.balance - hb, 0.01 ether);
        vm.expectRevert(Xeal.EventNotCancelled.selector);
        xeal.refund(b);
        vm.warp(xeal.eventInfo(id).endsAt);
        vm.prank(org);
        xeal.withdraw(id, org);
        assertEq(org.balance, 0.0098 ether);
    }

    function test_Refund_FailedPayoutReverts() public {
        uint256 id = _create(_config(), SINGLE);
        RefuseOKB wall = new RefuseOKB();
        vm.deal(address(wall), 1 ether);
        vm.prank(address(wall));
        uint256 passId = xeal.claim{value: 0.01 ether}(id, 0, address(wall), 1);
        vm.prank(org);
        xeal.cancelEvent(id);
        vm.expectRevert(Xeal.TransferFailed.selector);
        xeal.refund(passId);
        assertEq(xeal.passInfo(passId).paid, 0.01 ether);
    }

    function test_RefundMany_OneTransactionForAWholeEvent() public {
        uint256 id = _create(_config(), SINGLE);
        uint256 a = _buy(id, holder);
        vm.prank(stranger);
        uint256 b = xeal.claim{value: 0.05 ether}(id, 1, stranger, 1);
        RefuseOKB wall = new RefuseOKB();
        vm.deal(address(wall), 1 ether);
        vm.prank(address(wall));
        uint256 c = xeal.claim{value: 0.01 ether}(id, 0, address(wall), 1);
        address[] memory guests = new address[](1);
        guests[0] = staff;
        vm.prank(org);
        uint256 free = xeal.issue(id, guests, 0);

        uint256[] memory all = new uint256[](4);
        (all[0], all[1], all[2], all[3]) = (a, b, c, free);
        xeal.refundMany(all); // not cancelled yet: nothing is refundable, nothing moves
        assertEq(address(xeal).balance, 0.07 ether);

        vm.prank(org);
        xeal.cancelEvent(id);
        uint256 hb = holder.balance;
        uint256 sb = stranger.balance;
        xeal.refundMany(all);
        assertEq(holder.balance - hb, 0.01 ether);
        assertEq(stranger.balance - sb, 0.05 ether);
        assertTrue(xeal.passInfo(a).refunded && xeal.passInfo(b).refunded);
        // The contract that refuses OKB is skipped, so it cannot block everyone else's refund.
        assertEq(xeal.passInfo(c).paid, 0.01 ether);
        assertEq(xeal.eventInfo(id).revenue, 0.01 ether);
        assertEq(address(xeal).balance, 0.01 ether);
        xeal.refundMany(all); // a second run changes nothing
        assertEq(stranger.balance - sb, 0.05 ether);

        uint256[] memory tooMany = new uint256[](101);
        vm.expectRevert(Xeal.TooLarge.selector);
        xeal.refundMany(tooMany);
    }

    function test_RefundMany_SmartWalletsRefundedGasBurnersSkipped() public {
        uint256 id = _create(_config(), SINGLE);
        AcceptOKB smart = new AcceptOKB();
        uint256[] memory ids = new uint256[](3);
        ids[0] = xeal.claim{value: 0.01 ether}(id, 0, address(smart), 1);
        ids[1] = xeal.claim{value: 0.01 ether}(id, 0, address(new BurnGas()), 1);
        ids[2] = _buy(id, holder);
        vm.prank(org);
        xeal.cancelEvent(id);
        uint256 hb = holder.balance;
        xeal.refundMany(ids);
        // A smart-account wallet that takes OKB (as EIP-7702 accounts on X Layer do) is refunded in the batch.
        assertEq(address(smart).balance, 0.01 ether);
        assertTrue(xeal.passInfo(ids[0]).refunded);
        // A holder that burns its gas allowance is skipped and stays refundable; the rest of the batch goes through.
        assertEq(xeal.passInfo(ids[1]).paid, 0.01 ether);
        assertFalse(xeal.passInfo(ids[1]).refunded);
        assertEq(holder.balance - hb, 0.01 ether);
        assertEq(xeal.eventInfo(id).revenue, 0.01 ether);
    }

    function test_RefundMany_FrozenStablecoinHolderSkipped() public {
        vm.prank(owner);
        xeal.setCurrency(address(usd), true);
        EventConfig memory c = _config();
        c.currency = address(usd);
        c.price = 25e6;
        uint256 id = _create(c, SINGLE);
        usd.mint(holder, 100e6);
        uint256[] memory ids = new uint256[](2);
        vm.startPrank(holder);
        usd.approve(address(xeal), 50e6);
        ids[0] = xeal.claim(id, 0, holder, 1);
        ids[1] = xeal.claim(id, 0, stranger, 1);
        vm.stopPrank();
        usd.freeze(stranger, true);
        vm.prank(org);
        xeal.cancelEvent(id);

        // A wallet the token has frozen cannot block the batch: it is skipped and keeps its refund.
        xeal.refundMany(ids);
        assertEq(usd.balanceOf(holder), 75e6);
        assertTrue(xeal.passInfo(ids[0]).refunded);
        assertEq(xeal.passInfo(ids[1]).paid, 25e6);
        assertFalse(xeal.passInfo(ids[1]).refunded);
        assertEq(xeal.eventInfo(id).revenue, 25e6);

        // Once the token lets it go, the same call pays it.
        usd.freeze(stranger, false);
        xeal.refundMany(ids);
        assertEq(usd.balanceOf(stranger), 25e6);
        assertEq(xeal.eventInfo(id).revenue, 0);
        assertEq(usd.balanceOf(address(xeal)), 0);
    }

    // ───────────────────────────── TapeOut host ─────────────────────────────

    function test_LinkHost_CircuitHolderBecomesOrganizer() public {
        uint256 id = _create(_config(), SINGLE);
        cpu.setOwner(42, stranger);
        vm.prank(org);
        vm.expectRevert(Xeal.NotHost.selector);
        xeal.linkHost(id, address(cpu), 42);

        cpu.setOwner(42, org);
        vm.prank(org);
        xeal.linkHost(id, address(cpu), 42);
        assertEq(xeal.organizerOf(id), org);

        // Selling the circuit NFT hands over the event.
        cpu.setOwner(42, stranger);
        assertEq(xeal.organizerOf(id), stranger);
        vm.prank(org);
        vm.expectRevert(Xeal.NotOrganizer.selector);
        xeal.announce(id, "still mine?");
        vm.prank(stranger);
        xeal.announce(id, "Doors at 8.");
        vm.prank(stranger);
        xeal.linkHost(id, address(0), 0);
        assertEq(xeal.organizerOf(id), org);
    }

    // ───────────────────────────── owner ─────────────────────────────

    function test_Owner_Limits() public {
        vm.startPrank(owner);
        vm.expectRevert(Xeal.FeeTooHigh.selector);
        xeal.setProtocolFee(501);
        vm.expectRevert(Xeal.ZeroAddress.selector);
        xeal.setTreasury(address(0));
        vm.expectRevert(Xeal.ZeroAddress.selector);
        xeal.setCurrency(makeAddr("eoa"), true);
        vm.stopPrank();
        vm.prank(stranger);
        vm.expectRevert();
        xeal.setSalesPaused(true);
    }

    // ───────────────────────────── art ─────────────────────────────

    function test_Renderer_DrawsLiveStatus() public {
        XealRenderer art = new XealRenderer(xeal);
        vm.prank(owner);
        xeal.setRenderer(IXealRenderer(address(art)));
        EventConfig memory c = _config();
        Gate[] memory gs = new Gate[](1);
        gs[0] = _gate(SINGLE);
        vm.prank(org);
        uint256 id = xeal.createEvent('Rooftop <script>"x"</script>', c, gs, "");
        address[] memory s = new address[](1);
        s[0] = staff;
        vm.prank(org);
        xeal.setStaff(id, s, true);
        uint256 passId = _buy(id, holder);

        string memory uri = passes.tokenURI(passId);
        assertEq(_prefix(uri, 29), "data:application/json;base64,");
        string memory before = art.svg(passId);
        assertTrue(_contains(before, ">Valid<"));
        assertFalse(_contains(before, "<script>"));

        _openDoors();
        vm.prank(staff);
        xeal.checkIn(passId, 0, _direct(passId, holderKey));
        string memory afterEntry = art.svg(passId);
        assertTrue(_contains(afterEntry, ">Entered<"));
        vm.writeFile("out/pass-preview.svg", afterEntry);
    }

    function _prefix(string memory s, uint256 n) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        bytes memory out = new bytes(n);
        for (uint256 i; i < n; ++i) {
            out[i] = b[i];
        }
        return string(out);
    }

    function _contains(string memory hay, string memory needle) internal pure returns (bool) {
        bytes memory h = bytes(hay);
        bytes memory n = bytes(needle);
        if (n.length > h.length) return false;
        for (uint256 i; i <= h.length - n.length; ++i) {
            bool ok = true;
            for (uint256 j; j < n.length; ++j) {
                if (h[i + j] != n[j]) {
                    ok = false;
                    break;
                }
            }
            if (ok) return true;
        }
        return false;
    }

    // ───────────────────────────── fuzz ─────────────────────────────

    /// @dev Whatever circuit a door uses, the verdict is exactly that circuit's truth table at the measured facts.
    function testFuzz_VerdictIsTheCircuitTruthTable(uint256 table, bool vip, bool fresh, bool phone, bool asStaff)
        public
    {
        cpu.set(77, 8, 1, 0, 40, table);
        uint256 id = _create(_config(), 77);
        uint256 passId;
        vm.prank(holder);
        passId = xeal.claim{value: vip ? 0.05 ether : 0.01 ether}(id, vip ? 1 : 0, holder, 1);
        _openDoors();
        Presentation memory p =
            phone ? _phone(passId, holderKey, uint64(block.timestamp + 1 hours)) : _direct(passId, holderKey);
        if (!fresh) vm.warp(block.timestamp + CODE_TTL + 1);
        Decision memory d = xeal.preview(passId, 0, p, asStaff ? staff : stranger);
        assertEq(d.admitted, (table >> d.bits) & 1 == 1);
        assertEq(d.bits & BIT_VIP != 0, vip);
        assertEq(d.bits & BIT_STAFF != 0, asStaff);
        assertEq(d.bits & BIT_FRESH != 0, fresh);
    }
}
