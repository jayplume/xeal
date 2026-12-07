// Rule text <-> expression tree. A rule is a boolean formula over the eight door facts:
//   valid and open and fresh and holder and staff and not returning
// Accepted operators: and & &&, or | ||, not ! ~, parentheses, true/false.

import { FACTS, FACT_ALIASES } from './facts.ts';

export type Expr =
  | { t: 'var'; bit: number }
  | { t: 'const'; v: boolean }
  | { t: 'not'; a: Expr }
  | { t: 'and'; xs: Expr[] }
  | { t: 'or'; xs: Expr[] };

export class RuleSyntaxError extends Error {
  at: number;
  constructor(message: string, at: number) {
    super(message);
    this.at = at;
  }
}

type Tok = { k: 'id' | 'and' | 'or' | 'not' | '(' | ')' | 'end'; v: string; at: number };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '(' || c === ')') {
      out.push({ k: c, v: c, at: i });
      i++;
      continue;
    }
    if (c === '&' || c === '|') {
      const two = src[i + 1] === c;
      out.push({ k: c === '&' ? 'and' : 'or', v: two ? c + c : c, at: i });
      i += two ? 2 : 1;
      continue;
    }
    if (c === '!' || c === '~') {
      out.push({ k: 'not', v: c, at: i });
      i++;
      continue;
    }
    const m = /^[A-Za-z_][A-Za-z0-9_']*/.exec(src.slice(i));
    if (m) {
      const word = m[0].toLowerCase();
      const k = word === 'and' ? 'and' : word === 'or' ? 'or' : word === 'not' ? 'not' : 'id';
      out.push({ k, v: word, at: i });
      i += m[0].length;
      continue;
    }
    throw new RuleSyntaxError(`Unexpected "${c}"`, i);
  }
  out.push({ k: 'end', v: '', at: src.length });
  return out;
}

export function parseRule(src: string): Expr {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];

  function orExpr(): Expr {
    const xs = [andExpr()];
    while (peek().k === 'or') {
      next();
      xs.push(andExpr());
    }
    return xs.length === 1 ? xs[0] : { t: 'or', xs };
  }
  function andExpr(): Expr {
    const xs = [notExpr()];
    while (peek().k === 'and') {
      next();
      xs.push(notExpr());
    }
    return xs.length === 1 ? xs[0] : { t: 'and', xs };
  }
  function notExpr(): Expr {
    if (peek().k === 'not') {
      next();
      return { t: 'not', a: notExpr() };
    }
    return atom();
  }
  function atom(): Expr {
    const tok = next();
    if (tok.k === '(') {
      const e = orExpr();
      const close = next();
      if (close.k !== ')') throw new RuleSyntaxError('Missing ")"', close.at);
      return e;
    }
    if (tok.k === 'id') {
      if (tok.v === 'true' || tok.v === 'yes') return { t: 'const', v: true };
      if (tok.v === 'false' || tok.v === 'no') return { t: 'const', v: false };
      const key = FACT_ALIASES[tok.v];
      if (!key) {
        const names = FACTS.map((f) => f.key).join(', ');
        throw new RuleSyntaxError(`"${tok.v}" is not a door fact. Use one of: ${names}`, tok.at);
      }
      return { t: 'var', bit: FACTS.find((f) => f.key === key)!.bit };
    }
    if (tok.k === 'end') throw new RuleSyntaxError('The rule ends too early', tok.at);
    throw new RuleSyntaxError(`Unexpected "${tok.v}"`, tok.at);
  }

  const e = orExpr();
  if (peek().k !== 'end') throw new RuleSyntaxError(`Unexpected "${peek().v}"`, peek().at);
  return e;
}

/** Evaluate the rule for one packed set of facts (bit i = fact i). */
export function evalExpr(e: Expr, x: number): boolean {
  switch (e.t) {
    case 'var':
      return ((x >> e.bit) & 1) === 1;
    case 'const':
      return e.v;
    case 'not':
      return !evalExpr(e.a, x);
    case 'and':
      return e.xs.every((s) => evalExpr(s, x));
    case 'or':
      return e.xs.some((s) => evalExpr(s, x));
  }
}

/** 256-bit truth table: bit x is set when the rule admits fact set x. */
export function truthTable(f: (x: number) => boolean): bigint {
  let t = 0n;
  for (let x = 0; x < 256; x++) if (f(x)) t |= 1n << BigInt(x);
  return t;
}

