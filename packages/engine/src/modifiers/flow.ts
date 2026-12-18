import type { FlowSpec, Geometry, Vec2 } from '../geometry';
import { bounds } from '../geometry';
import { defineModifier, deg } from '../modifier';
import { polylines } from '../paths';
import type { TargetSpace } from '../spacewalls';

/**
 * Flow: a fluid that carries the next simulation (in svertikGL, a Particles at the end of the stack: ink, smoke,
 * dust), worked out on the GPU. A stream of Speed comes in along Direction and goes around the Obstacles (other
 * objects, by their real outline, as they are now), shedding eddies behind them; Turbulence makes the stream waver
 * as it comes in, Vorticity keeps the eddies turning. The fluid covers a square around this drawing, Reach px
 * out on every side (and, for a Swarm with Depth, as far nearer and further as it flies: Rise leans the stream that way), in Resolution × Resolution cells (it stays put while the obstacles move or change). Catch: how fast what it carries takes its speed. Without the
 * GPU nothing follows it.
 */
export const flow = defineModifier({
  type: 'flow',
  label: 'Flow',
  kind: 'deformer',
  params: {
    obstacles: { type: 'nodes', default: [], label: 'Obstacles', animatable: false, random: false },
    direction: { type: 'angle', default: 90, label: 'Direction' },
    rise: { type: 'angle', default: 0, min: -90, max: 90, label: 'Rise' },
    speed: { type: 'number', default: 120, min: 0, max: 2000, step: 1, unit: 'px/s', label: 'Speed', sliderCurve: 'quadratic' },
    turbulence: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Turbulence', ramp: false },
    vorticity: { type: 'number', default: 0.5, min: 0, max: 3, step: 0.01, label: 'Vorticity', ramp: false },
    catch: { type: 'number', default: 4, min: 0, max: 30, step: 0.1, unit: '1/s', label: 'Catch', ramp: false },
    reach: { type: 'number', default: 600, min: 0, max: 4000, step: 1, unit: 'px', label: 'Reach', ramp: false, group: 'Grid' },
    resolution: { type: 'number', default: 192, min: 32, max: 512, step: 1, label: 'Resolution', ramp: false, animatable: false, group: 'Grid' },
    seed: { type: 'seed', default: 1, label: 'Seed' },
  },
  apply(geo, p, ctx) {
    if (!geo.shapes.length) return geo;
    // What it covers: a square of Resolution cells across, centred on this drawing and Reach further out on every
    // side. It doesn't follow the obstacles, which may move or change (a letter coming apart) inside it: the fluid
    // goes on as it was.
    const others: Geometry[] = [], ids: string[] = [];
    for (const id of new Set(Array.isArray(p.obstacles) ? (p.obstacles as string[]) : [])) { const g = ctx.target?.(id); if (g?.shapes.length) { others.push(g); ids.push(id); } }
    const side = Math.max(1, Math.max(ctx.bounds.width, ctx.bounds.height) + 2 * Math.max(0, p.reach));
    const cols = Math.round(Math.min(512, Math.max(32, p.resolution))), rows = cols;
    const box: [number, number, number, number] = [ctx.bounds.x + ctx.bounds.width / 2 - side / 2, ctx.bounds.y + ctx.bounds.height / 2 - side / 2, side, side];
    const solid = others.length ? rasterize(others, box, cols, rows) : null;
    const a = deg(p.direction), up = deg(p.rise), speed = Math.max(0, p.speed), flat = speed * Math.cos(up);
    const spec: FlowSpec = {
      velocity: [Math.cos(a) * flat, Math.sin(a) * flat], ...(up ? { rise: Math.sin(up) * speed } : {}), turbulence: Math.max(0, Math.min(1, p.turbulence)),
      vorticity: Math.max(0, p.vorticity), catch: Math.max(0, p.catch), seed: p.seed, box, cols, rows, solid,
    };
    const made = new Map<number, FlowSpec>();
    spec.deep = (depth) => {
      const known = made.get(depth);
      if (known) return known;
      const grid = gridInDepth(side, cols, depth), standing = others.map((drawing, i) => ({ drawing, space: ctx.target?.space?.(ids[i]!) ?? null }));
      const deep: FlowSpec = { ...spec, cols: grid.across, rows: grid.across, layers: grid.layers, near: grid.near, solid: standing.length ? rasterizeInDepth(standing, box, grid.across, grid.layers, grid.near) : null };
      made.set(depth, deep);
      return deep;
    };
    return { ...geo, shapes: geo.shapes.map((shape) => ({ ...shape, flow: spec })) };
  },
});

/** Cells a fluid in space takes at most. */
const MOST_CELLS = 2 ** 18;

