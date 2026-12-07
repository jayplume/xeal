import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Ticket } from '../components/Ticket.tsx';
import { Addr, Crumb, Failure, Loading, Note, TxStatus } from '../components/ui.tsx';
import { passAbi } from '../lib/chain/abi.ts';
import { deployment } from '../lib/chain/config.ts';
import { delegate, deviceAddress, savedDelegation } from '../lib/chain/door.ts';
import { gateName, getPass, passStatus, passSvg, policyOf, usesAt, type PassView } from '../lib/chain/reads.ts';
import { useTx, writeXeal } from '../lib/chain/tx.ts';
import { useWallet, WalletClosed } from '../lib/chain/wallet.tsx';
import { chainNow } from '../lib/clock.ts';
import { explain } from '../lib/errors.ts';
import { formatAmount, formatDate, relative, toAddress } from '../lib/format.ts';
import { useAsync, useNow } from '../lib/hooks.ts';
import { useLiveCode } from '../lib/live.ts';

export default function PassPage() {
  const { id } = useParams();
  const passId = /^\d+$/.test(id ?? '') ? BigInt(id!) : null;
  const [k, setK] = useState(0);
  const pv = useAsync(() => getPass(passId!), [passId, k], { enabled: !!passId && !!deployment, refreshMs: 15_000 });
  if (!passId) return <Wrap><p className="py-20">That is not a pass number.</p></Wrap>;
  if (pv.error && !pv.data) return <Wrap><Crumb to="/passes">My passes</Crumb><Failure error={pv.error} retry={pv.reload} /></Wrap>;
  if (!pv.data) return <Wrap><Loading /></Wrap>;
  return <PassBody p={pv.data} reload={() => setK((x) => x + 1)} />;
}

