import { useEffect, useState } from 'react';
import type { Address } from 'viem';
import { CODE_ROTATE, encodeDoorCode, present, type Presentation } from './chain/door.ts';
import { syncClock } from './clock.ts';

export interface LiveCode {
  text: string;
  p: Presentation;
  /** When this code was made (ms), for the countdown. */
  at: number;
}

/** A fresh door code every few seconds, signed by this browser's key. */
export function useLiveCode(passId: bigint | null | undefined, holder: Address | null | undefined, enabled = true) {
  const [code, setCode] = useState<LiveCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    setCode(null);
    if (!enabled || !passId || !holder) return;
    let alive = true;
    const make = async () => {
      try {
        await syncClock();
        const p = await present(passId, holder);
        if (alive) {
          setCode({ text: encodeDoorCode(passId, p), p, at: Date.now() });
          setError(null);
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      }
    };
    void make();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void make();
    }, CODE_ROTATE * 1000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [passId, holder, enabled, nonce]);
  return { code, error, refresh: () => setNonce((n) => n + 1) };
}
