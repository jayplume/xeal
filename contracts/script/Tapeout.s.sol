// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/console2.sol";
import {XLayer} from "./XLayer.sol";

/// @notice Step 1: tape out the seven shipped door rules on TapeOut processor 0 (0.0013 OKB each).
/// Rules already taped out by the deployer are found and skipped, so the script can be re-run safely.
///   forge script script/Tapeout.s.sol --rpc-url xlayer --broadcast
contract Tapeout is XLayer {
    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(pk);
        string memory json = vm.readFile(POLICIES);
        uint256 fee = CPU0.TAPEOUT_FEE();
        console2.log("tape-out fee (wei):", fee);

        string memory rules;
        vm.startBroadcast(pk);
        for (uint256 i; i < POLICY_COUNT; ++i) {
            bytes memory netlist = vm.parseJsonBytes(json, _policyKey(i, "netlist"));
            string memory slug = vm.parseJsonString(json, _policyKey(i, "slug"));
            uint256 id = _ruleId(slug, netlist, deployer);
            if (id == 0) {
                id = CPU0.tapeout{value: fee}(netlist, 8, 1);
                console2.log("taped out", slug, id);
            } else {
                console2.log("already on chain", slug, id);
            }
            rules = vm.serializeUint("rules", slug, id);
        }
        vm.stopBroadcast();
        vm.writeJson(rules, _rulesFile());
    }
}
