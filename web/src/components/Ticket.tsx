import { motion, useReducedMotion } from 'framer-motion';
import type { ReactNode } from 'react';
import { CODE_ROTATE } from '../lib/chain/door.ts';
import type { LiveCode } from '../lib/live.ts';
import { QR } from './QR.tsx';

interface Props {
  event: string;
  passId?: bigint | null;
  tier?: number;
  status?: string;
  live?: boolean;
  code?: LiveCode | null;
  codeError?: string | null;
  holderLine?: ReactNode;
  children?: ReactNode;
  empty?: ReactNode;
  /** What to do when there is no pass yet, shown in the empty code square. */
  emptyAction?: ReactNode;
}

/** A pass as a ticket: the body says what it is, the stub carries the live door code. */
export function Ticket({ event, passId, tier = 0, status, live = true, code, codeError, holderLine, children, empty, emptyAction }: Props) {
  const reduce = useReducedMotion();
  return (
    <div className="bg-deck border-2 border-rail relative">
      <div className="p-6 pb-5">
        <div className="flex items-start justify-between gap-4">
          <p className="t-sub text-lg leading-tight">{event}</p>
          {status && (
            <span
              className={`shrink-0 h-7 px-2.5 inline-flex items-center text-[0.8rem] font-bold border-2 ${
                live ? 'bg-signal border-signal text-signal-ink' : 'border-rail text-fog'
              }`}
            >
              {status}
            </span>
          )}
        </div>
        {passId ? (
          <div className="mt-5 flex items-end justify-between gap-4">
            <p className="t-display text-[3.4rem] leading-none t-num">
              <span className="text-fog text-[2rem] align-top mr-1">#</span>
              {passId.toString()}
            </p>
            <p className="font-semibold text-right">{tier === 0 ? 'General' : 'VIP'}</p>
          </div>
        ) : (
          <div className="mt-5 text-fog">{empty ?? 'No pass yet.'}</div>
        )}
        {holderLine && <div className="mt-3 text-sm text-fog">{holderLine}</div>}
      </div>

      {/* Perforation with notches cut into both edges. */}
      <div className="relative h-5" aria-hidden>
        <span className="absolute -left-[2px] top-0 w-3 h-5 bg-ink border-y-2 border-r-2 border-rail" />
        <span className="absolute -right-[2px] top-0 w-3 h-5 bg-ink border-y-2 border-l-2 border-rail" />
        <span className="absolute left-4 right-4 top-1/2 border-t-2 border-dashed border-rail" />
      </div>

      <div className="p-6 pt-4">
        {passId && code ? (
          <div>
            <div className="bg-white p-2 mx-auto max-w-[17rem] relative overflow-hidden">
              <QR text={code.text} className="w-full h-auto block" label={`Live door code for pass ${passId}`} />
              {!reduce && (
                <motion.div
                  key={code.at}
                  aria-hidden
                  className="absolute inset-x-0 h-[3px] bg-signal pointer-events-none"
                  style={{ mixBlendMode: 'multiply', boxShadow: '0 0 12px 2px var(--c-signal)' }}
                  initial={{ top: '0%', opacity: 1 }}
                  animate={{ top: '100%', opacity: 0 }}
                  transition={{ duration: 0.75, ease: [0.4, 0, 0.2, 1] }}
                />
              )}
            </div>
            <div className="mt-4 h-1.5 bg-rail overflow-hidden" aria-hidden>
              <motion.div
                key={code.at}
                className="h-full bg-signal origin-left"
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: reduce ? 0 : CODE_ROTATE, ease: 'linear' }}
              />
            </div>
            <p className="mt-3 text-sm text-fog">
              Live code, signed in this browser every {CODE_ROTATE} seconds. A screenshot stops working after one scan.
            </p>
          </div>
        ) : passId && codeError ? (
          <p className="text-sm">{codeError}</p>
        ) : passId ? (
          <div className="aspect-square max-w-[17rem] mx-auto bg-deck-2 border-2 border-rail flex items-center justify-center text-fog text-sm">
            Signing a live code…
          </div>
        ) : (
          <div className="aspect-square max-w-[17rem] mx-auto border-2 border-dashed border-rail flex flex-col gap-4 items-center justify-center text-fog text-sm text-center p-6">
            The live code appears here once you have a pass.
            {emptyAction}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
