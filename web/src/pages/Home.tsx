import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Circuit } from '../components/Circuit.tsx';
import { isLocal } from '../components/Layout.tsx';
import { Seal, type Verdict } from '../components/Seal.tsx';
import { TruthTable } from '../components/TruthTable.tsx';
import { CountUp } from '../components/ui.tsx';
import { HAS_RELAYER, ONCHAIN_COPY, TAPEOUT, deployment } from '../lib/chain/config.ts';
import { POLICY_NETLISTS } from '../lib/chain/deployments.gen.ts';
import { evalRule, getStats, shippedRules } from '../lib/chain/reads.ts';
import { useAsync } from '../lib/hooks.ts';
import { FACTS } from '../lib/rules/facts.ts';
import { decodeNetlist, evalNet, netFromRefs } from '../lib/rules/nand.ts';
import { factsUsed, parseRule } from '../lib/rules/expr.ts';

const START = 0b0001_1111; // valid, open, live code, holder's phone, staff scan: One entry admits.

function playIntro(): boolean {
  try {
    if (sessionStorage.getItem('xeal.intro')) return false;
    sessionStorage.setItem('xeal.intro', '1');
  } catch {
    /* ignore */
  }
  return true;
}

export function Home() {
  const [intro] = useState(playIntro);
  const rules = shippedRules();
  const oneEntry = rules.find((r) => r.policy.slug === 'one-entry');
  // Before launch there is no circuit on chain to ask, so the door runs the same netlist in the browser and says so.
  const policy = oneEntry?.policy ?? POLICY_NETLISTS.find((p) => p.slug === 'one-entry');
  const net = useMemo(() => (policy ? netFromRefs(decodeNetlist(policy.netlist)) : null), [policy]);
  const used = useMemo(() => (oneEntry ? [...factsUsed(parseRule(oneEntry.policy.rule))] : null), [oneEntry]);
  const table = oneEntry ? BigInt(oneEntry.policy.table) : 0n;

  const [bits, setBits] = useState(START);
  const [focus, setFocus] = useState<number | null>(null);
  const [answer, setAnswer] = useState<{ bits: number; admit: boolean; ms: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // Every change of a fact asks the real circuit on X Layer (a free eth_call), exactly as a door would.
  useEffect(() => {
    if (!oneEntry) return;
    let alive = true;
    setBusy(true);
    const t = setTimeout(
      async () => {
        try {
          const r = await evalRule(TAPEOUT.cpu0, oneEntry.id, bits);
          if (alive) {
            setAnswer({ bits, admit: r.admit, ms: r.ms });
            setFailed(false);
          }
        } catch {
          if (alive) setFailed(true);
        } finally {
          if (alive) setBusy(false);
        }
      },
      answer ? 90 : intro ? 1150 : 200,
    );
    return () => {
      alive = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bits, oneEntry?.id]);

  const fresh = answer && answer.bits === bits;
  const local = net ? evalNet(net, bits) : null;
  const verdict: Verdict = !oneEntry && local !== null ? (local ? 'admit' : 'deny') : !fresh ? (busy ? 'busy' : 'idle') : answer.admit ? 'admit' : 'deny';
  const toggle = (b: number) => setBits((x) => x ^ (1 << b));
  const stats = useAsync(getStats, [], { refreshMs: 20_000, enabled: !!deployment });

  return (
    <>
      {/* ───────── Hero: a real door, live ───────── */}
      <section className="mx-auto max-w-[1240px] px-5 pt-10 md:pt-16">
        <div className="grid lg:grid-cols-[1.12fr_1fr] gap-10 lg:gap-6 items-center">
          <div className="lg:pr-6">
            <h1 className={`t-display text-[clamp(2.25rem,6.4vw,5.6rem)] ${intro ? 'reveal' : ''}`}>
              <span className="reveal-line">
                <span>Every door</span>
              </span>{' '}
              <span className="reveal-line">
                <span>is a circuit.</span>
              </span>
            </h1>
            <div className={intro ? 'reveal-after' : undefined}>
            <p className="mt-7 text-[1.2rem] leading-relaxed text-fog max-w-[34rem]">
              Xeal passes are checked at the door by <span className="text-chalk">TapeOut circuits on X Layer</span>. Read the exact
              rule before you buy. Nobody can change it after, not even the organizer.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link to={deployment ? '/try' : '/rules'} className="btn btn-primary btn-lg">
                {deployment ? "Walk through the Judges' Door" : 'Write a door rule'}
              </Link>
              {oneEntry && (
                <Link to={`/circuit/${TAPEOUT.cpu0}/${oneEntry.id}`} className="btn btn-lg">
                  Read a door rule
                </Link>
              )}
            </div>
            <p className="mt-4 text-sm text-fog">
              {!deployment
                ? 'Passes and doors need Xeal’s contracts, which are not on X Layer mainnet yet. Rules work now, in your browser.'
                : HAS_RELAYER
                ? 'No wallet needed. Gas is on us.'
                : ONCHAIN_COPY
                  ? 'This copy is served from X Layer itself. A free pass costs only gas here, about 0.00001 OKB.'
                  : 'A free pass costs only gas, about 0.00001 OKB.'}
            </p>
            </div>
          </div>

          <div className="relative">
            <div className="grid sm:grid-cols-[minmax(0,1fr)_14.5rem] gap-6 items-center">
              <div className="mx-auto w-full max-w-[25rem]">
                <Seal
                  bits={bits}
                  verdict={verdict}
                  intro={intro}
                  focus={focus}
                  used={used}
                  onNotch={toggle}
                  onFocus={setFocus}
                  className="w-full h-auto"
                  label="The One entry door. Each notch is a fact; click one to flip it."
                />
              </div>
              <div>
                <div className="min-h-[5.6rem]" aria-live="polite">
                  <p className="text-sm text-fog">The One entry door says</p>
                  <p className={`t-display text-[2.6rem] mt-1 ${verdict === 'deny' ? 'text-fog' : ''}`}>
                    {verdict === 'admit' ? 'Admit' : verdict === 'deny' ? 'No entry' : failed ? 'Offline' : '…'}
                  </p>
                </div>
                <ul className="mt-3 grid gap-1" aria-label="Facts at the door">
                  {FACTS.map((f) => {
                    const on = ((bits >> f.bit) & 1) === 1;
                    return (
                      <li key={f.key}>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={on}
                          onClick={() => toggle(f.bit)}
                          onMouseEnter={() => setFocus(f.bit)}
                          onMouseLeave={() => setFocus(null)}
                          onFocus={() => setFocus(f.bit)}
                          onBlur={() => setFocus(null)}
                          className="w-full flex items-center gap-3 py-1.5 text-left group"
                        >
                          <span
                            className={`w-[1.15rem] h-[1.15rem] shrink-0 border-2 transition-colors ${
                              on ? 'bg-signal border-signal' : 'border-rail group-hover:border-fog'
                            }`}
                            aria-hidden
                          />
                          <span className={`text-[0.96rem] font-semibold ${on ? '' : 'text-fog'}`}>{f.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>
            <p className="mt-6 text-sm text-fog min-h-[2.6rem]">
              {oneEntry ? (
                failed ? (
                  'X Layer is not answering right now. The rule still holds: try again in a moment.'
                ) : fresh ? (
                  <>
                    Answered by circuit {oneEntry.id.toString()} on {isLocal ? 'a local X Layer fork' : 'X Layer'} in{' '}
                    {Math.round(answer.ms)} ms
                    {local !== null && local === answer.admit && ', the same answer as its netlist simulated in this browser'}.
                  </>
                ) : (
                  'Asking the circuit on X Layer…'
                )
              ) : (
                'Xeal is not on X Layer mainnet yet, so this door is computed in your browser.'
              )}
            </p>
          </div>
        </div>
      </section>

      {/* ───────── The eight facts ───────── */}
      <section className="mx-auto max-w-[1240px] px-5 mt-28">
        <div className="grid lg:grid-cols-[22rem_1fr] gap-10">
          <div>
            <h2 className="t-head text-[2.4rem]">What a door measures</h2>
            <p className="mt-4 text-fog leading-relaxed">
              At every scan the Xeal contract measures eight facts and packs them into one byte. That byte is the input of the door's
              circuit. The circuit's answer is the verdict: nothing else is consulted.
            </p>
          </div>
          <ol className="grid sm:grid-cols-2 border-t-2 border-rail">
            {FACTS.map((f) => (
              <li key={f.key} className="border-b-2 border-rail py-5 sm:odd:pr-8 sm:even:pl-8 sm:even:border-l-2">
                <div className="flex items-baseline gap-3">
                  <span className="t-mono text-fog">in {f.bit}</span>
                  <h3 className="t-sub text-xl">{f.question}</h3>
                </div>
                <p className="mt-2 text-fog text-[0.96rem]">{f.detail}</p>
                <p className="mt-2 text-[0.82rem] text-steel font-semibold">{f.atScan ? 'Measured at the scan' : 'A fact about the pass'}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ───────── Rule, table, circuit ───────── */}
      {oneEntry && net && (
        <section className="mx-auto max-w-[1240px] px-5 mt-28">
          <h2 className="t-head text-[2.4rem] max-w-3xl">One rule, three ways to read it</h2>
          <p className="mt-4 text-fog max-w-2xl leading-relaxed">
            The flips you make above run through the same circuit below. A rule is written as words, checked as a table of all 256
            cases, and taped out as NAND gates that TapeOut runs on X Layer.
          </p>
          <div className="mt-10 grid lg:grid-cols-[1fr_1.25fr] gap-6">
            <div className="panel p-6">
              <p className="text-sm text-fog">The rule, as words</p>
              <p className="t-mono text-[1rem] mt-3 leading-relaxed text-chalk">{oneEntry.policy.rule}</p>
              <div className="rule-line my-6" />
              <p className="text-sm text-fog mb-3">As a table: every case, decided in advance</p>
              <TruthTable table={table} current={bits} onPick={setBits} />
            </div>
            <div className="panel p-6 flex flex-col">
              <p className="text-sm text-fog">As a circuit: {oneEntry.policy.gates} NAND gates, live</p>
              <div className="flex-1 grid-paper mt-4 p-3 flex items-center">
                <Circuit net={net} bits={bits} className="w-full h-auto" />
              </div>
              <p className="mt-4 text-sm text-fog leading-relaxed">
                Each gate is a reference to TapeOut's one-gate NAND circuit {TAPEOUT.nandCell.toString()}, so the rule burns no
                transistor tokens: it was taped out for the processor's fee alone. Circuit {oneEntry.id.toString()} can never be
                edited.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* ───────── Shipped rules ───────── */}
      {rules.length > 0 && (
        <section className="mx-auto max-w-[1240px] px-5 mt-28">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <h2 className="t-head text-[2.4rem]">Seven door rules, ready</h2>
              <p className="mt-4 text-fog max-w-2xl">
                Taped out once on processor 0 and shared by every event. Organizers can also write their own.
              </p>
            </div>
            <Link to="/rules" className="btn">
              Write a rule
            </Link>
          </div>
          <div className="mt-8 border-t-2 border-rail">
            {rules.map((r) => (
              <Link
                key={r.policy.slug}
                to={`/circuit/${TAPEOUT.cpu0}/${r.id}`}
                className="grid md:grid-cols-[13rem_1fr_7rem_7rem] gap-x-6 gap-y-1 py-5 border-b-2 border-rail hover:bg-deck transition-colors px-1 md:items-baseline"
              >
                <span className="t-sub text-xl">{r.policy.name}</span>
                <span className="t-mono text-fog leading-relaxed">{r.policy.rule}</span>
                <span className="text-sm text-fog t-num">{r.policy.gates} gates</span>
                <span className="text-sm t-num md:text-right">Circuit {r.id.toString()}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ───────── Live numbers ───────── */}
      {deployment && (
        <section className="mx-auto max-w-[1240px] px-5 mt-28">
          <div className="grid md:grid-cols-[1fr_auto] gap-6 items-end">
            <h2 className="t-head text-[2.4rem]">On X Layer right now</h2>
            <Link to="/proof" className="btn">
              Check every contract
            </Link>
          </div>
          <dl className="mt-8 grid grid-cols-2 lg:grid-cols-4 border-t-2 border-l-2 border-rail">
            {[
              ['Events', stats.data?.events],
              ['Passes issued', stats.data?.passes],
              ['People checked in', stats.data?.attended],
              ['Doors, each a circuit', stats.data?.doors],
            ].map(([k, v]) => (
              <div key={k as string} className="border-r-2 border-b-2 border-rail p-6">
                <dt className="text-sm text-fog">{k}</dt>
                <dd className="t-display text-[2.8rem] mt-2 t-num">{v === undefined ? '–' : <CountUp value={v as number} />}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {/* ───────── Organizers ───────── */}
      <section className="mx-auto max-w-[1240px] px-5 mt-28">
        <div className="panel p-8 md:p-12 grid lg:grid-cols-[1fr_1.3fr] gap-10">
          <div>
            <h2 className="t-head text-[2.4rem]">Run an event on it</h2>
            <p className="mt-4 text-fog leading-relaxed">
              Create an event, pick a rule for each door, sell or send passes. The doors run themselves on X Layer.
            </p>
            <p className="mt-4 text-fog leading-relaxed">
              Free events cost only gas. On paid passes Xeal keeps {((stats.data?.feeBps ?? 200) / 100).toString()}% of the revenue you
              withdraw; the contract caps that at 5%, and each event keeps the fee it was created with.
            </p>
            <Link to="/organize" className="btn btn-solid btn-lg mt-8">
              Create an event
            </Link>
          </div>
          <ul className="grid sm:grid-cols-2 gap-x-8 gap-y-6">
            {[
              ['Money waits in escrow', 'Ticket revenue unlocks when the event ends. Cancel before then and every buyer is refunded, one by one or all at once.'],
              ['Door phones, no popups', 'Any phone becomes a scanner with its own door key. Staff confirm nothing per guest, and guests never pay to get in.'],
              ['Invites cost nothing', 'Invite links are signed offline. One link, one pass, no gas until it is used.'],
              ['Owned by a circuit', 'Hand an event to a TapeOut circuit NFT: whoever holds the circuit runs the event.'],
              ['OKB or dollars', 'Price passes in OKB, USD₮0 or USDC on X Layer.'],
              ['Passes drawn on chain', 'Each pass is an NFT whose picture X Layer draws itself, with its live status.'],
            ].map(([h, p]) => (
              <li key={h}>
                <h3 className="t-sub text-lg">{h}</h3>
                <p className="text-fog text-[0.95rem] mt-1.5 leading-relaxed">{p}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}
