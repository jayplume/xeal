// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {console2} from "forge-std/console2.sol";
import {XLayer} from "./XLayer.sol";
import {Xeal} from "../src/Xeal.sol";
import {XealRenderer} from "../src/XealRenderer.sol";
import {IXealRenderer} from "../src/interfaces/IXealRenderer.sol";

/// @notice Step 2: deploy Xeal (with its pass NFT and door library) and the on-chain art, allow the two
/// main stablecoins, and write every address and rule circuit id to deployments/xlayer.json.
///   forge script script/Deploy.s.sol --rpc-url xlayer --broadcast --verify --verifier sourcify
contract Deploy is XLayer {
    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(pk);
        address treasury = vm.envOr("TREASURY", deployer);
        string memory json = vm.readFile(POLICIES);

        // Run once per deployment file: a second run would deploy a second, unrelated Xeal.
        string memory file = _out();
        if (vm.exists(file) && !vm.envOr("REDEPLOY", false)) {
            string memory prev = vm.readFile(file);
            if (vm.keyExistsJson(prev, ".xeal")) {
                require(
                    vm.parseJsonAddress(prev, ".xeal").code.length == 0,
                    string.concat("Xeal is already deployed (", file, "). Set REDEPLOY=true to deploy a new one.")
                );
            }
        }

        // The rules must already be on chain (step 1). Find each one by its exact netlist.
        string memory rules = "rules";
        for (uint256 i; i < POLICY_COUNT; ++i) {
            bytes memory netlist = vm.parseJsonBytes(json, _policyKey(i, "netlist"));
            string memory slug = vm.parseJsonString(json, _policyKey(i, "slug"));
            uint256 id = _ruleId(slug, netlist, deployer);
            require(id != 0, string.concat("rule not taped out yet: ", slug));
            rules = vm.serializeUint("rules", slug, id);
        }

        vm.startBroadcast(pk);
        Xeal xeal = new Xeal(deployer, FACTORY, treasury, 200);
        XealRenderer art = new XealRenderer(xeal);
        xeal.setRenderer(IXealRenderer(address(art)));
        xeal.setCurrency(USDT0, true);
        xeal.setCurrency(USDC, true);
        vm.stopBroadcast();

        string memory o = "out";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeUint(o, "block", block.number);
        vm.serializeAddress(o, "xeal", address(xeal));
        vm.serializeAddress(o, "passes", address(xeal.passes()));
        vm.serializeAddress(o, "renderer", address(art));
        vm.serializeAddress(o, "owner", deployer);
        vm.serializeAddress(o, "cpu", address(CPU0));
        vm.serializeString(o, "rules", rules);
        string memory out = vm.serializeAddress(o, "factory", address(FACTORY));
        vm.writeJson(out, _out());
        console2.log("Xeal", address(xeal));
        console2.log("XealPass", address(xeal.passes()));
        console2.log("XealRenderer", address(art));
    }
}
