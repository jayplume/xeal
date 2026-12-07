// Publish the copy of Xeal that lives on X Layer, through TapeOut DeWEB.
//
//   npm run build:deweb                     build it (dist-deweb/) and run the preflight
//   node scripts/deweb.ts                   plan only: what would be sent and what it costs. Sends nothing.
//   node scripts/deweb.ts --yes             publish to X Layer mainnet
//   node scripts/deweb.ts --rpc http://127.0.0.1:8545 --deployment local --yes
//                                           rehearse on an anvil fork of X Layer (fork money only)
//
// Where it goes: the container (an ERC-6551 account) of the circuit that runs the One-entry rule, which
// guards the Judges' Door's front door. The gateway names the site <circuit>.2.0.tape and serves it at
// https://<circuit>-2-0.tapekit.org/.
//
// What it does, skipping whatever is already done:
//   1. checks that the deployer key owns the circuit
//   2. opens the circuit's container (TapeOut's opener charges its FEE once: 0.08 OKB in Dec 2026)
//   3. uploads every file whose SHA-256 differs from the one on chain: assets first and index.html last,
//      so the live site never points at a file that is not there yet; then removes files the build
//      no longer has
//   4. makes index.html the page for any other path
//   5. binds the name <circuit>.2.0.tape (DomainBinding charges monthlyFee per month: 0 on X Layer today)
//   6. reads every byte back from chain and compares it with the build
//
// The key is DEPLOYER_PRIVATE_KEY from contracts/.env. It is never printed.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  formatEther,
  http,
  toHex,
  type Address,
  type Hash,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { bindingAbi, openerAbi, siteRegistryAbi, tapeAbi } from '../src/lib/chain/abi.ts';
import { scanDir } from './preflight-deweb.mjs';

const TAPEOUT = {
  opener: '0x536adD8F30f03b69f6fbF29d425A816A0dC50106' as Address,
  registry: '0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6' as Address,
  binding: '0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9' as Address,
  cpu0: '0x839bdD6fa7A66416A609A735e11DE5411B98574e' as Address,
  area: 2,
  gateway: 'tapekit.org',
};
/** The gateway reads big files in 96 KB ranges; reading back the same way stays inside any node's limits. */
const READ_RANGE = 96 * 1024;
/** Measured on an X Layer fork (Dec 2026): 1.1 MB in 67 transactions took 254M gas, 230 gas a byte all in.
 *  Used only to price the plan before anything is sent; the real figures are printed as it goes. */
const GAS_PER_BYTE = 235;
const GAS_PER_TX = 150_000;

const { values: args } = parseArgs({
  options: {
    dir: { type: 'string', default: 'dist-deweb' },
    rpc: { type: 'string', default: 'https://rpc.xlayer.tech' },
    deployment: { type: 'string', default: 'xlayer' },
    rule: { type: 'string', default: 'one-entry' },
    circuit: { type: 'string' },
    months: { type: 'string', default: '12' },
    keep: { type: 'boolean', default: false },
    yes: { type: 'boolean', default: false },
  },
});

const rpc = args.rpc!;
const rehearsal = /127\.0\.0\.1|localhost/.test(rpc);
const months = BigInt(args.months!);

function fail(msg: string): never {
  console.error(`\n${msg}`);
  process.exit(1);
}

// ── The key, the circuit, the build ──
const envText = readFileSync(new URL('../../contracts/.env', import.meta.url), 'utf8');
const env = Object.fromEntries(
  envText
    .split('\n')
    .map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l.trim()))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => [m[1], m[2].trim()]),
);
const key = env.DEPLOYER_PRIVATE_KEY as Hex | undefined;
if (!key) fail('contracts/.env has no DEPLOYER_PRIVATE_KEY.');
const account = privateKeyToAccount(key);

