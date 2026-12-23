import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, instanceOf, type SceneV1, type Shape } from '../src/index';

type Mod = { id?: string; type: string; params?: object; children?: Mod[] };
const scene = (stack: Mod[], shape: object = { shape: 'rectangle', params: { width: 40, height: 40, fill: true } }) => ({ version: 1, document: { width: 1000, height: 1000 }, objects: [
  { kind: 'shape', id: 'o', name: 'o', ...shape, stack: stack.map((m, i) => ({ id: `m${i}`, ...m })) }] }) as unknown as SceneV1;
const drawn = (stack: Mod[], shape?: object) => createEngine(builtins).evaluateDocument(scene(stack, shape)).geometry.shapes;
const grid = (n: number): Mod => ({ type: 'clone', params: { mode: 'grid', columns: n, rows: n, spacing: [1.5, 1.5] } });
const seeds = (variants = 8, seed = 1): Mod => ({ type: 'randomseed', params: { variants, seed } });
/** An outline about its own middle, to tell drawings apart wherever they are. */
const form = (s: Shape) => { const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [s] }), x = b.x + b.width / 2, y = b.y + b.height / 2; return s.subpaths.map((sp) => [sp.start, ...sp.segs.map((q) => q.p)].map(([u, v]) => `${(u - x).toFixed(2)},${(v - y).toFixed(2)}`).join(' ')).join('|'); };
const forms = (shapes: Shape[]) => new Set(shapes.map(form)).size;

describe('Random Seed on flat copies', () => {
  it('gives each copy its own Noise and Roughen, as many as there are variants', () => {
    for (const effect of [{ type: 'noise', params: { amount: 0.2 } }, { type: 'roughen', params: {} }] as Mod[]) {
      expect(forms(drawn([grid(4), seeds(16), effect])), effect.type).toBe(16);
      expect(forms(drawn([grid(4), seeds(3), effect])), effect.type).toBe(3);
      expect(forms(drawn([grid(4), seeds(1), effect])), effect.type).toBe(1);
    }
  });
  it('keeps the copies where and what they were, sharing one outline per variant, also after a second effect', () => {
    const plain = drawn([grid(4)]), out = drawn([grid(4), seeds(3), { type: 'noise', params: { amount: 0.1 } }, { type: 'roughen', params: {} }]);
    expect(out.map((s) => [s.clone, s.gridRow, s.gridColumn])).toEqual(plain.map((s) => [s.clone, s.gridRow, s.gridColumn]));
    expect(new Set(out.map((s) => instanceOf(s)?.source)).size).toBe(3);
    out.forEach((s, i) => { const a = bounds({ viewBox: [0, 0, 0, 0], shapes: [s] }), b = bounds({ viewBox: [0, 0, 0, 0], shapes: [plain[i]!] }); expect(Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2)).toBeLessThan(12); });
  });
  it('keeps the colour each copy had before it', () => {
    const colour: Mod = { type: 'color', params: { mode: 'random', seed: 3 } }, fills = (s: Shape[]) => s.map((one) => one.style.fill);
    expect(fills(drawn([grid(3), colour, seeds(2), { type: 'noise', params: { amount: 0.1 } }]))).toEqual(fills(drawn([grid(3), colour])));
  });
  it('breaks each copy its own way, its pieces elements, and throws each one\'s own', () => {
    const crack: Mod = { type: 'crack', params: { mode: 'shatter' } }, whole = drawn([grid(2), seeds(4), crack]);
    const numbers = new Set(whole.map((s) => s.clone));
    expect(numbers.size).toBe(whole.length); expect(whole.length).toBeGreaterThan(8);
    expect(Math.max(...whole.map((s) => s.clone!))).toBe(whole.length - 1);
    const thrown = drawn([grid(2), seeds(4), crack, { type: 'explosion', params: { amount: 0.3 } }]);
    expect(thrown).toHaveLength(whole.length);
    expect(new Set(whole.map((s) => s.reseed!.copy)).size).toBe(4);
  });
  it('works on letters and on a group\'s copies whole', () => {
    const group = { version: 1, document: { width: 1000, height: 1000 }, objects: [{ kind: 'group', id: 'g', name: 'g', children: [
      { kind: 'shape', id: 'a', name: 'a', shape: 'rectangle', params: { width: 30, height: 30, fill: true }, stack: [] },
      { kind: 'shape', id: 'b', name: 'b', shape: 'ellipse', params: { radiusX: 30, radiusY: 30, fill: true }, stack: [] }],
      stack: [{ id: 'c', ...grid(2) }, { id: 'r', ...seeds(4) }, { id: 'n', type: 'noise', params: { amount: 0.2 } }] }] } as unknown as SceneV1;
    const out = createEngine(builtins).evaluateDocument(group).geometry.shapes;
    expect(out).toHaveLength(8);
    expect(new Set(out.map((s) => s.clone)).size).toBe(4);
    expect(new Set(out.map((s) => s.part)).size).toBe(2);
    expect(forms(out)).toBe(8);
  });
  it('leaves what is not done copy by copy, and a second Clone, as they were', () => {
    expect(drawn([grid(3), seeds(), { type: 'twist', params: { angle: 40 } }]).map(form)).toEqual(drawn([grid(3), { type: 'twist', params: { angle: 40 } }]).map(form));
    expect(drawn([grid(2), seeds(), grid(2)]).some((s) => s.reseed)).toBe(false);
  });
  it('costs as much as its variants, not its copies', () => {
    const e = createEngine(builtins), at = (evolution: number) => scene([grid(70), seeds(8), { type: 'noise', params: { amount: 0.2, evolution } }]);
    e.evaluateDocument(at(0));
    const t = performance.now(); for (let i = 1; i <= 5; i++) e.evaluateDocument(at(i / 10));
    const ms = (performance.now() - t) / 5; console.log(`4900 copies: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(150);
  });
});
