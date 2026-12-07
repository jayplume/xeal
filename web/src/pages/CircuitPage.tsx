import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Circuit } from '../components/Circuit.tsx';
import { TruthTable } from '../components/TruthTable.tsx';
import { Addr, Crumb, Failure, Loading, Note } from '../components/ui.tsx';
import { TAPEOUT } from '../lib/chain/config.ts';
import { chainTable, evalRule, getCircuit, type CircuitView } from '../lib/chain/reads.ts';
import { explain } from '../lib/errors.ts';
import { fmtInt, toAddress } from '../lib/format.ts';
import { useAsync } from '../lib/hooks.ts';
import { FACTS } from '../lib/rules/facts.ts';
import { formatRule, minimize } from '../lib/rules/expr.ts';
import { netTable } from '../lib/rules/nand.ts';

export default function CircuitPage() {
  const { cpu, id } = useParams();
  const addr = cpu ? toAddress(cpu) : null;
  const ok = !!addr && /^\d+$/.test(id ?? '');
  const c = useAsync(() => getCircuit(addr!, BigInt(id!)), [addr, id], { enabled: ok });
  if (!ok) return <Wrap><p className="py-20">That is not a circuit address.</p></Wrap>;
  if (c.error && !c.data) return <Wrap><Crumb to="/rules">Door rules</Crumb><Failure error={c.error} retry={c.reload} /></Wrap>;
  if (!c.data) return <Wrap><Loading what="Reading the circuit from X Layer" /></Wrap>;
  return <Body c={c.data} />;
}

