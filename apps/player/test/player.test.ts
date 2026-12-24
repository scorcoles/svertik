// The player end to end: prepares the scene (loads only its effects) and draws it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { play, loadScene } from '../src/player';
import type { ExternalPainter, ModifierDef, SceneV1 } from '@svertik/engine/player';

type Frame = Parameters<ExternalPainter['paint']>[0];
/** The frames painted: a test has no GPU, so its painter only keeps them. */
const frames: Frame[] = [];
const gpu = vi.hoisted(() => ({ on: true }));
vi.mock('../src/gl', () => ({
  canPaintGL: () => gpu.on,
  startGL: async (effects: ModifierDef<any>[]) => gpu.on ? {
    painter: { canvas: document.createElement('canvas'), paint: (geo: Frame) => { frames.push(geo); }, wire: (geo: Frame) => geo },
    effects, dispose() {},
  } : null,
}));
beforeEach(() => { gpu.on = true; frames.length = 0; });

const scene: SceneV1 = {
  version: 1,
  objects: [
    {
      kind: 'shape',
      id: 'star',
      name: 'Star',
      shape: 'star',
      params: { radius: 100, points: 5, fillColor: '#09fdd1' },
      stack: [{ id: 'tw', type: 'twist', params: { angle: 45 } }],
      transform: { x: 100, y: 100 },
    },
  ],
  animation: { duration: 2, fps: 30, tracks: [{ id: 'k', node: 'star', on: 'node', param: 'rotation', keys: [{ t: 0, value: 0 }, { t: 2, value: 90 }] }] },
};

describe('reproductor', () => {
  it('draws the scene into the given <svg>', async () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    document.body.appendChild(svg);
    const playing = await play(scene, svg);
    // The drawing went to the painter (the star, with its effect), whose canvas is in the <svg>.
    expect(svg.querySelector('canvas')).toBeTruthy();
    expect(frames.at(-1)!.shapes[0]!.subpaths.length).toBeGreaterThan(0);
    playing.stop();
  });

  it('leaves a notice and rejects where there is no WebGPU', async () => {
    gpu.on = false;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    document.body.appendChild(svg);
    await expect(play(scene, svg)).rejects.toThrow('WebGPU');
    expect(svg.textContent).toContain('WebGPU');
  });

  it('is driven from the page: pause, seek, a document variable', async () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    document.body.appendChild(svg);
    const sized: SceneV1 = {
      version: 1,
      custom: { size: 40 },
      objects: [{ kind: 'shape', id: 'box', name: 'Box', shape: 'rectangle', params: { width: { $expr: '$size', fallback: 40 }, height: 20 }, stack: [] }],
      animation: { duration: 4, fps: 30, tracks: [{ id: 'k', node: 'box', on: 'node', param: 'x', keys: [{ t: 0, value: 0 }, { t: 4, value: 400 }] }] },
    };
    const playing = await play(sized, svg);
    expect((svg as SVGSVGElement & { svertik?: unknown }).svertik).toBe(playing);
    expect(playing.duration()).toBe(4);
    playing.pause();
    expect(playing.paused()).toBe(true);
    const drawn = () => { const { local: _local, ...shape } = frames.at(-1)!.shapes[0]!; return JSON.stringify([shape, frames.at(-1)!.viewBox]); };
    const start = drawn();
    playing.seek(2);
    expect(playing.time()).toBeCloseTo(2, 1);
    expect(playing.paused()).toBe(true);
    const moved = drawn();
    expect(moved).not.toBe(start);
    // A wider box, still at 2 s.
    expect(playing.set('nothing', 1)).toBe(false);
    expect(playing.set('size', 120)).toBe(true);
    expect(playing.variables()).toEqual({ size: 120 });
    expect(drawn()).not.toBe(moved);
    expect(playing.time()).toBeCloseTo(2, 1);
    playing.stop();
  });

  it('takes a selector and makes the <svg> when the target is a container', async () => {
    const div = document.createElement('div');
    div.id = 'destino';
    document.body.appendChild(div);
    const playing = await play(scene, '#destino');
    expect(div.querySelector('svg')).toBeTruthy();
    expect(div.querySelector('canvas')).toBeTruthy();
    playing.stop();
  });

  it('rejects an invalid scene', async () => {
    await expect(play({ version: 0, objects: [] } as unknown as SceneV1, document.body)).rejects.toThrow();
  });
});

describe('loading a scene', () => {
  it('reads a scene JSON', async () => {
    const json = JSON.stringify({ svertik: 'project', name: 'x', scene });
    const original = fetch;
    globalThis.fetch = (async () => new Response(json, { status: 200 })) as typeof fetch;
    try {
      const loaded = await loadScene('x.json');
      expect(loaded.objects).toHaveLength(1);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('rejects when it can\'t be read', async () => {
    const original = fetch;
    globalThis.fetch = (async () => new Response('', { status: 404 })) as typeof fetch;
    try {
      await expect(loadScene('x.json')).rejects.toThrow();
    } finally {
      globalThis.fetch = original;
    }
  });
});
