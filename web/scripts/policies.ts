// Compile the shipped door rules into TAP-02 netlists for the deploy script.
// Run: node scripts/policies.ts  (Node 24 strips the types)
import { writeFileSync } from 'node:fs';
import { POLICIES, compile, encodeRefNetlist, exprTable, netTable, parseRule } from '../src/lib/rules/index.ts';

const out = POLICIES.map((p) => {
  const e = parseRule(p.rule);
  const net = compile(e);
  const table = exprTable(e);
  if (netTable(net) !== table) throw new Error(`${p.slug}: netlist differs from rule`);
  return {
    slug: p.slug,
    name: p.name,
    rule: p.rule,
    gates: net.gates.length,
    table: '0x' + table.toString(16).padStart(64, '0'),
    netlist: encodeRefNetlist(net),
  };
});
const file = new URL('../../contracts/deployments/policies.json', import.meta.url);
writeFileSync(file, JSON.stringify({ policies: out }, null, 2) + '\n');
for (const p of out) console.log(`${p.slug.padEnd(14)} ${String(p.gates).padStart(3)} gates  ${p.rule}`);
