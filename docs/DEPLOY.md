# Launch Xeal on X Layer mainnet

The whole launch, in order. Steps marked **You** are yours. Steps marked **Claude** are commands Claude runs on this computer, and only after you say go. Nothing is spent before that.

## The two wallets

Both were made on this computer for Xeal. Their keys are in `contracts/.env`, which only your user account can read and git never sees.

| Wallet | Address | What it does |
| --- | --- | --- |
| Deployer | `0x9f16FA1887A726538f469934C9Eb3bc905c8A6f0` | Owns the Xeal contracts, the seven rule circuits and the app's DeWEB container. Organizes Launch Night (through the One-entry circuit) and Builders Day. |
| Relayer | `0x798bed3c4A074047036Cf710350FD7284b4186D2` | Organizes the Judges' Door and pays its gas, so judges need no wallet. |

You send OKB to the deployer only. The deployer passes 0.01 OKB on to the relayer.

## What it costs

There are two ways to launch. Both put everything a judge uses on X Layer mainnet: the seven rule circuits, the contracts, the three showcase events and the Judges' Door. The full launch also stores a copy of the website on X Layer itself (DeWEB).

| What | Lean launch | Full launch |
| --- | --- | --- |
| TapeOut fee for the seven door rules (7 × 0.0013) | 0.0091 | 0.0091 |
| Gas for the rules, the contracts and the three showcase events (about 17M gas, measured in the rehearsal) | 0.0003 | 0.0003 |
| Gas tank for the Judges' Door, moved to the relayer | 0.004 | 0.01 |
| TapeOut fee to open the One-entry circuit's container for DeWEB | none | 0.08 |
| Gas to store the app on X Layer (254M gas for 1.1 MB, measured in the rehearsal) | none | 0.0051 |
| **Total** | **about 0.0134** | **about 0.105** |
| **Send** | **0.015 OKB** | **0.13 OKB** |

The extra covers a rise in gas price or a step that has to be repeated. What is left at the end goes into the Judges' Door gas tank, or back to you. Gas is priced at today's 0.02 gwei, and X Layer charges no L1 data fee on top (its fee oracle returns 0). Both fees were read from mainnet on 6 December 2026: `TAPEOUT_FEE` is 0.0013 OKB and the DeWEB opener's `FEE` is 0.08 OKB. Hosting the web copy on Vercel is free.

The lean tank of 0.004 OKB lasts about 80 judges who each try every door (about 0.000046 OKB each); the helper stops by itself at 0.0003 OKB, and anyone can top it up. The on-chain copy can be added any time after a lean launch: send 0.09 OKB more and Claude runs step 10. Until then the app reads the container's state from the chain, so the Proof page says the copy is not stored yet and nothing links to it.

## 1. You: send the OKB to the deployer

- Address: `0x9f16FA1887A726538f469934C9Eb3bc905c8A6f0`
- Network: **X Layer**. Not Ethereum, not BNB Chain, not OKTC.
- Amount: **0.015 OKB** for the lean launch, or **0.13 OKB** for the full launch

**From the OKX app** (your exchange account):

1. Tap **Assets**, then **Withdraw**.
2. Pick **OKB**, then **On-chain withdrawal**.
3. Paste the address. Check that it starts with `0x9f16FA18` and ends with `c8A6f0`.
4. Network: pick **X Layer**.
5. Amount: type `0.015` (lean) or `0.13` (full). OKX shows its fee before you confirm.
6. Confirm with your security codes. If OKX asks you to approve a new address, follow its prompts.

**From OKX Wallet** (or any wallet holding OKB on X Layer): open OKB on X Layer, tap **Send**, paste the address, check its start and end, type the amount, confirm.

