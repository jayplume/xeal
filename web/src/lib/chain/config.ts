import { defineChain, type Address } from 'viem';
import { DEPLOYMENTS } from './deployments.gen.ts';

/** X Layer mainnet. OKB pays gas; blocks every second. */
export const xlayer = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: {
    default: { http: ['https://rpc.xlayer.tech', 'https://xlayerrpc.okx.com'] },
  },
  blockExplorers: {
    default: { name: 'OKX Explorer', url: 'https://web3.okx.com/explorer/xlayer' },
  },
  contracts: {
    multicall3: { address: '0xcA11bde05977b3631167028862bE2a173976CA11' },
  },
});

/** TapeOut on X Layer (checked on chain, Dec 2026). */
export const TAPEOUT = {
  factory: '0x1f09DAeFA827f02CBb40967cc91b259763760761' as Address,
  opener: '0x536adD8F30f03b69f6fbF29d425A816A0dC50106' as Address,
  registry: '0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6' as Address,
  binding: '0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9' as Address,
  cpu0: '0x839bdD6fa7A66416A609A735e11DE5411B98574e' as Address,
  nandCell: 105n,
  /** Gateway host of a DeWEB site: `<id>-2-<cpuIndex>.tapekit.org`. */
  gateway: 'tapekit.org',
  area: 2,
} as const;

type DeploymentName = keyof typeof DEPLOYMENTS;

export interface Deployment {
  name: string;
  chainId: number;
  block: number;
  xeal: Address;
  passes: Address;
  renderer: Address;
  owner: Address;
  cpu: Address;
  rules: Record<string, number>;
  events?: { launch?: number; builders?: number; judges?: number };
}

function pick(): Deployment | null {
  const wanted = (import.meta.env.VITE_DEPLOYMENT as string | undefined) ?? 'xlayer';
  const all = DEPLOYMENTS as unknown as Record<string, Omit<Deployment, 'name'>>;
  // Only a dev server may fall back to whatever was deployed (the fork rehearsal). A production build
  // without the mainnet addresses must say "not deployed" rather than point at a fork's contracts.
  const name = (wanted in all ? wanted : import.meta.env.DEV ? Object.keys(all)[0] : undefined) as DeploymentName | undefined;
  if (!name) return null;
  return { name, ...all[name] } as Deployment;
}

export const deployment = pick();

/**
 * Where this copy of the app is served from. "deweb" is the copy stored on X Layer itself and served by a
 * TapeOut DeWEB gateway: it talks only to X Layer's own nodes, so the gateway can show it as 100% on-chain.
 */
export const ONCHAIN_COPY = import.meta.env.VITE_HOSTING === 'deweb';

const url = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\/$/, '') : '');

/** The web copy (gasless helper included) and the source code. Empty when not published yet. */
export const APP_URL = url(import.meta.env.VITE_APP_URL);
export const REPO_URL = url(import.meta.env.VITE_REPO_URL);

/**
 * The app's own files are stored on X Layer in the container of the One-entry rule circuit: the circuit
 * that guards the Judges' Door's front door also serves the site. A gateway names it `<id>.2.0.tape`
 * (circuit id, X Layer's area code 2, processor 0) and serves it at `https://<id>-2-0.tapekit.org/`.
 */
export const SITE_RULE = 'one-entry';
const siteCircuit = deployment?.rules[SITE_RULE];
export const DEWEB = siteCircuit
  ? {
      circuit: BigInt(siteCircuit),
      name: `${siteCircuit}.${TAPEOUT.area}.0.tape`,
      url: url(import.meta.env.VITE_DEWEB_URL) || `https://${siteCircuit}-${TAPEOUT.area}-0.${TAPEOUT.gateway}`,
    }
  : null;

/** X Layer nodes a DeWEB site may call without counting as off-chain (the gateway's own list). */
export const SITE_NODES = ['https://rpc.xlayer.tech', 'https://xlayerrpc.okx.com'];

/** RPC endpoints, most trusted first. VITE_RPC_URL (comma-separated) points the app at a fork or other nodes. */
const listed = url(import.meta.env.VITE_RPC_URL)
  .split(',')
  .map((u) => u.trim())
  .filter(Boolean);
export const RPC_URLS: string[] = listed.length ? listed : ONCHAIN_COPY ? SITE_NODES : [...SITE_NODES, 'https://xlayer.drpc.org'];

/**
 * The gasless helper. "same-origin" = served next to the app (Vercel, /api/relay); a URL = elsewhere; empty = none.
 * A production web build with nothing set uses "same-origin". The on-chain copy never calls it: the helper is
 * a server, and the point of that copy is that there is none.
 */
const relayEnv =
  import.meta.env.VITE_RELAYER_URL === undefined && import.meta.env.PROD ? 'same-origin' : url(import.meta.env.VITE_RELAYER_URL);
export const RELAYER_URL: string = relayEnv === 'same-origin' ? '' : relayEnv;
export const HAS_RELAYER = !ONCHAIN_COPY && relayEnv.length > 0;

export const EXPLORER = xlayer.blockExplorers.default.url;
export const explorerTx = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const explorerAddress = (a: string) => `${EXPLORER}/address/${a}`;
export const explorerBlock = (n: bigint | number) => `${EXPLORER}/block/${n}`;
