import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { parseEther, type Address } from 'viem';
import { QR } from '../components/QR.tsx';
import { Scanner } from '../components/Scanner.tsx';
import { Seal } from '../components/Seal.tsx';
import { Verdict } from '../components/Verdict.tsx';
import { Addr, Chip, Failure, Loading, Note, PageHead, TxLink, TxStatus } from '../components/ui.tsx';
import { publicClient } from '../lib/chain/client.ts';
import { deployment } from '../lib/chain/config.ts';
import { decodeDoorCode, NO_CODE, parsePassNumber, type Presentation } from '../lib/chain/door.ts';
import { gateName, getEvent, isStaff, listEvents, policyOf, preview, readPassEvent, type Decision, type EventView } from '../lib/chain/reads.ts';
import { hasRelayer, relay } from '../lib/chain/relayer.ts';
import { CHECKIN_GAS, createScannerKey, returnLeftover, SCANNER_TOP_UP, scannerAddress, scannerWallet } from '../lib/chain/scanner.ts';
import { useTx, writeXeal } from '../lib/chain/tx.ts';
import { useWallet, WalletClosed } from '../lib/chain/wallet.tsx';
import { explain } from '../lib/errors.ts';
import { fmtInt, formatDay, formatOKB, plural, ZERO } from '../lib/format.ts';
import { useAsync, useCopy, useNow } from '../lib/hooks.ts';
import { factsUsed, parseRule } from '../lib/rules/expr.ts';
import { eventState } from './Events.tsx';

interface Read {
  passId: bigint;
  p: Presentation;
  decision?: Decision;
  error?: string;
  recorded?: { hash: string; block?: string };
}

interface KeyState {
  staff: boolean;
  balance: bigint;
  gasPrice: bigint;
  perEntry: bigint;
}

export default function Scan() {
  const { eventId } = useParams();
  if (!/^\d+$/.test(eventId ?? '')) return <PickEvent />;
  return <Door key={eventId} eventId={BigInt(eventId!)} />;
}

