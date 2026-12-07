// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test, console2} from "forge-std/Test.sol";

import {Xeal} from "../src/Xeal.sol";
import {XealPass} from "../src/XealPass.sol";
import {ITapeCircuits, ITapeFactory} from "../src/interfaces/ITapeOut.sol";
import {
    BIT_VALID,
    BIT_OPEN,
    BIT_FRESH,
    BIT_HOLDER,
    BIT_STAFF,
    BIT_RETURNING,
    CODE_TYPEHASH,
    EventConfig,
    Gate,
    Presentation,
    Decision
} from "../src/XealTypes.sol";

/// @notice Runs against X Layer mainnet state: tapes out a real door rule on TapeOut processor 0
/// (REF-only, so no transistor tokens are needed), checks all 256 rows of its truth table through
/// the processor's own `eval`, then runs Xeal's full door flow on top of it.
/// Run with: forge test --match-contract XealFork --fork-url https://rpc.xlayer.tech -vv
contract XealForkTest is Test {
    ITapeFactory internal constant FACTORY = ITapeFactory(0x1f09DAeFA827f02CBb40967cc91b259763760761);
    ITapeCircuits internal constant CPU0 = ITapeCircuits(0x839bdD6fa7A66416A609A735e11DE5411B98574e);
    uint64 internal constant NAND_CELL = 105;

    uint8 internal constant DOOR = BIT_VALID | BIT_OPEN | BIT_FRESH | BIT_HOLDER | BIT_STAFF;

    bytes internal net;
    uint24 internal next = 10; // 0, 1 = constants; 2..9 = the eight facts

    function setUp() public {
        if (block.chainid != 196) vm.skip(true);
    }

    function _nand(uint24 a, uint24 b) internal returns (uint24 s) {
        net = abi.encodePacked(net, uint8(2), address(CPU0), NAND_CELL, uint8(2), uint8(1), a, b);
        s = next++;
    }

    function _not(uint24 a) internal returns (uint24) {
        return _nand(a, a);
    }

    /// @dev VALID & OPEN & FRESH & HOLDER & STAFF & !RETURNING, as eleven NAND cells.
    function _singleEntryNetlist() internal returns (bytes memory) {
        uint24 x = _not(_nand(2, 3)); // VALID & OPEN
        x = _not(_nand(x, 4)); // & FRESH
        x = _not(_nand(x, 5)); // & HOLDER
        x = _not(_nand(x, 6)); // & STAFF
        uint24 notReturning = _not(9);
        _not(_nand(x, notReturning)); // & !RETURNING  -> last signal = output
        return net;
    }

    function _tapeout(bytes memory netlist) internal returns (uint256 id) {
        address fab = makeAddr("fab");
        uint256 fee = CPU0.TAPEOUT_FEE();
        vm.deal(fab, 1 ether);
        vm.prank(fab);
        id = CPU0.tapeout{value: fee}(netlist, 8, 1);
    }

    function test_Fork_RealCircuitIsTheDoorRule() public {
        assertTrue(FACTORY.isCPU(address(CPU0)));
        uint256 id = _tapeout(_singleEntryNetlist());
        (uint32 nIn, uint32 nOut, uint32 nState, uint32 gates) = CPU0.circuitInfo(id);
        assertEq(nIn, 8);
        assertEq(nOut, 1);
        assertEq(nState, 0);
        assertEq(gates, 11);
        assertEq(CPU0.netlist(id), net);

        for (uint256 x; x < 256; ++x) {
            // forge-lint: disable-next-line(unsafe-typecast) x < 256
            bytes memory out = CPU0.eval(id, abi.encodePacked(uint8(x)));
            bool expected = x & DOOR == DOOR && x & BIT_RETURNING == 0;
            assertEq(uint8(out[0]) & 1 == 1, expected);
        }
        uint256 g = gasleft();
        CPU0.eval(id, abi.encodePacked(uint8(DOOR)));
        console2.log("eval gas, 11-gate rule:", g - gasleft());
    }

    function _present(Xeal xeal, uint256 key, uint256 passId) internal view returns (Presentation memory p) {
        p.device = vm.addr(key);
        p.ts = uint64(block.timestamp);
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("Xeal"),
                keccak256("1"),
                block.chainid,
                address(xeal)
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(
            key, keccak256(abi.encodePacked("\x19\x01", domain, keccak256(abi.encode(CODE_TYPEHASH, passId, p.ts))))
        );
        p.code = abi.encodePacked(r, s, v);
    }

    function _event(Xeal xeal, uint256 rule, address org) internal returns (uint256 eventId) {
        EventConfig memory c;
        c.startsAt = uint64(block.timestamp + 1 hours);
        c.endsAt = uint64(block.timestamp + 5 hours);
        c.price = 0.001 ether;
        c.vipPrice = xeal.NOT_FOR_SALE();
        Gate[] memory gs = new Gate[](1);
        // forge-lint: disable-next-line(unsafe-typecast) circuit ids are u64 (TAP-02 REF)
        gs[0] = Gate({cpu: address(CPU0), circuitId: uint64(rule), maxUses: 0, opensAt: 0, closesAt: 0});
        vm.prank(org);
        uint256 g0 = gasleft();
        eventId = xeal.createEvent("Fork Night", c, gs, bytes('{"city":"Hong Kong"}'));
        console2.log("createEvent gas:", g0 - gasleft());
    }

    function test_Fork_FullDoorFlow() public {
        uint256 rule = _tapeout(_singleEntryNetlist());
        address org = makeAddr("org");
        uint256 holderKey = 0xB0B;
        vm.deal(vm.addr(holderKey), 1 ether);
        Xeal xeal = new Xeal(address(this), FACTORY, address(this), 200);
        uint256 eventId = _event(xeal, rule, org);

        vm.prank(vm.addr(holderKey));
        uint256 g0 = gasleft();
        uint256 passId = xeal.claim{value: 0.001 ether}(eventId, 0, vm.addr(holderKey), 1);
        console2.log("claim gas:", g0 - gasleft());
        assertEq(xeal.passes().ownerOf(passId), vm.addr(holderKey));

        Presentation memory p = _present(xeal, holderKey, passId);
        assertTrue(xeal.preview(passId, 0, p, org).admitted);
        vm.prank(org);
        g0 = gasleft();
        xeal.checkIn(passId, 0, p);
        console2.log("checkIn gas:", g0 - gasleft());

        // A second entry through a single-entry door is refused by the TapeOut circuit.
        vm.warp(block.timestamp + 3);
        p = _present(xeal, holderKey, passId);
        assertFalse(xeal.preview(passId, 0, p, org).admitted);
        vm.prank(org);
        vm.expectRevert();
        xeal.checkIn(passId, 0, p);
    }
}
