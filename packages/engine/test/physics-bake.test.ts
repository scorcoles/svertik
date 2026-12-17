import { beforeAll, describe, expect, it } from 'vitest';
import { attachSources, bakeCheck, bakeSimulation, BakeError, builtins, createEngine, detachBakes, initKernels, missingSources, sampleScene, validateScene, type SceneV1 } from '../src';

beforeAll(() => initKernels());

const scene = (over: object = {}, stack: unknown[] = []): SceneV1 => ({
  version: 1, document: { width: 400, height: 400 }, animation: { duration: 3, infinite: true, loop: false, fps: 60, tracks: [] },
  objects: [{ kind: 'shape', id: 'box', name: 'Box', shape: 'rectangle', params: { width: 20, height: 14 },
    stack: [{ id: 'clone', type: 'clone', params: { columns: 6, rows: 4, spacing: [1.3, 1.5] } }, { id: 'fall', type: 'gravity', params: { time: { $expr: 'scene.time', fallback: 0 }, collisions: true, bounce: 0.4, settle: 1, ...over } }, ...stack] } as never],
});
const at = (s: SceneV1, t: number) => ({ ...sampleScene(s, t), at: t });
const points = (s: SceneV1, t: number, engine = createEngine(builtins)) => engine.evaluateDocument(at(s, t)).geometry.shapes.map((q) => q.subpaths[0]!.start);
const apart = (a: readonly (readonly number[])[], b: readonly (readonly number[])[]) => Math.max(...a.map((p, i) => Math.hypot(p[0]! - b[i]![0]!, p[1]! - b[i]![1]!)));

describe('Bake', () => {
  it('plays what was simulated, at any time and in any order', async () => {
    const live = scene(), bake = await bakeSimulation(createEngine(builtins), live, 'fall', { seconds: 3 });
    const baked: SceneV1 = { ...live, bakes: { fall: bake } };
    expect(validateScene(baked).errors).toEqual([]);
    const a = createEngine(builtins), b = createEngine(builtins);
    for (const t of [2.5, 0, 0.5, 1.2, 0.1, 3]) expect(apart(points(live, t, a), points(baked, t, b))).toBeLessThan(0.1);
    // Past its end everything stays.
    expect(apart(points(baked, 3, b), points(baked, 40, b))).toBe(0);
    expect(bake.data.length).toBeLessThan(24 * 180 * 3 * 2);
  });

  it('notices what changes the fall, not a colour', async () => {
    const live = scene(), engine = createEngine(builtins), check = await bakeCheck(engine, live, 'fall', 2);
    const painted = structuredClone(live) as any;
    painted.objects[0].params.fillColor = '#ff0000';
    expect(await bakeCheck(engine, painted, 'fall', 2)).toBe(check);
    expect(await bakeCheck(engine, scene({ bounce: 0.9 }), 'fall', 2)).not.toBe(check);
    const wider = structuredClone(live) as any;
    wider.objects[0].params.width = 26;
    expect(await bakeCheck(engine, wider, 'fall', 2)).not.toBe(check);
  });

  it('works in a Field, in a group with Physics and inside a composition', async () => {
    const field = scene(), box = field.objects[0]!;
    box.stack = [box.stack[0]!, { id: 'field', type: 'field', params: { shape: 'linear' }, children: [{ id: 'fall', type: 'gravity', params: { time: { $expr: 'scene.time', fallback: 0 }, collisions: true } }] }];
    const group = scene();
    group.objects = [{ kind: 'group', id: 'g', name: 'G', children: [{ ...scene().objects[0]!, stack: [scene().objects[0]!.stack[0]!] }], stack: [{ id: 'fall', type: 'physics', params: { time: { $expr: 'scene.time', fallback: 0 }, acceleration: [30, 400], settle: 0 } }] } as never];
    group.physicsBounds = true;
    for (const live of [field, group]) {
      const bake = await bakeSimulation(createEngine(builtins), live, 'fall', { seconds: 1.5 }), baked: SceneV1 = { ...live, bakes: { fall: bake } };
      for (const t of [1.4, 0.6]) {
        expect(apart(points(live, t), points(live, 0))).toBeGreaterThan(10);
        expect(apart(points(live, t), points(baked, t))).toBeLessThan(0.1);
      }
      const inside = (s: SceneV1): SceneV1 => ({ version: 1, document: s.document, objects: [{ kind: 'group', id: 'comp', name: 'C', children: [], stack: [], composition: { scene: s, params: { time: { $expr: 'scene.time', fallback: 0 } } } } as never] });
      expect(apart(points(baked, 1), points(inside(baked), 1))).toBeLessThan(0.1);
    }
  }, 30000);

  it('keeps the hits for Event › Impact', async () => {
    const live = scene({}, [{ id: 'hit', type: 'event', params: { trigger: 'impact', threshold: 60, decay: 0.5 }, children: [{ id: 'red', type: 'color', params: { mode: 'solid', color: '#ff0000' } }] }]);
    const bake = await bakeSimulation(createEngine(builtins), live, 'fall', { seconds: 2 }), baked: SceneV1 = { ...live, bakes: { fall: bake } };
    expect(bake.hits!.length).toBeGreaterThan(0);
    const red = (s: SceneV1, t: number) => createEngine(builtins).evaluateDocument(at(s, t)).geometry.shapes.map((q) => q.style.fill);
    // (At 1.485 s the row at the bottom has hit and the one at the top hasn't.)
    expect(new Set(red(live, 1.485)).size).toBeGreaterThan(1);
    for (const t of [1, 1.485, 1.7]) expect(red(baked, t)).toEqual(red(live, t));
  });

  it('may live in a file beside the project', async () => {
    const live = scene(), bake = await bakeSimulation(createEngine(builtins), live, 'fall', { seconds: 1 }), baked: SceneV1 = { ...live, bakes: { fall: { ...bake, href: 'fall.bake.json' } } };
    const { scene: light, files } = detachBakes(baked);
    expect(light.bakes!.fall).toEqual({ href: 'fall.bake.json', check: bake.check });
    expect(validateScene(light).errors).toEqual([]);
    expect(missingSources(light)).toEqual(['fall.bake.json']);
    // (Without its file it simulates, as before.)
    expect(apart(points(light, 0.5), points(live, 0.5))).toBe(0);
    expect(attachSources(light, files)).toEqual(baked);
  });

  it('says when it cannot be baked', async () => {
    const soft = scene();
    soft.objects[0]!.stack.splice(1, 0, { id: 'soft', type: 'softbody', params: {} });
    await expect(bakeSimulation(createEngine(builtins), soft, 'fall', { seconds: 0.2 })).rejects.toThrow(BakeError);
    await expect(bakeSimulation(createEngine(builtins), scene(), 'nobody', { seconds: 0.2 })).rejects.toThrow(BakeError);
  });
});
