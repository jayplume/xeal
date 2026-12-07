import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { publicClient } from './chain/client.ts';

export interface Async<T> {
  data?: T;
  error?: unknown;
  loading: boolean;
  reload: () => void;
}

/** Run `fn` when `deps` change (and every `refreshMs`), keeping the last good value while it reloads. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], opts: { refreshMs?: number; enabled?: boolean } = {}): Async<T> {
  const [state, setState] = useState<{ data?: T; error?: unknown; loading: boolean }>({ loading: opts.enabled !== false });
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    if (opts.enabled === false) {
      setState((s) => ({ ...s, loading: false }));
      return;
    }
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fnRef.current().then(
      (data) => alive && setState({ data, loading: false }),
      (error) => alive && setState((s) => ({ data: s.data, error, loading: false })),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, opts.enabled]);

  useEffect(() => {
    if (!opts.refreshMs) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') setTick((x) => x + 1);
    }, opts.refreshMs);
    return () => clearInterval(t);
  }, [opts.refreshMs]);

  const reload = useCallback(() => setTick((x) => x + 1), []);
  return { ...state, reload };
}

/** Seconds since 1970, ticking. */
export function useNow(everyMs = 1000): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

// ── The latest X Layer block, shared by every component that shows it ──
let block: { number: bigint; at: number; gasPrice?: bigint } | null = null;
let blockError = false;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

async function pollBlock() {
  if (document.visibilityState !== 'visible' && block) return;
  try {
    const [number, gasPrice] = await Promise.all([publicClient.getBlockNumber({ cacheTime: 0 }), publicClient.getGasPrice()]);
    if (!block || number !== block.number) {
      block = { number, at: Date.now(), gasPrice };
      blockError = false;
      listeners.forEach((l) => l());
    }
  } catch {
    if (!blockError) {
      blockError = true;
      listeners.forEach((l) => l());
    }
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  if (!timer) {
    void pollBlock();
    timer = setInterval(pollBlock, 2500);
  }
  return () => {
    listeners.delete(l);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

export function useBlock() {
  return useSyncExternalStore(
    subscribe,
    () => block,
    () => null,
  );
}

export function useBlockError() {
  return useSyncExternalStore(
    subscribe,
    () => blockError,
    () => false,
  );
}

/** Copy to clipboard with a short-lived "copied" flag. */
export function useCopy(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false);
  const copy = useCallback((text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    });
  }, []);
  return [copied, copy];
}

export function useMedia(query: string): boolean {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return m;
}
