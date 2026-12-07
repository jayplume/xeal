import { motion, useReducedMotion } from 'framer-motion';
import { Component, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { APP_URL, deployment, explorerAddress, ONCHAIN_COPY, RPC_URLS, TAPEOUT } from '../lib/chain/config.ts';
import { siteStatus } from '../lib/chain/reads.ts';
import { useWallet } from '../lib/chain/wallet.tsx';
import { fmtInt, short } from '../lib/format.ts';
import { useAsync, useBlock, useBlockError } from '../lib/hooks.ts';
import { explain } from '../lib/errors.ts';
import { getTheme, setTheme, type Theme } from '../lib/theme.ts';
import { Mark } from './Seal.tsx';
import { WalletPicker } from './WalletPicker.tsx';

const NAV = [
  { to: '/try', label: 'Try it' },
  { to: '/events', label: 'Events' },
  { to: '/scan', label: 'Scan' },
  { to: '/organize', label: 'Organize' },
  { to: '/rules', label: 'Door rules' },
  { to: '/proof', label: 'Proof' },
];

export const isLocal = RPC_URLS[0]?.includes('127.0.0.1') || RPC_URLS[0]?.includes('localhost');

function ThemeToggle() {
  const [t, setT] = useState<Theme>(getTheme());
  useEffect(() => {
    const on = (e: Event) => setT((e as CustomEvent<Theme>).detail);
    window.addEventListener('xeal:theme', on);
    return () => window.removeEventListener('xeal:theme', on);
  }, []);
  const next = t === 'dark' ? 'light' : 'dark';
  return (
    <button
      className="w-10 h-10 inline-flex items-center justify-center border-2 border-transparent hover:border-rail text-chalk"
      onClick={() => setTheme(next)}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
    >
      {t === 'dark' ? (
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
          <circle cx="10" cy="10" r="4" fill="currentColor" />
          {Array.from({ length: 8 }, (_, i) => (
            <rect key={i} x="9" y="1" width="2" height="3.4" fill="currentColor" transform={`rotate(${i * 45} 10 10)`} />
          ))}
        </svg>
      ) : (
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
          <path d="M14.5 13.6A6.6 6.6 0 0 1 7.4 3.2a7 7 0 1 0 7.1 10.4Z" fill="currentColor" />
        </svg>
      )}
    </button>
  );
}

/** Links between the two copies of the app: the web copy (gasless) and the one stored on X Layer. */
function OnChainCopy() {
  const site = useAsync(siteStatus, [], { enabled: !ONCHAIN_COPY && !!deployment });
  if (ONCHAIN_COPY)
    return (
      <>
        <a href="/.tape/status" className="hover:text-signal">
          Gateway status of this copy
        </a>
        {APP_URL && (
          <a href={APP_URL} target="_blank" rel="noreferrer" className="hover:text-signal">
            Web copy, gas on us
          </a>
        )}
      </>
    );
  const s = site.data;
  if (!s?.opened || !s.live || s.files === 0) return null;
  return (
    <a href={`${s.url}/`} target="_blank" rel="noreferrer" className="hover:text-signal">
      This app, served from X Layer
    </a>
  );
}

function WalletChip() {
  const w = useWallet();
  const [open, setOpen] = useState(false);
  if (!w.account)
    return (
      <button className="btn btn-sm" onClick={w.openPicker} aria-label="Connect a wallet">
        Connect
      </button>
    );
  return (
    <div
      className="relative"
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOpen(false)}
    >
      <button
        className="btn btn-sm"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`Wallet ${short(w.account, 4)}: passes, events, disconnect`}
      >
        <span className="w-2 h-2 bg-signal" aria-hidden />
        <span className="t-mono" aria-hidden>
          {short(w.account, 4)}
        </span>
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-56 panel p-2 z-50" onMouseLeave={() => setOpen(false)}>
          <p className="px-2 py-1.5 text-xs text-fog">{w.walletName}</p>
          <Link to="/passes" className="block px-2 py-2 hover:bg-deck-2" onClick={() => setOpen(false)}>
            My passes
          </Link>
          <Link to="/organize" className="block px-2 py-2 hover:bg-deck-2" onClick={() => setOpen(false)}>
            My events
          </Link>
          <a href={explorerAddress(w.account)} target="_blank" rel="noreferrer" className="block px-2 py-2 hover:bg-deck-2">
            On the explorer
          </a>
          <button
            className="block w-full text-left px-2 py-2 hover:bg-deck-2 text-fog"
            onClick={() => {
              w.disconnect();
              setOpen(false);
            }}
          >
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}

export function ChainStatus({ className = '' }: { className?: string }) {
  const b = useBlock();
  const err = useBlockError();
  return (
    <span className={`inline-flex items-center gap-2 text-sm ${className}`} aria-live="off">
      <span className="live-dot" style={err ? { animation: 'none', background: 'var(--c-void)' } : undefined} aria-hidden />
      <span>{isLocal ? 'X Layer fork (local)' : 'X Layer mainnet'}</span>
      <span className="text-fog t-num">{err ? 'not answering' : b ? `block ${fmtInt(b.number)}` : 'connecting'}</span>
    </span>
  );
}

/**
 * One page failing must not blank the whole app: the header, footer and other pages keep working, and
 * the page says what went wrong. Keyed by route above, so moving to another page clears it.
 */
class PageError extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    if (this.state.error === null) return this.props.children;
    return (
      <div className="mx-auto max-w-[1240px] px-5 py-16" role="alert">
        <h1 className="t-head text-[2rem]">This page hit a problem</h1>
        <p className="text-fog mt-3 max-w-xl">{explain(this.state.error)}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button className="btn btn-primary" onClick={() => window.location.reload()}>
            Reload the page
          </button>
          <Link className="btn" to="/">
            Go to the front page
          </Link>
        </div>
      </div>
    );
  }
}

