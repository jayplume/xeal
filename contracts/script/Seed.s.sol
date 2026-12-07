// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/console2.sol";
import {XLayer} from "./XLayer.sol";
import {Xeal} from "../src/Xeal.sol";
import {CODE_TYPEHASH, EventConfig, Gate, Presentation} from "../src/XealTypes.sol";

/// @notice Step 3: the showcase. Three events on X Layer, each saying plainly that it is a demo:
///  1. Xeal Launch Night: paid, soulbound, three doors, owned by the "One entry" rule circuit (linkHost).
///     Its passes cost real OKB, so it is cancelled before its date and every buyer can refund in full.
///  2. Xeal Builders Day: free, with a self check-in door and a box-office desk.
///  3. Judges' Door: open right now. The relayer is its organizer, so judges get passes and scans without gas.
/// Runs once per deployment file; set RESEED=true to add a second set.
///   forge script script/Seed.s.sol --rpc-url xlayer --broadcast
contract Seed is XLayer {
    Xeal internal xeal;
    string internal deployment;
    uint256 internal deployerPk;
    uint256 internal relayerPk;

    function _rule(string memory slug) internal view returns (uint64) {
        return uint64(vm.parseJsonUint(deployment, string.concat(".rules.", slug)));
    }

    function _gate(string memory slug, uint8 maxUses, uint64 opensAt) internal view returns (Gate memory) {
        return Gate({cpu: address(CPU0), circuitId: _rule(slug), maxUses: maxUses, opensAt: opensAt, closesAt: 0});
    }

    function run() external {
        deployerPk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        relayerPk = vm.envUint("RELAYER_PRIVATE_KEY");
        address deployer = vm.addr(deployerPk);
        address relayer = vm.addr(relayerPk);
        deployment = vm.readFile(_out());
        require(
            !vm.keyExistsJson(deployment, ".events") || vm.envOr("RESEED", false),
            "The showcase events are already on chain. Set RESEED=true to add a second set."
        );
        xeal = Xeal(vm.parseJsonAddress(deployment, ".xeal"));

        uint64 day = 1 days;
        uint64 t = uint64(block.timestamp);

        // ── 1. Xeal Launch Night ──
        // Two months out, so it stays upcoming through judging and can be cancelled (refunds open) before it ends.
        EventConfig memory c;
        c.startsAt = t + 60 * day;
        c.endsAt = c.startsAt + 7 hours;
        c.price = 0.01 ether;
        c.vipPrice = 0.05 ether;
        c.capacity = 300;
        c.maxPerWallet = 4;
        Gate[] memory gs = new Gate[](3);
        gs[0] = _gate("one-entry", 0, c.startsAt - 30 minutes);
        gs[1] = _gate("vip-only", 0, c.startsAt);
        gs[2] = _gate("re-entry", 2, c.startsAt);

        vm.startBroadcast(deployerPk);
        uint256 launch = xeal.createEvent(
            "Xeal Launch Night",
            c,
            gs,
            bytes(
                '{"v":1,"tagline":"A demo of a paid event: three doors, three rules.","description":"A working demo for the TapeOut Accelerate judges, not a real party. Passes and payments are real: ticket money waits in the contract, and this event will be cancelled before its date so every buyer can take a full refund. Each door runs its own TapeOut circuit; read the rules below before you buy.","venue":"Demo event","city":"Online","tz":"UTC","doors":["Main door","VIP lounge","Bar, two drinks"],"tiers":["General","VIP"]}'
            )
        );
        xeal.linkHost(launch, address(CPU0), _rule("one-entry"));
        address[] memory to = new address[](2);
        to[0] = deployer;
        to[1] = relayer;
        xeal.issue(launch, to, 0);
        to = new address[](1);
        to[0] = deployer;
        xeal.issue(launch, to, 1);
        xeal.announce(
            launch,
            "This is a demo event. It will be cancelled before its date, and every paid pass can then be refunded in full."
        );

        // ── 2. Xeal Builders Day ──
        c.startsAt = t + 67 * day;
        c.endsAt = c.startsAt + 9 hours;
        c.price = 0;
        c.vipPrice = xeal.NOT_FOR_SALE();
        c.capacity = 120;
        c.maxPerWallet = 1;
        gs = new Gate[](3);
        gs[0] = _gate("re-entry", 0, c.startsAt - 1 hours);
        gs[1] = _gate("self-check-in", 0, c.startsAt);
        gs[2] = _gate("box-office", 0, c.startsAt - 1 hours);
        uint256 builders = xeal.createEvent(
            "Xeal Builders Day",
            c,
            gs,
            bytes(
                '{"v":1,"tagline":"A demo of a free event: one pass per wallet.","description":"A working demo for the TapeOut Accelerate judges, not a real meetup. Claim a free pass to see a free event from the guest side: a self check-in door and a front desk, each with its own TapeOut rule. Nothing is charged but gas.","venue":"Demo event","city":"Online","tz":"UTC","doors":["Hall","Workshop room","Front desk"],"tiers":["General"]}'
            )
        );
        xeal.claim(builders, 0, deployer, 1);
        vm.stopBroadcast();

        // ── 3. Judges' Door (run by the relayer) ──
        c.startsAt = t;
        c.endsAt = t + 45 * day;
        c.price = 0;
        c.vipPrice = xeal.NOT_FOR_SALE();
        c.capacity = 0;
        c.maxPerWallet = 0;
        gs = new Gate[](3);
        gs[0] = _gate("one-entry", 0, t);
        gs[1] = _gate("vip-only", 0, t);
        gs[2] = _gate("re-entry", 2, t);
        vm.startBroadcast(relayerPk);
        uint256 judges = xeal.createEvent(
            "Judges' Door",
            c,
            gs,
            bytes(
                '{"v":1,"tagline":"Walk through a door that runs on X Layer.","description":"A live event for the TapeOut Accelerate judges. Get a pass in one tap, show its live code, and be checked in by a TapeOut circuit on X Layer. Gas is on us.","venue":"Anywhere","city":"Online","tz":"UTC","doors":["Front door","VIP lounge","Coffee bar, two cups"],"tiers":["General","VIP"]}'
            )
        );
        to = new address[](2);
        to[0] = deployer;
        to[1] = relayer;
        uint256 first = xeal.issue(judges, to, 0);
        xeal.announce(judges, "Welcome. Every scan here is a TapeOut circuit evaluation on X Layer, and gas is on us.");
        // A first real entry, so the activity feed is not empty: the deployer's pass, scanned by the relayer.
        xeal.checkIn(first, 0, _present(deployerPk, first));
        vm.stopBroadcast();

        string memory o = "events";
        vm.serializeUint(o, "launch", launch);
        vm.serializeUint(o, "builders", builders);
        string memory ev = vm.serializeUint(o, "judges", judges);
        vm.writeJson(ev, _out(), ".events");
        console2.log("events", launch, builders, judges);
    }

    function _present(uint256 holderPk, uint256 passId) internal view returns (Presentation memory p) {
        p.device = vm.addr(holderPk);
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
            holderPk,
            keccak256(abi.encodePacked("\x19\x01", domain, keccak256(abi.encode(CODE_TYPEHASH, passId, p.ts))))
        );
        p.code = abi.encodePacked(r, s, v);
    }
}
