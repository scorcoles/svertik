import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const scene = (targets: string[]): SceneV1 => ({
  version: 1,
  document: { width: 800, height: 600 },
  objects: [
    { kind: 'instance', id: 'mix', name: 'Mix', of: '', random: { targets, seed: 3 }, stack: [{ id: 'grid', type: 'clone3d', params: { mode: 'grid', columns: 3, rows: 3, layers: 1, spacing: [1.5, 1.5, 1.5] } }] },
    { kind: 'shape', id: 'small', name: 'Small', shape: 'rectangle', visible: false, params: { width: 20, height: 20, fill: true, fillColor: '#ff0000' }, stack: [] },
    { kind: 'shape', id: 'big', name: 'Big', shape: 'rectangle', visible: false, params: { width: 80, height: 80, fill: true, fillColor: '#0000ff' }, stack: [] },
  ],
} as SceneV1);

describe('Random Instance › Clone 3D', () => {
  it('draws each copy as one of its targets, spaced by the smallest of them', () => {
    // (Lit as each card faces: told apart by their hue.)
    const hues = (svg: string) => [...svg.matchAll(/fill="#([0-9a-f]{6})"/g)].map(([, h]) => (parseInt(h!.slice(0, 2), 16) > parseInt(h!.slice(4, 6), 16) ? 'red' : 'blue'));
    const both = hues(createEngine(builtins).toSVG(scene(['small', 'big'])));
    expect(both).toContain('red');
    expect(both).toContain('blue');
    expect(hues(createEngine(builtins).toSVG(scene(['small'])))).not.toContain('blue');
  });
});

describe('Random Instance of textured solids', () => {
  it('drops a Texture taken off its targets', () => {
    const textured = (on: boolean): SceneV1 => ({
      version: 1,
      document: { width: 800, height: 600 },
      objects: [
        { kind: 'instance', id: 'mix', name: 'Mix', of: '', random: { targets: ['cube', 'ball'], seed: 2 }, stack: [{ id: 'grid', type: 'clone3d', params: { mode: 'grid', columns: 3, rows: 2, layers: 1 } }] },
        { kind: 'shape', id: 'cube', name: 'Cube', shape: 'cube', visible: false, params: { size: 50 }, stack: on ? [{ id: 't1', type: 'texture', params: {} }] : [] },
        { kind: 'shape', id: 'ball', name: 'Ball', shape: 'sphere', visible: false, params: { radius: 25 }, stack: on ? [{ id: 't2', type: 'texture', params: {} }] : [] },
      ],
    } as SceneV1);
    const engine = createEngine(builtins);
    const hasTexture = (s: SceneV1) => JSON.stringify(engine.evaluateDocument(s).geometry.shapes, (k, v) => (k === 'subpaths' || k === 'points' ? undefined : v)).includes('"texture":{');
    expect(hasTexture(textured(true))).toBe(true);
    expect(hasTexture(textured(false))).toBe(false);
  });
});

describe('Random Instance of solids › Gravity', () => {
  it('drops all its solids together, in 3D', () => {
    const s = (at: number): SceneV1 => ({
      version: 1, at,
      document: { width: 800, height: 600 },
      animation: { duration: 4, infinite: true, loop: false, fps: 30, tracks: [] },
      objects: [
        { kind: 'instance', id: 'mix', name: 'Mix', of: '', random: { targets: ['cube', 'ball'], seed: 2 }, stack: [
          { id: 'grid', type: 'clone3d', params: { mode: 'grid', columns: 3, rows: 2, layers: 1 } },
          { id: 'fall', type: 'gravity', params: { gravity: 2, collisions: true } },
        ] },
        { kind: 'shape', id: 'cube', name: 'Cube', shape: 'cube', visible: false, params: { size: 50 }, stack: [] },
        { kind: 'shape', id: 'ball', name: 'Ball', shape: 'sphere', visible: false, params: { radius: 25 }, stack: [] },
      ],
    } as unknown as SceneV1);
    const engine = createEngine(builtins);
    const box = (at: number) => { const g = engine.evaluateDocument(s(at)).geometry; let lo = Infinity; for (const sh of g.shapes) for (const sp of sh.subpaths) lo = Math.min(lo, sp.start[1]); return lo; };
    const top0 = box(0), top2 = box(2);
    expect(top2).toBeGreaterThan(top0 + 50);
  });
});
