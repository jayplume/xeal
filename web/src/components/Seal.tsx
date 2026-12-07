import { motion, useReducedMotion } from 'framer-motion';
import { useId, type KeyboardEvent } from 'react';
import { FACTS } from '../lib/rules/facts.ts';

export type Verdict = 'idle' | 'busy' | 'admit' | 'deny';

interface Props {
  /** Bit i lit = fact i is true (TapeOut input i). */
  bits: number;
  verdict?: Verdict;
  /** Play the one entrance sequence: the ring draws, the facts click in, the X stamps. */
  intro?: boolean;
  /** Highlight one fact. */
  focus?: number | null;
  /** Facts the door's rule reads; the others are drawn quieter. */
  used?: number[] | null;
  onNotch?: (bit: number) => void;
  onFocus?: (bit: number | null) => void;
  className?: string;
  label?: string;
}

const R = 150;
const SNAP = [0.2, 0.9, 0.1, 1] as const;

/**
 * The seal: Xeal's mark and its door. Eight notches around the ring are the eight facts a door measures,
 * clockwise from the top in input order. The middle shows the verdict: yellow is admit, hatched is no entry.
 */
export function Seal({ bits, verdict = 'idle', intro = false, focus = null, used, onNotch, onFocus, className, label }: Props) {
  const reduce = useReducedMotion();
  const play = intro && !reduce;
  const hatch = useId().replace(/:/g, '');
  const admit = verdict === 'admit';
  const deny = verdict === 'deny';
  const xFill = admit ? 'var(--c-signal-ink)' : deny ? 'var(--c-fog)' : 'var(--c-chalk)';
  const ringStroke = deny ? 'var(--c-void)' : 'var(--c-chalk)';

  return (
    <svg
      viewBox="-200 -200 400 400"
      className={className}
      role="img"
      aria-label={label ?? `Xeal seal: ${verdict === 'admit' ? 'admit' : verdict === 'deny' ? 'no entry' : 'waiting'}`}
    >
      <defs>
        <pattern id={hatch} width="11" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <rect width="3.2" height="11" style={{ fill: 'var(--c-void)' }} />
        </pattern>
      </defs>

      {/* Dial ticks: an instrument, not a badge. */}
      <g style={{ stroke: 'var(--c-fog)' }} opacity={0.45}>
        {Array.from({ length: 48 }, (_, i) =>
          i % 6 === 0 ? null : (
            <line key={i} x1={0} y1={-129} x2={0} y2={-135} strokeWidth={1.5} transform={`rotate(${i * 7.5})`} />
          ),
        )}
      </g>

      {/* Verdict disc. */}
      <circle r={124} style={{ fill: admit ? 'var(--c-signal)' : 'var(--c-deck)', transition: 'fill 220ms' }} />
      <circle r={124} fill={`url(#${hatch})`} style={{ opacity: deny ? 1 : 0, transition: 'opacity 220ms' }} />

      {/* Ring, drawn clockwise from the top. */}
      <motion.path
        d={`M 0 ${-R} A ${R} ${R} 0 1 1 0 ${R} A ${R} ${R} 0 1 1 0 ${-R}`}
        fill="none"
        strokeWidth={18}
        pathLength={1}
        strokeDasharray="1 1"
        style={{ stroke: ringStroke, transition: 'stroke 220ms' }}
        initial={play ? { strokeDashoffset: 1 } : false}
        animate={{ strokeDashoffset: 0 }}
        transition={{ duration: 0.85, ease: SNAP }}
      />
      <g transform="rotate(-90)">
        {verdict === 'busy' && (
          <motion.circle
            r={R}
            fill="none"
            strokeWidth={18}
            style={{ stroke: 'var(--c-signal)' }}
            strokeDasharray="60 882"
            animate={{ strokeDashoffset: [0, -942] }}
            transition={{ duration: 1.1, ease: 'linear', repeat: Infinity }}
          />
        )}
      </g>

      {/* The eight facts. */}
      {FACTS.map((f, i) => {
        const lit = ((bits >> i) & 1) === 1;
        const quiet = used ? !used.includes(i) : false;
        const focused = focus === i;
        const interactive = !!onNotch;
        const onKey = (e: KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onNotch?.(i);
          }
        };
        return (
          <g key={f.key} transform={`rotate(${i * 45})`}>
            <motion.g
              initial={play ? { scale: 0, opacity: 0 } : false}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: play ? 0.35 + i * 0.06 : 0, duration: 0.32, ease: SNAP }}
              role={interactive ? 'switch' : undefined}
              aria-checked={interactive ? lit : undefined}
              aria-label={interactive ? `${f.label}: ${lit ? 'yes' : 'no'}` : undefined}
              tabIndex={interactive ? 0 : undefined}
              onClick={interactive ? () => onNotch?.(i) : undefined}
              onKeyDown={interactive ? onKey : undefined}
              onMouseEnter={onFocus ? () => onFocus(i) : undefined}
              onMouseLeave={onFocus ? () => onFocus(null) : undefined}
              style={{ cursor: interactive ? 'pointer' : undefined, outline: 'none' }}
            >
              <rect x={-17} y={-R - 26} width={34} height={52} fill="transparent" />
              <rect
                x={-12}
                y={-R - 21}
                width={24}
                height={42}
                strokeWidth={4}
                style={{
                  fill: lit ? 'var(--c-signal)' : 'var(--c-ink)',
                  stroke: focused ? 'var(--c-signal)' : 'var(--c-ink)',
                  opacity: quiet && !lit ? 0.55 : 1,
                  transition: 'fill 160ms, stroke 160ms, opacity 160ms',
                }}
              />
              {focused && (
                <rect x={-18} y={-R - 27} width={36} height={54} fill="none" strokeWidth={2.5} style={{ stroke: 'var(--c-chalk)' }} />
              )}
            </motion.g>
          </g>
        );
      })}

      {/* The X, stamped. */}
      <motion.g
        initial={play ? { scale: 1.8, opacity: 0 } : false}
        animate={{ scale: 1, opacity: 1 }}
        transition={play ? { delay: 1.0, type: 'spring', stiffness: 560, damping: 24, mass: 0.9 } : { duration: 0 }}
      >
        <rect x={-74} y={-16} width={148} height={32} transform="rotate(45)" style={{ fill: xFill, transition: 'fill 220ms' }} />
        <rect x={-74} y={-16} width={148} height={32} transform="rotate(-45)" style={{ fill: xFill, transition: 'fill 220ms' }} />
      </motion.g>
      {play && (
        <motion.circle
          r={124}
          fill="none"
          strokeWidth={3}
          style={{ stroke: 'var(--c-signal)' }}
          initial={{ scale: 1, opacity: 0 }}
          animate={{ scale: [1, 1.42], opacity: [0.9, 0] }}
          transition={{ delay: 1.06, duration: 0.75, ease: 'easeOut' }}
        />
      )}
    </svg>
  );
}

/** The mark alone, for the header and small places. */
export function Mark({ className, title = 'Xeal' }: { className?: string; title?: string }) {
  return (
    <svg viewBox="-200 -200 400 400" className={className} role="img" aria-label={title}>
      <circle r={150} fill="none" strokeWidth={36} style={{ stroke: 'currentColor' }} />
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={i} x={-17} y={-186} width={34} height={72} transform={`rotate(${i * 45})`} style={{ fill: 'var(--c-signal)' }} />
      ))}
      <rect x={-80} y={-24} width={160} height={48} transform="rotate(45)" style={{ fill: 'currentColor' }} />
      <rect x={-80} y={-24} width={160} height={48} transform="rotate(-45)" style={{ fill: 'currentColor' }} />
    </svg>
  );
}