let circuit: bigint;
if (args.circuit) circuit = BigInt(args.circuit);
else {
  const file = new URL(`../../contracts/deployments/${args.deployment}.json`, import.meta.url);
  let dep: { rules?: Record<string, number> };
  try {
    dep = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    fail(`No contracts/deployments/${args.deployment}.json yet. Deploy the contracts first, or pass --circuit <id>.`);
  }
  const id = dep.rules?.[args.rule!];
  if (!id) fail(`deployments/${args.deployment}.json has no "${args.rule}" rule.`);
  circuit = BigInt(id);
}
const name = `${circuit}.${TAPEOUT.area}.0.tape`;
const siteUrl = `https://${circuit}-${TAPEOUT.area}-0.${TAPEOUT.gateway}/`;

const { files, problems } = scanDir(args.dir!);
if (problems.length) fail(`The build is not ready for DeWEB:\n${problems.map((p) => `  - ${p}`).join('\n')}\nRun npm run build:deweb.`);
// Assets first, index.html last: the old index keeps pointing at old assets until the new one lands.
files.sort((a, b) => Number(a.path === 'index.html') - Number(b.path === 'index.html') || a.path.localeCompare(b.path));

// ── Chain ──
const chain = defineChain({
  id: 196,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: [rpc] } },
});
const pub = createPublicClient({ chain, transport: http(rpc, { timeout: 60_000, retryCount: 3 }), pollingInterval: 1_000 });
const wallet = createWalletClient({ account, chain, transport: http(rpc, { timeout: 60_000, retryCount: 3 }) });

const chainId = await pub.getChainId();
if (chainId !== 196) fail(`${rpc} is chain ${chainId}, not X Layer (196).`);

const [owner, container, opened, openFee, chunkMax, monthlyFee, balance, gasPrice] = await Promise.all([
  pub.readContract({ address: TAPEOUT.cpu0, abi: tapeAbi, functionName: 'ownerOf', args: [circuit] }),
  pub.readContract({ address: TAPEOUT.opener, abi: openerAbi, functionName: 'accountOf', args: [TAPEOUT.cpu0, circuit] }),
  pub.readContract({ address: TAPEOUT.opener, abi: openerAbi, functionName: 'isOpened', args: [TAPEOUT.cpu0, circuit] }),
  pub.readContract({ address: TAPEOUT.opener, abi: openerAbi, functionName: 'FEE' }),
  pub.readContract({ address: TAPEOUT.registry, abi: siteRegistryAbi, functionName: 'CHUNK_MAX' }),
  pub.readContract({ address: TAPEOUT.binding, abi: bindingAbi, functionName: 'monthlyFee' }),
  pub.getBalance({ address: account.address }),
  pub.getGasPrice(),
]);
if (owner.toLowerCase() !== account.address.toLowerCase())
  fail(`Circuit ${circuit} on processor 0 belongs to ${owner}, not to the deployer ${account.address}.`);
const CHUNK = Math.min(Number(chunkMax), 24_000);

const [nameLive, containerLive, fallback, onChainPaths] = await Promise.all([
  pub.readContract({ address: TAPEOUT.binding, abi: bindingAbi, functionName: 'isLive', args: [name, container] }).catch(() => false),
  pub.readContract({ address: TAPEOUT.binding, abi: bindingAbi, functionName: 'isContainerLive', args: [container] }).catch(() => false),
  pub.readContract({ address: TAPEOUT.registry, abi: siteRegistryAbi, functionName: 'fallbackPath', args: [container] }).catch(() => ''),
  listPaths(),
]);

async function listPaths(): Promise<string[]> {
  const count = Number(
    await pub.readContract({ address: TAPEOUT.registry, abi: siteRegistryAbi, functionName: 'pathCount', args: [container] }).catch(() => 0n),
  );
  const out: string[] = [];
  for (let from = 0; from < count; from += 200)
    out.push(
      ...(await pub.readContract({
        address: TAPEOUT.registry,
        abi: siteRegistryAbi,
        functionName: 'pathsRange',
        args: [container, BigInt(from), BigInt(Math.min(200, count - from))],
      })),
    );
  return out;
}

