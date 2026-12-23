import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, isPendingCopy, multiply, parseColor, sampleScene, type Geometry, type Mat, type SceneV1, type Shape } from '@svertik/engine';
import { deferredNoise } from '../src/deform';
import { copyOf, deferredEach, eachBatchOf, shapeOf, warpAll, warpPoint, warpRigid } from '../src/each';
import { glModifiers } from '../src/modifiers';
import { createPainter } from '../src/painter';
import { tuning } from '../src/tuning';

const RAYS = 40;
const each = (children: unknown[]) => ({ id: 'e', type: 'each', params: {}, children });
const turn = { id: 'r', type: 'transform', params: {
  rotation: { $expr: 'element.index * 360 / scene.custom.rays + 6 * random(0, 1, element.index * 13 + 1) + scene.time * 10', fallback: 0 },
  scale: { $expr: '0.55 + 0.45 * random(0, 1, element.index * 13 + 2)', fallback: 1 },
  x: { $expr: 'sin(scene.time + element.u * 6) * 20', fallback: 0 },
  pivot: [0, 0.5],
} };
const palette = { id: 'p', type: 'color', params: { mode: 'palette', palette: ['#ffbfa3', '#09fdd1', '#4d8dff'], paletteMode: 'index', index: { $expr: 'element.index + floor(scene.time)', fallback: 0 }, target: 'stroke' } };
const noise = { id: 'n', type: 'noise', params: { amount: { $expr: 'scene.custom.wiggle', fallback: 0.1 }, scale: 3, seed: { $expr: 'element.index % 7 + 1', fallback: 1 }, evolution: { $expr: 'scene.time * 0.15', fallback: 0 } } };
const nudge = { id: 'm', type: 'transform', params: { y: { $expr: 'element.v * 30', fallback: 0 }, rotation: 5 } };

const scene = (stack: unknown[], more: Record<string, unknown> = {}, params: Record<string, unknown> = {}): SceneV1 => ({
  version: 1,
  document: { width: 1000, height: 1000 },
  custom: { rays: RAYS, wiggle: 0.1 },
  objects: [{ kind: 'shape', id: 'b', name: 'B', shape: 'line', params: { length: 400, stroke: true, strokeColor: '#ffbfa3', strokeWidth: 1.5, ...params }, transform: { x: 30, y: -40, rotation: 20 }, opacity: 0.85, stack, ...more }],
} as unknown as SceneV1);
const clone = { id: 'c', type: 'clone', params: { mode: 'linear', count: RAYS, offset: [0, 0], even: true } };

const gpu = () => createEngine(glModifiers(builtins), { locals: true });
// The engine's own Each (Noise still marks shapes, so what it would do can be read).
const cpu = () => createEngine(builtins.map((d) => (d.type === 'noise' ? deferredNoise : d)), { locals: true });
const at = (engine: ReturnType<typeof gpu>, s: SceneV1, t: number): Geometry => engine.evaluateDocument({ ...sampleScene(s, t), at: t } as SceneV1).geometry;
const close = (a: readonly number[], b: readonly number[], digits = 2) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
const rgb = (shape: Shape) => parseColor(shape.style.stroke!)!.slice(0, 3).map((v) => v / 255);

