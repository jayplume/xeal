// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC721Enumerable} from "@openzeppelin/contracts/token/ERC721/extensions/ERC721Enumerable.sol";

import {IXealRenderer} from "./interfaces/IXealRenderer.sol";

interface IXealCore {
    function renderer() external view returns (IXealRenderer);
}

/// @title XealPass: the passes of Xeal as NFTs (ERC-721, and ERC-5192 when soulbound)
/// @notice Only the Xeal contract mints. A pass of an event that forbids resale is soulbound from birth.
/// A transfer of a transferable pass is remembered for good: it switches off the ORIGINAL fact at the door.
contract XealPass is ERC721Enumerable {
    uint8 private constant LOCKED = 1;
    uint8 private constant MOVED = 2;

    /// @notice The Xeal contract, the only minter.
    address public immutable core;

    mapping(uint256 passId => uint8) private _flags;

    /// @dev ERC-5192: the pass can never be transferred.
    event Locked(uint256 tokenId);

    error OnlyCore();
    error Soulbound();

    constructor(address core_) ERC721("Xeal Pass", "XEAL") {
        core = core_;
    }

    function mint(address to, uint256 passId, bool soulbound) external {
        if (msg.sender != core) revert OnlyCore();
        _mint(to, passId);
        if (soulbound) {
            _flags[passId] = LOCKED;
            emit Locked(passId);
        }
    }

    /// @notice The holder (address(0) for a pass that does not exist) and whether the pass ever changed hands.
    function holderOf(uint256 passId) external view returns (address holder, bool moved) {
        return (_ownerOf(passId), _flags[passId] & MOVED != 0);
    }

    /// @notice ERC-5192: true when the pass can never be transferred.
    function locked(uint256 passId) external view returns (bool) {
        _requireOwned(passId);
        return _flags[passId] & LOCKED != 0;
    }

    function tokenURI(uint256 passId) public view override returns (string memory) {
        _requireOwned(passId);
        IXealRenderer r = IXealCore(core).renderer();
        return address(r) == address(0) ? "" : r.tokenURI(passId);
    }

    function supportsInterface(bytes4 interfaceId) public view override returns (bool) {
        return interfaceId == 0xb45a3c0e || super.supportsInterface(interfaceId);
    }

    function _update(address to, uint256 passId, address auth) internal override returns (address from) {
        from = super._update(to, passId, auth);
        if (from != address(0) && to != address(0)) {
            uint8 f = _flags[passId];
            if (f & LOCKED != 0) revert Soulbound();
            if (f & MOVED == 0) _flags[passId] = f | MOVED;
        }
    }
}
