import { createPublicClient, fallback, http } from 'viem';
import { RPC_URLS, xlayer } from './config.ts';

/**
 * One client for every read. Calls made in the same tick are folded into a single Multicall3
 * eth_call, so a page that needs fifty values costs one round trip to X Layer.
 */
export const publicClient = createPublicClient({
  chain: xlayer,
  transport: fallback(
    RPC_URLS.map((url) => http(url, { batch: { batchSize: 10, wait: 8 }, timeout: 20_000, retryCount: 1 })),
    { rank: false, retryCount: 1 },
  ),
  batch: { multicall: { batchSize: 4096, wait: 12 } },
  pollingInterval: 2_000,
});
