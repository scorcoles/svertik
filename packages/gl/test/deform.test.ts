import { describe, expect, it } from 'vitest';
import { apply, builtins, createEngine, noise2D, sampleScene, type SceneV1 } from '@svertik/engine';
import { deferredNoise, permutation } from '../src/deform';
import { createPainter } from '../src/painter';
import { instanceDepth, type InstanceData } from '../src/shader';

/** The shader's noise, step by step (deform.ts), on the CPU: indices wrapped with & 255 as the GPU does. */
function shaderNoise(p: Uint8Array, x: number, y: number): number {
  const perm = (i: number) => p[i & 255]!;
  const grad = (h: number, gx: number, gy: number) => {
    const hi = h & 7, s1 = hi & 1 ? -1 : 1, s2 = hi & 2 ? -1 : 1;
    return hi & 4 ? (hi & 2 ? gy : gx) * s1 : gx * s1 + gy * s2;
  };
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const xi = Math.floor(x), yi = Math.floor(y);
  const X = xi & 255, Y = yi & 255, xf = x - xi, yf = y - yi, u = fade(xf), v = fade(yf);
  const aa = perm(perm(X) + Y), ab = perm(perm(X) + Y + 1), ba = perm(perm(X + 1) + Y), bb = perm(perm(X + 1) + Y + 1);
  const x1 = grad(aa, xf, yf) + u * (grad(ba, xf - 1, yf) - grad(aa, xf, yf));
  const x2 = grad(ab, xf, yf - 1) + u * (grad(bb, xf - 1, yf - 1) - grad(ab, xf, yf - 1));
  return x1 + v * (x2 - x1);
}

// These look at Noise alone: Each stays the engine's (with svertikGL's own Each the copies are one batch, see each.test.ts).
const glModifiers = (defs: typeof builtins) => defs.map((d) => (d.type === 'noise' ? deferredNoise : d));

const burst = (rays: number, opacity = 1): SceneV1 => ({
  version: 1,
  document: { width: 1000, height: 1000 },
  objects: [{ kind: 'shape', id: 'b', name: 'B', shape: 'line', params: { length: 400, stroke: true, strokeColor: '#ffbfa3', strokeWidth: 1.5 }, opacity, stack: [
    { id: 'c', type: 'clone', params: { mode: 'linear', count: rays, offset: [0, 0], even: true } },
    { id: 'e', type: 'each', params: {}, children: [
      { id: 'r', type: 'transform', params: { rotation: { $expr: `element.index * 360 / ${rays}`, fallback: 0 } } },
      { id: 'n', type: 'noise', params: { amount: 0.1, scale: 3, seed: { $expr: 'element.index + 1', fallback: 1 }, evolution: { $expr: 'scene.time * 0.15', fallback: 0 } } },
    ] },
  ] }],
} as unknown as SceneV1);

describe('svertikGL noise', () => {
  it('the shader noise is the engine noise, for any seed', () => {
    for (const seed of [1, 2, 37, 7920]) {
      const p = permutation(seed), n = noise2D(seed);
      for (let i = 0; i < 200; i++) {
        const x = (i * 7.31) % 97 - 40, y = (i * 3.17) % 53 - 20;
        expect(shaderNoise(p, x, y)).toBeCloseTo(n(x, y), 12);
      }
    }
  });

  it('Noise left to the GPU: the points stay, the copies stay instances, and the shader lands where the engine would', () => {
    const gpu = createEngine(glModifiers(builtins), { locals: true });
    const cpu = createEngine(builtins);
    const at = (e: typeof gpu) => e.evaluateDocument({ ...sampleScene(burst(12), 2), at: 2 } as SceneV1).geometry;
    const g = at(gpu), c = at(cpu);
    expect(g.shapes).toHaveLength(12);
    g.shapes.forEach((shape, i) => {
      const own = shape.local!.shape, d = own.deform![0]!;
      expect(d.type).toBe('noise');
      // Where the shader puts the copy's first point: its matrix when Noise ran, the noise, then the rest.
      const src = own.instance!.source[0]!.start;
      const [bx, by] = apply(d.before!, src);
      const size = Math.max(d.bounds.width, d.bounds.height), f = d.params.scale! / size, A = d.params.amount! * size;
      const u = (bx - d.bounds.x) * f + d.params.evolution!, v = (by - d.bounds.y) * f;
      const moved: [number, number] = [bx + noise2D(d.params.seed!)(u, v) * A, by + noise2D(d.params.seed! + 7919)(u, v + d.params.evolution!) * A];
      const end = apply(shape.local!.matrix, moved);
      const want = c.shapes[i]!.subpaths[0]!.start;
      expect(end[0]).toBeCloseTo(want[0], 6);
      expect(end[1]).toBeCloseTo(want[1], 6);
    });
  });

  it('a burst of overlapping opaque rays is one instanced draw, built once', () => {
    const engine = createEngine(glModifiers(builtins), { locals: true });
    const painter = createPainter();
    const frame = (t: number) => painter.update(engine.evaluateDocument({ ...sampleScene(burst(70), t), at: t } as SceneV1).geometry, 1);
    expect(frame(0)).toEqual({ kept: 0, built: 1, batches: 1 });
    expect(frame(0.5)).toEqual({ kept: 70, built: 0, batches: 1 });
    painter.dispose();
  });

  it('translucent rays too: each at its own depth, nearer than the ones before', () => {
    const engine = createEngine(glModifiers(builtins), { locals: true });
    const painter = createPainter();
    const geo = engine.evaluateDocument({ ...sampleScene(burst(70, 0.85), 0), at: 0 } as SceneV1).geometry;
    expect(painter.update(geo, 1).batches).toBe(1);
    const [stroke] = painter.group.children as unknown as { material: { depthTest: boolean; opacity: number }; geometry: { instanceCount: number }; userData: { instances: InstanceData } }[];
    expect(stroke!.material.depthTest).toBe(true);
    expect(stroke!.material.opacity).toBeCloseTo(0.85);
    // Each copy's depth: growing in painting order.
    const z = Array.from({ length: stroke!.geometry.instanceCount }, (_, i) => instanceDepth(stroke!.userData.instances, i));
    expect(z).toHaveLength(70);
    expect(z.every((v, i) => i === 0 || v > z[i - 1]!)).toBe(true);
    painter.dispose();
  });
});
