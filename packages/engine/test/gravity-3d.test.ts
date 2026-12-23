import { describe, expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, type SceneV1 } from '../src';

const cubes = (jitter = 0, spacing = 1.4, gravity: unknown = 2): SceneV1 => ({
  version: 1, document: { width: 800, height: 600 }, physicsBounds: true,
  animation: { duration: 4, infinite: true, loop: false, fps: 30, tracks: [] },
  objects: [{ kind: 'shape', id: 'cube', name: 'Cube', shape: 'cube', params: { size: 60, fill: true, fillColor: '#ffffff' }, stack: [
    { id: 'grid', type: 'clone3d', params: { mode: 'grid', columns: 3, rows: 2, layers: 1, rotateJitter: jitter, spacing: [spacing, spacing, spacing] } },
    { id: 'fall', type: 'gravity', params: { gravity, collisions: true, bounce: 0.2, friction: 0.6, settle: 0.5 } },
  ] }],
}) as unknown as SceneV1;

/** Each copy's centre on the page (by its faces' corners), in copy order. */
function centresAt(engine: ReturnType<typeof createEngine>, scene: SceneV1, t: number): number[][] {
  const by = new Map<number, number[][]>();
  for (const s of engine.evaluateDocument({ ...sampleScene(scene, t), at: t } as SceneV1).geometry.shapes)
    for (const sp of s.subpaths) for (const q of [sp.start, ...sp.segs.map((g) => g.p)]) { const k = s.clone ?? -1; (by.get(k) ?? by.set(k, []).get(k)!).push([...q]); }
  return [...by].sort((a, b) => a[0] - b[0]).map(([, ps]) => [ps.reduce((a, q) => a + q[0]!, 0) / ps.length, ps.reduce((a, q) => a + q[1]!, 0) / ps.length]);
}
/** Played frame by frame from 0 to `until`: the copies' centres then. */
function play(scene: SceneV1, until: number) {
  const engine = createEngine(builtins);
  let at: number[][] = [];
  for (let f = 0; f <= until * 30; f++) at = centresAt(engine, scene, f / 30);
  return { engine, at };
}

