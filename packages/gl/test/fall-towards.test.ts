import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, type SceneV1 } from '@svertik/engine';
import { solidBatchOf } from '../../engine/src/solidshape';
import { eachBatchOf } from '../src/each';
import { stepFall } from '../src/fall';
import { glModifiers } from '../src/modifiers';
import { createPainter } from '../src/painter';
import { tuning } from '../src/tuning';

const pull = (params = {}) => ({ id: 'pull', type: 'gravity', params: { towards: 'core', collisions: true, ...params } });
const moving = { x: { $expr: '100 * scene.time', fallback: 0 }, y: 50, z: 40, scale: 1, rotation: 0 };
const scene = (objects: unknown[]): SceneV1 => ({ version: 1, document: { width: 800, height: 600 }, animation: { duration: 10, infinite: true, loop: false, fps: 30, tracks: [] }, objects } as unknown as SceneV1);
const at = (engine: ReturnType<typeof createEngine>, s: SceneV1, t: number) => engine.evaluateDocument({ ...sampleScene(s, t), at: t } as SceneV1).geometry;
const engineOf = () => createEngine(glModifiers(builtins), { locals: true });
const ball = (id: string, radius: number, more = {}) => ({ kind: 'shape', id, name: id, shape: 'sphere', params: { radius, segments: 24, fill: true }, stack: [], ...more });
const balls = (stack: unknown[]) => scene([ball('core', 60, { transform: moving }), ball('ball', 10, { stack: [{ id: 'grid', type: 'clone3d', params: { mode: 'grid', columns: 4, rows: 4, layers: 4, rotateX: 30 } }, ...stack] })]);
const fallOf = (s: SceneV1, t: number, engine = engineOf()) => at(engine, s, t).shapes.filter((one) => one.node === 'ball').map((one) => solidBatchOf(one)?.copies?.fall).find(Boolean);

describe('Gravity towards an object', () => {
  let was: boolean;
  beforeEach(() => { was = tuning.compute; tuning.compute = true; });
  afterEach(() => { tuning.compute = was; });

  it("tells the renderer where the object is now, in the solids' own space, and leaves the floor out", () => {
    const engine = engineOf(), s = balls([pull()]), first = fallOf(s, 0.5, engine)!, then = fallOf(s, 1, engine)!;
    expect(first.world.room).toBeNull();
    expect(then.world).toBe(first.world);
    expect(then.core!.radius * then.world.unit).toBeCloseTo(60, 0);
    // (Half a second at 100 px a second, whichever way the solid is turned.)
    expect(Math.hypot(...then.core!.at.map((v, i) => v - first.core!.at[i]!)) * then.world.unit).toBeCloseTo(50, 3);
    // As far from the middle as it is in the document: x 100, y 50 and 40 px nearer.
    expect(Math.hypot(...then.core!.at) * then.world.unit).toBeCloseTo(Math.hypot(100, 50, 40), 0);
  });

  it('stays on the GPU with a finish after it as with it before', () => {
    const finish = { id: 'metal', type: 'material', params: { glass: 0, metalness: 1 } };
    expect(fallOf(balls([finish, pull()]), 0.5)?.core).toBeDefined();
    expect(fallOf(balls([pull(), finish]), 0.5)?.core).toBeDefined();
  });

  it('floats still when the object is missing', () => {
    const fall = fallOf(balls([pull({ towards: 'nobody' })]), 0.5)!;
    expect(fall.core).toBeUndefined();
    expect(fall.gravity).toBe(0);
  });

  it("pulls a Clone's flat copies to it, its outline in their way, and gives the painter how fast it goes", () => {
    const shape = (id: string, width: number, more = {}) => ({ kind: 'shape', id, name: id, shape: 'ellipse', params: { width, height: width, fill: true }, stack: [], ...more });
    const s = scene([shape('core', 80, { transform: { ...moving, z: 0 } }), shape('dot', 10, { stack: [{ id: 'grid', type: 'clone', params: { mode: 'grid', columns: 8, rows: 8 } }, pull()] })]);
    const engine = engineOf(), painter = createPainter();
    for (const t of [0.5, 0.6]) {
      const geo = at(engine, s, t), fall = geo.shapes.map((one) => eachBatchOf(one)?.flock?.fall).find(Boolean)!;
      expect(fall.core!.at[0] * fall.world.unit).toBeCloseTo(100 * t, 1);
      expect(fall.walls!.length).toBeGreaterThan(0);
      expect(fall.world.planes).toHaveLength(0);
      painter.update({ viewBox: [0, 0, 800, 600], shapes: geo.shapes }, 1);
    }
    const u = (painter.flocks[0] as unknown as { falling: { uniforms: Record<string, { value: any }> } }).falling.uniforms;
    expect(u.towards!.value).toBeGreaterThan(0);
    // (Over the whole steps the frame takes: 6 of a sixtieth for a tenth of a second.)
    expect(u.coreGoing!.value.x).toBeGreaterThan(0);
  });
});

describe('a fall started again far from its start', () => {
  const s = balls([pull({ towards: '' })]);
  const wider = JSON.parse(JSON.stringify(s)) as typeof s;
  ((wider.objects[1] as any).stack[0].params).spacing = [2, 2, 2];
  let was: boolean;
  beforeEach(() => { was = tuning.compute; tuning.compute = true; });
  afterEach(() => { tuning.compute = was; tuning.patient = false; });
  const run = (painter: ReturnType<typeof createPainter>, geo: ReturnType<typeof at>) => { tuning.behind = false; painter.update(geo, 1); const steps = painter.falls[0]!.steps; stepFall(painter.falls[0]!, () => {}); return steps; };

  it('keeps its passes when only the places change', () => {
    const engine = engineOf(), painter = createPainter();
    run(painter, at(engine, s, 1));
    const fall = painter.falls[0]!;
    expect(run(painter, at(engine, wider, 1))).toBe(60);
    expect(painter.falls[0]).toBe(fall);
  });

  it('catches up over several frames where more are asked for, and no slower than it plays', () => {
    const engine = engineOf(), painter = createPainter(), other = { ...s, notes: 'another' } as SceneV1, geo = at(engine, other, 9);
    tuning.patient = true;
    const taken: number[] = [];
    do taken.push(run(painter, geo)); while (tuning.behind && taken.length < 50);
    expect(taken.reduce((a, b) => a + b, 0)).toBe(540);
    expect(taken).toEqual([250, 250, 40]);
    expect(run(painter, at(engine, other, 9 + 1 / 60))).toBe(1);
    tuning.patient = false;
    expect(run(painter, at(engine, other, 1))).toBe(60);
  });
});
