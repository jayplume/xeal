import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Hex } from 'viem';
import { Seal, type Verdict as SealVerdict } from '../components/Seal.tsx';
import { Ticket } from '../components/Ticket.tsx';
import { Verdict } from '../components/Verdict.tsx';
import { Addr, Failure, Loading, Note, PageHead, TxLink } from '../components/ui.tsx';
import { APP_URL, ONCHAIN_COPY, TAPEOUT, deployment } from '../lib/chain/config.ts';
import { deviceAccount, present, type Presentation } from '../lib/chain/door.ts';
import { getEvent, getPass, gateName, passesOf, passStatus, policyOf, preview, recentPasses, usesAt, type Decision, type PassView } from '../lib/chain/reads.ts';
import { hasRelayer, relay } from '../lib/chain/relayer.ts';
import { useTx, writeXeal } from '../lib/chain/tx.ts';
import { useWallet, WalletClosed } from '../lib/chain/wallet.tsx';
import { syncClock } from '../lib/clock.ts';
import { explain } from '../lib/errors.ts';
import { fmtInt, relative } from '../lib/format.ts';
import { useAsync, useNow } from '../lib/hooks.ts';
import { useLiveCode } from '../lib/live.ts';
import { factsUsed, parseRule } from '../lib/rules/expr.ts';

interface Entry {
  at: number;
  text: string;
  hash?: Hex | string;
  gas?: string;
  block?: string;
  quiet?: boolean;
}

interface ScanState {
  gate: number;
  label: string;
  passId: bigint;
  phase: 'asking' | 'decided' | 'recording' | 'recorded' | 'failed';
  decision?: Decision;
  hash?: Hex;
  block?: string;
  gas?: string;
  error?: string;
}

type Admitted = { passId: bigint; gate: number; p: Presentation };
const ADMITTED = `xeal.try.admitted.${deployment?.xeal ?? 'none'}`;

/** The code the last door accepted, kept for this tab so the screenshot trick survives a reload. */
function loadAdmitted(): Admitted | null {
  try {
    const j = JSON.parse(sessionStorage.getItem(ADMITTED) ?? 'null');
    if (!j) return null;
    return {
      passId: BigInt(j.passId),
      gate: Number(j.gate),
      p: { device: j.p.device, validUntil: BigInt(j.p.validUntil), delegation: j.p.delegation, ts: BigInt(j.p.ts), code: j.p.code },
    };
  } catch {
    return null;
  }
}

