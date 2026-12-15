import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type SceneV1 } from '../src';

const box = (id: string, width: number, height: number, x = 0, y = 0, extra = {}) => ({ kind: 'shape' as const, id, name: id, shape: 'rectangle', params: { width, height, fill: true }, transform: { x, y, scale: 1, rotation: 0 }, stack: [], ...extra });
const stepOf = (scene: SceneV1) => createEngine(builtins).evaluateDocument(scene).geometry.filters!.sheet!.steps!.find((s) => s.type === 'cloth')!;

describe('Cloth', () => {
  it('hands the renderer the sheet, the bodies (hidden ones too) and the air', () => {
    const step = stepOf({ version: 1, document: { width: 800, height: 600 }, objects: [
      box('ball', 60, 60, 30, 40, { visible: false }),
      box('sheet', 200, 100, 10, 20, { stack: [{ id: 'w', type: 'wind', params: { speed: 120 } }, { id: 'c', type: 'cloth', params: { bodies: ['ball', 'missing'] } }] }),
    ] } as SceneV1);
    expect(step.sheet!.at[0]).toBeCloseTo(-90); expect(step.sheet!.at[1]).toBeCloseTo(-30);
    expect(step.sheet!.across[0]).toBeCloseTo(200); expect(step.sheet!.down[1]).toBeCloseTo(100);
    expect(step.bodies).toEqual([[30, 40, 30]]);
    expect(step.wind!.velocity[0]).toBeCloseTo(120);
  });
  it('turns the sheet with its object', () => {
    const step = stepOf({ version: 1, document: { width: 800, height: 600 }, objects: [box('sheet', 200, 100, 0, 0, { transform: { x: 0, y: 0, scale: 1, rotation: 90 }, stack: [{ id: 'c', type: 'cloth', params: {} }] })] } as SceneV1);
    expect(step.sheet!.across[0]).toBeCloseTo(0); expect(step.sheet!.across[1]).toBeCloseTo(200);
  });
  it('leaves the drawing as it is in SVG', () => {
    const svg = createEngine(builtins).toSVG({ version: 1, document: { width: 800, height: 600 }, objects: [box('sheet', 200, 100, 0, 0, { stack: [{ id: 'c', type: 'cloth', params: {} }] })] } as SceneV1);
    expect(svg).toContain('feOffset');
  });
});
