# Xeal contracts

Solidity 0.8.28, OpenZeppelin 5.1, Foundry. No proxies and no upgrade path.

| File | What it is |
| --- | --- |
| `src/Xeal.sol` | Events, doors, sales, invites, staff, check-in, escrow, refunds and the protocol fee. |
| `src/XealDoor.sol` | The door, as a linked library: measures the eight facts and asks the door's TapeOut circuit. |
| `src/XealPass.sol` | The passes: ERC-721, with ERC-5192 for soulbound events. Only Xeal mints. |
| `src/XealRenderer.sol` | The pass art: an SVG drawn on chain with a live status. |
| `src/XealTypes.sol` | Shared structs, fact bits and limits. |
| `src/interfaces/ITapeOut.sol` | The parts of TapeOut that Xeal calls: processor, factory, opener. |
| `src/lib/SSTORE2.sol` | Event details stored as contract code, read back in one call. |

## The door

`checkIn(passId, gate, presentation)` and `checkInFor(...)` (the same, sent by a relayer with the staff member's signature) do three things:

1. Measure eight facts about the pass and the scan, one bit each: valid, open, fresh, holder, staff, original, vip, returning (see `XealTypes.sol`).
2. Call `eval` on the door's TapeOut circuit with those eight bits. Output bit 0 is the answer. A revert, or running past 6M gas, is a no.
3. If the answer is yes and the door's use limit is not reached, record the entry and emit `CheckedIn`. If no, revert with `Denied(bits)`.

`preview(passId, gate, presentation, operator)` gives the same answer without changing anything, so scanners ask first for free.

A door rule must be a circuit on a processor that TapeOut's factory lists, with 8 inputs, at least 1 output, no state and at most 160 gates. A door's rule can be changed only before the door opens.

## Signatures

The live code is an EIP-712 signature over (pass, timestamp) by the holder or by a phone key the holder delegated to. Staff scans relayed by `checkInFor` carry the staff member's EIP-712 signature and a deadline, and each scan is used once. Invites are EIP-712 signatures by the event's invite signer, used once.

Signatures are checked with the key's own ECDSA first and ERC-1271 second. OpenZeppelin's `SignatureChecker` skips ECDSA for any address with code, which rejects wallets upgraded with an EIP-7702 delegation even though their key still signs for them; `test_Signatures_WalletsUpgradedWith7702StillSign` covers this.

## Money

Ticket money stays in Xeal until the event ends, then the organizer withdraws it minus the protocol fee. The fee is copied into each event when it is created (2% at launch) and the owner can never set it above 5%. If the organizer cancels, each buyer gets back exactly what they paid: a buyer can call `refund`, or anyone can send up to 100 refunds in one `refundMany` call. In a batch, each OKB refund is sent with 60,000 gas, enough for an EIP-7702 smart-account wallet; a holder that refuses the money or burns the gas is skipped and keeps its refund, so one bad wallet cannot block the others. OKB, USDT0 and USDC are accepted.

The owner can change the fee for new events, pause new sales, set the treasury and the renderer, and allow currencies. The owner cannot change a door, a rule, a pass, an event's fee or anyone's refund.

## Tests

```bash
forge test                                                                       # 47 unit tests, including a fuzz test
forge test --match-path test/XealFork.t.sol --fork-url https://rpc.xlayer.tech    # 2 tests against live X Layer state
```

The fuzz test gives a door a random truth table on a mock processor and a random scan (VIP or not, fresh or stale code, phone or wallet, staff or stranger), then checks that each fact was measured correctly and that the verdict is exactly the table's answer for those facts. The fork tests tape out a real rule on processor 0 and walk an event from creation to check-in on X Layer mainnet state.

## Deploy

Three scripts, run in order. The first skips rules already on chain; the other two refuse to run a second time against the same deployment file (`REDEPLOY=true` or `RESEED=true` overrides that on purpose). Keys come from `contracts/.env` (see `.env.example`). The whole launch is described for a first-timer in [../docs/DEPLOY.md](../docs/DEPLOY.md).

```bash
forge script script/Tapeout.s.sol --rpc-url xlayer --broadcast                                 # 1. the seven door rules
forge script script/Deploy.s.sol --rpc-url xlayer --broadcast --verify --verifier sourcify      # 2. the contracts
forge script script/Seed.s.sol --rpc-url xlayer --broadcast                                     # 3. three showcase events
```

Addresses and circuit IDs are written to `deployments/xlayer.json`; `npm run gen` in `web/` copies them into the app and the README.
