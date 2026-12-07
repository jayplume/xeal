// Expression tree -> a TapeOut netlist made of NAND gates (TAP-02).
//
// Signals: 0 = constant 0, 1 = constant 1, 2..9 = the eight door facts, then one signal per gate.
// Every gate is emitted as a REF record to a one-gate NAND circuit that already exists on X Layer
// (processor 0, circuit #105). REF'd gates burn no transistor tokens, so anyone can tape a rule out
// with nothing but the 0.0013 OKB tape-out fee.

import { minimize, type Expr, exprTable } from './expr.ts';

export const INPUTS = 8;
export const FIRST_GATE = 2 + INPUTS;

/** Measured on X Layer (Dec 2026): one REF'd NAND cell costs about 34k gas to evaluate. */
export const GAS_PER_REF_GATE = 34_300;

export interface Net {
  /** gates[i] = [a, b]; gate i produces signal FIRST_GATE + i = NOT(s[a] AND s[b]). */
  gates: [number, number][];
}

export interface Cell {
  cpu: `0x${string}`;
  id: bigint;
}

/** Processor 0 on X Layer and its one-gate NAND circuit. */
export const XLAYER_NAND_CELL: Cell = { cpu: '0x839bdD6fa7A66416A609A735e11DE5411B98574e', id: 105n };

/** Compile with polarity tracking and shared subexpressions; also try the minimized form; keep the smaller. */
export function compile(e: Expr): Net {
  const direct = compileExpr(e);
  const min = compileExpr(minimize(exprTable(e)));
  return min.gates.length < direct.gates.length ? min : direct;
}

export function compileExpr(root: Expr): Net {
  const gates: [number, number][] = [];
  const memo = new Map<string, number>();
  const nand = (a: number, b: number): number => {
    const [x, y] = a <= b ? [a, b] : [b, a];
    const k = `n${x},${y}`;
    const hit = memo.get(k);
    if (hit !== undefined) return hit;
    gates.push([x, y]);
    const s = FIRST_GATE + gates.length - 1;
    memo.set(k, s);
    return s;
  };
  const inv = (a: number): number => (a === 0 ? 1 : a === 1 ? 0 : nand(a, a));
  const keyOf = (e: Expr): string => JSON.stringify(e);

  // pos(e) = a signal equal to e; neg(e) = a signal equal to NOT e.
  const pos = (e: Expr): number => {
    switch (e.t) {
      case 'var':
        return 2 + e.bit;
      case 'const':
        return e.v ? 1 : 0;
      case 'not':
        return neg(e.a);
      case 'and':
        return e.xs.length === 1 ? pos(e.xs[0]) : inv(neg(e));
      case 'or':
        return e.xs.length === 1 ? pos(e.xs[0]) : neg({ t: 'and', xs: e.xs.map((a) => ({ t: 'not', a }) as Expr) });
    }
  };
  const neg = (e: Expr): number => {
    const k = 'neg' + keyOf(e);
    const hit = memo.get(k);
    if (hit !== undefined) return hit;
    let s: number;
    switch (e.t) {
      case 'var':
      case 'const':
        s = inv(pos(e));
        break;
      case 'not':
        s = pos(e.a);
        break;
      case 'and': {
        if (e.xs.length === 1) {
          s = neg(e.xs[0]);
          break;
        }
        const mid = Math.ceil(e.xs.length / 2);
        const half = (xs: Expr[]): number => (xs.length === 1 ? pos(xs[0]) : pos({ t: 'and', xs }));
        s = nand(half(e.xs.slice(0, mid)), half(e.xs.slice(mid)));
        break;
      }
      case 'or':
        s = e.xs.length === 1 ? neg(e.xs[0]) : pos({ t: 'and', xs: e.xs.map((a) => ({ t: 'not', a }) as Expr) });
        break;
    }
    memo.set(k, s);
    return s;
  };

  let out = pos(root);
  // The circuit's output is its last signal (TAP-02 §4), and must come from a gate.
  if (out < FIRST_GATE || out !== FIRST_GATE + gates.length - 1) {
    if (out === 0) out = nand(1, 1); // NAND(1,1) = 0
    else if (out === 1) out = nand(0, 0); // NAND(0,0) = 1
    else {
      const n = nand(out, out);
      gates.push([n, n]);
      out = FIRST_GATE + gates.length - 1;
    }
  }
  return prune({ gates }, out);
}