/** The grid of a fluid in space: cubic cells covering `depth` px on each side of the plane, fewer across when there would be too many. */
export function gridInDepth(side: number, resolution: number, depth: number): { across: number; layers: number; near: number } {
  let across = resolution;
  const layersOf = () => Math.max(6, Math.ceil((2 * depth * across) / side) + 2);
  while (across > 16 && across * across * layersOf() > MOST_CELLS) across--;
  const layers = Math.min(layersOf(), Math.floor(MOST_CELLS / (across * across)));
  return { across, layers, near: (-layers * side) / across / 2 };
}

/** The cells of a fluid in space the obstacles take: a solid's whole body, and any other drawing the layer it stands in. */
export function rasterizeInDepth(standing: { drawing: Geometry; space: TargetSpace | null }[], box: [number, number, number, number], across: number, layers: number, near: number): Uint8Array {
  const out = new Uint8Array(across * across * layers), slab = across * across, cell = box[2] / across;
  for (const { drawing, space } of standing) {
    const faces = space?.triangles?.(4096);
    if (!faces) {
      const k = Math.floor(((space?.z ?? 0) - near) / cell);
      if (k < 0 || k >= layers) continue;
      const flat = rasterize([drawing], box, across, across);
      for (let c = 0; c < slab; c++) if (flat[c]) out[k * slab + c] = 1;
      continue;
    }
    // Where the line through each column of cells goes in and out of it. (A hair off their middle, to miss the corners.)
    const crossings = new Map<number, { z: number; d: number }[]>();
    for (let f = 0; f < faces.length; f += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => (n % 3 === 2 ? faces[f + n]! : (faces[f + n]! - box[n % 3]!) / cell - 0.5 - 0.0137)) as [number, number, number, number, number, number, number, number, number];
      const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(area) < 1e-12) continue;
      for (let j = Math.max(0, Math.ceil(Math.min(ay, by, cy))); j <= Math.min(across - 1, Math.floor(Math.max(ay, by, cy))); j++) {
        for (let i = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); i <= Math.min(across - 1, Math.floor(Math.max(ax, bx, cx))); i++) {
          const u = ((bx - i) * (cy - j) - (by - j) * (cx - i)) / area, v = ((cx - i) * (ay - j) - (cy - j) * (ax - i)) / area, w = 1 - u - v;
          if (u < 0 || v < 0 || w < 0) continue;
          const column = j * across + i, list = crossings.get(column) ?? [];
          if (!list.length) crossings.set(column, list);
          list.push({ z: u * az + v * bz + w * cz, d: area > 0 ? 1 : -1 });
        }
      }
    }
    for (const [column, list] of crossings) {
      list.sort((a, b) => a.z - b.z);
      let wind = 0;
      for (let n = 0; n + 1 < list.length; n++) {
        wind += list[n]!.d;
        if (!wind) continue;
        for (let k = Math.max(0, Math.ceil((list[n]!.z - near) / cell - 0.5)); k <= Math.min(layers - 1, Math.floor((list[n + 1]!.z - near) / cell - 0.5)); k++) out[k * slab + column] = 1;
      }
    }
  }
  return out;
}

/** The cells whose centres the drawings cover (non-zero winding, each drawing's outlines together), 1 row by row. */
export function rasterize(drawings: Geometry[], box: [number, number, number, number], cols: number, rows: number): Uint8Array {
  const out = new Uint8Array(cols * rows);
  const cw = box[2] / cols, ch = box[3] / rows;
  for (const g of drawings) {
    for (const shape of g.shapes) {
      const edges: [Vec2, Vec2][] = [];
      for (const l of polylines({ viewBox: g.viewBox, shapes: [shape] }, 8)) {
        const pts = l.pts;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
          if (a[1] !== b[1]) edges.push([a, b]);
        }
      }
      if (!edges.length) continue;
      const crossings: { x: number; d: number }[] = [];
      for (let j = 0; j < rows; j++) {
        const y = box[1] + (j + 0.5) * ch;
        crossings.length = 0;
        for (const [a, b] of edges) {
          if ((a[1] <= y) === (b[1] <= y)) continue;
          crossings.push({ x: a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]), d: b[1] > a[1] ? 1 : -1 });
        }
        if (!crossings.length) continue;
        crossings.sort((m, n) => m.x - n.x);
        let wind = 0;
        for (let k = 0; k < crossings.length - 1; k++) {
          wind += crossings[k]!.d;
          if (!wind) continue;
          const from = Math.max(0, Math.ceil((crossings[k]!.x - box[0]) / cw - 0.5)), to = Math.min(cols - 1, Math.floor((crossings[k + 1]!.x - box[0]) / cw - 0.5));
          for (let i = from; i <= to; i++) out[j * cols + i] = 1;
        }
      }
    }
  }
  return out;
}
