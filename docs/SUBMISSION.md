# Xeal: submission answers

Ready to paste into the X Layer TapeOut Accelerate form. Addresses and circuit IDs are in the table at the top of the [README](../README.md), written from the deployment files.

## Project name

Xeal

## One line

Event passes whose door rules are TapeOut circuits on X Layer: read the exact rule before you buy, and nobody can change it after.

## The product

**Status on 7 December 2026.** Xeal's contracts and its seven door circuits are finished, tested and rehearsed end to end on a fork of X Layer mainnet, but they are not on mainnet yet: the launch needs about 0.015 OKB, which is not funded yet. What runs live on X Layer mainnet now: writing a door rule in plain words, checking all 256 cases and taping it out as your own TapeOut circuit, and opening any TapeOut circuit as a door rule, with every case run through the processor on X Layer. Passes, events and doors are shown on the fork in the demo video, and [docs/DEPLOY.md](DEPLOY.md) is the launch, step by step.

Xeal is ticketing where the door is a circuit. An organizer creates an event on X Layer and gives each door (main entrance, VIP lounge, bar) a rule written in plain words, for example "valid and open and fresh and holder and staff and not returning". Xeal compiles the rule into NAND gates and tapes it out as a TapeOut circuit, or uses one of seven rules already on chain.

Guests buy or receive a pass (an NFT) and show a live code that changes every few seconds. At the door, any phone can scan it. The Xeal contract measures eight facts about the pass and the scan, asks the door's circuit through the TapeOut processor, and records the entry only if the circuit says yes. A no costs nothing, because the scanner asks first with a free call.

Ticket money stays in the contract until the event is over. If the event is cancelled, every buyer takes a full refund themselves, or the organizer refunds everyone in batches. From the first pass on, a door's rule can never change and no door can be added; the organizer can only close a door in an emergency.

The app can also be stored on X Layer itself: the publisher puts its files in the container of the circuit that guards the Judges' Door's front door, served by TapeOut DeWEB through the TapeKit gateway. That copy is built and passes the gateway's checks, but it is not stored yet: storing it costs 0.08 OKB.

## The problem

Who gets in is decided by rules buyers cannot see and organizers can change: whether a ticket can be resold, whether going out and back in counts, whether VIP gets you through the main door. Copied QR codes get people in twice. Scalpers resell. Organizers wait for payouts and lose a cut of every ticket.

## Target users and how we reach them

**Who pays:** organizers of events with 50 to 2,000 guests that charge for entry: crypto meetups, conference side events, hackathon demo days, community clubs, university societies, small venues. Their pain today: fake and copied tickets, resale they cannot control, fees on every ticket, and money that arrives weeks after the event.

**Who uses it for free:** guests (no wallet needed to hold a pass on a phone) and door staff (any phone is a scanner, with its own door key so nobody confirms a wallet popup per guest).

**How we reach the first 100 organizers:**

1. **The X Layer and TapeOut communities first.** Their meetups and demo days are full of people who already hold OKB and understand why a public rule matters. We run their doors for free with the gas helper, as the Judges' Door does in the demo.
2. **Every pass is an invitation.** Invite links, QR codes and event pages each lead back to Xeal. A guest who walked through a Xeal door has seen the product work.
3. **OKX Wallet.** Passes are standard NFTs (ERC-721) that show up in the wallet guests already use, and X Layer gas is low enough that a free pass costs fractions of a cent.
4. **Conference side events.** Side events at large crypto conferences fight gate crashers and forwarded tickets every week of the season. "No resold passes at this door" as a public rule is a direct answer.

## Revenue model

- **Who pays:** the organizer of a paid event.
- **What triggers payment:** the organizer's withdrawal after the event. The contract takes the protocol fee from ticket revenue at that moment.
- **How much:** 2% of ticket revenue at launch. The fee is fixed into each event when it is created, and the contract can never set it above 5%. No fixed fee per ticket. Free events pay no fee at all.
- **Example:** 500 guests at 20 USDT is 10,000 USDT of revenue, so Xeal earns 200 USDT. Gas for 500 purchases and 500 check-ins costs about 0.008 OKB in total at today's X Layer gas price.
- **Next revenue lines (not built yet):** gas-free doors for any event, paid by the organizer at cost plus a margin; a rule library where rule authors earn a share each time their circuit guards a paid door.

## Why organizers pay and keep using it

- **Fewer lost tickets to fraud.** A screenshot of a code is useless after 90 seconds, and a code is single use. Resale can be ruled out in the door's own rule.
- **Buyers trust a rule they can read.** The rule, its truth table and its circuit are on the event page next to the buy button, with the money held until the event ends and refunds guaranteed if it is cancelled.
- **Payout right after the event**, in OKB, USDT0 or USDC, with no payout schedule and no chargebacks.
- **Rules are reusable.** A rule taped out once guards any future door. Organizers build their own set: "green room", "two drinks", "VIP early".
- **Regulars are visible.** Every pass and every entry is on X Layer. The "returning" fact already lets a door treat repeat guests differently, and the same history is the base for loyalty rules across events.

