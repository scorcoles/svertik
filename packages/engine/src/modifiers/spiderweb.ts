import { figureOf, type Figure } from '../figure-cut';
import { flatten, line, type Cubic, type Geometry, type Shape, type SubPath, type Vec2 } from '../geometry';
import { joined } from '../lines';
import { defineModifier } from '../modifier';
import { rng } from '../random';
import { figures } from './separate';

/** Pieces a thread is cut in to see where it leaves the figure. */
const PIECES = 6;

/** A thread from a to b that bows by `bow` at its middle. */
const thread = (a: Vec2, b: Vec2, bow: Vec2): Cubic => {
  const x = (a[0] + b[0]) / 2 + bow[0] * 2, y = (a[1] + b[1]) / 2 + bow[1] * 2;
  return { c1: [a[0] + (x - a[0]) * 2 / 3, a[1] + (y - a[1]) * 2 / 3], c2: [b[0] + (x - b[0]) * 2 / 3, b[1] + (y - b[1]) * 2 / 3], p: b };
};
const along = (a: Vec2, s: Cubic, t: number): Vec2 => {
  const u = 1 - t, k0 = u * u * u, k1 = 3 * u * u * t, k2 = 3 * u * t * t, k3 = t * t * t;
  return [k0 * a[0] + k1 * s.c1[0] + k2 * s.c2[0] + k3 * s.p[0], k0 * a[1] + k1 * s.c1[1] + k2 * s.c2[1] + k3 * s.p[1]];
};

/** The parts of a thread inside the figure: itself when it is whole, or the runs of it that are. */
function clipped(a: Vec2, s: Cubic, figure: Figure): SubPath[] {
  const least = Math.max(figure.width, figure.height) * 2e-4;
  const { c1, c2, p: b } = s;
  const side = figure.side(Math.min(a[0], c1[0], c2[0], b[0]), Math.min(a[1], c1[1], c2[1], b[1]), Math.max(a[0], c1[0], c2[0], b[0]), Math.max(a[1], c1[1], c2[1], b[1]));
  if (side >= 0) return side ? [{ start: a, segs: [s], closed: false }] : [];
  const runs: Vec2[][] = [];
  let whole = true, from = a;
  for (let i = 1; i <= PIECES; i++) {
    const to = i === PIECES ? s.p : along(a, s, i / PIECES), clear = figure.side(Math.min(from[0], to[0]), Math.min(from[1], to[1]), Math.max(from[0], to[0]), Math.max(from[1], to[1]));
    const parts: [Vec2, Vec2][] = clear < 0 ? figure.parts(from, to, least) : clear ? [[from, to]] : [];
    if (parts.length !== 1 || parts[0]![0] !== from && Math.hypot(parts[0]![0][0] - from[0], parts[0]![0][1] - from[1]) > 1e-6 || Math.hypot(parts[0]![1][0] - to[0], parts[0]![1][1] - to[1]) > 1e-6) whole = false;
    for (const [p, q] of parts) {
      const last = runs[runs.length - 1], end = last?.[last.length - 1];
      if (end && Math.hypot(end[0] - p[0], end[1] - p[1]) < 1e-6) last!.push(q);
      else runs.push([p, q]);
    }
    from = to;
  }
  if (whole) return [{ start: a, segs: [s], closed: false }];
  return runs.map((run) => ({ start: run[0]!, segs: run.slice(1).map((q, i) => line(run[i]!, q)), closed: false }));
}

/** How far along a ray the figure ends (its furthest outline), 0 when the ray misses it. */
function reach(c: Vec2, d: Vec2, polys: Vec2[][]): number {
  let far = 0;
  for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p = poly[j]!, q = poly[i]!;
    const u = (p[0] - c[0]) * d[1] - (p[1] - c[1]) * d[0], v = (q[0] - c[0]) * d[1] - (q[1] - c[1]) * d[0];
    if (u > 0 === v > 0) continue;
    const k = u / (u - v);
    far = Math.max(far, (p[0] + (q[0] - p[0]) * k - c[0]) * d[0] + (p[1] + (q[1] - p[1]) * k - c[1]) * d[1]);
  }
  return far;
}

/**
 * Spins a web inside each closed figure, every thread an element. Orb: spokes out of a centre to the outline and a
 * spiral across them, each stretch bowed towards the centre by Sag. Tangle: threads from side to side and from one
 * another, hanging by Sag.
 */
