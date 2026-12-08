import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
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
