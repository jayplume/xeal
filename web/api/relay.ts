// Xeal's gasless helper for the Judges' Door (a Vercel function).
//
// The relayer key organizes one event, the Judges' Door, so it can do two things for visitors with no
// wallet and no OKB: give them a free pass, and scan that pass at a door. A scan is first asked of the
// door for free (preview, an eth_call); a transaction is sent only when the circuit admits. Everything it
// does is an ordinary Xeal call that anyone can check on X Layer.
//
// Env: RELAYER_PRIVATE_KEY (required), XLAYER_RPC_URL (optional), XEAL_ADDRESS / XEAL_PASSES /
// JUDGES_EVENT (optional overrides of the deployment below).
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  formatEther,
  getAddress,
  http,
  isAddress,
  isHex,
  parseAbi,
  parseEventLogs,
  type Address,
  type Hex,
} from 'viem';
import { nonceManager, privateKeyToAccount } from 'viem/accounts';

// <deployment> written by scripts/abi.ts
const DEPLOYMENT = { xeal: '', passes: '', judges: 0 };
// </deployment>

/** Until Xeal is on mainnet there is nothing to serve, so every request gets a plain "not deployed yet". */
const DEPLOYED = Boolean(process.env.XEAL_ADDRESS || DEPLOYMENT.xeal);
const NOWHERE = '0x0000000000000000000000000000000000000000' as Address;
const XEAL = DEPLOYED ? getAddress(process.env.XEAL_ADDRESS || DEPLOYMENT.xeal) : NOWHERE;
const PASSES = DEPLOYED ? getAddress(process.env.XEAL_PASSES || DEPLOYMENT.passes) : NOWHERE;
const JUDGES = BigInt(process.env.JUDGES_EVENT || DEPLOYMENT.judges || 0);
const NOT_DEPLOYED = 'Xeal is not deployed on X Layer yet, so the gas helper has nothing to do.';
const RPC = process.env.XLAYER_RPC_URL || 'https://rpc.xlayer.tech';
const MIN_BALANCE = 300_000_000_000_000n; // 0.0003 OKB: below this the relayer stops before a send fails.

const chain = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

const PRESENTATION = '(address device, uint64 validUntil, bytes delegation, uint64 ts, bytes code)';
const abi = parseAbi([
  'function issue(uint256 eventId, address[] to, uint8 tier) returns (uint256)',
  `function checkIn(uint256 passId, uint8 gate, ${PRESENTATION} p) returns (uint8)`,
  `function preview(uint256 passId, uint8 gate, ${PRESENTATION} p, address operator) view returns ((uint8 bits, bool admitted, bool usedUp, uint8 uses, uint256 eventId, address holder, address cpu, uint64 circuitId, bytes outputs))`,
  'function passInfo(uint256 passId) view returns ((uint64 eventId, uint8 tier, bool revoked, bool refundReady, bool refunded, uint64 issuedAt, uint64 lastCodeTs, uint96 paid, uint64 firstEntryAt, uint64 uses))',
  'function organizerOf(uint256 eventId) view returns (address)',
  'event PassIssued(uint256 indexed passId, uint256 indexed eventId, address indexed to, uint8 tier, uint96 paid, uint256 inviteNonce)',
]);
const passAbi = parseAbi([
  'function balanceOf(address owner) view returns (uint256)',
  'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
]);

const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 15_000, retryCount: 2 }) });

function relayer() {
  const pk = process.env.RELAYER_PRIVATE_KEY as Hex | undefined;
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) throw new Fail(503, 'The relayer is not configured.');
  const account = privateKeyToAccount(pk, { nonceManager });
  return { account, wallet: createWalletClient({ account, chain, transport: http(RPC, { timeout: 15_000 }) }) };
}

class Fail extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body, (_, v) => (typeof v === 'bigint' ? v.toString() : v)), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS },
  });
}

