import { defineConfig } from 'vitest/config';
import { legalNotices } from '../../scripts/legal-notices';
import { version } from './package.json';

// The Play page, in its own build: it shares no chunks with the editor and carries only the engine and
// the effects the scene uses (each effect, a chunk). In the editor's build, the effects barrel is
// in the graph and dynamic imports would no longer split the chunks.
export default defineConfig({
  // Its third-party list apart from the editor's (same folder): Export › Web (.zip) packs it as THIRD-PARTY-NOTICES.txt.
  plugins: [legalNotices({ product: 'Play', version, build: 'pnpm --filter @svertik/editor build', prefix: 'play-' })],
  base: './',
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    // The list of this page's files: Export › Web (.zip) packs them with the scene.
    manifest: 'play-manifest.json',
    // svertikGL with three.js WebGPU is one chunk of about 960 kB, already loaded apart and needed whole to paint.
    chunkSizeWarningLimit: 1100,
    rollupOptions: {
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
      },
      input: { play: 'play.html' },
    },
  },
});
