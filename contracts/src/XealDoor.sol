// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

import {ITapeCircuits, ITapeFactory} from "./interfaces/ITapeOut.sol";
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
    MAX_RULE_GATES,
    EVAL_GAS,
    DELEGATE_TYPEHASH,
    CODE_TYPEHASH,
    Pass,
    EventInfo,
    Gate,
    Presentation,
    Decision,
    DoorContext
} from "./XealTypes.sol";

/// @title XealDoor: the door logic of Xeal, as a linked library
/// @notice Measures the eight facts about a pass and a scan, then asks the gate's TapeOut circuit.
/// It runs inside Xeal (DELEGATECALL), so it reads Xeal's storage and calls TapeOut as Xeal.
library XealDoor {
    error BadRule();

    /// @notice The door's answer for one pass at one gate. Changes nothing.
    function decide(Pass storage ps, EventInfo storage e, Gate storage g, Presentation calldata p, DoorContext memory c)
        external
        view
        returns (Decision memory d)
    {
        d.eventId = c.eventId;
        d.holder = c.holder;
        d.cpu = g.cpu;
        d.circuitId = g.circuitId;
        d.uses = uint8(ps.uses >> (uint256(c.gate) * 8));

        uint8 bits;
        if (!ps.revoked && !e.cancelled) bits |= BIT_VALID;
        if (block.timestamp >= g.opensAt && (g.closesAt == 0 || block.timestamp < g.closesAt)) bits |= BIT_OPEN;
        if (p.device != address(0)) {
            bytes32 codeDigest = MessageHashUtils.toTypedDataHash(
                c.domainSeparator, keccak256(abi.encode(CODE_TYPEHASH, c.passId, p.ts))
            );
            if (_valid(p.device, codeDigest, p.code)) {
                if (
                    p.ts > ps.lastCodeTs && uint256(p.ts) + CODE_TTL >= block.timestamp
                        && p.ts <= block.timestamp + CLOCK_SKEW
                ) bits |= BIT_FRESH;
                if (p.device == c.holder || _delegated(c, p)) bits |= BIT_HOLDER;
            }
        }
        if (c.staff) bits |= BIT_STAFF;
        if (c.original) bits |= BIT_ORIGINAL;
        if (ps.tier != 0) bits |= BIT_VIP;
        if (d.uses != 0) bits |= BIT_RETURNING;
        d.bits = bits;

        (d.admitted, d.outputs) = evaluate(g.cpu, g.circuitId, bits);
        d.usedUp = g.maxUses != 0 && d.uses >= g.maxUses;
        if (d.usedUp) d.admitted = false;
    }

    /// @notice Run a rule circuit once on TapeOut. Output bit 0 = admit. Any failure denies (fail closed).
    function evaluate(address cpu, uint64 circuitId, uint8 bits)
        public
        view
        returns (bool admitted, bytes memory outputs)
    {
        try ITapeCircuits(cpu).eval{gas: EVAL_GAS}(circuitId, abi.encodePacked(bits)) returns (bytes memory out) {
            outputs = out;
            admitted = out.length != 0 && uint8(out[0]) & 1 == 1;
        } catch {}
    }

    /// @notice A rule must be a genuine TapeOut circuit with 8 inputs, at least one output,
    /// no state (a pure function of the facts) and a bounded gate count.
    function checkRule(ITapeFactory factory, address cpu, uint64 circuitId) external view {
        if (cpu == address(0) || !factory.isCPU(cpu)) revert BadRule();
        try ITapeCircuits(cpu).circuitInfo(circuitId) returns (
            uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount
        ) {
            if (nIn != 8 || nOut == 0 || nState != 0 || gateCount == 0 || gateCount > MAX_RULE_GATES) {
                revert BadRule();
            }
        } catch {
            revert BadRule();
        }
    }

    /// @notice EOA signatures (ECDSA) and smart-account signatures (ERC-1271) alike.
    function isValidSignature(address signer, bytes32 digest, bytes calldata signature) external view returns (bool) {
        return _valid(signer, digest, signature);
    }

    /// @dev The key's own signature first, then ERC-1271. OpenZeppelin's SignatureChecker skips ECDSA for any
    /// address with code, which rejects wallets upgraded with an EIP-7702 delegation (OKX Wallet smart accounts,
    /// for one): their key still signs for them. ECDSA cannot recover to an ordinary contract, so this admits
    /// nobody new.
    function _valid(address signer, bytes32 digest, bytes memory signature) private view returns (bool) {
        if (signer == address(0)) return false;
        (address recovered, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        if (err == ECDSA.RecoverError.NoError && recovered == signer) return true;
        return signer.code.length != 0 && SignatureChecker.isValidERC1271SignatureNow(signer, digest, signature);
    }

    function _delegated(DoorContext memory c, Presentation calldata p) private view returns (bool) {
        if (c.holder == address(0) || p.validUntil < block.timestamp) return false;
        bytes32 digest = MessageHashUtils.toTypedDataHash(
            c.domainSeparator, keccak256(abi.encode(DELEGATE_TYPEHASH, c.passId, p.device, p.validUntil))
        );
        return _valid(c.holder, digest, p.delegation);
    }
}
