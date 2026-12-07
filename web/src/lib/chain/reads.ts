import { hexToString, toHex, type Address, type Hex } from 'viem';
import { decodeNetlist, netFromRefs, type Net, type NetRecord } from '../rules/nand.ts';
import { ZERO } from '../format.ts';
import { bindingAbi, factoryAbi, openerAbi, passAbi, rendererAbi, siteRegistryAbi, tapeAbi, xealAbi } from './abi.ts';
import { publicClient } from './client.ts';
import { DEWEB, deployment, TAPEOUT } from './config.ts';
import { POLICY_NETLISTS } from './deployments.gen.ts';
import type { Presentation } from './door.ts';

export function xealAddress(): Address {
  if (!deployment) throw new Error('Xeal is not deployed on this network yet.');
  return deployment.xeal;
}

const readEventInfo = (id: bigint) =>
  publicClient.readContract({ address: xealAddress(), abi: xealAbi, functionName: 'eventInfo', args: [id] });
const readGates = (id: bigint) => publicClient.readContract({ address: xealAddress(), abi: xealAbi, functionName: 'gatesOf', args: [id] });
const readPass = (id: bigint) => publicClient.readContract({ address: xealAddress(), abi: xealAbi, functionName: 'passInfo', args: [id] });

export type EventInfo = Awaited<ReturnType<typeof readEventInfo>>;
export type Gate = Awaited<ReturnType<typeof readGates>>[number];
export type PassInfo = Awaited<ReturnType<typeof readPass>>;

export interface EventData {
  v?: number;
  tagline?: string;
  description?: string;
  venue?: string;
  city?: string;
  tz?: string;
  doors?: string[];
  tiers?: string[];
}

export interface EventView {
  id: bigint;
  name: string;
  info: EventInfo;
  gates: readonly Gate[];
  data: EventData;
  organizer: Address;
}

function parseData(hex: Hex): EventData {
  if (!hex || hex === '0x') return {};
  try {
    const d = JSON.parse(hexToString(hex));
    return d && typeof d === 'object' ? (d as EventData) : {};
  } catch {
    return {};
  }
}

export async function eventCount(): Promise<bigint> {
  return BigInt(await publicClient.readContract({ address: xealAddress(), abi: xealAbi, functionName: 'eventCount' }));
}

export async function getEvent(id: bigint): Promise<EventView> {
  const x = xealAddress();
  const [info, name, gates, data, organizer] = await Promise.all([
    readEventInfo(id),
    publicClient.readContract({ address: x, abi: xealAbi, functionName: 'eventName', args: [id] }),
    readGates(id),
    publicClient.readContract({ address: x, abi: xealAbi, functionName: 'eventData', args: [id] }),
    publicClient.readContract({ address: x, abi: xealAbi, functionName: 'organizerOf', args: [id] }),
  ]);
  if (info.creator === ZERO) throw new Error(`There is no event number ${id}.`);
  return { id, name, info, gates, data: parseData(data), organizer };
}

export async function listEvents(limit = 48): Promise<EventView[]> {
  const n = await eventCount();
  const ids: bigint[] = [];
  for (let i = n; i >= 1n && ids.length < limit; i--) ids.push(i);
  return Promise.all(ids.map(getEvent));
}

export interface OrganizerRecord {
  events: number;
  passes: number;
  attended: number;
  cancelled: number;
}

/** What one organizer has run on Xeal, read from X Layer: a buyer's way to judge who they are paying. */
export async function organizerRecord(organizer: Address): Promise<OrganizerRecord> {
  const n = await eventCount();
  const ids = Array.from({ length: Number(n > 200n ? 200n : n) }, (_, i) => BigInt(i + 1));
  const x = xealAddress();
  const [infos, orgs] = await Promise.all([
    Promise.all(ids.map(readEventInfo)),
    Promise.all(ids.map((id) => publicClient.readContract({ address: x, abi: xealAbi, functionName: 'organizerOf', args: [id] }))),
  ]);
  const r: OrganizerRecord = { events: 0, passes: 0, attended: 0, cancelled: 0 };
  infos.forEach((e, i) => {
    if (orgs[i].toLowerCase() !== organizer.toLowerCase()) return;
    r.events++;
    r.passes += Number(e.issued);
    r.attended += Number(e.attended);
    if (e.cancelled) r.cancelled++;
  });
  return r;
}

