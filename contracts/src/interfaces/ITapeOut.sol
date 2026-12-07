// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Read-only slices of the TapeOut protocol on X Layer that Xeal depends on.
/// Signatures follow TAP-02 §6 and TAP-10 Appendix B / Deployments, and were checked
/// against the deployed bytecode on X Layer mainnet (chainId 196) on 2026-12-05.

/// @dev A TapeOut processor ("cpu"): an ERC-721 contract that stores circuit netlists and evaluates them.
/// The processor beacon on X Layer has no owner since 2026-10-22, so evaluation semantics cannot change.
interface ITapeCircuits {
    /// @return nIn number of input bits, nOut number of output bits, nState state bits (0 = combinational),
    ///         gateCount NAND+LATCH count including gates reached through REF sub-circuits.
    function circuitInfo(uint256 id) external view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount);

    /// @notice One combinational beat. Inputs and outputs are LSB-first bit vectors (TAP-02 §5).
    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory outputs);

    function netlist(uint256 id) external view returns (bytes memory);

    function ownerOf(uint256 id) external view returns (address);

    function nextId() external view returns (uint256);

    function TAPEOUT_FEE() external view returns (uint256);

    function tapeout(bytes calldata netlistBytes, uint32 nIn, uint32 nOut) external payable returns (uint256 id);
}

/// @dev TapeOut processor factory: the registry of genuine processors.
interface ITapeFactory {
    function isCPU(address cpu) external view returns (bool);

    function cpuAt(uint256 index) external view returns (address);

    function cpuCount() external view returns (uint256);
}

/// @dev TapeOut container opener: derives and opens the ERC-6551 container of a circuit.
interface ITapeOpener {
    function accountOf(address circuits, uint256 tokenId) external view returns (address);

    function isOpened(address circuits, uint256 tokenId) external view returns (bool);

    function open(address circuits, uint256 tokenId) external payable;

    function FEE() external view returns (uint256);
}
