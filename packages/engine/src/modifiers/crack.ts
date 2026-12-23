import { difference, intersection, type MultiPolygon, type Pair } from '../polygon';
import { regionOf, toSubPath } from '../clip';
import { flatten, insidePolygons, line, type Geometry, type Shape, type SubPath, type Vec2 } from '../geometry';
import { band } from './damage';
import { defineModifier, fromFraction } from '../modifier';
import { rng } from '../random';
import { crackedSolid } from '../solidcrack';
import { allFaces, isOneSolid, showSolid } from '../solidshape';
import { IDENTITY, multiply, translate } from '../matrix';

interface Branch {
  points: Vec2[];
  /** "Time" of each point: steps from the impact. Used to grow the crack. */
  times: number[];
}

/**
 * Fractures filled shapes either with branching lines from an impact or with edge-to-edge slices.
 * - cut: cut out as gaps of `width` px;
 * - shatter: cut out, and each loose piece moves away from the impact `separation` px (each piece, an element).
 * `growth` trims by "time", so animating it grows the crack without changing its drawing.
 * Polygons pattern: the shape breaks into pieces of up to `sides` sides, `size` px across by the impact point and
 * `grading` times larger far from it. `growth` is how far the break has got.
 * Break vector (`extent: "vector"`, from the impact point towards `to`), for Impact and Polygons: the break goes that
 * way and not all around, within `fan` degrees around the vector, and no further than its end. Impact cracks fan out
 * along it; in Polygons, what lies outside stays whole, one piece.
 * A solid breaks into `pieces` solid pieces, with insides of their own (solidcrack.ts), whatever the pattern.
 */
