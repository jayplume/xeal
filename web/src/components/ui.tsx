import { animate, useInView, useReducedMotion } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Hex } from 'viem';
import { explorerAddress, explorerTx } from '../lib/chain/config.ts';
import type { TxState } from '../lib/chain/tx.ts';
import { fmtInt, short } from '../lib/format.ts';
import { useCopy } from '../lib/hooks.ts';

export function Addr({ a, n = 4, link = true, className = '' }: { a?: string | null; n?: number; link?: boolean; className?: string }) {
  const [copied, copy] = useCopy();
  if (!a) return <span className="text-fog">none</span>;
  return (
    <span className={`inline-flex items-center gap-1.5 t-mono ${className}`}>
      {link ? (
        <a href={explorerAddress(a)} target="_blank" rel="noreferrer" className="link" title={a}>
          {short(a, n)}
        </a>
      ) : (
        <span title={a}>{short(a, n)}</span>
      )}
      <button
        type="button"
        onClick={() => copy(a)}
        className="text-fog hover:text-chalk transition-colors"
        aria-label={copied ? 'Copied' : 'Copy address'}
        title={copied ? 'Copied' : 'Copy'}
      >
        {copied ? <Check /> : <CopyIcon />}
      </button>
    </span>
  );
}

/**
 * A live number. It counts up the first time it scrolls into view and ticks to each new value after,
 * so a refresh that finds new passes is seen, not just swapped. Screen readers get the value itself.
 */
export function CountUp({ value }: { value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true, margin: '0px 0px -8% 0px' });
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(0);
  const at = useRef(0);
  useEffect(() => {
    if (!seen) return;
    if (reduce || at.current === value) {
      at.current = value;
      setShown(value);
      return;
    }
    const c = animate(at.current, value, {
      duration: at.current === 0 ? 1.1 : 0.6,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => {
        at.current = v;
        setShown(Math.round(v));
      },
    });
    return () => c.stop();
  }, [seen, value, reduce]);
  return (
    <span ref={ref}>
      <span aria-hidden>{fmtInt(shown)}</span>
      <span className="sr-only">{fmtInt(value)}</span>
    </span>
  );
}

export function TxLink({ hash, children }: { hash?: Hex | string; children?: ReactNode }) {
  if (!hash) return null;
  return (
    <a href={explorerTx(hash)} target="_blank" rel="noreferrer" className="link t-mono">
      {children ?? short(hash, 6)}
    </a>
  );
}

export function Ext({ href, children, className = 'link' }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {children}
    </a>
  );
}

export function TxStatus({ s, done }: { s: TxState; done?: ReactNode }) {
  if (s.phase === 'idle') return null;
  return (
    <div className="mt-3 text-sm" role="status" aria-live="polite">
      {s.phase === 'wallet' && <p className="text-fog">Confirm in your wallet.</p>}
      {s.phase === 'pending' && (
        <p className="text-fog">
          Sent. Waiting for X Layer to include it: <TxLink hash={s.hash} />
        </p>
      )}
      {s.phase === 'done' && (
        <p>
          {done ?? 'Done.'} {s.receipt && <span className="text-fog">Block {fmtInt(s.receipt.blockNumber)}.</span>} <TxLink hash={s.hash} />
        </p>
      )}
      {s.phase === 'error' && (
        <p className="border-l-4 border-steel pl-3 py-1">
          {s.error} {s.hash && <TxLink hash={s.hash} />}
        </p>
      )}
    </div>
  );
}

export function Note({ children, tone = 'plain' }: { children: ReactNode; tone?: 'plain' | 'warn' }) {
  return (
    <div className={`border-l-4 pl-4 py-2 text-sm ${tone === 'warn' ? 'border-signal' : 'border-steel'}`} role="note">
      {children}
    </div>
  );
}

export function Loading({ what = 'Reading X Layer' }: { what?: string }) {
  return (
    <div className="flex items-center gap-3 text-fog py-10" role="status">
      <span className="live-dot" aria-hidden />
      {what}…
    </div>
  );
}

export function Failure({ error, retry }: { error: unknown; retry?: () => void }) {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <div className="panel p-6 my-6">
      <p className="t-sub text-lg mb-2">X Layer did not answer that.</p>
      <p className="text-fog text-sm mb-4 break-words">{msg.split('\n')[0].slice(0, 280)}</p>
      {retry && (
        <button className="btn btn-sm" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

/** A short, plain status label. Valid is lit; everything else is quiet. */
export function Chip({ children, on = false }: { children: ReactNode; on?: boolean }) {
  return (
    <span
      className={`inline-flex items-center h-7 px-2.5 text-[0.8rem] font-semibold border-2 ${
        on ? 'bg-signal border-signal text-signal-ink' : 'border-rail text-chalk'
      }`}
      style={{ fontStretch: '108%' }}
    >
      {children}
    </span>
  );
}

export function PageHead({ title, children, aside }: { title: ReactNode; children?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="pt-10 pb-8 md:pt-16 md:pb-10 flex flex-col md:flex-row md:items-end gap-6 justify-between">
      <div className="max-w-3xl">
        <h1 className="t-display text-[clamp(2.2rem,6vw,4.4rem)]">{title}</h1>
        {children && <div className="mt-5 text-fog text-lg max-w-2xl leading-relaxed">{children}</div>}
      </div>
      {aside}
    </header>
  );
}

export function Crumb({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="inline-flex items-center gap-2 text-fog hover:text-chalk text-sm pt-8">
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
        <path d="M9 2 4 7l5 5" fill="none" stroke="currentColor" strokeWidth="2" />
      </svg>
      {children}
    </Link>
  );
}

export function CopyIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      <rect x="4" y="4" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M2 10V2h8" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  );
}

export function Check() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      <path d="m2 7 3.5 3.5L12 4" fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/** Eight squares, one per fact: the byte the door hands to the circuit. */
export function Bits({ bits, used, size = 14 }: { bits: number; used?: number[] | null; size?: number }) {
  return (
    <span className="inline-flex gap-[3px]" aria-label={`Facts byte ${bits.toString(2).padStart(8, '0')}`}>
      {Array.from({ length: 8 }, (_, i) => {
        const on = ((bits >> i) & 1) === 1;
        const quiet = used ? !used.includes(i) : false;
        return (
          <span
            key={i}
            style={{ width: size, height: size, opacity: quiet && !on ? 0.5 : 1 }}
            className={on ? 'bg-signal' : 'border-2 border-rail'}
          />
        );
      })}
    </span>
  );
}
