import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { parseEventLogs, parseUnits, toHex, type Address } from 'viem';
import { TruthTable } from '../components/TruthTable.tsx';
import { Loading, Note, PageHead, TxStatus } from '../components/ui.tsx';
import { xealAbi } from '../lib/chain/abi.ts';
import { deployment, TAPEOUT } from '../lib/chain/config.ts';
import { listEvents, protocolFeeBps, shippedRules } from '../lib/chain/reads.ts';
import { useTx, writeXeal } from '../lib/chain/tx.ts';
import { useWallet, WalletClosed } from '../lib/chain/wallet.tsx';
import { explain } from '../lib/errors.ts';
import { CURRENCIES, currencyOf, formatDay, NOT_FOR_SALE, ZERO } from '../lib/format.ts';
import { useAsync } from '../lib/hooks.ts';
import { eventState, priceLine } from './Events.tsx';

interface DoorDraft {
  name: string;
  rule: string; // a shipped rule's slug, or 'custom'
  custom: string;
  opensBefore: number; // minutes before the start
  maxUses: number;
}

const pad = (n: number) => n.toString().padStart(2, '0');
function toLocalInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function defaultStart(): Date {
  const d = new Date(Date.now() + 14 * 86400_000);
  d.setHours(19, 0, 0, 0);
  return d;
}