export function gateName(e: EventView, gate: number): string {
  return e.data.doors?.[gate]?.trim() || `Door ${gate + 1}`;
}

// ── Passes ──

export interface PassView {
  id: bigint;
  info: PassInfo;
  holder: Address;
  moved: boolean;
  locked: boolean;
  event: EventView;
}

export async function getPass(id: bigint): Promise<PassView> {
  const info = await readPass(id);
  if (info.eventId === 0n) throw new Error(`There is no pass number ${id}.`);
  const passes = deployment!.passes;
  const [[holder, moved], locked, event] = await Promise.all([
    publicClient.readContract({ address: passes, abi: passAbi, functionName: 'holderOf', args: [id] }),
    publicClient.readContract({ address: passes, abi: passAbi, functionName: 'locked', args: [id] }),
    getEvent(info.eventId),
  ]);
  return { id, info, holder, moved, locked, event };
}

export async function passSvg(id: bigint): Promise<string> {
  return publicClient.readContract({ address: deployment!.renderer, abi: rendererAbi, functionName: 'svg', args: [id] });
}

export async function passesOf(owner: Address): Promise<bigint[]> {
  const passes = deployment!.passes;
  const n = await publicClient.readContract({ address: passes, abi: passAbi, functionName: 'balanceOf', args: [owner] });
  const count = Number(n > 60n ? 60n : n);
  return Promise.all(
    Array.from({ length: count }, (_, i) =>
      publicClient.readContract({ address: passes, abi: passAbi, functionName: 'tokenOfOwnerByIndex', args: [owner, BigInt(i)] }),
    ),
  );
}

/** Uses per gate (one byte each, saturating at 255). */
export function usesAt(info: PassInfo, gate: number): number {
  return Number((info.uses >> BigInt(gate * 8)) & 0xffn);
}

export type PassStatus = 'Valid' | 'Entered' | 'Revoked' | 'Refunded' | 'Cancelled' | 'Ended';

export function passStatus(p: PassView, now = Date.now() / 1000): PassStatus {
  if (p.info.refunded) return 'Refunded';
  if (p.event.info.cancelled) return 'Cancelled';
  if (p.info.revoked) return 'Revoked';
  if (p.info.firstEntryAt !== 0n) return 'Entered';
  if (now >= Number(p.event.info.endsAt)) return 'Ended';
  return 'Valid';
}

// ── The door ──

export type Decision = Awaited<ReturnType<typeof preview>>;

export async function preview(passId: bigint, gate: number, p: Presentation, operator: Address) {
  return publicClient.readContract({
    address: xealAddress(),
    abi: xealAbi,
    functionName: 'preview',
    args: [passId, gate, p, operator],
  });
}

export async function isStaff(eventId: bigint, who: Address): Promise<boolean> {
  return publicClient.readContract({ address: xealAddress(), abi: xealAbi, functionName: 'isStaff', args: [eventId, who] });
}

// ── TapeOut circuits ──

export type Policy = (typeof POLICY_NETLISTS)[number];

export interface RuleRef {
  policy: Policy;
  id: bigint;
}

/** The seven shipped rules with their circuit ids on this deployment. */
export function shippedRules(): RuleRef[] {
  if (!deployment) return [];
  return POLICY_NETLISTS.filter((p) => deployment!.rules[p.slug] !== undefined).map((p) => ({
    policy: p,
    id: BigInt(deployment!.rules[p.slug]),
  }));
}

export function policyOf(cpu: string, id: bigint): Policy | undefined {
  if (!deployment || cpu.toLowerCase() !== TAPEOUT.cpu0.toLowerCase()) return undefined;
  return POLICY_NETLISTS.find((p) => BigInt(deployment!.rules[p.slug] ?? -1) === id);
}

export interface CircuitView {
  cpu: Address;
  id: bigint;
  nIn: number;
  nOut: number;
  nState: number;
  gateCount: number;
  owner: Address;
  netlist: Hex;
  records: NetRecord[];
  net: Net | null;
  policy?: Policy;
  processor: string;
}

