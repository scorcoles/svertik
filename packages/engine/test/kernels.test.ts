// The kernels (Rust, WebAssembly): the same drawing as the TypeScript version, but sooner.
//
// The gate is the only thing that matters: with the kernel and without it, the SVG is exactly the
// same, byte by byte. If the module is not compiled, the tests are skipped (the engine still works).

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { builtins, createEngine } from '../src';
import { sampleScene } from '../src/animation';
import { initKernels, kernels, setKernels } from '../src/kernels';
import type { SceneV1 } from '../src/scene';
import { difference, intersection, union, xor, type MultiPolygon, type Polygon, type Ring } from '../src/polygon';

// The tests run under vite: the file is read from disk and given to the kernel loader.
const here = dirname(fileURLToPath(import.meta.url));
const wasm = resolve(here, '../src/kernels/svertik_kernels.wasm');
const there = existsSync(wasm);
const bytes = there ? readFileSync(wasm) : null;

/** The blobs that melt, in a group (so the effect sees several elements). */
const blobs = (): SceneV1 => ({
  version: 1,
  objects: [
    {
      kind: 'group',
      id: 'g',
      name: 'g',
      stack: [{ id: 'mb', type: 'metaball', params: { reach: 40, grow: 4, quality: 120 } }],
      children: [
        { kind: 'shape', id: 'a', name: 'a', shape: 'ellipse', params: { width: 60, height: 60, fillColor: '#09fdd1' }, stack: [], transform: { x: -20, y: 0 } },
        { kind: 'shape', id: 'b', name: 'b', shape: 'star', params: { radius: 34, points: 5, fillColor: '#ff2a5f' }, stack: [], transform: { x: 26, y: 8 } },
      ],
    },
  ],
});

/** The SVG of a scene, frame by frame like the player (the engine is not idempotent). */
const draw = (scene: SceneV1, frames = 12): string => {
  const engine = createEngine(builtins);
  let svg = '';
  for (let i = 0; i < frames; i++) svg = engine.toSVG(sampleScene(scene, i / 30));
  return svg;
};

const load = async (): Promise<void> => {
  setKernels(null);
  expect(await initKernels(bytes!)).not.toBeNull();
};

afterEach(() => setKernels(null));

describe.skipIf(!there)('kernels', () => {
  it('the module loads and exposes the metaball kernel', async () => {
    await load();
    expect(kernels()).not.toBeNull();
  });

  it('the metaball gives the same SVG with the kernel and without it', async () => {
    setKernels(null);
    const without = draw(blobs());
    await load();
    expect(draw(blobs())).toBe(without);
  });

  it('the rest of the scene does not notice the kernel', async () => {
    // The random seed is per scene, and the kernel must not change the drawing of anything else.
    const scene = blobs();
    scene.objects.push({
      kind: 'shape',
      id: 's',
      name: 's',
      shape: 'ellipse',
      params: { width: 20, height: 20 },
      stack: [{ id: 'gr', type: 'grain', params: { amount: 0.4 } }],
    });
    setKernels(null);
    const without = draw(scene);
    await load();
    expect(draw(scene)).toBe(without);
  });

  it('the kernel returns outlines', async () => {
    await load();
    const loops = kernels()!.metaball({
      reach: 40,
      grow: 4,
      quality: 120,
      box: [-60, -50, 60, 50],
      shapes: [
        {
          rings: [Array.from({ length: 128 }, (_, i) => [Math.cos((i / 128) * Math.PI * 2) * 30, Math.sin((i / 128) * Math.PI * 2) * 30]).flat()],
          box: [-30, -30, 30, 30],
        },
      ],
    });
    expect(loops.length).toBeGreaterThan(0);
    expect(loops[0]!.length).toBeGreaterThan(16);
  });

  // The boolean operations are another algorithm than polygon-clipping's: the same surfaces, not the same points.
  const area = (surface: MultiPolygon) => surface.flat().reduce((sum, ring) => sum + ring.reduce((a, p, i) => { const q = ring[(i + 1) % ring.length]!; return a + (p[0] * q[1] - q[0] * p[1]) / 2; }, 0), 0);
  const box = (x: number, y: number, side: number): Ring => [[x, y], [x + side, y], [x + side, y + side], [x, y + side], [x, y]];
  /** A square of 10 with a hole of 4 in its middle, drawn the "wrong" way round (both rings clockwise). */
  const frame: Polygon = [box(0, 0, 10).reverse(), box(3, 3, 4).reverse()];
  const cut: Polygon = [box(5, 0, 10)];

  it('the boolean operations give the same surfaces with the kernel and without it', async () => {
    const cases: [string, () => MultiPolygon, number][] = [
      ['union', () => union(frame, cut), 84 + 100 - 42],
      ['intersection', () => intersection(frame, cut), 50 - 8],
      ['difference', () => difference(frame, cut), 50 - 8],
      ['xor', () => xor(frame, cut), 100],
      // Several at once: what an odd number of them cover.
      ['xor of rings', () => xor([box(0, 0, 10)], [box(2, 2, 6)], [box(4, 4, 2)]), 100 - 36 + 4],
      ['difference of several', () => difference([box(0, 0, 10)], [box(-1, -1, 3)], [box(8, 8, 5)]), 100 - 4 - 4],
      ['intersection of three', () => intersection([box(0, 0, 10)], [box(5, 0, 10)], [box(0, 5, 10)]), 25],
      // An outline that crosses itself (a bow tie): both sides of the crossing are inside.
      ['bow tie', () => intersection([[[0, 0], [10, 10], [10, 0], [0, 10], [0, 0]]], [box(0, 0, 10)]), 50],
    ];
    for (const [name, run, expected] of cases) {
      setKernels(null);
      const slow = run();
      await load();
      expect(kernels()!.boolean, 'the module has the boolean kernel').toBeTypeOf('function');
      const fast = run();
      expect(area(fast), name).toBeCloseTo(expected, 6);
      expect(area(fast), name).toBeCloseTo(area(slow), 6);
    }
  });

  it('the boolean kernel gives rings as polygon-clipping does: closed, outlines one way and holes the other', async () => {
    await load();
    const [polygon] = union(frame);
    expect(polygon).toHaveLength(2);
    for (const ring of polygon!) expect(ring[0]).toEqual(ring.at(-1));
    expect(area([[polygon![0]!]])).toBeCloseTo(100, 6);
    expect(area([[polygon![1]!]])).toBeCloseTo(-16, 6);
    expect(union([])).toEqual([]);
    expect(difference([], cut)).toEqual([]);
  });
});
