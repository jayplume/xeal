# Xeal

**Event passes whose door rules are TapeOut circuits on X Layer.** Read the exact rule before you buy a pass. Nobody can change it after, not even the organizer.

Built for X Layer TapeOut Accelerate (Oct 16 – Dec 7, 2026). Everything here was written during the event.

**Status on 7 December 2026.** Xeal's contracts and its seven door circuits are finished, tested and rehearsed end to end on a fork of X Layer mainnet, but they are not on mainnet yet: the launch needs about 0.015 OKB, which is not funded yet. What runs live on X Layer mainnet now: writing a door rule in plain words, checking all 256 cases and taping it out as your own TapeOut circuit, and opening any TapeOut circuit as a door rule, with every case run through the processor on X Layer. Passes, events and doors are shown on the fork in the demo video, and [docs/DEPLOY.md](docs/DEPLOY.md) is the launch, step by step.

| | |
| --- | --- |
| Try it, no wallet needed | [xeal-chi.vercel.app](https://xeal-chi.vercel.app) |
| The same app, stored on X Layer | _not stored yet: the DeWEB copy is built and checked, and costs 0.08 OKB to store_ |
| Demo video (3 min) | _link added after recording_ |
| For judges | [docs/SUBMISSION.md](docs/SUBMISSION.md), [docs/FEATURES.md](docs/FEATURES.md) |

<!-- xeal:deployment (written by web/scripts/abi.ts; do not edit by hand) -->
_Mainnet addresses are written here by `npm run gen` right after the mainnet deploy._

| What | On X Layer mainnet (chain 196) |
| --- | --- |
| TapeOut processor 0, where every door rule runs | [`0x839bdD6fa7A66416A609A735e11DE5411B98574e`](https://web3.okx.com/explorer/xlayer/address/0x839bdD6fa7A66416A609A735e11DE5411B98574e) |
| NAND cell every rule is built from | processor 0, circuit **#105** |
| TapeOut factory | [`0x1f09DAeFA827f02CBb40967cc91b259763760761`](https://web3.okx.com/explorer/xlayer/address/0x1f09DAeFA827f02CBb40967cc91b259763760761) |
<!-- /xeal:deployment -->

## Try it in one minute

No wallet, no sign-up, no OKB. Everything below runs live on X Layer mainnet.

1. Open the app. The first page shows the One entry door: flip any of its eight facts and the door says Admit or No entry, computed in your browser from the rule's netlist.
2. Press **Write a door rule**. Type who gets in, like `valid and open and fresh and holder and not returning`. Xeal checks all 256 cases, shows which ones get in, and turns the rule into NAND gates that point at TapeOut's NAND cell, circuit 105 on processor 0. With a wallet, **Tape it out** puts it on X Layer as your own TapeOut circuit.
3. Open circuit 105 as a door rule: `/#/circuit/0x839bdD6fa7A66416A609A735e11DE5411B98574e/105`. Xeal reads its netlist from X Layer and writes it back in words ("not open or not valid"). **Check every case on X Layer** runs every case through processor 0 itself.
4. **Proof** lists the TapeOut contracts Xeal uses, read live.

Events, passes and doors need Xeal's own contracts, so on mainnet those pages say they are not deployed yet. The demo video shows them working on a fork of mainnet, and `forge test` tapes out a door rule on processor 0 and runs an event, a pass and a check-in against live mainnet state.

## The problem

Who gets through a door is decided by rules nobody can read. Can this ticket be resold? Does leaving count as using it? Does a VIP pass work at the main entrance? Today the answer lives in a platform's database, it can change at any time, and buyers find out at the door. Screenshots and copied QR codes get people in twice. Scalpers resell the same seat. Organizers wait for the platform to pay them out, minus a cut of every ticket.

## How Xeal works

Each door of an event points at a **TapeOut circuit on X Layer**: eight inputs, one output. When a pass is scanned, the Xeal contract measures eight facts and feeds them to that circuit through the TapeOut processor's `eval`. The circuit's output bit is the whole answer.

| Bit | Fact | True when |
| --- | --- | --- |
| 0 | valid | the pass is not revoked and the event is not cancelled |
| 1 | open | the door is inside its opening hours |
| 2 | fresh | the code was signed in the last 90 seconds and is newer than any code this pass used before |
| 3 | holder | the code was signed by the pass holder, or by a phone the holder authorized |
| 4 | staff | the scan comes from the organizer or listed staff |
| 5 | original | the pass was never transferred after it was issued |
| 6 | vip | the pass is VIP |
| 7 | returning | the pass has already come in through this door |

A rule is written in plain words, for example `valid and open and fresh and holder and staff and not returning` (the One-entry rule). The rule editor shows all 256 cases, compiles the rule to NAND gates and tapes it out from the browser. Seven rules ship with Xeal and any event can use them.

What the contract guarantees:

- **The rule cannot change once anyone holds a pass.** From the first pass on, `updateGate` refuses any change to a door's rule or use limit and `addGate` refuses new doors, so a locked door cannot be swapped for another. Until a door opens only its hours can move; after that nothing changes. The organizer can still close a door early as an emergency stop.
- **Only real TapeOut circuits count.** A rule must be on a processor listed by TapeOut's factory, with 8 inputs, no state, and at most 160 gates.
- **It fails closed.** If the circuit reverts or runs out of gas, the door says no.
- **A no costs nothing.** Scanners ask first with a free call (`preview`). Only an admitted pass becomes a transaction.
- **Live codes cannot be replayed.** Each code is signed on the guest's phone, lives 90 seconds, and is used once.
- **Money waits for the event.** Ticket money stays in the contract until the event ends. If the organizer cancels, every buyer can take a full refund themselves, or the organizer sends them all in batches of 100 (`refundMany`). A wallet that refuses OKB, or one a stablecoin has frozen, is skipped and keeps its refund instead of blocking a batch.
- **The owner's power is capped.** The protocol fee is fixed per event when it is created and can never exceed 5%. The owner can pause new sales, and nothing else: never a door, a rule, a pass or a refund.

## Why a circuit, not a list of settings

A door that only checks "valid ticket" fits in a settings screen. Real doors need logic: *VIP may come in early, everyone else only once the door opens*, which is `valid and fresh and holder and staff and (open or vip) and not returning`. A list of required boxes cannot say "or". A rule over eight facts is a table of 256 answers, and a circuit is the smallest honest program for that table.

Putting that program on TapeOut gives it three things a database setting never has:

- **It is public before you buy.** The rule is a circuit with its own ID on X Layer. Anyone can read its netlist back, rebuild the rule in words, and ask it all 256 cases.
- **It cannot be edited.** A taped-out circuit never changes, and Xeal locks which circuit each door uses as soon as the first pass is out.
- **It is shared.** One circuit guards any number of doors across events, so the seven rules shipped here cost nothing more to reuse, and a circuit's NFT can even own an event (`linkHost`).

## Privacy

- There are no accounts: no email, no sign-up, no analytics.
- Passes are public NFTs. Anyone can see which address holds a pass to which event and when it went through a door. Hold a pass in this browser's key, or a fresh address, if you do not want it tied to your main wallet.
- A live code carries a pass number, a time, the phone key's address and signatures. Nothing personal.
- The scanner reads codes in the browser; the camera video never leaves the phone.

## Limits, said plainly

- Xeal's contracts and door circuits are not on X Layer mainnet yet. Until they are, the event, pass and door pages say so, and the gas helper answers "not deployed yet".
- **Organizers are trusted to hold the event.** Escrow protects buyers if the event is cancelled, not if an organizer closes the doors on purpose. Every event page shows the organizer's record on Xeal: events, passes, check-ins and cancellations.
- **Staff keys are trusted at the door.** A staff key, including a door phone's key, can check passes in wherever a rule allows a staff scan. The organizer can remove any staff key at once.
- **A check-in costs gas**, about 0.00001 OKB, paid by whoever records it: a door key, a staff wallet, or the gas helper at the Judges' Door. A door that says no costs nothing.
- **A pass held by a browser key lives in that browser.** Clearing the site's data deletes it. Claim to a wallet for anything that matters.
- **Eight facts, no more.** A rule can combine only the eight facts above; there is no age check or seat number.
- **Not audited yet.** 47 unit tests, a fuzz test and 2 tests on live X Layer state are not an audit.

## TapeOut and X Layer in Xeal

| Part | How Xeal uses it |
| --- | --- |
| TapeOut circuits | Every door rule is a circuit on processor 0. Every check-in calls `eval` on it. |
| TapeOut factory | Xeal accepts only processors the factory lists (`isCPU`). |
| Tape-out | The rule editor tapes out new rules from the browser for the 0.0013 OKB fee. Rules are built from REF records to the NAND cell (circuit #105), so no transistor tokens are needed. |
| Circuit NFTs | An event can be handed to a circuit (`linkHost`): whoever holds that circuit's NFT runs the event. |
| DeWEB | Built, not stored yet: the publisher stores the app's own files on X Layer in the container of the One-entry rule circuit, the circuit that guards the Judges' Door's front door. Storing it on mainnet costs 0.08 OKB. |
| TapeKit | The gateway will serve that copy after checking every file against its SHA-256 on chain. The copy talks only to X Layer's own nodes, so the gateway can show it as 100% on-chain; the build passes the gateway's checks now. |
| X Layer | Contracts, passes, payments in OKB, USDT0 or USDC, and one-second blocks that make a door scan feel instant. |

## Measured cost

| Action | Gas | At 0.02 gwei |
| --- | --- | --- |
| Create an event with three doors | 204,014 | 0.0000041 OKB |
| Buy a pass | 311,886 | 0.0000062 OKB |
| First check-in at a door (One entry, 11 gates) | 503,107 | 0.0000101 OKB |
| Check-in at a Box office door (7 gates) | 344,752 | 0.0000069 OKB |
| Ask an 11-gate rule on its own | 376,946 | 0.0000075 OKB |
| Store this app on X Layer (1.1 MB, 67 transactions) | 253,863,206 | 0.0051 OKB, plus TapeOut's 0.08 OKB container fee |

## Repository

```
contracts/   Solidity 0.8.28, Foundry. Xeal, XealPass, XealRenderer, the XealDoor library, deploy scripts.
web/         Vite, React, TypeScript, viem. The app, the rule compiler, the gas helper (api/relay.ts)
             and the DeWEB publisher (scripts/deweb.ts).
docs/        Submission answers, feature list, demo script, deploy guide.
```

Run it locally against a fork of X Layer mainnet:

```bash
cd contracts && forge test                                   # 47 unit tests
forge test --match-path test/XealFork.t.sol --fork-url https://rpc.xlayer.tech   # 2 tests on live X Layer state
cd ../web && npm install && npm run test && npm run build
```

The mainnet deploy and the DeWEB publish are described step by step in [docs/DEPLOY.md](docs/DEPLOY.md).

## License

The code is MIT. The two typefaces are not: Archivo (by the Archivo Project Authors) and Martian Mono (by the Martian Mono Project Authors) are under the SIL Open Font License 1.1, and their licenses sit next to the font files in `web/src/assets/fonts/`.
