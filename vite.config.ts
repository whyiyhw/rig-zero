import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  assetsInclude: ['**/*.glb'],
  resolve: {
    alias: {
      '@core': path.resolve(import.meta.dirname, 'packages/core/src'),
      '@scene': path.resolve(import.meta.dirname, 'packages/scene/src'),
      '@audio': path.resolve(import.meta.dirname, 'packages/audio/src'),
      '@assets': path.resolve(import.meta.dirname, 'packages/assets/src'),
      '@ui': path.resolve(import.meta.dirname, 'packages/ui/src'),
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      input: {
        main: path.resolve(import.meta.dirname, 'index.html'),
      },
    },
  },
  worker: {
    format: 'es',
  },
});