export function exprTable(e: Expr): bigint {
  return truthTable((x) => evalExpr(e, x));
}

const PREC: Record<Expr['t'], number> = { or: 1, and: 2, not: 3, var: 4, const: 4 };

/** Canonical rule text: lowercase keys, "and"/"or"/"not". */
export function formatRule(e: Expr, parent = 0): string {
  let s: string;
  switch (e.t) {
    case 'var':
      s = FACTS[e.bit].key;
      break;
    case 'const':
      s = e.v ? 'true' : 'false';
      break;
    case 'not':
      s = 'not ' + formatRule(e.a, PREC.not);
      break;
    case 'and':
      s = e.xs.map((x) => formatRule(x, PREC.and)).join(' and ');
      break;
    case 'or':
      s = e.xs.map((x) => formatRule(x, PREC.or)).join(' or ');
      break;
  }
  return PREC[e.t] < parent ? `(${s})` : s;
}

/** Which facts the rule actually looks at. */
export function factsUsed(e: Expr, acc = new Set<number>()): Set<number> {
  if (e.t === 'var') acc.add(e.bit);
  else if (e.t === 'not') factsUsed(e.a, acc);
  else if (e.t === 'and' || e.t === 'or') e.xs.forEach((x) => factsUsed(x, acc));
  return acc;
}

/**
 * Minimal sum of products for a truth table (Quine-McCluskey, greedy cover).
 * Lets a rule be designed by clicking rows of its truth table.
 */
export function minimize(table: bigint): Expr {
  const ones: number[] = [];
  for (let x = 0; x < 256; x++) if ((table >> BigInt(x)) & 1n) ones.push(x);
  if (ones.length === 0) return { t: 'const', v: false };
  if (ones.length === 256) return { t: 'const', v: true };

  // Implicants as (value, mask): mask bits are "don't care".
  type Imp = { v: number; m: number };
  const key = (i: Imp) => `${i.v}/${i.m}`;
  let layer = new Map<string, Imp>(ones.map((v) => [key({ v, m: 0 }), { v, m: 0 }]));
  const primes = new Map<string, Imp>();
  while (layer.size) {
    const items = [...layer.values()];
    const used = new Set<string>();
    const nextLayer = new Map<string, Imp>();
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        if (a.m !== b.m) continue;
        const diff = a.v ^ b.v;
        if (diff & (diff - 1) || diff === 0) continue;
        const c = { v: a.v & ~diff, m: a.m | diff };
        nextLayer.set(key(c), c);
        used.add(key(a));
        used.add(key(b));
      }
    }
    for (const it of items) if (!used.has(key(it))) primes.set(key(it), it);
    layer = nextLayer;
  }

  const covers = (i: Imp, x: number) => (x & ~i.m) === i.v;
  const remaining = new Set(ones);
  const chosen: Imp[] = [];
  const all = [...primes.values()];
  // Essential prime implicants first.
  for (const x of ones) {
    const cov = all.filter((i) => covers(i, x));
    if (cov.length === 1 && !chosen.includes(cov[0])) chosen.push(cov[0]);
  }
  for (const i of chosen) for (const x of ones) if (covers(i, x)) remaining.delete(x);
  // Then greedily: most uncovered minterms, fewest literals.
  while (remaining.size) {
    let best = all[0];
    let bestScore = -1;
    for (const i of all) {
      let n = 0;
      for (const x of remaining) if (covers(i, x)) n++;
      const lits = 8 - popcount(i.m);
      const score = n * 16 - lits;
      if (n > 0 && score > bestScore) {
        best = i;
        bestScore = score;
      }
    }
    chosen.push(best);
    for (const x of [...remaining]) if (covers(best, x)) remaining.delete(x);
  }

  const terms: Expr[] = chosen.map((i) => {
    const lits: Expr[] = [];
    for (let b = 0; b < 8; b++) {
      if ((i.m >> b) & 1) continue;
      const v: Expr = { t: 'var', bit: b };
      lits.push((i.v >> b) & 1 ? v : { t: 'not', a: v });
    }
    if (lits.length === 0) return { t: 'const', v: true } as Expr;
    return lits.length === 1 ? lits[0] : ({ t: 'and', xs: lits } as Expr);
  });
  return terms.length === 1 ? terms[0] : { t: 'or', xs: terms };
}

function popcount(n: number): number {
  let c = 0;
  while (n) {
    n &= n - 1;
    c++;
  }
  return c;
}
