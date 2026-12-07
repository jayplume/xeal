import { publicClient } from './chain/client.ts';

// Door codes are stamped with X Layer time, not the phone's clock, so a phone that is a minute off
// still makes codes the contract accepts. The offset is measured from the latest block.
let offset = 0;
let synced = 0;

export function chainNow(): number {
  return Math.floor(Date.now() / 1000 + offset);
}

export async function syncClock(force = false): Promise<number> {
  if (!force && Date.now() - synced < 60_000) return offset;
  const t0 = Date.now();
  const block = await publicClient.getBlock({ blockTag: 'latest' });
  const rtt = (Date.now() - t0) / 1000;
  offset = Number(block.timestamp) - (t0 / 1000 + rtt / 2);
  // A block is stamped when it is sealed: allow for the second it took.
  if (Math.abs(offset) < 2) offset = 0;
  synced = Date.now();
  return offset;
}
