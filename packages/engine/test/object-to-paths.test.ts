import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, objectToPaths, validateScene, type SceneV1 } from '../src';

const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">${body}</svg>`;
const scene = (source: string): SceneV1 => ({
  version: 1,
  document: { width: 600, height: 400 },
  objects: [{ kind: 'object', id: 'logo', name: 'Logo.svg', source, stack: [{ id: 'n', type: 'noise', params: { amount: 0 } }], transform: { x: 40, y: -20, scale: 1.5, rotation: 10 } }],
} as unknown as SceneV1);
const draw = (s: SceneV1) => createEngine(builtins).evaluateDocument(s).geometry;
let n = 0;
const newId = () => `p${++n}`;

describe('objectToPaths', () => {
  it('turns one shape into a Path where it was, with its stroke', () => {
    const s = scene(svg('<path d="M10 10 C 60 -20 140 120 190 60 L 150 90 Z" fill="none" stroke="#737373" stroke-width="3" stroke-linejoin="round" stroke-dasharray="6 2"/>'));
    const before = draw(s);
    expect(objectToPaths(s, 'logo', newId)).toEqual({ converted: 1 });
    expect(validateScene(s).errors).toEqual([]);
    const node = s.objects[0] as { kind: string; shape: string; params: Record<string, unknown>; stack: unknown[]; transform: unknown };
    expect(node.kind).toBe('shape');
    expect(node.shape).toBe('path');
    expect(node.stack).toHaveLength(1);
    expect(node.params).toMatchObject({ fill: false, stroke: true, strokeColor: '#737373', strokeWidth: 3, strokeJoin: 'round', dash: 6, gap: 2 });
    const after = draw(s);
    const a = bounds(before), b = bounds(after);
    for (const k of ['x', 'y', 'width', 'height'] as const) expect(b[k]).toBeCloseTo(a[k], 3);
  });

  it('turns several into a group of Paths, front first, with fills, gradients and opacity', () => {
    const s = scene(svg('<defs><linearGradient id="g"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs><rect x="0" y="0" width="100" height="100" fill="url(#g)"/><circle cx="150" cy="50" r="40" fill="#00ff00" fill-opacity="0.5"/>'));
    const before = draw(s);
    expect(objectToPaths(s, 'logo', newId)).toEqual({ converted: 2 });
    expect(validateScene(s).errors).toEqual([]);
    const group = s.objects[0] as { kind: string; children: { params: Record<string, unknown> }[] };
    expect(group.kind).toBe('group');
    expect(group.children[0]!.params.fillColor).toBe('#00ff0080');
    expect((group.children[1]!.params.fillColor as { kind: string }).kind).toBe('linear');
    const a = bounds(before), b = bounds(draw(s));
    for (const k of ['x', 'y', 'width', 'height'] as const) expect(b[k]).toBeCloseTo(a[k], 3);
  });

  it('leaves pictures and even-odd holes alone', () => {
    const pic = scene(svg('<image href="data:image/png;base64,AAAA" width="10" height="10"/>'));
    expect(objectToPaths(pic, 'logo', newId)).toEqual({ reason: 'picture' });
    const holes = scene(svg('<path fill-rule="evenodd" d="M0 0H100V100H0Z M25 25H75V75H25Z"/>'));
    expect(objectToPaths(holes, 'logo', newId)).toEqual({ reason: 'even-odd' });
    expect(holes.objects[0]!.kind).toBe('object');
  });
});