export const crack = defineModifier({
  type: 'crack',
  label: 'Crack',
  kind: 'generator',
  params: {
    mode: { type: 'enum', default: 'cut', options: ['cut', 'shatter'] as const, animatable: false },
    pattern: { type: 'enum', default: 'impact', options: ['impact', 'slices', 'polygons'] as const, label: 'Pattern', animatable: false, in3d: 'flat' },
    pieces: { type: 'number', default: 14, min: 2, max: 64, step: 1, ramp: false, label: 'Pieces', in3d: 'solid' },
    growth: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01 },
    cracks: { type: 'number', default: 5, min: 1, max: 16, step: 1, ramp: false, showIf: { pattern: ['impact'] }, in3d: 'flat' },
    length: { type: 'number', default: 0.6, min: 0, max: 2, step: 0.01, unit: 'fraction', showIf: { pattern: ['impact'] }, in3d: 'flat' },
    branching: { type: 'number', display: 'percent', default: 0.35, min: 0, max: 1, step: 0.01, showIf: { pattern: ['impact'] }, in3d: 'flat' },
    spread: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Spread', showIf: { pattern: ['impact'] }, in3d: 'flat' },
    jagged: { type: 'number', display: 'percent', default: 0.4, min: 0, max: 1, step: 0.01, showIf: { pattern: ['impact'] }, in3d: 'flat' },
    width: { type: 'number', default: 1, min: 0, max: 10, step: 0.1, unit: 'px', ramp: false },
    separation: { type: 'number', default: 6, min: 0, max: 80, step: 0.5, unit: 'px', group: 'Shatter', label: 'Separation', showIf: { mode: ['shatter'] } },
    variation: { type: 'number', display: 'percent', default: 0.4, min: 0, max: 1, step: 0.01, group: 'Shatter', label: 'Variation', showIf: { mode: ['shatter'] } },
    slices: { type: 'number', default: 5, min: 1, max: 16, step: 1, ramp: false, label: 'Count', group: 'Slices', showIf: { pattern: ['slices'] }, in3d: 'flat' },
    angle: { type: 'angle', default: 0, label: 'Angle', group: 'Slices', showIf: { pattern: ['slices'] }, in3d: 'flat' },
    angleVariation: { type: 'angle', default: 24, label: 'Variation', group: 'Slices', showIf: { pattern: ['slices'] }, in3d: 'flat' },
    sides: { type: 'number', default: 3, min: 3, max: 8, step: 1, ramp: false, label: 'Sides', group: 'Polygons', showIf: { pattern: ['polygons'] }, in3d: 'flat' },
    size: { type: 'number', default: 28, min: 4, max: 400, step: 1, unit: 'px', label: 'Size', group: 'Polygons', showIf: { pattern: ['polygons'] }, in3d: 'flat' },
    grading: { type: 'number', default: 4, min: 1, max: 12, step: 0.1, label: 'Grading', group: 'Polygons', showIf: { pattern: ['polygons'] }, in3d: 'flat' },
    impact: { type: 'point', default: [0.4, 0.35], unit: 'fraction', group: 'Impact', label: 'Point', showIf: { pattern: ['impact', 'polygons'] }, in3d: 'flat' },
    extent: { type: 'enum', default: 'whole', options: ['whole', 'vector'] as const, group: 'Impact', label: 'Break', animatable: false, showIf: { pattern: ['impact', 'polygons'] }, in3d: 'flat' },
    to: { type: 'point', default: [0.75, 0.6], unit: 'fraction', group: 'Impact', label: 'Towards', from: 'impact', showIf: { pattern: ['impact', 'polygons'], extent: ['vector'] }, in3d: 'flat' },
    fan: { type: 'number', default: 90, min: 0, max: 360, step: 1, unit: '°', group: 'Impact', label: 'Opening', showIf: { pattern: ['impact', 'polygons'], extent: ['vector'] }, in3d: 'flat' },
    seed: { type: 'seed', default: 1 },
  },
  apply(geo, p, ctx) {
    const solid = geo.solid3d?.shapes === geo.shapes ? geo.solid3d : undefined;
    if (solid) {
      const thrown = p.mode === 'shatter' ? Math.max(0, p.separation) : 0;
      // (Broken from the start, its pieces where they were: it doesn't stop to be cut the moment it opens.)
      const pieces = crackedSolid(solid, Math.round(p.pieces), p.seed, Math.max(0, p.width) * p.growth, thrown * p.growth, p.variation);
      if (!pieces?.length) return geo;
      // (Without a renderer that draws solids whole, the faces of them all together, sorted as one.)
      if (!isOneSolid(geo)) { const { copies: _c, bends: _b, body: _d, uvs: _u, ...rest } = pieces[0]!; return showSolid(geo.viewBox, { ...rest, faces: pieces.flatMap((one, k) => allFaces(one).map((f) => ({ ...f, copy: k }))) }, ctx.light, false); }
      const made = pieces.map((one) => showSolid(geo.viewBox, one, ctx.light, true));
      made.forEach((one, k) => one.shapes.forEach((shape) => { shape.clone = k; }));
      return { ...geo, shapes: made.flatMap((one) => one.shapes), solid3d: undefined, solids3d: made.map((one) => one.solid3d!) };
    }
    const b = ctx.bounds;
    const size = Math.max(b.width, b.height);
    if (size === 0 || (p.pattern === 'impact' && (p.cracks < 1 || p.length <= 0)) || (p.pattern === 'slices' && p.slices < 1)) return geo;

    if (p.pattern === 'polygons') return shards(geo, p, b, fromFraction(b, p.impact), fromFraction(b, p.to), ctx.resolution);
    // The break vector: which way the cracks go, how wide they fan and how far they get.
    const towards = fromFraction(b, p.to);
    const aimed = p.extent === 'vector' && Math.hypot(towards[0] - b.x - p.impact[0] * b.width, towards[1] - b.y - p.impact[1] * b.height) > 1e-6;

    // Crackable area: the filled shapes; if there are none, the drawing's box.
    const filled = geo.shapes.filter((s) => (s.style.fill ?? 'black') !== 'none');
    const polys = filled.length
      ? filled.flatMap((s) => s.subpaths.filter((sp) => sp.closed).map((sp) => flatten(sp)))
      : [[[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]] as Vec2[]];
    const inside = (pt: Vec2) => insidePolygons(polys, pt);

    // If the impact lands in a gap (between letters, for instance), the nearest point with material is used.
    let origin: [number, number] = p.pattern === 'impact' ? fromFraction(b, p.impact) : [b.x + b.width / 2, b.y + b.height / 2];
    if (p.pattern === 'impact' && !inside(origin)) {
      const found = nearestInside(origin, inside, size);
      if (!found) return geo;
      origin = [found[0], found[1]];
    }
    // Impact cracks carry on across gaps (they cut where there is material), up to a margin around the drawing.
    const box = { x0: b.x - size * 0.05, y0: b.y - size * 0.05, x1: b.x + b.width + size * 0.05, y1: b.y + b.height + size * 0.05 };
    const within = (q: Vec2) => q[0] >= box.x0 && q[0] <= box.x1 && q[1] >= box.y0 && q[1] <= box.y1;
    const maxRadius = Math.max(
      Math.hypot(origin[0] - b.x, origin[1] - b.y),
      Math.hypot(origin[0] - b.x - b.width, origin[1] - b.y),
      Math.hypot(origin[0] - b.x - b.width, origin[1] - b.y - b.height),
      Math.hypot(origin[0] - b.x, origin[1] - b.y - b.height),
      1,
    );

    const rand = rng(p.seed);
    const step = size * 0.025;
    // In shatter, cracks run until they leave the object: so it always breaks into pieces.
    const branches: Branch[] = [];

    if (p.pattern === 'slices') {
      const count = Math.round(p.slices);
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      const corners: Vec2[] = [[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]];
      for (let i = 0; i < count; i++) {
        const angle = p.angle + (rand() * 2 - 1) * p.angleVariation;
        const a = (angle * Math.PI) / 180;
        const dir: Vec2 = [Math.cos(a), Math.sin(a)];
        const normal: Vec2 = [-dir[1], dir[0]];
        const projections = corners.map(([x, y]) => (x - cx) * normal[0] + (y - cy) * normal[1]);
        const lo = Math.min(...projections), hi = Math.max(...projections);
        const offset = lo + ((i + 1) / (count + 1)) * (hi - lo);
        const anchor: Vec2 = [cx + normal[0] * offset, cy + normal[1] * offset];
        const clipped = lineThroughBounds(anchor, dir, b);
        if (clipped) branches.push({ points: clipped, times: [0, 1] });
      }
    } else {
      const maxSteps = p.mode === 'shatter' ? Math.ceil((3 * size) / step) : Math.max(1, Math.round((aimed ? Math.hypot(towards[0] - origin[0], towards[1] - origin[1]) : p.length * size) / step));
      const aim = Math.atan2(towards[1] - origin[1], towards[0] - origin[0]), fan = (Math.max(0, Math.min(360, p.fan)) * Math.PI) / 180;

      const grow = (start: Vec2, startTime: number, angle: number, steps: number, depth: number) => {
        const br: Branch = { points: [start], times: [startTime] };
        branches.push(br);
        let a = angle;
        let pt = start;
        for (let k = 1; k <= steps; k++) {
          a += (rand() - 0.5) * p.jagged * 1.4;
          const d = step * (0.6 + rand() * 0.8);
          const next: Vec2 = [pt[0] + Math.cos(a) * d, pt[1] + Math.sin(a) * d];
          const branchRoll = rand();
          const sideRoll = rand();
          const lenRoll = rand();
          if (!within(next)) break;
          br.points.push(next);
          br.times.push(startTime + k);
          pt = next;
          const radial = Math.max(0, Math.min(1, Math.hypot(pt[0] - origin[0], pt[1] - origin[1]) / maxRadius));
          const exponent = (1 - p.spread) * 4;
          const density = exponent === 0 ? 1 : Math.pow(1 - radial, exponent) * (exponent + 1);
          if (depth < 3 && branchRoll < Math.min(1, p.branching * 0.25 * density)) {
            const turn = (sideRoll < 0.5 ? -1 : 1) * (0.4 + lenRoll * 0.6);
            grow(pt, startTime + k, a + turn, Math.round((steps - k) * (0.3 + lenRoll * 0.4)), depth + 1);
          }
        }
      };

      const n = Math.round(p.cracks);
      for (let i = 0; i < n; i++) {
        const turn = rand() - 0.5;
        const angle = aimed ? aim + ((i + 0.5) / n - 0.5) * fan + turn * (fan / n) : (i / n) * Math.PI * 2 + turn * (Math.PI / n);
        grow(origin, 0, angle, Math.round(maxSteps * (0.6 + rand() * 0.4)), 0);
      }
    }

    // Trimming by growth.
    const tMax = Math.max(1, ...branches.flatMap((br) => br.times));
    const limit = p.growth * tMax;
    const subpaths: SubPath[] = [];
    for (const br of branches) {
      const pts: Vec2[] = [];
      for (let i = 0; i < br.points.length; i++) {
        const t = br.times[i]!;
        if (t <= limit) { pts.push(br.points[i]!); continue; }
        // Last segment, halfway.
        if (i > 0) {
          const t0 = br.times[i - 1]!;
          const f = (limit - t0) / (t - t0);
          const a = br.points[i - 1]!;
          const c = br.points[i]!;
          if (f > 0) pts.push([a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f]);
        }
        break;
      }
      if (pts.length < 2) continue;
      subpaths.push({ start: pts[0]!, segs: pts.slice(1).map((q, i) => line(pts[i]!, q)), closed: false });
    }
    if (!subpaths.length) return geo;

    return cut(geo, subpaths, p, origin, ctx.resolution);
  },
});

