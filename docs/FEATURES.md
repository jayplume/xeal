# Xeal: what is built

Every feature below works today on a fork of X Layer mainnet. Xeal's own contracts are not on mainnet yet, so events, passes, doors and the gas helper wait for the launch. Writing a door rule, checking every case, taping it out and opening any TapeOut circuit as a rule also work live on X Layer mainnet now. Each one is listed under the judging criterion it serves, with where to find it. Nothing here is planned work; the roadmap is in [SUBMISSION.md](SUBMISSION.md).

## Ecosystem integration: TapeOut and X Layer doing the real work

1. **Door rules are TapeOut circuits.** Each door of an event stores a processor address and a circuit ID. Every check-in calls `eval` on that circuit and takes its output bit as the answer. `contracts/src/XealDoor.sol`
2. **Only TapeOut processors count.** A door rule must sit on a processor that TapeOut's factory lists (`isCPU`), checked when the door is set.
3. **Rules are checked as circuits.** A rule must have 8 inputs, at least 1 output, no state and at most 160 gates (`circuitInfo`), so it is a pure function of the eight facts.
4. **Tape out from the browser.** The rule editor sends `tapeout` to processor 0 and the new circuit can be used at any door right away. `web/src/pages/Rules.tsx`
5. **No transistor tokens needed.** Rules are compiled to REF records that reuse processor 0's one-gate NAND circuit (#105). Anyone can tape out a rule for the 0.0013 OKB tape-out fee plus a little gas.
6. **Seven rules ship on chain.** One entry, Re-entry, VIP only, No resale, Self check-in, Box office and VIP early, taped out once and shared by every event.
7. **Any circuit can be read back.** The circuit page decodes any TAP-02 netlist stored on X Layer, NAND records, LATCH records and REFs. `web/src/lib/rules/nand.ts`
8. **The rule is rebuilt from the chain.** For REF-to-NAND circuits the page rebuilds the plain-words rule from the netlist itself, not from a label.
9. **All 256 cases checked live.** One tap asks the circuit on X Layer every combination of the eight facts and marks any answer that differs from the netlist.
10. **An event can belong to a circuit.** `linkHost` hands an event to a TapeOut circuit: whoever holds that circuit's NFT is the organizer, so selling the NFT hands over the event.
11. **The app can live on X Layer (DeWEB).** The publisher stores every file of the app in the container of the One-entry rule circuit through TapeOut's SiteRegistry, so the circuit that guards the Judges' Door's front door also serves the site. Rehearsed byte for byte on a fork; not stored on mainnet yet (0.08 OKB).
12. **Served through TapeKit.** The gateway reads the files from X Layer and checks each one against its SHA-256 before showing it.
13. **100% on-chain copy.** The DeWEB build talks only to X Layer's own nodes and calls no server, so the gateway can list it as fully on-chain. `npm run build:deweb`
14. **The gateway's rules are checked before upload.** The preflight applies the gateway's own path rules, size limits and off-chain reference scan, and refuses a web build. `web/scripts/preflight-deweb.mjs`
15. **Publishing is verifiable.** The publisher skips files already on chain, uploads index.html last so the live site never breaks, then reads every byte back and compares it with the build. `web/scripts/deweb.ts`
16. **The Proof page reads the site's container live**: its name, address, file count, fallback page and the fingerprint of index.html.
17. **Payments in X Layer currencies.** Passes sell in OKB, USDT0 or USDC.
18. **Pass art drawn on X Layer.** The pass image is an SVG built by a contract, with eight notches for the eight facts and a live status. `contracts/src/XealRenderer.sol`

## Innovation: a door you can read

19. **Eight facts, one bit each.** valid, open, fresh, holder, staff, original, vip, returning: everything a door needs to know, measured by the contract, never typed in by staff.
20. **Rules in plain words.** `valid and open and fresh and holder and staff and not returning` is a complete door rule.
21. **A rule compiler in the browser.** Plain words become an expression, then NAND gates with shared subexpressions and polarity tracking, then TAP-02 bytes.
22. **Design a rule by clicking its truth table.** Flip any of the 256 cases and the rule rewrites itself (Quine-McCluskey minimization).
23. **The smaller circuit wins.** The compiler builds the rule two ways and keeps the one with fewer gates, which makes every check-in cheaper.
24. **Cost before you commit.** The editor shows gate count and the gas a scan will cost before anything is taped out.
25. **Rules locked from the first pass.** Once anyone holds a pass, a door's rule and use limit can never change and no door can be added, so an organizer cannot close a locked door and open one with another rule. Before a door opens only its hours can move; after that nothing changes.
26. **Live codes that cannot be copied.** The code on the guest's phone is signed by a key on that phone, lives 90 seconds and is used once. A screenshot is worthless.
27. **A phone stands in for the wallet.** The holder can authorize a phone key once; the phone then shows the pass with no wallet app open.
28. **Resale you can see in the rule.** "original" is a fact, so an organizer can write "no resold passes at the VIP door" as part of the rule instead of trusting a platform.
29. **Per-door limits.** A door can count uses (the coffee bar gives two cups), and "returning" tells a rule whether this pass came in before.
30. **Fail closed.** If a circuit reverts or runs out of its 6M gas budget, the door says no.
31. **The seal.** The pass and the scanner show the same eight-notch seal; a scan lights each fact it measured and the verdict lands in the middle.

## User value and commercial potential

