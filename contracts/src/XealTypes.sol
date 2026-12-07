// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// ─────────────────────────────── Rule inputs ───────────────────────────────
// Bit i of the byte given to a door's rule circuit is that circuit's input i (TAP-02 §5, LSB first).

/// @dev The pass is not revoked or refunded and the event is not cancelled.
uint8 constant BIT_VALID = 1 << 0;
/// @dev The gate's time window is open.
uint8 constant BIT_OPEN = 1 << 1;
/// @dev The door code was signed seconds ago and was never used before.
uint8 constant BIT_FRESH = 1 << 2;
/// @dev The door code comes from the holder, or from a device the holder approved.
uint8 constant BIT_HOLDER = 1 << 3;
/// @dev The scan is made by the organizer or by event staff.
uint8 constant BIT_STAFF = 1 << 4;
/// @dev The pass never changed hands since it was issued.
uint8 constant BIT_ORIGINAL = 1 << 5;
/// @dev The pass tier is above general admission.
uint8 constant BIT_VIP = 1 << 6;
/// @dev The pass already went through this gate.
uint8 constant BIT_RETURNING = 1 << 7;

/// @dev A door code is fresh for this many seconds after it was signed...
uint64 constant CODE_TTL = 90;
/// @dev ...and may be signed up to this many seconds "in the future" (phone clock drift).
uint64 constant CLOCK_SKEW = 30;
/// @dev Bounds evaluation cost before a rule is accepted (TAP-02 §7, requirement 1). Measured on X Layer:
/// a gate reached through a REF to the NAND cell costs about 34k gas, so 160 gates stay under EVAL_GAS.
uint32 constant MAX_RULE_GATES = 160;
/// @dev Gas forwarded to the processor's `eval`. A failing evaluation denies entry (fail closed).
uint256 constant EVAL_GAS = 6_000_000;

bytes32 constant DELEGATE_TYPEHASH = keccak256("Delegate(uint256 passId,address device,uint64 validUntil)");
bytes32 constant CODE_TYPEHASH = keccak256("Code(uint256 passId,uint64 ts)");
bytes32 constant INVITE_TYPEHASH =
    keccak256("Invite(uint256 eventId,address to,uint256 nonce,uint8 tier,uint96 price,uint64 deadline)");
bytes32 constant SCAN_TYPEHASH = keccak256("Scan(uint256 passId,uint8 gate,address device,uint64 ts,uint64 deadline)");

struct EventConfig {
    uint64 startsAt;
    uint64 endsAt;
    /// @dev address(0) = OKB, the X Layer native token. Otherwise an allowed ERC-20 (a stablecoin).
    address currency;
    /// @dev General admission price; NOT_FOR_SALE = invite only.
    uint96 price;
    /// @dev VIP price; NOT_FOR_SALE = VIP passes only by invite or from the organizer.
    uint96 vipPrice;
    /// @dev 0 = unlimited.
    uint32 capacity;
    /// @dev Public sale limit per wallet; 0 = unlimited.
    uint16 maxPerWallet;
    /// @dev false = passes are soulbound (ERC-5192) and can never be resold.
    bool transferable;
    /// @dev Key that signs invite links; address(0) = the organizer.
    address inviteSigner;
}

struct EventInfo {
    address creator;
    uint64 startsAt;
    uint16 feeBps;
    uint8 gateCount;
    bool transferable;
    address currency;
    uint64 endsAt;
    uint16 maxPerWallet;
    bool cancelled;
    address inviteSigner;
    uint32 capacity;
    uint32 issued;
    uint32 attended;
    address hostCpu;
    uint64 hostId;
    uint96 price;
    uint96 vipPrice;
    address data;
    uint96 revenue;
}

/// @notice A door. Its rule is circuit `circuitId` on TapeOut processor `cpu`.
struct Gate {
    address cpu;
    uint64 circuitId;
    /// @dev Hard cap on entries per pass at this gate (drinks, merch, workshops); 0 = no cap.
    uint8 maxUses;
    uint64 opensAt;
    /// @dev 0 = stays open.
    uint64 closesAt;
}

struct Pass {
    uint64 eventId;
    uint8 tier;
    bool revoked;
    bool refundReady;
    bool refunded;
    uint64 issuedAt;
    uint64 lastCodeTs;
    uint96 paid;
    uint64 firstEntryAt;
    /// @dev Entries per gate, one byte per gate (gate i = bits 8i..8i+7), saturating at 255.
    uint64 uses;
}

/// @notice What a phone shows at the door, as a rotating QR code. `code` is signed every few seconds by a
/// key that lives on the phone (`device`); `delegation` is the holder's one-time approval of that key for
/// this pass. When `device` is the holder no delegation is needed.
struct Presentation {
    address device;
    uint64 validUntil;
    bytes delegation;
    uint64 ts;
    bytes code;
}

/// @notice A claim link signed off-chain by the event's invite signer. `to == address(0)` = anyone with the link.
struct Invite {
    uint256 eventId;
    address to;
    uint256 nonce;
    uint8 tier;
    uint96 price;
    uint64 deadline;
}

/// @notice The door's full answer: the eight facts, what the circuit returned and the verdict.
struct Decision {
    uint8 bits;
    bool admitted;
    bool usedUp;
    uint8 uses;
    uint256 eventId;
    address holder;
    address cpu;
    uint64 circuitId;
    bytes outputs;
}

/// @dev What the core contract already knows when it asks the door library for a decision.
struct DoorContext {
    uint256 passId;
    uint256 eventId;
    uint8 gate;
    address holder;
    bool original;
    bool staff;
    bytes32 domainSeparator;
}
