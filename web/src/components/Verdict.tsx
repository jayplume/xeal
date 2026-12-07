import { motion, useReducedMotion } from 'framer-motion';
import { FACTS } from '../lib/rules/facts.ts';
import { nearestAdmit } from './TruthTable.tsx';

export interface DoorAnswer {
  bits: number;
  admitted: boolean;
  usedUp: boolean;
  uses: number;
}

/** Why a door said no, per fact: [when the fact is missing, when the fact is present but must not be]. */
const WHY: Record<number, [string, string]> = {
  0: ['The pass was revoked or refunded, or the event was cancelled.', 'This door admits only passes that are no longer valid.'],
  1: ['This door is closed right now.', 'This door admits only while it is closed.'],
  2: ['The code is not live: it is over 90 seconds old or was already used once. Show the live code again.', 'This door wants a code that is not live.'],
  3: ["The code is not from the holder's phone, or from a phone the holder approved.", 'This door wants a code that is not from the holder.'],
  4: ['This door needs a staff scan.', 'This door is self-serve: staff cannot scan it.'],
  5: ['The pass was resold, and this door admits only the first holder.', 'This door admits only resold passes.'],
  6: ['This door is for VIP passes.', 'This door is not for VIP passes.'],
  7: ['This door admits only passes that have been through it before.', 'This pass has already been through this door.'],
};

export function denialReasons(a: DoorAnswer, table: bigint | null | undefined, maxUses?: number): string[] {
  if (a.admitted) return [];
  if (a.usedUp) return [`This pass has used all ${maxUses ?? a.uses} entries this door allows.`];
  if (table === null || table === undefined) return ['The door rule said no.'];
  const y = nearestAdmit(table, a.bits);
  if (y === null) return ['This door admits no one.'];
  const out: string[] = [];
  for (let b = 0; b < 8; b++) {
    if (((a.bits ^ y) >> b) & 1) out.push(WHY[b][((a.bits >> b) & 1) === 0 ? 0 : 1]);
  }
  return out;
}

interface Props {
  answer: DoorAnswer;
  table?: bigint | null;
  used?: number[] | null;
  maxUses?: number;
  door?: string;
  compact?: boolean;
}

/** The answer at the door, big enough to read from two metres. */
export function Verdict({ answer, table, used, maxUses, door, compact = false }: Props) {
  const reduce = useReducedMotion();
  const reasons = denialReasons(answer, table, maxUses);
  return (
    <motion.div
      key={`${answer.admitted}-${answer.bits}-${answer.usedUp}`}
      initial={reduce ? false : { scale: 0.96, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ duration: 0.22, ease: [0.2, 0.9, 0.1, 1] }}
      className={answer.admitted ? 'bg-signal text-signal-ink' : 'bg-deck border-2 border-void void-hatch'}
      role="status"
      aria-live="assertive"
    >
      <div className={compact ? 'p-5' : 'p-6 md:p-8'}>
        {door && <p className={`text-sm font-semibold ${answer.admitted ? '' : 'text-fog'}`}>{door}</p>}
        <p className={`t-display ${compact ? 'text-4xl' : 'text-[clamp(2.6rem,7vw,4.6rem)]'} mt-1`}>
          {answer.admitted ? 'Admit' : 'No entry'}
        </p>
        {!answer.admitted && reasons.length > 0 && (
          <ul className="mt-4 space-y-1.5 text-[0.98rem]">
            {reasons.map((r) => (
              <li key={r} className="flex gap-2.5">
                <span className="mt-[0.55rem] w-2 h-2 shrink-0 bg-chalk" aria-hidden />
                <span>{r}</span>
              </li>
            ))}
          </ul>
        )}
        {!compact && (
          <div className="mt-6 grid grid-cols-4 sm:grid-cols-8 gap-[3px]">
            {FACTS.map((f) => {
              const on = ((answer.bits >> f.bit) & 1) === 1;
              const quiet = used ? !used.includes(f.bit) : false;
              return (
                <div
                  key={f.key}
                  className={`px-2 py-2 text-[0.72rem] leading-tight font-semibold ${
                    answer.admitted
                      ? on
                        ? 'bg-signal-ink text-signal'
                        : 'border-2 border-signal-ink/40'
                      : on
                        ? 'bg-signal text-signal-ink'
                        : 'bg-deck border-2 border-rail text-fog'
                  }`}
                  style={{ opacity: quiet ? 0.55 : 1 }}
                  title={f.question}
                >
                  {f.label}
                  <span className="block font-normal opacity-80">{on ? 'yes' : 'no'}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </motion.div>
  );
}
