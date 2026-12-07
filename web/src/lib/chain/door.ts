// The door protocol, client side: device keys, live codes, delegations and the QR format.
import type { Address, Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { chainNow } from '../clock.ts';
import { ZERO } from '../format.ts';
import { deployment, xlayer } from './config.ts';
import type { AnyWallet } from './wallet.tsx';

export interface Presentation {
  device: Address;
  validUntil: bigint;
  delegation: Hex;
  ts: bigint;
  code: Hex;
}

/** No code at all: what a box-office desk submits when it admits a pass by its number. */
export const NO_CODE: Presentation = { device: ZERO, validUntil: 0n, delegation: '0x', ts: 0n, code: '0x' };

export const CODE_TTL = 90;
export const CODE_ROTATE = 12;

export const doorTypes = {
  Code: [
    { name: 'passId', type: 'uint256' },
    { name: 'ts', type: 'uint64' },
  ],
  Delegate: [
    { name: 'passId', type: 'uint256' },
    { name: 'device', type: 'address' },
    { name: 'validUntil', type: 'uint64' },
  ],
  Scan: [
    { name: 'passId', type: 'uint256' },
    { name: 'gate', type: 'uint8' },
    { name: 'device', type: 'address' },
    { name: 'ts', type: 'uint64' },
    { name: 'deadline', type: 'uint64' },
  ],
  Invite: [
    { name: 'eventId', type: 'uint256' },
    { name: 'to', type: 'address' },
    { name: 'nonce', type: 'uint256' },
    { name: 'tier', type: 'uint8' },
    { name: 'price', type: 'uint96' },
    { name: 'deadline', type: 'uint64' },
  ],
} as const;

export function doorDomain() {
  if (!deployment) throw new Error('Xeal is not deployed on this network yet.');
  return { name: 'Xeal', version: '1', chainId: xlayer.id, verifyingContract: deployment.xeal } as const;
}

// ── This browser's key ──
// Passes taken here without a wallet are held by this key, and wallet-held passes delegate to it,
// so the live code can be signed every few seconds without a wallet popup.
const DEVICE = 'xeal.device';

export function deviceAccount(): PrivateKeyAccount {
  let pk = localStorage.getItem(DEVICE) as Hex | null;
  if (!pk || !/^0x[0-9a-fA-F]{64}$/.test(pk)) {
    pk = generatePrivateKey();
    localStorage.setItem(DEVICE, pk);
  }
  return privateKeyToAccount(pk);
}

export function deviceAddress(): Address | null {
  const pk = localStorage.getItem(DEVICE) as Hex | null;
  return pk && /^0x[0-9a-fA-F]{64}$/.test(pk) ? privateKeyToAccount(pk).address : null;
}

export function signCode(dev: PrivateKeyAccount, passId: bigint, ts: bigint): Promise<Hex> {
  return dev.signTypedData({ domain: doorDomain(), types: { Code: doorTypes.Code }, primaryType: 'Code', message: { passId, ts } });
}

// ── Delegations: "this phone may show my pass until …" ──
export interface Delegation {
  device: Address;
  validUntil: number;
  sig: Hex;
}

const delegationKey = (passId: bigint) => `xeal.delegation.${deployment?.xeal ?? 'none'}.${passId}`;

export function savedDelegation(passId: bigint): Delegation | null {
  try {
    const d = JSON.parse(localStorage.getItem(delegationKey(passId)) ?? 'null') as Delegation | null;
    if (!d || d.device !== deviceAddress() || d.validUntil < chainNow() + 60) return null;
    return d;
  } catch {
    return null;
  }
}

export async function delegate(wallet: AnyWallet, passId: bigint, validUntil: number): Promise<Delegation> {
  const device = deviceAccount().address;
  const sig = await wallet.signTypedData({
    account: wallet.account,
    domain: doorDomain(),
    types: { Delegate: doorTypes.Delegate },
    primaryType: 'Delegate',
    message: { passId, device, validUntil: BigInt(validUntil) },
  });
  const d = { device, validUntil, sig };
  localStorage.setItem(delegationKey(passId), JSON.stringify(d));
  return d;
}

/** A live code for `passId`, signed now by this browser's key. Needs a delegation unless the key is the holder. */
export async function present(passId: bigint, holder: Address, ts = BigInt(chainNow())): Promise<Presentation> {
  const dev = deviceAccount();
  const code = await signCode(dev, passId, ts);
  if (dev.address.toLowerCase() === holder.toLowerCase()) return { device: dev.address, validUntil: 0n, delegation: '0x', ts, code };
  const d = savedDelegation(passId);
  if (!d) throw new Error('This browser is not approved to show this pass yet.');
  return { device: dev.address, validUntil: BigInt(d.validUntil), delegation: d.sig, ts, code };
}

// ── QR format ──
// XEAL1:<passId>:<ts>:<device>:<validUntil>:<code>[:<delegation>], upper case so the QR can use
// alphanumeric mode (about 40% denser than bytes).
const strip = (h: string) => h.replace(/^0x/i, '');

export function encodeDoorCode(passId: bigint, p: Presentation): string {
  const parts = ['XEAL1', passId.toString(), p.ts.toString(), strip(p.device), p.validUntil.toString(), strip(p.code)];
  if (p.delegation && p.delegation !== '0x') parts.push(strip(p.delegation));
  return parts.join(':').toUpperCase();
}

export function decodeDoorCode(text: string): { passId: bigint; p: Presentation } | null {
  const parts = text.trim().split(':');
  if (parts[0]?.toUpperCase() !== 'XEAL1' || parts.length < 6 || parts.length > 7) return null;
  const [, id, ts, device, validUntil, code, delegation] = parts;
  const isHex = (s: string, len?: number) => /^[0-9a-fA-F]+$/.test(s) && (!len || s.length === len);
  if (!/^\d+$/.test(id) || !/^\d+$/.test(ts) || !/^\d+$/.test(validUntil)) return null;
  if (!isHex(device, 40) || !isHex(code) || (delegation !== undefined && !isHex(delegation))) return null;
  return {
    passId: BigInt(id),
    p: {
      device: `0x${device.toLowerCase()}` as Address,
      ts: BigInt(ts),
      validUntil: BigInt(validUntil),
      code: `0x${code.toLowerCase()}`,
      delegation: delegation ? `0x${delegation.toLowerCase()}` : '0x',
    },
  };
}

/** A pass number typed at the box office: "1234" or "#1234". */
export function parsePassNumber(text: string): bigint | null {
  const m = /^#?\s*(\d{1,12})$/.exec(text.trim());
  return m ? BigInt(m[1]) : null;
}
