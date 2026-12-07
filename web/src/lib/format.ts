import { formatUnits, getAddress, isAddress, type Address } from 'viem';

export const ZERO: Address = '0x0000000000000000000000000000000000000000';

/**
 * An address typed or pasted by a person. All lower case or all upper case (as QR codes carry it) is taken
 * as is; mixed case must carry a valid checksum, which is how a mistyped character gets caught.
 */
export function toAddress(input: string): Address | null {
  const s = input.trim();
  if (!/^0[xX][0-9a-fA-F]{40}$/.test(s)) return null;
  const body = s.slice(2);
  if (body === body.toLowerCase() || body === body.toUpperCase()) return getAddress(`0x${body.toLowerCase()}`);
  return isAddress(`0x${body}`) ? getAddress(`0x${body}`) : null;
}

/** Split a list of addresses on spaces, commas and new lines. */
export function parseAddresses(input: string): { ok: Address[]; bad: string[] } {
  const ok: Address[] = [];
  const bad: string[] = [];
  for (const part of input.split(/[\s,;]+/).filter(Boolean)) {
    const a = toAddress(part);
    if (a) ok.push(a);
    else bad.push(part);
  }
  return { ok, bad };
}
/** `Xeal.NOT_FOR_SALE`: a tier with this price cannot be bought. */
export const NOT_FOR_SALE = (1n << 96n) - 1n;

export interface Currency {
  address: Address;
  symbol: string;
  decimals: number;
  name: string;
}

/** What an event can be priced in on X Layer. Stablecoins have 6 decimals there. */
export const CURRENCIES: readonly Currency[] = [
  { address: ZERO, symbol: 'OKB', decimals: 18, name: 'OKB, X Layer gas token' },
  { address: '0x779Ded0c9e1022225f8E0630b35a9b54bE713736', symbol: 'USD₮0', decimals: 6, name: 'USD₮0' },
  { address: '0x74b7F16337b8972027F6196A17a631aC6dE26d22', symbol: 'USDC', decimals: 6, name: 'USDC' },
];

export function currencyOf(address: string): Currency {
  const a = address.toLowerCase();
  return (
    CURRENCIES.find((c) => c.address.toLowerCase() === a) ?? { address: address as Address, symbol: 'tokens', decimals: 18, name: address }
  );
}

/** 1234.5 -> "1,234.5"; keeps at most `max` decimals and drops trailing zeros. */
export function trimDecimals(s: string, max = 4): string {
  const [i, f = ''] = s.split('.');
  const frac = f.slice(0, max).replace(/0+$/, '');
  const int = Number(i).toLocaleString('en-US');
  return frac ? `${int}.${frac}` : int;
}

export function formatAmount(v: bigint, currency: string, max = 4): string {
  if (v === NOT_FOR_SALE) return 'Not for sale';
  if (v === 0n) return 'Free';
  const c = currencyOf(currency);
  return `${trimDecimals(formatUnits(v, c.decimals), max)} ${c.symbol}`;
}

/** A balance, not a price: zero reads "0 OKB", never "Free". */
export function formatSum(v: bigint, currency: string, max = 4): string {
  const c = currencyOf(currency);
  return `${trimDecimals(formatUnits(v, c.decimals), max)} ${c.symbol}`;
}

export function formatOKB(wei: bigint, max = 5): string {
  return `${trimDecimals(formatUnits(wei, 18), max)} OKB`;
}

export const fmtInt = (n: number | bigint) => new Intl.NumberFormat('en-US').format(n);

export const short = (a?: string | null, n = 4) => (a ? `${a.slice(0, 2 + n)}…${a.slice(-n)}` : '');

export function formatDate(ts: number | bigint, tz?: string): string {
  const d = new Date(Number(ts) * 1000);
  try {
    return new Intl.DateTimeFormat('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: tz && tz !== 'UTC' ? tz : 'UTC',
      timeZoneName: 'short',
    }).format(d);
  } catch {
    return d.toUTCString();
  }
}

export function formatDay(ts: number | bigint, tz?: string): string {
  const d = new Date(Number(ts) * 1000);
  try {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: tz || 'UTC' }).format(d);
  } catch {
    return d.toDateString();
  }
}

const RTF = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** "in 3 days", "5 minutes ago". */
export function relative(ts: number | bigint, now = Date.now() / 1000): string {
  const diff = Number(ts) - now;
  const abs = Math.abs(diff);
  if (abs < 45) return diff >= 0 ? 'in a few seconds' : 'just now';
  if (abs < 3600) return RTF.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return RTF.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 45) return RTF.format(Math.round(diff / 86400), 'day');
  return RTF.format(Math.round(diff / (86400 * 30)), 'month');
}

/** 25200 -> "7 hours". */
export function duration(sec: number | bigint): string {
  const s = Number(sec);
  if (s < 90) return `${s} seconds`;
  if (s < 5400) return `${Math.round(s / 60)} minutes`;
  if (s < 86400 * 2) return `${Math.round(s / 3600)} hours`;
  return `${Math.round(s / 86400)} days`;
}

export function plural(n: number | bigint, one: string, many = `${one}s`): string {
  return `${fmtInt(n)} ${Number(n) === 1 ? one : many}`;
}
