import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const clientDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: clientDir,
  envDir: path.resolve(clientDir, '..'),
  publicDir: path.resolve(clientDir, 'public'),
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:3001'
    }
  },
  build: {
    outDir: path.resolve(clientDir, '..', 'dist'),
    emptyOutDir: true
  }
});
