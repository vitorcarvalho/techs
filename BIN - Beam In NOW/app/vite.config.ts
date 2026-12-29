import { resolve } from 'node:path';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vitest/config';

const root = import.meta.dirname;

export default defineConfig(({ mode }) => ({
  // Relative paths, so the same build runs on any mirror, subfolder or IPFS gateway.
  base: './',
  // Phones only allow the camera and location on HTTPS, so LAN testing uses a self-signed certificate.
  plugins: mode === 'https' ? [basicSsl()] : [],
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        index: resolve(root, 'index.html'),
        watch: resolve(root, 'watch.html'),
        broadcast: resolve(root, 'broadcast.html'),
      },
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
  },
}));
