# Demo video: script and shot list (2:50)

The judges ask for at most 3 minutes covering four things: the problem, the core features working live, the target users and business model, and the use of TapeOut. Xeal's own contracts are not on mainnet yet, so this script shows two things and says which is which:

- **Live on X Layer mainnet** (the public web app): writing a door rule, checking every case, and opening a real TapeOut circuit as a rule. No setup.
- **Passes and doors on a fork of mainnet** (a copy of X Layer running on this computer, with Xeal deployed on it): the Judges' Door, a free pass and two scans. Say it is a fork when you switch to it. Claude starts the fork before you record.

Read the lines in quotes; do what the lines in italics say.

## Before you record

- Browser window about 1440 × 900, zoom 100%, dark theme. Close other tabs.
- Open two tabs: the public web app and the fork app (`http://localhost:5196`, in a private window so the pass is new).
- On the fork, transaction links lead to the OKX explorer, which cannot see the fork. Don't click them on camera. If the Judges' Door says the gas helper is offline, reload the page once.
- Record the screen with your voice (macOS: press Cmd + Shift + 5, choose "Record Entire Screen", Options, Microphone: your mic).
- Speak slowly. If you stumble, keep going: you can cut it later.

## 0:00 – 0:20 The problem

_Public web app, home page. Flip two facts on the One entry door._

"Who gets through a door is decided by rules you can't read. Can this ticket be resold? Does going out and back in count? The platform can change the rules any time. Xeal makes every door a TapeOut circuit on X Layer, so the rule is public and can never change."

## 0:20 – 1:00 Live on X Layer mainnet

_Press **Write a door rule**. Click two squares in the table so the rule rewrites itself._

"An organizer writes the rule in plain words, or clicks the table. Xeal checks all 256 cases and compiles the rule to NAND gates built on TapeOut's NAND cell. With a wallet, one click tapes it out on X Layer for 0.0013 OKB."

_Open circuit 105 as a rule (`/#/circuit/0x839bdD6fa7A66416A609A735e11DE5411B98574e/105`). Press **Check every case on X Layer**._

"Xeal can open any TapeOut circuit as a door rule. It reads the netlist from X Layer, writes it back in words, and runs every case through processor 0 itself."

## 1:00 – 1:50 Passes and doors, on a fork of mainnet

_Switch to the fork tab. Say: "Xeal's contracts aren't on mainnet yet, so this is a copy of X Layer mainnet running on my computer, with the real TapeOut processor in it." Press **Walk through the Judges' Door**, then **Get a free pass**._

"One tap, and a pass is issued to a key in my browser. Its code changes every few seconds and works once, so a screenshot is useless."

_Press **Scan me here** at the Front door, then at the VIP lounge._

"At the door, the contract measures eight facts about my pass and feeds them to the door's TapeOut circuit. The Front door says yes and records my entry. The VIP lounge runs a different circuit and says no, and a no sends nothing: no transaction, no gas."

## 1:50 – 2:25 Who pays, and why

_Open **Organize** and scroll slowly through the form: doors, rules, prices._

"Xeal is for organizers of paid events. Ticket money stays in the contract until the event is over, and if it's cancelled, every buyer can refund themselves. Xeal takes a small fee when the organizer withdraws, capped in the contract."

## 2:25 – 2:50 Where it stands

_Back to the public web app. Open **Proof**._

"Rules, tape-outs and circuit checks are live on mainnet now. The contracts have their tests, two of them against live mainnet state, and they launch with about 0.015 OKB."

"Xeal. Every door is a circuit."

_Stop recording._

## After recording

- Trim the start and end. Keep it under 3:00.
- Upload to YouTube as **Unlisted** (or Loom), and paste the link into the form and into the README.
