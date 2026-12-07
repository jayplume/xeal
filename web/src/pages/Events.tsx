import { Link } from 'react-router-dom';
import { Failure, Loading, PageHead } from '../components/ui.tsx';
import { deployment } from '../lib/chain/config.ts';
import { listEvents, type EventView } from '../lib/chain/reads.ts';
import { formatAmount, formatDay, fmtInt, NOT_FOR_SALE, relative } from '../lib/format.ts';
import { useAsync, useNow } from '../lib/hooks.ts';

export function eventState(e: EventView, now: number): { label: string; on: boolean } {
  if (e.info.cancelled) return { label: 'Cancelled', on: false };
  if (now >= Number(e.info.endsAt)) return { label: 'Ended', on: false };
  if (now >= Number(e.info.startsAt)) return { label: 'On now', on: true };
  return { label: `Starts ${relative(e.info.startsAt, now)}`, on: false };
}

export function priceLine(e: EventView): string {
  const g = e.info.price;
  const v = e.info.vipPrice;
  if (g === NOT_FOR_SALE && v === NOT_FOR_SALE) return 'Invite only';
  if (g === NOT_FOR_SALE) return `VIP ${formatAmount(v, e.info.currency)}`;
  return formatAmount(g, e.info.currency);
}

export default function Events() {
  const now = useNow(30_000);
  const list = useAsync(() => listEvents(), [], { enabled: !!deployment, refreshMs: 30_000 });
  return (
    <div className="mx-auto max-w-[1240px] px-5">
      <PageHead
        title="Events"
        aside={
          <Link to="/organize" className="btn btn-solid">
            Create an event
          </Link>
        }
      >
        Every event here lives on X Layer. Each door names the TapeOut circuit that will check your pass, so you can read the rule
        before you buy.
      </PageHead>
      {!deployment && (
        <p className="text-fog">
          Xeal's contracts are not on X Layer mainnet yet, so there are no events to show. You can still{' '}
          <Link to="/rules" className="text-chalk underline underline-offset-2">
            write a door rule and check every case
          </Link>
          .
        </p>
      )}
      {!!list.error && !list.data && <Failure error={list.error} retry={list.reload} />}
      {deployment && !list.data && !list.error && <Loading />}
      {list.data && list.data.length === 0 && <p className="text-fog">No events yet. Create the first one.</p>}
      {list.data && list.data.length > 0 && (
        <ul className="border-t-2 border-rail">
          {list.data.map((e) => {
            const st = eventState(e, now);
            const tz = e.data.tz;
            return (
              <li key={e.id.toString()}>
                <Link
                  to={`/event/${e.id}`}
                  className="grid grid-cols-[4.5rem_1fr] md:grid-cols-[6rem_1fr_12rem_10rem] gap-x-6 gap-y-2 py-6 border-b-2 border-rail hover:bg-deck transition-colors px-1"
                >
                  <div className="row-span-2 md:row-span-1">
                    <p className="t-display text-[2.1rem] leading-none t-num">{formatDay(e.info.startsAt, tz).split(' ')[0]}</p>
                    <p className="text-fog font-semibold mt-1">{formatDay(e.info.startsAt, tz).split(' ')[1]}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="t-head text-[1.6rem]">{e.name}</p>
                    {e.data.tagline && <p className="text-fog mt-1">{e.data.tagline}</p>}
                    <p className="text-sm text-fog mt-2">
                      {[e.data.venue, e.data.city].filter(Boolean).join(', ') || 'Venue not set'}
                    </p>
                  </div>
                  <div className="text-sm md:text-right">
                    <p className="font-semibold">{priceLine(e)}</p>
                    <p className="text-fog mt-1 t-num">
                      {fmtInt(e.info.issued)}
                      {e.info.capacity ? ` of ${fmtInt(e.info.capacity)}` : ''}{' '}
                      {e.info.capacity === 1 || (!e.info.capacity && e.info.issued === 1) ? 'pass' : 'passes'}, {e.gates.length}{' '}
                      {e.gates.length === 1 ? 'door' : 'doors'}
                    </p>
                  </div>
                  <div className="md:text-right">
                    <span
                      className={`inline-flex h-7 px-2.5 items-center text-[0.8rem] font-bold border-2 ${
                        st.on ? 'bg-signal border-signal text-signal-ink' : 'border-rail text-fog'
                      }`}
                    >
                      {st.label}
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
