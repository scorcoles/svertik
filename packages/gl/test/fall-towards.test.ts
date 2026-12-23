import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, type SceneV1 } from '@svertik/engine';
import { solidBatchOf } from '../../engine/src/solidshape';
import { fromSolid } from '../../engine/src/solidfield';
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

  it('is as far from each copy of the object as that one is large, seen larger too', () => {
    const core = ball('core', 60, { stack: [{ id: 'line', type: 'clone3d', params: { mode: 'line', count: 3, offsetX: 5, offsetY: 0, offsetZ: 0 } }, { id: 'grow', type: 'step', params: {}, children: [{ id: 'by', type: 'transform', params: { scale: 2 } }] }] });
    for (const scale of [1, 1.5]) {
      const s = scene([core, ball('ball', 10, { stack: [{ id: 'grid', type: 'clone3d', params: { mode: 'grid', columns: 4, rows: 4, layers: 4 } }, { id: 'seen', type: 'rotate3d', params: { rotateX: 0, scale } }, pull()] })]);
      const fall = fallOf(s, 0.5)!, walls = fall.solids!.walls, out = new Float64Array(3);
      expect(walls).toHaveLength(3);
      const sizes = walls.map((wall) => {
        // From its middle, all the way out: its radius.
        const { field, into } = wall, mid = [0, 1, 2].map((k) => field.origin[k]! + (field.cell * (field.size[k]! - 1)) / 2 - into[k * 4 + 3]!), size = wall.scale ** 2;
        const at = [0, 1, 2].map((k) => size * (into[k]! * mid[0]! + into[4 + k]! * mid[1]! + into[8 + k]! * mid[2]!));
        return -fromSolid(wall, at[0]!, at[1]!, at[2]!, out) * fall.world.unit * scale;
      });
      // (Step: two, three and four times as large.)
      sizes.forEach((size, i) => expect(size / sizes[0]!).toBeCloseTo((i + 2) / 2, 1));
      expect(sizes[0]!).toBeGreaterThan(105);
      expect(sizes[0]!).toBeLessThan(125);
    }
  });

  it('stays on the GPU after a Step and before a Transform 3D, in a layer with a 3D camera too', () => {
    const grow = { id: 'grow', type: 'step', params: {}, children: [{ id: 'by', type: 'transform', params: { scale: 1.02 } }] }, turn = { id: 'turn', type: 'rotate3d', params: { rotateX: 0, rotateY: 40 } };
    const camera = { kind: 'camera', id: 'cam', name: 'cam', stack: [], transform: { x: 0, y: 0, rotateX: -20, rotateY: 30, perspective: 3 } };
    const s = balls([grow, pull(), turn]);
    expect(fallOf(s, 0.5)?.solids?.walls).toHaveLength(1);
    expect(fallOf({ ...s, objects: [camera, ...s.objects] } as unknown as SceneV1, 0.5)?.solids?.walls).toHaveLength(1);
  });

  it('several solids fall in one world and are turned together by a Transform 3D after it', () => {
    const kinds = ['icosahedron', 'octahedron', 'cube'].map((solid, i) => ({ kind: 'shape', id: solid, name: solid, shape: 'platonic', visible: false, params: { solid, radius: 10 + i * 4, fill: true }, stack: [] }));
    const mixed = { kind: 'instance', id: 'ball', name: 'ball', of: '', random: { targets: kinds.map((k) => k.id), seed: 2 }, stack: [{ id: 'grid', type: 'clone3d', params: { mode: 'grid', columns: 4, rows: 4, layers: 4 } }, pull(), { id: 'turn', type: 'rotate3d', params: { rotateX: 0, rotateY: 40 } }] };
    const falls = at(engineOf(), scene([ball('core', 60), mixed, ...kinds]), 0.5).shapes.map((one) => solidBatchOf(one)?.copies?.fall).filter(Boolean);
    expect(falls).toHaveLength(3);
    expect(new Set(falls.map((fall) => fall!.world)).size).toBe(1);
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

describe('solids by their real surface', () => {
  let was: boolean;
  beforeEach(() => { was = tuning.compute; tuning.compute = true; });
  afterEach(() => { tuning.compute = was; });
  const ring = (more = {}, params = {}) => ({ kind: 'shape', id: 'core', name: 'core', shape: 'torus', params: { radius: 200, tube: 30, segments: 32, rotateX: 0, rotateY: 0, fill: true, ...params }, stack: [], ...more });
  const sticks = (core: unknown, params = {}, shape = 'prism', own: object = { radius: 10, sides: 6, height: 120 }) => scene([core, { kind: 'shape', id: 'ball', name: 'ball', shape, params: { ...own, rotateX: 0, rotateY: 0, fill: true }, stack: [{ id: 'c', type: 'clone3d', params: { mode: 'sphere', count: 12, radius: 3, rotateX: 0, rotateY: 0 } }, pull(params)] }]);
  const away = (fall: NonNullable<ReturnType<typeof fallOf>>, p: number[]) => { const u = fall.world.unit; return fromSolid(fall.solids!.walls[0]!, p[0]! / u, p[1]! / u, p[2]! / u, new Float64Array(3)) * u; };

  it("a ring pulls to its tube, not to its middle", () => {
    const fall = fallOf(sticks(ring()), 0.5)!;
    expect(fall.solids!.pull).toBe(1);
    // (Its hole is empty: the middle is as far from the tube as the hole is wide.)
    const { size, origin, cell, data } = fall.solids!.walls[0]!.field;
    expect(size[0] * size[1] * size[2]).toBe(data.length);
    expect(data.reduce((a, b) => Math.min(a, b))).toBeLessThan(-20);
    expect(origin[0]).toBeLessThan(-200); expect(cell).toBeLessThan(20);
    expect(away(fall, [0, 0, 0])).toBeGreaterThan(130);
  });
  it('stands in the way of a plain fall when it is among its Solids, and flat drawings do not', () => {
    const fall = fallOf(sticks(ring(), { towards: '', solids: ['core'] }), 0.5)!;
    expect(fall.core).toBeUndefined();
    expect(fall.solids).toMatchObject({ pull: 0 });
    expect(fall.world.room).not.toBeNull();
    expect(fallOf(sticks({ kind: 'shape', id: 'core', name: 'core', shape: 'ellipse', params: { width: 90, height: 90, fill: true }, stack: [] }, { solids: ['core'] }), 0.5)!.solids).toBeUndefined();
  });
  it('tells the shader how fast each place of it goes, once more when it stops, and works its field out once', () => {
    const s = sticks(ring({ transform: { x: { $expr: '100 * min(scene.time, 1)', fallback: 0 }, y: 0, scale: 1, rotation: 0 } })), engine = engineOf(), painter = createPainter();
    const frame = (t: number) => { const geo = at(engine, s, t); painter.update(geo, 1); const fall = painter.falls[0]!; stepFall(fall, () => {}); return fall; };
    const speed = (fall: ReturnType<typeof frame>) => Math.hypot(...[27, 31, 35].map((k) => fall.surfaces!.buffer.value.array[k])) * fall.world.unit;
    frame(0.5);
    const going = frame(0.6), node = going.surfaces!.node, field = going.surfaces!.fields[0];
    expect(speed(going)).toBeCloseTo(100, 0);
    expect(going.uniforms.tug!.value).toBeGreaterThan(0); expect(going.uniforms.towards!.value).toBe(0);
    frame(1); frame(1.1); const still = frame(1.2);
    expect(speed(still)).toBe(0);
    expect(still.surfaces!.node).toBe(node); expect(still.surfaces!.fields[0]).toBe(field);
  });
  it('sticks collide as sticks, balls as balls', () => {
    const balls = (shape: string, own: object) => fallOf(sticks(ring(), {}, shape, own), 0.5)!, across = (f: ReturnType<typeof balls>) => Math.max(...[3, 7, 11].map((i) => f.world.kinds[0]!.spheres[i] ?? 0)) * f.world.unit;
    const prism = balls('prism', { radius: 10, sides: 6, height: 120 }), column = balls('cylinder3d', { radius: 10, height: 120, segments: 24 }), sphere = balls('sphere', { radius: 20, segments: 24 });
    for (const stick of [prism, column]) { expect(stick.world.kinds[0]!.spheres.length / 4).toBeGreaterThan(4); expect(across(stick)).toBeLessThan(11); }
    expect(sphere.world.kinds[0]!.spheres).toHaveLength(4);
  });
});
