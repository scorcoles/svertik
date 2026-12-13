import type { FlowSpec, Geometry, Vec2 } from '../geometry';
import { bounds } from '../geometry';
import { defineModifier, deg } from '../modifier';
import { polylines } from '../paths';

/**
 * Flow: a fluid that carries the next simulation (in svertikGL, a Particles at the end of the stack: ink, smoke,
 * dust), worked out on the GPU. A stream of Speed comes in along Direction and goes around the Obstacles (other
 * objects, by their real outline, as they are now), shedding eddies behind them; Turbulence makes the stream waver
 * as it comes in, Vorticity keeps the eddies turning. The fluid covers a square around this drawing, Reach px
 * out on every side, in Resolution × Resolution cells (it stays put while the obstacles move or change). Catch: how fast what it carries takes its speed. Without the
 * GPU nothing follows it.
 */
export const flow = defineModifier({
  type: 'flow',
  label: 'Flow',
  kind: 'deformer',
  params: {
    obstacles: { type: 'nodes', default: [], label: 'Obstacles', animatable: false, random: false },
    direction: { type: 'angle', default: 90, label: 'Direction' },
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
    const others: Geometry[] = [];
    for (const id of new Set(Array.isArray(p.obstacles) ? (p.obstacles as string[]) : [])) { const g = ctx.target?.(id); if (g?.shapes.length) others.push(g); }
    const side = Math.max(1, Math.max(ctx.bounds.width, ctx.bounds.height) + 2 * Math.max(0, p.reach));
    const cols = Math.round(Math.min(512, Math.max(32, p.resolution))), rows = cols;
    const box: [number, number, number, number] = [ctx.bounds.x + ctx.bounds.width / 2 - side / 2, ctx.bounds.y + ctx.bounds.height / 2 - side / 2, side, side];
    const solid = others.length ? rasterize(others, box, cols, rows) : null;
    const a = deg(p.direction);
    const spec: FlowSpec = {
      velocity: [Math.cos(a) * Math.max(0, p.speed), Math.sin(a) * Math.max(0, p.speed)], turbulence: Math.max(0, Math.min(1, p.turbulence)),
      vorticity: Math.max(0, p.vorticity), catch: Math.max(0, p.catch), seed: p.seed, box, cols, rows, solid,
    };
    return { ...geo, shapes: geo.shapes.map((shape) => ({ ...shape, flow: spec })) };
  },
});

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
