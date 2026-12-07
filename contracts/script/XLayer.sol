// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script} from "forge-std/Script.sol";
import {ITapeCircuits, ITapeFactory, ITapeOpener} from "../src/interfaces/ITapeOut.sol";

/// @notice TapeOut on X Layer mainnet (chainId 196), as listed by TapeKit's kernel config and checked on chain.
abstract contract XLayer is Script {
    ITapeFactory internal constant FACTORY = ITapeFactory(0x1f09DAeFA827f02CBb40967cc91b259763760761);
    ITapeOpener internal constant OPENER = ITapeOpener(0x536adD8F30f03b69f6fbF29d425A816A0dC50106);
    /// @dev Processor 0. Every Xeal door rule is a chain of REFs to its one-gate NAND circuit #105.
    ITapeCircuits internal constant CPU0 = ITapeCircuits(0x839bdD6fa7A66416A609A735e11DE5411B98574e);
    address internal constant USDT0 = 0x779Ded0c9e1022225f8E0630b35a9b54bE713736;
    address internal constant USDC = 0x74b7F16337b8972027F6196A17a631aC6dE26d22;

    string internal constant POLICIES = "deployments/policies.json";

    uint256 internal constant POLICY_COUNT = 7;

    /// @dev Deployment name: "xlayer" for mainnet (default), "local" for a rehearsal on an anvil fork.
    function _name() internal view returns (string memory) {
        return vm.envOr("DEPLOY_NAME", string("xlayer"));
    }

    /// @dev Addresses and event ids.
    function _out() internal view returns (string memory) {
        return string.concat("deployments/", _name(), ".json");
    }

    /// @dev Circuit ids of the taped-out rules (written by step 1, checked by step 2).
    function _rulesFile() internal view returns (string memory) {
        return string.concat("deployments/", _name(), ".rules.json");
    }

    function _policyKey(uint256 i, string memory field) internal pure returns (string memory) {
        return string.concat(".policies[", vm.toString(i), "].", field);
    }

    /// @dev True when circuit `id` on processor 0 belongs to `owner` and has exactly this netlist.
    /// Note: on X Layer `nextId()` returns the NEWEST circuit id (ids 1..nextId exist), not the next one.
    function _isOurs(uint256 id, bytes memory netlist, address owner) internal view returns (bool) {
        if (id == 0 || id > CPU0.nextId()) return false;
        return CPU0.ownerOf(id) == owner && keccak256(CPU0.netlist(id)) == keccak256(netlist);
    }

    /// @dev The circuit id of a rule: the one recorded by step 1 if it checks out, otherwise a short
    /// search among the newest circuits on processor 0. Returns 0 if the rule is not on chain.
    function _ruleId(string memory slug, bytes memory netlist, address owner) internal view returns (uint256) {
        string memory file = _rulesFile();
        if (vm.exists(file)) {
            string memory j = vm.readFile(file);
            string memory key = string.concat(".", slug);
            if (vm.keyExistsJson(j, key)) {
                uint256 recorded = vm.parseJsonUint(j, key);
                if (_isOurs(recorded, netlist, owner)) return recorded;
            }
        }
        uint256 newest = CPU0.nextId();
        uint256 stop = newest > 40 ? newest - 40 : 1;
        for (uint256 id = newest; id >= stop; --id) {
            if (_isOurs(id, netlist, owner)) return id;
            if (id == 1) break;
        }
        return 0;
    }
}