describe('Gravity on solids (3D)', () => {
  it('drops a Clone 3D\'s copies in depth and leaves them resting on the floor', () => {
    const start = play(cubes(), 0).at, end = play(cubes(), 3).at;
    expect(start.length).toBe(6);
    for (let k = 0; k < 6; k++) expect(end[k]![1]!).toBeGreaterThan(start[k]![1]! + 20);
    // At rest: they no longer move.
    const later = play(cubes(), 3.5).at;
    later.forEach((c, k) => expect(Math.hypot(c[0]! - end[k]![0]!, c[1]! - end[k]![1]!)).toBeLessThan(1));
  });

  it('tumbles them when Rotation jitter puts them out of line, the same each time', () => {
    const a = play(cubes(10), 3).at, b = play(cubes(10), 3).at;
    expect(a).toEqual(b);
    // Out of line, they don't land as the copies in line do.
    const straight = play(cubes(), 3).at;
    expect(Math.max(...a.map((c, k) => Math.hypot(c[0]! - straight[k]![0]!, c[1]! - straight[k]![1]!)))).toBeGreaterThan(5);
  });

  it('goes back to the state it had when the scene is sought backwards', () => {
    const { engine, at: forward } = play(cubes(10), 2);
    for (let f = 61; f <= 90; f++) engine.evaluateDocument({ ...sampleScene(cubes(10), f / 30), at: f / 30 } as SceneV1);
    const back = centresAt(engine, cubes(10), 2);
    back.forEach((c, k) => { expect(c[0]).toBeCloseTo(forward[k]![0]!, 2); expect(c[1]).toBeCloseTo(forward[k]![1]!, 2); });
  });

  it('leaves copies drawn into each other where they are until they fall, instead of throwing them apart', () => {
    const scene = cubes(15, 1, { $expr: '2 * step(1, scene.time)', fallback: 2 });
    const engine = createEngine(builtins);
    let prev = centresAt(engine, scene, 0), most = 0;
    for (let f = 1; f < 30; f++) {
      const now = centresAt(engine, scene, f / 30);
      now.forEach((c, k) => { most = Math.max(most, Math.hypot(c[0]! - prev[k]![0]!, c[1]! - prev[k]![1]!)); });
      prev = now;
    }
    expect(most).toBeLessThan(2);
  });

  it('keeps the floor in the picture however far round the view has turned', () => {
    for (const rotateY of [0, 80, 160, 260]) {
      const scene = cubes(10) as unknown as { objects: { params: object }[] };
      Object.assign(scene.objects[0]!.params, { rotateX: -16, rotateY });
      for (const [, y] of play(scene as unknown as SceneV1, 2).at) expect(y).toBeLessThan(300);
    }
  });

  it('piles a flat Clone 3D up in its plane: no copy over another', () => {
    const scene = cubes() as unknown as { objects: { shape: string; params: object; stack: { params: object }[] }[] }, one = scene.objects[0]!;
    one.shape = 'ellipse'; one.params = { width: 60, height: 60, fill: true, fillColor: '#ffffff' };
    one.stack[0]!.params = { mode: 'grid', columns: 4, rows: 4, flat: true, spacing: [1.2, 1.2, 1.2], rotateJitter: 10 };
    const { at } = play(scene as unknown as SceneV1, 3);
    expect(at).toHaveLength(16);
    at.forEach((a, i) => { expect(a[1]!).toBeLessThan(300); at.slice(i + 1).forEach((b) => expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!)).toBeGreaterThan(54)); });
  });

  it('drops copies of different sizes, each onto the floor as large as it is', () => {
    const scene = cubes(0, 2.5) as unknown as { objects: { params: object; stack: { params: object }[] }[] };
    Object.assign(scene.objects[0]!.stack[0]!.params, { rows: 1, columns: 5, scaleMin: 0.4, scaleMax: 1.6, seed: 5 });
    // (Seen straight on and from very far: as tall on the page as they are.)
    Object.assign(scene.objects[0]!.params, { rotateX: 0, rotateY: 0, perspective: 1000 });
    const engine = createEngine(builtins);
    const at = (t: number) => {
      const by = new Map<number, number[]>();
      for (const s of engine.evaluateDocument({ ...sampleScene(scene as unknown as SceneV1, t), at: t } as SceneV1).geometry.shapes) for (const sp of s.subpaths) by.set(s.clone!, [...(by.get(s.clone!) ?? []), sp.start[1], ...sp.segs.map((g) => g.p[1])]);
      return [...by].sort((a, b) => a[0] - b[0]).map(([, ys]) => ({ low: Math.max(...ys), tall: Math.max(...ys) - Math.min(...ys) }));
    };
    const start = at(0); let end = start;
    for (let f = 1; f <= 90; f++) end = at(f / 30);
    expect(new Set(start.map(({ tall }) => tall.toFixed(1))).size).toBe(5);
    end.forEach(({ low, tall }, i) => { expect(Math.abs(tall - start[i]!.tall)).toBeLessThan(1); expect(low).toBeGreaterThan(start[i]!.low + 20); });
    // (All standing on one floor.)
    expect(Math.max(...end.map((c) => c.low)) - Math.min(...end.map((c) => c.low))).toBeLessThan(1.5);
  });

  it('weighs copies by their size: a large one hardly feels the small one it falls on', () => {
    // A line of two, the second under the first and half as large: how far aside each is sent.
    const pushed = (scaleStep: number) => {
      const scene = { version: 1, document: { width: 800, height: 600 }, animation: { duration: 4, infinite: true, tracks: [] }, objects: [{ kind: 'shape', id: 's', name: 's', shape: 'ellipse', params: { width: 80, height: 80, fill: true }, stack: [
        { id: 'c', type: 'clone3d', params: { mode: 'line', count: 2, flat: true, lineDirection: 'forward', offsetX: 0.2, offsetY: 1.3, scaleStep } },
        { id: 'g', type: 'gravity', params: { collisions: true, bounce: 0, friction: 0 } } ] }] } as unknown as SceneV1;
      const a = play(scene, 0).at, b = play(scene, 2).at;
      return [0, 1].map((k) => Math.abs(b[k]![0]! - a[k]![0]!));
    };
    const [large, small] = pushed(0.5) as [number, number];
    expect(small).toBeGreaterThan(5);
    // (With no friction what one takes the other gives: four times the area, a quarter of the way.)
    expect(small / large).toBeCloseTo(4, 1);
  });
});