32. **Organizers create an event in one form.** Name, dates, place, prices, VIP price, capacity, limit per wallet, resale on or off, and up to eight doors with their own rules, opening times and use limits. `web/src/pages/Organize.tsx`
33. **Free or paid.** A free event costs its guests only gas. A paid one sells General and VIP passes, up to 10 at a time.
34. **Escrow by default.** Ticket money stays in the contract until the event ends, then the organizer withdraws it.
35. **Refunds without asking.** If an event is cancelled, every buyer takes a full refund from the contract themselves, or the organizer sends them all from the manage page in batches of 100. Smart-account wallets are refunded too; a wallet that refuses OKB, or one a stablecoin has frozen, is skipped and keeps its refund instead of blocking the batch. An organizer can also revoke one pass with a refund.
36. **A fee you can read.** The protocol fee (2% at launch) is fixed in each event when it is created and the contract caps it at 5%. Free events pay nothing.
37. **Send passes in bulk.** Paste up to 100 addresses to issue passes to speakers, sponsors or a guest list.
38. **Signed invites.** An invite is a link or QR code with a tier, an optional price, an expiry and optionally one named guest. It works once.
39. **Staff in one paste.** Add or remove up to 100 scanner accounts at once.
40. **Announcements.** The organizer posts a message for the event as an X Layer event log anyone can index.
41. **Gift a pass at checkout.** The buyer can send the pass straight to someone else's address.
42. **Resale on or off.** Organizers choose: transferable passes, or soulbound passes (ERC-5192) that never move.
43. **Event pages show the rule before you buy.** Every door, its rule in words, its truth table and its circuit are on the page next to the buy button.
44. **My passes.** Every pass held by the connected wallet or this browser's key, with live status.
45. **The pass page.** Art, status, the live code, transfer (when allowed) and refund (when cancelled).

## Product readiness and UX

46. **Judges get in with one tap.** The Judges' Door issues a real pass to a key kept in the browser and the gas helper pays the gas. No wallet, no OKB, no sign-up.
47. **Every scan explained.** The verdict lists each of the eight facts as measured, the circuit that decided, and the transaction with gas used.
48. **Any phone is a scanner.** Pick the event from a list, and the camera reads the live code in the browser; the video never leaves the device. A pass number can be typed instead. `web/src/pages/Scan.tsx`
49. **Door keys: no popup per guest.** A door phone makes its own key and shows it as a QR. The organizer makes it staff and sends it a little OKB, right from the scanner page, and the phone records every entry itself; what is left goes back in one tap. Staff can also check in from their own wallet, and the Judges' Door uses the gas helper. `web/src/lib/chain/scanner.ts`
50. **Clocks that agree.** Codes are stamped with X Layer time, so a phone whose clock is off still makes valid codes.
51. **Read everything without a wallet.** Events, rules, circuits, passes and proof all load before anyone connects.
52. **Wallets found automatically** (EIP-6963), OKX Wallet first, with a switch to X Layer when needed.
53. **Smart wallets work.** Signatures are accepted from plain keys, ERC-1271 wallets and accounts upgraded with EIP-7702, which OpenZeppelin's checker alone would reject.
54. **Errors in plain words.** Every contract error is turned into a sentence that says what happened and what to do. `web/src/lib/errors.ts`
55. **Feedback where you acted.** Each organizer action shows its own progress, result and explorer link inside its own card.
56. **Addresses forgiven, not guessed.** Lowercase and uppercase addresses are accepted; a mixed-case address must carry a valid checksum, and bad lines are named.
57. **Dark and light themes**, following the device until the visitor picks one.
58. **Motion that respects the visitor.** One entrance sequence, and none at all with reduced motion turned on.
59. **Keyboard and screen readers.** A skip link, named controls, and a truth table you can walk with the arrow keys.
60. **Phones first.** Every page fits a 320 px screen with no sideways scrolling, long button labels wrap, and the first action sits where the thumb is.
61. **Live numbers on the front page.** Events, passes, entries and doors, read from X Layer; they count up when seen and tick when a refresh finds more.
62. **A proof page.** Every contract, the processor, all seven rule circuits with gate counts, measured gas and the app's own on-chain storage, read live.

## Trust and safety

63. **No proxies, no upgrades.** The contracts are deployed once, with their source verified on Sourcify at deploy.
64. **Two-step ownership** (`Ownable2Step`), and the owner can never touch a door, a rule, a pass or a refund.
65. **Reentrancy guards** on every function that moves money.
66. **Replay protection** for door codes (newest timestamp wins) and for staff scans (each scan digest is used once).
67. **The gas helper is fenced in.** It acts only for the Judges' Door, stops before its balance runs out, and has a global brake read from its own nonce on X Layer (at most 40 transactions in 10 minutes and 400 a day), so no database is needed to stop a drain. The app ignores a helper that serves a different contract. `web/api/relay.ts`
68. **Tested hard.** 47 unit tests, a fuzz test that compares the door's verdict with the rule's truth table, and 2 tests that run against live X Layer state with the real processor.

## Added after a review as a strict judge, a developer and a guest

69. **Add to calendar.** An event page builds a calendar file (RFC 5545) in the browser, with no server and no upload. `web/src/lib/ics.ts`
70. **Share an event.** The phone's own share sheet, or the link copied where there is none.
71. **The organizer's record.** Every event page shows what its organizer has run on Xeal: events, passes issued, guests checked in and cancellations, read from X Layer.
72. **Cancelled events say so** at the top of their page, with how to take the refund.
73. **Pricing on the front page.** Free events cost only gas; paid passes pay the fee fixed in the event, capped at 5% by the contract.
74. **The Judges' Door remembers.** The screenshot trick still works after a reload, the double-entry trick waits until the pass has been in once, and the page says plainly that clearing the site's data deletes a browser-held pass.
75. **Motion that shows what changed.** The headline rises once per visit, each new live code passes under a scan line, live wires in a circuit show their signal moving, and pages settle in on navigation, all switched off with reduced motion.
