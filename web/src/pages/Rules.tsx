import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { parseEventLogs } from 'viem';
import { Circuit } from '../components/Circuit.tsx';
import { TruthTable } from '../components/TruthTable.tsx';
import { Bits, Note, PageHead, TxStatus } from '../components/ui.tsx';
import { tapeAbi } from '../lib/chain/abi.ts';
import { TAPEOUT, deployment } from '../lib/chain/config.ts';
import { shippedRules, tapeoutFee } from '../lib/chain/reads.ts';
import { useTx } from '../lib/chain/tx.ts';
import { useWallet, WalletClosed } from '../lib/chain/wallet.tsx';
import { explain } from '../lib/errors.ts';
import { formatOKB, fmtInt } from '../lib/format.ts';
import { useAsync } from '../lib/hooks.ts';
import { FACTS } from '../lib/rules/facts.ts';
import { exprTable, factsUsed, formatRule, minimize, parseRule, RuleSyntaxError, type Expr } from '../lib/rules/expr.ts';
import { compile, encodeRefNetlist, evalNet, gateDepths, GAS_PER_REF_GATE } from '../lib/rules/nand.ts';

const MAX_GATES = 160;

export default function Rules() {
  const rules = shippedRules();
  const [text, setText] = useState('valid and open and fresh and holder and (staff or vip) and not returning');
  const [bits, setBits] = useState(0b0000_1111);
  const fee = useAsync(() => tapeoutFee(), [], { enabled: !!deployment });
  const wallet = useWallet();
  const [tx, run] = useTx();
  const [taped, setTaped] = useState<{ id: bigint; netlist: string } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const parsed = useMemo((): { e: Expr } | { err: RuleSyntaxError } => {
    try {
      return { e: parseRule(text) };
    } catch (err) {
      return { err: err instanceof RuleSyntaxError ? err : new RuleSyntaxError(String(err), 0) };
    }
  }, [text]);
  const e = 'e' in parsed ? parsed.e : null;
  const table = useMemo(() => (e ? exprTable(e) : 0n), [e]);
  const net = useMemo(() => (e ? compile(e) : null), [e]);
  const netlist = useMemo(() => (net ? encodeRefNetlist(net) : null), [net]);
  const depth = net ? Math.max(1, ...gateDepths(net)) : 0;
  const used = e ? [...factsUsed(e)] : [];
  const existing = rules.find((r) => netlist && r.policy.netlist.toLowerCase() === netlist.toLowerCase());
  const tooBig = !!net && net.gates.length > MAX_GATES;
  const admits = net ? evalNet(net, bits) : false;
  const mine = taped && netlist && taped.netlist === netlist ? taped : null;

  function flip(x: number) {
    setText(formatRule(minimize(table ^ (1n << BigInt(x)))));
    setBits(x);
  }

  async function tapeOut() {
    if (!netlist || !net || fee.data === undefined) return;
    setProblem(null);
    try {
      const w = await wallet.ensure();
      const receipt = await run(() =>
        w.writeContract({
          address: TAPEOUT.cpu0,
          abi: tapeAbi,
          functionName: 'tapeout',
          args: [netlist, 8, 1],
          value: fee.data!,
          account: w.account,
          chain: w.chain,
        }),
      );
      if (receipt) {
        const mint = parseEventLogs({ abi: tapeAbi, logs: receipt.logs, eventName: 'Transfer' }).find(
          (l) => l.address.toLowerCase() === TAPEOUT.cpu0.toLowerCase(),
        );
        if (mint) setTaped({ id: mint.args.tokenId, netlist });
      }
    } catch (err) {
      if (!(err instanceof WalletClosed)) setProblem(explain(err));
    }
  }

  return (
    <div className="mx-auto max-w-[1240px] px-5">
      <PageHead title="Write a door rule">
        Type who gets in, in plain words. Xeal checks every case, turns the rule into NAND gates, and you can tape it out on X Layer
        as your own circuit, then use it at any door.
      </PageHead>

      <div className="grid lg:grid-cols-[1fr_1fr] gap-8 items-start">
        <div className="grid gap-6 min-w-0">
          <div>
            <label htmlFor="rule" className="label">
              The rule
            </label>
            <textarea
              id="rule"
              spellCheck={false}
              className="field t-mono !text-[0.95rem] min-h-[7.5rem]"
              value={text}
              onChange={(x) => setText(x.target.value)}
              aria-invalid={!e}
              aria-describedby="rule-help"
            />
            <p id="rule-help" className="hint mt-2 min-h-[2.6rem]">
              {'err' in parsed ? (
                <span className="text-chalk">
                  {parsed.err.message}
                  {text.length > 0 && ` (at character ${parsed.err.at + 1})`}
                </span>
              ) : (
                <>Use and, or, not and brackets. Click any square of the table to flip that case: the rule rewrites itself.</>
              )}
            </p>
          </div>

          <div>
            <p className="label">Start from a rule that ships with Xeal</p>
            <div className="flex flex-wrap gap-2">
              {rules.map((r) => (
                <button key={r.policy.slug} className={`btn btn-sm ${r.policy.rule === text ? 'btn-solid' : ''}`} onClick={() => setText(r.policy.rule)}>
                  {r.policy.name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="label">The eight facts you can use</p>
            <ul className="border-t-2 border-rail">
              {FACTS.map((f) => (
                <li key={f.key} className="grid grid-cols-[6.5rem_1fr_auto] gap-3 py-2.5 border-b-2 border-rail items-baseline">
                  <button className="t-mono text-left text-signal hover:underline" onClick={() => setText((t) => (t.trim() ? `${t.trim()} and ${f.key}` : f.key))}>
                    {f.key}
                  </button>
                  <span className="text-sm text-fog">{f.question}</span>
                  <span className={`text-xs font-semibold ${used.includes(f.bit) ? 'text-chalk' : 'text-fog/60'}`}>{used.includes(f.bit) ? 'used' : ''}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="grid gap-6 min-w-0">
          <div className="panel p-6">
            <div className="flex items-baseline justify-between gap-4">
              <p className="t-sub text-lg">Every case</p>
              <p className="text-sm text-fog t-num">{e ? `${fmtInt(countOnes(table))} of 256 admitted` : ''}</p>
            </div>
            <div className="mt-4">{e ? <TruthTable table={table} current={bits} onPick={flip} /> : <div className="aspect-square bg-deck-2" />}</div>
          </div>

          <div className="panel p-6">
            <div className="flex items-baseline justify-between gap-4">
              <p className="t-sub text-lg">Test it</p>
              <Bits bits={bits} used={used} />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {FACTS.map((f) => {
                const on = ((bits >> f.bit) & 1) === 1;
                return (
                  <button
                    key={f.key}
                    role="switch"
                    aria-checked={on}
                    onClick={() => setBits((b) => b ^ (1 << f.bit))}
                    className={`btn btn-sm ${on ? 'btn-primary' : ''}`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
            <p className="t-display text-4xl mt-5">{e ? (admits ? 'Admit' : 'No entry') : '…'}</p>
          </div>
        </div>
      </div>

      {net && (
        <section className="mt-12 panel p-6 md:p-8">
          <div className="grid md:grid-cols-[1fr_auto] gap-6 items-start">
            <div>
              <h2 className="t-head text-2xl">The circuit</h2>
              <p className="text-fog mt-2">
                {net.gates.length} NAND gates, {depth} deep. Each is a reference to TapeOut's one-gate NAND circuit {TAPEOUT.nandCell.toString()}
                , so taping it out burns no transistor tokens. A door spends about {fmtInt(net.gates.length * GAS_PER_REF_GATE)} gas to ask it.
              </p>
            </div>
            <div className="md:text-right">
              {existing ? (
                <Link to={`/circuit/${TAPEOUT.cpu0}/${existing.id}`} className="btn">
                  Already on X Layer: circuit {existing.id.toString()}
                </Link>
              ) : mine ? (
                <Link to={`/circuit/${TAPEOUT.cpu0}/${mine.id}`} className="btn btn-primary">
                  Yours: circuit {mine.id.toString()}
                </Link>
              ) : (
                <button className="btn btn-primary" disabled={tooBig || !deployment || fee.data === undefined} onClick={() => void tapeOut()}>
                  Tape it out{fee.data !== undefined ? ` for ${formatOKB(fee.data)}` : ''}
                </button>
              )}
            </div>
          </div>
          {tooBig && <div className="mt-4"><Note>This rule needs {net.gates.length} gates. A door accepts at most {MAX_GATES}: simplify it.</Note></div>}
          <TxStatus s={tx} done={mine ? `Taped out as circuit ${mine.id}. Use that number for a door.` : 'Taped out.'} />
          {problem && <div className="mt-3"><Note>{problem}</Note></div>}
          <div className="mt-6 grid-paper p-3 overflow-x-auto">
            <Circuit net={net} bits={bits} className="w-full min-w-[40rem] h-auto" />
          </div>
          <details className="mt-5">
            <summary className="cursor-pointer text-sm text-fog hover:text-chalk">The netlist bytes ({(netlist!.length - 2) / 2} bytes, TAP-02)</summary>
            <p className="t-mono text-xs mt-3 break-all text-fog leading-relaxed">{netlist}</p>
          </details>
        </section>
      )}
    </div>
  );
}

function countOnes(t: bigint): number {
  let n = 0;
  for (let v = t; v; v &= v - 1n) n++;
  return n;
}
