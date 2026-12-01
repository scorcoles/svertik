import { describe, expect, it } from 'vitest';
import { builtins, createEngine, instanceOf, sampleScene, toSVG, type SceneV1 } from '../src';

const grid = (stack: object[] = [], params: Record<string, unknown> = {}): SceneV1 => ({
  version: 1, document: { width: 400, height: 400 },
  objects: [{ kind: 'shape', id: 'star', name: 'Star', shape: 'star', params: { radius: 20, fillColor: '#efefef', ...params }, stack: [
    { id: 'grid', type: 'clone', params: { mode: 'grid', columns: 3, rows: 2 } }, ...stack,
  ] as never }],
});
const svgOf = (scene: SceneV1) => toSVG(createEngine(builtins).evaluateDocument(scene).geometry, { instances: true });
const geoOf = (scene: SceneV1) => createEngine(builtins).evaluateDocument(scene).geometry;

describe('Clone copies as <use>', () => {
  it('a grid: one outline in <defs>, one <use> per copy with its matrix and paint', () => {
    const svg = svgOf(grid());
    expect(svg.match(/<path id="sv-u-/g)).toHaveLength(1);
    expect(svg.match(/<use href="#sv-u-[^"]+" transform="matrix\([^)]+\)" fill="#efefef"/g)).toHaveLength(6);
    expect(svg).not.toMatch(/<path d=/);
  });

  it('each copy really is its source through its matrix, also after the object is placed', () => {
    const scene = grid();
    scene.objects[0]!.transform = { x: 30, y: -12, rotation: 25, scale: 1.5 };
    for (const shape of geoOf(scene).shapes) expect(instanceOf(shape)).not.toBeNull();
  });

  it('Each › Transform turning, moving and mirroring a copy keeps it a <use>', () => {
    const svg = svgOf(grid([{ id: 'each', type: 'each', params: {}, children: [
      { id: 't', type: 'transform', params: { rotation: { $expr: '30 * element.index', fallback: 0 }, x: 5, scaleX: -1, scaleY: 0.5 } },
    ] }]));
    expect(svg.match(/<use /g)).toHaveLength(6);
  });

  it('a copy bent afterwards (Twist) is drawn as a path', () => {
    const svg = svgOf(grid([{ id: 'twist', type: 'twist', params: { angle: 90 } }]));
    expect(svg).not.toMatch(/<use /);
    expect(svg.match(/<path d=/g)!.length).toBeGreaterThan(0);
  });

  it('a stroked copy only while it is not scaled (a <use> would scale its stroke too)', () => {
    const stroked = { stroke: true, strokeColor: '#111111', strokeWidth: 3 };
    expect(svgOf(grid([], stroked))).toMatch(/<use /);
    expect(svgOf(grid([{ id: 'each', type: 'each', params: {}, children: [{ id: 't', type: 'transform', params: { scale: 1.4 } }] }], stroked))).not.toMatch(/<use /);
  });

  it('files keep plain paths unless asked', () => {
    expect(toSVG(geoOf(grid()))).not.toMatch(/<use /);
  });

  it('Transform Scale X -1 mirrors about the pivot', () => {
    const base = createEngine(builtins).evaluateStack({ source: '<svg viewBox="0 0 10 10"><path d="M0 0H10V4Z"/></svg>', stack: [] });
    const flipped = createEngine(builtins).evaluateStack({ source: '<svg viewBox="0 0 10 10"><path d="M0 0H10V4Z"/></svg>', stack: [{ id: 't', type: 'transform', params: { scaleX: -1 } }] });
    const [a, b] = [base.shapes[0]!.subpaths[0]!, flipped.shapes[0]!.subpaths[0]!];
    expect(b.start[0]).toBeCloseTo(10 - a.start[0]);
    expect(b.segs.map((s) => s.p[1])).toEqual(a.segs.map((s) => s.p[1]));
  });

  it('a Random Instance in a grid: one outline per chosen source', () => {
    const scene: SceneV1 = { version: 1, objects: [
      { kind: 'shape', id: 'a', name: 'A', shape: 'star', visible: false, params: { radius: 20 }, stack: [] },
      { kind: 'shape', id: 'b', name: 'B', shape: 'ellipse', visible: false, params: { width: 40, height: 40 }, stack: [] },
      { kind: 'instance', id: 'mix', name: 'Mix', of: '', random: { targets: ['a', 'b'], seed: 2 }, stack: [{ id: 'g', type: 'clone', params: { mode: 'grid', columns: 4, rows: 4 } }] },
    ] };
    const svg = svgOf(sampleScene(scene, 0));
    expect(svg.match(/<path id="sv-u-/g)).toHaveLength(2);
    expect(svg.match(/<use /g)).toHaveLength(16);
  });
});
