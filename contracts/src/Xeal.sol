// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {ITapeCircuits, ITapeFactory} from "./interfaces/ITapeOut.sol";
import {IXealRenderer} from "./interfaces/IXealRenderer.sol";
import {SSTORE2} from "./lib/SSTORE2.sol";
import {XealDoor} from "./XealDoor.sol";
import {XealPass} from "./XealPass.sol";
import {
    BIT_FRESH,
    INVITE_TYPEHASH,
    SCAN_TYPEHASH,
    EventConfig,
    EventInfo,
    Gate,
    Pass,
    Presentation,
    Invite,
    Decision,
    DoorContext
} from "./XealTypes.sol";

/// @title Xeal: event passes whose door rules are TapeOut circuits on X Layer
/// @notice An organizer creates an event, sells or sends passes (NFTs, see XealPass) and gives every door ("gate")
/// a rule: a combinational circuit taped out on a TapeOut processor. At the door this contract measures
/// eight facts about the pass and the scan, packs them into one byte and asks the circuit, through the
/// processor's own `eval`, whether to admit. A taped-out netlist can never change, so anyone can read
/// the exact rule a door enforces, and check its whole truth table, before they buy a pass.
contract Xeal is Ownable2Step, ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    // ─────────────────────────────── Limits ───────────────────────────────
    // The eight rule inputs (BIT_*), door timing and EIP-712 type hashes live in XealTypes.sol.

    uint96 public constant NOT_FOR_SALE = type(uint96).max;
    uint8 internal constant MAX_GATES = 8;
    uint16 internal constant MAX_FEE_BPS = 500;
    uint256 internal constant MAX_NAME = 64;
    uint256 internal constant MAX_DATA = 12_000;
    uint256 internal constant MAX_TEXT = 1_000;
    uint256 internal constant MAX_BATCH = 100;
    /// Gas an OKB refund in a batch may use at the holder: plenty for a smart-account wallet, too little to grief.
    uint256 internal constant REFUND_GAS = 60_000;
    uint256 internal constant MAX_QUANTITY = 10;

    // ─────────────────────────────── Storage ───────────────────────────────

    /// @notice TapeOut's processor factory on X Layer: the registry of genuine processors.
    ITapeFactory public immutable tapeFactory;
    /// @notice The pass NFTs. Created by this contract, which is their only minter.
    XealPass public immutable passes;

    IXealRenderer public renderer;
    address public treasury;
    uint16 public protocolFeeBps;
    bool public salesPaused;
    uint64 public eventCount;
    uint256 public passCount;

    mapping(uint256 eventId => EventInfo) internal _events;
    mapping(uint256 eventId => string) public eventName;
    mapping(uint256 eventId => mapping(uint256 gate => Gate)) internal _gates;
    mapping(uint256 passId => Pass) internal _passes;
    mapping(uint256 eventId => uint256[]) internal _eventPasses;
    mapping(uint256 eventId => mapping(address account => bool)) public isStaff;
    mapping(uint256 eventId => mapping(address wallet => uint32)) public claimedBy;
    mapping(uint256 eventId => mapping(uint256 nonce => bool)) public inviteUsed;
    mapping(bytes32 scanDigest => bool) public scanUsed;
    mapping(address token => bool) public currencyAllowed;
    mapping(address currency => uint256) public protocolFees;

    // ─────────────────────────────── Events ───────────────────────────────

    event EventCreated(uint256 indexed eventId, address indexed creator, string name, uint64 startsAt, uint64 endsAt);
    event EventUpdated(uint256 indexed eventId, string name, address data);
    event SaleSet(
        uint256 indexed eventId, address currency, uint96 price, uint96 vipPrice, uint32 capacity, uint16 maxPerWallet
    );
    event GateSet(
        uint256 indexed eventId,
        uint8 indexed gate,
        address cpu,
        uint64 circuitId,
        uint8 maxUses,
        uint64 opensAt,
        uint64 closesAt
    );
    event HostLinked(uint256 indexed eventId, address indexed cpu, uint64 indexed circuitId);
    event StaffSet(uint256 indexed eventId, address indexed account, bool enabled);
    event InviteSignerSet(uint256 indexed eventId, address signer);
    event PassIssued(
        uint256 indexed passId,
        uint256 indexed eventId,
        address indexed to,
        uint8 tier,
        uint96 paid,
        uint256 inviteNonce
    );
    event CheckedIn(
        uint256 indexed passId,
        uint256 indexed eventId,
        uint8 indexed gate,
        address holder,
        address operator,
        uint8 bits,
        uint8 uses
    );
    event PassRevoked(uint256 indexed passId, bool refund);
    event EventCancelled(uint256 indexed eventId);
    event Refunded(uint256 indexed passId, address indexed to, uint96 amount);
    event Withdrawn(uint256 indexed eventId, address indexed to, uint256 net, uint256 fee);
    event Announcement(uint256 indexed eventId, address indexed by, string text);
    event ProtocolFeeSet(uint16 bps);
    event TreasurySet(address treasury);
    event RendererSet(address renderer);
    event CurrencySet(address indexed token, bool allowed);
    event SalesPaused(bool paused);
    event FeesWithdrawn(address indexed currency, address indexed to, uint256 amount);

    // ─────────────────────────────── Errors ───────────────────────────────

    error UnknownEvent();
    error UnknownPass();
    error UnknownGate();
    error NotOrganizer();
    error BadName();
    error BadTimes();
    error BadRule();
    error BadQuantity();
    error TooManyGates();
    error TooLarge();
    error GateLocked();
    error CurrencyNotAllowed();
    error Paused();
    error NotForSale();
    error SaleClosed();
    error SoldOut();
    error WalletLimit();
    error WrongPayment();
    error InviteUsed();
    error InviteExpired();
    error InviteNotForYou();
    error BadSignature();
    error ScanExpired();
    error ScanReplayed();
    error Denied(uint8 bits);
    error UsedUp();
    error EventIsCancelled();
    error EventNotCancelled();
    error EventNotOver();
    error EventOver();
    error NothingToRefund();
    error NotHost();
    error FeeTooHigh();
    error ZeroAddress();
    error TransferFailed();

    function _onlyOrganizer(uint256 eventId) internal view {
        if (_events[eventId].creator == address(0)) revert UnknownEvent();
        if (msg.sender != organizerOf(eventId)) revert NotOrganizer();
    }

    constructor(address owner_, ITapeFactory factory_, address treasury_, uint16 feeBps_)
        Ownable(owner_)
        EIP712("Xeal", "1")
    {
        if (address(factory_) == address(0) || treasury_ == address(0)) {
            revert ZeroAddress();
        }
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh();
        tapeFactory = factory_;
        passes = new XealPass(address(this));
        treasury = treasury_;
        protocolFeeBps = feeBps_;
    }

    // ═══════════════════════════════ Organizer ═══════════════════════════════

    /// @notice Create an event with its doors in one transaction. The protocol fee is pinned at creation.
    function createEvent(string calldata name, EventConfig calldata c, Gate[] calldata gates_, bytes calldata data)
        external
        returns (uint256 eventId)
    {
        if (salesPaused) revert Paused();
        _checkName(name);
        if (c.endsAt <= c.startsAt || c.endsAt <= block.timestamp) revert BadTimes();
        if (c.currency != address(0) && !currencyAllowed[c.currency]) revert CurrencyNotAllowed();
        if (gates_.length > MAX_GATES) revert TooManyGates();

        eventId = ++eventCount;
        EventInfo storage e = _events[eventId];
        e.creator = msg.sender;
        e.startsAt = c.startsAt;
        e.endsAt = c.endsAt;
        e.feeBps = protocolFeeBps;
        e.transferable = c.transferable;
        e.currency = c.currency;
        e.maxPerWallet = c.maxPerWallet;
        e.inviteSigner = c.inviteSigner;
        e.capacity = c.capacity;
        e.price = c.price;
        e.vipPrice = c.vipPrice;
        eventName[eventId] = name;
        if (data.length != 0) e.data = _store(data);

        emit EventCreated(eventId, msg.sender, name, c.startsAt, c.endsAt);
        emit SaleSet(eventId, c.currency, c.price, c.vipPrice, c.capacity, c.maxPerWallet);
        if (c.inviteSigner != address(0)) emit InviteSignerSet(eventId, c.inviteSigner);
        for (uint256 i; i < gates_.length; ++i) {
            _writeGate(eventId, e.gateCount, gates_[i]);
            ++e.gateCount;
        }
    }

    /// @notice Replace the event's name and its public details (JSON, stored on X Layer).
    function updateEvent(uint256 eventId, string calldata name, bytes calldata data) external {
        _onlyOrganizer(eventId);
        _checkName(name);
        EventInfo storage e = _events[eventId];
        eventName[eventId] = name;
        e.data = data.length == 0 ? address(0) : _store(data);
        emit EventUpdated(eventId, name, e.data);
    }

    function setSale(uint256 eventId, uint96 price, uint96 vipPrice, uint32 capacity, uint16 maxPerWallet) external {
        _onlyOrganizer(eventId);
        EventInfo storage e = _events[eventId];
        if (capacity != 0 && capacity < e.issued) revert SoldOut();
        e.price = price;
        e.vipPrice = vipPrice;
        e.capacity = capacity;
        e.maxPerWallet = maxPerWallet;
        emit SaleSet(eventId, e.currency, price, vipPrice, capacity, maxPerWallet);
    }

    /// @notice Add a door. Only before the first pass is out: otherwise an organizer could close a locked door
    /// and open a new one with another rule.
    function addGate(uint256 eventId, Gate calldata g) external returns (uint8 gate) {
        _onlyOrganizer(eventId);
        EventInfo storage e = _events[eventId];
        if (e.issued != 0) revert GateLocked();
        gate = e.gateCount;
        if (gate >= MAX_GATES) revert TooManyGates();
        _writeGate(eventId, gate, g);
        e.gateCount = gate + 1;
    }

    /// @notice Change a door before it opens. Once anyone holds a pass, only the door's hours can move: the rule
    /// and the use limit a buyer read are the ones at the door. Once the door opens, nothing changes.
    function updateGate(uint256 eventId, uint8 gate, Gate calldata g) external {
        _onlyOrganizer(eventId);
        if (gate >= _events[eventId].gateCount) revert UnknownGate();
        Gate storage cur = _gates[eventId][gate];
        if (
            block.timestamp >= cur.opensAt
                || (_events[eventId].issued != 0
                    && (g.cpu != cur.cpu || g.circuitId != cur.circuitId || g.maxUses != cur.maxUses))
        ) revert GateLocked();
        _writeGate(eventId, gate, g);
    }

    /// @notice Close a door now or at a later time (an emergency stop). The rule itself never changes.
    function closeGate(uint256 eventId, uint8 gate, uint64 closesAt) external {
        _onlyOrganizer(eventId);
        if (gate >= _events[eventId].gateCount) revert UnknownGate();
        Gate storage g = _gates[eventId][gate];
        uint64 at = closesAt < block.timestamp ? uint64(block.timestamp) : closesAt;
        if (at < g.opensAt) at = g.opensAt;
        g.closesAt = at;
        emit GateSet(eventId, gate, g.cpu, g.circuitId, g.maxUses, g.opensAt, at);
    }

    /// @notice Hand the event to a TapeOut circuit: from now on whoever holds that circuit NFT is the organizer.
    /// Pass `cpu = address(0)` to give control back to the creator.
    function linkHost(uint256 eventId, address cpu, uint64 circuitId) external {
        _onlyOrganizer(eventId);
        EventInfo storage e = _events[eventId];
        if (cpu != address(0)) {
            if (!tapeFactory.isCPU(cpu)) revert BadRule();
            if (ITapeCircuits(cpu).ownerOf(circuitId) != msg.sender) revert NotHost();
        } else {
            circuitId = 0;
        }
        e.hostCpu = cpu;
        e.hostId = circuitId;
        emit HostLinked(eventId, cpu, circuitId);
    }

    function setStaff(uint256 eventId, address[] calldata accounts, bool enabled) external {
        _onlyOrganizer(eventId);
        if (accounts.length > MAX_BATCH) revert TooLarge();
        for (uint256 i; i < accounts.length; ++i) {
            isStaff[eventId][accounts[i]] = enabled;
            emit StaffSet(eventId, accounts[i], enabled);
        }
    }

    function setInviteSigner(uint256 eventId, address signer) external {
        _onlyOrganizer(eventId);
        _events[eventId].inviteSigner = signer;
        emit InviteSignerSet(eventId, signer);
    }

    /// @notice Send passes for free (guests, speakers, crew). Capacity still applies.
    function issue(uint256 eventId, address[] calldata to, uint8 tier) external returns (uint256 firstPassId) {
        _onlyOrganizer(eventId);
        if (to.length == 0 || to.length > MAX_BATCH) revert BadQuantity();
        EventInfo storage e = _events[eventId];
        firstPassId = passCount + 1;
        for (uint256 i; i < to.length; ++i) {
            _issue(eventId, e, to[i], tier, 0, 0);
        }
    }

    /// @notice Revoke a pass. With `refund`, its price is set aside for the holder to take back.
    function revoke(uint256 passId, bool withRefund) external {
        Pass storage p = _passes[passId];
        uint256 eventId = p.eventId;
        if (eventId == 0) revert UnknownPass();
        if (msg.sender != organizerOf(eventId)) revert NotOrganizer();
        p.revoked = true;
        if (withRefund && p.paid != 0 && !p.refundReady) {
            EventInfo storage e = _events[eventId];
            e.revenue -= p.paid;
            p.refundReady = true;
        }
        emit PassRevoked(passId, withRefund);
    }

    /// @notice Cancel the event before it ends. Every paid pass can then be refunded in full.
    function cancelEvent(uint256 eventId) external {
        _onlyOrganizer(eventId);
        EventInfo storage e = _events[eventId];
        if (e.cancelled) revert EventIsCancelled();
        if (block.timestamp >= e.endsAt) revert EventOver();
        e.cancelled = true;
        emit EventCancelled(eventId);
    }

    /// @notice Take the event's revenue after it ends. Ticket money waits in escrow until then,
    /// so buyers are always refundable if the event is cancelled.
    function withdraw(uint256 eventId, address to) external nonReentrant {
        _onlyOrganizer(eventId);
        if (to == address(0)) revert ZeroAddress();
        EventInfo storage e = _events[eventId];
        if (e.cancelled) revert EventIsCancelled();
        if (block.timestamp < e.endsAt) revert EventNotOver();
        uint256 gross = e.revenue;
        e.revenue = 0;
        uint256 fee = gross * e.feeBps / 10_000;
        protocolFees[e.currency] += fee;
        _pay(e.currency, to, gross - fee);
        emit Withdrawn(eventId, to, gross - fee, fee);
    }

    /// @notice A message to everyone holding a pass, recorded on X Layer.
    function announce(uint256 eventId, string calldata text) external {
        _onlyOrganizer(eventId);
        if (bytes(text).length == 0 || bytes(text).length > MAX_TEXT) revert TooLarge();
        emit Announcement(eventId, msg.sender, text);
    }

    // ═══════════════════════════════ Buyers ═══════════════════════════════

    /// @notice Buy (or claim, when free) `quantity` passes of `tier` (0 = general, 1 = VIP) for `to`.
    function claim(uint256 eventId, uint8 tier, address to, uint256 quantity)
        external
        payable
        nonReentrant
        returns (uint256 firstPassId)
    {
        if (salesPaused) revert Paused();
        if (quantity == 0 || quantity > MAX_QUANTITY) revert BadQuantity();
        EventInfo storage e = _existing(eventId);
        if (tier > 1) revert NotForSale();
        uint96 price = tier == 0 ? e.price : e.vipPrice;
        if (price == NOT_FOR_SALE) revert NotForSale();
        uint32 already = claimedBy[eventId][to];
        if (e.maxPerWallet != 0 && already + quantity > e.maxPerWallet) revert WalletLimit();
        // forge-lint: disable-next-line(unsafe-typecast) quantity <= MAX_QUANTITY (10)
        claimedBy[eventId][to] = already + uint32(quantity);
        _collect(e, uint256(price) * quantity);
        firstPassId = passCount + 1;
        for (uint256 i; i < quantity; ++i) {
            _issue(eventId, e, to, tier, price, 0);
        }
    }

    /// @notice Claim a pass with an invite link signed off-chain by the organizer: no gas spent per link.
    function claimWithInvite(Invite calldata inv, address to, bytes calldata signature)
        external
        payable
        nonReentrant
        returns (uint256 passId)
    {
        if (salesPaused) revert Paused();
        EventInfo storage e = _existing(inv.eventId);
        if (inv.tier > 1) revert NotForSale();
        if (inv.to != address(0) && inv.to != to) revert InviteNotForYou();
        if (block.timestamp > inv.deadline) revert InviteExpired();
        if (inviteUsed[inv.eventId][inv.nonce]) revert InviteUsed();
        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(INVITE_TYPEHASH, inv.eventId, inv.to, inv.nonce, inv.tier, inv.price, inv.deadline))
        );
        address signer = e.inviteSigner == address(0) ? organizerOf(inv.eventId) : e.inviteSigner;
        if (!XealDoor.isValidSignature(signer, digest, signature)) revert BadSignature();
        inviteUsed[inv.eventId][inv.nonce] = true;
        _collect(e, inv.price);
        passId = _issue(inv.eventId, e, to, inv.tier, inv.price, inv.nonce);
    }

    /// @notice Send a paid pass's money back to its holder: after the event is cancelled, or after the
    /// organizer revoked it with a refund. Anyone may call it; the money always goes to the holder.
    function refund(uint256 passId) external nonReentrant {
        Pass storage p = _passes[passId];
        if (p.eventId == 0) revert UnknownPass();
        if (p.paid == 0) revert NothingToRefund();
        if (!p.refundReady && !_events[p.eventId].cancelled) revert EventNotCancelled();
        _refund(passId, p, false);
    }

    /// @notice Refund many passes in one transaction, for example every paid pass of a cancelled event.
    /// Passes with nothing to refund are skipped. Smart-account wallets are refunded like any other; an OKB
    /// holder that refuses the payment, or burns the gas, is left refundable instead of blocking the batch.
    function refundMany(uint256[] calldata passIds) external nonReentrant {
        if (passIds.length > MAX_BATCH) revert TooLarge();
        for (uint256 i; i < passIds.length; ++i) {
            Pass storage p = _passes[passIds[i]];
            if (p.paid == 0) continue;
            if (!p.refundReady && !_events[p.eventId].cancelled) continue;
            _refund(passIds[i], p, true);
        }
    }

    // ═══════════════════════════════ The door ═══════════════════════════════

    /// @notice Check a pass in at a gate. The caller is the operator (staff, or the holder at a self-serve door).
    /// Reverts with `Denied(bits)` when the gate's TapeOut circuit says no.
    function checkIn(uint256 passId, uint8 gate, Presentation calldata p) external nonReentrant returns (uint8 bits) {
        return _admit(passId, gate, p, msg.sender);
    }

    /// @notice Check in on behalf of a door scanner that signed the scan: scanner phones never need gas,
    /// anyone (a relayer, the organizer's server) can submit.
    function checkInFor(
        uint256 passId,
        uint8 gate,
        Presentation calldata p,
        address operator,
        uint64 deadline,
        bytes calldata operatorSig
    ) external nonReentrant returns (uint8 bits) {
        if (block.timestamp > deadline) revert ScanExpired();
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(SCAN_TYPEHASH, passId, gate, p.device, p.ts, deadline)));
        if (scanUsed[digest]) revert ScanReplayed();
        if (!XealDoor.isValidSignature(operator, digest, operatorSig)) revert BadSignature();
        scanUsed[digest] = true;
        return _admit(passId, gate, p, operator);
    }

    /// @notice The door's answer without changing anything: the eight facts, the circuit's output and the verdict.
    function preview(uint256 passId, uint8 gate, Presentation calldata p, address operator)
        external
        view
        returns (Decision memory)
    {
        return _decide(passId, gate, p, operator);
    }

    // ═══════════════════════════════ Owner ═══════════════════════════════

    /// @notice Applies to events created afterwards; every event keeps the fee it was created with.
    function setProtocolFee(uint16 bps) external onlyOwner {
        if (bps > MAX_FEE_BPS) revert FeeTooHigh();
        protocolFeeBps = bps;
        emit ProtocolFeeSet(bps);
    }

    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
        emit TreasurySet(treasury_);
    }

    function setRenderer(IXealRenderer renderer_) external onlyOwner {
        renderer = renderer_;
        emit RendererSet(address(renderer_));
    }

    /// @notice Allow a payment token. Only plain ERC-20s (no fee on transfer, no rebasing), such as stablecoins.
    function setCurrency(address token, bool allowed) external onlyOwner {
        if (token == address(0) || token.code.length == 0) revert ZeroAddress();
        currencyAllowed[token] = allowed;
        emit CurrencySet(token, allowed);
    }

    /// @notice Stops new events and new sales. Doors, refunds and withdrawals keep working.
    function setSalesPaused(bool paused) external onlyOwner {
        salesPaused = paused;
        emit SalesPaused(paused);
    }

    function withdrawFees(address currency) external nonReentrant {
        uint256 amount = protocolFees[currency];
        protocolFees[currency] = 0;
        _pay(currency, treasury, amount);
        emit FeesWithdrawn(currency, treasury, amount);
    }

    // ═══════════════════════════════ Views ═══════════════════════════════

    /// @notice The organizer: the holder of the linked TapeOut circuit if there is one, else the creator.
    function organizerOf(uint256 eventId) public view returns (address) {
        EventInfo storage e = _events[eventId];
        if (e.hostCpu == address(0)) return e.creator;
        try ITapeCircuits(e.hostCpu).ownerOf(e.hostId) returns (address holder) {
            return holder;
        } catch {
            return e.creator;
        }
    }

    function eventInfo(uint256 eventId) external view returns (EventInfo memory) {
        return _events[eventId];
    }

    /// @notice The event's public details (JSON) as stored on X Layer.
    function eventData(uint256 eventId) external view returns (bytes memory) {
        address pointer = _events[eventId].data;
        return pointer == address(0) ? bytes("") : SSTORE2.read(pointer);
    }

    function gatesOf(uint256 eventId) external view returns (Gate[] memory list) {
        uint256 n = _events[eventId].gateCount;
        list = new Gate[](n);
        for (uint256 i; i < n; ++i) {
            list[i] = _gates[eventId][i];
        }
    }

    function passInfo(uint256 passId) external view returns (Pass memory) {
        return _passes[passId];
    }

    function passesOfEvent(uint256 eventId, uint256 offset, uint256 limit)
        external
        view
        returns (uint256[] memory ids, uint256 total)
    {
        uint256[] storage all = _eventPasses[eventId];
        total = all.length;
        if (offset >= total) return (new uint256[](0), total);
        uint256 end = offset + limit > total ? total : offset + limit;
        ids = new uint256[](end - offset);
        for (uint256 i = offset; i < end; ++i) {
            ids[i - offset] = all[i];
        }
    }

    // ═══════════════════════════════ Internals ═══════════════════════════════

    function _decide(uint256 passId, uint8 gate, Presentation calldata p, address operator)
        internal
        view
        returns (Decision memory)
    {
        DoorContext memory c;
        c.passId = passId;
        c.gate = gate;
        c.eventId = _passes[passId].eventId;
        if (c.eventId == 0) revert UnknownPass();
        if (gate >= _events[c.eventId].gateCount) revert UnknownGate();
        bool moved;
        (c.holder, moved) = passes.holderOf(passId);
        c.original = !moved;
        c.staff = operator != address(0) && (operator == organizerOf(c.eventId) || isStaff[c.eventId][operator]);
        c.domainSeparator = _domainSeparatorV4();
        return XealDoor.decide(_passes[passId], _events[c.eventId], _gates[c.eventId][gate], p, c);
    }

    function _admit(uint256 passId, uint8 gate, Presentation calldata p, address operator) internal returns (uint8) {
        Decision memory d = _decide(passId, gate, p, operator);
        if (d.usedUp) revert UsedUp();
        if (!d.admitted) revert Denied(d.bits);

        Pass storage ps = _passes[passId];
        if (d.bits & BIT_FRESH != 0) ps.lastCodeTs = p.ts;
        uint8 uses = d.uses == type(uint8).max ? d.uses : d.uses + 1;
        uint256 shift = uint256(gate) * 8;
        ps.uses = uint64((ps.uses & ~(uint256(0xff) << shift)) | (uint256(uses) << shift));
        if (ps.firstEntryAt == 0) {
            ps.firstEntryAt = uint64(block.timestamp);
            ++_events[d.eventId].attended;
        }
        emit CheckedIn(passId, d.eventId, gate, d.holder, operator, d.bits, uses);
        return d.bits;
    }

    function _writeGate(uint256 eventId, uint8 gate, Gate calldata g) internal {
        XealDoor.checkRule(tapeFactory, g.cpu, g.circuitId);
        if (g.closesAt != 0 && g.closesAt <= g.opensAt) revert BadTimes();
        _gates[eventId][gate] = g;
        emit GateSet(eventId, gate, g.cpu, g.circuitId, g.maxUses, g.opensAt, g.closesAt);
    }

    function _issue(uint256 eventId, EventInfo storage e, address to, uint8 tier, uint96 paid, uint256 nonce)
        internal
        returns (uint256 passId)
    {
        if (e.cancelled) revert EventIsCancelled();
        if (block.timestamp >= e.endsAt) revert SaleClosed();
        if (e.capacity != 0 && e.issued >= e.capacity) revert SoldOut();
        ++e.issued;
        passId = ++passCount;
        Pass storage p = _passes[passId];
        // forge-lint: disable-next-line(unsafe-typecast) event ids come from the uint64 eventCount
        p.eventId = uint64(eventId);
        p.tier = tier;
        p.issuedAt = uint64(block.timestamp);
        p.paid = paid;
        _eventPasses[eventId].push(passId);
        passes.mint(to, passId, !e.transferable);
        emit PassIssued(passId, eventId, to, tier, paid, nonce);
    }

    function _collect(EventInfo storage e, uint256 amount) internal {
        address currency = e.currency;
        if (currency == address(0)) {
            if (msg.value != amount) revert WrongPayment();
        } else {
            if (msg.value != 0) revert WrongPayment();
            if (amount != 0) IERC20(currency).safeTransferFrom(msg.sender, address(this), amount);
        }
        e.revenue = SafeCast.toUint96(e.revenue + amount);
    }

    /// @dev Pays a refundable pass back to its holder. The caller has checked that it is refundable.
    /// `soft` (batches): the payment goes out first and a holder that cannot take it (refuses OKB, burns the
    /// gas cap, or is frozen by the token) leaves the pass as it was, so one wallet cannot block the batch.
    /// Paying before the books change is safe here: both callers are `nonReentrant`, and tokens are allowlisted.
    function _refund(uint256 passId, Pass storage p, bool soft) internal {
        uint96 amount = p.paid;
        EventInfo storage e = _events[p.eventId];
        (address to,) = passes.holderOf(passId);
        if (soft) {
            bool ok;
            bytes memory ret;
            if (e.currency == address(0)) {
                (ok,) = to.call{value: amount, gas: REFUND_GAS}("");
            } else {
                (ok, ret) = e.currency.call(abi.encodeCall(IERC20.transfer, (to, amount)));
                ok = ok && (ret.length == 0 || abi.decode(ret, (bool)));
            }
            if (!ok) return;
        }
        if (!p.refundReady) e.revenue -= amount;
        p.paid = 0;
        p.refundReady = false;
        p.refunded = true;
        p.revoked = true;
        if (!soft) _pay(e.currency, to, amount);
        emit Refunded(passId, to, amount);
    }

    function _pay(address currency, address to, uint256 amount) internal {
        if (amount == 0) return;
        if (currency == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            IERC20(currency).safeTransfer(to, amount);
        }
    }

    function _store(bytes calldata data) internal returns (address) {
        if (data.length > MAX_DATA) revert TooLarge();
        return SSTORE2.write(data);
    }

    function _existing(uint256 eventId) internal view returns (EventInfo storage e) {
        e = _events[eventId];
        if (e.creator == address(0)) revert UnknownEvent();
    }

    function _checkName(string calldata name) internal pure {
        uint256 n = bytes(name).length;
        if (n == 0 || n > MAX_NAME) revert BadName();
    }
}
