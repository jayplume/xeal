import { Link } from 'react-router-dom';
import type { Address } from 'viem';
import { Failure, Loading, PageHead } from '../components/ui.tsx';
import { deployment } from '../lib/chain/config.ts';
import { deviceAddress } from '../lib/chain/door.ts';
import { getPass, passesOf, passStatus, type PassView } from '../lib/chain/reads.ts';
import { useWallet } from '../lib/chain/wallet.tsx';
import { formatDay, short } from '../lib/format.ts';
import { useAsync } from '../lib/hooks.ts';

async function load(who: Address | null): Promise<PassView[]> {
  if (!who) return [];
  const ids = await passesOf(who);
  return (await Promise.all(ids.map(getPass))).sort((a, b) => Number(b.id - a.id));
}

export default function MyPasses() {
  const wallet = useWallet();
  const dev = deviceAddress();
  const here = useAsync(() => load(dev), [dev], { enabled: !!deployment });
  const mine = useAsync(() => load(wallet.account ?? null), [wallet.account], { enabled: !!deployment && !!wallet.account });
  return (
    <div className="mx-auto max-w-[1240px] px-5">
      <PageHead title="My passes">Passes held by this browser, and by your wallet when it is connected.</PageHead>
      <Group title="In this browser" note={dev ? `Key ${short(dev)}` : 'No key yet'} q={here} empty={<>None yet. <Link to="/try" className="link">Get one at the Judges' Door</Link>.</>} />
      {wallet.account ? (
        <Group title="In your wallet" note={short(wallet.account)} q={mine} empty={<>None yet. <Link to="/events" className="link">Find an event</Link>.</>} />
      ) : (
        <section className="mt-12">
          <h2 className="t-head text-2xl">In your wallet</h2>
          <p className="text-fog mt-3">
            <button className="link" onClick={wallet.openPicker}>
              Connect a wallet
            </button>{' '}
            to list the passes it holds.
          </p>
        </section>
      )}
    </div>
  );
}

function Group({ title, note, q, empty }: { title: string; note: string; q: ReturnType<typeof useAsync<PassView[]>>; empty: React.ReactNode }) {
  return (
    <section className="mt-12 first:mt-0">
      <div className="flex items-baseline gap-4">
        <h2 className="t-head text-2xl">{title}</h2>
        <span className="t-mono text-fog">{note}</span>
      </div>
      {!!q.error && !q.data && <Failure error={q.error} retry={q.reload} />}
      {!deployment ? <p className="text-fog">Xeal's contracts are not on X Layer mainnet yet, so there is nothing to read here.</p> : !q.data && !q.error && <Loading />}
      {q.data && q.data.length === 0 && <p className="text-fog mt-3">{empty}</p>}
      {q.data && q.data.length > 0 && (
        <ul className="mt-4 border-t-2 border-rail">
          {q.data.map((p) => {
            const st = passStatus(p);
            return (
              <li key={p.id.toString()}>
                <Link to={`/pass/${p.id}`} className="grid grid-cols-[5rem_1fr_auto] gap-4 items-center py-4 border-b-2 border-rail hover:bg-deck px-1">
                  <span className="t-display text-2xl t-num">#{p.id.toString()}</span>
                  <span className="min-w-0">
                    <span className="font-semibold block truncate">{p.event.name}</span>
                    <span className="text-sm text-fog">
                      {p.info.tier ? 'VIP' : 'General'}, {formatDay(p.event.info.startsAt, p.event.data.tz)}
                    </span>
                  </span>
                  <span
                    className={`h-7 px-2.5 inline-flex items-center text-[0.8rem] font-bold border-2 ${
                      st === 'Valid' || st === 'Entered' ? 'bg-signal border-signal text-signal-ink' : 'border-rail text-fog'
                    }`}
                  >
                    {st}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
