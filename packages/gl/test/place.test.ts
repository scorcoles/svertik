import { describe, expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, type SceneV1 } from '@svertik/engine';
import { localMatrix, project } from '../src/place';
import { createPainter } from '../src/painter';

const star = (stack: SceneV1['objects'][number]['stack'], transform = { x: 40, y: -30, rotation: 12, scale: 1.2 }): SceneV1 => ({
  version: 1,
  document: { width: 600, height: 600 },
  objects: [{ kind: 'shape', id: 's', name: 'S', shape: 'star', params: { radius: 100, points: 5, fill: true }, transform, stack }],
} as SceneV1);

describe('svertikGL placement', () => {
  it('a trailing Transform as a matrix lands every point where the engine draws it', () => {
    const engine = createEngine(builtins, { locals: true });
    const geo = engine.evaluateDocument(star([{ id: 't', type: 'transform', params: { x: 25, y: 10, rotation: 33, scaleX: 1.5, pivot: [0.2, 0.7] } }])).geometry;
    const shape = geo.shapes[0]!;
    const m = localMatrix(shape.local!)!;
    const a = shape.local!.shape.subpaths[0]!, b = shape.subpaths[0]!;
    expect(a.segs.length).toBe(b.segs.length);
    a.segs.forEach((seg, i) => {
      const [x, y] = project(m, seg.p[0], seg.p[1]);
      expect(x).toBeCloseTo(b.segs[i]!.p[0], 6);
      expect(y).toBeCloseTo(b.segs[i]!.p[1], 6);
    });
  });

  it('Transform 3D as a perspective matrix: the corners land where the engine projects them', () => {
    const engine = createEngine(builtins, { locals: true });
    const geo = engine.evaluateDocument(star([
      { id: 't', type: 'transform', params: { rotation: 20 } },
      { id: 'r', type: 'rotate3d', params: { rotateX: 50, rotateY: -25, rotateZ: 10, x: 25, y: -18, translateZ: 40, scale: 1.4, perspective: 1.5 } },
    ])).geometry;
    const shape = geo.shapes[0]!;
    const m = localMatrix(shape.local!)!;
    // The engine subdivides before projecting; the star's tips are still among its points.
    const drawn = shape.subpaths[0]!.segs.map((s) => s.p);
    for (const seg of shape.local!.shape.subpaths[0]!.segs) {
      const [x, y] = project(m, seg.p[0], seg.p[1]);
      const nearest = Math.min(...drawn.map((p) => Math.hypot(p[0] - x, p[1] - y)));
      expect(nearest).toBeLessThan(1e-6);
    }
  });

  it('an animated Transform keeps the drawing before it: the GPU reuses its meshes', () => {
    const engine = createEngine(builtins, { locals: true });
    const scene: SceneV1 = {
      ...star([
        { id: 'c', type: 'clone', params: { mode: 'grid', rows: 3, columns: 3 } },
        { id: 't', type: 'transform', params: { rotation: { $expr: 'scene.time * 90', fallback: 0 } } },
      ]),
    } as SceneV1;
    const at = (t: number) => engine.evaluateDocument({ ...sampleScene(scene, t), at: t } as SceneV1).geometry;
    const first = at(0), second = at(0.5);
    expect(first.shapes.length).toBe(9);
    second.shapes.forEach((s, i) => expect(s.local!.shape).toBe(first.shapes[i]!.local!.shape));
    // And the painter builds them once.
    const painter = createPainter();
    const once = painter.update(first, 1);
    const again = painter.update(second, 1);
    // Each copy from the shared build of the star (together, when they don't overlap), built only once.
    expect(once.built).toBeLessThanOrEqual(9);
    expect(again.kept).toBe(9);
    expect(again.built).toBe(0);
    painter.dispose();
  });

  it('a group with effects of its own gives its children no locals', () => {
    const engine = createEngine(builtins, { locals: true });
    const geo = engine.evaluateDocument({
      version: 1,
      document: { width: 400, height: 400 },
      objects: [{ kind: 'group', id: 'g', name: 'G', children: [{ kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', params: { width: 100, height: 50, fill: true }, stack: [] }], stack: [{ id: 'w', type: 'twist', params: { angle: 40 } }] }],
    } as SceneV1).geometry;
    expect(geo.shapes[0]!.local).toBeUndefined();
  });

  it('without the option, shapes carry nothing extra', () => {
    const geo = createEngine(builtins).evaluateDocument(star([])).geometry;
    expect(geo.shapes[0]!.local).toBeUndefined();
  });
});

describe('svertikGL instances', () => {
  const grid = (spacing: number, extra: { id: string; type: string; params: Record<string, unknown> }[] = []): SceneV1 => ({
    version: 1,
    document: { width: 2000, height: 2000 },
    objects: [{ kind: 'shape', id: 'c', name: 'C', shape: 'ellipse', params: { width: 40, height: 40, fill: true, fillColor: '#ff0000' }, stack: [
      { id: 'g', type: 'clone', params: { mode: 'grid', rows: 10, columns: 10, spacing: [spacing, spacing] } },
      ...extra,
    ] }],
  } as unknown as SceneV1);
  const engine = createEngine(builtins, { locals: true });

  it('copies apart from each other: one build, one instanced draw', () => {
    const painter = createPainter();
    const stats = painter.update(engine.evaluateDocument(grid(2.5)).geometry, 1);
    expect(stats).toEqual({ kept: 0, built: 1, batches: 1 });
    // Fill: its triangles (an outline that doesn't cross itself needs no stencil), one instanced mesh with all 100.
    const meshes = painter.group.children as unknown as { geometry: { instanceCount?: number } }[];
    expect(meshes).toHaveLength(1);
    expect(meshes.every((m) => m.geometry.instanceCount === 100)).toBe(true);
    painter.dispose();
  });

  it('overlapping copies of a fill with no stencil go in their order in one draw, from one build', () => {
    const painter = createPainter();
    const stats = painter.update(engine.evaluateDocument(grid(0.5)).geometry, 1);
    // (Each covers the ones before it within the draw, as in SVG.)
    expect(stats).toEqual({ kept: 0, built: 1, batches: 1 });
    expect(painter.group.children.length).toBe(1);
    expect(painter.update(engine.evaluateDocument(grid(0.5)).geometry, 1).built).toBe(0);
    painter.dispose();
  });

  it('overlapping picture copies of two drawings: one draw per drawing, each copy at the depth of its place', () => {
    const tex = (id: string, c: string) => [{ id: `${id}t`, type: 'texture', params: { pattern: 'checker', colors: [c, c] } }];
    const scene = {
      version: 1,
      document: { width: 900, height: 600 },
      objects: [
        { kind: 'shape', id: 'box', name: 'Box', shape: 'rectangle', params: { width: 700, height: 500, fill: true }, stack: [
          { id: 'of', type: 'objectfill', params: { objects: ['a', 'b'], fill: 0.6, size: 0.2, gap: -12, hide: true } },
        ] },
        { kind: 'shape', id: 'a', name: 'A', shape: 'star', visible: false, params: { radius: 60, fill: true }, stack: tex('a', '#ff5a36') },
        { kind: 'shape', id: 'b', name: 'B', shape: 'ellipse', visible: false, params: { width: 90, height: 60, fill: true }, stack: tex('b', '#09fdd1') },
      ],
    } as unknown as SceneV1;
    const painter = createPainter();
    const geo = engine.evaluateDocument(scene).geometry;
    expect(geo.shapes.length).toBeGreaterThan(40);
    expect(painter.update(geo, 1)).toEqual({ kept: 0, built: 2, batches: 2 });
    // Built once: the next frame only places them.
    expect(painter.update(engine.evaluateDocument(scene).geometry, 1)).toEqual({ kept: geo.shapes.length, built: 0, batches: 2 });
    painter.dispose();
  });

  it('a copy bent after the Clone is not an instance', () => {
    const painter = createPainter();
    const stats = painter.update(engine.evaluateDocument(grid(2.5, [{ id: 'w', type: 'twist', params: { angle: 90 } }])).geometry, 1);
    expect(stats.batches).toBe(0);
    painter.dispose();
  });
});

describe('svertikGL sheets', () => {
  const shapes = (translucent: boolean): SceneV1 => ({
    version: 1,
    document: { width: 600, height: 600 },
    objects: [0, 1, 2, 3].map((i) => ({
      kind: 'shape', id: `s${i}`, name: `S${i}`, shape: i % 2 ? 'star' : 'rectangle',
      params: { radius: 40, width: 60, height: 50, fill: true, fillColor: '#4d8dff', stroke: true, strokeColor: '#ff9d6c', strokeWidth: 3 },
      transform: { x: -200 + i * 120, y: 0, rotation: i * 10 },
      ...(translucent && i === 1 ? { opacity: 0.5 } : {}),
      stack: [],
    })),
  } as SceneV1);

  it('single shapes one after another go in one mesh; its geometry is kept while they only move', () => {
    const engine = createEngine(builtins, { locals: true });
    const painter = createPainter();
    painter.update(engine.evaluateDocument(shapes(false)).geometry, 1);
    expect(painter.group.children).toHaveLength(1);
    const mesh = painter.group.children[0] as unknown as { geometry: object };
    const geometry = mesh.geometry;
    const moved = shapes(false);
    (moved.objects[2] as { transform: { rotation: number } }).transform.rotation = 77;
    painter.update(engine.evaluateDocument(moved).geometry, 1);
    expect(painter.group.children).toHaveLength(1);
    expect((painter.group.children[0] as unknown as { geometry: object }).geometry).toBe(geometry);
    painter.dispose();
  });

  it('a translucent stroke goes on the sheet too (each part at its own depth: no pixel of its own painted twice)', () => {
    const engine = createEngine(builtins, { locals: true });
    const painter = createPainter();
    painter.update(engine.evaluateDocument(shapes(true)).geometry, 1);
    expect(painter.group.children).toHaveLength(1);
    const material = (painter.group.children[0] as unknown as { material: { depthTest: boolean; depthWrite: boolean } }).material;
    expect(material.depthTest && material.depthWrite).toBe(true);
    painter.dispose();
  });
});
