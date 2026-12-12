import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { apply, builtins, createEngine, pivotPoint, registerFont, type SceneV1 } from '../src';

const woff = readFileSync(resolve(__dirname, '../../ui/node_modules/@fontsource/commit-mono/files/commit-mono-latin-400-normal.woff'));
await registerFont('Commit Mono', woff.buffer.slice(woff.byteOffset, woff.byteOffset + woff.byteLength));
const engine = createEngine(builtins);

/** Where the text's pivot lands, turned by `rotation`. */
const pivotAt = (text: string, rotation: number) => {
  const scene: SceneV1 = { version: 1, document: { width: 800, height: 450 }, objects: [{
    kind: 'shape', id: 't', name: 'T', shape: 'text',
    // As the editor makes a text: every value given, updateRate included.
    params: { text, size: 100, align: 'left', anchor: 'left', updateRate: 12 },
    transform: { x: -150, y: 0, scale: 1, rotation }, stack: [] }] };
  const info = engine.evaluateDocument(scene).nodes.get('t')!;
  return apply(info.matrix, pivotPoint(info.bounds, undefined));
};

describe('a text turns on its pivot', () => {
  it('a plain text made in the editor turns round its pivot, not its anchor', () => {
    const [a, b] = [pivotAt('Hola', 0), pivotAt('Hola', 41)];
    expect(b[0]).toBeCloseTo(a[0], 3);
    expect(b[1]).toBeCloseTo(a[1], 3);
  });
});
