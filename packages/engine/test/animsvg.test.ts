import { describe, expect, it } from 'vitest';
import { builtins, createEngine, toAnimatedSVG, toLottie, type SceneV1 } from '../src';

const scene: SceneV1 = {
  version: 1,
  objects: [
    { kind: 'shape', id: 'a', name: 'Mover', shape: 'star', params: {}, stack: [{ id: 's', type: 'shadow' }], transform: { x: 0 } },
    { kind: 'shape', id: 'b', name: 'Wavy', shape: 'rectangle', params: {}, stack: [{ id: 'w', type: 'wave', params: { amplitude: 0.1 } }], transform: { x: 300 } },
    { kind: 'shape', id: 'c', name: 'Still', shape: 'ellipse', params: {}, stack: [], transform: { x: -300 } },
  ],
  animation: {
    duration: 1,
    fps: 10,
    tracks: [
      { id: 'p', node: 'a', on: 'node', param: 'x', keys: [{ t: 0, value: 0, ease: 'linear' }, { t: 1, value: 100 }] },
      { id: 'ph', node: 'b', on: 'modifier', modifier: 'w', param: 'phase', keys: [{ t: 0, value: 0, ease: 'linear' }, { t: 1, value: 180 }] },
    ],
  },
};

describe('SVG animado', () => {
  const out = toAnimatedSVG(createEngine(builtins), scene);

  it('a single SVG with its CSS: duration, loop and reduced motion', () => {
    expect(out.svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox=/);
    expect(out.svg).toContain('animation-duration:1s');
    expect(out.svg).toContain('animation-iteration-count:infinite');
    expect(out.svg).toContain('prefers-reduced-motion');
  });

  it('what moves: a transform animation (only the keys needed); what is still, no animation', () => {
    const mover = /@keyframes m\d+\{([^}]*\}){1,}?\}/.exec(out.svg)![0];
    // Linear motion: the first frame, the last and 100 %.
    expect(mover.match(/%\{/g)).toHaveLength(3);
    // The still ellipse, with its placement as an attribute.
    expect(out.svg).toMatch(/<g transform="matrix\(1,0,0,1,-300,0\)"><path/);
  });

  it('filters do go; what changes shape, in segments that switch on and off', () => {
    expect(out.svg).toContain('<filter id="sv-f-a"');
    expect(out.svg).toContain('<g filter="url(#sv-f-a)">');
    expect(out.svg).toMatch(/@keyframes v\d+\{0%\{visibility:hidden\}/);
    expect(out.warnings.join('\n')).toMatch(/frame by frame.*Wavy/);
  });
});

describe('animated exports: pieces that change colour as they go', () => {
  // Three copies leave one after another, each turning grey on the way: every copy is still one piece all along.
  const leaving: SceneV1 = {
    version: 1,
    objects: [{
      kind: 'shape', id: 'r', name: 'Row', shape: 'rectangle', params: { width: 20, height: 20, fill: true, fillColor: '#000000' },
      stack: [
        { id: 'c', type: 'clone', params: { mode: 'linear', count: 3, spacing: 40 } },
        { id: 'st', type: 'stagger', params: { progress: 0, direction: 'out', ease: 'ease-in' }, children: [
          { id: 'mv', type: 'transform', params: { y: -200, rotation: 90 } },
          { id: 'co', type: 'color', params: { mode: 'solid', color: '#808080' } },
        ] },
      ],
    }],
    animation: { duration: 2, fps: 30, tracks: [{ id: 't', node: 'r', on: 'modifier', modifier: 'st', param: 'progress', keys: [{ t: 0, value: 0, ease: 'linear' }, { t: 2, value: 1 }] }] },
  };
  const engine = createEngine(builtins);

  it('animated SVG: each piece once, with its own keys for motion and colour', () => {
    const out = toAnimatedSVG(engine, leaving);
    expect(out.svg.split('<path').length - 1).toBe(3);
    expect(out.svg).not.toContain('class="v"');
    expect(out.svg).toMatch(/fill:#[0-9a-f]{6}/);
    expect(out.warnings).toEqual([]);
    // Far fewer keys than frames (60) per piece.
    const keys = out.svg.split('transform:translate').length - 1;
    expect(keys).toBeLessThan(3 * 40);
  });

  it('Lottie: one layer, with keys for the colour', () => {
    const out = toLottie(engine, leaving);
    const data = (typeof out.data === 'string' ? JSON.parse(out.data) : out.data) as { layers: { shapes: { it: { ty: string; c?: { a: number } }[] }[] }[] };
    expect(data.layers.length).toBe(1);
    expect(data.layers[0]!.shapes.length).toBe(3);
    expect(data.layers[0]!.shapes.every((g) => g.it.find((x) => x.ty === 'fl')?.c?.a === 1)).toBe(true);
    expect(out.warnings).toEqual([]);
  });
});