/** No event yet: the events whose doors are still to open, the ones this wallet runs first. */
function PickEvent() {
  const nav = useNavigate();
  const now = useNow(30_000);
  const wallet = useWallet();
  const [pick, setPick] = useState('');
  const list = useAsync(() => listEvents(), [], { enabled: !!deployment });
  const mine = (e: EventView) => !!wallet.account && e.organizer.toLowerCase() === wallet.account.toLowerCase();
  const open = (list.data ?? [])
    .filter((e) => !e.info.cancelled && now < Number(e.info.endsAt))
    .sort((a, b) => Number(mine(b)) - Number(mine(a)) || Number(a.info.startsAt - b.info.startsAt));

  return (
    <div className="mx-auto max-w-[1240px] px-5">
      <PageHead title="Door scanner">
        Pick the event at your door. Point this phone at a guest's live code: the door's circuit answers in a moment, and staff
        record the entry on X Layer.
      </PageHead>
      <div className="grid lg:grid-cols-[1fr_21rem] gap-8 items-start">
        <section aria-label="Events with doors still open">
          {!deployment ? <p className="text-fog">Xeal's contracts are not on X Layer mainnet yet, so there is nothing to read here.</p> : !list.data && !list.error && <Loading />}
          {!!list.error && !list.data && <Failure error={list.error} retry={list.reload} />}
          {list.data && open.length === 0 && (
            <p className="text-fog">
              No event has open doors right now.{' '}
              <Link className="link" to="/organize">
                Create one
              </Link>
              .
            </p>
          )}
          {open.length > 0 && (
            <ul className="border-t-2 border-rail">
              {open.map((e) => {
                const st = eventState(e, now);
                return (
                  <li key={e.id.toString()}>
                    <Link
                      to={`/scan/${e.id}`}
                      className="grid grid-cols-[1fr_auto] gap-4 py-4 px-1 border-b-2 border-rail hover:bg-deck transition-colors items-center"
                    >
                      <span className="min-w-0">
                        <span className="t-sub text-lg block truncate">{e.name}</span>
                        <span className="text-sm text-fog">
                          Event {e.id.toString()}, {formatDay(e.info.startsAt, e.data.tz)}, {plural(e.gates.length, 'door')}
                          {mine(e) ? ', yours' : ''}
                        </span>
                      </span>
                      <Chip on={st.on}>{st.label}</Chip>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <form
          className="panel p-6 grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (/^\d+$/.test(pick.trim())) nav(`/scan/${pick.trim()}`);
          }}
        >
          <label className="label" htmlFor="ev">
            Or type an event number
          </label>
          <input id="ev" className="field" inputMode="numeric" value={pick} onChange={(e) => setPick(e.target.value)} placeholder="For example 3" />
          <button className="btn btn-primary justify-self-start">Open the scanner</button>
          {deployment?.events?.judges && (
            <p className="text-sm text-fog">
              Judging?{' '}
              <Link className="link" to={`/scan/${deployment.events.judges}`}>
                Scan at the Judges' Door
              </Link>
              {hasRelayer() ? ': gas is on us there.' : '.'}
            </p>
          )}
        </form>
      </div>
    </div>
  );
}

function Door({ eventId }: { eventId: bigint }) {
  const ev = useAsync(() => getEvent(eventId), [eventId], { enabled: !!deployment });
  const wallet = useWallet();
  const isOrg = !!wallet.account && !!ev.data && wallet.account.toLowerCase() === ev.data.organizer.toLowerCase();
  const staff = useAsync(
    async () => isOrg || (await isStaff(eventId, wallet.account!)),
    [wallet.account, isOrg, eventId],
    { enabled: !!wallet.account && !!ev.data },
  );
  const isJudges = deployment?.events?.judges !== undefined && BigInt(deployment.events.judges) === eventId;
  const viaHelper = isJudges && hasRelayer();

  // This phone's door key: once it is staff and holds a little gas, it records entries with no popup.
  const [keyAddr, setKeyAddr] = useState<Address | null>(scannerAddress);
  const key = useAsync<KeyState>(
    async () => {
      const [on, balance, gasPrice] = await Promise.all([
        isStaff(eventId, keyAddr!),
        publicClient.getBalance({ address: keyAddr! }),
        publicClient.getGasPrice(),
      ]);
      return { staff: on, balance, gasPrice, perEntry: gasPrice * CHECKIN_GAS };
    },
    [keyAddr, eventId],
    { enabled: !!keyAddr && !!deployment && !viaHelper, refreshMs: 20_000 },
  );
  const keyReady = !viaHelper && !!keyAddr && !!key.data?.staff && key.data.balance >= key.data.perEntry;

  const [gate, setGate] = useState(0);
  const [read, setRead] = useState<Read | null>(null);
  const [manual, setManual] = useState('');
  const [auto, setAuto] = useState(true);
  const [counts, setCounts] = useState({ in: 0, out: 0 });
  const [tx, run] = useTx();
  const operator: Address = viaHelper ? ev.data?.organizer ?? ZERO : keyReady ? keyAddr! : staff.data ? wallet.account! : ZERO;
  const canRecord = viaHelper || keyReady || !!staff.data;

  const g = ev.data?.gates[gate];
  const pol = g ? policyOf(g.cpu, g.circuitId) : undefined;
  const used = useMemo(() => (pol ? [...factsUsed(parseRule(pol.rule))] : null), [pol]);

  async function handle(text: string) {
    if (!ev.data) return;
    const code = decodeDoorCode(text);
    const number = code ? null : parsePassNumber(text);
    if (!code && number === null) {
      setRead({ passId: 0n, p: NO_CODE, error: 'That is not a Xeal door code or a pass number.' });
      return;
    }
    const passId = code ? code.passId : number!;
    const p = code ? code.p : NO_CODE;
    setRead({ passId, p });
    try {
      const passEvent = await readPassEvent(passId);
      if (passEvent !== ev.data.id) {
        setRead({ passId, p, error: passEvent === 0n ? `There is no pass ${passId}.` : `Pass ${passId} is for another event (number ${passEvent}).` });
        setCounts((c) => ({ ...c, out: c.out + 1 }));
        return;
      }
      const decision = await preview(passId, gate, p, operator);
      setRead({ passId, p, decision });
      setCounts((c) => (decision.admitted ? { ...c, in: c.in + 1 } : { ...c, out: c.out + 1 }));
      if (decision.admitted && auto) await record(passId, p, decision);
    } catch (e) {
      setRead({ passId, p, error: explain(e) });
    }
  }

  async function record(passId: bigint, p: Presentation, decision: Decision) {
    try {
      if (viaHelper) {
        const r = await relay.checkIn(passId, gate, p);
        if (r.hash) setRead({ passId, p, decision, recorded: { hash: r.hash, block: r.block } });
        return;
      }
      // The door key first: no popup. A staff wallet is the fallback, one confirmation per entry.
      const w = keyReady ? scannerWallet() : staff.data ? await wallet.ensure() : null;
      if (!w) return;
      const receipt = await run(async () => (await writeXeal(w, 'checkIn', [passId, gate, p])).hash);
      if (receipt) setRead({ passId, p, decision, recorded: { hash: receipt.transactionHash, block: receipt.blockNumber.toString() } });
      if (keyReady) key.reload();
    } catch (e) {
      if (!(e instanceof WalletClosed)) setRead({ passId, p, decision, error: explain(e) });
    }
  }

  useEffect(() => setRead(null), [gate, eventId]);

  if (ev.error && !ev.data) return <div className="mx-auto max-w-[1240px] px-5"><Failure error={ev.error} retry={ev.reload} /></div>;
  if (!ev.data) return <div className="mx-auto max-w-[1240px] px-5">{deployment ? <Loading /> : <p className="text-fog">Xeal's contracts are not on X Layer mainnet yet, so there is nothing to read here.</p>}</div>;
  const e = ev.data;

  return (
    <div className="mx-auto max-w-[1240px] px-5">
      <PageHead title={`Scanning: ${e.name}`}>
        {viaHelper
          ? 'This is the Judges’ Door: entries are recorded by the gas helper, so any phone can be the scanner.'
          : keyReady
            ? 'This phone’s door key is staff for this event: admitted passes are checked in with no popup.'
            : staff.data
              ? 'You are staff for this event. Admitted passes are checked in from your wallet, one confirmation each, or set up a door key below.'
              : 'Anyone can ask a door. Only the organizer or staff can record an entry: connect as staff, or set up a door key below.'}
      </PageHead>

      <div className="grid lg:grid-cols-[1fr_1.1fr] gap-8 items-start">
        <div className="grid gap-4">
          <div role="radiogroup" aria-label="Door" className="flex flex-wrap gap-2">
            {e.gates.map((_, i) => (
              <button key={i} role="radio" aria-checked={gate === i} className={`btn btn-sm ${gate === i ? 'btn-solid' : ''}`} onClick={() => setGate(i)}>
                {gateName(e, i)}
              </button>
            ))}
          </div>
          <Scanner onCode={(t) => void handle(t)} />
          <form
            className="flex gap-2"
            onSubmit={(x) => {
              x.preventDefault();
              void handle(manual);
              setManual('');
            }}
          >
            <input className="field t-mono text-sm" value={manual} onChange={(x) => setManual(x.target.value)} placeholder="Paste a code, or type a pass number" aria-label="Pass code or pass number" autoComplete="off" spellCheck={false} />
            <button className="btn">Check</button>
          </form>
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" checked={auto} onChange={(x) => setAuto(x.target.checked)} className="w-4 h-4 accent-[var(--c-signal)]" />
            Record an entry as soon as the door admits
          </label>
          <p className="text-sm text-fog">
            This session: {fmtInt(counts.in)} admitted, {fmtInt(counts.out)} turned away. Door rule:{' '}
            {g && (
              <Link className="link" to={`/circuit/${g.cpu}/${g.circuitId}`}>
                {pol?.name ?? 'custom'}, circuit {g.circuitId.toString()}
              </Link>
            )}
          </p>
          {!viaHelper && !canRecord && (
            <Note>
              {wallet.account ? (
                <>This wallet is not staff for this event. The door still answers, but entries are not recorded.</>
              ) : (
                <>
                  <button className="link" onClick={wallet.openPicker}>
                    Connect as staff
                  </button>{' '}
                  to record entries. Without it the door still answers.
                </>
              )}
            </Note>
          )}
          {!viaHelper && (
            <DoorKey
              e={e}
              address={keyAddr}
              state={key.data}
              isOrg={isOrg}
              onCreate={() => setKeyAddr(createScannerKey())}
              onChanged={key.reload}
            />
          )}
        </div>

        <div className="lg:sticky lg:top-24">
          {!read ? (
            <div className="panel p-8 grid sm:grid-cols-[10rem_1fr] gap-6 items-center">
              <Seal bits={0} verdict="idle" className="w-full max-w-[10rem] h-auto" />
              <p className="text-fog">Waiting for a code. Box office: type the pass number to admit a guest without a phone, where the door's rule allows it.</p>
            </div>
          ) : read.error ? (
            <div className="panel p-6">
              <p className="t-sub text-xl">Could not check that</p>
              <p className="mt-2 text-fog">{read.error}</p>
            </div>
          ) : !read.decision ? (
            <div className="panel p-8 grid sm:grid-cols-[10rem_1fr] gap-6 items-center">
              <Seal bits={0} verdict="busy" className="w-full max-w-[10rem] h-auto" />
              <p className="text-fog">Asking circuit {g?.circuitId.toString()} about pass {read.passId.toString()}…</p>
            </div>
          ) : (
            <div className="grid gap-4">
              <Verdict
                answer={{ bits: read.decision.bits, admitted: read.decision.admitted, usedUp: read.decision.usedUp, uses: read.decision.uses }}
                table={pol ? BigInt(pol.table) : null}
                used={used}
                maxUses={g?.maxUses}
                door={`${gateName(e, gate)}, pass ${read.passId}`}
              />
              <div className="text-sm text-fog">
                Holder <Addr a={read.decision.holder} />.{' '}
                {read.recorded ? (
                  <>
                    Entry recorded{read.recorded.block ? ` in block ${fmtInt(BigInt(read.recorded.block))}` : ''}. <TxLink hash={read.recorded.hash} />
                  </>
                ) : read.decision.admitted ? (
                  canRecord && !auto && tx.phase !== 'wallet' && tx.phase !== 'pending' ? (
                    <button className="btn btn-sm btn-primary ml-2" onClick={() => void record(read.passId, read.p, read.decision!)}>
                      Record the entry
                    </button>
                  ) : tx.phase === 'wallet' ? (
                    keyReady ? 'Recording on X Layer…' : 'Confirm in your wallet.'
                  ) : tx.phase === 'pending' ? (
                    'Recording on X Layer…'
                  ) : tx.phase === 'error' ? (
                    `Not recorded: ${tx.error}`
                  ) : (
                    'Not recorded.'
                  )
                ) : (
                  'Nothing was sent.'
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Set up this phone's door key: shown as a QR so the organizer can send it gas from a phone wallet. */
function DoorKey(props: {
  e: EventView;
  address: Address | null;
  state?: KeyState;
  isOrg: boolean;
  onCreate: () => void;
  onChanged: () => void;
}) {
  const { e, address, state, isOrg } = props;
  const wallet = useWallet();
  const [copied, copy] = useCopy();
  const [tx, run, reset] = useTx();
  const [problem, setProblem] = useState<string | null>(null);
  const [doing, setDoing] = useState<'staff' | 'fund' | 'return' | null>(null);

  async function act(what: 'staff' | 'fund' | 'return') {
    if (!address) return;
    setProblem(null);
    reset();
    setDoing(what);
    try {
      if (what === 'return') {
        if (!state || !wallet.account) return;
        const to = wallet.account;
        const r = await run(async () => {
          const hash = await returnLeftover(to, state.balance, state.gasPrice);
          if (!hash) throw new Error('The key holds too little to pay for its own transfer.');
          return hash;
        });
        if (r) props.onChanged();
        return;
      }
      const w = await wallet.ensure();
      const r = await run(async () =>
        what === 'staff'
          ? (await writeXeal(w, 'setStaff', [e.id, [address], true])).hash
          : w.sendTransaction({ to: address, value: parseEther(SCANNER_TOP_UP) }),
      );
      if (r) props.onChanged();
    } catch (err) {
      if (!(err instanceof WalletClosed)) setProblem(explain(err));
    } finally {
      setDoing(null);
    }
  }

  if (!address) {
    return (
      <section className="panel p-6 grid gap-3" aria-labelledby="key-h">
        <h2 id="key-h" className="t-sub text-xl">
          Scan without popups
        </h2>
        <p className="text-sm text-fog">
          Give this phone its own door key. Once the organizer adds it as staff and sends it a little OKB, it records every entry
          itself: no wallet, no confirmation per guest. The key lives only in this browser and can do nothing but check passes in.
        </p>
        <button className="btn btn-primary justify-self-start" onClick={props.onCreate}>
          Make a door key
        </button>
      </section>
    );
  }

  const funded = !!state && state.balance >= state.perEntry;
  const entries = state && state.perEntry > 0n ? state.balance / state.perEntry : 0n;
  const topUpEntries = state && state.perEntry > 0n ? parseEther(SCANNER_TOP_UP) / state.perEntry : 0n;
  const leftover = !!state && state.balance > 21_000n * state.gasPrice * 2n;

  return (
    <section className="panel p-6 grid sm:grid-cols-[7.5rem_1fr] gap-5 items-start" aria-labelledby="key-h">
      <QR text={address} label={`This phone's door key, ${address}`} className="w-full max-w-[7.5rem] h-auto" />
      <div className="grid gap-3 min-w-0">
        <div>
          <h2 id="key-h" className="t-sub text-xl">
            {state?.staff && funded ? 'Door key ready' : 'This phone’s door key'}
          </h2>
          <p className="t-mono text-sm mt-1 break-all">{address}</p>
          <button className="btn btn-sm mt-2" onClick={() => copy(address)}>
            {copied ? 'Copied' : 'Copy the address'}
          </button>
        </div>
        <ul className="grid gap-1.5 text-sm">
          <li className={state?.staff ? '' : 'text-fog'}>
            {!state ? 'Reading X Layer…' : state.staff ? 'Staff for this event.' : 'Not staff yet: the organizer adds this address on the event’s manage page.'}
          </li>
          {state && (
            <li className={funded ? '' : 'text-fog'}>
              {funded
                ? `Holds ${formatOKB(state.balance)}: at least ${fmtInt(entries)} more ${entries === 1n ? 'entry' : 'entries'}.`
                : `Needs gas: send it ${SCANNER_TOP_UP} OKB, enough for at least ${fmtInt(topUpEntries)} entries.`}
            </li>
          )}
        </ul>
        {isOrg && state && (!state.staff || !funded) && (
          <div className="flex flex-wrap gap-2">
            {!state.staff && (
              <button className="btn btn-sm btn-primary" disabled={!!doing} onClick={() => void act('staff')}>
                {doing === 'staff' ? 'Adding…' : 'Make it staff'}
              </button>
            )}
            {!funded && (
              <button className="btn btn-sm" disabled={!!doing} onClick={() => void act('fund')}>
                {doing === 'fund' ? 'Sending…' : `Send it ${SCANNER_TOP_UP} OKB`}
              </button>
            )}
          </div>
        )}
        {tx.phase !== 'idle' && <TxStatus s={tx} />}
        {problem && <Note>{problem}</Note>}
        <p className="text-xs text-fog leading-relaxed">
          After the event, remove the key from staff.{' '}
          {leftover &&
            (wallet.account ? (
              <button className="link" disabled={!!doing} onClick={() => void act('return')}>
                Send its {formatOKB(state!.balance)} to your wallet.
              </button>
            ) : (
              'Connect a wallet here to take back the OKB it has left.'
            ))}
        </p>
      </div>
    </section>
  );
}