const infos = await Promise.all(
  files.map((f) =>
    pub
      .readContract({ address: TAPEOUT.registry, abi: siteRegistryAbi, functionName: 'fileInfo', args: [container, f.path] })
      .catch(() => null),
  ),
);
const changed = files.filter((f, i) => {
  const info = infos[i];
  return !info || info[0] !== BigInt(f.size) || info[2].toLowerCase() !== f.sha256 || info[1] !== f.type;
});
const stale = args.keep ? [] : onChainPaths.filter((p) => !files.some((f) => f.path === p));
const needFallback = fallback !== 'index.html';
const needBind = !nameLive && !containerLive;
const bindFee = needBind ? monthlyFee * months : 0n;

// ── The plan ──
const bytes = changed.reduce((s, f) => s + f.size, 0);
const txs = (opened ? 0 : 1) + changed.reduce((s, f) => s + Math.max(1, Math.ceil(f.size / CHUNK)), 0) + stale.length + (needFallback ? 1 : 0) + (needBind ? 1 : 0);
const gasGuess = BigInt(bytes * GAS_PER_BYTE + txs * GAS_PER_TX);
const fees = (opened ? 0n : openFee) + bindFee;
const okb = (v: bigint) => `${Number(formatEther(v)).toFixed(6).replace(/\.?0+$/, '')} OKB`;

console.log(`
${rehearsal ? 'REHEARSAL on a local fork' : 'X Layer mainnet'} (${rpc})
  Site            ${name}  ->  ${siteUrl}
  Circuit         ${circuit} on processor 0, owned by the deployer ${account.address}
  Container       ${container} (${opened ? 'open' : `not open yet: opening costs ${okb(openFee)}`})
  Files           ${files.length} in the build, ${changed.length} to upload (${(bytes / 1000).toFixed(1)} kB in chunks of ${CHUNK}), ${stale.length} to remove
  Fallback page   ${needFallback ? `set to index.html (now "${fallback}")` : 'index.html (already)'}
  Name            ${needBind ? `bind for ${months} months at ${okb(monthlyFee)} a month` : 'already live'}
  Transactions    about ${txs}, about ${gasGuess.toLocaleString('en-US')} gas at ${Number(gasPrice) / 1e9} gwei = ${okb(gasGuess * gasPrice)}
  Fees            ${okb(fees)}
  Total, about    ${okb(fees + gasGuess * gasPrice)}   (deployer balance ${okb(balance)})
`);

if (fees + gasGuess * gasPrice > balance) fail('The deployer does not hold enough OKB for this. Nothing was sent.');
if (!txs) {
  console.log('Nothing to send: the site on chain already matches this build.');
} else if (!args.yes) {
  console.log(rehearsal ? 'Add --yes to run the rehearsal.' : 'This was a plan. Nothing was sent. Run again with --yes to publish.');
  process.exit(0);
}

// ── Send ──
let gasUsed = 0n;
let spent = 0n;
let n = 0;
async function send(label: string, tx: () => Promise<Hash>) {
  const hash = await tx();
  const r = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
  if (r.status !== 'success') fail(`${label}: reverted in ${hash}. Stopped; run again to resume from here.`);
  gasUsed += r.gasUsed;
  spent += r.gasUsed * r.effectiveGasPrice;
  console.log(`  ${String(++n).padStart(3)}. ${label.padEnd(58)} ${r.gasUsed.toString().padStart(9)} gas  ${hash}`);
}