// A small per-instance limiter for bursts from one address or one pass. It forgets the oldest keys first,
// so flooding it with new keys cannot wipe the limits of everyone else.
const hits = new Map<string, number[]>();
function limit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) throw new Fail(429, 'Too many requests. Wait a minute and try again.');
  list.push(now);
  hits.delete(key);
  hits.set(key, list);
  for (const k of hits.keys()) {
    if (hits.size <= 5000) break;
    hits.delete(k);
  }
}

// The brake every instance shares. Serverless instances keep no common memory, so X Layer does the counting:
// the helper's nonce now, against its nonce some blocks ago, is how many transactions it sent since then.
// One-second blocks: 600 blocks are about ten minutes, 86,400 about a day.
const BRAKES = [
  { blocks: 600n, max: 40, message: 'The Judges’ Door is busy. Try again in a few minutes.' },
  { blocks: 86_400n, max: 400, message: 'The Judges’ Door has spent today’s gas. Try again tomorrow, or claim with a wallet.' },
];
async function brake(address: Address) {
  const head = await pub.getBlockNumber();
  const [now, ...then] = await Promise.all([
    pub.getTransactionCount({ address, blockNumber: head }),
    // A node that cannot answer for an old block skips that brake; the limits above still apply.
    ...BRAKES.map((b) => pub.getTransactionCount({ address, blockNumber: head - b.blocks }).catch(() => null)),
  ]);
  BRAKES.forEach((b, i) => {
    const before = then[i];
    if (before !== null && now - before >= b.max) throw new Fail(429, b.message);
  });
}

async function judgesPassesOf(holder: Address) {
  const n = await pub.readContract({ address: PASSES, abi: passAbi, functionName: 'balanceOf', args: [holder] });
  const ids = await Promise.all(
    Array.from({ length: Number(n > 20n ? 20n : n) }, (_, i) =>
      pub.readContract({ address: PASSES, abi: passAbi, functionName: 'tokenOfOwnerByIndex', args: [holder, BigInt(i)] }),
    ),
  );
  const infos = await Promise.all(ids.map((id) => pub.readContract({ address: XEAL, abi, functionName: 'passInfo', args: [id] })));
  return ids.map((id, i) => ({ id, tier: infos[i].tier, eventId: infos[i].eventId })).filter((p) => p.eventId === JUDGES);
}

async function ensureFunds(address: Address) {
  const balance = await pub.getBalance({ address });
  if (balance < MIN_BALANCE) throw new Fail(503, 'The gas tank for the Judges’ Door is empty. Use a wallet instead.');
  return balance;
}

async function givePass(body: Record<string, unknown>) {
  const holder = String(body.holder ?? '');
  const tier = Number(body.tier ?? 0);
  if (!isAddress(holder)) throw new Fail(400, 'holder must be an address.');
  if (tier !== 0 && tier !== 1) throw new Fail(400, 'tier must be 0 (general) or 1 (VIP).');
  const to = getAddress(holder);
  limit(`pass:${to}`, 4, 3_600_000);

  // One pass of each tier per holder: asking again returns the pass they already have.
  const mine = await judgesPassesOf(to);
  const have = mine.find((p) => p.tier === tier);
  if (have) return { passId: have.id, existing: true };

  const { account, wallet } = relayer();
  await ensureFunds(account.address);
  await brake(account.address);
  const { request } = await pub.simulateContract({ account, address: XEAL, abi, functionName: 'issue', args: [JUDGES, [to], tier] });
  const hash = await wallet.writeContract(request);
  const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 25_000 });
  if (receipt.status !== 'success') throw new Fail(502, 'The pass transaction was reverted.');
  const log = parseEventLogs({ abi, logs: receipt.logs, eventName: 'PassIssued' })[0];
  return { hash, passId: log?.args.passId, block: receipt.blockNumber, gasUsed: receipt.gasUsed };
}

