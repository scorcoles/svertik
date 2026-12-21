import { describe, expect, it } from 'vitest';
import { initKernels } from '@svertik/engine';
import { BOOT_STAGES } from './boot';

describe('boot', () => {
  it('loads the chunks in stages', () => {
    // Startup stages: core, engine, UI, effects… Each its own async chunk, in order.
    expect(BOOT_STAGES.map((s) => s.id)).toEqual(['core', 'engine', 'ui', 'effects']);
    expect(BOOT_STAGES.map((s) => s.label)).toEqual(['Loading Core', 'Loading Engine', 'Loading UI', 'Loading Effects']);
  });

  it('every stage loads its chunk', async () => {
    // The kernels from disk first: under happy-dom the engine would download them from a server there is none of
    // (and import.meta.url is not a file there: the path is from this package, where its tests run).
    // (Node's fs as the engine reaches it: this package has no Node types.)
    const proc = (globalThis as unknown as { process: { cwd(): string; getBuiltinModule(id: string): { readFileSync(path: string): Uint8Array } } }).process;
    const wasm = proc.getBuiltinModule('node:fs').readFileSync(`${proc.cwd()}/../../packages/engine/src/kernels/svertik_kernels.wasm`);
    expect(await initKernels(wasm)).not.toBeNull();
    for (const stage of BOOT_STAGES) {
      await stage.run();
    }
  }, 60_000); // it imports every chunk: slow when every package's tests run at once
});
