// The objects under a point of the evaluated document, for a canvas that isn't drawn as SVG paths (svertikGL: the
// editor's canvas, and the players' clicks on objects and Physics bodies): the same answer the SVG's own
// hit-testing gives (a fill inside its outline, a stroke on its line), front first.
import { solidBatchOf, solidOutline } from './solidshape';
import type { Geometry, Shape, SubPath } from './geometry';
import { toPathData } from './render';

interface Zone {
  node: string; path: Path2D; fill: boolean; rule: CanvasFillRule; stroke: number; box: [number, number, number, number];
  /** A small flying copy: within `reach` of it counts too (it is a few pixels across). */
  small?: boolean;
}

/** Copies a batch is still exact for: past these, its box stands for them all. */
const EXPAND_UP_TO = 20000;

let scratch: CanvasRenderingContext2D | null | undefined;
const kept = new WeakMap<Geometry, { places: Places | undefined; zones: Zone[] }>();

/** Where the copies of the GPU's simulations are (a Swarm), by its id: x, y, and two more numbers, per copy. */
export type Places = Map<string, Float32Array>;
type Matrix = readonly [number, number, number, number, number, number];

const boxOf = (subpaths: readonly SubPath[]): [number, number, number, number] => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (p: readonly [number, number]) => { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; };
  for (const sp of subpaths) { add(sp.start); for (const s of sp.segs) { add(s.c1); add(s.c2); add(s.p); } }
  return [x0, y0, x1, y1];
};

function zonesOf(geo: Geometry, places: Places | undefined): Zone[] {
  const found = kept.get(geo);
  if (found && found.places === places) return found.zones;
  const zones: Zone[] = [];
  const placed = (path: Path2D, box: [number, number, number, number], m: Matrix | null): { path: Path2D; box: [number, number, number, number] } => {
    if (!m) return { path, box };
    const moved = new Path2D();
    moved.addPath(path, { a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] });
    const xs = [box[0], box[2], box[0], box[2]].map((x, k) => m[0] * x + m[2] * (k < 2 ? box[1] : box[3]) + m[4]);
    const ys = [box[0], box[2], box[0], box[2]].map((x, k) => m[1] * x + m[3] * (k < 2 ? box[1] : box[3]) + m[5]);
    return { path: moved, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  };
  const add = (shape: Shape, node: string | undefined, at: Matrix | null) => {
    if (!node) return;
    type Batch = { expand?: () => Geometry; flock?: { key: string; count: number }; binding?: { count?: number } };
    const local = shape.local;
    const batch = (shape.batch ?? local?.shape.batch) as Batch | undefined;
    // Particles the GPU runs: where they are born (the emitter), placed as the box that stands for them was. Their
    // particles are too small and too many to be clicked, and the engine's own aren't where the GPU has them.
    const emitter = emitterOf(shape);
    if (emitter) { zones.push({ node, ...placed(emitter.path, emitter.box, at), fill: emitter.fill, rule: 'nonzero', stroke: emitter.fill ? 0 : 12 }); return; }
    // A solid the renderer draws whole: its faces, as they are seen.
    if (solidBatchOf(shape)) { const subpaths = solidOutline(shape); zones.push({ node, ...placed(new Path2D(toPathData({ subpaths, style: {} } as Shape)), boxOf(subpaths), at), fill: true, rule: 'nonzero', stroke: 0 }); return; }
    // Copies the GPU draws, in their object's own coordinates: each of them where it is (a Swarm on the GPU: where
    // the simulation has it), while they are not too many and the object is only placed; else their box.
    if (batch?.expand && !at) {
      const own = local ? (local.tail.some((step) => step.enabled !== false) ? null : local.matrix as unknown as Matrix) : ([1, 0, 0, 1, 0, 0] as const);
      const flown = batch.flock ? places?.get(batch.flock.key) : undefined;
      if (own && (batch.binding?.count ?? batch.flock?.count ?? 0) <= EXPAND_UP_TO && (!batch.flock || flown)) {
        try {
          const copies = batch.expand().shapes;
          if (flown) {
            // Each copy as a disc its own size, around where it flies.
            copies.forEach((copy, k) => {
              const i = copy.clone ?? k;
              if (i * 4 + 1 >= flown.length || !copy.subpaths.length) return;
              const b = boxOf(copy.subpaths), r = Math.max(b[2] - b[0], b[3] - b[1]) / 2, x = flown[i * 4]!, y = flown[i * 4 + 1]!;
              const disc = new Path2D();
              disc.arc(x, y, Math.max(r, 1e-3), 0, Math.PI * 2);
              zones.push({ node: copy.node ?? node, ...placed(disc, [x - r, y - r, x + r, y + r], own), fill: true, rule: 'nonzero', stroke: 0, small: true });
            });
          } else for (const copy of copies) add({ ...copy, batch: undefined, local: undefined }, copy.node ?? node, own);
          return;
        } catch { /* its box then */ }
      }
    }
    if (shape.packed) {
      const { source, matrices } = shape.packed;
      const once = new Path2D(toPathData({ subpaths: source, style: {} } as Shape)), box = boxOf(source);
      for (let i = 0; i + 5 < matrices.length; i += 6) {
        const copy = placed(once, box, [matrices[i]!, matrices[i + 1]!, matrices[i + 2]!, matrices[i + 3]!, matrices[i + 4]!, matrices[i + 5]!]);
        zones.push({ node, ...(at ? placed(copy.path, copy.box, at) : copy), ...paintOf(shape, false) });
      }
      return;
    }
    if (!shape.subpaths.length) return;
    zones.push({ node, ...placed(new Path2D(toPathData(shape)), boxOf(shape.subpaths), at), ...paintOf(shape, !!batch || !!shape.image) });
  };
  for (const shape of geo.shapes) add(shape, shape.node, null);
  kept.set(geo, { places, zones });
  return zones;
}

