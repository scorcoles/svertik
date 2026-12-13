// The Brush tool's basic brushes: always there, before the scene's own (objects used as brushes), and never
// deleted. Each is an example, made of the engine's effects: a stroke (its style and effects, never a colour,
// which stays the editor's), or a drawing placed along the stroke (stamps, a wrapped brush mark) that points at
// BASIC_SAMPLE, the stroke the Brush puts in its place.
import type { PathContour, SceneNode, ShapeNode } from '@svertik/engine';

const stroke = (id: string, name: string, params: Record<string, unknown>, stack: ShapeNode['stack'] = []): ShapeNode =>
  ({ kind: 'shape', id: `basic-${id}`, name, shape: 'path', params: { stroke: true, fill: false, ...params }, stack });

/** The stroke the basic brushes that draw along it point at: hidden, as the new stroke will be. */
export const BASIC_SAMPLE: ShapeNode = { kind: 'shape', id: 'basic-sample', name: 'Sample', shape: 'path', visible: false, params: { contours: [], fill: false, stroke: true }, stack: [] };

/**
 * A dry brush mark, 320 px long and `across` px wide, lying along x: `bristles` of different weights, each
 * breaking into dashes towards its end as the paint runs out (`dryness`: how soon, 0–1). Made once, the same every time.
 */
function dryMark(bristles = 18, across = 26, dryness = 0, seed = 7): PathContour[] {
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const corner = (x: number, y: number) => ({ point: [x, y] as [number, number], in: [0, 0] as [number, number], out: [0, 0] as [number, number], mode: 'corner' as const });
  const out: PathContour[] = [];
  for (let b = 0; b < bristles; b++) {
    const y = -across / 2 + (across * (b + rand() * 0.6)) / bristles, h = 0.5 + rand() * 1.6;
    // Where this bristle runs dry: some early, most near the end.
    const dry = (150 + rand() * 170) * (1 - dryness * 0.7);
    let x = -160 + rand() * 12;
    while (x < 160) {
      const left = (dry - (x + 160)) / dry;
      const run = left > 0 ? 40 + rand() * 120 : 4 + rand() * 18;
      const end = Math.min(160, x + run);
      // Tapered ends so it reads as a mark, not a bar.
      out.push({ closed: true, points: [corner(x, y), corner(x + Math.min(6, (end - x) / 3), y - h / 2), corner(end - Math.min(6, (end - x) / 3), y - h / 2), corner(end, y), corner(end - Math.min(6, (end - x) / 3), y + h / 2), corner(x + Math.min(6, (end - x) / 3), y + h / 2)] });
      x = end + (left > 0 ? rand() * 6 : 6 + rand() * 26);
    }
  }
  return out;
}

