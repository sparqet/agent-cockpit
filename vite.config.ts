import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/web',
  plugins: [react()],
  build: { outDir: '../../dist', emptyOutDir: true, chunkSizeWarningLimit: 1100 },
  server: { host: '127.0.0.1', port: 4401, proxy: { '/api': { target: 'http://127.0.0.1:4400', ws: true } } },
});
