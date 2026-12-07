import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Which copy this build is: "web" (Vercel, with the gas helper) or "deweb" (stored on X Layer, talks only to
// X Layer's own nodes). index.html carries it so the DeWEB publisher can refuse a web build.
process.env.VITE_HOSTING ??= 'web';

// Relative asset paths: the same build runs on Vercel and on TapeOut DeWEB gateways.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: './',
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
  },
  server: { port: 5173 },
});