/** Cuts the fracture lines (bands of `width`) out of the filled shapes; in shatter, separates the pieces. */
function cut(geo: Geometry, lines: SubPath[], p: { mode: string; width: number; separation: number; variation: number; seed: number }, origin: Vec2, resolution: number): Geometry {
  const rand = rngLike(p.seed);
  const holes: MultiPolygon = lines.map((sp) => {
    const pts: Vec2[] = [sp.start, ...sp.segs.map((g) => g.p)];
    return [band(pts, Math.max(0.2, p.width), 0.6, rand)];
  });
  const step = Math.max(resolution, 1e-3);
  const out: Shape[] = [];
  let piece = 0;
  for (const s of geo.shapes) {
    if ((s.style.fill ?? 'black') === 'none') {
      out.push(s);
      continue;
    }
    const r = regionOf([s], step);
    if (!r.length) continue;
    let rest: MultiPolygon;
    try {
      rest = difference(r, holes);
    } catch {
      out.push(s);
      continue;
    }
    for (const poly of rest) {
      let pl = poly;
      let tx = 0, ty = 0;
      if (p.mode === 'shatter' && p.separation > 0) {
        // Each piece, moving away from the impact (from its centre), slightly at random.
        const ring = poly[0]!;
        const cx = ring.reduce((a, q) => a + q[0], 0) / ring.length, cy = ring.reduce((a, q) => a + q[1], 0) / ring.length;
        const dx = cx - origin[0], dy = cy - origin[1];
        const d = Math.hypot(dx, dy) || 1;
        const k = p.separation * (1 - p.variation + rand() * p.variation * 2);
        tx = (dx / d) * k; ty = (dy / d) * k;
        pl = poly.map((rg) => rg.map(([x, y]) => [x + tx, y + ty] as Pair));
      }
      const subpaths = pl.map(toSubPath).filter((x) => x !== null);
      if (subpaths.length) out.push({ ...s, subpaths, clone: piece++, ...(tx || ty ? { patternTransform: multiply(translate(tx, ty), s.patternTransform ?? IDENTITY) } : {}) });
    }
  }
  return { viewBox: geo.viewBox, shapes: out };
}

