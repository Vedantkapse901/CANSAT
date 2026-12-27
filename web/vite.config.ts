import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Local development: the PHP server from tests/api/run.mjs --serve
  server: { port: 5173, proxy: { '/api': process.env.TCC_API ?? 'http://127.0.0.1:8088' } },
  build: { chunkSizeWarningLimit: 700 },
});