export default function Organize() {
  const wallet = useWallet();
  const nav = useNavigate();
  const rules = shippedRules();
  const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [f, setF] = useState(() => {
    const s = defaultStart();
    return {
      name: '',
      tagline: '',
      description: '',
      venue: '',
      city: '',
      tz: browserTz,
      start: toLocalInput(s),
      end: toLocalInput(new Date(s.getTime() + 4 * 3600_000)),
      currency: ZERO as Address,
      price: '0',
      sellVip: false,
      vip: '',
      capacity: '',
      perWallet: '',
      resale: false,
    };
  });
  const [doors, setDoors] = useState<DoorDraft[]>([{ name: 'Main door', rule: 'one-entry', custom: '', opensBefore: 60, maxUses: 0 }]);
  const [problem, setProblem] = useState<string | null>(null);
  const [tx, run] = useTx();
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const setDoor = (i: number, d: Partial<DoorDraft>) => setDoors((ds) => ds.map((x, j) => (j === i ? { ...x, ...d } : x)));

  const mine = useAsync(
    async () => {
      const all = await listEvents(100);
      const me = wallet.account!.toLowerCase();
      return all.filter((e) => e.organizer.toLowerCase() === me || e.info.creator.toLowerCase() === me);
    },
    [wallet.account],
    { enabled: !!wallet.account && !!deployment },
  );

  const fee = useAsync(protocolFeeBps, [], { enabled: !!deployment });
  const tables = useMemo(
    () => doors.map((d) => rules.find((r) => r.policy.slug === d.rule)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doors],
  );

  async function create(ev: React.FormEvent) {
    ev.preventDefault();
    setProblem(null);
    try {
      const cur = currencyOf(f.currency);
      const startsAt = BigInt(Math.floor(new Date(f.start).getTime() / 1000));
      const endsAt = BigInt(Math.floor(new Date(f.end).getTime() / 1000));
      if (!f.name.trim()) throw new Error('Give the event a name.');
      if (!(endsAt > startsAt)) throw new Error('The end must be after the start.');
      const price = parseUnits(f.price.trim() || '0', cur.decimals);
      const vipPrice = f.sellVip ? parseUnits(f.vip.trim() || '0', cur.decimals) : NOT_FOR_SALE;
      const gates = doors.map((d, i) => {
        const id = d.rule === 'custom' ? d.custom.trim() : String(deployment!.rules[d.rule]);
        if (!/^\d+$/.test(id)) throw new Error(`Door ${i + 1}: enter the circuit number of its rule.`);
        return {
          cpu: TAPEOUT.cpu0,
          circuitId: BigInt(id),
          maxUses: Math.max(0, Math.min(255, Math.floor(d.maxUses || 0))),
          opensAt: startsAt - BigInt(Math.max(0, Math.floor(d.opensBefore || 0)) * 60),
          closesAt: 0n,
        };
      });
      const data = {
        v: 1,
        tagline: f.tagline.trim() || undefined,
        description: f.description.trim() || undefined,
        venue: f.venue.trim() || undefined,
        city: f.city.trim() || undefined,
        tz: f.tz,
        doors: doors.map((d, i) => d.name.trim() || `Door ${i + 1}`),
        tiers: f.sellVip ? ['General', 'VIP'] : ['General'],
      };
      const config = {
        startsAt,
        endsAt,
        currency: f.currency,
        price,
        vipPrice,
        capacity: Number(f.capacity || 0),
        maxPerWallet: Number(f.perWallet || 0),
        transferable: f.resale,
        inviteSigner: ZERO,
      };
      const w = await wallet.ensure();
      const receipt = await run(async () => (await writeXeal(w, 'createEvent', [f.name.trim(), config, gates, toHex(new TextEncoder().encode(JSON.stringify(data)))])).hash);
      if (receipt) {
        const log = parseEventLogs({ abi: xealAbi, logs: receipt.logs, eventName: 'EventCreated' })[0];
        if (log) nav(`/organize/${log.args.eventId}`);
      }
    } catch (e) {
      if (!(e instanceof WalletClosed)) setProblem(explain(e));
    }
  }

  return (
    <div className="mx-auto max-w-[1240px] px-5">
      <PageHead title="Organize an event">
        Name it, set the price, and give every door a rule. One transaction puts it on X Layer; from then on the doors run themselves.
      </PageHead>

      {wallet.account && (
        <section className="mb-14">
          <h2 className="t-head text-2xl">Your events</h2>
          {mine.data ? (
            mine.data.length === 0 ? (
              <p className="text-fog mt-3">None yet.</p>
            ) : (
              <ul className="mt-4 border-t-2 border-rail">
                {mine.data.map((e) => (
                  <li key={e.id.toString()}>
                    <Link to={`/organize/${e.id}`} className="grid sm:grid-cols-[1fr_auto_auto] gap-4 py-4 border-b-2 border-rail hover:bg-deck px-1">
                      <span className="font-semibold">{e.name}</span>
                      <span className="text-sm text-fog">
                        {formatDay(e.info.startsAt, e.data.tz)}, {priceLine(e)}
                      </span>
                      <span className="text-sm">{eventState(e, Date.now() / 1000).label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <Loading what="Finding your events" />
          )}
        </section>
      )}

      <form onSubmit={(e) => void create(e)} className="grid lg:grid-cols-[1fr_22rem] gap-10 items-start">
        <div className="grid gap-10">
          <fieldset className="grid gap-5">
            <legend className="t-head text-2xl mb-4">The event</legend>
            <Field label="Name" hint="Up to 64 characters. Shown on every pass.">
              <input className="field" maxLength={64} required value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Night market, Saturday" />
            </Field>
            <Field label="One line about it">
              <input className="field" maxLength={140} value={f.tagline} onChange={(e) => set('tagline', e.target.value)} />
            </Field>
            <Field label="Description">
              <textarea className="field" maxLength={2000} value={f.description} onChange={(e) => set('description', e.target.value)} />
            </Field>
            <div className="grid sm:grid-cols-2 gap-5">
              <Field label="Venue">
                <input className="field" value={f.venue} onChange={(e) => set('venue', e.target.value)} />
              </Field>
              <Field label="City">
                <input className="field" value={f.city} onChange={(e) => set('city', e.target.value)} />
              </Field>
              <Field label="Starts" hint={`Your local time (${browserTz}).`}>
                <input type="datetime-local" className="field" required value={f.start} onChange={(e) => set('start', e.target.value)} />
              </Field>
              <Field label="Ends">
                <input type="datetime-local" className="field" required value={f.end} onChange={(e) => set('end', e.target.value)} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="grid gap-5">
            <legend className="t-head text-2xl mb-4">Passes</legend>
            <div className="grid sm:grid-cols-3 gap-5">
              <Field label="Paid in">
                <select className="field" value={f.currency} onChange={(e) => set('currency', e.target.value as Address)}>
                  {CURRENCIES.map((c) => (
                    <option key={c.address} value={c.address}>
                      {c.symbol}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="General price" hint="0 means free.">
                <input className="field t-num" inputMode="decimal" value={f.price} onChange={(e) => set('price', e.target.value)} />
              </Field>
              <Field label="How many" hint="Empty means no limit.">
                <input className="field t-num" inputMode="numeric" value={f.capacity} onChange={(e) => set('capacity', e.target.value.replace(/\D/g, ''))} />
              </Field>
            </div>
            <div className="grid sm:grid-cols-3 gap-5 items-end">
              <label className="flex items-center gap-3 font-semibold min-h-12">
                <input type="checkbox" className="w-5 h-5 accent-[var(--c-signal)]" checked={f.sellVip} onChange={(e) => set('sellVip', e.target.checked)} />
                Sell VIP passes
              </label>
              {f.sellVip ? (
                <Field label="VIP price">
                  <input className="field t-num" inputMode="decimal" value={f.vip} onChange={(e) => set('vip', e.target.value)} />
                </Field>
              ) : (
                <span className="hint sm:col-span-1">VIP passes can still be sent or invited.</span>
              )}
              <Field label="Per wallet" hint="Empty means no limit.">
                <input className="field t-num" inputMode="numeric" value={f.perWallet} onChange={(e) => set('perWallet', e.target.value.replace(/\D/g, ''))} />
              </Field>
            </div>
            <label className="flex items-start gap-3">
              <input type="checkbox" className="w-5 h-5 mt-0.5 accent-[var(--c-signal)]" checked={f.resale} onChange={(e) => set('resale', e.target.checked)} />
              <span>
                <span className="font-semibold">Allow resale</span>
                <span className="block hint mt-1">Off by default: passes stay with whoever got them, which stops scalping.</span>
              </span>
            </label>
          </fieldset>

          <fieldset className="grid gap-4">
            <legend className="t-head text-2xl mb-4">Doors</legend>
            {doors.map((d, i) => (
              <div key={i} className="panel p-5 grid gap-4">
                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label={`Door ${i + 1}`}>
                    <input className="field" value={d.name} onChange={(e) => setDoor(i, { name: e.target.value })} />
                  </Field>
                  <Field label="Rule">
                    <select className="field" value={d.rule} onChange={(e) => setDoor(i, { rule: e.target.value })}>
                      {rules.map((r) => (
                        <option key={r.policy.slug} value={r.policy.slug}>
                          {r.policy.name}
                        </option>
                      ))}
                      <option value="custom">My own circuit</option>
                    </select>
                  </Field>
                </div>
                {d.rule === 'custom' ? (
                  <Field label="Circuit number on processor 0" hint="Write and tape out a rule in the Rule Lab, then put its number here.">
                    <input className="field t-num" inputMode="numeric" value={d.custom} onChange={(e) => setDoor(i, { custom: e.target.value.replace(/\D/g, '') })} />
                  </Field>
                ) : (
                  <p className="text-sm text-fog">
                    {rules.find((r) => r.policy.slug === d.rule)?.policy.rule}
                  </p>
                )}
                <div className="grid sm:grid-cols-3 gap-4 items-end">
                  <Field label="Opens, minutes before start">
                    <input className="field t-num" inputMode="numeric" value={d.opensBefore} onChange={(e) => setDoor(i, { opensBefore: Number(e.target.value.replace(/\D/g, '') || 0) })} />
                  </Field>
                  <Field label="Entries per pass" hint="0 means no cap.">
                    <input className="field t-num" inputMode="numeric" value={d.maxUses} onChange={(e) => setDoor(i, { maxUses: Number(e.target.value.replace(/\D/g, '') || 0) })} />
                  </Field>
                  {doors.length > 1 && (
                    <button type="button" className="btn btn-sm justify-self-start" onClick={() => setDoors((ds) => ds.filter((_, j) => j !== i))}>
                      Remove this door
                    </button>
                  )}
                </div>
              </div>
            ))}
            {doors.length < 8 && (
              <button
                type="button"
                className="btn justify-self-start"
                onClick={() => setDoors((ds) => [...ds, { name: `Door ${ds.length + 1}`, rule: 're-entry', custom: '', opensBefore: 0, maxUses: 0 }])}
              >
                Add a door
              </button>
            )}
          </fieldset>
        </div>

        <aside className="lg:sticky lg:top-24 grid gap-4">
          <div className="panel p-6">
            <p className="t-sub text-xl">{f.name.trim() || 'Your event'}</p>
            <p className="text-sm text-fog mt-1">
              {doors.length} {doors.length === 1 ? 'door' : 'doors'}, {f.price === '0' || !f.price ? 'free' : `${f.price} ${currencyOf(f.currency).symbol}`}
            </p>
            {tables[0] && (
              <div className="mt-5">
                <p className="text-sm text-fog mb-2">{doors[0].name || 'Door 1'}: who gets in</p>
                <TruthTable table={BigInt(tables[0].policy.table)} />
              </div>
            )}
            <button className="btn btn-primary w-full mt-2" disabled={tx.phase === 'wallet' || tx.phase === 'pending'}>
              Create the event
            </button>
            {!wallet.account && <p className="text-xs text-fog mt-3">Your wallet opens when you tap. Creating costs a little gas on X Layer.</p>}
            <TxStatus s={tx} done="Created." />
            {problem && <div className="mt-3"><Note>{problem}</Note></div>}
          </div>
          <p className="text-sm text-fog">
            Ticket money is held by the contract until the event ends.
            {fee.data !== undefined && ` A ${fee.data / 100}% protocol fee is taken when you withdraw, fixed at creation. Free events pay nothing.`}
          </p>
        </aside>
      </form>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      {children}
      {hint && <span className="hint block mt-1.5">{hint}</span>}
    </label>
  );
}