export async function getCircuit(cpu: Address, id: bigint): Promise<CircuitView> {
  const [isCpu, info, owner, netlist, processor] = await Promise.all([
    publicClient.readContract({ address: TAPEOUT.factory, abi: factoryAbi, functionName: 'isCPU', args: [cpu] }),
    publicClient.readContract({ address: cpu, abi: tapeAbi, functionName: 'circuitInfo', args: [id] }),
    publicClient.readContract({ address: cpu, abi: tapeAbi, functionName: 'ownerOf', args: [id] }),
    publicClient.readContract({ address: cpu, abi: tapeAbi, functionName: 'netlist', args: [id] }),
    publicClient.readContract({ address: cpu, abi: tapeAbi, functionName: 'name' }).catch(() => 'TapeOut processor'),
  ]);
  if (!isCpu) throw new Error('That address is not a TapeOut processor.');
  const [nIn, nOut, nState, gateCount] = info;
  let records: NetRecord[] = [];
  try {
    records = decodeNetlist(netlist);
  } catch {
    records = [];
  }
  return {
    cpu,
    id,
    nIn: Number(nIn),
    nOut: Number(nOut),
    nState: Number(nState),
    gateCount: Number(gateCount),
    owner,
    netlist,
    records,
    net: records.length ? netFromRefs(records) : null,
    policy: policyOf(cpu, id) ?? POLICY_NETLISTS.find((p) => p.netlist.toLowerCase() === netlist.toLowerCase()),
    processor,
  };
}

/** Ask a rule circuit once, on X Layer, exactly as a door would. */
export async function evalRule(cpu: Address, id: bigint, bits: number): Promise<{ admit: boolean; out: Hex; ms: number }> {
  const t0 = performance.now();
  const out = await publicClient.readContract({
    address: cpu,
    abi: tapeAbi,
    functionName: 'eval',
    args: [id, toHex(bits, { size: 1 })],
  });
  const ms = performance.now() - t0;
  const admit = out.length > 2 && (parseInt(out.slice(2, 4), 16) & 1) === 1;
  return { admit, out, ms };
}

/** Run all 256 rows on X Layer, 16 per call, and return the truth table the chain computes. */
export async function chainTable(cpu: Address, id: bigint, onRow?: (done: number, table: bigint) => void): Promise<bigint> {
  let table = 0n;
  for (let start = 0; start < 256; start += 16) {
    const rows = Array.from({ length: 16 }, (_, i) => start + i);
    const res = await publicClient.multicall({
      allowFailure: true,
      contracts: rows.map((x) => ({
        address: cpu,
        abi: tapeAbi,
        functionName: 'eval' as const,
        args: [id, toHex(x, { size: 1 })] as const,
      })),
    });
    res.forEach((r, i) => {
      if (r.status === 'success' && r.result.length > 2 && (parseInt(r.result.slice(2, 4), 16) & 1) === 1)
        table |= 1n << BigInt(rows[i]);
    });
    onRow?.(start + 16, table);
  }
  return table;
}

export async function tapeoutFee(cpu: Address = TAPEOUT.cpu0): Promise<bigint> {
  return publicClient.readContract({ address: cpu, abi: tapeAbi, functionName: 'TAPEOUT_FEE' });
}

export interface SiteStatus {
  circuit: bigint;
  name: string;
  url: string;
  /** The circuit's ERC-6551 container: it holds the site's files in TapeOut's SiteRegistry. */
  container: Address;
  opened: boolean;
  /** The gateway name is paid for (free on X Layer today, but it still has to be bound). */
  live: boolean;
  files: number;
  fallback: string;
  index?: { size: bigint; sha256: Hex; updatedAt: bigint };
}

let siteRead: Promise<SiteStatus | null> | null = null;

/** Is this app stored on X Layer and served by a DeWEB gateway? Read once per visit (the footer and Proof share it). */
export function siteStatus(): Promise<SiteStatus | null> {
  siteRead ??= readSite().catch((e) => {
    siteRead = null;
    throw e;
  });
  return siteRead;
}