if (txs) {
  if (!opened)
    await send(`open the container of circuit ${circuit}`, () =>
      wallet.writeContract({ address: TAPEOUT.opener, abi: openerAbi, functionName: 'open', args: [TAPEOUT.cpu0, circuit], value: openFee }),
    );

  for (const f of changed) {
    const chunks = Math.max(1, Math.ceil(f.size / CHUNK));
    const part = (i: number) => toHex(f.bytes.subarray(i * CHUNK, (i + 1) * CHUNK));
    await send(`put ${f.path}${chunks > 1 ? ` (1/${chunks})` : ''}`, () =>
      wallet.writeContract({
        address: TAPEOUT.registry,
        abi: siteRegistryAbi,
        functionName: 'putFile',
        args: [container, f.path, f.type, f.sha256 as Hex, part(0)],
      }),
    );
    for (let i = 1; i < chunks; i++)
      await send(`  ${f.path} (${i + 1}/${chunks})`, () =>
        wallet.writeContract({
          address: TAPEOUT.registry,
          abi: siteRegistryAbi,
          functionName: 'appendChunk',
          args: [container, f.path, BigInt(i), part(i)],
        }),
      );
  }

  for (const p of stale)
    await send(`remove ${p}`, () =>
      wallet.writeContract({ address: TAPEOUT.registry, abi: siteRegistryAbi, functionName: 'removeFile', args: [container, p] }),
    );

  if (needFallback)
    await send('every other path opens index.html', () =>
      wallet.writeContract({ address: TAPEOUT.registry, abi: siteRegistryAbi, functionName: 'setFallback', args: [container, 'index.html'] }),
    );

  if (needBind)
    await send(`bind ${name} for ${months} months`, () =>
      wallet.writeContract({ address: TAPEOUT.binding, abi: bindingAbi, functionName: 'bind', args: [name, container, months], value: bindFee }),
    );

  console.log(`\n${n} transactions, ${gasUsed.toLocaleString('en-US')} gas, ${okb(spent)} in gas plus ${okb(fees)} in fees.`);
  if (bytes) console.log(`Measured: ${Math.round(Number(gasUsed) / bytes)} gas per uploaded byte, all costs included.`);
}

// ── Read it all back ──
const sha = (b: Uint8Array) => `0x${createHash('sha256').update(b).digest('hex')}`;
let good = 0;
for (const f of files) {
  const parts: Uint8Array[] = [];
  for (let o = 0; o < f.size; o += READ_RANGE) {
    const hex = await pub.readContract({
      address: TAPEOUT.registry,
      abi: siteRegistryAbi,
      functionName: 'readRange',
      args: [container, f.path, BigInt(o), BigInt(READ_RANGE)],
    });
    parts.push(Buffer.from(hex.slice(2), 'hex'));
  }
  const back = Buffer.concat(parts);
  const [size, type, onChainSha] = await pub.readContract({
    address: TAPEOUT.registry,
    abi: siteRegistryAbi,
    functionName: 'fileInfo',
    args: [container, f.path],
  });
  const ok = back.length === f.size && sha(back) === f.sha256 && onChainSha.toLowerCase() === f.sha256 && size === BigInt(f.size) && type === f.type;
  if (ok) good++;
  else console.error(`  ${f.path}: read back ${back.length} bytes, SHA-256 ${sha(back)}; expected ${f.size} bytes, ${f.sha256}.`);
}
const [opened2, live2, fb2, count2] = await Promise.all([
  pub.readContract({ address: TAPEOUT.opener, abi: openerAbi, functionName: 'isOpened', args: [TAPEOUT.cpu0, circuit] }),
  Promise.all([
    pub.readContract({ address: TAPEOUT.binding, abi: bindingAbi, functionName: 'isLive', args: [name, container] }).catch(() => false),
    pub.readContract({ address: TAPEOUT.binding, abi: bindingAbi, functionName: 'isContainerLive', args: [container] }).catch(() => false),
  ]).then(([a, b]) => a || b),
  pub.readContract({ address: TAPEOUT.registry, abi: siteRegistryAbi, functionName: 'fallbackPath', args: [container] }),
  pub.readContract({ address: TAPEOUT.registry, abi: siteRegistryAbi, functionName: 'pathCount', args: [container] }),
]);
console.log(`
Read back from chain: ${good} of ${files.length} files match the build byte for byte.
  Container open  ${opened2}
  Name live       ${live2}
  Fallback page   ${fb2 || '(none)'}
  Paths on chain  ${count2}`);
if (good !== files.length || !opened2 || !live2 || fb2 !== 'index.html') fail('The site on chain does not match the build yet.');
console.log(
  rehearsal
    ? `\nRehearsal passed. On mainnet the site would be ${name}, at ${siteUrl}`
    : `\nPublished. ${name} is served at ${siteUrl}\nGateway status: ${siteUrl}.tape/status`,
);
