import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { serviceWorker } from './scripts/sw-plugin.mjs';

export default defineConfig({
  plugins: [react(), serviceWorker()],
  base: './',
  server: { host: true },
  build: {
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: { main: 'index.html', prancha: 'prancha.html' },
      output: { manualChunks: { three: ['three'] } },
    },
  },
});
