import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// VITE_STATIC=true -> versão GitHub Pages + Google Sheets (os serviços do servidor rodam no navegador)
const STATIC = process.env.VITE_STATIC === 'true';
const shim = fileURLToPath(new URL('./client/src/static/db-shim.js', import.meta.url));

export default defineConfig({
  root: 'client',
  base: STATIC ? './' : '/',
  plugins: [react()],
  resolve: { alias: STATIC ? [{ find: /^\.\.\/db$/, replacement: shim }] : [] },
  build: { outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 2500 },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3001' } },
});
