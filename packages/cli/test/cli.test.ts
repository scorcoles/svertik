import { afterEach, describe, expect, it, vi } from 'vitest';
import { bakeScene, describeEffects, describeScene, frameTimes, loadInput, loadScript, registerBundledFonts, registerSceneFonts, renderPNG, renderSVG } from '../src/lib';
import { fileToOpen, openURL } from '../src/open';
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

await registerBundledFonts();
const project = JSON.stringify({
  svertik: 'project',
  version: 1,
  name: 'demo',
  scene: {
    version: 1,
    objects: [
      { kind: 'shape', id: 't', name: 'Title', shape: 'text', params: { text: 'Hi', size: 60 }, stack: [{ id: 'd', type: 'damage', params: {} }] },
      { kind: 'shape', id: 's', name: 'Star', shape: 'star', params: {}, stack: [], transform: { x: 150 } },
    ],
    animation: { duration: 1, fps: 10, tracks: [{ id: 'k', node: 's', on: 'node', param: 'rotation', keys: [{ t: 0, value: 0 }, { t: 1, value: 90 }] }] },
  },
});

describe('command line tool', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('downloads the fonts of the scene from Fontsource, and says which it could not', async () => {
    const asked: string[] = [], font = readFileSync(createRequire(import.meta.url).resolve('@fontsource/commit-mono/files/commit-mono-latin-400-normal.woff'));
    vi.stubGlobal('fetch', async (url: string) => { asked.push(url); return url.includes('press-start-2p') ? new Response(new Uint8Array(font)) : new Response(null, { status: 404 }); });
    const text = (id: string, params: object) => ({ kind: 'shape', id, name: id, shape: 'text', params, stack: [] });
    const { scene } = loadInput(JSON.stringify({ version: 1, objects: [text('a', { font: 'Press Start 2P' }), text('b', { font: 'No Such Font' }), text('c', {})] }), 'fonts.json');
    expect(await registerSceneFonts(scene)).toEqual(['No Such Font']);
    expect(asked[0]).toContain('press-start-2p');
    expect(asked.some((url) => url.includes('commit-mono'))).toBe(false);
  });

  it('opens a JSON of the repository as it is, and anything else as a whole copy', () => {
    const repo = realpathSync(mkdtempSync(join(tmpdir(), 'svertik-'))), other = realpathSync(mkdtempSync(join(tmpdir(), 'svertik-')));
    const at = (folder: string, file: string, text = project) => { writeFileSync(join(folder, file), text); return join(folder, file); };
    const loaded = loadInput(project, 'demo.json');
    expect(fileToOpen(at(repo, 'my demo.json'), loaded, repo)).toBe(join(repo, 'my demo.json'));
    const copy = join(repo, 'node_modules/.cache/svertik-open/demo.json');
    expect(fileToOpen(at(other, 'demo.json'), loaded, repo)).toBe(copy);
    expect(fileToOpen(at(repo, 'scene.ts', ''), loaded, repo)).toBe(copy);
    expect(loadInput(readFileSync(copy, 'utf8'), copy).scene).toEqual(loaded.scene);
    expect(openURL('http://localhost:5173', '/a b/c.json', false)).toBe('http://localhost:5173/play.html?scene=/@fs/a%20b/c.json');
    expect(openURL('http://localhost:5173', '/a.json', true)).toBe('http://localhost:5173/?scene=/@fs/a.json');
  });

  it('reads a project JSON and a loose SVG', () => {
    expect(loadInput(project, 'demo.json').name).toBe('demo');
    const svg = loadInput('<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>', 'logo.svg');
    expect(svg.scene.objects[0]).toMatchObject({ kind: 'object', name: 'logo.svg' });
  });

  it('reads the SVGs a project keeps outside from next to it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'svertik-'));
    writeFileSync(join(dir, 'logo.svg'), '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>');
    const outside = JSON.stringify({ svertik: 'project', version: 1, name: 'p', scene: { version: 1, objects: [{ kind: 'object', id: 'o', name: 'logo.svg', href: 'logo.svg', source: '', stack: [] }] } });
    const { scene } = loadInput(outside, join(dir, 'p.json'));
    expect(scene.objects[0]).toMatchObject({ source: expect.stringContaining('<rect') });
    expect(() => loadInput(outside.replace(/logo\.svg/g, 'gone.svg'), join(dir, 'p.json'))).toThrow(/gone\.svg/);
  });

  it('draws to SVG (with a background) and to PNG', () => {
    const { scene } = loadInput(project, 'demo.json');
    const svg = renderSVG(scene, 0.5, '#ffffff');
    expect(svg).toContain('<rect');
    expect(svg).toContain('fill="#ffffff"');
    const png = renderPNG(svg, 1);
    expect([...png.subarray(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
  });

  it('animation frames and project summary', () => {
    const { scene } = loadInput(project, 'demo.json');
    expect(frameTimes(scene)).toHaveLength(10);
    expect(describeScene(scene)).toContain('Title [text]: damage');
    expect(describeScene(scene)).toContain('animation: 1 s');
  });

  it('describes every effect with its parameters', () => {
    const d = describeEffects();
    expect(d.effects.find((e) => e.type === 'spherize')!.params.strength).toMatchObject({ type: 'number', min: -4, max: 4 });
    expect(d.shapes.map((s) => s.type)).toContain('text');
  });
});

describe('svertikJS scripts', () => {
  it('runs the script and renders its default export', async () => {
    const { scene, name, warnings } = await loadScript(join(import.meta.dirname, 'fixtures/stars.ts'));
    expect(name).toBe('stars');
    expect(warnings).toEqual([]);
    expect(scene.objects[0]).toMatchObject({ id: 's', shape: 'star', stack: [{ type: 'twist' }] });
    expect(scene.animation?.tracks[0]).toMatchObject({ node: 's', param: 'rotation' });
    expect(renderSVG(scene, 0.5)).toContain('fill="#101010"');
  });

  it('renders a PNG when a filtered group lies wholly off the canvas (cloth fallen below the page)', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-50 -50 100 100"><defs><filter id="f" filterUnits="userSpaceOnUse" x="-40" y="5000" width="80" height="80"><feGaussianBlur stdDeviation="4"/></filter></defs>'
      + '<g filter="url(#f)"><path d="M-30 5010L30 5010L30 5070Z" fill="#ffffff" opacity="0.5"/></g><path d="M-10 -10L10 -10L10 10Z" fill="#ff0000"/></svg>';
    expect(renderPNG(svg, 1).length).toBeGreaterThan(0);
  });
});

describe('bake', () => {
  it('keeps the motion of a Gravity, and says what it cannot', async () => {
    const scene: Parameters<typeof bakeScene>[0] = { version: 1, document: { width: 200, height: 200 }, animation: { duration: 2, tracks: [] }, objects: [{ kind: 'shape', id: 'c', name: 'C', shape: 'rectangle', params: { width: 20, height: 20 }, stack: [{ id: 'g', type: 'gravity', params: {} }] }] };
    const { scene: baked, done } = await bakeScene(scene, { seconds: 1, samples: 30, apart: 'c' });
    expect(done).toHaveLength(1);
    expect(baked.bakes!.g).toMatchObject({ fps: 30, seconds: 1, href: 'c.bake.json' });
    expect(renderSVG(baked, 1)).not.toBe(renderSVG(baked, 0));
    await expect(bakeScene({ ...scene, objects: [] })).rejects.toThrow('no Gravity');
  });
});
