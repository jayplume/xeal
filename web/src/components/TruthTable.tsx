import { useRef, useState, type KeyboardEvent } from 'react';
import { FACTS } from '../lib/rules/facts.ts';

interface Props {
  table: bigint;
  /** The case being looked at right now. */
  current?: number | null;
  /** A second table to compare against (rows that differ are outlined). */
  against?: bigint | null;
  /** How many rows of `against` are known so far. */
  againstRows?: number;
  onPick?: (x: number) => void;
  label?: string;
}

const on = (t: bigint, x: number) => ((t >> BigInt(x)) & 1n) === 1n;

/** The facts that hold in case `x`, in words, for screen readers. */
const factsTrue = (x: number) => {
  const yes = FACTS.filter((f) => ((x >> f.bit) & 1) === 1).map((f) => f.label);
  return yes.length ? `${yes.join(', ')}.` : 'No fact holds.';
};

/**
 * All 256 cases of a door rule. Column = the four facts measured about the scan's basics (valid, open,
 * live code, holder's phone); row = the other four (staff, never resold, VIP, been in). Yellow admits.
 */
export function TruthTable({ table, current = null, against = null, againstRows = 256, onPick, label }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const [cursor, setCursor] = useState<number>(current ?? 0);
  const grid = useRef<HTMLDivElement>(null);
  const shown = hover ?? current;
  const admits = Array.from({ length: 256 }, (_, x) => on(table, x)).filter(Boolean).length;

  // One tab stop for the whole table; arrow keys walk the cases (roving tabindex).
  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 16, ArrowUp: -16 };
    let next: number | null = null;
    if (e.key in step) next = cursor + step[e.key];
    else if (e.key === 'Home') next = cursor - (cursor % 16);
    else if (e.key === 'End') next = cursor - (cursor % 16) + 15;
    if (next === null || next < 0 || next > 255) return;
    e.preventDefault();
    setCursor(next);
    grid.current?.querySelector<HTMLElement>(`[data-x="${next}"]`)?.focus();
  }

  return (
    <div>
      <div
        ref={grid}
        role="grid"
        aria-label={label ?? `Truth table: admits ${admits} of 256 cases`}
        className="grid gap-[2px]"
        style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}
        onMouseLeave={() => setHover(null)}
        onKeyDown={onPick ? onKey : undefined}
      >
        {Array.from({ length: 256 }, (_, x) => {
          const yes = on(table, x);
          const differs = against !== null && x < againstRows && on(against, x) !== yes;
          const checked = against !== null && x < againstRows && !differs;
          const isCur = shown === x;
          return (
            <button
              type="button"
              key={x}
              role="gridcell"
              aria-label={`Case ${x}: ${yes ? 'admit' : 'no entry'}. ${factsTrue(x)}`}
              onMouseEnter={() => setHover(x)}
              data-x={x}
              onFocus={() => {
                setHover(x);
                setCursor(x);
              }}
              onBlur={() => setHover(null)}
              onClick={onPick ? () => onPick(x) : undefined}
              tabIndex={onPick && x === cursor ? 0 : -1}
              className="aspect-square relative"
              style={{
                background: yes ? 'var(--c-signal)' : 'var(--c-deck-2)',
                outline: isCur ? '2px solid var(--c-chalk)' : differs ? '2px solid var(--c-steel)' : 'none',
                outlineOffset: isCur ? 1 : 0,
                zIndex: isCur ? 1 : 0,
                cursor: onPick ? 'pointer' : 'default',
                opacity: against !== null && !checked && !differs ? 0.55 : 1,
                transition: 'background-color 120ms, opacity 200ms',
              }}
            />
          );
        })}
      </div>
      <div className="mt-3 min-h-[3.2rem] text-sm">
        {shown === null ? (
          <p className="text-fog">
            Admits {admits} of 256 cases. Point at a square to read its facts.
          </p>
        ) : (
          <p>
            <span className="t-mono text-fog">#{shown.toString().padStart(3, '0')}</span>{' '}
            <strong className={on(table, shown) ? '' : 'text-fog'}>{on(table, shown) ? 'Admit' : 'No entry'}</strong>
            <span className="text-fog"> when </span>
            {FACTS.map((f) => {
              const yes = ((shown >> f.bit) & 1) === 1;
              return (
                <span key={f.key} className={yes ? '' : 'text-fog line-through decoration-2'}>
                  {/* Struck-through facts are false; say so to screen readers too. */}
                  {!yes && <span className="sr-only">not </span>}
                  {f.label}
                  {f.bit < 7 ? ', ' : ''}
                </span>
              );
            })}
          </p>
        )}
      </div>
    </div>
  );
}

/** The admitting case nearest to `x` (fewest facts changed), or null if the rule admits no one. */
export function nearestAdmit(table: bigint, x: number): number | null {
  let best: number | null = null;
  let bestD = 99;
  for (let y = 0; y < 256; y++) {
    if (!on(table, y)) continue;
    let d = 0;
    for (let v = x ^ y; v; v &= v - 1) d++;
    if (d < bestD) {
      bestD = d;
      best = y;
    }
  }
  return best;
}
