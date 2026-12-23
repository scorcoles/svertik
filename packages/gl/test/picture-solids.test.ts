// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { builtins, createEngine, solidBatchOf, type SceneV1, type Shape } from '@svertik/engine';
import { glModifiers } from '../src/modifiers';
import { createPainter } from '../src/painter';

const picture = { kind: 'object', id: 'pic', name: 'Pic', visible: false, source: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><image href="data:image/png;base64,AA==" width="10" height="10"/></svg>', stack: [] };
const fill = (params: object = {}) => ({ id: 'f', type: 'imagefill', params: { source: 'pic', ...params } });
const drawn = (shape: string, params: object, stack: object[]) => createEngine(glModifiers(builtins), { locals: true }).evaluateDocument({
  version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'o', name: 'O', shape, params, stack }, picture],
} as unknown as SceneV1).geometry;

describe('Image Fill on solids', () => {
  /** The different pictures laid on a solid, each with its faces. */
  const laid = (shape: string, params: object = {}, before: object[] = []) => {
    const g = drawn(shape, params, [...before, fill()]), faces = solidBatchOf(g.shapes[0]!)!.faces;
    const by = new Map<Shape, typeof faces[number][]>();
    for (const f of faces) if (f.base.imageFill) by.set(f.base, [...(by.get(f.base) ?? []), f]);
    return { by, faces };
  };
  it('leaves the solid whole, whatever keeps it so after it', () => {
    const after = [[], [{ id: 'm', type: 'material', params: {} }], [{ id: 'o1', type: 'opacity', params: { opacity: 0.5 } }], [{ id: 'c', type: 'clone3d', params: {} }], [{ id: 'm', type: 'material', params: {} }, { id: 'c', type: 'clone3d', params: {} }]];
    for (const stack of after) {
      const g = drawn('sphere', {}, [fill(), ...stack]);
      expect(g.shapes, JSON.stringify(stack)).toHaveLength(1);
      expect(solidBatchOf(g.shapes[0]!)!.faces[0]!.base.imageFill?.href).toBe('data:image/png;base64,AA==');
      const painter = createPainter();
      expect(() => painter.update(g, 1)).not.toThrow();
    }
    // (Laid on the document it would need the faces: on the solid itself.)
    const world = drawn('sphere', {}, [fill({ mapping: 'world' })]).shapes;
    expect(world).toHaveLength(1);
    expect(solidBatchOf(world[0]!)!.faces[0]!.base.imageFill).toBeTruthy();
  });
  it('goes once round a turned surface and whole on each side of a cube', () => {
    expect(laid('sphere').by.size).toBe(1);
    expect(laid('torus').by.size).toBe(1);
    expect(laid('cube').by.size).toBe(6);
    expect(laid('rectangle', { fill: true }, [{ id: 'x', type: 'extrude', params: {} }]).by.size).toBe(6);
  });
  it('is upright and read from outside', () => {
    for (const shape of ['sphere', 'cube', 'cylinder3d', 'torus']) {
      let upright = 0, read = 0, all = 0;
      for (const [base, faces] of laid(shape).by) for (const f of faces) {
        const [a, b, c, d, e, h] = base.patternTransform!, det = a * d - b * c;
        // Each corner in the picture's own frame (px right and down).
        const at = f.uv!.map(([u, v]) => [(d * (u - e) - c * (v - h)) / det, (a * (v - h) - b * (u - e)) / det] as const);
        const P = f.points, n = P.length;
        let area = 0, nx = 0, ny = 0, nz = 0, down = 0;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          area += at[i]![0] * at[j]![1] - at[j]![0] * at[i]![1];
          nx += (P[i]![1] - P[j]![1]) * (P[i]![2] + P[j]![2]);
          ny += (P[i]![2] - P[j]![2]) * (P[i]![0] + P[j]![0]);
          nz += (P[i]![0] - P[j]![0]) * (P[i]![1] + P[j]![1]);
          down += (at[j]![1] - at[i]![1]) * (P[j]![1] - P[i]![1]);
          for (const k of [0, 1] as const) { expect(at[i]![k]).toBeGreaterThan(-1e-3); expect(at[i]![k]).toBeLessThan((k ? base.imageFill!.height : base.imageFill!.width) + 1e-3); }
        }
        // (The faces that look up or down have no upright of their own; a ring's inside hangs the other way.)
        if (Math.abs(ny) > Math.hypot(nx, ny, nz) * 0.7) continue;
        all++; if (area > 0) read++; if (down > 0) upright++;
      }
      expect(all, shape).toBeGreaterThan(0);
      expect(read / all, shape).toBe(1);
      if (shape !== 'torus') expect(upright / all, shape).toBe(1);
    }
  });
});
