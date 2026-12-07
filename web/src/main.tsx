import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { WalletProvider } from './lib/chain/wallet.tsx';
import './styles.css';

// The pre-paint script in index.html sets the theme; this covers hosts that block inline scripts.
if (!document.documentElement.dataset.theme) {
  try {
    document.documentElement.dataset.theme = localStorage.getItem('xeal.theme') === 'light' ? 'light' : 'dark';
  } catch {
    document.documentElement.dataset.theme = 'dark';
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WalletProvider>
      <App />
    </WalletProvider>
  </StrictMode>,
);
