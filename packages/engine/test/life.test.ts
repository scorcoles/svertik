import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

// A 5 × 5 grid of squares; a hidden bar across the middle three cells starts them alive (a blinker), or two
// hidden squares start two species. After Life, an Each paints by element.alive / element.species.
const scene = (at: number, life: Record<string, unknown>, targets: unknown[], by = 'element.species'): SceneV1 => ({
  version: 1,
  at,
  objects: [
    {
      kind: 'shape', id: 'cells', name: 'Cells', shape: 'rectangle', params: { width: 10, height: 10, fill: true, fillColor: '#000000' },
      stack: [
        { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 5, rows: 5, spacing: [1, 1] } },
        { id: 'life', type: 'life', params: { start: 'targets', interval: 1, wrap: false, density: 1, ...life } },
        { id: 'paint', type: 'each', params: {}, children: [{ id: 'c', type: 'color', params: { mode: 'palette', paletteMode: 'index', palette: ['#000000', '#ff0000', '#0000ff'], index: { $expr: by, fallback: 0 } } }] },
      ],
    },
    ...targets,
  ],
} as unknown as SceneV1);
const rect = (id: string, x: number, y: number, w: number, h: number) => ({ kind: 'shape', id, name: id, shape: 'rectangle', visible: false, params: { width: w, height: h, fill: true }, transform: { x, y }, stack: [] });
/** Which cells are painted (not black), as a 5 × 5 picture, row by row. */
const picture = (s: SceneV1) => {
  const fills = [...createEngine(builtins).toSVG(s).matchAll(/fill="(#[0-9a-f]{6})"/g)].map((m) => m[1]);
  return fills.map((f) => (f === '#ff0000' ? 'a' : f === '#0000ff' ? 'b' : '.')).join('').match(/.{5}/g)!.join('\n');
};

describe('Life', () => {
  it('a blinker turns from a row to a column and back, a generation per Interval', () => {
    const bar = [rect('bar', 0, 0, 30, 4)];
    const life = { targets: ['bar'] };
    const row = '.....\n.....\n.aaa.\n.....\n.....';
    const column = '.....\n..a..\n..a..\n..a..\n.....';
    expect(picture(scene(0, life, bar))).toBe(row);
    expect(picture(scene(1, life, bar))).toBe(column);
    expect(picture(scene(2.5, life, bar))).toBe(row);
    // Back in time: worked out again from the start.
    expect(picture(scene(1, life, bar))).toBe(column);
  });

  it('each target starts a species; a newborn takes the species most of its neighbours have', () => {
    // Two cells of a (left column) and one of b: the cell born between them is a's.
    const two = [rect('a', -11, 0, 4, 26), rect('b', 11, 0, 4, 4)];
    const start = picture(scene(0, { targets: ['a', 'b'], rule: 'custom', custom: 'B3/S' }, two));
    expect(start).toBe('.....\n.a...\n.a.b.\n.a...\n.....');
    // B3, nothing survives: the three cells with exactly three live neighbours are born, all of a (two or three
    // of those neighbours are a's), the one above them too though one of its three is b.
    const next = picture(scene(1, { targets: ['a', 'b'], rule: 'custom', custom: 'B3/S' }, two));
    expect(next).toBe('.....\n..a..\na....\n..a..\n.....');
  });
  it("Brian's Brain: a live cell goes through a dying state, where nothing is born, and the cells beside two live ones are born", () => {
    const bar = [rect('bar', 0, 0, 30, 4)];
    const life = { targets: ['bar'], rule: 'brians-brain' };
    // By element.state: a alive, b dying.
    expect(picture(scene(1, life, bar, 'element.state'))).toBe('.....\n.a.a.\n.bbb.\n.a.a.\n.....');
  });

  it('Rule 30 from the centre: each row the next generation of the one above', () => {
    const life = { start: 'center', rule: 'rule-30' };
    expect(picture(scene(0, life, []))).toBe('..a..\n.....\n.....\n.....\n.....');
    expect(picture(scene(2, life, []))).toBe('..a..\n.aaa.\naa..a\n.....\n.....');
    // Once the rows are full they roll up, the newest at the bottom.
    const last = picture(scene(6, life, [])).split('\n');
    expect(last.slice(0, 4)).toEqual(picture(scene(5, life, [])).split('\n').slice(1));
  });
});
