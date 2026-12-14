import { bounds, type Geometry, type SandFill } from '../geometry';
import { defineModifier } from '../modifier';
import { rasterize } from './flow';

/** Cells a side of a grain's shape. */
export const SAND_MASK = 32;
const masks = new WeakMap<Geometry, Uint8Array | null>();
/** Another object's drawing as a grain's shape: what it fills, in the square around it. */
function maskOf(geo: Geometry): Uint8Array | null {
  if (masks.has(geo)) return masks.get(geo)!;
  const b = bounds(geo);
  const side = Math.max(b.width, b.height);
  const mask = side > 0 ? rasterize([geo], [b.x + b.width / 2 - side / 2, b.y + b.height / 2 - side / 2, side, side], SAND_MASK, SAND_MASK) : null;
  masks.set(geo, mask && mask.some((v) => v) ? mask : null);
  return masks.get(geo)!;
}

/**
 * Sand: sand poured from Drop height px above the drawing fills it up, worked out on the GPU (svertikGL) from frame
 * to frame. The grains fall at Fall speed through everything and settle inside the drawing, on its bottom edges or
 * on sand already there (now and then, so parts below others get sand too), sliding off each other until it is
 * full; then they fall past it and are lost. Pour: how much of the stream rains (animate it to 0 to stop pouring);
 * Stream width (px, 0: the drawing's whole width) at Stream at across it. Grain: their size; Shade: how much their
 * shades vary; Coloring: all the fill colour, each grain one of Colors at random, or Colors in layers. Only the sand settled in the drawing is painted (Falling grains: the rain too), in its fill colour. Without the GPU, the drawing as it is.
 */
export const sand = defineModifier({
  type: 'sand',
  label: 'Sand',
  kind: 'deformer',
  // (Its own Pour at other times: catching up after a jump pours as playing would have.)
  history: true,
  params: {
    pour: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Pour' },
    width: { type: 'number', default: 0, min: 0, max: 5000, step: 1, unit: 'px', label: 'Stream width', ramp: false },
    at: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Stream at' },
    drop: { type: 'number', default: 300, min: 0, max: 5000, step: 1, unit: 'px', label: 'Drop height', ramp: false, animatable: false },
    speed: { type: 'number', default: 500, min: 10, max: 5000, step: 1, unit: 'px/s', label: 'Fall speed', ramp: false },
    grain: { type: 'number', default: 3, min: 1, max: 40, step: 0.5, unit: 'px', label: 'Grain', ramp: false, animatable: false },
    shade: { type: 'number', display: 'percent', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Shade', ramp: false },
    // Coloring: One, all the drawing's fill colour; Random, each grain one of Colors; Layers, Colors in turn, a new
    // one every Layer time seconds of pouring (bands, as sand art in a bottle).
    coloring: { type: 'enum', default: 'one', options: ['one', 'random', 'layers'] as const, label: 'Coloring', animatable: false },
    colors: { type: 'palette', default: ['#e9cf9b', '#c9773c', '#8f3d2c', '#f4ead2'], label: 'Colors', animatable: false, showIf: { coloring: ['random', 'layers'] } },
    period: { type: 'number', default: 2, min: 0.1, max: 10, step: 0.05, unit: 's', label: 'Layer time', ramp: false, showIf: { coloring: ['layers'] } },
    // Grain shape: another object (it may be hidden) whose drawing each grain takes, in its cell; Turn: how much
    // each one is turned at random.
    grainShape: { type: 'node', default: '', label: 'Grain shape' },
    spin: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Turn', ramp: false },
    // Heap: each grain strays from its cell and grows at random, over its neighbours: a heap instead of a grid.
    heap: { type: 'number', display: 'percent', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Heap', ramp: false },
    falling: { type: 'boolean', default: false, label: 'Falling grains', animatable: false },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, label: 'Time (s)' },
    seed: { type: 'seed', default: 1, label: 'Seed' },
  },
  apply(geo, p, ctx) {
    if (!geo.shapes.length) return geo;
    const other = p.grainShape ? ctx.target?.(p.grainShape) : null;
    const b = bounds(geo);
    if (!(b.width > 0 && b.height > 0)) return geo;
    const color = geo.shapes.map((s) => s.style.fill).find((f): f is string => typeof f === 'string' && f !== 'none') ?? '#d8b27a';
    const half = Math.max(0, p.width) / 2, middle = b.x + Math.min(1, Math.max(0, p.at)) * b.width;
    const fill: SandFill = {
      color, pour: Math.min(1, Math.max(0, p.pour)), from: half > 0 ? middle - half : b.x, to: half > 0 ? middle + half : b.x + b.width,
      drop: Math.max(0, p.drop), speed: Math.max(1, p.speed), grain: Math.max(0.5, p.grain), shade: Math.min(1, Math.max(0, p.shade)), falling: !!p.falling, coloring: p.coloring as SandFill['coloring'], colors: (p.colors as string[]).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 8), period: Math.max(0.1, p.period), mask: other ? maskOf(other) : null, spin: Math.min(1, Math.max(0, p.spin)), heap: Math.min(1, Math.max(0, p.heap)),
      time: Math.max(0, p.time), seed: p.seed,
    };
    const history = ctx.history;
    if (history) {
      // (The simulation's time runs ahead of the scene's by the Head start, if any.)
      const lead = p.time - history.now;
      fill.pourAt = (time) => {
        const then = history.at(Math.max(0, time - lead));
        const v = Number(then?.params.pour);
        return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fill.pour;
      };
    }
    return { ...geo, shapes: geo.shapes.map((shape) => ({ ...shape, sand: fill })) };
  },
});