/** The point with material nearest to `q` (in a spiral, up to `size`). */
function nearestInside(q: Vec2, inside: (q: Vec2) => boolean, size: number): Vec2 | null {
  for (let r = size * 0.01; r < size; r *= 1.25) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const c: Vec2 = [q[0] + Math.cos(a) * r, q[1] + Math.sin(a) * r];
      if (inside(c)) return c;
    }
  }
  return null;
}

/** Intersects an infinite line with the bounds rectangle, in point order along `direction`. */
function lineThroughBounds(origin: Vec2, direction: Vec2, b: { x: number; y: number; width: number; height: number }): [Vec2, Vec2] | null {
  let lo = -Infinity, hi = Infinity;
  for (const [o, d, min, max] of [[origin[0], direction[0], b.x, b.x + b.width], [origin[1], direction[1], b.y, b.y + b.height]] as const) {
    if (Math.abs(d) < 1e-12) {
      if (o < min || o > max) return null;
      continue;
    }
    const t0 = (min - o) / d, t1 = (max - o) / d;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi - lo < 1e-6) return null;
  return [[origin[0] + direction[0] * lo, origin[1] + direction[1] * lo], [origin[0] + direction[0] * hi, origin[1] + direction[1] * hi]];
}

const rngLike = (seed: number) => rng(seed * 7919 + 13);

