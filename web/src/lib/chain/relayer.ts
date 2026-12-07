// The gasless helper for the Judges' Door: it holds a little OKB and acts as that event's organizer,
// so it can hand out passes and scan them. Everything it does is an ordinary Xeal transaction.
import type { Address, Hex } from 'viem';
import { HAS_RELAYER, RELAYER_URL } from './config.ts';
import type { Presentation } from './door.ts';

export const hasRelayer = () => HAS_RELAYER;

export interface RelayDecision {
  bits: number;
  admitted: boolean;
  usedUp: boolean;
  uses: number;
}

export interface RelayInfo {
  relayer: Address;
  /** The Xeal contract the helper serves: it must be the one this app reads. */
  xeal: Address;
  eventId: string;
  balance: string;
  ok: boolean;
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${RELAYER_URL}/api/relay`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body, (_, v) => (typeof v === 'bigint' ? v.toString() : v)),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error || `The relayer answered ${res.status}.`);
  return json;
}

export const relay = {
  info: () => call<RelayInfo>({ action: 'info' }),
  /** A free pass of the Judges' Door for `holder` (tier 0 general, 1 VIP). */
  pass: (holder: Address, tier: 0 | 1) => call<{ hash: Hex; passId: string; block: string }>({ action: 'pass', holder, tier }),
  /** Scan `passId` at `gate` as the event's staff. Sends a transaction only if the circuit admits. */
  checkIn: (passId: bigint, gate: number, presentation: Presentation) =>
    call<{ decision: RelayDecision; hash?: Hex; block?: string; gasUsed?: string }>({ action: 'checkin', passId, gate, presentation }),
};