function saveAdmitted(a: Admitted) {
  try {
    sessionStorage.setItem(ADMITTED, JSON.stringify(a, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
  } catch {
    /* private mode: the trick just needs a fresh admission */
  }
}

export default function Try() {
  const judgesId = deployment?.events?.judges ? BigInt(deployment.events.judges) : null;
  const device = useMemo(() => deviceAccount(), []);
  const wallet = useWallet();
  const now = useNow(5000);

  const ev = useAsync(() => getEvent(judgesId!), [judgesId], { enabled: !!judgesId });
  const [reloadKey, setReloadKey] = useState(0);
  const mine = useAsync(
    async () => {
      const ids = await passesOf(device.address);
      const views = await Promise.all(ids.map(getPass));
      return views.filter((p) => p.info.eventId === judgesId).sort((a, b) => Number(a.id - b.id));
    },
    [device.address, judgesId, reloadKey],
    { enabled: !!judgesId },
  );
  const recent = useAsync(() => recentPasses(judgesId!, 6), [judgesId, reloadKey], { enabled: !!judgesId, refreshMs: 15_000 });
  const helper = useAsync(() => relay.info(), [], { enabled: hasRelayer() });
  // A helper serving another contract (a stale deploy) would sign for the wrong door: treat it as down.
  const helperUp =
    hasRelayer() &&
    !helper.error &&
    helper.data?.ok !== false &&
    (!helper.data || helper.data.xeal?.toLowerCase() === deployment?.xeal.toLowerCase());

  const [selected, setSelected] = useState<bigint | null>(null);
  const passes = mine.data ?? [];
  const current: PassView | null = passes.find((p) => p.id === selected) ?? passes[0] ?? null;
  const vipPass = passes.find((p) => p.info.tier !== 0);
  const live = useLiveCode(current?.id, current?.holder);

  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [log, setLog] = useState<Entry[]>([]);
  const [scan, setScan] = useState<ScanState | null>(null);
  const [lastAdmitted, setLastAdmitted] = useState<Admitted | null>(loadAdmitted);
  const [claimTx, runClaim] = useTx();
  const note = (e: Entry) => setLog((l) => [e, ...l].slice(0, 12));

  async function getPassFree(tier: 0 | 1) {
    setBusy(tier === 0 ? 'pass' : 'vip');
    setProblem(null);
    try {
      const r = await relay.pass(device.address, tier);
      const id = BigInt(r.passId);
      note(
        r.hash
          ? { at: Date.now(), text: `Pass ${id} issued to this browser (${tier ? 'VIP' : 'General'})`, hash: r.hash, block: r.block }
          : { at: Date.now(), text: `You already hold pass ${id}`, quiet: true },
      );
      setSelected(id);
      setReloadKey((k) => k + 1);
    } catch (e) {
      setProblem(explain(e));
    } finally {
      setBusy(null);
    }
  }

  async function getPassWithWallet() {
    if (!judgesId) return;
    setProblem(null);
    try {
      const w = await wallet.ensure();
      const receipt = await runClaim(async () => (await writeXeal(w, 'claim', [judgesId, 0, device.address, 1n], 0n)).hash);
      if (receipt) {
        note({ at: Date.now(), text: 'Pass claimed with your wallet for this browser', hash: receipt.transactionHash, block: receipt.blockNumber.toString() });
        setReloadKey((k) => k + 1);
      }
    } catch (e) {
      if (!(e instanceof WalletClosed)) setProblem(explain(e));
    }
  }

  async function scanAt(gate: number, mode: 'live' | 'replay' = 'live') {
    if (!current || !ev.data) return;
    const label = gateName(ev.data, gate);
    setProblem(null);
    setScan({ gate, label, passId: current.id, phase: 'asking' });
    try {
      await syncClock();
      const p = mode === 'replay' && lastAdmitted?.passId === current.id ? lastAdmitted.p : await present(current.id, current.holder);
      // The door's answer first, for free: the same call a scanner makes before it records an entry.
      const d = await preview(current.id, gate, p, ev.data.organizer);
      setScan({ gate, label, passId: current.id, phase: 'decided', decision: d });
      if (!d.admitted) {
        note({ at: Date.now(), text: `${label}: no entry for pass ${current.id}. Nothing was sent.`, quiet: true });
        return;
      }
      if (!helperUp) return;
      setScan({ gate, label, passId: current.id, phase: 'recording', decision: d });
      const r = await relay.checkIn(current.id, gate, p);
      if (!r.hash) {
        setScan({ gate, label, passId: current.id, phase: 'decided', decision: { ...d, ...r.decision } });
        return;
      }
      const admitted = { passId: current.id, gate, p };
      setLastAdmitted(admitted);
      saveAdmitted(admitted);
      setScan({ gate, label, passId: current.id, phase: 'recorded', decision: d, hash: r.hash, block: r.block, gas: r.gasUsed });
      note({ at: Date.now(), text: `${label}: pass ${current.id} admitted and checked in`, hash: r.hash, block: r.block, gas: r.gasUsed });
      setReloadKey((k) => k + 1);
    } catch (e) {
      setScan((s) => (s ? { ...s, phase: 'failed', error: explain(e) } : s));
    }
  }

  if (!judgesId) return <NotReady />;
  if (ev.error && !ev.data) return <Wrap><Failure error={ev.error} retry={ev.reload} /></Wrap>;
  if (!ev.data) return <Wrap><Loading what="Opening the Judges' Door" /></Wrap>;
  const e = ev.data;

  return (
    <Wrap>
      <PageHead title="The Judges' Door">
        A live event on X Layer, open now. Get a pass, show its live code, and let a TapeOut circuit decide if you get in.{' '}
        {helperUp ? 'Gas is on us: no wallet needed.' : ONCHAIN_COPY ? 'This copy talks only to X Layer, so you bring the wallet.' : ''}
      </PageHead>

      <div className="grid lg:grid-cols-[23rem_1fr] gap-8 items-start">
        {/* ── The pass ── */}
        <aside className="lg:sticky lg:top-24 grid gap-3">
          <Ticket
            event={e.name}
            passId={current?.id}
            tier={current?.info.tier}
            status={current ? passStatus(current) : undefined}
            live={current ? ['Valid', 'Entered'].includes(passStatus(current)) : false}
            code={live.code}
            codeError={live.error}
            holderLine={
              current ? (
                <>
                  Held by this browser's key <Addr a={device.address} />
                </>
              ) : undefined
            }
            empty="Get a pass to see its live code."
            emptyAction={
              // On a phone the steps are below the fold: put the first action where the eye lands.
              !current && !(mine.loading && !mine.data) ? (
                <button
                  className="btn btn-primary lg:hidden"
                  onClick={() => void (helperUp ? getPassFree(0) : getPassWithWallet())}
                  disabled={!!busy}
                >
                  {busy === 'pass' ? 'Issuing on X Layer…' : helperUp ? 'Get a free pass' : 'Claim with a wallet'}
                </button>
              ) : undefined
            }
          />
          {passes.length > 1 && (
            <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Your passes">
              {passes.map((p) => (
                <button
                  key={p.id.toString()}
                  role="tab"
                  aria-selected={current?.id === p.id}
                  onClick={() => setSelected(p.id)}
                  className={`btn btn-sm ${current?.id === p.id ? 'btn-solid' : ''}`}
                >
                  {p.info.tier ? 'VIP' : 'General'} #{p.id.toString()}
                </button>
              ))}
            </div>
          )}
        </aside>

        <div className="grid gap-12 min-w-0">
          {/* ── 1. Get a pass ── */}
          <Step n={1} title="Get a pass">
            {mine.loading && !mine.data ? (
              <Loading what="Looking for your passes" />
            ) : current ? (
              <p className="text-fog max-w-xl">
                You hold pass {current.id.toString()}. It lives in this browser as a key, so there is no wallet, no seed phrase and no
                gas to think about. Clearing this site's data deletes the key and the pass with it: fine for a demo, and for a real
                event you would claim to your own wallet.{' '}
                <Link to={`/pass/${current.id}`} className="link">
                  Open the pass
                </Link>
              </p>
            ) : (
              <div className="grid gap-4 max-w-xl">
                <p className="text-fog">One tap issues a real pass on X Layer to a key that lives in this browser.</p>
                {helperUp ? (
                  <button className="btn btn-primary btn-lg justify-self-start" onClick={() => void getPassFree(0)} disabled={!!busy}>
                    {busy === 'pass' ? 'Issuing on X Layer…' : 'Get a free pass'}
                  </button>
                ) : (
                  <>
                    <Note>
                      {ONCHAIN_COPY ? (
                        <>
                          This copy runs straight from X Layer and calls no server, so the gas helper is not here. Claim the same free
                          pass with a wallet: it costs only gas (about 0.00001 OKB).
                          {APP_URL && (
                            <>
                              {' '}
                              Or get it gas-free on the{' '}
                              <a className="link" href={`${APP_URL}/#/try`}>
                                web copy
                              </a>
                              .
                            </>
                          )}
                        </>
                      ) : (
                        'The gas helper is offline right now. You can claim the same free pass with a wallet: it costs only gas (about 0.00001 OKB).'
                      )}
                    </Note>
                    <button className="btn btn-primary btn-lg justify-self-start" onClick={() => void getPassWithWallet()}>
                      Claim with a wallet
                    </button>
                    {claimTx.phase !== 'idle' && <p className="text-sm text-fog">{claimTx.phase === 'error' ? claimTx.error : 'Working…'}</p>}
                  </>
                )}
              </div>
            )}
            {problem && <p className="mt-4 border-l-4 border-steel pl-3 text-sm">{problem}</p>}
          </Step>

          {/* ── 2. Walk to a door ── */}
          <Step n={2} title="Walk to a door">
            <p className="text-fog max-w-2xl">
              Each door runs its own circuit. Scanning asks the door first, for free. Only when the circuit admits does staff record the
              entry, in one X Layer transaction.
            </p>
            <div className="mt-6 border-t-2 border-rail">
              {e.gates.map((g, i) => {
                const pol = policyOf(g.cpu, g.circuitId);
                return (
                  <div key={i} className="grid md:grid-cols-[1fr_auto] gap-4 py-5 border-b-2 border-rail items-center">
                    <div className="min-w-0">
                      <p className="t-sub text-xl">{gateName(e, i)}</p>
                      <p className="text-sm text-fog mt-1">
                        <Link to={`/circuit/${g.cpu}/${g.circuitId}`} className="link">
                          {pol?.name ?? 'Custom rule'}, circuit {g.circuitId.toString()}
                        </Link>
                        {g.maxUses ? `, at most ${g.maxUses} entries per pass` : ''}
                      </p>
                      {pol && <p className="t-mono text-fog mt-2 break-words">{pol.rule}</p>}
                    </div>
                    <button
                      className="btn"
                      disabled={!current || (scan !== null && ['asking', 'recording'].includes(scan.phase))}
                      onClick={() => void scanAt(i)}
                    >
                      Scan me here
                    </button>
                  </div>
                );
              })}
            </div>
            {scan && <ScanResult scan={scan} event={e} />}
          </Step>

          {/* ── 3. Try to cheat ── */}
          <Step n={3} title="Now try to cheat">
            <p className="text-fog max-w-2xl">
              A door that only checks a picture can be fooled. These are the tricks a circuit stops, measured live on X Layer.
            </p>
            <div className="mt-5 grid sm:grid-cols-2 gap-3">
              <Trick
                title="Show an old screenshot"
                text="Replays the exact code the front door already accepted."
                disabled={!current || !lastAdmitted || lastAdmitted.passId !== current.id}
                hint={current && lastAdmitted?.passId !== current.id ? 'Get this pass admitted at a door first.' : undefined}
                onClick={() => void scanAt(lastAdmitted?.gate ?? 0, 'replay')}
              />
              <Trick
                title="Go through the front door twice"
                text="A fresh code, but the pass has already been in."
                disabled={!current || usesAt(current.info, 0) === 0}
                hint={current && usesAt(current.info, 0) === 0 ? 'Go through the front door once first.' : undefined}
                onClick={() => void scanAt(0)}
              />
              <Trick
                title="Walk into the VIP lounge"
                text="With a general pass."
                disabled={!current || current.info.tier !== 0}
                hint={current && current.info.tier !== 0 ? 'Switch to a general pass above the code.' : undefined}
                onClick={() => void scanAt(1)}
              />
              <Trick
                title="Get a VIP pass"
                text={vipPass ? `You hold VIP pass ${vipPass.id}. Switch to it above the code.` : 'Then the lounge lets you in.'}
                disabled={!!vipPass || !helperUp || !current || busy === 'vip'}
                onClick={() => void getPassFree(1)}
                action={busy === 'vip' ? 'Issuing…' : 'Get VIP'}
              />
            </div>
          </Step>

          {/* ── What happened ── */}
          <section>
            <h2 className="t-head text-2xl">What happened on X Layer</h2>
            {log.length === 0 ? (
              <p className="text-fog mt-3">Your passes and entries will be listed here with their transactions.</p>
            ) : (
              <ol className="mt-4 border-t-2 border-rail">
                {log.map((l) => (
                  <li key={l.at + l.text} className="py-3 border-b-2 border-rail grid sm:grid-cols-[1fr_auto] gap-x-6 gap-y-1">
                    <span className={l.quiet ? 'text-fog' : ''}>{l.text}</span>
                    <span className="text-sm text-fog t-num">
                      {l.block && `block ${fmtInt(BigInt(l.block))}`}
                      {l.gas && `, ${fmtInt(BigInt(l.gas))} gas`} {l.hash && <TxLink hash={l.hash} />}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section>
            <h2 className="t-head text-2xl">Latest passes at this door</h2>
            {recent.data ? (
              <ul className="mt-4 grid sm:grid-cols-2 gap-x-8">
                {recent.data.map((r) => (
                  <li key={r.id.toString()} className="py-2.5 border-b-2 border-rail flex justify-between gap-4">
                    <Link to={`/pass/${r.id}`} className="link">
                      Pass {r.id.toString()}
                      {r.info.tier ? ', VIP' : ''}
                    </Link>
                    <span className="text-fog text-sm">
                      {r.info.firstEntryAt ? `entered ${relative(r.info.firstEntryAt, now)}` : `issued ${relative(r.info.issuedAt, now)}`}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Loading />
            )}
            <p className="mt-4 text-sm text-fog">
              Event {e.id.toString()}, organized by <Addr a={e.organizer} />: the gas helper itself. Circuits run on TapeOut processor{' '}
              <Addr a={TAPEOUT.cpu0} />.
            </p>
          </section>
        </div>
      </div>
    </Wrap>
  );
}

function Wrap({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-[1240px] px-5">{children}</div>;
}

function NotReady() {
  return (
    <Wrap>
      <PageHead title="The Judges' Door">
        Xeal's contracts are not on X Layer mainnet yet, so the Judges' Door is not open here. You can still{' '}
        <Link to="/rules" className="text-chalk underline underline-offset-2">
          write a door rule and check every case
        </Link>
        .
      </PageHead>
    </Wrap>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex items-baseline gap-4">
        <span className="t-display text-[2rem] text-signal t-num leading-none" aria-hidden>
          {n}
        </span>
        <h2 className="t-head text-[1.9rem]">{title}</h2>
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function Trick(props: { title: string; text: string; disabled?: boolean; hint?: string; onClick: () => void; action?: string }) {
  return (
    <div className="border-2 border-rail p-5 flex flex-col gap-3">
      <p className="t-sub text-lg">{props.title}</p>
      <p className="text-fog text-sm flex-1">{props.text}</p>
      <button className="btn btn-sm justify-self-start self-start" disabled={props.disabled} onClick={props.onClick}>
        {props.action ?? 'Try it'}
      </button>
      {props.disabled && props.hint && <p className="text-xs text-fog">{props.hint}</p>}
    </div>
  );
}

function ScanResult({ scan, event }: { scan: ScanState; event: Awaited<ReturnType<typeof getEvent>> }) {
  const gate = event.gates[scan.gate];
  const pol = gate ? policyOf(gate.cpu, gate.circuitId) : undefined;
  const used = useMemo(() => (pol ? [...factsUsed(parseRule(pol.rule))] : null), [pol]);
  const [shown, setShown] = useState(0);
  const d = scan.decision;

  // The facts click into place one by one before the verdict lands.
  useEffect(() => {
    setShown(0);
    if (!d) return;
    let i = 0;
    const t = setInterval(() => {
      i++;
      setShown(i);
      if (i >= 8) clearInterval(t);
    }, 65);
    return () => clearInterval(t);
  }, [d, scan.passId, scan.gate, scan.phase === 'asking']);

  const bits = d ? d.bits & ((1 << shown) - 1) : 0;
  const settled = d && shown >= 8;
  const verdict: SealVerdict = !settled ? 'busy' : d.admitted ? 'admit' : 'deny';

  // Bring the door's answer into view when a scan starts (on a phone it sits below the buttons).
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scan.phase !== 'asking') return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    box.current?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [scan.phase, scan.gate, scan.passId]);

  return (
    <div ref={box} className="mt-8 panel p-5 md:p-7 grid md:grid-cols-[14rem_1fr] gap-6 items-start scroll-mt-24 scroll-mb-6" aria-live="polite">
      <div className="max-w-[14rem] mx-auto w-full">
        <Seal bits={bits} verdict={verdict} used={used} className="w-full h-auto" />
        <p className="text-center text-sm text-fog mt-2">
          {scan.label}, pass {scan.passId.toString()}
        </p>
      </div>
      <div className="min-w-0">
        {scan.phase === 'failed' ? (
          <p className="border-l-4 border-steel pl-3">{scan.error}</p>
        ) : settled ? (
          <>
            <Verdict
              answer={{ bits: d.bits, admitted: d.admitted, usedUp: d.usedUp, uses: d.uses }}
              table={pol ? BigInt(pol.table) : null}
              used={used}
              maxUses={gate?.maxUses}
              compact
            />
            <p className="mt-4 text-sm text-fog">
              {scan.phase === 'recording' && 'Admitted. Staff is recording the entry on X Layer…'}
              {scan.phase === 'recorded' && (
                <>
                  Checked in on X Layer in block {fmtInt(BigInt(scan.block!))}
                  {scan.gas && `, ${fmtInt(BigInt(scan.gas))} gas`}. <TxLink hash={scan.hash} />
                </>
              )}
              {scan.phase === 'decided' &&
                (d.admitted
                  ? ONCHAIN_COPY
                    ? 'The circuit admits this pass. Entries here are recorded by the gas helper, a server this on-chain copy does not call.'
                    : 'The circuit admits this pass. Recording the entry needs the gas helper, which is offline.'
                  : `Circuit ${gate?.circuitId} on X Layer said no. A door that says no sends nothing, so no gas was spent.`)}
            </p>
          </>
        ) : (
          <p className="text-fog">Measuring the eight facts and asking circuit {gate?.circuitId.toString()}…</p>
        )}
      </div>
    </div>
  );
}
