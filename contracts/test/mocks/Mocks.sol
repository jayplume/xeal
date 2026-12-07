// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @dev A stand-in TapeOut processor: each circuit is a 256-entry truth table over its 8 inputs.
contract MockCPU {
    struct Circuit {
        uint32 nIn;
        uint32 nOut;
        uint32 nState;
        uint32 gates;
        uint256 table;
        bool exists;
        bool reverts;
    }

    mapping(uint256 => Circuit) public circuits;
    mapping(uint256 => address) public owners;

    function set(uint256 id, uint32 nIn, uint32 nOut, uint32 nState, uint32 gates, uint256 table) external {
        circuits[id] = Circuit(nIn, nOut, nState, gates, table, true, false);
    }

    function setReverts(uint256 id, bool reverts) external {
        circuits[id].reverts = reverts;
    }

    function setOwner(uint256 id, address owner) external {
        owners[id] = owner;
    }

    function circuitInfo(uint256 id) external view returns (uint32, uint32, uint32, uint32) {
        Circuit memory c = circuits[id];
        require(c.exists, "no circuit");
        return (c.nIn, c.nOut, c.nState, c.gates);
    }

    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory) {
        Circuit memory c = circuits[id];
        require(c.exists, "no circuit");
        require(!c.reverts, "boom");
        uint8 x = uint8(inputs[0]);
        return abi.encodePacked(uint8((c.table >> x) & 1));
    }

    function ownerOf(uint256 id) external view returns (address) {
        address o = owners[id];
        require(o != address(0), "no token");
        return o;
    }
}

contract MockFactory {
    mapping(address => bool) public isCPU;

    function set(address cpu, bool registered) external {
        isCPU[cpu] = registered;
    }
}

contract MockUSD is ERC20 {
    constructor() ERC20("Mock USD", "mUSD") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    /// @dev Stablecoins on X Layer can freeze a wallet: every transfer to or from it then reverts.
    mapping(address => bool) public frozen;

    function freeze(address who, bool on) external {
        frozen[who] = on;
    }

    function _update(address from, address to, uint256 value) internal override {
        require(!frozen[from] && !frozen[to], "frozen");
        super._update(from, to, value);
    }
}

/// @dev A holder that refuses OKB, to check that a failed payout reverts instead of losing money.
contract RefuseOKB {
    receive() external payable {
        revert("no");
    }
}

/// @dev A smart-account wallet that takes OKB, as an EIP-7702 account on X Layer does.
contract AcceptOKB {
    receive() external payable {}
}

/// @dev A holder that burns every bit of gas it is given when paid.
contract BurnGas {
    receive() external payable {
        while (true) {}
    }
}

/// @dev A smart-contract wallet (ERC-1271) that accepts what its owner key signs.
contract MockSmartWallet {
    address public immutable key;

    constructor(address key_) {
        key = key_;
    }

    function isValidSignature(bytes32 hash, bytes calldata signature) external view returns (bytes4) {
        (address r, ECDSA.RecoverError err,) = ECDSA.tryRecover(hash, signature);
        return err == ECDSA.RecoverError.NoError && r == key ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }
}