## Why a circuit, and why TapeOut

A door rule over eight facts is a table of 256 answers, and some rules need "or" ("VIP may come in early, everyone else once the door opens"), which a list of required settings cannot express. A circuit is the smallest honest program for such a table. On TapeOut it becomes a public object with its own ID: anyone can read its netlist back, rebuild the rule in words and test every case against the live circuit; it can never be edited; and one circuit serves every door that uses it. The organizer does not host the logic, so there is nothing to quietly change.

## Who else does this, and where Xeal stands

Ticket platforms (Eventbrite, Luma) keep the rule in their own database. On-chain ticketing (Unlock Protocol, GET Protocol) puts the ticket on chain, but what the scanner accepts is still the scanning app's own code. POAP records attendance after the fact. Xeal puts the door's decision itself on chain, as a circuit a buyer can read before paying.

Stage, honestly: a working product that is not launched yet. Writing, checking and taping out door rules is live on X Layer mainnet. The contracts, seven rule circuits and three showcase events run on a fork of mainnet state, set up by the same scripts the launch will use. No paying organizer yet, and no audit yet.

## Known limits

- Xeal's contracts and door circuits are not on X Layer mainnet yet, so passes, events and doors run only on a fork until the launch. Writing rules, taping them out and checking any TapeOut circuit as a rule are live on mainnet now.
- Escrow protects buyers if an event is cancelled, not if an organizer closes the doors on purpose; each event page shows the organizer's on-chain record.
- Staff keys, including door phones, are trusted at the door wherever a rule accepts a staff scan; the organizer can remove one at once.
- A check-in costs about 0.00001 OKB of gas, paid by the door key, a staff wallet or the gas helper.
- A pass kept in a browser key is lost if that browser's site data is cleared.
- Rules combine eight fixed facts; there is no age check or seat number.

## TapeOut and X Layer features used

| Feature | Use in Xeal |
| --- | --- |
| TapeOut circuits and processor `eval` | Every door rule is a circuit on processor 0; every check-in evaluates it. |
| TapeOut factory (`isCPU`) | Only processors listed by TapeOut count as door rules. |
| Tape-out (`tapeout`) | The rule editor tapes out new rules from the browser; rules reuse the NAND cell (circuit #105) through REF records, so no transistor tokens are needed. |
| Circuit NFTs | `linkHost` hands an event to a circuit: the circuit's NFT holder is the organizer. |
| DeWEB (opener, SiteRegistry, DomainBinding) | Built, not stored yet: the publisher stores the app in the container of the One-entry rule circuit and binds its gateway name. Rehearsed byte for byte on a fork; storing it on mainnet costs 0.08 OKB. |
| TapeKit | Will serve the on-chain copy, checking every file's SHA-256 against X Layer. The build already passes the gateway's checks. |
| X Layer | Contracts, passes, payments (OKB, USDT0, USDC), one-second blocks. |

Not used: FabX, TapeCode, TapeSend.

## Processor and circuit IDs

- TapeOut factory on X Layer: `0x1f09DAeFA827f02CBb40967cc91b259763760761`. Xeal accepts only processors it lists.
- Processor: TapeOut processor 0 on X Layer, `0x839bdD6fa7A66416A609A735e11DE5411B98574e`.
- NAND cell all rules are built from: processor 0, circuit #105 (`#105@2.0`, `105.2.0.tape` on chain). Xeal's circuit page reads it live as a door rule and runs every case through the processor.
- The seven door rules (One entry, Re-entry, VIP only, No resale, Self check-in, Box office, VIP early) are not taped out on mainnet yet. Their netlists are in `contracts/deployments/policies.json`; at launch they are taped out and `npm run gen` writes their IDs into the README.

## Access links

- Web app: https://xeal-chi.vercel.app
- On-chain copy (DeWEB): not stored yet (the build is ready and passes the TapeKit gateway's checks)
- Source code: https://github.com/jayplume/xeal
- Demo video: _added after recording_

## What was built during the event

All of it. Xeal was started and finished inside the event window: the contracts (Xeal, XealPass, XealRenderer, the XealDoor library), the seven door rules, the rule compiler and editor, the web app, the gas helper, the DeWEB publisher, and the tests (47 unit tests, a fuzz test against the truth table, 2 tests on live X Layer state). After a review as a strict judge, a developer and a guest, the last days added the rule lock from the first pass, batch refunds, door keys for scanner phones, the gas helper's on-chain brake, calendar and share, and the organizer's record.

## Next 30, 60 and 90 days

| When | Milestone |
| --- | --- |
| 30 days | Run the doors of three community events on X Layer for free. Open gas-free doors to any organizer who funds them. Independent review of the contracts. |
| 60 days | First paid events in USDT0. A queue of recent scans on door phones, and check-ins submitted for door keys by the gas helper so a door phone needs no OKB at all (the contract already accepts signed scans through `checkInFor`). Event pages stored on DeWEB per event. |
| 90 days | Rule library with author revenue share. Loyalty rules across events built on attendance history. |
