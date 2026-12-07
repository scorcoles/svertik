import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, createExpressionMemory, evaluateExpression, renameVariable, type ExpressionContext, type SceneV1 } from '../src';

const ctx = (time = 0, extra: Partial<ExpressionContext> = {}): ExpressionContext => ({ time, frame: 0, fps: 30, duration: 1, progress: 0, seedGenerator: 1, custom: {}, ...extra });
const ev = (e: string, c = ctx()) => evaluateExpression(e, c);

describe('expression functions', () => {
  it('map, mod, step, smoothstep and the easings', () => {
    expect(ev('map(5, 0, 10, 100, 200)')).toBe(150);
    expect(ev('map(20, 0, 10, 0, 1)')).toBe(2);
    expect(ev('mod(-1, 3)')).toBe(2);
    expect(ev('mod(7, 3)')).toBe(1);
    expect(ev('step(0.5, 0.4)')).toBe(0);
    expect(ev('step(0.5, 0.5)')).toBe(1);
    expect(ev('smoothstep(0, 1, 0.5)')).toBe(0.5);
    expect(ev('smoothstep(0, 1, 2)')).toBe(1);
    expect(ev('easeIn(0.5)')).toBe(0.125);
    expect(ev('easeOut(0.5)')).toBe(0.875);
    expect(ev('easeInOut(0.25)')).toBeCloseTo(0.0625);
    expect(ev('easeInOut(2)')).toBe(1);
  });

  it('pick chooses by index, wrapping both ways', () => {
    expect(ev('pick(0, 10, 20, 40)')).toBe(10);
    expect(ev('pick(4, 10, 20, 40)')).toBe(20);
    expect(ev('pick(-1, 10, 20, 40)')).toBe(40);
  });

  it('noise is smooth, reproducible, within −1…1 and follows the document seed', () => {
    const a = ev('noise(1.3)');
    expect(ev('noise(1.3)')).toBe(a);
    expect(Math.abs(ev('noise(1.31)') - a)).toBeLessThan(0.05);
    expect(ev('noise(1.3)', ctx(0, { seedGenerator: 2 }))).not.toBe(a);
    expect(ev('noise(1.3, 5)')).not.toBe(a);
    for (let x = 0; x < 20; x += 0.37) expect(Math.abs(ev(`noise(${x})`))).toBeLessThanOrEqual(1);
  });

  it('smooth follows its target over frames and is the target without memory', () => {
    expect(ev('smooth(100, 0.3)')).toBe(100);
    const memory = createExpressionMemory();
    const at = (t: number, x: number) => evaluateExpression('smooth(scene.custom.x, 0.3)', ctx(t, { memory, custom: { x } }));
    expect(at(0, 0)).toBe(0);
    const first = at(1 / 30, 100);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(100);
    // The same frame again: no second step.
    expect(at(1 / 30, 100)).toBe(first);
    let v = first;
    for (let f = 2; f <= 9; f++) v = at(f / 30, 100);
    // About 95% of the jump after 0.3 s.
    expect(v).toBeGreaterThan(93);
    expect(v).toBeLessThan(97);
    // Going back in time starts again from the target.
    expect(at(0, 40)).toBe(40);
  });

  it('spring overshoots with bounce and settles on the target', () => {
    const memory = createExpressionMemory();
    const at = (t: number, x: number) => evaluateExpression('spring(scene.custom.x, 0.5, 0.6)', ctx(t, { memory, custom: { x } }));
    at(0, 0);
    let peak = 0;
    let v = 0;
    for (let f = 1; f <= 90; f++) {
      v = at(f / 30, 100);
      peak = Math.max(peak, v);
    }
    expect(peak).toBeGreaterThan(100);
    expect(v).toBeCloseTo(100, 0);
  });

  it('an engine smooths a parameter frame by frame', () => {
    const scene = (t: number, x: number): SceneV1 => ({
      version: 1, at: t,
      objects: [{ kind: 'shape', id: 'r', name: 'r', shape: 'rectangle', params: { width: { $expr: 'smooth(scene.custom.w, 0.3)', fallback: 10 }, height: 10 }, stack: [] }],
      custom: { w: x },
    } as SceneV1);
    const engine = createEngine(builtins);
    const width = (t: number, x: number) => engine.evaluateDocument(scene(t, x)).nodes.get('r')!.box.width;
    expect(width(0, 10)).toBeCloseTo(10);
    const w = width(1 / 30, 200);
    expect(w).toBeGreaterThan(10);
    expect(w).toBeLessThan(200);
  });

  it('inside an Each every element follows on its own: a trail of copies, each with its own lag', () => {
    const scene = (t: number, x: number): SceneV1 => ({
      version: 1, at: t, custom: { goal: x },
      objects: [{ kind: 'shape', id: 'dot', name: 'dot', shape: 'ellipse', params: { width: 10, height: 10 }, stack: [
        { id: 'row', type: 'clone', params: { mode: 'linear', count: 3, offset: [0, 2] } },
        { id: 'each', type: 'each', params: {}, children: [{ id: 'move', type: 'transform', params: { x: { $expr: 'smooth(scene.custom.goal, 0.1 + element.index * 0.4)', fallback: 0 } } }] },
      ] }],
    } as unknown as SceneV1);
    const engine = createEngine(builtins);
    const xs = (t: number, x: number) => engine.evaluateDocument(scene(t, x)).geometry.shapes.map((shape) => bounds({ viewBox: [0, 0, 0, 0], shapes: [shape] }).x);
    const start = xs(0, 0);
    let now = start;
    for (let f = 1; f <= 6; f++) now = xs(f / 30, 100);
    const moved = now.map((x, i) => x - start[i]!);
    // All on their way, the first (the shortest lag) furthest; none there yet, none still.
    expect(moved[0]!).toBeGreaterThan(moved[1]!);
    expect(moved[1]!).toBeGreaterThan(moved[2]!);
    expect(moved[2]!).toBeGreaterThan(1);
    expect(moved[0]!).toBeLessThan(100);
    // The same frame asked again: nobody steps twice.
    expect(xs(6 / 30, 100)).toEqual(now);
  });

  it('$name is short for scene.custom.name', () => {
    const c = ctx(0, { custom: { orbit: 620, pace: 0.5 } });
    expect(evaluateExpression('$orbit * $pace', c)).toBe(310);
    expect(evaluateExpression('$orbit * $pace', c)).toBe(evaluateExpression('scene.custom.orbit * scene.custom.pace', c));
    expect(evaluateExpression('lerp(0, $orbit, 50%) - $pace', c)).toBe(309.5);
    // A name that isn't there fails as the long form does; `$` alone is not a name.
    expect(() => evaluateExpression('$missing', c)).toThrow();
    expect(() => evaluateExpression('$ + 1', c)).toThrow();
    expect(() => evaluateExpression('$1', c)).toThrow();
  });

  it('renaming a document variable rewrites what reads it, in the form it was written', () => {
    const scene = {
      version: 1, custom: { orbit: 10, orbital: 3, twice: { $expr: '$orbit * 2 + $orbital', fallback: 0 } },
      objects: [{ kind: 'shape', id: 'a', name: 'A', shape: 'text', params: { text: 'r {{$orbit}} {{ scene.custom.orbit }}', size: { $expr: 'scene . custom . orbit + $orbit', fallback: 1 } }, stack: [] }],
    } as unknown as SceneV1;
    expect(renameVariable(scene, 'orbit', 'ring')).toBe(5);
    expect((scene.custom!.twice as { $expr: string }).$expr).toBe('$ring * 2 + $orbital');
    const params = (scene.objects[0] as unknown as { params: { text: string; size: { $expr: string } } }).params;
    expect(params.text).toBe('r {{$ring}} {{ scene.custom.ring }}');
    expect(params.size.$expr).toBe('scene.custom.ring + $ring');
  });

  it('$name works between document variables, in parameters and in texts', () => {
    const scene = {
      version: 1, custom: { b: { $expr: '$a * 3', fallback: 0 }, a: 2 },
      objects: [
        { kind: 'shape', id: 't', name: 'T', shape: 'text', params: { text: '{{$b}}', size: 20 }, stack: [] },
        { kind: 'shape', id: 'r', name: 'R', shape: 'rectangle', params: { width: { $expr: '$b * 10', fallback: 1 }, height: 10 }, stack: [] },
      ],
    } as unknown as SceneV1;
    const engine = createEngine(builtins);
    const plain = JSON.parse(JSON.stringify(scene).replaceAll('$a', 'scene.custom.a').replaceAll('$b', 'scene.custom.b')) as SceneV1;
    expect(engine.toSVG(scene)).toBe(engine.toSVG(plain));
    expect(engine.toSVG(scene)).not.toBe(engine.toSVG({ ...scene, custom: { ...scene.custom, a: 5 } }));
  });

  it('scene.mouse.moving: from the pointer speed, 0 outside the document', () => {
    const mouse = (inside: number, velX: number) => ({ ...ctx(0), mouse: { inside, velX, velY: 0 } }) as unknown as ExpressionContext;
    expect(evaluateExpression('scene.mouse.moving', mouse(1, 100))).toBeCloseTo(0.5);
    expect(evaluateExpression('scene.mouse.moving', mouse(1, 900))).toBe(1);
    expect(evaluateExpression('scene.mouse.moving', mouse(1, 0))).toBe(0);
    expect(evaluateExpression('scene.mouse.moving', mouse(0, 900))).toBe(0);
    expect(evaluateExpression('scene.mouse.moving', ctx(0))).toBe(0);
  });
});
