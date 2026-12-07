// The objects under a point of the evaluated document, for a canvas that isn't drawn as SVG paths (svertikGL): the
// same answer the SVG's own hit-testing gives (a fill inside its outline, a stroke on its line), front first.
import { toPathData, type Geometry, type Shape, type SubPath } from '@svertik/engine';

interface Zone { node: string; path: Path2D; fill: boolean; rule: CanvasFillRule; stroke: number; box: [number, number, number, number] }

/** Copies a batch is still exact for: past these, its box stands for them all. */
const EXPAND_UP_TO = 20000;

let scratch: CanvasRenderingContext2D | null | undefined;
const kept = new WeakMap<Geometry, Zone[]>();

const boxOf = (subpaths: readonly SubPath[]): [number, number, number, number] => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (p: readonly [number, number]) => { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; };
  for (const sp of subpaths) { add(sp.start); for (const s of sp.segs) { add(s.c1); add(s.c2); add(s.p); } }
  return [x0, y0, x1, y1];
};

function zonesOf(geo: Geometry): Zone[] {
  const found = kept.get(geo);
  if (found) return found;
  const zones: Zone[] = [];
  const add = (shape: Shape, node: string | undefined) => {
    if (!node) return;
    const batch = shape.batch as { expand?: () => Geometry; flock?: unknown; binding?: { count?: number } } | undefined;
    // Copies the GPU draws: each of them, while they are where the engine put them and not too many; else their box.
    if (batch?.expand && !batch.flock && (batch.binding?.count ?? 0) <= EXPAND_UP_TO) {
      try { for (const copy of batch.expand().shapes) add({ ...copy, batch: undefined }, copy.node ?? node); return; } catch { /* its box then */ }
    }
    if (shape.packed) {
      const { source, matrices } = shape.packed;
      const d = toPathData({ subpaths: source, style: {} } as Shape);
      const [sx0, sy0, sx1, sy1] = boxOf(source);
      const once = new Path2D(d);
      for (let i = 0; i + 5 < matrices.length; i += 6) {
        const m = { a: matrices[i]!, b: matrices[i + 1]!, c: matrices[i + 2]!, d: matrices[i + 3]!, e: matrices[i + 4]!, f: matrices[i + 5]! };
        const path = new Path2D();
        path.addPath(once, m);
        const xs = [sx0, sx1, sx0, sx1].map((x, k) => m.a * x + m.c * (k < 2 ? sy0 : sy1) + m.e), ys = [sx0, sx1, sx0, sx1].map((x, k) => m.b * x + m.d * (k < 2 ? sy0 : sy1) + m.f);
        zones.push({ node, path, ...paintOf(shape, false), box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
      }
      return;
    }
    if (!shape.subpaths.length) return;
    zones.push({ node, path: new Path2D(toPathData(shape)), ...paintOf(shape, !!batch || !!shape.image), box: boxOf(shape.subpaths) });
  };
  for (const shape of geo.shapes) add(shape, shape.node);
  kept.set(geo, zones);
  return zones;
}

function paintOf(shape: Shape, solid: boolean): { fill: boolean; rule: CanvasFillRule; stroke: number } {
  const st = shape.style ?? {};
  const stroke = st.stroke && st.stroke !== 'none' ? Math.max(0, Number(st['stroke-width'] ?? 1) || 0) : 0;
  return { fill: solid || st.fill !== 'none', rule: st['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero', stroke };
}

/**
 * The objects whose drawing is under (x, y), front first, each once. `reach`: how far from a line still counts
 * (document units; a few screen pixels, so a hairline can be clicked).
 */
export function objectsAt(geo: Geometry, x: number, y: number, reach = 0): string[] {
  if (scratch === undefined) scratch = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  const ctx = scratch;
  if (!ctx) return [];
  const zones = zonesOf(geo), out: string[] = [], seen = new Set<string>();
  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i]!;
    if (seen.has(z.node)) continue;
    const pad = z.stroke ? Math.max(z.stroke / 2, reach) : 0;
    if (x < z.box[0] - pad || x > z.box[2] + pad || y < z.box[1] - pad || y > z.box[3] + pad) continue;
    let hit = z.fill && ctx.isPointInPath(z.path, x, y, z.rule);
    if (!hit && z.stroke) { ctx.lineWidth = Math.max(z.stroke, reach * 2); hit = ctx.isPointInStroke(z.path, x, y); }
    if (hit) { seen.add(z.node); out.push(z.node); }
  }
  return out;
}
