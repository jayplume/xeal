// A door phone's own key. The organizer adds its address as staff and sends it a little OKB; from then
// on the phone records every admitted entry itself, with no wallet popup per guest. The key can only
// check passes in: it holds no passes and moves no ticket money, and the organizer can remove it any time.
import { createWalletClient, fallback, http, nonceManager, type Address, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { publicClient } from './client.ts';
import { RPC_URLS, xlayer } from './config.ts';
import type { AnyWallet } from './wallet.tsx';

const KEY = 'xeal.scanner';

/** Gas one check-in may use, rounded up from the live circuits (measured on a fork: 344,752 at a Box office door, 503,107 at One entry). */
export const CHECKIN_GAS = 700_000n;
/** What the scanner page suggests sending: at least 140 entries at X Layer's usual gas price (0.02 gwei), and about 290 at a Box office door. */
export const SCANNER_TOP_UP = '0.002';

const valid = (pk: string | null): pk is Hex => !!pk && /^0x[0-9a-fA-F]{64}$/.test(pk);

function read(): Hex | null {
  try {
    const pk = localStorage.getItem(KEY);
    return valid(pk) ? pk : null;
  } catch {
    return null;
  }
}

export function scannerAddress(): Address | null {
  const pk = read();
  return pk ? privateKeyToAccount(pk).address : null;
}

export function createScannerKey(): Address {
  let pk = read();
  if (!pk) {
    pk = generatePrivateKey();
    localStorage.setItem(KEY, pk);
  }
  return privateKeyToAccount(pk).address;
}

/**
 * The key as a wallet that signs in the page: no popup, no extension. Its nonces are counted locally,
 * so two guests scanned within the same second both get recorded.
 */
export function scannerWallet(): AnyWallet | null {
  const pk = read();
  if (!pk) return null;
  return createWalletClient({
    account: privateKeyToAccount(pk, { nonceManager }),
    chain: xlayer,
    transport: fallback(RPC_URLS.map((url) => http(url, { timeout: 20_000 }))),
  }) as unknown as AnyWallet;
}

/**
 * Send everything the key holds, less the gas of this one transfer, to `to`. The gas is measured, not
 * assumed: a smart-account wallet (EIP-7702, as many X Layer wallets are) runs code when it receives OKB,
 * so a bare 21,000 would revert. X Layer charges no L1 fee; only unused gas is left behind as dust.
 */
export async function returnLeftover(to: Address, balance: bigint, gasPrice: bigint): Promise<Hex | null> {
  const w = scannerWallet();
  if (!w) return null;
  const measured = await publicClient.estimateGas({ account: w.account.address, to, value: 1n });
  const gas = (measured * 12n) / 10n;
  const value = balance - gas * gasPrice;
  if (value <= 0n) return null;
  return w.sendTransaction({ to, value, gas, gasPrice, type: 'legacy' });
}