export function Layout({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  const reduce = useReducedMotion();
  useEffect(() => {
    setMenu(false);
    window.scrollTo({ top: 0 });
  }, [loc.pathname]);

  return (
    <div className="min-h-dvh flex flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] btn btn-sm btn-primary">
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b-2 border-rail bg-ink/92 backdrop-blur-md">
        <div className="mx-auto max-w-[1240px] px-5 h-16 flex items-center gap-4">
          <Link to="/" className="flex items-center gap-2.5 shrink-0" aria-label="Xeal home">
            <Mark className="w-8 h-8 text-chalk" />
            <span className="t-display text-[1.7rem] leading-none">Xeal</span>
          </Link>
          <nav className="hidden lg:flex items-stretch h-full ml-6" aria-label="Main">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                className={({ isActive }) =>
                  `relative px-3.5 flex items-center font-semibold text-[0.95rem] transition-colors ${
                    isActive ? 'text-chalk' : 'text-fog hover:text-chalk'
                  }`
                }
                style={{ fontStretch: '108%' }}
              >
                {({ isActive }) => (
                  <>
                    {n.label}
                    {isActive && <span className="absolute left-3.5 right-3.5 bottom-0 h-[3px] bg-signal" aria-hidden />}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <div className="hidden sm:block">
              <WalletChip />
            </div>
            <button
              className="lg:hidden w-10 h-10 inline-flex items-center justify-center border-2 border-rail"
              onClick={() => setMenu((m) => !m)}
              aria-expanded={menu}
              aria-label="Menu"
            >
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
                {menu ? <path d="M3 3l12 12M15 3 3 15" stroke="currentColor" strokeWidth="2.4" /> : <path d="M2 4h14M2 9h14M2 14h14" stroke="currentColor" strokeWidth="2.4" />}
              </svg>
            </button>
          </div>
        </div>
        {menu && (
          <nav className="lg:hidden border-t-2 border-rail bg-ink" aria-label="Main">
            <div className="mx-auto max-w-[1240px] px-5 py-3 grid">
              {NAV.map((n) => (
                <NavLink key={n.to} to={n.to} className={({ isActive }) => `py-3 t-sub text-xl ${isActive ? 'text-signal' : ''}`}>
                  {n.label}
                </NavLink>
              ))}
              <NavLink to="/passes" className="py-3 t-sub text-xl">
                My passes
              </NavLink>
              <div className="py-3 sm:hidden">
                <WalletChip />
              </div>
            </div>
          </nav>
        )}
      </header>

      {!deployment && (
        <div className="border-b border-rail">
          <p className="mx-auto max-w-[1240px] px-5 py-2.5 text-sm text-fog">
            Xeal's contracts and door circuits are not on X Layer mainnet yet, so events, passes and doors are empty here. What works now:{' '}
            <Link to="/rules" className="text-chalk underline underline-offset-2">
              write a door rule
            </Link>
            , check every case in your browser and tape it out as your own TapeOut circuit, and{' '}
            <Link to="/proof" className="text-chalk underline underline-offset-2">
              read the TapeOut contracts Xeal uses
            </Link>
            .
          </p>
        </div>
      )}

      <main id="main" className="flex-1">
        <motion.div
          key={loc.pathname}
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        >
          <PageError>{children}</PageError>
        </motion.div>
      </main>

      <footer className="border-t-2 border-rail mt-24">
        <div className="mx-auto max-w-[1240px] px-5 py-12 grid gap-10 md:grid-cols-[1.5fr_1fr_1fr]">
          <div>
            <div className="flex items-center gap-2.5">
              <Mark className="w-7 h-7 text-chalk" />
              <span className="t-display text-2xl">Xeal</span>
            </div>
            <p className="text-fog mt-4 max-w-sm">
              Event passes whose door rules are TapeOut circuits on X Layer. Read the rule before you buy. Nobody can change it after.
            </p>
            <ChainStatus className="mt-6" />
            {ONCHAIN_COPY && (
              <p className="text-fog text-sm mt-3 max-w-sm">
                This copy is stored on X Layer and served by a TapeOut gateway that checks every file against its fingerprint on
                chain.
              </p>
            )}
          </div>
          <div className="grid content-start gap-2.5 text-[0.95rem]">
            <Link to="/try" className="hover:text-signal">
              Walk through the Judges' Door
            </Link>
            <Link to="/events" className="hover:text-signal">
              Events
            </Link>
            <Link to="/passes" className="hover:text-signal">
              My passes
            </Link>
            <Link to="/scan" className="hover:text-signal">
              Scan at a door
            </Link>
            <Link to="/organize" className="hover:text-signal">
              Organize an event
            </Link>
            <Link to="/rules" className="hover:text-signal">
              Write a door rule
            </Link>
          </div>
          <div className="grid content-start gap-2.5 text-[0.95rem]">
            <Link to="/proof" className="hover:text-signal">
              Contracts and circuits
            </Link>
            {deployment && (
              <a href={explorerAddress(deployment.xeal)} target="_blank" rel="noreferrer" className="hover:text-signal">
                Xeal contract
              </a>
            )}
            <a href={explorerAddress(TAPEOUT.cpu0)} target="_blank" rel="noreferrer" className="hover:text-signal">
              TapeOut processor 0
            </a>
            <OnChainCopy />
            <a href="https://tapeout.net" target="_blank" rel="noreferrer" className="hover:text-signal">
              TapeOut
            </a>
            <a href="https://web3.okx.com/xlayer" target="_blank" rel="noreferrer" className="hover:text-signal">
              X Layer
            </a>
          </div>
        </div>
      </footer>
      <WalletPicker />
    </div>
  );
}
