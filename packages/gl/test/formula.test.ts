import { describe, expect, it } from 'vitest';
import { evaluateExpression, type ElementValues, type ExpressionContext } from '@svertik/engine';
import { float } from 'three/tsl';
import { createFormulas, evaluateFormula, formulaNode, type Formula, type Formulas } from '../src/formula';

const floatNode = () => float(1);

const context: ExpressionContext = {
  time: 3.7, frame: 111, fps: 30, duration: 10, progress: 0.37, seedGenerator: 5,
  custom: { rays: 70, radius: 430.5, comb: 25, near: 0.4, hx: 120, hy: -60, part: 14, reach: 0.6, speed: 0.15 },
};

const elements = (count: number): ElementValues[] => Array.from({ length: count }, (_, index) => ({
  index, count, row: Math.floor(index / 7), column: index % 7, u: (index % 7) / 6, v: Math.floor(index / 7) / 9,
  distance: Math.abs(index - count / 2) / (count / 2), random: (index * 0.6180339887) % 1, span: 1, x: (index % 7) * 40, y: Math.floor(index / 7) * 40, alive: 0, age: 0, species: 0, state: 0, ring: 0, speed: 0, pressure: 0, time: 0,
}));

/** The compiled formula for every element, as the shader computes it. */
function onGPU(formulas: Formulas, formula: Formula, all: ElementValues[], ctx = context): number[] {
  const columns = formulas.columnsFor(ctx, all);
  const frame = formulas.frame(ctx, columns);
  return all.map((element, row) => evaluateFormula(formula, { frame, element, column: (slot) => columns.values[row * formulas.columns + slot]! }));
}

const onCPU = (source: string, fallback: number, all: ElementValues[], ctx = context) => all.map((element) => {
  try { return evaluateExpression(source, { ...ctx, element }); } catch { return fallback; }
});

