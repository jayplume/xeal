import { useMemo } from 'react';
import { FACTS } from '../lib/rules/facts.ts';
import { FIRST_GATE, INPUTS, gateDepths, type Net } from '../lib/rules/nand.ts';

/** Every signal's value for one set of facts, exactly as TapeOut computes it. */
export function signalValues(net: Net, bits: number): Uint8Array {
  const s = new Uint8Array(FIRST_GATE + net.gates.length);
  s[1] = 1;
  for (let i = 0; i < INPUTS; i++) s[2 + i] = (bits >> i) & 1;
  net.gates.forEach(([a, b], i) => {
    s[FIRST_GATE + i] = 1 - (s[a] & s[b]);
  });
  return s;
}

const COL = 118;
const ROW = 56;
const LEFT = 150;

/**
 * The rule as TapeOut runs it: NAND gates, left to right. Live wires carry a 1 and light up; the change
 * ripples through the circuit one layer at a time when a fact flips.
 */
export function Circuit({ net, bits, className }: { net: Net; bits: number | null; className?: string }) {
  const layout = useMemo(() => {
    const depth = gateDepths(net);
    const maxD = Math.max(1, ...depth);
    const inputs = new Set<number>();
    net.gates.forEach(([a, b]) => {
      if (a < FIRST_GATE) inputs.add(a);
      if (b < FIRST_GATE) inputs.add(b);
    });
    const cols: number[][] = Array.from({ length: maxD + 1 }, () => []);
    cols[0] = [...inputs].sort((a, b) => a - b);
    net.gates.forEach((_, i) => cols[depth[i]].push(FIRST_GATE + i));
    const tallest = Math.max(...cols.map((c) => c.length));
    const height = Math.max(tallest, 3) * ROW + 40;
    const y = new Map<number, number>();
    cols.forEach((col, c) => {
      if (c > 0) {
        // Barycentre ordering: sit each gate near the signals it reads.
        const at = (g: number) => {
          const [a, b] = net.gates[g - FIRST_GATE];
          return ((y.get(a) ?? height / 2) + (y.get(b) ?? height / 2)) / 2;
        };
        col.sort((p, q) => at(p) - at(q));
      }
      const top = (height - col.length * ROW) / 2 + ROW / 2;
      col.forEach((s, k) => y.set(s, top + k * ROW));
    });
    const x = (s: number) => (s < FIRST_GATE ? 0 : LEFT + (depth[s - FIRST_GATE] - 1) * COL);
    const width = LEFT + maxD * COL + 70;
    return { depth, maxD, cols, y, x, width, height };
  }, [net]);

  const values = bits === null ? null : signalValues(net, bits);
  const out = FIRST_GATE + net.gates.length - 1;
  const live = (s: number) => (values ? values[s] === 1 : false);
  const wire = (s: number) => (live(s) ? 'var(--c-signal)' : 'var(--c-rail)');
  const { y, x, width, height, depth } = layout;
  const srcX = (s: number) => (s < FIRST_GATE ? 112 : x(s) + 30);
  const label = (s: number) => (s === 0 ? '0' : s === 1 ? '1' : FACTS[s - 2].label);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className={className} role="img" aria-label={`Circuit of ${net.gates.length} NAND gates`}>
      {/* Wires first, under the gates. */}
      {net.gates.map(([a, b], i) => {
        const g = FIRST_GATE + i;
        const gx = x(g) - 22;
        const gy = y.get(g)!;
        const delay = `${(depth[i] - 1) * 70}ms`;
        return [a, b].map((s, pin) => {
          const sy = y.get(s) ?? gy;
          const dy = a === b ? gy : gy + (pin === 0 ? -9 : 9);
          const mx = gx - 14 - ((i * 2 + pin) % 4) * 5;
          const d = `M ${srcX(s)} ${sy} H ${mx} V ${dy} H ${gx}`;
          return (
            <g key={`${i}-${pin}`}>
              <path d={d} fill="none" strokeWidth={live(s) ? 3 : 2} style={{ stroke: wire(s), transition: `stroke 180ms ${delay}, stroke-width 180ms ${delay}` }} />
              {live(s) && <path d={d} fill="none" strokeWidth={1.4} className="wire-flow" style={{ stroke: 'var(--c-ink)', animationDelay: delay }} />}
            </g>
          );
        });
      })}
      {/* Output terminal. */}
      <path
        d={`M ${x(out) + 30} ${y.get(out)} H ${width - 34}`}
        strokeWidth={3}
        style={{ stroke: wire(out), transition: `stroke 180ms ${(layout.maxD - 1) * 70 + 70}ms` }}
      />
      {live(out) && <path d={`M ${x(out) + 30} ${y.get(out)} H ${width - 34}`} fill="none" strokeWidth={1.4} className="wire-flow" style={{ stroke: 'var(--c-ink)' }} />}
      <g transform={`translate(${width - 34} ${y.get(out)})`}>
        <rect
          x={0}
          y={-14}
          width={28}
          height={28}
          strokeWidth={3}
          style={{
            fill: live(out) ? 'var(--c-signal)' : 'var(--c-deck)',
            stroke: live(out) ? 'var(--c-signal)' : 'var(--c-rail)',
            transition: `fill 180ms ${(layout.maxD - 1) * 70 + 90}ms`,
          }}
        />
      </g>

      {/* Inputs. */}
      {layout.cols[0].map((s) => (
        <g key={s} transform={`translate(0 ${y.get(s)})`}>
          <text x={0} y={5} className="text-[13px]" style={{ fill: live(s) ? 'var(--c-chalk)' : 'var(--c-fog)', fontWeight: 600 }}>
            {label(s)}
          </text>
          <rect
            x={100}
            y={-6}
            width={12}
            height={12}
            style={{ fill: live(s) ? 'var(--c-signal)' : 'var(--c-deck)', stroke: 'var(--c-rail)', strokeWidth: 2, transition: 'fill 160ms' }}
          />
        </g>
      ))}

      {/* NAND gates. */}
      {net.gates.map((_, i) => {
        const g = FIRST_GATE + i;
        const gx = x(g);
        const gy = y.get(g)!;
        return (
          <g key={g} transform={`translate(${gx} ${gy})`}>
            <path d="M -22 -18 H 0 A 18 18 0 0 1 0 18 H -22 Z" strokeWidth={2.5} style={{ fill: 'var(--c-deck)', stroke: 'var(--c-chalk)' }} />
            <circle cx={23} cy={0} r={4.5} strokeWidth={2.5} style={{ fill: 'var(--c-deck)', stroke: 'var(--c-chalk)' }} />
          </g>
        );
      })}
    </svg>
  );
}