/** Drop gates the output does not depend on and renumber; the output becomes the last gate. */
function prune(net: Net, out: number): Net {
  const live = new Set<number>();
  const visit = (s: number) => {
    if (s < FIRST_GATE || live.has(s)) return;
    live.add(s);
    const [a, b] = net.gates[s - FIRST_GATE];
    visit(a);
    visit(b);
  };
  visit(out);
  const order = [...live].sort((a, b) => a - b);
  const remap = new Map<number, number>();
  order.forEach((s, i) => remap.set(s, FIRST_GATE + i));
  const map = (s: number) => (s < FIRST_GATE ? s : remap.get(s)!);
  const gates = order.map((s) => {
    const [a, b] = net.gates[s - FIRST_GATE];
    return [map(a), map(b)] as [number, number];
  });
  if (map(out) !== FIRST_GATE + gates.length - 1) throw new Error('output is not the last gate');
  return { gates };
}

/** Simulate the netlist exactly as TapeOut does (TAP-02 §4). */
export function evalNet(net: Net, x: number): boolean {
  const s = new Uint8Array(FIRST_GATE + net.gates.length);
  s[1] = 1;
  for (let i = 0; i < INPUTS; i++) s[2 + i] = (x >> i) & 1;
  net.gates.forEach(([a, b], i) => {
    s[FIRST_GATE + i] = 1 - (s[a] & s[b]);
  });
  return s[s.length - 1] === 1;
}

export function netTable(net: Net): bigint {
  let t = 0n;
  for (let x = 0; x < 256; x++) if (evalNet(net, x)) t |= 1n << BigInt(x);
  return t;
}

const hex = (n: number | bigint, bytes: number) => n.toString(16).padStart(bytes * 2, '0');

/** TAP-02 bytes: one REF record per gate, each pointing at the NAND cell. */
export function encodeRefNetlist(net: Net, cell: Cell = XLAYER_NAND_CELL): `0x${string}` {
  const cpu = cell.cpu.toLowerCase().replace(/^0x/, '');
  let out = '';
  for (const [a, b] of net.gates) out += '02' + cpu + hex(cell.id, 8) + '02' + '01' + hex(a, 3) + hex(b, 3);
  return `0x${out}`;
}

/** TAP-02 bytes with native NAND records (for processors where the caller holds transistor tokens). */
export function encodeNandNetlist(net: Net): `0x${string}` {
  return `0x${net.gates.map(([a, b]) => '00' + hex(a, 3) + hex(b, 3)).join('')}`;
}

export type NetRecord =
  | { op: 'NAND'; a: number; b: number }
  | { op: 'LATCH'; d: number }
  | { op: 'REF'; cpu: `0x${string}`; id: bigint; ins: number[]; nOuts: number };

/** Decode any TAP-02 netlist read from chain. */
export function decodeNetlist(bytesHex: string): NetRecord[] {
  const h = bytesHex.replace(/^0x/, '');
  const u = (at: number, n: number) => parseInt(h.slice(at * 2, (at + n) * 2), 16);
  const out: NetRecord[] = [];
  let i = 0;
  const len = h.length / 2;
  while (i < len) {
    const op = u(i, 1);
    if (op === 0) {
      out.push({ op: 'NAND', a: u(i + 1, 3), b: u(i + 4, 3) });
      i += 7;
    } else if (op === 1) {
      out.push({ op: 'LATCH', d: u(i + 1, 3) });
      i += 4;
    } else if (op === 2) {
      const cpu = `0x${h.slice((i + 1) * 2, (i + 21) * 2)}` as `0x${string}`;
      const id = BigInt('0x' + h.slice((i + 21) * 2, (i + 29) * 2));
      const nIns = u(i + 29, 1);
      const nOuts = u(i + 30, 1);
      const ins: number[] = [];
      for (let k = 0; k < nIns; k++) ins.push(u(i + 31 + 3 * k, 3));
      out.push({ op: 'REF', cpu, id, ins, nOuts });
      i += 31 + 3 * nIns;
    } else {
      throw new Error(`bad opcode ${op} at byte ${i}`);
    }
  }
  return out;
}

/** If every record is a 2-in/1-out REF to `cell`, return the equivalent NAND net (for drawing). */
export function netFromRefs(records: NetRecord[], cell: Cell = XLAYER_NAND_CELL): Net | null {
  const gates: [number, number][] = [];
  for (const r of records) {
    if (r.op === 'NAND') gates.push([r.a, r.b]);
    else if (r.op === 'REF' && r.cpu.toLowerCase() === cell.cpu.toLowerCase() && r.id === cell.id && r.ins.length === 2)
      gates.push([r.ins[0], r.ins[1]]);
    else return null;
  }
  return { gates };
}

/** Depth of each gate (longest path from the inputs), for laying out diagrams. */
export function gateDepths(net: Net): number[] {
  const depth: number[] = [];
  const d = (s: number) => (s < FIRST_GATE ? 0 : depth[s - FIRST_GATE]);
  net.gates.forEach(([a, b], i) => {
    depth[i] = Math.max(d(a), d(b)) + 1;
  });
  return depth;
}