describe('svertikGL Each', () => {
  it('stands for its copies with one shape, each copy as the engine would make it', () => {
    const s = scene([clone, each([turn, palette, noise, nudge])]);
    const a = gpu(), b = cpu();
    for (const t of [0, 0.4, 2.3]) {
      const g = at(a, s, t), c = at(b, s, t);
      expect(g.shapes).toHaveLength(1);
      expect(c.shapes).toHaveLength(RAYS);
      const batch = eachBatchOf(g.shapes[0])!;
      expect(batch.binding.layout.count).toBe(RAYS);
      c.shapes.forEach((shape, i) => {
        const own = shape.local!.shape, d = own.deform![0]!;
        const copy = copyOf(batch, i);
        close(copy.before, d.before!);
        close(multiply(copy.after, copy.before), own.instance!.matrix);
        expect(copy.noise!.seed).toBe(d.params.seed);
        close([copy.noise!.amount, copy.noise!.scale, copy.noise!.evolution], [d.params.amount!, d.params.scale!, d.params.evolution!], 4);
        close([copy.noise!.bounds.x, copy.noise!.bounds.y, copy.noise!.bounds.width, copy.noise!.bounds.height], [d.bounds.x, d.bounds.y, d.bounds.width, d.bounds.height], 6);
        close(copy.stroke, rgb(shape), 6);
      });
      // The shape that stands for them goes where the object does (placement and opacity are the engine's).
      expect(g.shapes[0]!.local!.matrix).toEqual(c.shapes[0]!.local!.matrix);
      expect(g.shapes[0]!.style.opacity).toBe(c.shapes[0]!.style.opacity);
    }
  });

  it('leaves alone the copies its Where leaves out', () => {
    const where = { $expr: '1 - mod(element.index + floor(scene.time), 2)', fallback: 1 };
    const only = (children: unknown[], params: unknown = { where }) => ({ ...each(children), params });
    const fade = { id: 'o', type: 'opacity', params: { opacity: 0.3 } };
    for (const children of [[turn, noise, nudge, fade], [{ id: 'h', type: 'transform', params: { scale: 0.2 } }]]) {
      const s = scene([clone, only(children)]), a = gpu(), b = cpu();
      for (const t of [0, 1.2]) {
        const g = at(a, s, t), c = at(b, s, t);
        expect(g.shapes).toHaveLength(1);
        const batch = eachBatchOf(g.shapes[0])!;
        c.shapes.forEach((shape, i) => {
          const copy = copyOf(batch, i), on = (i + Math.floor(t)) % 2 === 0;
          close(multiply(copy.after, copy.before), shape.local!.shape.instance!.matrix);
          expect(copy.opacity).toBeCloseTo(on && (children as unknown[]).includes(fade) ? 0.3 : 1, 6);
          if (copy.noise && !on) expect(copy.noise.amount).toBeCloseTo(0, 6);
        });
      }
    }
    // A colour of a palette has nothing to go back to: the engine's.
    const s = scene([clone, only([palette])]);
    expect(at(gpu(), s, 0).shapes.map((x) => x.style.stroke)).toEqual(at(cpu(), s, 0).shapes.map((x) => x.style.stroke));
    // The same for all: none.
    const none = scene([clone, only([nudge], { where: 0 })]), matrices = (g: Geometry) => g.shapes.map((x) => x.local!.shape.instance!.matrix);
    expect(matrices(at(gpu(), none, 0))).toEqual(matrices(at(cpu(), none, 0)));
  });

  it('keeps what does not change: the copies\' floats are written once', () => {
    const s = scene([clone, each([turn, palette, noise])]);
    const engine = gpu();
    const first = eachBatchOf(at(engine, s, 0).shapes[0])!, second = eachBatchOf(at(engine, s, 0.5).shapes[0])!;
    expect(second.binding).toBe(first.binding);
    expect(second.binding.version).toBe(first.binding.version);
    expect(second.binding.seedsVersion).toBe(first.binding.seedsVersion);
    // Only the frame's values moved on.
    expect([...second.frame]).not.toEqual([...first.frame]);
  });

  it('Opacity nested in the Each: each copy keeps as much as the engine gives it', () => {
    const fade = { id: 'o', type: 'opacity', params: { opacity: { $expr: 'element.index / element.count + sin(scene.time) * 0.2', fallback: 1 } } };
    const s = scene([clone, each([turn, fade])]);
    const g = at(gpu(), s, 1), c = at(cpu(), s, 1);
    const batch = eachBatchOf(g.shapes[0])!;
    expect(g.shapes).toHaveLength(1);
    c.shapes.forEach((shape, i) => expect(copyOf(batch, i).opacity * Number(g.shapes[0]!.style.opacity ?? 1)).toBeCloseTo(Number(shape.style.opacity ?? 1), 5));
    expect(new Set(c.shapes.map((x) => x.style.opacity)).size).toBeGreaterThan(10);
  });

  it('Shape nested in the Each: an ellipse stretched per copy, each copy\'s outline as the engine rebuilds it', () => {
    const shaped = (shape: string, params: Record<string, unknown>, values: Record<string, unknown>, more: unknown[] = []): SceneV1 => ({
      version: 1,
      document: { width: 1000, height: 1000 },
      objects: [{ kind: 'shape', id: 'b', name: 'B', shape, params: { fill: true, fillColor: '#4d8dff', stroke: true, strokeColor: '#ffbfa3', strokeWidth: 2, ...params }, transform: { x: 30, y: -40 }, stack: [
        { id: 'c', type: 'clone', params: { mode: 'grid', columns: 5, rows: 4, spacing: [70, 60] } },
        each([{ id: 'v', type: 'shapevalues', params: values }, ...more]),
      ] }],
    } as unknown as SceneV1);
    const size = { width: { $expr: '10 + 40 * element.u + 6 * sin(scene.time)', fallback: 20 }, height: { $expr: '50 - 30 * element.v', fallback: 20 } };
    const spin = { id: 't', type: 'transform', params: { rotation: { $expr: 'element.index * 9 + scene.time * 20', fallback: 0 }, scale: { $expr: '1 - 0.4 * element.distance', fallback: 1 } } };
    const points = (shape: Shape) => shape.subpaths.flatMap((sub) => [sub.start, ...sub.segs.flatMap((g) => [g.c1, g.c2, g.p])]).flat();
    const a = gpu(), b = createEngine(builtins, { locals: true });
    for (const s of [shaped('ellipse', { width: 30, height: 30 }, size), shaped('ellipse', { width: 30, height: 44 }, size, [spin]), shaped('rectangle', { width: 24, height: 30 }, size, [spin]), shaped('polygon', { radius: 20, sides: 6 }, { radius: { $expr: '8 + 20 * element.random', fallback: 20 } }, [spin])]) {
      for (const t of [0, 1.3]) {
        const g = at(a, s, t), c = at(b, s, t);
        expect(g.shapes).toHaveLength(1);
        const batch = eachBatchOf(g.shapes[0])!;
        expect(batch).toBeTruthy();
        expect(c.shapes).toHaveLength(20);
        c.shapes.forEach((shape, i) => close(points(shapeOf(batch, i)), points(shape.local?.shape ?? shape), 4));
      }
    }
    // A value that does something else to the drawing (a donut's hole), or a stroke with corners stretched more
    // one way than the other, stays with the engine.
    expect(at(a, shaped('donut', { radius: 20, innerRadius: 8 }, { innerRadius: { $expr: '4 + 10 * element.u', fallback: 8 } }), 0).shapes.length).toBeGreaterThan(1);
    expect(at(a, shaped('rectangle', { width: 30, height: 30, strokeJoin: 'miter' }, size), 0).shapes.length).toBeGreaterThan(1);
    // (Round joins, the default, turn with the outline; no stroke, nothing to redo.)
    expect(at(a, shaped('rectangle', { width: 30, height: 30 }, size), 0).shapes).toHaveLength(1);
    expect(at(a, shaped('rectangle', { width: 30, height: 30, strokeJoin: 'miter', stroke: false }, size), 0).shapes).toHaveLength(1);
  });

  it('Transform 3D nested in the Each: each copy tilted as the engine tilts it (fills, and strokes with no corners to redo)', () => {
    const tilted = (params: Record<string, unknown>, children: unknown[]): SceneV1 => ({
      version: 1,
      document: { width: 1000, height: 1000 },
      objects: [{ kind: 'shape', id: 'b', name: 'B', shape: 'star', params: { radius: 30, points: 5, fill: true, fillColor: '#4d8dff', ...params }, transform: { x: 30, y: -40 }, stack: [
        { id: 'c', type: 'clone', params: { mode: 'grid', columns: 5, rows: 4, spacing: [1.3, 1.3] } },
        each(children),
      ] }],
    } as unknown as SceneV1);
    const flip = { id: 'f', type: 'rotate3d', params: { rotateX: { $expr: '20 * element.v', fallback: 0 }, rotateY: { $expr: 'element.index * 17 + scene.time * 90', fallback: 0 }, rotateZ: 10, translateZ: { $expr: '30 * element.u', fallback: 0 }, perspective: 3, pivot: [0.5, 0.3] } };
    const spin = { id: 't', type: 'transform', params: { rotation: { $expr: 'element.index * 9', fallback: 0 }, scale: 0.8, pivot: [0.2, 0.5] } };
    const move = { id: 'm', type: 'transform', params: { x: { $expr: 'element.u * 12', fallback: 0 }, rotation: 15 } };
    const points = (shape: Shape) => shape.subpaths.flatMap((sub) => [sub.start, ...sub.segs.map((g) => g.p)]).flat();
    const grown = { ...flip, params: { ...flip.params, x: { $expr: 'element.u * 20', fallback: 0 }, y: -8, scale: { $expr: '0.5 + element.v', fallback: 1 } } };
    const a = gpu(), b = createEngine(builtins, { locals: true });
    for (const s of [tilted({}, [grown]), tilted({}, [flip]), tilted({}, [spin, flip, move])]) {
      for (const t of [0, 1.3]) {
        const g = at(a, s, t), c = at(b, s, t);
        expect(g.shapes).toHaveLength(1);
        const batch = eachBatchOf(g.shapes[0])!;
        expect(batch).toBeTruthy();
        let placed: [number, number] | undefined;
        c.shapes.forEach((shape, i) => {
          // The engine cuts each side in pieces before tilting it (the corners are every so many points), and its
          // shapes come placed in the document: the same for every copy.
          const mine = points(shapeOf(batch, i)), theirs = points(shape);
          const per = (theirs.length - 2) / (mine.length / 2 - 1);
          expect(Number.isInteger(per)).toBe(true);
          const corners = mine.map((_, k) => theirs[Math.floor(k / 2) * per + (k % 2)]!);
          placed ??= [corners[0]! - mine[0]!, corners[1]! - mine[1]!];
          close(mine, corners.map((v, k) => v - placed![k % 2]!), 3);
        });
      }
    }
    // A stroke stays as wide all over the tilted copy (the shader pushes it across the outline as it ends up):
    // with round joins, the default; joins with corners would have to be redone, and stay with the engine.
    expect(at(a, tilted({ stroke: true, strokeColor: '#ffbfa3' }, [flip]), 0).shapes).toHaveLength(1);
    expect(at(a, tilted({ stroke: true, strokeColor: '#ffbfa3', strokeJoin: 'miter' }, [flip]), 0).shapes.length).toBeGreaterThan(1);
  });

  it('a Clone nothing else reads hands its copies over whole: one shape, each copy where the engine puts it', () => {
    const grid = { id: 'c', type: 'clone', params: { mode: 'grid', columns: 6, rows: 5, spacing: [{ $expr: '1.2 + 0.1 * sin(scene.time)', fallback: 1.2 }, 1.3], jitter: [0.2, 0.2], rotateJitter: 30 } };
    const s = scene([grid], {}, { length: 40 });
    const a = gpu(), b = createEngine(builtins, { locals: true });
    for (const t of [0, 0.7]) {
      const g = at(a, s, t), c = at(b, s, t);
      expect(g.shapes).toHaveLength(1);
      const batch = eachBatchOf(g.shapes[0])!;
      expect(batch.plain).toBe(true);
      expect(batch.binding.layout.count).toBe(30);
      expect(c.shapes).toHaveLength(30);
      c.shapes.forEach((shape, i) => close(copyOf(batch, i).before, (shape.local?.shape ?? shape).instance!.matrix, 6));
      // The shape that stands for them is placed as the object is.
      expect(g.shapes[0]!.local!.matrix).toEqual(c.shapes[0]!.local!.matrix);
    }
    // One draw, built once while the copies move.
    const painter = createPainter();
    expect(painter.update(at(a, s, 0), 1)).toEqual({ kept: 0, built: 1, batches: 1 });
    expect(painter.update(at(a, s, 0.5), 1)).toEqual({ kept: 30, built: 0, batches: 1 });
    painter.dispose();
    // An object named as one of an effect's options is not thereby read by it (only by what names it as an object).
    const named = (stack: unknown[]) => ({ ...s, objects: [{ ...(s.objects[0] as object), id: 'grid', stack }, { kind: 'shape', id: 'other', name: 'Other', shape: 'rectangle', params: {}, stack: [] }] }) as unknown as SceneV1;
    expect(at(a, named([grid]), 0).shapes.filter((shape) => eachBatchOf(shape))).toHaveLength(1);
    const read = named([grid]);
    (read.objects[1] as { stack: unknown[] }).stack = [{ id: 'm', type: 'mirror', params: { reference: 'grid' } }];
    expect(at(a, read, 0).shapes.filter((shape) => eachBatchOf(shape))).toHaveLength(0);
    // Few copies, something that reads them after, or an Event on them: the engine's shapes.
    expect(at(a, scene([{ id: 'c', type: 'clone', params: { mode: 'linear', count: 5 } }]), 0).shapes).toHaveLength(5);
    expect(at(a, scene([grid, { id: 'm', type: 'mirror', params: {} }], {}, { length: 40 }), 0).shapes.length).toBeGreaterThan(1);
    // Styles after it keep the batch: the colours in it, the rest on the shape that stands for the copies.
    const random = { id: 'k', type: 'color', params: { mode: 'random', seed: 4, variation: 0.6, target: 'stroke' } };
    for (const styles of [
      [{ id: 'o', type: 'opacity', params: { opacity: { $expr: '0.3 + 0.2 * scene.time', fallback: 0.3 } } }],
      [{ id: 't', type: 'tint', params: { color: '#ffffff', amount: 0.4, target: 'stroke' } }, random, { id: 'o', type: 'opacity', params: { opacity: 0.5 } }],
      [random, { id: 'p', type: 'paint', params: { fill: false, stroke: true, strokeColor: '#09fdd1', strokeWidth: 3 } }],
    ]) {
      const styled = scene([grid, ...styles], {}, { length: 40 });
      for (const t of [0.3, 0.3, 1]) {
        const g = at(a, styled, t), c = at(b, styled, t);
        expect(g.shapes).toHaveLength(1);
        const batch = eachBatchOf(g.shapes[0])!;
        for (const k of ['opacity', 'stroke-width', 'stroke-opacity', 'stroke-linejoin'] as const) expect(g.shapes[0]!.style[k]).toBe(c.shapes[0]!.style[k]);
        c.shapes.forEach((shape, i) => {
          expect(copyOf(batch, i).paints.stroke).toBe(shape.style.stroke);
          close(Array.from(batch.binding.data.slice(i * batch.binding.program.stride + 21, i * batch.binding.program.stride + 24)), rgb(shape), 6);
        });
      }
    }
    // A Tint nothing reads the colours of is the shader's: the copies' own colours stay, the tint apart.
    const last = at(a, scene([grid, random, { id: 't', type: 'tint', params: { color: '#ff0000', amount: { $expr: '0.2 + 0.1 * scene.time', fallback: 0.2 }, target: 'stroke' } }, { id: 'o', type: 'opacity', params: { opacity: 0.5 } }], {}, { length: 40 }), 1);
    const plainOnes = at(b, scene([grid, random], {}, { length: 40 }), 1);
    const tintedBatch = eachBatchOf(last.shapes[0])!;
    expect(tintedBatch.tints).toHaveLength(1);
    expect(tintedBatch.tints![0]!.target).toBe('stroke');
    expect(tintedBatch.tints![0]!.values[3]).toBeCloseTo(0.3, 6);
    close(tintedBatch.tints![0]!.values.slice(0, 3), [0.6279553639214311, 0.2576833038053608, 0.5102285304994111], 4);
    expect(copyOf(tintedBatch, 7).paints.stroke).toBe(plainOnes.shapes[7]!.style.stroke);
    // A Paint that adds a stroke to filled copies: still the batch, now with both.
    const boxes = (stack: unknown[]) => ({ ...scene(stack), objects: [{ ...(scene(stack).objects[0] as object), shape: 'rectangle', params: { width: 40, height: 30, fill: true, fillColor: '#243b6b', stroke: false } }] }) as unknown as SceneV1;
    const outlined = boxes([grid, { id: 'p', type: 'paint', params: { fill: false, stroke: true, strokeColor: '#09fdd1', strokeWidth: 3 } }]);
    const both = eachBatchOf(at(a, outlined, 0).shapes[0])!;
    expect([both.binding.layout.fill, both.binding.layout.stroke]).toEqual([true, true]);
    expect(copyOf(both, 3).paints).toEqual({ fill: at(b, outlined, 0).shapes[3]!.style.fill, stroke: '#09fdd1' });
    expect(at(a, outlined, 0).shapes[0]!.style['stroke-width']).toBe('3');
    // Color › Field: each copy coloured by where the Clone put it, the batch kept.
    const pointed = { ...scene([grid, { id: 'cf', type: 'color', params: { mode: 'field', points: ['warm'], radius: 260, target: 'stroke' } }]) } as SceneV1;
    pointed.objects = [...pointed.objects, { kind: 'shape', id: 'warm', name: 'Warm', shape: 'ellipse', params: { width: 10, height: 10, fill: true, fillColor: '#ff8800' }, transform: { x: 80, y: -40 }, stack: [] }] as SceneV1['objects'];
    const fielded = at(a, pointed, 0), plainly = at(b, pointed, 0).shapes.filter((shape) => shape.node !== 'warm');
    const fieldBatch = eachBatchOf(fielded.shapes.find((shape) => eachBatchOf(shape))!)!;
    expect(new Set(plainly.map((shape) => shape.style.stroke)).size).toBeGreaterThan(3);
    for (const i of [0, 7, 14, 29]) expect(copyOf(fieldBatch, i).paints.stroke).toBe(plainly[i]!.style.stroke);
    // Swarm after the Clone: the engine's simulation on the copies' centres, their matrices moved in the batch.
    const flocked = { ...scene([grid, { id: 'sw-gl', type: 'swarm', params: { goals: ['lure'], speed: 200, turn: 0.2, twitch: 5, separation: 20 } }]) } as SceneV1;
    const lure = { kind: 'shape', id: 'lure', name: 'Lure', shape: 'ellipse', params: { width: 10, height: 10 }, transform: { x: 300, y: 100 }, visible: false, stack: [] };
    flocked.objects = [...flocked.objects, lure] as SceneV1['objects'];
    // (The engine's own, asked apart: another id, the same flock.)
    const flockedPlain = JSON.parse(JSON.stringify(flocked).replace('sw-gl', 'sw-cpu')) as SceneV1;
    let swum = at(a, flocked, 0), swumPlain = at(b, flockedPlain, 0);
    for (let f = 1; f <= 20; f++) { swum = at(a, flocked, f / 30); swumPlain = at(b, flockedPlain, f / 30); }
    expect(swum.shapes).toHaveLength(1);
    const flock = eachBatchOf(swum.shapes[0])!;
    for (const i of [0, 7, 29]) {
      // (In the object's own frame: the engine's shapes say what they were before its placement.)
      const plain = swumPlain.shapes[i]!, box = bounds({ viewBox: [0, 0, 0, 0], shapes: [{ subpaths: (plain.local?.shape ?? plain).subpaths, style: {} }] });
      const own = bounds({ viewBox: [0, 0, 0, 0], shapes: [{ subpaths: flock.binding.layout.drawing.subpaths, style: {} }] }), ox = own.x + own.width / 2, oy = own.y + own.height / 2;
      const m = flock.binding.layout.placed!, o = i * 6;
      const mid = [m[o]! * ox + m[o + 2]! * oy + m[o + 4]!, m[o + 1]! * ox + m[o + 3]! * oy + m[o + 5]!];
      expect(mid[0]).toBeCloseTo(box.x + box.width / 2, 0);
      expect(mid[1]).toBeCloseTo(box.y + box.height / 2, 0);
    }
    // With compute shaders (WebGPU) the simulation is the painter's: the batch as the Clone left it, and what
    // the flock needs (flock.ts).
    tuning.compute = true;
    try {
      const onGpu = at(gpu(), JSON.parse(JSON.stringify(flocked).replace('sw-gl', 'sw-gpu')) as SceneV1, 0.5);
      expect(onGpu.shapes).toHaveLength(1);
      const spec = eachBatchOf(onGpu.shapes[0])!.flock!;
      expect(spec).toMatchObject({ key: 'sw-gpu', count: 30, speed: 200, separation: 20, time: 0.5, orient: true });
      expect(spec.home).toHaveLength(60);
      expect(spec.goals).toHaveLength(3);
      const painter = createPainter();
      painter.update(onGpu, 1);
      expect(painter.flocks).toHaveLength(1);
      expect(painter.flocks[0]!.steps).toBeGreaterThan(0);
      painter.dispose();
      // Color › Field after it: the shader's (only it knows where each copy is), the batch and its flock kept.
      const lit = JSON.parse(JSON.stringify(flocked).replace('sw-gl', 'sw-lit')) as SceneV1;
      (lit.objects[0] as { stack: unknown[] }).stack.push({ id: 'cf2', type: 'color', params: { mode: 'field', points: ['warm'], radius: 260, target: 'fill' } });
      lit.objects = [...lit.objects, { kind: 'shape', id: 'warm', name: 'Warm', shape: 'ellipse', params: { width: 10, height: 10, fill: true, fillColor: '#ff8800' }, transform: { x: 80, y: -40 }, visible: false, stack: [] }] as SceneV1['objects'];
      const litBatch = eachBatchOf(at(gpu(), lit, 0.5).shapes[0])!;
      expect(litBatch.flock!.key).toBe('sw-lit');
      expect(litBatch.fields).toHaveLength(1);
      expect(litBatch.fields![0]).toMatchObject({ target: 'fill', radius: 260, settled: false });
      // (Where the point is, in the object's own frame, and the colour it gives.)
      expect(litBatch.fields![0]!.points).toHaveLength(5);
      close(litBatch.fields![0]!.points.slice(2), [1, 0x88 / 255, 0], 4);
      // Stagger › Arrange after the Swarm: each copy's counterpart and its weight for the shader; a Field after
      // it colours by where the Arrange takes the copy.
      const landing = JSON.parse(JSON.stringify(flocked).replace('sw-gl', 'sw-land')) as SceneV1;
      (landing.objects[0] as { stack: unknown[] }).stack.push(
        { id: 'st', type: 'stagger', params: { progress: 0.5, direction: 'out', stagger: 1, ease: 'linear' }, children: [{ id: 'ar', type: 'arrange', params: { target: 'spots', amount: 1, resize: false } }] },
        { id: 'cf3', type: 'color', params: { mode: 'field', points: ['lure'], radius: 260, target: 'fill' } },
      );
      landing.objects = [...landing.objects, { kind: 'shape', id: 'spots', name: 'Spots', shape: 'ellipse', params: { width: 4, height: 4 }, transform: { x: 500, y: 0 }, visible: false, stack: [{ id: 'spots-row', type: 'clone', params: { mode: 'linear', count: 30, offset: [3, 0] } }] }] as SceneV1['objects'];
      const landed = eachBatchOf(at(gpu(), landing, 0.5).shapes[0])!;
      expect(landed.flock!.key).toBe('sw-land');
      const { to } = landed.settle!;
      expect(to).toHaveLength(120);
      // (One after another: the first ones there, the last ones not yet off.)
      expect(to[3]).toBeCloseTo(1, 5);
      expect(to[29 * 4 + 3]).toBeCloseTo(0, 5);
      expect(Math.hypot(to[4]! - to[0]!, to[5]! - to[1]!)).toBeCloseTo(12, 3);
      expect(landed.fields![0]!.settled).toBe(true);
      // Rope after a Clone of lines: each copy a chain for the GPU, its nodes where the Clone puts the copy.
      const strands: SceneV1 = { version: 1, document: { width: 1000, height: 1000 }, objects: [{ kind: 'shape', id: 'hair', name: 'Hair', shape: 'line', params: { length: 100, stroke: true, strokeColor: '#ff8800', strokeWidth: 2 }, stack: [
        { id: 'row', type: 'clone', params: { mode: 'linear', count: 20, offset: [0.5, 0] } },
        { id: 'air', type: 'wind', params: { speed: 100, catch: 2 } },
        { id: 'rp', type: 'rope', params: { segments: 10, pin: 'start', keep: 0.5, gravity: 0 } },
      ] }] } as SceneV1;
      const roped = at(gpu(), strands, 0.5);
      expect(roped.shapes).toHaveLength(1);
      const chains = eachBatchOf(roped.shapes[0])!.ropes!;
      expect(chains).toMatchObject({ key: 'rp', count: 20, nodes: 11, free: true, gravity: 0, time: 0.5 });
      expect(chains.keep).toBeCloseTo(60, 6);
      expect(chains.wind!.velocity[0]).toBeCloseTo(100, 6);
      expect(chains.home).toHaveLength(20 * 11 * 2);
      // (The first copy's links, a tenth of the line each; the next copy, half a line along.)
      expect(Math.hypot(chains.home[2]! - chains.home[0]!, chains.home[3]! - chains.home[1]!)).toBeCloseTo(10, 4);
      expect(Math.hypot(chains.home[22]! - chains.home[0]!, chains.home[23]! - chains.home[1]!)).toBeCloseTo(50, 4);
      close(Array.from(chains.colors.slice(0, 3)), [1, 0x88 / 255, 0], 4);
      // Ends after it: the dots are the painter's too, at each rope's tip.
      const tipped = at(gpu(), { ...strands, objects: [{ ...strands.objects[0]!, stack: [...strands.objects[0]!.stack!, { id: 'tips', type: 'ends', params: { size: 6, paint: 'color', color: '#00ff00' } }] }] } as SceneV1, 0.5);
      expect(tipped.shapes).toHaveLength(1);
      expect(eachBatchOf(tipped.shapes[0])!.ropes!.tips).toEqual({ size: 6, start: false, end: true, color: [0, 1, 0], opacity: 1 });
      // (Without compute shaders: the engine's dots, a shape per copy.)
      expect(at(createEngine(builtins), { ...strands, objects: [{ ...strands.objects[0]!, stack: [...strands.objects[0]!.stack!, { id: 'tips', type: 'ends', params: { size: 6 } }] }] } as SceneV1, 0.5).shapes.filter((sh) => sh.style.fill === '#ff8800')).toHaveLength(20);
      const ropePainter = createPainter();
      ropePainter.update(roped, 1);
      expect(ropePainter.ropes).toHaveLength(1);
      expect(ropePainter.ropes[0]!.plan!.steps).toBeGreaterThan(0);
      ropePainter.dispose();
      // Many loose lines (String Art's), too: each a chain. Not with an effect after it that needs them.
      const art = (phase: number, time: number, after: unknown[] = []) => ({ version: 1, document: { width: 400, height: 400 }, objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'ellipse', params: { width: 300, height: 300, fill: true, fillColor: '#00ff00' }, stack: [
        { id: 'sa', type: 'stringart', params: { points: 40, skip: 13, phase, inside: false } },
        { id: 'art-air', type: 'wind', params: { speed: 100, catch: 2 } },
        { id: 'art-rope', type: 'rope', params: { segments: 10, time } }, ...after,
      ] }] }) as unknown as SceneV1;
      const artists = gpu(), loose = at(artists, art(0, 0.1), 0.1);
      expect(loose.shapes).toHaveLength(1);
      const strings = eachBatchOf(loose.shapes[0])!.ropes!;
      expect(strings).toMatchObject({ key: 'art-rope', count: 40, nodes: 11, free: false, time: 0.1 });
      expect(strings.wind!.velocity[0]).toBeCloseTo(100, 6);
      close(Array.from(strings.colors.slice(0, 3)), [0, 1, 0], 4);
      expect(eachBatchOf(loose.shapes[0])!.expand().shapes).toHaveLength(40);
      // (While they move, the GPU goes on simulating them: their homes are the lines where they now are, a new
      // version each time, and they never start again.)
      const turned = at(artists, art(5, 0.2), 0.2), run = eachBatchOf(turned.shapes[0])!;
      expect(run.ropes!.placed).toBeUndefined();
      expect(run.ropes!.version).not.toBe(strings.version);
      expect(eachBatchOf(at(artists, art(5, 1.3), 1.3).shapes[0])!.ropes!.placed).toBeUndefined();
      expect(at(gpu(), art(0, 0.1, [{ id: 'g', type: 'gradient', params: {} }]), 0.1).shapes.some((shape) => eachBatchOf(shape))).toBe(false);
      // With Resize, which the shader doesn't do, the copies are the engine's.
      const grown = JSON.parse(JSON.stringify(landing).replace('"resize":false', '"resize":true').replace('sw-land', 'sw-grow')) as SceneV1;
      expect(at(gpu(), grown, 0.5).shapes.some((shape) => eachBatchOf(shape)?.settle)).toBe(false);
    } finally { tuning.compute = false; }
    // A group's stack: its children are the drawing (a batch per child, woven).
    const pair = { version: 1, document: { width: 1000, height: 1000 }, objects: [{ kind: 'group', id: 'g', name: 'G', stack: [grid, random], children: [
      { kind: 'shape', id: 'g1', name: 'A', shape: 'line', params: { length: 40, stroke: true, strokeColor: '#ffbfa3', strokeWidth: 2 }, stack: [] },
      { kind: 'shape', id: 'g2', name: 'B', shape: 'line', params: { length: 30, stroke: true, strokeColor: '#09fdd1', strokeWidth: 2 }, transform: { y: 12 }, stack: [] },
    ] }] } as unknown as SceneV1;
    const grouped = at(a, pair, 0), flat = at(b, pair, 0);
    expect(grouped.shapes).toHaveLength(2);
    expect(flat.shapes).toHaveLength(60);
    grouped.shapes.forEach((shape, part) => {
      const batch = eachBatchOf(shape)!;
      expect(batch.weave!.stride).toBe(2);
      for (const i of [0, 7, 29]) expect(copyOf(batch, i).paints.stroke).toBe(flat.shapes[i * 2 + part]!.style.stroke);
    });
    // What a batch can't draw (a fill added to lines, a gradient): the engine's shapes.
    expect(at(a, scene([grid, { id: 'p', type: 'paint', params: { fill: true, fillEmpty: true } }], {}, { length: 40 }), 0).shapes).toHaveLength(30);
    expect(at(a, scene([grid, { id: 'g', type: 'gradient', params: { target: 'stroke' } }], {}, { length: 40 }), 0).shapes).toHaveLength(30);
    // Color after it: each copy's colour in the batch, as the engine's Color gives it.
    for (const colour of [{ mode: 'random', seed: 4, variation: 0.6, target: 'stroke' }, { mode: 'palette', palette: ['#ffbfa3', '#09fdd1', '#4d8dff'], paletteMode: 'random', seed: 2, target: 'stroke' }, { mode: 'gradient', from: '#ff0000', to: '#0000ff', target: 'both' }]) {
      const tinted = scene([grid, { id: 'k', type: 'color', params: colour }], {}, { length: 40 });
      const g = at(a, tinted, 0.3), c = at(b, tinted, 0.3);
      expect(g.shapes).toHaveLength(1);
      const batch = eachBatchOf(g.shapes[0])!;
      c.shapes.forEach((shape, i) => {
        const copy = copyOf(batch, i);
        expect(copy.paints.stroke).toBe(shape.style.stroke);
        close(Array.from(batch.binding.data.slice(i * batch.binding.program.stride + 21, i * batch.binding.program.stride + 24)), rgb(shape), 6);
      });
    }
  });

  it('a Clone of a drawing with several shapes: a batch per shape, woven in depth copy by copy', () => {
    // (Two shapes before the Clone: copies themselves, each with its own matrix.)
    const s = scene([
      { id: 'pair', type: 'clone', params: { mode: 'linear', count: 2, offset: [0.2, 3] } },
      { id: 'c', type: 'clone', params: { mode: 'grid', columns: 5, rows: 4, spacing: [1.2, 1.3], rotateJitter: { $expr: '20 * scene.time', fallback: 0 } } },
      { id: 'k', type: 'color', params: { mode: 'random', seed: 4, variation: 0.6, target: 'stroke' } },
      { id: 'o', type: 'opacity', params: { opacity: 0.5 } },
    ], {}, { length: 40 });
    const a = gpu(), b = createEngine(builtins, { locals: true });
    for (const t of [0, 0.6]) {
      const g = at(a, s, t), c = at(b, s, t);
      expect(c.shapes).toHaveLength(40);
      expect(g.shapes).toHaveLength(2);
      const batches = g.shapes.map((shape) => eachBatchOf(shape)!);
      expect(batches.map((batch) => [batch.weave!.offset, batch.weave!.stride])).toEqual([[0, 2], [1, 2]]);
      expect(batches[0]!.weave!.group).toBe(batches[1]!.weave!.group);
      batches.forEach((batch, part) => {
        expect(batch.binding.layout.count).toBe(20);
        expect(g.shapes[part]!.style.opacity).toBe(c.shapes[part]!.style.opacity);
        for (let i = 0; i < 20; i++) {
          const shape = c.shapes[i * 2 + part]!;
          close(copyOf(batch, i).before, (shape.local?.shape ?? shape).instance!.matrix, 6);
          expect(copyOf(batch, i).paints.stroke).toBe(shape.style.stroke);
        }
      });
    }
    const painter = createPainter();
    expect(painter.update(at(a, s, 0), 1).batches).toBe(2);
    painter.dispose();
  });

  it('Spherize after an Each or a Clone stays on the GPU: the batch kept, its circle and strength for the shader', () => {
    const lens = { id: 'lens', type: 'spherize', params: { center: [0.3, 0.6], radius: 0.25, strength: { $expr: '0.5 + 0.1 * scene.time', fallback: 0.5 } } };
    const a = gpu(), b = createEngine(builtins, { locals: true });
    for (const stack of [[clone, each([turn, noise]), lens], [{ id: 'c', type: 'clone', params: { mode: 'grid', columns: 6, rows: 5, spacing: [1.2, 1.3] } }, lens]]) {
      const s = scene(stack, {}, { length: 40 });
      const g = at(a, s, 1);
      expect(g.shapes).toHaveLength(1);
      const batch = eachBatchOf(g.shapes[0])!;
      expect(batch.warps).toHaveLength(1);
      const [cx, cy, radius, strength] = batch.warps![0]!.values as [number, number, number, number];
      expect(strength).toBeCloseTo(0.6, 6);
      // The circle the engine's Spherize uses: what it leaves alone and what it moves say where it is.
      const before = at(b, scene(stack.slice(0, -1), {}, { length: 40 }), 1), after = at(b, s, 1);
      let moved = 0;
      before.shapes.forEach((shape, i) => shape.subpaths.forEach((sub, j) => {
        const p = sub.start, q = after.shapes[i]!.subpaths[j]!.start;
        const m = shape.local!.matrix, det = m[0] * m[3] - m[1] * m[2];
        // (Back to the stack's own units, where the circle is.)
        const x = (m[3] * (p[0] - m[4]) - m[2] * (p[1] - m[5])) / det, y = (m[0] * (p[1] - m[5]) - m[1] * (p[0] - m[4])) / det;
        const inside = Math.hypot(x - cx, y - cy) < radius - 1e-6;
        if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) { moved++; expect(inside).toBe(true); }
      }));
      expect(moved).toBeGreaterThan(0);
      // What the engine would have made, if something needs the shapes after all.
      expect(batch.expand().shapes.length).toBe(at(b, s, 1).shapes.length);
    }
    // A shape on its own: a batch of one copy, when nothing else reads it.
    const alone = eachBatchOf(at(a, scene([lens], {}, { length: 40 }), 0).shapes[0])!;
    expect([alone.binding.layout.count, alone.warps!.length]).toEqual([1, 1]);
    expect(eachBatchOf(at(a, scene([lens, { id: 'm', type: 'mirror', params: {} }], {}, { length: 40 }), 0).shapes[0])).toBeNull();
    // The other deformers of a point by where it is: kept too, with their own numbers; one after another, in order.
    const more = [
      { id: 't', type: 'twist', params: { angle: 120, radius: 0.5 } },
      { id: 'y', type: 'cylinder', params: { wrap: 0.4, rotation: 20, perspective: 0.3 } },
      { id: 'w', type: 'wave', params: { amplitude: 0.05, wavelength: 0.3, direction: 30, phase: 45 } },
      { id: 'd', type: 'bend', params: { angle: 90 } },
    ];
    const all = eachBatchOf(at(a, scene([clone, each([turn]), ...more], {}, { length: 40 }), 0).shapes[0])!;
    expect(all.warps!.map((warp) => warp.type)).toEqual(['twist', 'cylinder', 'wave', 'bend']);
    expect(all.warps![0]!.values[3]).toBeCloseTo((120 * Math.PI) / 180, 6);
    expect(all.warps![1]!.values.slice(3)).toEqual([(20 * Math.PI) / 180, 0.3]);
    expect(all.warps![3]!.values[3]).toBe(1);
    for (const warp of all.warps!) expect(warp.values.every(Number.isFinite) && warp.size > 0).toBe(true);
    // One that does nothing leaves the batch as it was.
    expect(eachBatchOf(at(a, scene([clone, each([turn]), { id: 't', type: 'twist', params: { angle: 0 } }], {}, { length: 40 }), 0).shapes[0])!.warps).toBeUndefined();
  });

  it('every deformer left to the GPU moves a point where the engine\'s does', () => {
    const box = (stack: unknown[]) => {
      const s = scene(stack);
      return { ...s, objects: [{ ...(s.objects[0] as object), shape: 'rectangle', params: { width: 60, height: 40, fill: false, stroke: true, strokeColor: '#ffbfa3', strokeWidth: 2 } }] } as unknown as SceneV1;
    };
    const grid = { id: 'c', type: 'clone', params: { mode: 'grid', columns: 6, rows: 5, spacing: [1.2, 1.3], rotateJitter: 25 } };
    const a = gpu(), b = createEngine(builtins, { locals: true });
    const before = at(b, box([grid]), 0);
    const cases: [string, Record<string, unknown>][] = [
      ['spherize', { center: [0.4, 0.6], radius: 0.4, strength: -0.7 }], ['spherize', { radius: 0.5, strength: 0.8 }],
      ['twist', { angle: 130, radius: 0.5, center: [0.45, 0.5] }], ['cylinder', { wrap: 0.4, rotation: 25, perspective: 0.3 }],
      ['wave', { amplitude: 0.06, wavelength: 0.35, direction: 20, phase: 40 }], ['bend', { angle: 110 }], ['bend', { angle: -80, axis: 'vertical' }],
      ['ripple', { amplitude: 0.04, wavelength: 0.2, phase: 30, decay: 1.5, center: [0.4, 0.55] }],
      ['taper', { amount: 0.6 }], ['taper', { amount: -0.5, curve: 0.4, axis: 'horizontal' }], ['shear', { x: 25, y: -10 }],
      ['compress', { strength: 0.7, start: 0.3, end: 0.8 }], ['compress', { strength: -0.6, axis: 'y', start: 0.6, end: 0.2 }],
      ['perspective', { topLeft: [0.15, 0.05], topRight: [0.9, -0.1], bottomRight: [1.1, 1], bottomLeft: [-0.1, 0.9] }], ['perspective', { topLeft: [0.1, 0], topRight: [1.1, 0], bottomRight: [1, 1], bottomLeft: [0, 1] }],
    ];
    for (const [type, params] of cases) {
      const s = box([grid, { id: 'w', type, params }]);
      const g = at(a, s, 0), c = at(b, s, 0);
      expect(g.shapes, type).toHaveLength(1);
      const warp = eachBatchOf(g.shapes[0])!.warps![0]!;
      expect(warp.type).toBe(type);
      before.shapes.forEach((shape, i) => {
        const p = shape.subpaths[0]!.start, q = c.shapes[i]!.subpaths[0]!.start;
        const m = shape.local!.matrix, det = m[0] * m[3] - m[1] * m[2];
        // (In the stack's own units, where the deformer works, and back.)
        const [x, y] = warpPoint(warp, (m[3] * (p[0] - m[4]) - m[2] * (p[1] - m[5])) / det, (m[0] * (p[1] - m[5]) - m[1] * (p[0] - m[4])) / det);
        close([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]], q, 4);
      });
    }
  });

  it('Keep Bounds (Edges) leaves its deformers to the GPU, faded towards the box as the engine does', () => {
    const box = (stack: unknown[]) => {
      const s = scene(stack);
      return { ...s, objects: [{ ...(s.objects[0] as object), shape: 'rectangle', params: { width: 60, height: 40, fill: false, stroke: true, strokeColor: '#ffbfa3', strokeWidth: 2 } }] } as unknown as SceneV1;
    };
    const grid = { id: 'c', type: 'clone', params: { mode: 'grid', columns: 6, rows: 5, spacing: [1.2, 1.3], rotateJitter: 25 } };
    const kept = (children: unknown[], params: Record<string, unknown> = {}) => box([grid, { id: 'k', type: 'keepbounds', params: { mode: 'edges', ...params }, children }]);
    const a = gpu(), b = createEngine(builtins, { locals: true });
    const before = at(b, box([grid]), 0);
    const twist = { id: 't', type: 'twist', params: { angle: 160, radius: 0.7 } };
    const wave = { id: 'w', type: 'wave', params: { amplitude: 0.08, wavelength: 0.3 } };
    for (const s of [kept([twist]), kept([twist, wave], { softness: 0.4 })]) {
      const g = at(a, s, 0), c = at(b, s, 0);
      expect(g.shapes).toHaveLength(1);
      const warps = eachBatchOf(g.shapes[0])!.warps!;
      expect(warps[0]!.type).toBe('keep');
      expect(warps.at(-1)!.type).toBe('keepend');
      before.shapes.forEach((shape, i) => {
        const p = shape.subpaths[0]!.start, q = c.shapes[i]!.subpaths[0]!.start;
        const m = shape.local!.matrix, det = m[0] * m[3] - m[1] * m[2];
        const [x, y] = warpAll(warps, (m[3] * (p[0] - m[4]) - m[2] * (p[1] - m[5])) / det, (m[0] * (p[1] - m[5]) - m[1] * (p[0] - m[4])) / det);
        close([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]], q, 4);
      });
    }
    // Box, or a deformer the shader can't do: the engine's points.
    for (const s of [kept([twist], { mode: 'box' }), kept([{ id: 'r', type: 'roughen', params: {} }])]) {
      expect(at(a, s, 0).shapes.some((shape) => eachBatchOf(shape)?.warps?.length)).toBe(false);
    }
  });

  it('Fold keeps its light on a group of shapes of different paints (a text on its background)', () => {
    const shape = (id: string, kind: string, params: Record<string, unknown>) => ({ kind: 'shape', id, name: id, shape: kind, params, stack: [] });
    const group = { kind: 'group', id: 'g', name: 'g', stack: [{ id: 'f', type: 'fold', params: { profile: 'sharp', folds: 1, amount: 0.3 } }], children: [
      shape('dot', 'ellipse', { width: 100, height: 100, fillColor: '#2a2a2a' }),
      shape('card', 'rectangle', { width: 200, height: 300, fillColor: '#ffffff' }),
    ] };
    const g = at(gpu(), { ...scene([]), objects: [group] } as unknown as SceneV1, 0);
    // In painting order: the card behind, the dot over it; both folded and lit on the GPU.
    expect(g.shapes.map((x) => x.style.fill)).toEqual(['#ffffff', '#2a2a2a']);
    for (const x of g.shapes) expect(eachBatchOf(x)!.warps!.map((w) => w.type)).toEqual(['fold', 'foldwave', 'foldlight']);
  });

  it('Fold keeps its light on a shape with a gradient fill (the batch paints the gradient)', () => {
    const shape = { kind: 'shape', id: 'r', name: 'r', shape: 'rectangle', params: { width: 80, height: 40, fill: true, fillColor: '#ffffff' }, stack: [
      { id: 'g', type: 'gradient', params: {} },
      { id: 'f', type: 'fold', params: { folds: 3, amount: 0.5 } },
    ] };
    const g = at(gpu(), { ...scene([]), objects: [shape] } as unknown as SceneV1, 0);
    expect(g.shapes).toHaveLength(1);
    expect(g.shapes[0]!.style.fill).toMatch(/^url\(/);
    expect(eachBatchOf(g.shapes[0])!.warps!.map((w) => w.type)).toEqual(['fold', 'foldwave', 'foldlight']);
  });

  it('Fold stays on the GPU with its light, where the engine puts the points, inside a Keep Bounds too', () => {
    const rect = (id: string, x: number) => ({ kind: 'shape', id, name: id, shape: 'rectangle', params: { width: 40, height: 40, fill: true, fillColor: '#ffffff' }, stack: [], transform: { x, y: 0 } });
    const group = (stack: unknown[]) => ({ ...scene([]), objects: [{ kind: 'group', id: 'g', name: 'g', children: [rect('a', -40), rect('b', 40)], stack }] }) as unknown as SceneV1;
    for (const profile of ['soft', 'sharp']) {
      const fold = { id: 'f', type: 'fold', params: { profile, folds: 3, amount: 0.6, origin: [0.3, 0.5], shadow: '#102030' } };
      const g = at(gpu(), group([fold]), 0);
      expect(g.shapes).toHaveLength(1);
      const warps = eachBatchOf(g.shapes[0])!.warps!;
      expect(warps.map((w) => w.type)).toEqual(['fold', 'foldwave', 'foldlight']);
      expect(warps[2]!.values.slice(0, 3)).toEqual([0x10 / 255, 0x20 / 255, 0x30 / 255]);
      // The shader's fold is the engine's: a corner of each square goes where the engine puts it.
      const c = at(createEngine(builtins), group([fold]), 0);
      for (const shape of c.shapes) {
        const q = shape.subpaths[0]!.start;
        const before = at(createEngine(builtins), group([]), 0).shapes[c.shapes.indexOf(shape)]!.subpaths[0]!.start;
        close(warpAll(warps, before[0], before[1]), q, 0.5);
      }
      const kept = at(gpu(), group([{ id: 'k', type: 'keepbounds', params: { mode: 'edges' }, children: [fold] }]), 0);
      expect(eachBatchOf(kept.shapes[0])!.warps!.map((w) => w.type)).toEqual(['keep', 'fold', 'foldwave', 'foldlight', 'keepend']);
    }
  });

  it('Fold stays lit on the GPU after an Echo that fades or a Clone whose copies overlap, and its batches measure the folded drawing', () => {
    const donut = (stack: unknown[]) => ({ ...scene([]), animation: { duration: 4, fps: 30, loop: false, tracks: [{ on: 'node', node: 'd', param: 'scale', keys: [{ t: 0, value: 0.2 }, { t: 2, value: 1 }] }] },
      objects: [{ kind: 'shape', id: 'd', name: 'd', shape: 'donut', params: { fill: true, fillColor: '#ff5533' }, stack }] }) as unknown as SceneV1;
    const fold = { id: 'f', type: 'fold', params: { folds: 3, amount: 0.3, perspective: 1 } };
    // Each echo its own opacity: each its own batch, all folded and lit.
    const e = gpu();
    let g = at(e, donut([{ id: 'x', type: 'echo', params: { count: 4, delay: 0.2, fade: 0.7 } }, fold]), 1);
    g = at(e, donut([{ id: 'x', type: 'echo', params: { count: 4, delay: 0.2, fade: 0.7 } }, fold]), 1.0333);
    expect(g.shapes).toHaveLength(5);
    for (const shape of g.shapes) expect(eachBatchOf(shape)!.warps!.map((w) => w.type)).toEqual(['fold', 'foldwave', 'foldlight']);
    // Copies that overlap (a radial Clone of donuts) can't be one fill: each its own batch, folded and lit.
    const ring = at(gpu(), donut([{ id: 'c', type: 'clone', params: { mode: 'radial', count: 6 } }, fold]), 0);
    expect(ring.shapes).toHaveLength(6);
    for (const shape of ring.shapes) expect(eachBatchOf(shape)!.warps!.map((w) => w.type)).toEqual(['fold', 'foldwave', 'foldlight']);
    // The crests stand taller than the drawing was: a filter's region (Grain) must not cut them.
    const lit = at(gpu(), donut([fold]), 3), engine = at(createEngine(builtins), donut([fold]), 3);
    const got = bounds({ viewBox: lit.viewBox, shapes: lit.shapes }), want = bounds({ viewBox: engine.viewBox, shapes: engine.shapes });
    close([got.x, got.y, got.width, got.height], [want.x, want.y, want.width, want.height], 0);
  });

  it('A Fold before a Clone or an Echo folds each copy on the GPU before placing it, where the engine puts its points', () => {
    const donut = (stack: unknown[]) => ({ ...scene([]), animation: { duration: 4, fps: 30, loop: false, tracks: [{ on: 'node', node: 'd', param: 'scale', keys: [{ t: 0, value: 0.2 }, { t: 2, value: 1 }] }] },
      objects: [{ kind: 'shape', id: 'd', name: 'd', shape: 'donut', params: { fill: true, fillColor: '#ff5533' }, stack }] }) as unknown as SceneV1;
    const fold = { id: 'f', type: 'fold', params: { folds: 3, amount: 0.3, phase: { $expr: 'scene.time * 90', fallback: 0 } } };
    for (const more of [{ id: 'c', type: 'clone', params: { mode: 'grid', columns: 3, rows: 2 } }, { id: 'x', type: 'echo', params: { count: 4, delay: 0.2, fade: 0.7 } }]) {
      const s = donut([fold, more]);
      const e = gpu(), c = createEngine(builtins);
      at(e, s, 1); at(c, s, 1);
      const g = at(e, s, 1.0333), want = at(c, s, 1.0333);
      // (The batch's copies are in the object's own coordinates; the engine's shapes, in the document's.)
      const om = e.evaluateDocument({ ...sampleScene(s, 1.0333), at: 1.0333 } as SceneV1).nodes.get('d')!.matrix;
      // Every copy (a Clone's) or echo (each its own batch) of the engine's, in order.
      const copies = g.shapes.flatMap((shape) => {
        const batch = eachBatchOf(shape)!;
        expect(batch.pre!.map((w) => w.type)).toEqual(['fold', 'foldwave', 'foldlight']);
        const { placed, drawing, count } = batch.binding.layout;
        return Array.from({ length: count }, (_, i) => {
          const m = Array.from(placed!.subarray(i * 6, i * 6 + 6));
          return drawing.subpaths.map((sp) => { const [x, y] = warpAll(batch.pre!, sp.start[0], sp.start[1]); const lx = m[0]! * x + m[2]! * y + m[4]!, ly = m[1]! * x + m[3]! * y + m[5]!; return [om[0] * lx + om[2] * ly + om[4], om[1] * lx + om[3] * ly + om[5]]; });
        });
      });
      expect(copies).toHaveLength(want.shapes.length);
      copies.forEach((starts, i) => starts.forEach((q, j) => close(q, want.shapes[i]!.subpaths[j]!.start, 1)));
    }
  });

  it('Arrange with Then after a Clone stays one draw, each copy where the engine puts it along the destinations', () => {
    const dots = (id: string, mode: Record<string, unknown>, visible = true, stack: unknown[] = []) => ({ kind: 'shape', id, name: id, shape: 'ellipse', visible, params: { width: 10, height: 10, fill: true, fillColor: '#ffffff' }, stack: [{ id: id + '-c', type: 'clone', params: mode }, ...stack], transform: { x: 0, y: 0 } });
    const make = (amount: number) => ({ ...scene([]), objects: [
      dots('a', { mode: 'grid', columns: 6, rows: 4 }, true, [{ id: 'arr', type: 'arrange', params: { target: 'ring', then: ['line'], amount } }]),
      dots('ring', { mode: 'radial', count: 24, radius: 8 }, false),
      dots('line', { mode: 'linear', count: 24 }, false),
    ] }) as unknown as SceneV1;
    for (const amount of [0.5, 1.5, 2]) {
      const g = at(gpu(), make(amount), 0), c = at(createEngine(builtins), make(amount), 0);
      expect(g.shapes).toHaveLength(1);
      expect(eachBatchOf(g.shapes[0])).toBeDefined();
      const want = bounds({ viewBox: c.viewBox, shapes: c.shapes });
      const got = bounds({ viewBox: g.viewBox, shapes: eachBatchOf(g.shapes[0])!.expand().shapes });
      close([got.x, got.y], [want.x, want.y], 0.5);
      close([got.width, got.height], [want.width, want.height], 0.5);
    }
  });

  it('Hop after a grid Clone stays one draw: each copy moved to the cell the engine puts it in', () => {
    const box = (stack: unknown[]) => {
      const s = scene(stack);
      return { ...s, objects: [{ ...(s.objects[0] as object), shape: 'rectangle', params: { width: 60, height: 40, fill: true, fillColor: '#ffbfa3' } }] } as unknown as SceneV1;
    };
    const grid = { id: 'c', type: 'clone', params: { mode: 'grid', columns: 6, rows: 5, spacing: [1.5, 1.5] } };
    const a = gpu(), b = createEngine(builtins, { locals: true });
    const run = (time: number) => {
      const s = box([grid, { id: 'h', type: 'hop', params: { interval: 1, travel: 0.6, share: time ? 0.5 : 0, time, seed: 4 } }]);
      const g = at(a, s, 0);
      expect(g.shapes).toHaveLength(1);
      return { placed: eachBatchOf(g.shapes[0])!.binding.layout.placed!, engine: at(b, s, 0).shapes.map((shape) => shape.subpaths[0]!.start) };
    };
    const home = run(0);
    let moved = 0;
    for (const time of [0.3, 3.7]) {
      const now = run(time);
      now.engine.forEach((p, i) => {
        // (The engine's shapes are where the object puts them, turned with it: compare how far each moved.)
        const gpuMoved = Math.hypot(now.placed[i * 6 + 4]! - home.placed[i * 6 + 4]!, now.placed[i * 6 + 5]! - home.placed[i * 6 + 5]!);
        expect(gpuMoved).toBeCloseTo(Math.hypot(p[0] - home.engine[i]![0], p[1] - home.engine[i]![1]), 2);
        if (p[0] !== home.engine[i]![0] || p[1] !== home.engine[i]![1]) moved++;
      });
    }
    expect(moved).toBeGreaterThan(0);
  });

  it('Rigid Pieces after a Clone stays on the GPU: the deformers after it move each copy whole, as the engine does', () => {
    const box = (stack: unknown[]) => {
      const s = scene(stack);
      return { ...s, objects: [{ ...(s.objects[0] as object), shape: 'rectangle', params: { width: 60, height: 40, fill: true, fillColor: '#ffbfa3' } }] } as unknown as SceneV1;
    };
    const grid = { id: 'c', type: 'clone', params: { mode: 'grid', columns: 6, rows: 5, spacing: [1.2, 1.3], rotateJitter: 25 } };
    const rigid = { id: 'r', type: 'rigidpieces', params: {} };
    const sph = { id: 's', type: 'spherize', params: { strength: 0.9, radius: 0.6 } };
    const a = gpu(), b = createEngine(builtins, { locals: true });
    const before = at(b, box([grid]), 0);
    for (const tail of [[sph], [{ id: 'k', type: 'keepbounds', params: { softness: 0.6 }, children: [{ id: 't', type: 'twist', params: { angle: 140, radius: 0.8 } }] }]]) {
      const s = box([grid, rigid, ...tail]);
      const g = at(a, s, 0), c = at(b, s, 0);
      expect(g.shapes).toHaveLength(1);
      const batch = eachBatchOf(g.shapes[0])!;
      expect(batch.rigid).toBe(true);
      before.shapes.forEach((shape, i) => {
        const m = shape.local!.matrix, det = m[0] * m[3] - m[1] * m[2];
        const local = ([x, y]: readonly [number, number]): [number, number] => [(m[3] * (x - m[4]) - m[2] * (y - m[5])) / det, (m[0] * (y - m[5]) - m[1] * (x - m[4])) / det];
        const points = shape.subpaths[0]!.segs.map((seg) => local(seg.p));
        const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
        const pivot: [number, number] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
        const step = Math.max(Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 1e-4, 1e-3);
        const [x, y] = warpRigid(batch.warps!, pivot, step, ...local(shape.subpaths[0]!.start));
        close([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]], c.shapes[i]!.subpaths[0]!.start, 4);
      });
    }
    // Nested effects, part of the way (Amount) or another pivot: the engine's.
    for (const params of [{ amount: 0.5 }, { pivot: 'n' }]) expect(eachBatchOf(at(a, box([grid, { ...rigid, params }, sph]), 0).shapes[0])).toBeFalsy();
  });

  it('Texture rides on a Clone\'s batch (before or after it, with an Each too) and on single shapes, and the painter builds its shader', () => {
    const dots = (stack: unknown[]) => {
      const s = scene(stack);
      return { ...s, objects: [{ ...(s.objects[0] as object), shape: 'ellipse', params: { width: 30, height: 30, fill: true, fillColor: '#ff5a36' } }] } as unknown as SceneV1;
    };
    const grid = { id: 'c', type: 'clone', params: { mode: 'grid', columns: 10, rows: 10, spacing: [1.2, 1.2] } };
    const tex = (pattern: string, mapping: string) => ({ id: 'x', type: 'texture', params: { pattern, mapping, size: 12, evolution: 0.5 } });
    const lit = { id: 'rl', type: 'relief', params: { depth: 10 } };
    const turned = { id: 'e', type: 'each', params: {}, children: [{ id: 'tt', type: 'transform', params: { rotation: { $expr: 'element.index * 10', fallback: 0 } } }] };
    const a = gpu();
    for (const [stack, batched] of [[[grid, tex('voronoi', 'local')], true], [[tex('noise', 'world'), grid], true], [[grid, turned, tex('checker', 'world')], true], [[tex('voronoi', 'world')], false], [[grid, tex('voronoi', 'local'), lit], true], [[tex('noise', 'local'), lit, grid], true], [[tex('checker', 'local'), lit], false]] as const) {
      const g = at(a, dots(stack as unknown as unknown[]), 0.5);
      const textured = g.shapes.filter((shape) => shape.texture);
      expect(textured.length, JSON.stringify(stack.map((m) => m.type))).toBeGreaterThan(0);
      if (batched) expect(g.shapes.filter((shape) => eachBatchOf(shape))).toHaveLength(1);
      if (stack.some((m) => m.type === 'relief')) expect(textured.every((shape) => shape.relief?.depth === 10)).toBe(true);
      const painter = createPainter();
      expect(() => painter.update(g, 1)).not.toThrow();
      painter.dispose();
    }
  });


  it('Noise is the engine\'s when an effect after it works on the points', () => {
    const marked = (g: Geometry) => g.shapes.filter((shape) => shape.deform?.length || shape.local?.shape.deform?.length).length;
    const trim = { id: 't', type: 'trim', params: { end: 0.5 } };
    const colour = { id: 'k', type: 'color', params: { mode: 'solid', color: '#09fdd1', target: 'stroke' } };
    const a = gpu();
    // After the Each (which then stays with the engine too), after the Noise inside it, and on a plain stack.
    for (const stack of [[clone, each([noise, nudge]), trim], [clone, each([noise, trim])], [noise, trim]]) expect(marked(at(a, scene(stack), 0.4))).toBe(0);
    // What moves a shape whole or colours it leaves Noise to the GPU.
    expect(marked(at(a, scene([noise, colour]), 0.4))).toBe(1);
    // (On a Clone's copies it is one more deformer of their one draw, the colour after it too.)
    const copies = at(a, scene([clone, noise, colour]), 0.4).shapes;
    expect(copies).toHaveLength(1);
    expect(eachBatchOf(copies[0])!.warps!.map((warp) => warp.type)).toEqual(['noise']);
    expect(marked(at(a, scene([clone, each([noise, nudge]), { id: 'x', type: 'mirror', params: {} }]), 0.4))).toBe(0);
    // The points are the engine's own.
    const b = createEngine(builtins, { locals: true });
    const s = scene([clone, each([noise, nudge]), trim]);
    expect(at(a, s, 0.4).shapes.map((shape) => shape.subpaths)).toEqual(at(b, s, 0.4).shapes.map((shape) => shape.subpaths));
  });

  it('runs the engine\'s Color once per copy for colours that never change', () => {
    const fixed = { id: 'k', type: 'color', params: { mode: 'random', variation: 0.8, seed: 3, target: 'stroke' } };
    const s = scene([clone, each([fixed, turn])]);
    const g = at(gpu(), s, 1), c = at(cpu(), s, 1);
    const batch = eachBatchOf(g.shapes[0])!;
    c.shapes.forEach((shape, i) => close(copyOf(batch, i).stroke, rgb(shape), 6));
    expect(new Set(c.shapes.map((x) => x.style.stroke)).size).toBeGreaterThan(10);
  });

  it('follows a seed that changes: columns and Noise rows are redone', () => {
    const s = { ...scene([clone, each([turn, { ...noise, params: { ...noise.params, seed: { $expr: 'scene.seedGenerator + element.index', fallback: 1 } } }])]), seedGenerator: 4, seedEvery: 1 } as SceneV1;
    const a = gpu(), b = cpu();
    const before = eachBatchOf(at(a, s, 0.2).shapes[0])!;
    const versions = [before.binding.version, before.binding.seedsVersion];
    const after = eachBatchOf(at(a, s, 1.2).shapes[0])!;
    expect(after.binding.version).toBeGreaterThan(versions[0]!);
    expect(after.binding.seedsVersion).toBeGreaterThan(versions[1]!);
    at(b, s, 1.2).shapes.forEach((shape, i) => {
      const own = shape.local!.shape;
      expect(copyOf(after, i).noise!.seed).toBe(own.deform![0]!.params.seed);
      close(multiply(copyOf(after, i).after, copyOf(after, i).before), own.instance!.matrix);
    });
  });

  it('a Transform that stretches each copy (Scale X, Scale Y), strokes included', () => {
    const squash = { id: 'q', type: 'transform', params: { rotation: { $expr: 'element.index * 7', fallback: 0 }, scale: 0.9, scaleX: { $expr: 'cos(element.u * 3 + scene.time)', fallback: 1 }, scaleY: { $expr: '1 + element.v', fallback: 1 }, x: { $expr: 'element.index', fallback: 0 }, pivot: [0.3, 0.5] } };
    const a = gpu(), b = createEngine(builtins, { locals: true });
    for (const s of [scene([clone, each([squash])]), scene([clone, each([turn, squash, nudge])])]) {
      for (const t of [0, 0.7]) {
        const g = at(a, s, t), c = at(b, s, t);
        expect(g.shapes).toHaveLength(1);
        const batch = eachBatchOf(g.shapes[0])!;
        c.shapes.forEach((shape, i) => close(copyOf(batch, i).before, (shape.local?.shape ?? shape).instance!.matrix, 3));
      }
    }
    // Corners in a stroke would have to be redone; after a Noise the stroke is bent already.
    const cornered = (join: string) => at(gpu(), scene([clone, each([squash])], {}, { strokeJoin: join }), 0).shapes.length;
    expect(at(gpu(), { ...scene([clone, each([squash])]), objects: [{ ...scene([clone, each([squash])]).objects[0]!, shape: 'rectangle', params: { width: 40, height: 30, fill: false, stroke: true, strokeColor: '#ffbfa3', strokeJoin: 'miter' } }] } as SceneV1, 0).shapes.length).toBeGreaterThan(1);
    expect(cornered('miter')).toBe(1);
    expect(at(gpu(), scene([clone, each([noise, squash])]), 0).shapes.length).toBeGreaterThan(1);
  });

  it('colours: a Shift by formulas nested in it, and a Color before or after it', () => {
    const shift = { id: 'h', type: 'color', params: { mode: 'shift', hue: { $expr: '200 * element.u + scene.time * 30', fallback: 0 }, saturation: -0.1, lightness: { $expr: '0.2 * sin(element.u * 3)', fallback: 0 }, target: 'stroke' } };
    const gradient = { id: 'k', type: 'color', params: { mode: 'gradient', from: '#ff3fa4', to: '#3a7bd5', target: 'stroke' } };
    const fade = { id: 'o', type: 'opacity', params: { opacity: 0.4 } };
    const a = gpu(), b = createEngine(builtins, { locals: true });
    for (const stack of [[clone, each([turn, shift])], [clone, each([palette, shift])], [clone, gradient, each([turn])], [clone, gradient, each([turn, shift])], [clone, each([turn]), gradient], [clone, each([turn]), gradient, fade]]) {
      const s = scene(stack);
      for (const t of [0, 1.3]) {
        const g = at(a, s, t), c = at(b, s, t);
        expect(g.shapes).toHaveLength(1);
        expect(c.shapes).toHaveLength(RAYS);
        const batch = eachBatchOf(g.shapes[0])!;
        expect(g.shapes[0]!.style.opacity).toBe(c.shapes[0]!.style.opacity);
        c.shapes.forEach((shape, i) => {
          // (A formula's value comes from the copies' floats: a step of the colour's last digit at most.)
          close(copyOf(batch, i).stroke, rgb(shape), 2);
        });
      }
    }
    // Under a group whose stack is only a filter the copies are still left to the GPU; another effect there reads them.
    const under = (stack: unknown[]): SceneV1 => ({ ...scene([]), objects: [{ kind: 'group', id: 'g', name: 'G', stack, children: scene([clone, gradient, each([turn, shift])]).objects }] } as unknown as SceneV1);
    for (const t of [0, 0.5]) {
      const kept = at(a, under([{ id: 'gr', type: 'grain', params: { amount: 0.2 } }]), t);
      expect(kept.shapes).toHaveLength(1);
      expect(eachBatchOf(kept.shapes[0])!.frame).toEqual(eachBatchOf(at(gpu(), scene([clone, gradient, each([turn, shift])]), t).shapes[0])!.frame);
    }
    expect(at(gpu(), under([{ id: 'tw', type: 'twist', params: { angle: 20 } }]), 0).shapes).toHaveLength(RAYS);
    // A Color after an Each that colours its copies itself reads what the shader would make: the engine's.
    expect(at(gpu(), scene([clone, each([turn, shift]), { id: 'x', type: 'color', params: { mode: 'shift', hue: 40, target: 'stroke' } }]), 0).shapes).toHaveLength(RAYS);
  });

  it('an instance with its own values for its source\'s props is a batch of its own, and the hidden source no work', () => {
    const base = scene([clone, each([{ id: 'r', type: 'transform', params: { rotation: { $expr: 'props.turn * element.index + scene.time * 10', fallback: 0 } } }])]).objects[0]!;
    const s = { ...scene([]), objects: [
      { kind: 'instance', id: 'i1', name: 'One', of: 'b', props: { turn: 5 }, transform: { x: -200, y: 0 }, stack: [] },
      { kind: 'instance', id: 'i2', name: 'Two', of: 'b', props: { turn: 9 }, transform: { x: 200, y: 0 }, stack: [{ id: 'bl', type: 'blur', params: { radius: 2 } }] },
      { ...base, props: { turn: 1 }, visible: false },
    ] } as unknown as SceneV1;
    const a = gpu(), b = createEngine(builtins, { locals: true });
    for (const t of [0, 0.5]) {
      const g = at(a, s, t), c = at(b, s, t);
      for (const id of ['i1', 'i2']) {
        const mine = g.shapes.filter((x) => x.node === id), theirs = c.shapes.filter((x) => x.node === id);
        expect(mine).toHaveLength(1);
        expect(theirs).toHaveLength(RAYS);
        const batch = eachBatchOf(mine[0])!;
        theirs.forEach((shape, i) => close(copyOf(batch, i).before, (shape.local?.shape ?? shape).instance!.matrix, 3));
      }
    }
  });

  it('stays with the engine when something else reads its copies, or the GPU can\'t do it', () => {
    const copies = (s: SceneV1) => at(gpu(), s, 0.3).shapes.filter((x) => x.node === 'b' || x.node === 'g');
    const whole = each([turn, palette]);
    // Something after it in the stack (not a trailing Transform).
    expect(copies(scene([clone, whole, { id: 'o', type: 'opacity', params: {} }]))).toHaveLength(RAYS);
    // A filled drawing (overlapping fills can't be drawn together).
    expect(copies(scene([clone, whole], {}, { fill: true, fillColor: '#ff0000' })).length).toBe(RAYS);
    // A formula the GPU can't run, an effect it doesn't have.
    expect(copies(scene([clone, each([{ id: 'r', type: 'transform', params: { rotation: { $expr: 'smooth(element.index * scene.time)', fallback: 0 } } }])]))).toHaveLength(RAYS);
    expect(copies(scene([clone, each([{ id: 't', type: 'twist', params: { angle: { $expr: 'element.index', fallback: 0 } } }])]))).toHaveLength(RAYS);
    // Another object draws it again.
    const shared = scene([clone, whole]);
    (shared.objects as unknown[]).push({ kind: 'instance', id: 'i', name: 'I', of: 'b', stack: [] });
    expect(copies(shared)).toHaveLength(RAYS);
    // A group with effects above it.
    const grouped = scene([clone, whole]);
    grouped.objects = [{ kind: 'group', id: 'g', name: 'G', stack: [{ id: 'gt', type: 'twist', params: { angle: 10 } }], children: grouped.objects }] as never;
    expect(at(gpu(), grouped, 0.3).shapes.some((x) => eachBatchOf(x))).toBe(false);
    // And a plain group above it changes nothing.
    const layered = scene([clone, whole]);
    layered.objects = [{ kind: 'group', id: 'g', name: 'G', layer: true, stack: [], children: layered.objects }] as never;
    expect(at(gpu(), layered, 0.3).shapes).toHaveLength(1);
  });

  it('lets an Event with Sound work on the batch: the same notes as on the engine\'s copies', () => {
    // (The 0.05 keeps the steps off the frames: on one, 32-bit and 64-bit floats can fall on different sides.)
    const blink = { ...palette, params: { ...palette.params, index: { $expr: 'floor(scene.time * 3 + element.index / 10 + 0.05)', fallback: 0 } } };
    const event = { id: 'ev', type: 'event', params: { trigger: 'color', decay: 0.25 }, children: [{ id: 'snd', type: 'sound', params: { preset: 'metal', pitch: { $expr: 'element.index % 5', fallback: 0 } } }] };
    const s = scene([clone, each([turn, blink]), event]);
    s.animation = { duration: 4, fps: 30, loop: false, tracks: [] } as never;
    const a = gpu(), b = cpu();
    let notes = 0;
    for (let f = 0; f <= 45; f++) {
      const t = f / 30;
      const g = at(a, s, t), c = at(b, s, t);
      expect(g.shapes).toHaveLength(1);
      const cues = (geo: Geometry) => geo.shapes.flatMap((x) => x.sounds ?? []).map((q) => [q.key, q.at, q.pitch, Math.round(q.size), Math.round(q.x * 100)].join(' ')).sort();
      expect(cues(g)).toEqual(cues(c));
      notes += cues(g).length;
    }
    expect(notes).toBeGreaterThan(20);
    // Nested effects that draw need the copies as shapes: the engine's Event, on the engine's Each.
    const flash = { ...event, children: [...event.children, { id: 'fl', type: 'color', params: { mode: 'solid', color: '#ffffff', target: 'stroke' } }] };
    expect(at(gpu(), scene([clone, each([turn, blink]), flash]), 0.5).shapes).toHaveLength(RAYS);
  });

  it('is one draw, built once, however the frame changes', () => {
    const s = scene([clone, each([turn, palette, noise]), { id: 'spin', type: 'transform', params: { rotation: { $expr: 'scene.time * 30', fallback: 0 } } }]);
    const engine = gpu();
    const painter = createPainter();
    const frame = (t: number) => painter.update(at(engine, s, t), 1);
    expect(frame(0)).toEqual({ kept: 0, built: 1, batches: 1 });
    const [mesh] = painter.group.children as unknown as { geometry: { instanceCount: number }; material: { opacity: number; depthTest: boolean }; matrix: { elements: number[] }; userData: { batch: { array: Float32Array; stride: number; version: number }; uniforms: { strokeOpacity: { value: number } } } }[];
    const { batch } = mesh!.userData;
    expect(mesh!.geometry.instanceCount).toBe(RAYS);
    expect(mesh!.userData.uniforms.strokeOpacity.value).toBeCloseTo(0.85);
    expect(mesh!.material.depthTest).toBe(true);
    const written = batch.version, turned = [...mesh!.matrix.elements];
    expect(frame(0.5)).toEqual({ kept: RAYS, built: 0, batches: 1 });
    expect(frame(0.9)).toEqual({ kept: RAYS, built: 0, batches: 1 });
    // The same mesh and the same floats; the trailing Transform turned it.
    expect(painter.group.children[0]).toBe(mesh);
    expect(batch.version).toBe(written);
    expect([...mesh!.matrix.elements]).not.toEqual(turned);
    // Noise's seeds (1…7) became rows of the tables: two per copy, for x and y.
    const rows = new Set(Array.from({ length: RAYS }, (_, i) => batch.array[i * batch.stride + 6]!));
    expect(rows.size).toBe(7);
    painter.dispose();
  });

  it('places the batch as the engine places its copies', () => {
    const s = scene([clone, each([turn])]);
    const g = at(gpu(), s, 0.7), c = at(createEngine(builtins), s, 0.7);
    const batch = eachBatchOf(g.shapes[0])!;
    const source = batch.binding.layout.drawing.subpaths[0]!.start;
    c.shapes.forEach((shape, i) => {
      const copy = copyOf(batch, i);
      const m = multiply(g.shapes[0]!.local!.matrix as Mat, multiply(copy.after, copy.before));
      const [x, y] = [m[0] * source[0] + m[2] * source[1] + m[4], m[1] * source[0] + m[3] * source[1] + m[5]];
      close([x, y], shape.subpaths[0]!.start);
    });
  });

  it('a Clone that changes every frame: its copies reach Each without their points being made', () => {
    const moving = { ...clone, params: { mode: 'grid', columns: 8, rows: 5, spacing: [{ $expr: '1 + scene.time', fallback: 1 }, 1] } };
    const seen: boolean[] = [];
    const spy = glModifiers(builtins).map((d) => (d.type === 'each' ? { ...d, apply(geo: Geometry, p: never, ctx: never) { const out = d.apply(geo, p, ctx); seen.push(geo.shapes.filter(isPendingCopy).length >= geo.shapes.length - 1); return out; } } : d));
    const engine = createEngine(spy as typeof builtins, { locals: true });
    const s = scene([moving, each([turn, palette])]);
    const a = at(engine, s, 0), b = at(engine, s, 0.5);
    expect(seen).toEqual([true, true]);
    const [first, second] = [eachBatchOf(a.shapes[0])!, eachBatchOf(b.shapes[0])!];
    expect(second.binding.layout.count).toBe(40);
    // The copies moved apart: the second frame's are placed as the engine's own Each places them.
    expect(second.binding.layout.matrices[1]![4]).not.toBeCloseTo(first.binding.layout.matrices[1]![4], 1);
    const c = at(cpu(), s, 0.5);
    c.shapes.forEach((shape, i) => {
      const copy = copyOf(second, i);
      const [x, y] = shape.instance!.source[0]!.start;
      const m = multiply(copy.after, copy.before);
      close([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]], shape.local!.shape.subpaths[0]!.start, 3);
    });
  });

  describe('filled copies', () => {
    const filled = (stack: unknown[], params: Record<string, unknown> = {}): SceneV1 => ({
      version: 1,
      document: { width: 1000, height: 1000 },
      custom: { rays: RAYS, wiggle: 0.1 },
      objects: [{ kind: 'shape', id: 'd', name: 'D', shape: 'donut', params: { radius: 40, innerRadius: 20, fill: true, fillColor: '#4d8dff', ...params }, opacity: 0.6, stack }],
    } as unknown as SceneV1);
    const grid = { id: 'c', type: 'clone', params: { mode: 'grid', columns: 8, rows: 5 } };
    const fills = { ...palette, params: { ...palette.params, target: 'fill' } };
    const both = { ...palette, id: 'p2', params: { ...palette.params, target: 'both', index: { $expr: 'element.row + scene.time * 2', fallback: 0 } } };
    const tint = { id: 't', type: 'color', params: { mode: 'random', seed: 3, variation: 0.4, target: 'both' } };
    const colour = (value: string | undefined) => parseColor(value)!.slice(0, 3).map((v) => v / 255);

    it('are one shape too, with the colours the engine would give each', () => {
      for (const [children, params] of [[[turn, fills, noise], {}], [[tint, turn, both], { stroke: true, strokeColor: '#101010', strokeWidth: 3 }], [[tint], { stroke: true, strokeColor: '#ff0000' }]] as const) {
        const s = filled([grid, each([...children])], params);
        const a = gpu(), b = cpu();
        for (const t of [0, 0.7, 1.6]) {
          const g = at(a, s, t), c = at(b, s, t);
          expect(g.shapes).toHaveLength(1);
          const batch = eachBatchOf(g.shapes[0])!;
          expect(batch.binding.layout.fill).toBe(true);
          expect(batch.binding.layout.stroke).toBe('stroke' in params);
          expect(c.shapes).toHaveLength(batch.binding.layout.count);
          c.shapes.forEach((shape, i) => {
            const copy = copyOf(batch, i);
            close(copy.fill, colour(shape.style.fill), 6);
            expect(copy.paints.fill).toBe(shape.style.fill);
            if ('stroke' in params) { close(copy.stroke, colour(shape.style.stroke), 6); expect(copy.paints.stroke).toBe(shape.style.stroke); }
          });
        }
      }
    });

    it('a fill that crosses itself, or a gradient, stays with the engine', () => {
      // Clone copies of a hand-made drawing, given to Each as the engine would.
      const copies = (points: [number, number][]): Geometry => {
        const source = [{ start: points[0]!, closed: true, segs: points.slice(1).map((p) => ({ c1: p, c2: p, p })) }] as Shape['subpaths'];
        const style = { fill: '#4d8dff' };
        return { viewBox: [0, 0, 1000, 1000], shapes: Array.from({ length: 6 }, (_, i) => {
          const matrix: Mat = [1, 0, 0, 1, i * 120, 0];
          return { subpaths: source.map((sp) => ({ ...sp, start: [sp.start[0] + i * 120, sp.start[1]], segs: sp.segs.map((g) => ({ c1: [g.c1[0] + i * 120, g.c1[1]], c2: [g.c2[0] + i * 120, g.c2[1]], p: [g.p[0] + i * 120, g.p[1]] })) })) as Shape['subpaths'], style, clone: i, instance: { source, matrix } };
        }) };
      };
      const run = (geo: Geometry) => deferredEach.apply(geo, { seed: 1 }, { final: true, children: [] } as never);
      expect(eachBatchOf(run(copies([[0, 0], [100, 0], [100, 100], [0, 100]])).shapes[0])).not.toBeNull();
      const crossed = run(copies([[0, 0], [100, 100], [100, 0], [0, 100]]));
      expect(crossed.shapes).toHaveLength(6);
      expect(eachBatchOf(crossed.shapes[0])).toBeNull();
      const graded = filled([grid, { id: 'g', type: 'gradient', params: {} }, each([turn])]);
      expect(at(gpu(), graded, 0).shapes.every((shape) => !eachBatchOf(shape))).toBe(true);
    });

    it('one draw for fill and stroke: the fill first, each copy two steps of depth', () => {
      const s = filled([grid, each([turn, both, noise])], { stroke: true, strokeColor: '#101010', strokeWidth: 3 });
      const painter = createPainter();
      expect(painter.update(at(gpu(), s, 0), 1)).toEqual({ kept: 0, built: 1, batches: 1 });
      const [mesh] = painter.group.children as unknown as { geometry: { instanceCount: number; index: { array: ArrayLike<number> }; attributes: { push: { array: Float32Array } } }; userData: { uniforms: Record<'fillOpacity' | 'strokeOpacity' | 'layers', { value: number }> } }[];
      expect(mesh!.geometry.instanceCount).toBe(40);
      expect(mesh!.userData.uniforms.layers.value).toBe(2);
      expect(mesh!.userData.uniforms.fillOpacity.value).toBeCloseTo(0.6);
      expect(mesh!.userData.uniforms.strokeOpacity.value).toBeCloseTo(0.6);
      // Along the index: fill triangles (not pushed), then stroke ones.
      const layers = Array.from(mesh!.geometry.index.array, (v) => mesh!.geometry.attributes.push.array[v * 3 + 2]!);
      expect(layers[0]).toBe(0);
      expect(layers[layers.length - 1]).toBe(1);
      expect(layers.every((v, i) => i === 0 || v >= layers[i - 1]!)).toBe(true);
      painter.dispose();
    });
  });
});
