import { describe, expect, it } from 'vitest';
import {
  POLICIES,
  compile,
  compileExpr,
  decodeNetlist,
  encodeRefNetlist,
  evalExpr,
  exprTable,
  formatRule,
  minimize,
  netFromRefs,
  netTable,
  parseRule,
  RuleSyntaxError,
  XLAYER_NAND_CELL,
  type Expr,
} from './index.ts';

describe('rule text', () => {
  it('parses words and symbols alike', () => {
    const a = parseRule('valid and open and not returning');
    const b = parseRule('VALID & open && !returning');
    expect(exprTable(a)).toBe(exprTable(b));
    expect(formatRule(a)).toBe('valid and open and not returning');
  });
  it('respects precedence and parentheses', () => {
    const e = parseRule('valid and (open or vip) and not returning');
    expect(evalExpr(e, 0b0100_0001)).toBe(true); // valid + vip
    expect(evalExpr(e, 0b1100_0001)).toBe(false); // + returning
    expect(evalExpr(e, 0b0000_0001)).toBe(false); // valid only
    expect(formatRule(parseRule('a or b and c'.replace('a', 'vip').replace('b', 'open').replace('c', 'staff')))).toBe(
      'vip or open and staff',
    );
  });
  it('explains mistakes', () => {
    expect(() => parseRule('valid and banana')).toThrow(RuleSyntaxError);
    expect(() => parseRule('valid and (open')).toThrow(/Missing/);
    expect(() => parseRule('valid and')).toThrow(/too early/);
  });
});

describe('NAND compiler', () => {
  it('every shipped policy compiles to an equivalent netlist', () => {
    for (const p of POLICIES) {
      const e = parseRule(p.rule);
      const net = compile(e);
      expect(netTable(net)).toBe(exprTable(e));
      expect(net.gates.length).toBeLessThanOrEqual(20);
    }
  });
  it('one-entry is the 11-gate circuit taped out in the fork test', () => {
    const net = compile(parseRule(POLICIES[0].rule));
    expect(net.gates.length).toBe(11);
  });
  it('handles constants and bare facts', () => {
    for (const src of ['true', 'false', 'valid', 'not valid', 'not not open']) {
      const e = parseRule(src);
      const net = compileExpr(e);
      expect(net.gates.length).toBeGreaterThan(0);
      expect(netTable(net)).toBe(exprTable(e));
    }
  });
  it('random rules stay equivalent', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const gen = (d: number): Expr => {
      const r = rnd();
      if (d === 0 || r < 0.3) return { t: 'var', bit: Math.floor(rnd() * 8) };
      if (r < 0.45) return { t: 'not', a: gen(d - 1) };
      const xs = Array.from({ length: 2 + Math.floor(rnd() * 3) }, () => gen(d - 1));
      return r < 0.75 ? { t: 'and', xs } : { t: 'or', xs };
    };
    for (let i = 0; i < 300; i++) {
      const e = gen(4);
      expect(netTable(compile(e))).toBe(exprTable(e));
    }
  });
  it('minimize gives an equivalent sum of products', () => {
    for (const p of POLICIES) {
      const t = exprTable(parseRule(p.rule));
      expect(exprTable(minimize(t))).toBe(t);
    }
    expect(exprTable(minimize(0n))).toBe(0n);
  });
});

describe('TAP-02 encoding', () => {
  it('REF netlist round-trips through the decoder', () => {
    const net = compile(parseRule(POLICIES[6].rule));
    const bytes = encodeRefNetlist(net);
    expect((bytes.length - 2) / 2).toBe(net.gates.length * 37);
    const back = netFromRefs(decodeNetlist(bytes), XLAYER_NAND_CELL);
    expect(back).toEqual(net);
  });
  it('decodes the NAND cell #105 netlist read from X Layer', () => {
    expect(decodeNetlist('0x00000002000003')).toEqual([{ op: 'NAND', a: 2, b: 3 }]);
  });
});