describe('formulas for the GPU', () => {
  it('splits a formula into frame values, element columns and GPU arithmetic', () => {
    const formulas = createFormulas();
    const f = formulas.add({ $expr: 'element.index * 360 / scene.custom.rays + 6 * random(0, 1, element.index * 13 + 1)', fallback: 0 })!;
    expect(f).not.toBeNull();
    // scene.custom.rays, and the formula's own "valid" flag.
    expect(formulas.slots).toBe(2);
    // random(…) reads only the element: once per element, not per frame.
    expect(formulas.columns).toBe(1);
    expect([...formulas.fields]).toEqual(['index']);
  });

  it('leaves what reads no element to the engine, whole', () => {
    const formulas = createFormulas();
    const f = formulas.add({ $expr: 'smooth(scene.time * scene.custom.speed, 0.3) + noise(scene.time)', fallback: 0 })!;
    expect(f.root.op).toBe('frame');
    expect(formulas.columns).toBe(0);
    expect(onGPU(formulas, f, elements(3))[0]).toBeCloseTo(evaluateExpression('smooth(scene.time * scene.custom.speed, 0.3) + noise(scene.time)', context), 5);
  });

  it('folds constants and keeps plain numbers', () => {
    const formulas = createFormulas();
    expect(formulas.add(12)!.root).toEqual({ op: 'const', value: 12 });
    expect(formulas.add({ $expr: '2 * pi + 50%', fallback: 0 })!.root).toEqual({ op: 'const', value: 2 * Math.PI + 0.5 });
    expect(formulas.add({ $expr: '1 / 0', fallback: 7 })!.root).toEqual({ op: 'const', value: 7 });
    expect(formulas.slots).toBe(0);
  });

  it('shares the values formulas have in common', () => {
    const formulas = createFormulas();
    formulas.add({ $expr: 'element.index * scene.custom.rays', fallback: 0 });
    formulas.add({ $expr: 'element.u + scene.custom.rays + random(0, 1, element.index)', fallback: 0 });
    formulas.add({ $expr: 'element.v * random(0, 1, element.index)', fallback: 0 });
    // One slot for scene.custom.rays and one flag per formula; one column.
    expect(formulas.slots).toBe(4);
    expect(formulas.columns).toBe(1);
  });

  it('gives the engine\'s results', () => {
    const sources = [
      'element.index * 360 / scene.custom.rays + 6 * random(0, 1, element.index * 13 + 1)',
      'scene.custom.radius / 420 * (0.55 + 0.45 * random(0, 1, element.index * 13 + 2))',
      // burst's comb: rays near the pointer's direction lean towards it.
      'scene.custom.comb * scene.custom.near * (mod(element.index * 360 / scene.custom.rays - deg(atan2(scene.custom.hy, scene.custom.hx)) + 180, 360) - 180) / 180',
      'step(scene.custom.reach, scene.custom.near) * step(abs(mod(element.index * 360 / scene.custom.rays - deg(atan2(scene.custom.hy, scene.custom.hx)) + 180, 360) - 180), scene.custom.part / 2)',
      'pick(mod(floor(element.index / 13), 5), 0, 3, 5, 7, 10) - 5',
      'pick(element.index - 20, scene.time, 2, element.u)',
      '(element.index - 30) % 7 + mod(element.index - 30, 7)',
      '(element.u - 0.5) ** 3 + (element.v + 1) ^ 2.5 + pow(element.distance - 2, 2) + (element.u + 1) ** -2',
      'smoothstep(0.2, 0.8, element.u) + smoothstep(1, 1, element.index / 30) + lerp(10, 20, element.v) + clamp(element.index, 5, 40)',
      'map(element.index, 0, element.count - 1, -90, 90) + map(element.u, 2, 2, 5, 9)',
      'easeIn(element.u) + easeOut(element.v) * 2 + easeInOut(element.distance) * 4',
      'round(element.index / 2) + round(element.index / 2 - 20) + ceil(element.u * 3) + floor(-element.v * 3)',
      'hypot(element.row - 3, element.column - 3, 1) + max(element.row, element.column, 2) - min(element.u, element.v)',
      'sin(element.index * 0.3 + scene.time) * cos(element.u * pi) + tan(element.v) + sqrt(element.index) + exp(-element.distance) + atan(element.u - 0.5)',
      '-element.index * -(scene.time + 1) / element.count',
      '100 * element.random + noise(element.index * 0.37, 3) * 20 + element.span',
      'scene.cycle + scene.progress * element.index + scene.width',
      // The engine's functions on the element and the frame at once: columns that follow the frame.
      'random(0, 1, element.index + scene.frame) + 180 * round(3 * noise(floor(scene.time / 2) * 0.7, element.index * 3 + 2))',
      'noise(element.index + scene.time) * lerp(1, 2, element.u)',
    ];
    const all = elements(64);
    for (const source of sources) {
      const formulas = createFormulas();
      const f = formulas.add({ $expr: source, fallback: -1 });
      expect(f, source).not.toBeNull();
      const gpu = onGPU(formulas, f!, all), cpu = onCPU(source, -1, all);
      gpu.forEach((v, i) => expect(Math.abs(v - cpu[i]!), `${source} [${i}]: ${v} vs ${cpu[i]}`).toBeLessThan(2e-3 + 1e-5 * Math.abs(cpu[i]!)));
    }
  });

  it('does not compile what the GPU cannot run', () => {
    const formulas = createFormulas();
    for (const source of [
      'this.amount * element.index',
      'event.age + element.index',
      'smooth(element.index)',
      'noise(element.index, smooth(scene.time))',
      'spring(element.u * scene.time)',
      'scene.countDown(element.index)',
      '1 +',
    ]) expect(formulas.add({ $expr: source, fallback: 0 }), source).toBeNull();
  });

  it('falls back when a part of the formula fails', () => {
    const formulas = createFormulas();
    const missing = formulas.add({ $expr: 'element.index * scene.custom.nope', fallback: 42 })!;
    const fine = formulas.add({ $expr: 'element.index * scene.custom.rays', fallback: 42 })!;
    const all = elements(4);
    expect(onGPU(formulas, missing, all)).toEqual([42, 42, 42, 42]);
    expect(onGPU(formulas, fine, all)).toEqual([0, 70, 140, 210]);
  });

  it('says when its columns must be redone: what they read of the frame', () => {
    const formulas = createFormulas();
    formulas.add({ $expr: 'element.index + scene.time + random(0, 1, element.index)', fallback: 0 });
    expect(formulas.columnKey(context)).toBe('');
    formulas.add({ $expr: 'noise(floor(scene.time / 2), element.index)', fallback: 0 });
    const key = formulas.columnKey(context);
    expect(key).not.toBe('');
    // Within the beat nothing changes; on the next one it does.
    expect(formulas.columnKey({ ...context, time: 3.9 })).toBe(key);
    expect(formulas.columnKey({ ...context, time: 4.1 })).not.toBe(key);
  });

  it('follows the document\'s seed in its columns', () => {
    const formulas = createFormulas();
    const f = formulas.add({ $expr: 'random(0, 100, element.index)', fallback: 0 })!;
    const all = elements(8);
    const other = { ...context, seedGenerator: 6 };
    const a = onGPU(formulas, f, all), b = onGPU(formulas, f, all, other);
    expect(a).not.toEqual(b);
    b.forEach((v, i) => expect(v).toBeCloseTo(onCPU('random(0, 100, element.index)', 0, all, other)[i]!, 3));
  });

  it('builds a shader node for every function', () => {
    const formulas = createFormulas();
    const f = formulas.add({ $expr: [
      'abs(element.u) + atan(element.u) + atan2(element.u, element.v) + deg(element.u) + ceil(element.u) + clamp(element.u, 0, 1)',
      'cos(element.u) + floor(element.u) + lerp(0, 1, element.u) + map(element.u, 0, 1, 2, 3) + mod(element.u, 2) + step(0.5, element.u)',
      'smoothstep(0, 1, element.u) + easeIn(element.u) + easeOut(element.u) + easeInOut(element.u) + pick(element.index, 1, 2, 3)',
      'max(element.u, 1, 2) + min(element.u, 1) + pow(element.u, element.v) + element.u ** 3 + round(element.u) + sin(element.u)',
      'sqrt(element.u) + exp(element.u) + hypot(element.u, element.v) + tan(element.u) + element.index % 3 - random(0, 1, element.index) * scene.time',
    ].join(' + '), fallback: 0 })!;
    expect(f).not.toBeNull();
    const node = formulaNode(f, { frame: () => floatNode(), column: () => floatNode(), element: () => floatNode() });
    expect(node?.isNode).toBe(true);
  });
});
