import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { erc20Abi } from 'viem';
import { TruthTable } from '../components/TruthTable.tsx';
import { Addr, Crumb, Failure, Loading, Note, TxStatus } from '../components/ui.tsx';
import { deployment, HAS_RELAYER } from '../lib/chain/config.ts';
import { xealAbi } from '../lib/chain/abi.ts';
import { publicClient } from '../lib/chain/client.ts';
import { gateName, getEvent, passesOf, getPass, organizerRecord, policyOf, xealAddress, type EventView } from '../lib/chain/reads.ts';
import { saveIcs } from '../lib/ics.ts';
import { useTx, writeXeal } from '../lib/chain/tx.ts';
import { useWallet, WalletClosed } from '../lib/chain/wallet.tsx';
import { explain } from '../lib/errors.ts';
import { currencyOf, duration, formatAmount, formatDate, formatSum, fmtInt, NOT_FOR_SALE, plural, relative, toAddress, ZERO } from '../lib/format.ts';
import { useAsync, useCopy, useNow } from '../lib/hooks.ts';
import { decodeInvite } from '../lib/invite.ts';
import { eventState } from './Events.tsx';

export default function EventPage() {
  const { id } = useParams();
  const eventId = /^\d+$/.test(id ?? '') ? BigInt(id!) : null;
  const ev = useAsync(() => getEvent(eventId!), [eventId], { enabled: !!eventId && !!deployment, refreshMs: 20_000 });
  if (!eventId) return <Wrap><p className="py-20">That is not an event number.</p></Wrap>;
  if (ev.error && !ev.data) return <Wrap><Crumb to="/events">Events</Crumb><Failure error={ev.error} retry={ev.reload} /></Wrap>;
  if (!ev.data) return <Wrap><Loading /></Wrap>;
  return <EventBody e={ev.data} reload={ev.reload} />;
}

