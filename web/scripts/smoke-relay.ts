// End-to-end check of the Judges' Door relayer: pass, live code, scan, replay, VIP door.
//   node scripts/smoke-relay.ts [relayer url] [rpc url]
import { createPublicClient, http, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const RELAYER = process.argv[2] ?? 'http://127.0.0.1:8787';
const RPC = process.argv[3] ?? 'http://127.0.0.1:8545';
const info = (await (await fetch(`${RELAYER}/api/relay`)).json()) as { relayer: string; xeal: Hex; eventId: string };
const pub = createPublicClient({ transport: http(RPC) });
// Sign for the contract the relayer serves.
const xeal = info.xeal;

const post = async (body: unknown) => {
  const r = await fetch(`${RELAYER}/api/relay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, json: (await r.json()) as Record<string, unknown> };
};
const me = privateKeyToAccount(generatePrivateKey());
const chainNow = async () => Number((await pub.getBlock()).timestamp);
const code = async (passId: bigint, ts: number) => ({
  device: me.address,
  validUntil: '0',
  delegation: '0x',
  ts: String(ts),
  code: await me.signTypedData({
    domain: { name: 'Xeal', version: '1', chainId: 196, verifyingContract: xeal },
    types: { Code: [{ name: 'passId', type: 'uint256' }, { name: 'ts', type: 'uint64' }] },
    primaryType: 'Code',
    message: { passId, ts: BigInt(ts) },
  }),
});

console.log('relayer', info.relayer, 'event', info.eventId, 'holder', me.address);
const pass = await post({ action: 'pass', holder: me.address, tier: 0 });
console.log('pass', pass.status, pass.json);
const passId = BigInt(pass.json.passId as string);
const again = await post({ action: 'pass', holder: me.address, tier: 0 });
console.log('pass again (should be existing)', again.status, again.json);

const t = await chainNow();
const p1 = await code(passId, t);
console.log('front door', JSON.stringify((await post({ action: 'checkin', passId: String(passId), gate: 0, presentation: p1 })).json));
console.log('replay same code', JSON.stringify((await post({ action: 'checkin', passId: String(passId), gate: 0, presentation: p1 })).json));
const p2 = await code(passId, (await chainNow()) + 1);
console.log('front door twice', JSON.stringify((await post({ action: 'checkin', passId: String(passId), gate: 0, presentation: p2 })).json));
console.log('vip lounge', JSON.stringify((await post({ action: 'checkin', passId: String(passId), gate: 1, presentation: p2 })).json));
console.log('coffee 1', JSON.stringify((await post({ action: 'checkin', passId: String(passId), gate: 2, presentation: p2 })).json));
const p3 = await code(passId, (await chainNow()) + 2);
console.log('coffee 2', JSON.stringify((await post({ action: 'checkin', passId: String(passId), gate: 2, presentation: p3 })).json));
const p4 = await code(passId, (await chainNow()) + 3);
console.log('coffee 3', JSON.stringify((await post({ action: 'checkin', passId: String(passId), gate: 2, presentation: p4 })).json));
const vip = await post({ action: 'pass', holder: me.address, tier: 1 });
console.log('vip pass', vip.status, vip.json);
const vipId = BigInt(vip.json.passId as string);
const p5 = await code(vipId, (await chainNow()) + 4);
console.log('vip lounge with vip', JSON.stringify((await post({ action: 'checkin', passId: String(vipId), gate: 1, presentation: p5 })).json));
console.log('bad input', JSON.stringify((await post({ action: 'checkin', passId: '1', gate: 9, presentation: p5 })).json));