**Check that it arrived** (about a minute): open
[the deployer on the OKX explorer](https://web3.okx.com/explorer/xlayer/address/0x9f16FA1887A726538f469934C9Eb3bc905c8A6f0). The balance should read the amount you sent.

## 2. You: tell Claude to go

Write: **"Funded. Launch Xeal."**

Claude reads the deployer's balance first: under 0.1 OKB means the lean launch (step 10 waits), 0.1 OKB or more means the full launch. That one message approves everything in step 3 for that launch: the OKB spend in the table above, a first commit and the public GitHub repo `jayplume/xeal`, the public Vercel deploy, and, in a full launch, the upload to DeWEB. To leave any of them out, say which.

## 3. Claude: the launch

Run from `xeal/`. Each step checks the one before it.

| | Step | Command | Spends |
| --- | --- | --- | --- |
| 1 | Check the network is X Layer (chain 196) and the balance arrived | `cast chain-id`, `cast balance` | nothing |
| 2 | Fill the Judges' Door gas tank | `cast send <relayer> --value 0.004ether` (lean) or `0.01ether` (full) | 0.004 or 0.01 OKB |
| 3 | Tape out the seven door rules on processor 0 | `forge script script/Tapeout.s.sol --rpc-url xlayer --broadcast` | 0.0091 OKB + gas |
| 4 | Deploy Xeal, XealPass and XealRenderer, and verify their source on Sourcify | `forge script script/Deploy.s.sol --rpc-url xlayer --broadcast --verify --verifier sourcify` | gas |
| 5 | Create the three showcase events and one first entry at the Judges' Door | `forge script script/Seed.s.sol --rpc-url xlayer --broadcast` | gas |
| 6 | Write the addresses into the app, the gas helper and the README. The fork rehearsal's `deployments/local*.json` move out of the repo first, so only mainnet addresses are written | `npm run gen` in `web/` | nothing |
| 7 | Run every test and build | `forge test`, `npm test`, `npm run build` | nothing |
| 8 | Commit and publish the code. The two contract libraries become git submodules pinned to the versions the contracts were built with (OpenZeppelin 5.1.0, forge-std 1.17.0), checked file for file against the copies used | `git init`, `git commit`, `gh repo create jayplume/xeal --public --source . --push` | nothing |
| 9 | Deploy the web copy and the gas helper | `vercel deploy --prod` in `web/` | nothing |
| 10 | Full launch only, or later: store the app on X Layer and bind its gateway name | `npm run build:deweb`, then `node scripts/deweb.ts --yes` | 0.08 OKB + gas |
| 11 | Fill in the links in the README and SUBMISSION, push, and check every page on mainnet. After a lean launch, also rewrite the DeWEB lines (README rows 10, 98 and 99; FEATURES 11 to 13; SUBMISSION 21, 64, 82, 83 and 97; DEMO 8 and 57) to say the on-chain copy is built and rehearsed but not stored yet | | nothing |

Steps 3 to 5 were rehearsed on a fork of X Layer mainnet with the same scripts and keys, and step 10 was rehearsed byte for byte (25 of 25 files read back and matched).

## 4. You: give the gas helper its key on Vercel

The Judges' Door helper signs with the relayer key, and that key goes into Vercel by your hand only.

1. Open Terminal. Type `cd` and a space, drag the `xeal` folder from Finder into the Terminal window, and press Enter.
2. Paste this line and press Enter. Nothing appears: the key is now copied, without being shown.
   ```bash
   grep '^RELAYER_PRIVATE_KEY=' contracts/.env | cut -d= -f2- | tr -d '\n' | pbcopy
   ```
3. Go to [vercel.com](https://vercel.com), open the project Claude names in step 9, then **Settings**, then **Environment Variables**.
4. Key: `RELAYER_PRIVATE_KEY`. Value: press Cmd + V. Environment: **Production** only. If there is a **Sensitive** switch, turn it on.
5. Press **Save**.
6. Clear your clipboard, so the key does not stay there:
   ```bash
   pbcopy < /dev/null
   ```
7. Tell Claude **"Key added."** Claude redeploys (a deployment only sees the keys that existed when it was built) and checks that `/api/relay` on the app answers `"ok": true`.

## 5. You: try it like a judge

Open the web app in a private window and follow "Try it in one minute" in the [README](../README.md). After a full launch, also open the copy stored on X Layer (`https://<id>-2-0.tapekit.org/`) and its status page (`/.tape/status` on the same address).

## 6. You: record the video and send the form

- Video: follow [DEMO.md](DEMO.md) and upload it to YouTube as **Unlisted**.
- Form: paste the answers from [SUBMISSION.md](SUBMISSION.md). Its links and IDs are filled in by the last launch step.
- Deadline: **December 7, 2026, 23:59 UTC.**

## After judging

- **Cancel Xeal Launch Night before it starts.** It is a demo that sells real passes, and cancelling opens a full refund for anyone who bought one. It starts 60 days after the launch (early February 2027 for a December launch). Ask Claude "Cancel Launch Night": one transaction from the deployer, well under 0.0001 OKB.
- **Get the leftover OKB back.** Give Claude your own X Layer address, and it sends back what is left in both wallets.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| The OKB has not arrived after 10 minutes | Check the network was X Layer. In the OKX app, **Assets**, then **History**, shows the withdrawal's status. |
| You sent it on another network | Tell Claude which one. The deployer key controls the same address on every EVM network, so the OKB is not lost, but moving it costs gas on that network. |
| A Foundry step stopped halfway | Claude re-runs it. The tape-out skips rules already on chain. Deploy and Seed refuse to run a second time (`REDEPLOY=true` and `RESEED=true` override that on purpose); if only part of one went through, Claude finishes it with `--resume`, which sends only the missing transactions. |
| Vercel's command line cannot connect | On this network `api.vercel.com`'s usual address (76.76.21.21) times out while Vercel's other edge addresses answer. Claude runs the CLI with a small Node preload that connects to one of those; TLS is still checked against api.vercel.com. |
| `/api/relay` says "The relayer is not configured." | The key is missing from Production, or the deployment is older than the key. Redo step 4. |
| `/api/relay` says the gas tank is empty | Send 0.004 OKB or more on X Layer to the relayer, `0x798bed3c4A074047036Cf710350FD7284b4186D2`. |
| The gateway does not show the on-chain copy | Claude runs `node scripts/deweb.ts` again. It reads what is already on chain and does only what is missing: the container, files, fallback page or name. |