// ── Polygons: pieces of up to N sides, small by the impact and larger away from it.

/** The part of a convex polygon where (q − at) · normal ≤ 0. */
function halfPlane(poly: Pair[], at: Pair, normal: Pair): Pair[] {
  const out: Pair[] = [];
  const side = (q: Pair) => (q[0] - at[0]) * normal[0] + (q[1] - at[1]) * normal[1];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, c = poly[(i + 1) % poly.length]!;
    const da = side(a), dc = side(c);
    if (da <= 0) out.push(a);
    if (da <= 0 !== dc <= 0) { const f = da / (da - dc); out.push([a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f]); }
  }
  return out;
}

const middle = (poly: Pair[]): Pair => [poly.reduce((a, q) => a + q[0], 0) / poly.length, poly.reduce((a, q) => a + q[1], 0) / poly.length];

/** Most sites the break is made of: with a very small Size on a large drawing, the pieces grow. */
const MOST_SITES = 900;

interface ShardParams { mode: string; sides: number; size: number; grading: number; growth: number; width: number; separation: number; variation: number; extent: string; fan: number; seed: number }

function shards(geo: Geometry, p: ShardParams, b: { x: number; y: number; width: number; height: number }, origin: Vec2, to: Vec2, resolution: number): Geometry {
  const rand = rng(p.seed * 3571 + 7);
  const directed = p.extent === 'vector';
  const vx = to[0] - origin[0], vy = to[1] - origin[1];
  const far = Math.max(Math.hypot(origin[0] - b.x, origin[1] - b.y), Math.hypot(origin[0] - b.x - b.width, origin[1] - b.y), Math.hypot(origin[0] - b.x - b.width, origin[1] - b.y - b.height), Math.hypot(origin[0] - b.x, origin[1] - b.y - b.height));
  const reach = directed ? Math.hypot(vx, vy) : far;
  if (!(reach > 1e-6) || !(p.growth > 0)) return geo;
  const sides = Math.max(3, Math.min(8, Math.round(p.sides)));
  // (Four sides: every triangle between sites gives three pieces, so the sites go further apart.)
  let smallest = Math.max(2, p.size) * (sides === 4 ? 1.6 : 1);
  // How far the break has to get to reach a point (0 at the impact, 1 at the vector's end or the farthest corner).
  // With a vector: along it, and only within its opening (never: outside it), but for what touches the impact itself.
  const spread = Math.cos((Math.max(0, Math.min(360, p.fan)) * Math.PI) / 360);
  const along = (q: Pair) => {
    const dx = q[0] - origin[0], dy = q[1] - origin[1], d = Math.hypot(dx, dy);
    if (!directed) return d / reach;
    const ahead = (dx * vx + dy * vy) / reach;
    return d > smallest * 1.5 && ahead < d * spread - 1e-9 ? Infinity : Math.max(0, ahead) / reach;
  };
  const grading = Math.max(1, p.grading);
  const spacing = (q: Pair) => smallest * (1 + (grading - 1) * Math.min(1.5, Math.hypot(q[0] - origin[0], q[1] - origin[1]) / reach));
  // Sites by dart throwing: none closer to another than the spacing there. Around the drawing too, so the cells on
  // its edge are closed by their neighbours.
  const pad = smallest * grading;
  const x0 = b.x - pad, y0 = b.y - pad, w = b.width + pad * 2, h = b.height + pad * 2;
  let sites: Pair[] = [];
  for (let round = 0; round < 6; round++) {
    // (The box's corners first: the triangles between sites then cover all of it.)
    sites = [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]];
    let missed = 0;
    for (let tries = 0; tries < 16000 && sites.length <= MOST_SITES && missed < 500; tries++) {
      const q: Pair = [x0 + rand() * w, y0 + rand() * h];
      const gap = spacing(q) * 0.85, gap2 = gap * gap;
      let free = true;
      for (const s of sites) if ((s[0] - q[0]) ** 2 + (s[1] - q[1]) ** 2 < gap2) { free = false; break; }
      if (free) { sites.push(q); missed = 0; } else missed++;
    }
    if (sites.length <= MOST_SITES) break;
    smallest *= 1.3;
  }
  if (sites.length < 2) return geo;
  // Each site's cell: the box cut by the bisector with every other site, nearest first, until they are too far to cut.
  // (With Sides at 3 the pieces are the triangles between neighbouring sites; at 4, those cut in three; with more,
  // the cells themselves.)
  const limit = Math.min(1, p.growth);
  const pieces: { poly: Pair[]; t: number }[] = [];
  for (const [i, s] of sites.entries()) {
    const others = sites.map((o, j) => ({ o, j, d: j === i ? Infinity : Math.hypot(o[0] - s[0], o[1] - s[1]) })).sort((a, c) => a.d - c.d);
    let tried = 0;
    let cell: Pair[] = [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]];
    for (const { o, d } of others) {
      if (!cell.length) break;
      let radius = 0;
      for (const q of cell) radius = Math.max(radius, Math.hypot(q[0] - s[0], q[1] - s[1]));
      if (d / 2 > radius) break;
      tried++;
      cell = halfPlane(cell, [(s[0] + o[0]) / 2, (s[1] + o[1]) / 2], [o[0] - s[0], o[1] - s[1]]);
    }
    if (cell.length < 3) continue;
    if (sides <= 4) {
      // Triangles: the sites joined to their neighbours (each corner of a cell is where three cells meet, and
      // those three sites are a triangle): well-shaped ones, not the slivers of a cell cut corner to corner.
      for (const v of cell) {
        const far = Math.hypot(v[0] - s[0], v[1] - s[1]), slack = Math.max(1e-6, far * 1e-6);
        const met: number[] = [];
        for (let k = 0; k < tried; k++) if (Math.abs(Math.hypot(v[0] - others[k]!.o[0], v[1] - others[k]!.o[1]) - far) < slack) met.push(others[k]!.j);
        // (Once per triangle: from its first site. A corner on the box has no three sites.)
        if (met.length >= 2 && i < Math.min(...met)) for (let k = 0; k + 1 < met.length; k++) {
          const a = s, c = sites[met[k]!]!, e = sites[met[k + 1]!]!;
          if (sides === 3) { pieces.push({ poly: [a, c, e], t: 0 }); continue; }
          // Four sides: the triangle cut from its middle to the middle of each side, a four-sided piece per corner
          // (they fit those of the triangles next to it, which share those middles).
          const mid = (u: Pair, v2: Pair): Pair => [(u[0] + v2[0]) / 2, (u[1] + v2[1]) / 2];
          const o: Pair = [(a[0] + c[0] + e[0]) / 3, (a[1] + c[1] + e[1]) / 3];
          const ac = mid(a, c), ce = mid(c, e), ea = mid(e, a);
          pieces.push({ poly: [a, ac, o, ea], t: 0 }, { poly: [c, ce, o, ac], t: 0 }, { poly: [e, ea, o, ce], t: 0 });
        }
      }
      continue;
    }
    // Five sides or more: the cells themselves. One with more sides than asked is split by a chord between two
    // of its corners, into parts as even as they can be (a hexagon at five: two four-sided parts, not a triangle).
    let rest = cell;
    while (rest.length > sides) {
      const from = Math.floor(rand() * rest.length);
      const turned = [...rest.slice(from), ...rest.slice(0, from)];
      const take = Math.min(sides, Math.max(4, Math.ceil((rest.length + 2) / 2)));
      pieces.push({ poly: turned.slice(0, take), t: 0 });
      rest = [turned[0]!, ...turned.slice(take - 1)];
    }
    pieces.push({ poly: rest, t: 0 });
  }
  // Only what the break has reached is loose; the pieces in order from the impact (Range, Stagger, Step… follow it).
  for (const piece of pieces) piece.t = along(middle(piece.poly));
  const loose = pieces.filter((piece) => piece.t <= limit).sort((a, c) => a.t - c.t);
  if (!loose.length) return geo;
  const inset = Math.max(0, p.width) / 2;
  const move = rngLike(p.seed);
  const step = Math.max(resolution, 1e-3);
  const out: Shape[] = [];
  let n = 0;
  for (const s of geo.shapes) {
    if ((s.style.fill ?? 'black') === 'none') { out.push(s); continue; }
    const r = regionOf([s], step);
    if (!r.length) continue;
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const poly of r) for (const [x, y] of poly[0] ?? []) { if (x < bx0) bx0 = x; if (y < by0) by0 = y; if (x > bx1) bx1 = x; if (y > by1) by1 = y; }
    try {
      for (const { poly } of loose) {
        if (!poly.some(([x, y]) => x >= bx0 && x <= bx1 && y >= by0 && y <= by1) && !(poly.some(([x]) => x < bx0) && poly.some(([x]) => x > bx1))) continue;
        let ring = poly;
        if (inset > 0) {
          const c = middle(poly);
          for (let k = 0; k < poly.length && ring.length; k++) {
            const a = poly[k]!, e = poly[(k + 1) % poly.length]!;
            let nx = e[1] - a[1], ny = a[0] - e[0];
            const len = Math.hypot(nx, ny) || 1;
            nx /= len; ny /= len;
            if ((c[0] - a[0]) * nx + (c[1] - a[1]) * ny > 0) { nx = -nx; ny = -ny; }
            ring = halfPlane(ring, [a[0] - nx * inset, a[1] - ny * inset], [nx, ny]);
          }
          if (ring.length < 3) continue;
        }
        for (const part of intersection(r, [[...ring, ring[0]!]])) {
          let pl = part, tx = 0, ty = 0;
          if (p.mode === 'shatter' && p.separation > 0) {
            const c = middle(part[0]!);
            const dx = c[0] - origin[0], dy = c[1] - origin[1];
            const d = Math.hypot(dx, dy) || 1;
            const k = p.separation * (1 - p.variation + move() * p.variation * 2);
            tx = (dx / d) * k; ty = (dy / d) * k;
            pl = part.map((rg) => rg.map(([x, y]) => [x + tx, y + ty] as Pair));
          }
          const subpaths = pl.map(toSubPath).filter((x) => x !== null);
          if (subpaths.length) out.push({ ...s, subpaths, clone: n++, ...(tx || ty ? { patternTransform: multiply(translate(tx, ty), s.patternTransform ?? IDENTITY) } : {}) });
        }
      }
      // What the break has not reached, in one piece (the loose ones a hair larger, so no sliver is left between):
      // the last element, after every loose piece, so a Range or a Stagger that fades along the order leaves it be.
      {
        const taken: MultiPolygon = loose.map(({ poly }) => { const c = middle(poly); return [[...poly, poly[0]!].map(([x, y]) => [c[0] + (x - c[0]) * 1.0005, c[1] + (y - c[1]) * 1.0005] as Pair)]; });
        const subpaths = difference(r, taken).flatMap((poly) => poly.map(toSubPath)).filter((x) => x !== null);
        if (subpaths.length) out.push({ ...s, subpaths, clone: n++ });
      }
    } catch {
      out.push(s);
    }
  }
  return { viewBox: geo.viewBox, shapes: out };
}
