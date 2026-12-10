import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

// One self-contained page: three.js, shaders and workers are all inlined, so it runs from disk and from Pages.
export default defineConfig({
  root: path.join(root, 'src'),
  base: './',
  plugins: [viteSingleFile()],
  // classic workers, so the page also runs when opened straight from disk
  worker: { format: 'iife' },
  build: {
    target: 'esnext',
    outDir: path.join(root, 'dist'),
    emptyOutDir: true,
    assetsInlineLimit: 100000000,
    chunkSizeWarningLimit: 8000,
    modulePreload: false,
  },
});