export const BASIC_BRUSHES: readonly SceneNode[] = [
  // Swelling and thinning with the hand's speed, pointed at both ends.
  stroke('brush', 'Brush', { strokeWidth: 2 }, [{ id: 'basic-brush-w', type: 'widthprofile', params: { width: 14, by: 'speed', thinnest: 0.25, fast: 2000, taperStart: 12, taperEnd: 40, cap: 'round' } }]),
  // A broad nib held at 45°: thick across, hairline along.
  stroke('calligraphy', 'Calligraphy', { strokeWidth: 2 }, [{ id: 'basic-calligraphy-w', type: 'widthprofile', params: { width: 16, by: 'angle', nib: 45, thinnest: 0.08, taperStart: 4, taperEnd: 8, cap: 'butt' } }]),
  // A fine nib: thin, thinner when fast, a long tail.
  stroke('ink', 'Ink', { strokeWidth: 2 }, [{ id: 'basic-ink-w', type: 'widthprofile', params: { width: 5, by: 'speed', thinnest: 0.4, fast: 1500, taperStart: 6, taperEnd: 24, cap: 'round' } }]),
  // A dry brush mark bent along the stroke (Path Wrap): bristles that run out of paint towards its end.
  { kind: 'shape', id: 'basic-dry', name: 'Dry brush', shape: 'path', params: { contours: dryMark(), fill: true, stroke: false }, stack: [
    { id: 'basic-dry-wrap', type: 'pathwrap', params: { target: BASIC_SAMPLE.id, fit: 'stretch' } },
  ] },
  // Charcoal: a wider, grainier dry mark that breaks up early.
  { kind: 'shape', id: 'basic-charcoal', name: 'Charcoal', shape: 'path', params: { contours: dryMark(40, 34, 0.6, 3), fill: true, stroke: false }, stack: [
    { id: 'basic-charcoal-wrap', type: 'pathwrap', params: { target: BASIC_SAMPLE.id, fit: 'stretch' } },
    { id: 'basic-charcoal-n', type: 'noise', params: { amount: 0.004, scale: 80 } },
  ] },
  // Spray: fine specks scattered around the stroke, denser near it.
  { kind: 'shape', id: 'basic-spray', name: 'Spray', shape: 'ellipse', params: { width: 2.5, height: 2.5, fill: true, stroke: false }, stack: [
    { id: 'basic-spray-c', type: 'clone', params: { mode: 'object', target: BASIC_SAMPLE.id, place: 'contour', count: 256, align: false } },
    { id: 'basic-spray-e', type: 'each', params: {}, children: [
      { id: 'basic-spray-t', type: 'transform', params: {
        scale: { $expr: '0.5 + element.random', fallback: 1 },
        x: { $expr: 'random(-1, 1, element.index * 2) * random(0, 18, element.index * 2 + 7)', fallback: 0 },
        y: { $expr: 'random(-1, 1, element.index * 2 + 1) * random(0, 18, element.index * 2 + 9)', fallback: 0 },
      } },
    ] },
  ] },
  // Hatching: short slanted strokes across the stroke, as a pen shades.
  { kind: 'shape', id: 'basic-hatch', name: 'Hatching', shape: 'path', params: { fill: false, stroke: true, strokeWidth: 1.5, strokeCap: 'round', contours: [{ closed: false, points: [
    { point: [-8, 8], in: [0, 0], out: [0, 0], mode: 'corner' }, { point: [8, -8], in: [0, 0], out: [0, 0], mode: 'corner' },
  ] }] }, stack: [
    { id: 'basic-hatch-c', type: 'clone', params: { mode: 'object', target: BASIC_SAMPLE.id, place: 'contour', count: 60, align: true } },
    { id: 'basic-hatch-e', type: 'each', params: {}, children: [
      { id: 'basic-hatch-t', type: 'transform', params: { scale: { $expr: '0.7 + element.random * 0.6', fallback: 1 } } },
    ] },
  ] },
  // Drops of different sizes scattered along the stroke.
  { kind: 'shape', id: 'basic-splatter', name: 'Splatter', shape: 'ellipse', params: { width: 10, height: 10, fill: true, stroke: false }, stack: [
    { id: 'basic-splatter-c', type: 'clone', params: { mode: 'object', target: BASIC_SAMPLE.id, place: 'contour', count: 40 } },
    { id: 'basic-splatter-e', type: 'each', params: {}, children: [
      { id: 'basic-splatter-t', type: 'transform', params: {
        scale: { $expr: '0.2 + pow(element.random, 2) * 1.6', fallback: 1 },
        x: { $expr: 'random(-16, 16, element.index * 2)', fallback: 0 },
        y: { $expr: 'random(-16, 16, element.index * 2 + 1)', fallback: 0 },
      } },
    ] },
  ] },
  // A band with ragged edges, as dry paint.
  stroke('rough', 'Rough', { strokeWidth: 2 }, [
    { id: 'basic-rough-w', type: 'widthprofile', params: { width: 12, by: 'speed', thinnest: 0.35, fast: 2000, taperEnd: 30, cap: 'round' } },
    { id: 'basic-rough-r', type: 'noise', params: { amount: 0.012, scale: 60 } },
  ]),
  // Round dots along the stroke (a dash so short only its round ends show).
  stroke('dots', 'Dots', { strokeWidth: 8, strokeCap: 'round', dash: 0.1, gap: 14 }),
];
export const DEFAULT_BRUSH = BASIC_BRUSHES[0]!.id;
export const basicBrush = (id: string | null) => BASIC_BRUSHES.find((b) => b.id === id) ?? null;
