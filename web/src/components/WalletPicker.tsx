import { useEffect } from 'react';
import { useWallet } from '../lib/chain/wallet.tsx';

export function WalletPicker() {
  const w = useWallet();
  useEffect(() => {
    if (!w.picker) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && w.closePicker();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [w.picker, w]);
  if (!w.picker) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/80 backdrop-blur-sm p-0 sm:p-6"
      onClick={w.closePicker}
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallet-title"
    >
      <div className="panel w-full sm:max-w-md p-6 sm:p-7" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="wallet-title" className="t-head text-2xl">
              Connect a wallet
            </h2>
            <p className="hint mt-2">Xeal runs on X Layer. If your wallet is on another network, it will ask to switch.</p>
          </div>
          <button className="text-fog hover:text-chalk p-1 -m-1" onClick={w.closePicker} aria-label="Close">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden>
              <path d="M4 4l12 12M16 4 4 16" stroke="currentColor" strokeWidth="2.4" />
            </svg>
          </button>
        </div>
        <div className="mt-6 grid gap-2">
          {w.options.map((o) => (
            <button
              key={o.id}
              className="btn justify-start w-full h-14"
              disabled={w.busy}
              onClick={() => void w.connect(o)}
            >
              {o.icon ? <img src={o.icon} alt="" className="w-7 h-7" /> : <span className="w-7 h-7 bg-rail" aria-hidden />}
              <span>{o.name}</span>
            </button>
          ))}
          {w.options.length === 0 && (
            <div className="text-sm space-y-3">
              <p>No wallet was found in this browser.</p>
              <p className="text-fog">
                Install{' '}
                <a className="link" href="https://web3.okx.com/download" target="_blank" rel="noreferrer">
                  OKX Wallet
                </a>{' '}
                or open this page in the OKX app's browser. You do not need a wallet to try the Judges' Door.
              </p>
            </div>
          )}
        </div>
        {w.error && <p className="mt-4 text-sm border-l-4 border-steel pl-3">{w.error}</p>}
      </div>
    </div>
  );
}
