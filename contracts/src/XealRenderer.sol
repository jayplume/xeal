// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

import {Xeal} from "./Xeal.sol";
import {IXealRenderer} from "./interfaces/IXealRenderer.sol";
import {EventInfo, Gate, Pass} from "./XealTypes.sol";

/// @title XealRenderer: a pass drawn entirely on X Layer
/// @notice The seal in the middle has eight notches, one per fact the door measures. The notches a pass
/// carries on its own (valid, never resold, VIP, already inside) are lit; the four measured at the door
/// (doors open, fresh code, holder's phone, staff scan) stay dark until a scan. The status updates live.
contract XealRenderer is IXealRenderer {
    using Strings for uint256;

    struct View {
        uint256 passId;
        uint256 eventId;
        string name;
        string status;
        string tier;
        bool live;
        bool soulbound;
        uint8 lit;
    }

    Xeal public immutable xeal;

    // Notch centres around the seal (r = 170 around 300,360), from the top, clockwise: inputs 0..7.
    uint256[16] private NOTCH =
        [uint256(300), 190, 420, 240, 470, 360, 420, 480, 300, 530, 180, 480, 130, 360, 180, 240];

    constructor(Xeal xeal_) {
        xeal = xeal_;
    }

    function tokenURI(uint256 passId) external view returns (string memory) {
        View memory v = _view(passId);
        string memory rule = _rule(v.eventId);
        string memory json = string.concat(
            '{"name":"',
            v.name,
            " #",
            passId.toString(),
            '","description":"A Xeal pass. Its doors are TapeOut circuits on X Layer: ',
            rule,
            '","image":"data:image/svg+xml;base64,',
            Base64.encode(bytes(_svg(v))),
            '","attributes":',
            _attributes(v, rule),
            "}"
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    /// @notice Just the picture, for apps that want to show the on-chain art.
    function svg(uint256 passId) external view returns (string memory) {
        return _svg(_view(passId));
    }

    function _view(uint256 passId) internal view returns (View memory v) {
        Pass memory p = xeal.passInfo(passId);
        EventInfo memory e = xeal.eventInfo(p.eventId);
        (, bool moved) = xeal.passes().holderOf(passId);
        v.passId = passId;
        v.eventId = p.eventId;
        v.name = _clean(xeal.eventName(p.eventId));
        v.status = _status(p, e);
        v.tier = p.tier == 0 ? "General" : "VIP";
        v.live = !p.revoked && !e.cancelled && !p.refunded;
        v.soulbound = !e.transferable;
        v.lit = (v.live ? 1 : 0) | (moved ? 0 : 32) | (p.tier != 0 ? 64 : 0) | (p.firstEntryAt != 0 ? 128 : 0);
    }

    function _svg(View memory v) internal view returns (string memory) {
        string memory ring = v.live ? "#F5C400" : "#5E6B7D";
        string memory head = string.concat(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 840"><rect width="600" height="840" fill="#0A1A2F"/>',
            '<rect x="20" y="20" width="560" height="800" fill="none" stroke="#1F3550" stroke-width="2"/>',
            '<text x="44" y="78" font-family="Archivo,Helvetica,Arial,sans-serif" font-weight="800" font-size="30" fill="#F4F6F8">Xeal</text>',
            '<text x="556" y="78" text-anchor="end" font-family="Helvetica,Arial,sans-serif" font-size="18" fill="#8B97A8">Pass ',
            v.passId.toString(),
            "</text>"
        );
        string memory foot = string.concat(
            '<text x="300" y="640" text-anchor="middle" font-family="Archivo,Helvetica,Arial,sans-serif" font-weight="800" font-size="',
            bytes(v.name).length > 22 ? "26" : "40",
            '" fill="#F4F6F8">',
            v.name,
            '</text><text x="300" y="684" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="20" fill="#8B97A8">',
            v.tier,
            v.soulbound ? ", soulbound" : "",
            "</text>"
        );
        return string.concat(head, _seal(ring, v.lit), foot, _chip(v.status, v.live), "</svg>");
    }

    function _seal(string memory ring, uint8 lit) internal view returns (string memory out) {
        out = string.concat(
            '<circle cx="300" cy="360" r="170" fill="none" stroke="',
            ring,
            '" stroke-width="6"/><path d="M236 296 L364 424 M364 296 L236 424" stroke="#F4F6F8" stroke-width="30" stroke-linecap="square"/>'
        );
        for (uint256 i; i < 8; ++i) {
            // forge-lint: disable-next-line(incorrect-shift) bit i of `lit`
            bool on = lit & (1 << i) != 0;
            out = string.concat(
                out,
                '<circle cx="',
                NOTCH[2 * i].toString(),
                '" cy="',
                NOTCH[2 * i + 1].toString(),
                '" r="13" fill="',
                on ? ring : "#0A1A2F",
                '" stroke="',
                ring,
                '" stroke-width="4"/>'
            );
        }
    }

    function _chip(string memory status, bool live) internal pure returns (string memory) {
        return string.concat(
            '<rect x="220" y="722" width="160" height="48" rx="24" fill="',
            live ? "#F5C400" : "none",
            '" stroke="',
            live ? "#F5C400" : "#5E6B7D",
            '" stroke-width="2"/><text x="300" y="754" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-weight="700" font-size="20" fill="',
            live ? "#0A1A2F" : "#C9D1DC",
            '">',
            status,
            "</text>"
        );
    }

    function _attributes(View memory v, string memory rule) internal pure returns (string memory) {
        return string.concat(
            "[",
            _attr("Event", v.name, false),
            _attr("Event ID", v.eventId.toString(), false),
            _attr("Tier", v.tier, false),
            _attr("Status", v.status, false),
            _attr("Resale", v.soulbound ? "Soulbound" : "Allowed", false),
            _attr("Door rule", rule, true),
            "]"
        );
    }

    function _rule(uint256 eventId) internal view returns (string memory) {
        Gate[] memory gates = xeal.gatesOf(eventId);
        if (gates.length == 0) return "no doors yet.";
        return string.concat(
            "circuit ",
            uint256(gates[0].circuitId).toString(),
            " on processor ",
            Strings.toHexString(gates[0].cpu),
            gates.length > 1 ? string.concat(" and ", (gates.length - 1).toString(), " more doors.") : "."
        );
    }

    function _status(Pass memory p, EventInfo memory e) internal view returns (string memory) {
        if (p.refunded) return "Refunded";
        if (e.cancelled) return "Cancelled";
        if (p.revoked) return "Revoked";
        if (p.firstEntryAt != 0) return "Entered";
        if (block.timestamp >= e.endsAt) return "Ended";
        return "Valid";
    }

    function _attr(string memory key, string memory value, bool last) internal pure returns (string memory) {
        return string.concat('{"trait_type":"', key, '","value":"', value, last ? '"}' : '"},');
    }

    /// @dev Event names are free text: drop anything that could break JSON or SVG.
    function _clean(string memory s) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c < 0x20 || c == '"' || c == "\\" || c == "<" || c == ">" || c == "&") b[i] = " ";
        }
        return string(b);
    }
}