function presentation(raw: unknown) {
  const p = (raw ?? {}) as Record<string, unknown>;
  const device = String(p.device ?? '');
  const delegation = String(p.delegation ?? '0x');
  const code = String(p.code ?? '0x');
  if (!isAddress(device)) throw new Fail(400, 'presentation.device must be an address.');
  if (!isHex(delegation) || delegation.length > 2 + 2 * 256) throw new Fail(400, 'presentation.delegation is not valid.');
  if (!isHex(code) || code.length > 2 + 2 * 256) throw new Fail(400, 'presentation.code is not valid.');
  const [rawTs, rawUntil] = [String(p.ts ?? '0'), String(p.validUntil ?? '0')];
  if (!/^\d{1,20}$/.test(rawTs) || !/^\d{1,20}$/.test(rawUntil)) throw new Fail(400, 'Bad timestamps.');
  const ts = BigInt(rawTs);
  const validUntil = BigInt(rawUntil);
  if (ts > 2n ** 64n - 1n || validUntil > 2n ** 64n - 1n) throw new Fail(400, 'Bad timestamps.');
  return { device: getAddress(device), validUntil, delegation: delegation as Hex, ts, code: code as Hex };
}

async function scan(body: Record<string, unknown>) {
  const raw = String(body.passId ?? '');
  if (!/^\d{1,30}$/.test(raw)) throw new Fail(400, 'passId must be a pass number.');
  const passId = BigInt(raw);
  const gate = Number(body.gate ?? -1);
  if (passId <= 0n) throw new Fail(400, 'passId is missing.');
  if (!Number.isInteger(gate) || gate < 0 || gate > 7) throw new Fail(400, 'gate must be 0 to 7.');
  const p = presentation(body.presentation);
  limit(`scan:${passId}`, 20, 600_000);

  const info = await pub.readContract({ address: XEAL, abi, functionName: 'passInfo', args: [passId] });
  if (info.eventId !== JUDGES) throw new Fail(403, 'This helper only scans passes of the Judges’ Door.');

  const { account, wallet } = relayer();
  const d = await pub.readContract({ address: XEAL, abi, functionName: 'preview', args: [passId, gate, p, account.address] });
  const decision = { bits: d.bits, admitted: d.admitted, usedUp: d.usedUp, uses: d.uses };
  if (!d.admitted) return { decision };

  await ensureFunds(account.address);
  await brake(account.address);
  const { request } = await pub.simulateContract({ account, address: XEAL, abi, functionName: 'checkIn', args: [passId, gate, p] });
  const hash = await wallet.writeContract(request);
  const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 25_000 });
  if (receipt.status !== 'success') throw new Fail(502, 'The check-in transaction was reverted.');
  return { decision, hash, block: receipt.blockNumber, gasUsed: receipt.gasUsed };
}

async function info() {
  const { account } = relayer();
  const [balance, organizer] = await Promise.all([
    pub.getBalance({ address: account.address }),
    pub.readContract({ address: XEAL, abi, functionName: 'organizerOf', args: [JUDGES] }),
  ]);
  return {
    relayer: account.address,
    xeal: XEAL,
    eventId: JUDGES,
    balance: formatEther(balance),
    ok: balance >= MIN_BALANCE && organizer.toLowerCase() === account.address.toLowerCase(),
  };
}

export function OPTIONS(): Response {
  return new Response(null, { status: 204, headers: CORS });
}

export async function GET(): Promise<Response> {
  try {
    if (!DEPLOYED) throw new Fail(503, NOT_DEPLOYED);
    return json(await info());
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'error' }, e instanceof Fail ? e.status : 500);
  }
}

export async function POST(req: Request): Promise<Response> {
  try {
    // Vercel sets x-real-ip to the caller's address; x-forwarded-for is the fallback elsewhere.
    const ip = (req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for') ?? 'local').split(',')[0].trim();
    limit(`ip:${ip}`, 40, 60_000);
    if (!DEPLOYED) throw new Fail(503, NOT_DEPLOYED);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    switch (body.action) {
      case 'info':
        return json(await info());
      case 'pass':
        return json(await givePass(body));
      case 'checkin':
        return json(await scan(body));
      default:
        throw new Fail(400, 'Unknown action.');
    }
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.message }, e.status);
    const msg = (e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message ?? 'error';
    return json({ error: msg.split('\n')[0].slice(0, 240) }, 500);
  }
}