function Wrap({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-[1240px] px-5">{children}</div>;
}

function PassBody({ p, reload }: { p: PassView; reload: () => void }) {
  const now = useNow(10_000);
  const wallet = useWallet();
  const svg = useAsync(() => passSvg(p.id), [p.id, p.info.firstEntryAt, p.info.revoked, p.info.refunded]);
  const dev = deviceAddress();
  const holderIsDevice = !!dev && dev.toLowerCase() === p.holder.toLowerCase();
  const holderIsWallet = !!wallet.account && wallet.account.toLowerCase() === p.holder.toLowerCase();
  const [delegated, setDelegated] = useState(() => !!savedDelegation(p.id));
  const status = passStatus(p, now);
  const usable = status === 'Valid' || status === 'Entered';
  const canShow = usable && (holderIsDevice || delegated);
  const live = useLiveCode(p.id, p.holder, canShow);
  const [problem, setProblem] = useState<string | null>(null);
  const [tx, run] = useTx();
  const [to, setTo] = useState('');
  const art = useMemo(() => (svg.data ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.data)}` : null), [svg.data]);
  const refundable = p.info.paid > 0n && !p.info.refunded && (p.info.refundReady || p.event.info.cancelled);

  async function showHere() {
    setProblem(null);
    try {
      const w = await wallet.ensure();
      if (w.account.address.toLowerCase() !== p.holder.toLowerCase()) {
        setProblem('Connect the wallet that holds this pass. This one does not.');
        return;
      }
      const until = Math.min(Number(p.event.info.endsAt), chainNow() + 14 * 86400);
      await delegate(w, p.id, until);
      setDelegated(true);
    } catch (e) {
      if (!(e instanceof WalletClosed)) setProblem(explain(e));
    }
  }

  async function refund() {
    setProblem(null);
    try {
      const w = await wallet.ensure();
      const r = await run(async () => (await writeXeal(w, 'refund', [p.id])).hash);
      if (r) reload();
    } catch (e) {
      if (!(e instanceof WalletClosed)) setProblem(explain(e));
    }
  }

  async function transfer() {
    setProblem(null);
    const dest = toAddress(to);
    if (!dest) {
      setProblem('Enter a valid X Layer address. Check it for a typo.');
      return;
    }
    try {
      const w = await wallet.ensure();
      const r = await run(() =>
        w.writeContract({
          address: deployment!.passes,
          abi: passAbi,
          functionName: 'transferFrom',
          args: [w.account.address, dest, p.id],
          account: w.account,
          chain: w.chain,
        }),
      );
      if (r) reload();
    } catch (e) {
      if (!(e instanceof WalletClosed)) setProblem(explain(e));
    }
  }

  return (
    <Wrap>
      <Crumb to={`/event/${p.event.id}`}>{p.event.name}</Crumb>
      <div className="pt-8 grid lg:grid-cols-[23rem_1fr] gap-10 items-start">
        <div className="grid gap-3 lg:sticky lg:top-24">
          <Ticket
            event={p.event.name}
            passId={p.id}
            tier={p.info.tier}
            status={status}
            live={usable}
            code={canShow ? live.code : null}
            codeError={canShow ? live.error : null}
            holderLine={
              <>
                Held by <Addr a={p.holder} />
                {holderIsDevice ? ' (this browser)' : holderIsWallet ? ' (your wallet)' : ''}
              </>
            }
          >
            {usable && !canShow && (
              <div className="mt-4 grid gap-3">
                <p className="text-sm text-fog">
                  To show this pass at the door, let this phone sign its live codes. Your wallet signs once; no gas, and the approval
                  ends with the event.
                </p>
                <button className="btn btn-primary" onClick={() => void showHere()}>
                  Show this pass on this phone
                </button>
              </div>
            )}
          </Ticket>
          {problem && <Note>{problem}</Note>}
        </div>

        <div className="min-w-0 grid gap-10">
          <section className="grid md:grid-cols-[1fr_15rem] gap-8 items-start">
            <div>
              <h1 className="t-display text-[clamp(2.2rem,5vw,3.6rem)]">Pass {p.id.toString()}</h1>
              <dl className="mt-6 grid grid-cols-2 gap-x-8 gap-y-4 text-[0.95rem]">
                <Item k="Event">
                  <Link to={`/event/${p.event.id}`} className="link">
                    {p.event.name}
                  </Link>
                </Item>
                <Item k="Type">{p.info.tier ? 'VIP' : 'General'}</Item>
                <Item k="Issued">{formatDate(p.info.issuedAt, p.event.data.tz)}</Item>
                <Item k="First entry">{p.info.firstEntryAt ? relative(p.info.firstEntryAt, now) : 'Not yet'}</Item>
                <Item k="Paid">{formatAmount(p.info.paid, p.event.info.currency)}</Item>
                <Item k="Resale">{p.locked ? 'Not allowed: soulbound' : p.moved ? 'Resold once or more' : 'Allowed, never resold'}</Item>
              </dl>
            </div>
            <figure>
              {art ? (
                <img src={art} alt={`Pass ${p.id} as drawn by the Xeal renderer contract`} className="w-full h-auto border-2 border-rail" />
              ) : (
                <div className="aspect-[600/840] bg-deck border-2 border-rail" />
              )}
              <figcaption className="text-xs text-fog mt-2">Drawn by a contract on X Layer, live.</figcaption>
            </figure>
          </section>

          <section>
            <h2 className="t-head text-2xl">At the doors</h2>
            <ul className="mt-4 border-t-2 border-rail">
              {p.event.gates.map((g, i) => {
                const used = usesAt(p.info, i);
                const pol = policyOf(g.cpu, g.circuitId);
                return (
                  <li key={i} className="py-4 border-b-2 border-rail grid sm:grid-cols-[1fr_auto] gap-2">
                    <div>
                      <p className="font-semibold">{gateName(p.event, i)}</p>
                      <p className="text-sm text-fog">
                        <Link className="link" to={`/circuit/${g.cpu}/${g.circuitId}`}>
                          {pol?.name ?? 'Custom rule'}
                        </Link>
                      </p>
                    </div>
                    <p className="text-sm sm:text-right">
                      {used === 0 ? 'Not used yet' : `Used ${used}${g.maxUses ? ` of ${g.maxUses}` : ''} ${used === 1 ? 'time' : 'times'}`}
                    </p>
                  </li>
                );
              })}
            </ul>
          </section>

          {(refundable || (holderIsWallet && !p.locked && usable)) && (
            <section className="grid gap-6">
              {refundable && (
                <div className="panel p-6">
                  <h2 className="t-sub text-xl">Refund</h2>
                  <p className="text-fog text-sm mt-2">
                    {p.event.info.cancelled ? 'The event was cancelled.' : 'The organizer revoked this pass with a refund.'} The full{' '}
                    {formatAmount(p.info.paid, p.event.info.currency)} goes back to the holder. Anyone can send it.
                  </p>
                  <button className="btn btn-primary mt-4" onClick={() => void refund()}>
                    Send the refund
                  </button>
                </div>
              )}
              {holderIsWallet && !p.locked && usable && (
                <div className="panel p-6">
                  <h2 className="t-sub text-xl">Give or sell this pass</h2>
                  <p className="text-fog text-sm mt-2">
                    The new holder gets the pass, but doors that require "Never resold" will refuse it.
                  </p>
                  <div className="mt-4 flex flex-col sm:flex-row gap-2">
                    <input className="field t-mono text-sm" placeholder="0x… new holder" value={to} onChange={(e) => setTo(e.target.value)} />
                    <button className="btn" onClick={() => void transfer()}>
                      Transfer
                    </button>
                  </div>
                </div>
              )}
              <TxStatus s={tx} />
            </section>
          )}
        </div>
      </div>
    </Wrap>
  );
}

function Item({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-fog">{k}</dt>
      <dd className="mt-0.5 font-semibold">{children}</dd>
    </div>
  );
}
