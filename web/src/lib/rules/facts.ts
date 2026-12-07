// The eight facts a Xeal door measures, in the order the contract packs them (bit i = TapeOut input i).
// Mirrors BIT_* in contracts/src/XealTypes.sol.

export type FactKey = 'valid' | 'open' | 'fresh' | 'holder' | 'staff' | 'original' | 'vip' | 'returning';

export interface Fact {
  key: FactKey;
  bit: number;
  /** Short name used in rules and on the seal. */
  label: string;
  /** The question the door asks. */
  question: string;
  /** What makes it true, in plain words. */
  detail: string;
  /** Measured at the moment of the scan (true) or a property of the pass itself (false). */
  atScan: boolean;
}

export const FACTS: readonly Fact[] = [
  {
    key: 'valid',
    bit: 0,
    label: 'Valid',
    question: 'Is the pass still good?',
    detail: 'Not revoked or refunded, and the event is not cancelled.',
    atScan: false,
  },
  {
    key: 'open',
    bit: 1,
    label: 'Open',
    question: 'Is this door open right now?',
    detail: "The time is inside this door's window.",
    atScan: true,
  },
  {
    key: 'fresh',
    bit: 2,
    label: 'Live code',
    question: 'Is the code live?',
    detail: 'The QR was signed seconds ago and never used before. A screenshot fails.',
    atScan: true,
  },
  {
    key: 'holder',
    bit: 3,
    label: "Holder's phone",
    question: "Is it the holder's phone?",
    detail: 'The code comes from the holder, or from a phone the holder approved.',
    atScan: true,
  },
  {
    key: 'staff',
    bit: 4,
    label: 'Staff scan',
    question: 'Is staff scanning?',
    detail: 'The scan is signed by the organizer or by event staff.',
    atScan: true,
  },
  {
    key: 'original',
    bit: 5,
    label: 'Never resold',
    question: 'Has it never been resold?',
    detail: 'The pass never changed hands since it was issued.',
    atScan: false,
  },
  {
    key: 'vip',
    bit: 6,
    label: 'VIP',
    question: 'Is it a VIP pass?',
    detail: 'The pass tier is above general admission.',
    atScan: false,
  },
  {
    key: 'returning',
    bit: 7,
    label: 'Been in',
    question: 'Has it been through this door?',
    detail: 'The pass already went through this door before.',
    atScan: false,
  },
];

export const FACT_BY_KEY: Record<FactKey, Fact> = Object.fromEntries(FACTS.map((f) => [f.key, f])) as Record<
  FactKey,
  Fact
>;

/** Names accepted in rule text, including a few natural aliases. */
export const FACT_ALIASES: Record<string, FactKey> = {
  valid: 'valid',
  open: 'open',
  fresh: 'fresh',
  live: 'fresh',
  holder: 'holder',
  owner: 'holder',
  staff: 'staff',
  original: 'original',
  unsold: 'original',
  vip: 'vip',
  returning: 'returning',
  inside: 'returning',
  entered: 'returning',
};

export function bitsToFacts(bits: number): Record<FactKey, boolean> {
  return Object.fromEntries(FACTS.map((f) => [f.key, ((bits >> f.bit) & 1) === 1])) as Record<FactKey, boolean>;
}

export function factsToBits(facts: Partial<Record<FactKey, boolean>>): number {
  let bits = 0;
  for (const f of FACTS) if (facts[f.key]) bits |= 1 << f.bit;
  return bits;
}
