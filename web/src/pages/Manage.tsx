import { createContext, useContext, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { parseUnits, type Address } from 'viem';
import { Addr, Crumb, Failure, Loading, Note, TxStatus } from '../components/ui.tsx';
import { deployment } from '../lib/chain/config.ts';
import { gateName, getEvent, policyOf, refundablePasses, type EventView } from '../lib/chain/reads.ts';
import { useTx, writeXeal, type TxState } from '../lib/chain/tx.ts';
import { useWallet, WalletClosed } from '../lib/chain/wallet.tsx';
import { explain } from '../lib/errors.ts';
import { currencyOf, formatAmount, formatSum, fmtInt, parseAddresses, plural, relative, short, toAddress } from '../lib/format.ts';
import { useAsync, useCopy, useNow } from '../lib/hooks.ts';
import { inviteUrl, randomNonce, signInvite } from '../lib/invite.ts';
import { Field } from './Organize.tsx';

export default function Manage() {
  const { id } = useParams();
  const eventId = /^\d+$/.test(id ?? '') ? BigInt(id!) : null;
  const ev = useAsync(() => getEvent(eventId!), [eventId], {
    enabled: !!eventId && !!deployment,
  });
  if (!eventId)
    return (
      <Wrap>
        <p className="py-20">That is not an event number.</p>
      </Wrap>
    );
  if (ev.error && !ev.data)
    return (
      <Wrap>
        <Failure error={ev.error} retry={ev.reload} />
      </Wrap>
    );
  if (!ev.data)
    return (
      <Wrap>
        <Loading />
      </Wrap>
    );
  return <Body e={ev.data} reload={ev.reload} />;
}

function Wrap({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-[1240px] px-5">{children}</div>;
}

/** What each card says when its transaction lands. */
const DONE: Record<string, string> = {
  send: 'Passes sent.',
  staff: 'Staff list updated.',
  announce: 'Announcement published.',
  revoke: 'Pass revoked.',
  withdraw: 'Revenue withdrawn.',
  cancel: 'Event cancelled. Every paid pass can now be refunded.',
  refunds: 'Refunds sent.',
  doors: 'Door closed.',
};

const badList = (bad: string[]) =>
  bad.length === 1
    ? `This is not a valid address: ${short(bad[0])}. Check it for a typo.`
    : `${bad.length} of these are not valid addresses. Check them for typos.`;

function Body({ e, reload }: { e: EventView; reload: () => void }) {
  const wallet = useWallet();
  const now = useNow(15_000);
  const isOrg = !!wallet.account && wallet.account.toLowerCase() === e.organizer.toLowerCase();
  const [tx, run, reset] = useTx();
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // The card that acted last: its status and problems are shown inside it, next to the button.
  const [where, setWhere] = useState<string | null>(null);

  function fail(card: string, message: string) {
    reset();
    setWhere(card);
    setProblem(message);
  }

  async function act(name: string, fn: (w: Awaited<ReturnType<typeof wallet.ensure>>) => Promise<`0x${string}`>) {
    setProblem(null);
    reset();
    setWhere(name);
    setBusy(name);
    try {
      const w = await wallet.ensure();
      const r = await run(() => fn(w));
      if (r) reload();
      return r;
    } catch (err) {
      if (!(err instanceof WalletClosed)) setProblem(explain(err));
      return null;
    } finally {
      setBusy(null);
    }
  }

  // ── forms ──
  const [sendTo, setSendTo] = useState('');
  const [sendTier, setSendTier] = useState(0);
  const [staffList, setStaffList] = useState('');
  const [note, setNote] = useState('');
  const [revokeId, setRevokeId] = useState('');
  const [revokeRefund, setRevokeRefund] = useState(true);
  const [inv, setInv] = useState({ tier: 0, price: '0', days: 7, to: '' });
  const [link, setLink] = useState<string | null>(null);
  const [copied, copy] = useCopy();
  const ended = now >= Number(e.info.endsAt);
  // The contract refuses new passes once an event is cancelled or over, and never pays out a cancelled one.
  const salesOver = e.info.cancelled || ended;
  const payout = ended && !e.info.cancelled;
  const sendCount = sendTo.split(/[\s,;]+/).filter(Boolean).length;
  const cur = currencyOf(e.info.currency);

  // ── refunds of a cancelled event, sent in batches of 100 ──
  const refundable = useAsync(() => refundablePasses(e.id), [e.id, e.info.revenue, e.info.cancelled], { enabled: e.info.cancelled });
  const [batch, setBatch] = useState<{ k: number; of: number } | null>(null);
  // Passes a batch already tried whose wallets could not take the money: sending them again would only burn gas.
  const [refused, setRefused] = useState<Set<bigint>>(new Set());
  const toSend = (refundable.data ?? []).filter((r) => !refused.has(r.id));
  const owed = toSend.reduce((s, r) => s + r.paid, 0n);
  const batches = Math.ceil(toSend.length / 100);

  async function refundAll() {
    const ids = toSend.map((r) => r.id);
    let sent = 0;
    for (let k = 0; k * 100 < ids.length; k++) {
      setBatch({ k: k + 1, of: batches });
      const r = await act('refunds', async (w) => (await writeXeal(w, 'refundMany', [ids.slice(k * 100, k * 100 + 100)])).hash);
      if (!r) break;
      sent = Math.min(ids.length, (k + 1) * 100);
    }
    setBatch(null);
    const tried = new Set(ids.slice(0, sent));
    const left = await refundablePasses(e.id).catch(() => null);
    if (left) setRefused(new Set([...refused, ...left.filter((r) => tried.has(r.id)).map((r) => r.id)]));
    refundable.reload();
  }

  async function makeInvite() {
    setProblem(null);
    reset();
    setWhere('invite');
    const to = inv.to.trim() ? toAddress(inv.to) : ('0x0000000000000000000000000000000000000000' as Address);
    if (!to) return fail('invite', badList([inv.to.trim()]));
    try {
      const w = await wallet.ensure();
      const invite = {
        eventId: e.id,
        to,
        nonce: randomNonce(),
        tier: inv.tier,
        price: parseUnits(inv.price.trim() || '0', cur.decimals),
        deadline: BigInt(Math.min(Number(e.info.endsAt), Math.floor(now) + inv.days * 86400)),
      };
      const sig = await signInvite(w, invite);
      setLink(inviteUrl(invite, sig));
    } catch (err) {
      if (!(err instanceof WalletClosed)) setProblem(explain(err));
    }
  }

  return (
    <Wrap>
      <Crumb to="/organize">Your events</Crumb>
      <header className="pt-6 pb-8 flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="t-display text-[clamp(2.2rem,5vw,3.8rem)]">{e.name}</h1>
          <p className="text-fog mt-3">
            Event {e.id.toString()}. Organizer <Addr a={e.organizer} />
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={`/event/${e.id}`} className="btn">
            Public page
          </Link>
          <Link to={`/scan/${e.id}`} className="btn btn-solid">
            Open the door scanner
          </Link>
        </div>
      </header>

      <div className="grid gap-3">
        {!isOrg && (
          <Note tone="warn">
            {wallet.account ? 'This wallet is not the organizer, so changes will be refused.' : 'Connect the organizer wallet to make changes.'}
          </Note>
        )}
        {e.info.cancelled ? (
          <Note tone="warn">
            This event is cancelled. Every door now turns passes away, sales and invites are closed for good, and every paid pass can be refunded below.
          </Note>
        ) : (
          ended && <Note>This event is over. Sales and invites are closed, and the ticket money can be withdrawn below.</Note>
        )}
      </div>

      <dl className="mt-8 grid grid-cols-2 lg:grid-cols-4 border-t-2 border-l-2 border-rail">
        {[
          ['Passes issued', `${fmtInt(e.info.issued)}${e.info.capacity ? ` of ${fmtInt(e.info.capacity)}` : ''}`],
          ['Checked in', fmtInt(e.info.attended)],
          ['In escrow', formatSum(e.info.revenue, e.info.currency)],
          ['Ends', relative(e.info.endsAt, now)],
        ].map(([k, v]) => (
          <div key={k} className="p-5 border-r-2 border-b-2 border-rail">
            <dt className="text-sm text-fog">{k}</dt>
            <dd className="t-sub text-2xl mt-1 t-num">{v}</dd>
          </div>
        ))}
      </dl>

      <FeedbackCtx.Provider value={{ where, tx, problem }}>
        <div className="mt-8 grid lg:grid-cols-2 gap-6">
          {!salesOver && (
            <>
              <Card id="send" title="Send passes" text="Free passes for guests, speakers and crew. Capacity still applies.">
                <Field label="Addresses" hint="One per line, or separated by commas. Up to 100.">
                  <textarea className="field t-mono text-sm" value={sendTo} onChange={(x) => setSendTo(x.target.value)} placeholder="0x…" />
                </Field>
                <div className="flex flex-wrap gap-3 items-center">
                  <select className="field w-40" value={sendTier} onChange={(x) => setSendTier(Number(x.target.value))}>
                    <option value={0}>General</option>
                    <option value={1}>VIP</option>
                  </select>
                  <button
                    className="btn btn-primary"
                    disabled={!!busy}
                    onClick={() => {
                      const { ok, bad } = parseAddresses(sendTo);
                      if (bad.length) return fail('send', badList(bad));
                      if (!ok.length) return fail('send', 'Add at least one address.');
                      if (ok.length > 100) return fail('send', 'Up to 100 addresses at a time.');
                      void act('send', async (w) => (await writeXeal(w, 'issue', [e.id, ok, sendTier])).hash);
                    }}
                  >
                    {busy === 'send' ? 'Sending…' : `Send ${sendCount || ''} ${sendCount === 1 ? 'pass' : 'passes'}`}
                  </button>
                </div>
              </Card>

              <Card
                id="invite"
                title="Invite links"
                text="Signed by your wallet, not sent to X Layer: no gas until a guest uses one. Each link admits one claim."
              >
                <div className="grid sm:grid-cols-3 gap-3">
                  <Field label="Type">
                    <select className="field" value={inv.tier} onChange={(x) => setInv({ ...inv, tier: Number(x.target.value) })}>
                      <option value={0}>General</option>
                      <option value={1}>VIP</option>
                    </select>
                  </Field>
                  <Field label={`Price (${cur.symbol})`}>
                    <input className="field t-num" value={inv.price} onChange={(x) => setInv({ ...inv, price: x.target.value })} />
                  </Field>
                  <Field label="Valid for days">
                    <input
                      className="field t-num"
                      value={inv.days}
                      onChange={(x) =>
                        setInv({
                          ...inv,
                          days: Number(x.target.value.replace(/\D/g, '') || 1),
                        })
                      }
                    />
                  </Field>
                </div>
                <Field label="Only for this address (optional)">
                  <input
                    className="field t-mono text-sm"
                    value={inv.to}
                    onChange={(x) => setInv({ ...inv, to: x.target.value })}
                    placeholder="Anyone with the link"
                  />
                </Field>
                <button className="btn justify-self-start" onClick={() => void makeInvite()}>
                  Sign an invite link
                </button>
                {link && (
                  <div className="grid gap-2">
                    <input readOnly className="field t-mono text-xs" value={link} onFocus={(x) => x.target.select()} />
                    <button className="btn btn-sm justify-self-start" onClick={() => copy(link)}>
                      {copied ? 'Copied' : 'Copy the link'}
                    </button>
                  </div>
                )}
              </Card>
            </>
          )}

          <Card
            id="doors"
            title="Doors"
            text={
              e.info.cancelled
                ? 'The event is cancelled, so every door turns every pass away.'
                : "From the first pass on, every door's rule is locked and no door can be added: buyers read the rules they get. You can always close a door, an emergency stop."
            }
          >
            <ul className="grid gap-3">
              {e.gates.map((g, i) => {
                const closed = g.closesAt !== 0n && now >= Number(g.closesAt);
                return (
                  <li key={i} className="flex flex-wrap justify-between gap-3 border-b-2 border-rail pb-3">
                    <span>
                      <span className="font-semibold">{gateName(e, i)}</span>
                      <span className="text-sm text-fog block">
                        {policyOf(g.cpu, g.circuitId)?.name ?? 'Custom'}, circuit {g.circuitId.toString()},{' '}
                        {e.info.cancelled || closed ? 'closed' : now >= Number(g.opensAt) ? 'open' : `opens ${relative(g.opensAt, now)}`}
                      </span>
                    </span>
                    {!closed && !e.info.cancelled && (
                      <button
                        className="btn btn-sm"
                        disabled={!!busy}
                        onClick={() => void act('doors', async (w) => (await writeXeal(w, 'closeGate', [e.id, i, 0n])).hash)}
                      >
                        Close now
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card id="staff" title="Staff" text="Staff wallets can scan and record entries at every door.">
            <Field label="Addresses">
              <textarea className="field t-mono text-sm" value={staffList} onChange={(x) => setStaffList(x.target.value)} placeholder="0x…" />
            </Field>
            <div className="flex gap-2">
              {[true, false].map((on) => (
                <button
                  key={String(on)}
                  className={`btn ${on ? 'btn-primary' : ''}`}
                  disabled={!!busy}
                  onClick={() => {
                    const { ok, bad } = parseAddresses(staffList);
                    if (bad.length) return fail('staff', badList(bad));
                    if (!ok.length) return fail('staff', 'Add at least one address.');
                    void act('staff', async (w) => (await writeXeal(w, 'setStaff', [e.id, ok, on])).hash);
                  }}
                >
                  {on ? 'Add as staff' : 'Remove'}
                </button>
              ))}
            </div>
          </Card>

          <Card id="announce" title="Announce" text="A message to every holder, recorded on X Layer.">
            <textarea className="field" maxLength={1000} value={note} onChange={(x) => setNote(x.target.value)} placeholder="Doors open at 18:30." />
            <button
              className="btn justify-self-start"
              disabled={!!busy || !note.trim()}
              onClick={() => void act('announce', async (w) => (await writeXeal(w, 'announce', [e.id, note.trim()])).hash)}
            >
              Publish the announcement
            </button>
          </Card>

          {!e.info.cancelled && (
            <Card id="revoke" title="Revoke a pass" text="A revoked pass fails every door. With a refund, its price is set aside for the holder.">
              <div className="flex flex-wrap gap-3 items-center">
                <input
                  className="field w-40 t-num"
                  placeholder="Pass number"
                  value={revokeId}
                  onChange={(x) => setRevokeId(x.target.value.replace(/\D/g, ''))}
                />
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="w-4 h-4 accent-[var(--c-signal)]"
                    checked={revokeRefund}
                    onChange={(x) => setRevokeRefund(x.target.checked)}
                  />
                  With a refund
                </label>
                <button
                  className="btn"
                  disabled={!!busy || !revokeId}
                  onClick={() => void act('revoke', async (w) => (await writeXeal(w, 'revoke', [BigInt(revokeId), revokeRefund])).hash)}
                >
                  Revoke
                </button>
              </div>
            </Card>
          )}

          {e.info.cancelled && (
            <Card
              id="refunds"
              title="Refund every buyer"
              text="The event is cancelled, so every paid pass can be refunded. Buyers can claim their own, or you can send them all from here."
            >
              {!refundable.data ? (
                refundable.error ? (
                  <Failure error={refundable.error} retry={refundable.reload} />
                ) : (
                  <Loading what="Counting paid passes" />
                )
              ) : refundable.data.length === 0 ? (
                <p className="text-sm">Every paid pass has been refunded.</p>
              ) : (
                <>
                  {toSend.length > 0 && (
                    <>
                      <p className="text-sm">
                        {plural(toSend.length, 'paid pass', 'paid passes')} to refund, {formatSum(owed, e.info.currency)} in all:{' '}
                        {plural(batches, 'transaction')} of up to 100.
                      </p>
                      <button className="btn btn-primary justify-self-start" disabled={!!busy} onClick={() => void refundAll()}>
                        {batch ? `Sending batch ${batch.k} of ${batch.of}…` : 'Send every refund'}
                      </button>
                    </>
                  )}
                  <p className="text-xs text-fog">
                    {refused.size > 0
                      ? `${plural(refused.size, 'wallet', 'wallets')} could not take the money, so ${
                          refused.size === 1 ? 'its pass stays' : 'those passes stay'
                        } refundable: the holder claims it from the pass page.`
                      : 'Smart-account wallets are refunded too. A wallet that cannot take the money (it refuses OKB, or a stablecoin has frozen it) is skipped instead of stopping the batch, and its pass stays refundable.'}
                  </p>
                </>
              )}
            </Card>
          )}

          <Card
            id={payout ? 'withdraw' : 'cancel'}
            title={payout ? 'Withdraw the revenue' : 'Cancel the event'}
            text={
              payout
                ? 'The event is over: take the ticket money, less the protocol fee.'
                : e.info.cancelled
                ? 'The event is cancelled. Its money only goes back to buyers.'
                : 'Cancelling opens full refunds for every paid pass. It cannot be undone.'
            }
          >
            {payout ? (
              <button
                className="btn btn-primary justify-self-start"
                disabled={!!busy || e.info.revenue === 0n}
                onClick={() => void act('withdraw', async (w) => (await writeXeal(w, 'withdraw', [e.id, w.account.address])).hash)}
              >
                Withdraw {formatAmount(e.info.revenue, e.info.currency)}
              </button>
            ) : (
              <button
                className="btn justify-self-start"
                disabled={!!busy || e.info.cancelled}
                onClick={() => {
                  if (window.confirm(`Cancel ${e.name}? Every paid pass becomes refundable. This cannot be undone.`))
                    void act('cancel', async (w) => (await writeXeal(w, 'cancelEvent', [e.id])).hash);
                }}
              >
                {e.info.cancelled ? 'Cancelled' : 'Cancel the event'}
              </button>
            )}
          </Card>
        </div>
      </FeedbackCtx.Provider>
    </Wrap>
  );
}

function Card({ id, title, text, children }: { id: string; title: string; text: string; children: React.ReactNode }) {
  const f = useContext(FeedbackCtx);
  const mine = f.where === id || (id === 'cancel' && f.where === 'withdraw') || (id === 'withdraw' && f.where === 'cancel');
  return (
    <section className="panel p-6 grid gap-4 content-start" aria-labelledby={`card-${id}`}>
      <div>
        <h2 id={`card-${id}`} className="t-sub text-xl">
          {title}
        </h2>
        <p className="text-sm text-fog mt-1.5">{text}</p>
      </div>
      {children}
      {mine && (
        <div>
          <TxStatus s={f.tx} done={DONE[id]} />
          {f.problem && <Note>{f.problem}</Note>}
        </div>
      )}
    </section>
  );
}

const FeedbackCtx = createContext<{
  where: string | null;
  tx: TxState;
  problem: string | null;
}>({ where: null, tx: { phase: 'idle' }, problem: null });
