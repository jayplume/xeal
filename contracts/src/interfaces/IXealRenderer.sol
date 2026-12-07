// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Draws a pass's metadata (JSON + SVG). Kept outside Xeal so the art can improve
/// without touching the contract that holds passes and money.
interface IXealRenderer {
    function tokenURI(uint256 passId) external view returns (string memory);
}