function Wrap({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-[1240px] px-5">{children}</div>;
}

function EventBody({ e, reload }: { e: EventView; reload: () => void }) {
  const now = useNow(15_000);
  const st = eventState(e, now);
  const tz = e.data.tz;
  const isJudges = deployment?.events?.judges !== undefined && BigInt(deployment.events.judges) === e.id;
  const wallet = useWallet();
  const mine = useAsync(
    async () => {
      if (!wallet.account) return [];
      const ids = await passesOf(wallet.account);
      const views = await Promise.all(ids.map(getPass));
      return views.filter((p) => p.info.eventId === e.id);
    },
    [wallet.account, e.id],
    { enabled: !!wallet.account },
  );
  const record = useAsync(() => organizerRecord(e.organizer), [e.organizer]);

  return (
    <Wrap>
      <Crumb to="/events">Events</Crumb>
      <header className="pt-6 pb-10 grid lg:grid-cols-[1fr_24rem] gap-10 items-start">
        <div>
          <span
            className={`inline-flex h-7 px-2.5 items-center text-[0.8rem] font-bold border-2 ${
              st.on ? 'bg-signal border-signal text-signal-ink' : 'border-rail text-fog'
            }`}
          >
            {st.label}
          </span>
          <h1 className="t-display text-[clamp(2.4rem,6vw,4.6rem)] mt-5">{e.name}</h1>
          {e.data.tagline && <p className="text-xl text-fog mt-4 max-w-2xl">{e.data.tagline}</p>}
          <dl className="mt-8 grid sm:grid-cols-2 gap-x-10 gap-y-4 max-w-2xl">
            <div>
              <dt className="text-sm text-fog">When</dt>
              <dd className="font-semibold mt-0.5">{formatDate(e.info.startsAt, tz)}</dd>
              <dd className="text-sm text-fog">for {duration(e.info.endsAt - e.info.startsAt)}</dd>
            </div>
            <div>
              <dt className="text-sm text-fog">Where</dt>
              <dd className="font-semibold mt-0.5">{e.data.venue || 'To be announced'}</dd>
              <dd className="text-sm text-fog">{e.data.city}</dd>
            </div>
          </dl>
          <Keep e={e} />
          {e.info.cancelled && (
            <div className="mt-8 max-w-2xl">
              <Note tone="warn">
                This event was cancelled. Every paid pass can be refunded in full: open your pass and press Refund. The money comes
                straight from the contract, and the organizer can also send every refund at once.
              </Note>
            </div>
          )}
          {e.data.description && <p className="mt-8 max-w-2xl leading-relaxed">{e.data.description}</p>}
        </div>
        <aside className="lg:sticky lg:top-24">
          {isJudges ? (
            <div className="panel p-6">
              <p className="t-sub text-xl">{HAS_RELAYER ? 'Free, and gas is on us' : 'Free: you pay only gas'}</p>
              <p className="text-fog mt-2 text-sm">
                This event is the live demo. Get a pass {HAS_RELAYER ? 'in one tap' : 'with your wallet'} and walk through its doors.
              </p>
              <Link to="/try" className="btn btn-primary w-full mt-5">
                Walk through the Judges' Door
              </Link>
            </div>
          ) : (
            <BuyBox e={e} onDone={() => { reload(); mine.reload(); }} />
          )}
          {mine.data && mine.data.length > 0 && (
            <div className="panel p-5 mt-3">
              <p className="font-semibold">Your passes</p>
              <ul className="mt-2 grid gap-1">
                {mine.data.map((p) => (
                  <li key={p.id.toString()}>
                    <Link className="link" to={`/pass/${p.id}`}>
                      Pass {p.id.toString()}, {p.info.tier ? 'VIP' : 'General'}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </header>

      <section className="mt-6">
        <h2 className="t-head text-[2rem]">Doors and their rules</h2>
        <p className="text-fog mt-3 max-w-2xl">
          Each door is a TapeOut circuit. From the first pass on, a door's rule is locked for good: the organizer can move its hours
          before it opens, or close it in an emergency, but never change who it lets in.
        </p>
        <div className="mt-6 grid gap-4">
          {e.gates.map((_, i) => (
            <Door key={i} e={e} i={i} now={now} />
          ))}
          {e.gates.length === 0 && <p className="text-fog">This event has no doors yet.</p>}
        </div>
      </section>

      <section className="mt-16 grid md:grid-cols-3 gap-0 border-t-2 border-l-2 border-rail">
        {[
          ['Passes issued', `${fmtInt(e.info.issued)}${e.info.capacity ? ` of ${fmtInt(e.info.capacity)}` : ''}`],
          ['Checked in', fmtInt(e.info.attended)],
          ['Held in escrow', formatSum(e.info.revenue, e.info.currency)],
        ].map(([k, v]) => (
          <div key={k} className="p-6 border-r-2 border-b-2 border-rail">
            <p className="text-sm text-fog">{k}</p>
            <p className="t-display text-[2.2rem] mt-1 t-num">{v}</p>
          </div>
        ))}
      </section>

      <section className="mt-10 grid md:grid-cols-2 gap-x-10 gap-y-3 text-sm">
        <p>
          <span className="text-fog">Organizer </span>
          <Addr a={e.organizer} />
          {e.info.hostCpu !== ZERO && (
            <>
              <span className="text-fog">, through </span>
              <Link to={`/circuit/${e.info.hostCpu}/${e.info.hostId}`} className="link">
                circuit {e.info.hostId.toString()}
              </Link>
              <span className="text-fog">: whoever holds that circuit runs this event.</span>
            </>
          )}
          {record.data && (
            <span className="text-fog">
              {' '}
              Their record on Xeal: {plural(record.data.events, 'event')}, {plural(record.data.passes, 'pass', 'passes')} issued,{' '}
              {plural(record.data.attended, 'guest')} checked in{record.data.cancelled ? `, ${plural(record.data.cancelled, 'event')} cancelled` : ''}.
            </span>
          )}
        </p>
        <p className="text-fog">
          Ticket money stays in the Xeal contract until the event ends. If it is cancelled, every buyer can take a full refund. Protocol
          fee for this event: {e.info.feeBps / 100}%, fixed when it was created.
        </p>
        <p className="text-fog">
          {e.info.transferable ? 'Passes can be resold or given away. Resold passes lose the "Never resold" fact.' : 'Passes cannot be transferred: they stay with the person who got them.'}
        </p>
        <p className="flex flex-wrap gap-x-6 gap-y-2">
          <Link to={`/scan/${e.id}`} className="link">
            Open the door scanner
          </Link>
          {wallet.account?.toLowerCase() === e.organizer.toLowerCase() && (
            <Link to={`/organize/${e.id}`} className="link">
              Manage this event
            </Link>
          )}
        </p>
      </section>
    </Wrap>
  );
}

/** Keep the event: put it in a calendar, or pass the link on. */
function Keep({ e }: { e: EventView }) {
  const [copied, copy] = useCopy();
  const url = window.location.href.split('?')[0];
  const where = [e.data.venue, e.data.city].filter(Boolean).join(', ');
  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: e.name, text: e.data.tagline || e.name, url });
        return;
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
      }
    }
    copy(url);
  }
  return (
    <div className="mt-6 flex flex-wrap gap-2">
      <button
        className="btn btn-sm"
        onClick={() =>
          saveIcs(
            {
              uid: `xeal-${deployment?.chainId ?? 196}-${xealAddress().toLowerCase()}-${e.id}@xeal`,
              title: e.name,
              startsAt: e.info.startsAt,
              endsAt: e.info.endsAt,
              location: where || undefined,
              description: [e.data.tagline, `Your pass and the door rules: ${url}`].filter(Boolean).join('\n'),
              url,
            },
            `xeal-event-${e.id}.ics`,
          )
        }
      >
        Add to calendar
      </button>
      <button className="btn btn-sm" onClick={() => void share()} aria-live="polite">
        {copied ? 'Link copied' : 'Share'}
      </button>
    </div>
  );
}

function Door({ e, i, now }: { e: EventView; i: number; now: number }) {
  const g = e.gates[i];
  const pol = policyOf(g.cpu, g.circuitId);
  const [open, setOpen] = useState(false);
  const opened = now >= Number(g.opensAt);
  const closed = g.closesAt !== 0n && now >= Number(g.closesAt);
  return (
    <div className="panel">
      <div className="p-5 md:p-6 grid md:grid-cols-[1fr_auto] gap-4 items-start">
        <div className="min-w-0">
          <p className="t-sub text-xl">{gateName(e, i)}</p>
          <p className="text-sm text-fog mt-1">
            {e.info.cancelled ? 'Closed: the event was cancelled' : closed ? 'Closed' : opened ? 'Open now' : `Opens ${relative(g.opensAt, now)}`}
            {g.closesAt !== 0n && !closed && !e.info.cancelled ? `, closes ${relative(g.closesAt, now)}` : ''}
            {g.maxUses ? `. At most ${g.maxUses} entries per pass.` : '.'}{' '}
            {opened || e.info.issued > 0 ? 'Rule locked.' : 'The rule can change until the first pass is out.'}
          </p>
          <p className="mt-3">
            <span className="font-semibold">{pol?.name ?? 'Custom rule'}</span>
            {pol && <span className="t-mono text-fog block mt-1.5 break-words">{pol.rule}</span>}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {pol && (
            <button className="btn btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
              {open ? 'Hide the table' : 'All 256 cases'}
            </button>
          )}
          <Link to={`/circuit/${g.cpu}/${g.circuitId}`} className="btn btn-sm">
            Circuit {g.circuitId.toString()}
          </Link>
        </div>
      </div>
      {open && pol && (
        <div className="px-5 md:px-6 pb-6 max-w-xl">
          <TruthTable table={BigInt(pol.table)} />
        </div>
      )}
    </div>
  );
}

function BuyBox({ e, onDone }: { e: EventView; onDone: () => void }) {
  const wallet = useWallet();
  const [params] = useSearchParams();
  const invite = useMemo(() => {
    const raw = params.get('invite');
    const d = raw ? decodeInvite(raw) : null;
    return d && d.inv.eventId === e.id ? d : null;
  }, [params, e.id]);
  const [tier, setTier] = useState<0 | 1>(e.info.price === NOT_FOR_SALE ? 1 : 0);
  const [qty, setQty] = useState(1);
  const [gift, setGift] = useState('');
  const [tx, run, reset] = useTx();
  const [problem, setProblem] = useState<string | null>(null);
  const now = Date.now() / 1000;
  const price = tier === 0 ? e.info.price : e.info.vipPrice;
  const cur = currencyOf(e.info.currency);
  const soldOut = e.info.capacity !== 0 && e.info.issued >= e.info.capacity;
  const closed = e.info.cancelled || now >= Number(e.info.endsAt);
  // An invite is good once: read whether it has been claimed (again after each claim from here).
  const used = useAsync(
    () =>
      publicClient.readContract({ address: xealAddress(), abi: xealAbi, functionName: 'inviteUsed', args: [invite!.inv.eventId, invite!.inv.nonce] }),
    [invite?.inv.nonce, tx.phase === 'done'],
    { enabled: !!invite },
  );
  const boundTo = invite && invite.inv.to !== ZERO ? invite.inv.to : null;
  const inviteBlocked = !invite
    ? null
    : used.data
      ? 'This invite has been used.'
      : now > Number(invite.inv.deadline)
        ? 'This invite has expired.'
        : null;
  const blocked = closed
    ? e.info.cancelled
      ? 'This event was cancelled.'
      : 'Sales have closed.'
    : (inviteBlocked ?? (soldOut ? 'Sold out.' : null));

  async function pay(amount: bigint, w: Awaited<ReturnType<typeof wallet.ensure>>) {
    if (e.info.currency === ZERO || amount === 0n) return;
    const owner = w.account.address;
    const allowance = await publicClient.readContract({ address: e.info.currency, abi: erc20Abi, functionName: 'allowance', args: [owner, xealAddress()] });
    if (allowance >= amount) return;
    const ok = await run(() => w.writeContract({ address: e.info.currency, abi: erc20Abi, functionName: 'approve', args: [xealAddress(), amount], account: w.account, chain: w.chain }));
    if (!ok) throw new WalletClosed();
  }

  async function buy() {
    setProblem(null);
    reset();
    // A bound invite can only make a pass for its own address, whoever pays for it.
    const giftTo = boundTo ?? (gift.trim() ? toAddress(gift) : null);
    if (!boundTo && gift.trim() && !giftTo) {
      setProblem('That gift address is not valid. Check it for a typo.');
      return;
    }
    try {
      const w = await wallet.ensure();
      const to = giftTo ?? w.account.address;
      if (invite) {
        await pay(invite.inv.price, w);
        const value = e.info.currency === ZERO ? invite.inv.price : 0n;
        const r = await run(async () => (await writeXeal(w, 'claimWithInvite', [invite.inv, to, invite.sig], value)).hash);
        if (r) onDone();
        return;
      }
      const total = price * BigInt(qty);
      await pay(total, w);
      const r = await run(async () => (await writeXeal(w, 'claim', [e.id, tier, to, BigInt(qty)], e.info.currency === ZERO ? total : 0n)).hash);
      if (r) onDone();
    } catch (err) {
      if (!(err instanceof WalletClosed)) setProblem(explain(err));
    }
  }

  const tiers: { t: 0 | 1; label: string; p: bigint }[] = [
    { t: 0, label: 'General', p: e.info.price },
    { t: 1, label: 'VIP', p: e.info.vipPrice },
  ];
  return (
    <div className="panel p-6">
      {invite ? (
        <>
          <p className="t-sub text-xl">You have an invite</p>
          <p className="text-fog mt-2 text-sm">
            One {invite.inv.tier ? 'VIP' : 'general'} pass, {invite.inv.price === 0n ? 'free' : formatAmount(invite.inv.price, e.info.currency)}. Valid until{' '}
            {formatDate(invite.inv.deadline, e.data.tz)}.
          </p>
          {boundTo && (
            <p className="text-sm mt-2">
              <span className="text-fog">For </span>
              <Addr a={boundTo} />
              <span className="text-fog">: the pass goes to this address, whoever claims it.</span>
            </p>
          )}
        </>
      ) : (
        <div className="grid gap-2" role="radiogroup" aria-label="Pass type">
          {tiers.map((x) => (
            <button
              key={x.t}
              role="radio"
              aria-checked={tier === x.t}
              disabled={x.p === NOT_FOR_SALE}
              onClick={() => setTier(x.t)}
              className={`flex justify-between items-center px-4 py-3.5 border-2 text-left ${
                tier === x.t ? 'border-signal' : 'border-rail'
              } disabled:opacity-45`}
            >
              <span className="font-semibold">{x.label}</span>
              <span className={x.p === NOT_FOR_SALE ? 'text-fog text-sm' : 't-num'}>
                {x.p === NOT_FOR_SALE ? 'Invite only' : formatAmount(x.p, e.info.currency)}
              </span>
            </button>
          ))}
        </div>
      )}
      {!invite && !closed && (
        <div className="mt-4 flex items-center gap-3">
          <label className="text-sm text-fog whitespace-nowrap" htmlFor="qty">
            How many
          </label>
          <select id="qty" className="field w-24 min-h-0 h-10 py-1" value={qty} onChange={(x) => setQty(Number(x.target.value))}>
            {Array.from({ length: Math.min(10, e.info.maxPerWallet || 10) }, (_, i) => i + 1).map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          {price !== NOT_FOR_SALE && price > 0n && qty > 1 && (
            <span className="text-sm t-num ml-auto">{formatAmount(price * BigInt(qty), e.info.currency)}</span>
          )}
        </div>
      )}
      {!boundTo && !inviteBlocked && !closed && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-fog hover:text-chalk">Send the pass to someone else</summary>
          <input className="field mt-2 t-mono text-sm" placeholder="0x… their X Layer address" value={gift} onChange={(x) => setGift(x.target.value)} aria-label="Their X Layer address" />
        </details>
      )}
      <button
        className="btn btn-primary w-full mt-5"
        disabled={!!blocked || (!invite && price === NOT_FOR_SALE) || tx.phase === 'wallet' || tx.phase === 'pending'}
        onClick={() => void buy()}
      >
        {blocked ??
          (invite
            ? 'Claim my invite'
            : price === 0n
              ? qty > 1
                ? `Get ${qty} free passes`
                : 'Get a free pass'
              : `Buy for ${formatAmount(price * BigInt(qty), e.info.currency)}`)}
      </button>
      {!wallet.account && !blocked && <p className="text-xs text-fog mt-3">Your wallet opens when you tap. Gas on X Layer costs a fraction of a cent.</p>}
      {cur.decimals === 6 && !invite && price > 0n && price !== NOT_FOR_SALE && (
        <p className="text-xs text-fog mt-2">Paying in {cur.symbol} takes two steps: allow, then buy.</p>
      )}
      <TxStatus s={tx} done={tx.receipt ? 'Your pass is on X Layer.' : undefined} />
      {problem && <div className="mt-3"><Note>{problem}</Note></div>}
      <p className="text-xs text-fog mt-4">
        Every door below is a TapeOut circuit on X Layer. Read its rule before you buy, or{' '}
        <Link to="/proof" className="link">
          check the contracts
        </Link>
        .
      </p>
    </div>
  );
}
