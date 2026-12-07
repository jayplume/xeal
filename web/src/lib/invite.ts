// Invite links: an organizer signs an Invite off-chain (no gas); whoever opens the link claims one pass.
import type { Address, Hex } from 'viem';
import { doorDomain, doorTypes } from './chain/door.ts';
import type { AnyWallet } from './chain/wallet.tsx';
import { ZERO } from './format.ts';

export interface Invite {
  eventId: bigint;
  to: Address;
  nonce: bigint;
  tier: number;
  price: bigint;
  deadline: bigint;
}

export async function signInvite(wallet: AnyWallet, inv: Invite): Promise<Hex> {
  return wallet.signTypedData({
    account: wallet.account,
    domain: doorDomain(),
    types: { Invite: doorTypes.Invite },
    primaryType: 'Invite',
    message: inv,
  });
}

export function randomNonce(): bigint {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return BigInt(`0x${[...b].map((x) => x.toString(16).padStart(2, '0')).join('')}`);
}

const b64url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

export function encodeInvite(inv: Invite, sig: Hex): string {
  return b64url(
    JSON.stringify({
      e: inv.eventId.toString(),
      t: inv.to === ZERO ? '' : inv.to,
      n: inv.nonce.toString(36),
      v: inv.tier,
      p: inv.price.toString(),
      d: inv.deadline.toString(),
      s: sig,
    }),
  );
}

export function decodeInvite(text: string): { inv: Invite; sig: Hex } | null {
  try {
    const j = JSON.parse(unb64url(text)) as { e: string; t: string; n: string; v: number; p: string; d: string; s: Hex };
    const nonce = [...j.n].reduce((acc, c) => acc * 36n + BigInt(parseInt(c, 36)), 0n);
    return {
      inv: {
        eventId: BigInt(j.e),
        to: (j.t || ZERO) as Address,
        nonce,
        tier: Number(j.v),
        price: BigInt(j.p),
        deadline: BigInt(j.d),
      },
      sig: j.s,
    };
  } catch {
    return null;
  }
}

export function inviteUrl(inv: Invite, sig: Hex): string {
  const base = `${location.origin}${location.pathname}`;
  return `${base}#/event/${inv.eventId}?invite=${encodeInvite(inv, sig)}`;
}