function Wrap({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto max-w-[1240px] px-5">{children}</div>;
}

function Body({ c }: { c: CircuitView }) {
  const local = useMemo(() => (c.net ? netTable(c.net) : null), [c.net]);
  const rule = c.policy?.rule ?? (local !== null ? formatRule(minimize(local)) : null);
  const isRule = c.nIn === 8 && c.nOut >= 1 && c.nState === 0 && c.gateCount > 0 && c.gateCount <= 160;
  const [bits, setBits] = useState(0b0001_1111);
  const [live, setLive] = useState<{ bits: number; admit: boolean; ms: number } | null>(null);
  const [check, setCheck] = useState<{ rows: number; table: bigint } | null>(null);
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const matches = check && local !== null ? check.table === local : null;

  async function ask(b: number) {
    setBits(b);
    try {
      const r = await evalRule(c.cpu, c.id, b);
      setLive({ bits: b, admit: r.admit, ms: r.ms });
    } catch (e) {
      setProblem(explain(e));
    }
  }

  // Ask once on arrival, so the panel opens with a real answer from X Layer.
  useEffect(() => {
    if (isRule) void ask(bits);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.cpu, c.id]);

  async function verify() {
    setChecking(true);
    setProblem(null);
    setCheck({ rows: 0, table: 0n });
    try {
      await chainTable(c.cpu, c.id, (rows, table) => setCheck({ rows, table }));
    } catch (e) {
      setProblem(explain(e));
    } finally {
      setChecking(false);
    }
  }

  return (
    <Wrap>
      <Crumb to="/rules">Door rules</Crumb>
      <header className="pt-6 pb-8 grid lg:grid-cols-[1fr_auto] gap-6 items-end">
        <div>
          <h1 className="t-display text-[clamp(2.2rem,5.5vw,4.2rem)]">
            {c.policy ? c.policy.name : `Circuit ${c.id}`}
          </h1>
          <p className="text-fog mt-3 text-lg">
            Circuit {c.id.toString()} on TapeOut{' '}
            {c.cpu.toLowerCase() === TAPEOUT.cpu0.toLowerCase()
              ? 'processor 0'
              : `processor ${c.processor === 'TapeOut processor' ? '' : `"${c.processor}" `}`}{' '}
            <Addr a={c.cpu} />. Owned by <Addr a={c.owner} />.
          </p>
        </div>
        <dl className="grid grid-cols-4 border-2 border-rail text-center">
          {[
            ['Inputs', c.nIn],
            ['Outputs', c.nOut],
            ['Memory', c.nState],
            ['Gates', c.gateCount],
          ].map(([k, v]) => (
            <div key={k} className="px-4 py-3 border-r-2 last:border-r-0 border-rail">
              <dt className="text-xs text-fog">{k}</dt>
              <dd className="t-sub text-2xl t-num">{v}</dd>
            </div>
          ))}
        </dl>
      </header>

      {!isRule && (
        <Note tone="warn">
          This circuit cannot be a Xeal door rule: a rule needs 8 inputs, at least 1 output, no memory and at most 160 gates.
        </Note>
      )}

      {rule && (
        <section className="panel p-6">
          <p className="text-sm text-fog">{c.policy ? 'The rule' : 'The rule, rebuilt from its netlist'}</p>
          <p className="t-mono text-[1.05rem] mt-2 leading-relaxed break-words">{rule}</p>
          {c.policy && <p className="text-fog mt-3 text-sm">Its netlist is byte for byte the one Xeal compiles from this rule.</p>}
        </section>
      )}

      <div className="mt-8 grid lg:grid-cols-[1fr_1.2fr] gap-6 items-start">
        <section className="panel p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="t-sub text-xl">All 256 cases</h2>
            {local !== null && (
              <button className="btn btn-sm btn-primary" disabled={checking} onClick={() => void verify()}>
                {checking ? `Checking on X Layer, ${check?.rows ?? 0} of 256` : check ? 'Check again' : 'Check every case on X Layer'}
              </button>
            )}
          </div>
          <p className="text-sm text-fog mt-2">
            {local === null
              ? 'This netlist uses parts Xeal cannot draw, so the table comes from X Layer only.'
              : check === null
                ? 'Computed from the netlist stored on X Layer. One tap runs every case through the circuit itself.'
                : matches === null || check.rows < 256
                  ? `X Layer has answered ${check.rows} of 256 cases.`
                  : matches
                    ? 'All 256 answers from X Layer match the netlist. This door does exactly what its rule says.'
                    : 'Some answers from X Layer differ from the netlist (outlined).'}
          </p>
          <div className="mt-4">
            <TruthTable table={local ?? check?.table ?? 0n} against={check?.table ?? null} againstRows={check?.rows ?? 0} current={bits} onPick={(x) => void ask(x)} />
          </div>
          {problem && <Note>{problem}</Note>}
        </section>

        <section className="panel p-6 min-w-0">
          <h2 className="t-sub text-xl">Ask it</h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {FACTS.map((f) => {
              const on = ((bits >> f.bit) & 1) === 1;
              return (
                <button key={f.key} role="switch" aria-checked={on} className={`btn btn-sm ${on ? 'btn-primary' : ''}`} onClick={() => void ask(bits ^ (1 << f.bit))}>
                  {f.label}
                </button>
              );
            })}
          </div>
          <p className="mt-5 text-fog text-sm">
            {live && live.bits === bits
              ? `X Layer answered in ${Math.round(live.ms)} ms:`
              : isRule
                ? 'Asking the circuit on X Layer…'
                : 'Flip a fact to ask the circuit on X Layer.'}
          </p>
          <p className="t-display text-4xl mt-1">{live && live.bits === bits ? (live.admit ? 'Admit' : 'No entry') : ''}</p>
          {c.net && (
            <div className="mt-6 grid-paper p-3 overflow-x-auto">
              <Circuit net={c.net} bits={bits} className="w-full min-w-[36rem] h-auto" />
            </div>
          )}
        </section>
      </div>

      <section className="mt-8 panel p-6">
        <h2 className="t-sub text-xl">The netlist, as stored on X Layer</h2>
        <p className="text-sm text-fog mt-2">
          {fmtInt((c.netlist.length - 2) / 2)} bytes, {fmtInt(c.records.length)} records.{' '}
          {c.records.every((r) => r.op === 'REF' && r.cpu.toLowerCase() === TAPEOUT.cpu0.toLowerCase() && r.id === TAPEOUT.nandCell)
            ? `Every record references the NAND cell, circuit ${TAPEOUT.nandCell}.`
            : ''}{' '}
          A taped-out netlist can never be edited.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm t-num">
            <thead className="text-fog text-left">
              <tr>
                <th className="py-2 pr-4 font-semibold">Gate</th>
                <th className="py-2 pr-4 font-semibold">Record</th>
                <th className="py-2 pr-4 font-semibold">Reads</th>
              </tr>
            </thead>
            <tbody>
              {c.records.slice(0, 60).map((r, i) => (
                <tr key={i} className="border-t-2 border-rail">
                  <td className="py-2 pr-4 t-mono">s{10 + i}</td>
                  <td className="py-2 pr-4 t-mono">{r.op === 'REF' ? `REF ${r.id === TAPEOUT.nandCell ? 'NAND' : `#${r.id}`}` : r.op}</td>
                  <td className="py-2 pr-4 t-mono">
                    {(r.op === 'REF' ? r.ins : r.op === 'NAND' ? [r.a, r.b] : [r.d]).map((s) => (s < 2 ? s : s < 10 ? FACTS[s - 2].key : `s${s}`)).join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details className="mt-4">
          <summary className="cursor-pointer text-sm text-fog hover:text-chalk">Raw bytes</summary>
          <p className="t-mono text-xs mt-3 break-all text-fog leading-relaxed">{c.netlist}</p>
        </details>
      </section>
      <p className="mt-6 text-sm">
        <Link className="link" to="/rules">
          Write your own rule
        </Link>
      </p>
    </Wrap>
  );
}