async function readSite(): Promise<SiteStatus | null> {
  if (!DEWEB) return null;
  const container = await publicClient.readContract({
    address: TAPEOUT.opener,
    abi: openerAbi,
    functionName: 'accountOf',
    args: [TAPEOUT.cpu0, DEWEB.circuit],
  });
  // The gateway serves a site whose name or container is paid for (SPEC §3.4): either one will do.
  const [opened, nameLive, containerLive, files, fallback, index] = await Promise.all([
    publicClient.readContract({ address: TAPEOUT.opener, abi: openerAbi, functionName: 'isOpened', args: [TAPEOUT.cpu0, DEWEB.circuit] }),
    publicClient.readContract({ address: TAPEOUT.binding, abi: bindingAbi, functionName: 'isLive', args: [DEWEB.name, container] }).catch(() => false),
    publicClient.readContract({ address: TAPEOUT.binding, abi: bindingAbi, functionName: 'isContainerLive', args: [container] }).catch(() => false),
    publicClient.readContract({ address: TAPEOUT.registry, abi: siteRegistryAbi, functionName: 'pathCount', args: [container] }).catch(() => 0n),
    publicClient.readContract({ address: TAPEOUT.registry, abi: siteRegistryAbi, functionName: 'fallbackPath', args: [container] }).catch(() => ''),
    publicClient
      .readContract({ address: TAPEOUT.registry, abi: siteRegistryAbi, functionName: 'fileInfo', args: [container, 'index.html'] })
      .then(([size, , sha256, updatedAt]) => (size > 0n ? { size, sha256, updatedAt } : undefined))
      .catch(() => undefined),
  ]);
  return { circuit: DEWEB.circuit, name: DEWEB.name, url: DEWEB.url, container, opened, live: nameLive || containerLive, files: Number(files), fallback, index };
}

/** Newest circuit id on a processor. On X Layer `nextId()` returns the newest id itself. */
export async function newestCircuit(cpu: Address = TAPEOUT.cpu0): Promise<bigint> {
  return publicClient.readContract({ address: cpu, abi: tapeAbi, functionName: 'nextId' });
}

// ── Numbers for the front page ──

export interface Stats {
  events: number;
  passes: number;
  attended: number;
  /** Doors across every event: each one names a TapeOut circuit. */
  doors: number;
  circuits: number;
  feeBps: number;
}

export async function getStats(): Promise<Stats> {
  const x = xealAddress();
  const [events, passes, fee, newest] = await Promise.all([
    eventCount(),
    publicClient.readContract({ address: x, abi: xealAbi, functionName: 'passCount' }),
    publicClient.readContract({ address: x, abi: xealAbi, functionName: 'protocolFeeBps' }),
    newestCircuit(),
  ]);
  const ids = Array.from({ length: Number(events > 200n ? 200n : events) }, (_, i) => BigInt(i + 1));
  const infos = await Promise.all(ids.map(readEventInfo));
  return {
    events: Number(events),
    passes: Number(passes),
    attended: infos.reduce((s, e) => s + Number(e.attended), 0),
    doors: infos.reduce((s, e) => s + Number(e.gateCount), 0),
    circuits: Number(newest),
    feeBps: Number(fee),
  };
}

/** The newest `n` passes of an event, newest first, with their state. */
export async function recentPasses(eventId: bigint, n = 8): Promise<{ id: bigint; info: PassInfo }[]> {
  const x = xealAddress();
  const [, total] = await publicClient.readContract({ address: x, abi: xealAbi, functionName: 'passesOfEvent', args: [eventId, 0n, 0n] });
  const offset = total > BigInt(n) ? total - BigInt(n) : 0n;
  const [ids] = await publicClient.readContract({ address: x, abi: xealAbi, functionName: 'passesOfEvent', args: [eventId, offset, BigInt(n)] });
  const infos = await Promise.all(ids.map(readPass));
  return ids.map((id, i) => ({ id, info: infos[i] })).reverse();
}

export interface Refundable {
  id: bigint;
  paid: bigint;
}

/** The paid passes of a cancelled event that still hold their money: 500 passes per read, folded by Multicall3. */
export async function refundablePasses(eventId: bigint): Promise<Refundable[]> {
  const x = xealAddress();
  const [, total] = await publicClient.readContract({ address: x, abi: xealAbi, functionName: 'passesOfEvent', args: [eventId, 0n, 0n] });
  const found: Refundable[] = [];
  for (let offset = 0n; offset < total; offset += 500n) {
    const [ids] = await publicClient.readContract({ address: x, abi: xealAbi, functionName: 'passesOfEvent', args: [eventId, offset, 500n] });
    const infos = await Promise.all(ids.map(readPass));
    ids.forEach((id, i) => {
      if (infos[i].paid > 0n) found.push({ id, paid: infos[i].paid });
    });
  }
  return found;
}

/** The event a pass belongs to (0 if the pass does not exist). */
export async function readPassEvent(passId: bigint): Promise<bigint> {
  return (await readPass(passId)).eventId;
}

export async function protocolFeeBps(): Promise<number> {
  return Number(await publicClient.readContract({ address: xealAddress(), abi: xealAbi, functionName: 'protocolFeeBps' }));
}