/** The emitter of a Particles left to the GPU (svertikGL's `particles.ts`), in the document: a disc, box or line. */
function emitterOf(shape: Shape): { path: Path2D; box: [number, number, number, number]; fill: boolean } | null {
  type Spec = { emitter: number; origin: [number, number]; area: [number, number]; size: number; extent: number };
  const batch = shape.batch as { kind?: string; spec?: Spec; outline?: SubPath[] } | undefined;
  if (batch?.kind !== 'particles' || !batch.spec || !batch.outline) return null;
  const m = movedBox(batch.outline, shape.subpaths);
  if (!m) return null;
  const { emitter, origin: [ox, oy], area: [aw, ah] } = batch.spec;
  // A point: as large as a particle, and never less than a few pixels.
  const least = Math.max(6, (batch.spec.size * batch.spec.extent) / 2);
  const local = new Path2D(), w = aw / 2, h = ah / 2;
  if (emitter === 3 && w > 0 && h > 0) local.ellipse(ox, oy, w, h, 0, 0, Math.PI * 2);
  else if (emitter === 2 && w > 0 && h > 0) local.rect(ox - w, oy - h, aw, ah);
  else if (emitter === 1 && w > 0) { local.moveTo(ox - w, oy); local.lineTo(ox + w, oy); }
  else local.arc(ox, oy, least, 0, Math.PI * 2);
  const line = emitter === 1 && w > 0;
  const path = new Path2D();
  path.addPath(local, { a: m[0], b: m[1], c: m[2], d: m[3], e: m[4], f: m[5] });
  const rx = line ? w : emitter >= 2 && w > 0 ? w : least, ry = line ? 0 : emitter >= 2 && h > 0 ? h : least;
  const xs: number[] = [], ys: number[] = [];
  for (const [dx, dy] of [[-rx, -ry], [rx, -ry], [-rx, ry], [rx, ry]] as const) {
    const x = ox + dx, y = oy + dy;
    xs.push(m[0] * x + m[2] * y + m[4]); ys.push(m[1] * x + m[3] * y + m[5]);
  }
  return { path, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], fill: !line };
}

/** How a box drawn as `from` (a closed four-cornered outline) was moved to `to`: the affine that takes one to the other. */
function movedBox(from: readonly SubPath[], to: readonly SubPath[]): Matrix | null {
  const a = from[0], b = to[0];
  if (!a || !b || a.segs.length < 3 || b.segs.length < 3) return null;
  const [x, y] = a.start, w = a.segs[0]!.p[0] - x, h = a.segs[2]!.p[1] - y;
  const p0 = b.start, p1 = b.segs[0]!.p, p3 = b.segs[2]!.p;
  const ax = w ? (p1[0] - p0[0]) / w : 1, ay = w ? (p1[1] - p0[1]) / w : 0;
  const cx = h ? (p3[0] - p0[0]) / h : 0, cy = h ? (p3[1] - p0[1]) / h : 1;
  return [ax, ay, cx, cy, p0[0] - ax * x - cx * y, p0[1] - ay * x - cy * y];
}

function paintOf(shape: Shape, solid: boolean): { fill: boolean; rule: CanvasFillRule; stroke: number } {
  const st = shape.style ?? {};
  const stroke = st.stroke && st.stroke !== 'none' ? Math.max(0, Number(st['stroke-width'] ?? 1) || 0) : 0;
  return { fill: solid || st.fill !== 'none', rule: st['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero', stroke };
}

/**
 * The objects whose drawing is under (x, y), front first, each once. `reach`: how far from a line still counts
 * (document units; a few screen pixels, so a hairline can be clicked). `places`: where the GPU's simulations have
 * their copies, when known (else such a Swarm is its copies' box).
 */
export function objectsAt(geo: Geometry, x: number, y: number, reach = 0, places?: Places): string[] {
  if (scratch === undefined) scratch = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  const ctx = scratch;
  if (!ctx) return [];
  const zones = zonesOf(geo, places), out: string[] = [], seen = new Set<string>();
  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i]!;
    if (seen.has(z.node)) continue;
    const pad = z.stroke ? Math.max(z.stroke / 2, reach) : z.small ? reach : 0;
    if (x < z.box[0] - pad || x > z.box[2] + pad || y < z.box[1] - pad || y > z.box[3] + pad) continue;
    let hit = z.fill && ctx.isPointInPath(z.path, x, y, z.rule);
    if (!hit && z.small) hit = Math.hypot(x - (z.box[0] + z.box[2]) / 2, y - (z.box[1] + z.box[3]) / 2) <= reach + (z.box[2] - z.box[0]) / 2;
    if (!hit && z.stroke) { ctx.lineWidth = Math.max(z.stroke, reach * 2); hit = ctx.isPointInStroke(z.path, x, y); }
    if (hit) { seen.add(z.node); out.push(z.node); }
  }
  return out;
}