export const spiderweb = defineModifier({
  type: 'spiderweb', label: 'Spider Web', kind: 'generator', family: 'utils',
  params: {
    web: { type: 'enum', default: 'orb', options: ['orb', 'tangle'] as const, label: 'Type', animatable: false },
    spokes: { type: 'number', default: 18, min: 3, max: 64, step: 1, label: 'Spokes', ramp: false, random: [10, 30], showIf: { web: ['orb'] } },
    turns: { type: 'number', default: 12, min: 1, max: 40, step: 1, label: 'Turns', ramp: false, random: [6, 20], showIf: { web: ['orb'] } },
    threads: { type: 'number', default: 80, min: 2, max: 400, step: 1, label: 'Threads', ramp: false, random: [40, 160], showIf: { web: ['tangle'] } },
    sag: { type: 'number', display: 'percent', default: 0.12, min: 0, max: 0.5, step: 0.01, label: 'Sag', ramp: false },
    irregularity: { type: 'number', display: 'percent', default: 0.25, min: 0, max: 1, step: 0.01, label: 'Irregularity', ramp: false },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'Center', showIf: { web: ['orb'] } },
    seed: { type: 'seed', default: 1, label: 'Seed' },
  },
  apply(geo, p, ctx): Geometry {
    const output: Shape[] = [];
    const uneven = Math.max(0, Math.min(1, p.irregularity)), sag = Math.max(0, p.sag);
    let index = 0;
    for (const source of geo.shapes) for (const contours of figures(source)) {
      const polys = contours.filter((sp) => sp.closed).map((sp) => flatten(sp, Math.max(2, Math.min(8, Math.ceil(200 / sp.segs.length)))));
      if (!polys.length) continue;
      const rand = rng(Math.round(p.seed) * 7919 + index++ * 104729);
      const figure = figureOf(polys);
      if (!figure) continue;
      const painted = source.style.stroke && source.style.stroke !== 'none';
      const stroke = painted ? source.style.stroke! : source.style.fill && source.style.fill !== 'none' ? source.style.fill : '#333333';
      const style = { ...source.style, fill: 'none', stroke, 'stroke-width': painted ? source.style['stroke-width'] ?? '1.5' : '1.5' };
      const add = (a: Vec2, s: Cubic): SubPath[] => {
        const subpaths = clipped(a, s, figure);
        if (subpaths.length) output.push({ ...source, style, subpaths, clone: output.length });
        return subpaths;
      };
      if (p.web === 'tangle') tangle(polys, Math.max(2, Math.min(400, Math.round(p.threads))), sag, uneven, rand, add);
      else orb([figure.x + figure.width * p.center[0], figure.y + figure.height * p.center[1]], polys, Math.max(3, Math.min(64, Math.round(p.spokes))), Math.max(1, Math.min(40, Math.round(p.turns))), sag, uneven, rand, add);
    }
    // (Hundreds of lines nothing else tells apart: one shape, one draw.)
    return { viewBox: geo.viewBox, shapes: ctx.last ? joined(output) : output };
  },
});

type Add = (a: Vec2, s: Cubic) => SubPath[];

function orb(c: Vec2, polys: Vec2[][], spokes: number, turns: number, sag: number, uneven: number, rand: () => number, add: Add): void {
  const step = (Math.PI * 2) / spokes;
  const rays = Array.from({ length: spokes }, (_, i) => {
    const a = -Math.PI / 2 + (i + (rand() - 0.5) * 0.8 * uneven) * step, d: Vec2 = [Math.cos(a), Math.sin(a)];
    return { d, length: reach(c, d, polys) };
  });
  const at = (i: number, t: number): Vec2 => { const { d, length } = rays[i % spokes]!; return [c[0] + d[0] * length * t, c[1] + d[1] * length * t]; };
  for (let i = 0; i < spokes; i++) if (rays[i]!.length > 0) add(c, line(c, at(i, 1)));
  const across = (i: number, t0: number, t1: number, bow: number) => {
    if (!(rays[i % spokes]!.length > 0 && rays[(i + 1) % spokes]!.length > 0)) return;
    const a = at(i, t0), b = at(i + 1, t1), mx = (a[0] + b[0]) / 2 - c[0], my = (a[1] + b[1]) / 2 - c[1];
    const far = Math.hypot(mx, my), deep = Math.min(far * 0.8, Math.hypot(b[0] - a[0], b[1] - a[1]) * bow);
    add(a, thread(a, b, far > 1e-9 ? [-mx / far * deep, -my / far * deep] : [0, 0]));
  };
  // The spiral, from near the centre to short of the edge: each knot a little off its place, the same for both its threads.
  const total = spokes * turns, pitch = 0.88 / turns;
  const knots = Array.from({ length: total + 1 }, (_, k) => 0.06 + 0.88 * (k / total) + (rand() - 0.5) * 0.8 * uneven * pitch);
  for (let k = 0; k < total; k++) across(k % spokes, Math.max(0.02, knots[k]!), Math.max(0.02, knots[k + 1]!), sag);
  // The frame that holds it, from spoke to spoke.
  for (let i = 0; i < spokes; i++) across(i, 0.999, 0.999, sag * 0.5);
}

function tangle(polys: Vec2[][], threads: number, sag: number, uneven: number, rand: () => number, add: Add): void {
  // The outline by its length, to hang threads evenly from it.
  const sides: { a: Vec2; b: Vec2; to: number }[] = [];
  let length = 0;
  for (const poly of polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) sides.push({ a: poly[j]!, b: poly[i]!, to: (length += Math.hypot(poly[i]![0] - poly[j]![0], poly[i]![1] - poly[j]![1])) });
  if (!(length > 0)) return;
  const edge = (t: number): Vec2 => {
    const want = (((t % 1) + 1) % 1) * length;
    let lo = 0, hi = sides.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sides[mid]!.to < want) lo = mid + 1; else hi = mid; }
    const { a, b, to } = sides[lo]!, own = Math.hypot(b[0] - a[0], b[1] - a[1]), k = own > 0 ? 1 - (to - want) / own : 0;
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  };
  const spun: SubPath[] = [];
  for (let i = 0; i < threads; i++) {
    // Regular: one after another round the outline, to the far side. Irregular: from anywhere to anywhere.
    const from = i / threads + (rand() - 0.5) * uneven, to = from + 0.5 + (rand() - 0.5) * (0.3 + 0.6 * uneven), tie = rand(), where = rand(), which = rand();
    const a = edge(from), other = spun[Math.floor(which * spun.length)];
    let b = edge(to);
    // Some hang from a thread already there.
    if (other && i > threads * 0.2 && tie < 0.6) {
      const n = other.segs.length, s = Math.min(n - 1, Math.floor(where * n));
      b = along(s ? other.segs[s - 1]!.p : other.start, other.segs[s]!, where * n - s);
    }
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (span < 1e-6) continue;
    spun.push(...add(a, thread(a, b, [0, span * sag * (0.5 + rand())])));
  }
}
