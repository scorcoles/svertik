import { difference, type MultiPolygon, type Pair } from '../polygon';
import { regionOf, toSubPath } from '../clip';
import { type Shape, type SubPath, type Vec2 } from '../geometry';
import { line } from '../geometry';
import { defineModifier } from '../modifier';
import { noise2D } from '../random';

// Corrupt: the drawing's edge breaks into pixels, as a damaged image does. On a grid of Pixel px, the cells near
// the outline (up to Reach away, outside and inside) go wrong in clumps: outside, a cell appears in a colour of the
// palette; inside, it is either painted over in one or, a Bite share of them, missing (cut out of the drawing).
// Only stretches of the outline are touched (Coverage, in zones of Zone size), and fewer cells the farther from
// it. Cells of one colour in a row are one rectangle, and each colour one shape. Surfaces only: lines pass as
// they are. Evolution moves it all: the zones drift along the outline, come and go, and the cells in them change
// (six times per unit); animate it with the time for a signal that keeps breaking.

/** A cell's own number in 0…1, from where it is and a salt. */
function hash(i: number, j: number, salt: number): number {
  let h = Math.imul(i | 0, 374761393) ^ Math.imul(j | 0, 668265263) ^ Math.imul(salt | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const rect = (x: number, y: number, w: number, h: number): Pair[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const rectPath = (x: number, y: number, w: number, h: number): SubPath => {
  const a: Vec2 = [x, y], b: Vec2 = [x + w, y], c: Vec2 = [x + w, y + h], d: Vec2 = [x, y + h];
  return { start: a, segs: [line(a, b), line(b, c), line(c, d), line(d, a)], closed: true };
};

/** Most cells a drawing is read on: past it the cells grow (as Pixelate's do). */
const MOST = 90000;

export const corrupt = defineModifier({
  type: 'corrupt',
  label: 'Corrupt',
  kind: 'generator',
  family: 'glitch',
  params: {
    pixel: { type: 'number', default: 8, min: 1, max: 200, step: 0.5, unit: 'px', label: 'Pixel', random: [4, 16] },
    reach: { type: 'number', default: 48, min: 0, max: 600, step: 1, unit: 'px', label: 'Reach' },
    amount: { type: 'number', display: 'percent', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Amount' },
    coverage: { type: 'number', display: 'percent', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Coverage' },
    zone: { type: 'number', default: 180, min: 4, max: 2000, step: 1, unit: 'px', label: 'Zone size', ramp: false },
    bite: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Bite' },
    palette: { type: 'palette', default: ['#ff0000', '#00ff00', '#0000ff', '#00ffff', '#ff00ff', '#ffff00'], label: 'Colors', animatable: false },
    evolution: { type: 'number', default: 0, min: 0, max: 1000, step: 0.01, label: 'Evolution', ramp: false },
    seed: { type: 'seed', default: 1 },
  },
  apply(geo, p, ctx) {
    const palette = (Array.isArray(p.palette) ? p.palette : []).filter((c): c is string => typeof c === 'string' && !!c);
    const amount = Math.max(0, Math.min(1, p.amount)), coverage = Math.max(0, Math.min(1, p.coverage));
    if (!(p.pixel >= 0.5) || !(p.reach > 0) || !(amount > 0) || !(coverage > 0) || !geo.shapes.length) return geo;
    const step = Math.max(ctx.resolution, 1e-3);
    // The filled shapes as surfaces: what goes wrong is read on all of them together, each is bitten on its own.
    const surfaces = geo.shapes.map((shape, at) => ({ shape, at, filled: (shape.style.fill ?? 'black') !== 'none' && shape.subpaths.some((sp) => sp.closed) }));
    const filled = surfaces.filter((s) => s.filled);
    if (!filled.length) return geo;
    const whole = regionOf(filled.map((s) => s.shape), step);
    if (!whole.length) return geo;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const poly of whole) for (const [x, y] of poly[0] ?? []) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    if (!(x1 > x0) || !(y1 > y0)) return geo;
    let size = p.pixel;
    const reachOf = () => Math.max(1, Math.round(p.reach / size));
    while (((x1 - x0 + 2 * p.reach) / size) * ((y1 - y0 + 2 * p.reach) / size) > MOST) size *= 1.25;
    const reach = reachOf();
    // The grid starts at the source's corner (it stays put while the drawing changes), `reach` cells around it.
    const ox = ctx.bounds.x, oy = ctx.bounds.y;
    const i0 = Math.floor((x0 - ox) / size) - reach - 1, i1 = Math.ceil((x1 - ox) / size) + reach + 1;
    const j0 = Math.floor((y0 - oy) / size) - reach - 1, j1 = Math.ceil((y1 - oy) / size) + reach + 1;
    const cols = i1 - i0, rows = j1 - j0;
    // Which cells the drawing covers (at their centres): a scanline per row over the surface's rings.
    const inside = new Uint8Array(cols * rows);
    const rings = whole.flat();
    for (let r = 0; r < rows; r++) {
      const y = oy + (j0 + r + 0.5) * size;
      const hits: number[] = [];
      for (const ring of rings) for (let k = 0, q = ring.length - 1; k < ring.length; q = k++) {
        const [xa, ya] = ring[k]!, [xb, yb] = ring[q]!;
        if (yb <= y !== ya <= y) hits.push(xb + ((y - yb) * (xa - xb)) / (ya - yb));
      }
      hits.sort((a, b) => a - b);
      // (The region's rings are already resolved: outer ones and holes alternate along a row.)
      for (let h = 0; h + 1 < hits.length; h += 2) {
        const from = Math.max(0, Math.ceil((hits[h]! - ox) / size - 0.5 - i0)), to = Math.min(cols, Math.ceil((hits[h + 1]! - ox) / size - 0.5 - i0));
        for (let c = from; c < to; c++) inside[r * cols + c] = 1;
      }
    }
    // How many cells each one is from the outline (1: it touches it), outwards and inwards alike, up to `reach`.
    const far = new Uint16Array(cols * rows);
    let front: number[] = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const k = r * cols + c, own = inside[k]!;
      if ((c > 0 && inside[k - 1] !== own) || (c + 1 < cols && inside[k + 1] !== own) || (r > 0 && inside[k - cols] !== own) || (r + 1 < rows && inside[k + cols] !== own)) { far[k] = 1; front.push(k); }
    }
    for (let d = 2; d <= reach && front.length; d++) {
      const next: number[] = [];
      for (const k of front) {
        const c = k % cols, r = (k - c) / cols;
        if (c > 0 && !far[k - 1]) { far[k - 1] = d; next.push(k - 1); }
        if (c + 1 < cols && !far[k + 1]) { far[k + 1] = d; next.push(k + 1); }
        if (r > 0 && !far[k - cols]) { far[k - cols] = d; next.push(k - cols); }
        if (r + 1 < rows && !far[k + cols]) { far[k + cols] = d; next.push(k + cols); }
      }
      front = next;
    }
    // Which go wrong: where the zones' noise is above what Coverage leaves out, fewer the farther from the
    // outline, in clumps (a finer noise) with a cell's own chance on top.
    const seed = Math.round(p.seed), drift = Math.max(0, p.evolution), turn = Math.floor(drift * 6);
    const zones = noise2D(seed * 3 + 11), clumps = noise2D(seed * 5 + 23);
    const zone = Math.max(size, p.zone), grain = size * 3.5;
    const inks = palette.length ? palette : ['#000000'];
    const bite = Math.max(0, Math.min(1, p.bite));
    // By colour, the runs of cells in each row; and the bitten ones, as rectangles to cut out.
    const runs = new Map<string, SubPath[]>();
    const bitten: Pair[][] = [];
    const COLOUR = 1, HOLE = -1;
    for (let r = 0; r < rows; r++) {
      const j = j0 + r, y = oy + j * size;
      let kind = 0, ink = '', from = 0;
      const flush = (to: number) => {
        if (kind === HOLE) bitten.push(rect(ox + (i0 + from) * size, y, (to - from) * size, size));
        else if (kind === COLOUR) { const list = runs.get(ink) ?? []; if (!list.length) runs.set(ink, list); list.push(rectPath(ox + (i0 + from) * size, y, (to - from) * size, size)); }
        kind = 0;
      };
      for (let c = 0; c < cols; c++) {
        const k = r * cols + c, d = far[k]!;
        let now = 0, colour = '';
        if (d) {
          const i = i0 + c, x = ox + (i + 0.5) * size, cy = y + size / 2;
          // (Noise is −1…1, mostly within ±0.5: Coverage 1 lets every stretch in, 0.5 about half of them, 0 none.)
          const open = Math.max(0, Math.min(1, (zones(x / zone + drift * 0.31, cy / zone - drift * 0.23) - (0.5 - coverage) * 1.3) / 0.14 + 0.5));
          if (open > 0) {
            const near = 1 - (d - 1) / reach;
            const chance = amount * open * near;
            const lot = 0.45 * hash(i, j, seed + turn * 31) + 0.55 * Math.max(0, Math.min(1, clumps(x / grain + drift * 1.7, cy / grain + drift * 1.1) * 0.9 + 0.5));
            if (lot < chance) {
              if (inside[k] && hash(i, j, seed + 977) < bite) now = HOLE;
              else { now = COLOUR; colour = inks[Math.floor(hash(i, j, seed + 409 + turn * 13) * inks.length) % inks.length]!; }
            }
          }
        }
        if (now !== kind || (now === COLOUR && colour !== ink)) { flush(c); kind = now; ink = colour; from = c; }
      }
      flush(cols);
    }
    if (!runs.size && !bitten.length) return geo;
    const holes: MultiPolygon = bitten.map((ring) => [ring]);
    const out: Shape[] = [];
    for (const s of surfaces) {
      if (!s.filled || !holes.length) { out.push(s.shape); continue; }
      const cut = difference(regionOf([s.shape], step), holes);
      const subpaths = cut.flatMap((poly) => poly.map(toSubPath)).filter((sp): sp is SubPath => sp !== null);
      if (subpaths.length) out.push({ ...s.shape, subpaths });
    }
    // Each colour, an element (Step, Opacity… treat it separately), over the drawing.
    let n = 0;
    for (const [fill, subpaths] of runs) out.push({ style: { fill, stroke: 'none' }, subpaths, clone: n++ });
    return { viewBox: geo.viewBox, shapes: out };
  },
});
