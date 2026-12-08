import { defineConfig } from 'vitest/config';

// KERNELS=1: with the Rust kernels loaded in every test (see test/kernels-on.setup.ts).
export default defineConfig({ test: { environment: 'happy-dom', setupFiles: process.env.KERNELS ? ['./test/kernels-on.setup.ts'] : [] } });
