// Glitch: broken-signal distortion, in separate pieces that combine (each one only does its own thing):
// - Slices: horizontal bands; a few of them shift left or right;
// - Blocks: macroblocks of broken compression that move, repeat their neighbour or come out empty;
// - Scanlines: thin lines cut out, evenly or crowding about a height, rolling;
// - Streaks: rows of the drawing dragged sideways (pixel drag);
// - RGB Split: a filter that splits the picture's colour channels, jumping at moments or by rows.
// Filled shapes are cut as surfaces; stroke-only ones (no fill), as lines.
import { difference, intersection, type MultiPolygon, type Pair, type Polygon } from '../polygon';
import { regionOf, toSubPath } from '../clip';
import { bounds, flatten, line, type Geometry, type Shape, type Vec2 } from '../geometry';
import { defineModifier, deg } from '../modifier';
import { rng } from '../random';
import { glitchMoment, rgbJump, rgbShift } from '../glitch-signal';

/** Each filled shape, as a surface (with its box); the others, left out. */
function regions(geo: Geometry, resolution: number) {
  const step = Math.max(resolution, 1e-3);
  return geo.shapes
    .filter((s) => (s.style.fill ?? 'black') !== 'none' && !isLine(s))
    .map((shape) => ({ shape, poly: regionOf([shape], step) }))
    .filter((x) => x.poly.length)
    .map((x) => ({ ...x, box: boxOf(x.poly) }));
}
type Piece = ReturnType<typeof regions>[number];

// ── Strokes without fill: polylines clipped with rectangles.

/** A line: stroked and either unfilled or with no closed path at all (a <line> has no surface). */
const isLine = (s: Shape) =>
  !!s.style.stroke && s.style.stroke !== 'none' && ((s.style.fill ?? 'black') === 'none' || s.subpaths.every((sp) => !sp.closed));

interface LinePiece {
  shape: Shape;
  lines: Vec2[][];
  box: Box;
  /** Not cut yet: the original shape is returned (with its curves). */
  whole: boolean;
}
function linePieces(geo: Geometry): LinePiece[] {
  return geo.shapes.filter(isLine).map((shape) => {
    const lines = shape.subpaths.map((sp) => {
      const pts = flatten(sp, 16);
      if (sp.closed) pts.push(sp.start);
      return pts;
    }).filter((l) => l.length > 1);
    return { shape, lines, box: boxOfLines(lines), whole: true };
  }).filter((x) => x.lines.length);
}
function boxOfLines(lines: Vec2[][]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const l of lines) for (const [x, y] of l) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/** Splits each polyline into the parts inside and outside a box (Liang–Barsky, segment by segment). */
function clipLines(lines: Vec2[][], r: Box): { inside: Vec2[][]; outside: Vec2[][] } {
  const inside: Vec2[][] = [], outside: Vec2[][] = [];
  const at = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const y1 = r.y + r.h;
  const x1 = r.x + r.w;
  for (const pts of lines) {
    let run: Vec2[] | null = null;
    let runIn = false;
    const push = (q: Vec2, isIn: boolean) => {
      if (!run || runIn !== isIn) {
        const last: Vec2 | undefined = run ? run[run.length - 1] : undefined;
        if (run && run.length > 1) (runIn ? inside : outside).push(run);
        run = last ? [last, q] : [q];
        runIn = isIn;
      } else run.push(q);
    };
    // The four sides of the clip, without building an array per segment: this runs once per
    // segment and per band, and a band only touches a sliver of the drawing.
    let t0 = 0, t1 = 1;
    const side = (pp: number, q: number) => {
      if (pp === 0) {
        if (q < 0) (t0 = 1), (t1 = 0);
      } else {
        const t = q / pp;
        if (pp < 0) t0 = Math.max(t0, t);
        else t1 = Math.min(t1, t);
      }
    };
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!, b = pts[i + 1]!;
      // A segment with both ends on the same side of the band is out, whole (it is the case of
      // almost every segment of a band: they only cross the others).
      if ((a[1] < r.y && b[1] < r.y) || (a[1] > y1 && b[1] > y1)) {
        if (i === 0) push(a, false);
        push(b, false);
        continue;
      }
      const dx = b[0] - a[0], dy = b[1] - a[1];
      t0 = 0;
      t1 = 1;
      side(-dx, a[0] - r.x);
      side(dx, x1 - a[0]);
      side(-dy, a[1] - r.y);
      side(dy, y1 - a[1]);
      if (i === 0) push(a, t0 <= 0 && t1 >= 0 && t0 <= t1);
      if (t0 < t1) {
        if (t0 > 0) push(at(a, b, t0), false), push(at(a, b, t0), true);
        if (t1 < 1) push(at(a, b, t1), true), push(at(a, b, t1), false);
        push(b, t1 >= 1);
      } else push(b, false);
    }
    const last = run as Vec2[] | null;
    if (last && last.length > 1) (runIn ? inside : outside).push(last);
  }
  const real = (l: Vec2[]) => l.some((q, i) => i > 0 && Math.hypot(q[0] - l[0]![0], q[1] - l[0]![1]) > 1e-9);
  return { inside: inside.filter(real), outside: outside.filter(real) };
}
const moveLines = (lines: Vec2[][], dx: number, dy: number): Vec2[][] => lines.map((l) => l.map(([x, y]) => [x + dx, y + dy] as Vec2));
function lineShape(lp: LinePiece, extra: Partial<Shape> = {}): Shape | null {
  if (lp.whole) return { ...lp.shape, ...extra };
  const subpaths = lp.lines.map((l) => ({ start: l[0]!, segs: l.slice(1).map((q, i) => line(l[i]!, q)), closed: false }));
  return subpaths.length ? { ...lp.shape, subpaths, ...extra } : null;
}
const toShape = (pc: Piece, poly: MultiPolygon, extra: Partial<Shape> = {}): Shape | null => {
  const subpaths = poly.flatMap((pl) => pl.map(toSubPath)).filter((x) => x !== null);
  return subpaths.length ? { ...pc.shape, subpaths, ...extra } : null;
};

export const slices = defineModifier({
  type: 'slices',
  label: 'Slices',
  kind: 'generator',
  family: 'glitch',
  params: {
    count: { type: 'number', default: 14, min: 1, max: 60, step: 1, ramp: false, label: 'Count' },
    chance: { type: 'number', display: 'percent', default: 0.45, min: 0, max: 1, step: 0.01, label: 'Shifted' },
    shift: { type: 'number', default: 0.05, min: 0, max: 0.4, step: 0.005, unit: 'fraction', label: 'Shift' },
    seed: { type: 'seed', default: 1 },
  },
  apply(geo, p, ctx) {
    const b = bounds(geo);
    if (b.width <= 0 || b.height <= 0) return geo;
    const size = Math.max(b.width, b.height);
    const rand = rng(p.seed);
    // Cortes: alturas desiguales (unas finas, otras gruesas).
    const n = Math.max(1, Math.round(p.count));
    const weights = Array.from({ length: n }, () => 0.2 + rand() ** 2 * 2);
    const total = weights.reduce((s, x) => s + x, 0);
    const cuts = [b.y];
    for (const w of weights) cuts.push(cuts[cuts.length - 1]! + (w / total) * b.height);
    cuts[cuts.length - 1] = b.y + b.height + 1e-6;
    const dx = weights.map(() => (rand() < p.chance ? (rand() * 2 - 1) * p.shift * size : 0));
    const out: Shape[] = [];
    for (const pc of regions(geo, ctx.resolution)) {
      for (let i = 0; i < n; i++) {
        if (cuts[i + 1]! < pc.box.y || cuts[i]! > pc.box.y + pc.box.h) continue;
        const cut = intersection(pc.poly, [rect(b.x - size, cuts[i]!, b.width + 2 * size, cuts[i + 1]! - cuts[i]!)]);
        // Each band, an element (Step, Color… treat it separately).
        const sh = cut.length && toShape(pc, dx[i] ? move(cut, dx[i]!, 0) : cut, { clone: i });
        if (sh) out.push(sh);
      }
    }
    for (const lp of linePieces(geo)) {
      for (let i = 0; i < n; i++) {
        if (cuts[i + 1]! < lp.box.y || cuts[i]! > lp.box.y + lp.box.h) continue;
        const { inside } = clipLines(lp.lines, { x: b.x - size, y: cuts[i]!, w: b.width + 2 * size, h: cuts[i + 1]! - cuts[i]! });
        const sh = inside.length && lineShape({ ...lp, lines: dx[i] ? moveLines(inside, dx[i]!, 0) : inside, whole: false }, { clone: i });
        if (sh) out.push(sh);
      }
    }
    return out.length ? { viewBox: geo.viewBox, shapes: out } : geo;
  },
});

const RATE = { type: 'number', default: 0, min: 0, max: 30, step: 0.5, unit: '/s', label: 'Rate', ramp: false } as const;
const TIME = { type: 'number', default: 0, defaultExpr: 'scene.time', min: 0, step: 0.01, unit: 's', label: 'Time', random: false, group: 'Advanced' } as const;

/**
 * Broken video compression: blocks on a grid of macroblocks (Grid, px), in a few rows when Clustering is high (a
 * line of the signal that failed). A block moves sideways (Shift), repeats the block beside it (Repeat: the smear
 * of a lost frame) or comes out empty (Empty).
 */
export const blocks = defineModifier({
  type: 'blocks',
  label: 'Blocks',
  kind: 'generator',
  family: 'glitch',
  params: {
    count: { type: 'number', default: 14, min: 1, max: 200, step: 1, ramp: false, label: 'Count' },
    grid: { type: 'number', default: 16, min: 2, max: 128, step: 1, unit: 'px', label: 'Grid', ramp: false },
    size: { type: 'number', default: 4, min: 1, max: 24, step: 1, label: 'Size', ramp: false },
    cluster: { type: 'number', display: 'percent', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Clustering', ramp: false },
    shift: { type: 'number', default: 48, min: 0, max: 800, step: 1, unit: 'px', label: 'Shift' },
    repeat: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Repeat', ramp: false },
    empty: { type: 'number', display: 'percent', default: 0.15, min: 0, max: 1, step: 0.01, label: 'Empty', ramp: false },
    rate: RATE,
    seed: { type: 'seed', default: 1 },
    time: { ...TIME, idleWhen: { rate: 0 } },
  },
  apply(geo, p, ctx) {
    const b = bounds(geo);
    if (b.width <= 0 || b.height <= 0) return geo;
    const rand = rng(p.seed * 7919 + glitchMoment(p.time, p.rate) * 104729);
    const g = Math.max(2, p.grid);
    const cols = Math.max(1, Math.ceil(b.width / g)), rowsAll = Math.max(1, Math.ceil(b.height / g));
    const count = Math.max(1, Math.round(p.count));
    // The rows the blocks fall in: all of them with no clustering, down to one or two with full clustering.
    const nRows = Math.max(1, Math.round(rowsAll + (Math.min(rowsAll, 1 + count / 6) - rowsAll) * Math.max(0, Math.min(1, p.cluster))));
    const rows = Array.from({ length: nRows }, () => Math.floor(rand() * rowsAll));
    let pieces: (Piece | null)[] = regions(geo, ctx.resolution);
    let lines: (LinePiece | null)[] = linePieces(geo);
    if (!pieces.length && !lines.length) return geo;
    // What comes out of a block is kept apart, so later blocks don't cut it again.
    const placedPieces: Piece[] = [];
    const placedLines: LinePiece[] = [];
    const cut = (B: Box, keep: (inside: MultiPolygon, pc: Piece) => void, keepLines: (inside: Vec2[][], lp: LinePiece) => void) => {
      const R: Polygon = [rect(B.x, B.y, B.w, B.h)];
      pieces = pieces.map((pc) => {
        if (!pc || !overlaps(pc.box, B)) return pc;
        const inside = intersection(pc.poly, R);
        if (!inside.length) return pc;
        keep(inside, pc);
        const rest = difference(pc.poly, R);
        return rest.length ? { ...pc, poly: rest, box: boxOf(rest) } : null;
      });
      lines = lines.map((lp) => {
        if (!lp || !overlaps(lp.box, B)) return lp;
        const { inside, outside } = clipLines(lp.lines, B);
        if (!inside.length) return lp;
        keepLines(inside, lp);
        return outside.length ? { ...lp, lines: outside, box: boxOfLines(outside), whole: false } : null;
      });
    };
    const takeFrom = (B: Box, dx: number, dy: number) => {
      // What lies in B now, moved by (dx, dy): read before B itself is cut.
      const R: Polygon = [rect(B.x, B.y, B.w, B.h)];
      for (const pc of pieces) {
        if (!pc || !overlaps(pc.box, B)) continue;
        const inside = intersection(pc.poly, R);
        if (inside.length) placedPieces.push({ ...pc, poly: move(inside, dx, dy), box: boxOf(move(inside, dx, dy)) });
      }
      for (const lp of lines) {
        if (!lp || !overlaps(lp.box, B)) continue;
        const { inside } = clipLines(lp.lines, B);
        if (inside.length) { const moved = moveLines(inside, dx, dy); placedLines.push({ ...lp, lines: moved, box: boxOfLines(moved), whole: false }); }
      }
    };
    for (let k = 0; k < count; k++) {
      const w = 1 + Math.floor(rand() * Math.max(1, p.size)), h = 1 + Math.floor(rand() * Math.max(1, p.size / 3));
      const row = rows[Math.floor(rand() * rows.length)]!, col = Math.floor(rand() * cols);
      const B: Box = { x: b.x + col * g, y: b.y + row * g, w: w * g, h: h * g };
      const roll = rand();
      if (roll < p.empty) cut(B, () => {}, () => {});
      else if (roll < p.empty + p.repeat) {
        // The block beside it (left or right) shown here instead.
        const side = rand() < 0.5 ? -1 : 1;
        const from: Box = { ...B, x: B.x + side * B.w };
        cut(B, () => {}, () => {});
        takeFrom(from, -side * B.w, 0);
      } else {
        const ox = Math.round(((rand() < 0.5 ? -1 : 1) * p.shift * (0.4 + rand() * 0.6)) / g) * g;
        cut(B, (inside, pc) => { const m = move(inside, ox, 0); placedPieces.push({ ...pc, poly: m, box: boxOf(m) }); },
          (inside, lp) => { const m = moveLines(inside, ox, 0); placedLines.push({ ...lp, lines: m, box: boxOfLines(m), whole: false }); });
      }
    }
    const out = [
      ...[...pieces.filter((pc): pc is Piece => !!pc), ...placedPieces].map((pc) => toShape(pc, pc.poly)),
      ...[...lines.filter((lp): lp is LinePiece => !!lp), ...placedLines].map((lp) => lineShape(lp)),
    ].filter((sh): sh is Shape => !!sh);
    return { viewBox: geo.viewBox, shapes: out };
  },
});

/** Where line `u` (0–1, evenly spaced) goes once the lines crowd about `c` by `focus`, along `curve`. */
function crowd(u: number, c: number, focus: number, curve: string): number {
  const f = Math.max(0, Math.min(1, focus));
  if (f <= 0) return u;
  const side = u < c ? c : 1 - c;
  if (side <= 0) return u;
  const s = Math.abs(u - c) / side;
  const shaped = curve === 'sine' ? 1 - Math.cos((s * Math.PI) / 2) : curve === 'expo' ? (2 ** (8 * s) - 1) / 255 : s ** 3;
  const t = s + (shaped - s) * f;
  return c + Math.sign(u - c) * t * side;
}

/**
 * Thin lines cut out of the drawing, at Angle. Center and Focus crowd them about a height (Curve: how they thin
 * out from there), Width variation makes them thicker where they crowd, Roll runs them through (px/s).
 */
export const scanlines = defineModifier({
  type: 'scanlines',
  label: 'Scanlines',
  kind: 'generator',
  family: 'glitch',
  params: {
    count: { type: 'number', default: 80, min: 1, max: 400, step: 1, ramp: false, label: 'Count' },
    width: { type: 'number', default: 1, min: 0.1, max: 12, step: 0.05, unit: 'px', label: 'Width' },
    angle: { type: 'angle', default: 0, label: 'Angle', ramp: false },
    center: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Center' },
    focus: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Focus' },
    curve: { type: 'enum', default: 'power', options: ['power', 'sine', 'expo'] as const, label: 'Curve', animatable: false },
    widthVariation: { type: 'number', display: 'percent', default: 0, min: 0, max: 1, step: 0.01, label: 'Width variation', ramp: false },
    roll: { type: 'number', default: 0, min: -500, max: 500, step: 1, unit: 'px/s', label: 'Roll' },
    time: { ...TIME, idleWhen: { roll: 0 } },
  },
  apply(geo, p, ctx) {
    const b0 = bounds(geo);
    if (b0.width <= 0 || b0.height <= 0) return geo;
    // Worked out with the lines level: the drawing turned by −Angle about its centre, cut, turned back.
    const cx = b0.x + b0.width / 2, cy = b0.y + b0.height / 2, a = deg(p.angle);
    const turn = (m: MultiPolygon, t: number) => m.map((poly) => poly.map((ring) => ring.map(([x, y]) => rotateAbout([x, y], cx, cy, t) as Pair)));
    const turnLines = (ls: Vec2[][], t: number) => ls.map((l) => l.map((q) => rotateAbout(q, cx, cy, t)));
    const pieces = regions(geo, ctx.resolution).map((pc) => { const poly = turn(pc.poly, -a); return { ...pc, poly, box: boxOf(poly) }; });
    const strokes = linePieces(geo).map((lp) => { const ls = turnLines(lp.lines, -a); return { ...lp, lines: ls, box: boxOfLines(ls) }; });
    const all = [...pieces.map((pc) => pc.box), ...strokes.map((lp) => lp.box)];
    if (!all.length) return geo;
    const y0 = Math.min(...all.map((q) => q.y)), y1 = Math.max(...all.map((q) => q.y + q.h)), H = y1 - y0;
    if (!(H > 0)) return geo;
    // Between lines there is at least as much drawing as gap, on average.
    const m = Math.max(1, Math.min(Math.round(p.count), Math.floor(H / (2 * p.width))));
    const roll = (p.roll * p.time) / H;
    const at = Array.from({ length: m }, (_, i) => crowd((((i + 0.5) / m + roll) % 1 + 1) % 1, p.center, p.focus, p.curve)).sort((u, v) => u - v);
    const bars: Box[] = at.map((u, i) => {
      const gap = ((at[Math.min(m - 1, i + 1)]! - at[Math.max(0, i - 1)]!) / (i > 0 && i < m - 1 ? 2 : 1)) || 1 / m;
      const k = 1 + (Math.max(0.3, Math.min(3, 1 / m / gap)) - 1) * p.widthVariation;
      // Never more than most of the gap around it, so crowded lines stay lines.
      const w = Math.min(p.width * k, Math.max(p.width * 0.3, 0.6 * gap * H));
      return { x: -1e7, y: y0 + u * H - w / 2, w: 2e7, h: w };
    });
    const out: Shape[] = [];
    for (const pc of pieces) {
      const hit = bars.filter((r) => r.y <= pc.box.y + pc.box.h && r.y + r.h >= pc.box.y).map((r) => [rect(pc.box.x - 1, r.y, pc.box.w + 2, r.h)] as Polygon);
      const sh = toShape(pc, turn(hit.length ? difference(pc.poly, hit) : pc.poly, a));
      if (sh) out.push(sh);
    }
    for (const lp of strokes) {
      let rest = lp.lines;
      for (const r of bars) if (r.y <= lp.box.y + lp.box.h && r.y + r.h >= lp.box.y) rest = clipLines(rest, { x: lp.box.x - 1, y: r.y, w: lp.box.w + 2, h: r.h }).outside;
      const sh = rest.length && lineShape({ ...lp, lines: turnLines(rest, a), whole: false });
      if (sh) out.push(sh);
    }
    return { viewBox: geo.viewBox, shapes: out };
  },
});
const rotateAbout = ([x, y]: Vec2, cx: number, cy: number, t: number): Vec2 => {
  const c = Math.cos(t), s = Math.sin(t);
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c];
};

/**
 * Pixel drag: in thin rows (Height, varied by Height variation) the drawing is dragged sideways, as a broken frame
 * stretches its last column of pixels: from a column inside the row (From › Inside) or from the drawing's edge,
 * Length px towards Direction, fading (Fade) over Steps bands. What lay under the drag in that row is gone.
 * Filled shapes only; lines are left as they are.
 */
export const streaks = defineModifier({
  type: 'streaks',
  label: 'Streaks',
  kind: 'generator',
  family: 'glitch',
  params: {
    count: { type: 'number', default: 8, min: 1, max: 80, step: 1, ramp: false, label: 'Count' },
    height: { type: 'number', default: 4, min: 0.5, max: 60, step: 0.5, unit: 'px', label: 'Height' },
    heightVariation: { type: 'number', display: 'percent', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Height variation', ramp: false },
    length: { type: 'number', default: 160, min: 0, max: 2000, step: 1, unit: 'px', label: 'Length' },
    direction: { type: 'enum', default: 'right', options: ['right', 'left', 'both'] as const, label: 'Direction', animatable: false },
    from: { type: 'enum', default: 'inside', options: ['inside', 'edge'] as const, label: 'From', animatable: false },
    fade: { type: 'number', display: 'percent', default: 0.7, min: 0, max: 1, step: 0.01, label: 'Fade', ramp: false },
    steps: { type: 'number', default: 6, min: 1, max: 24, step: 1, label: 'Steps', ramp: false },
    rate: RATE,
    seed: { type: 'seed', default: 1 },
    time: { ...TIME, idleWhen: { rate: 0 } },
  },
  apply(geo, p, ctx) {
    const b = bounds(geo);
    if (b.width <= 0 || b.height <= 0) return geo;
    const rand = rng(p.seed * 7919 + glitchMoment(p.time, p.rate) * 104729);
    let pieces: (Piece | null)[] = regions(geo, ctx.resolution);
    if (!pieces.length) return geo;
    const smears: Shape[] = [];
    const steps = Math.max(1, Math.round(p.steps));
    for (let k = 0; k < Math.round(p.count); k++) {
      const h = Math.max(0.5, p.height * (1 - p.heightVariation * rand()));
      const y = b.y + rand() * Math.max(0, b.height - h);
      const dir = p.direction === 'left' ? -1 : p.direction === 'right' ? 1 : rand() < 0.5 ? -1 : 1;
      const band: Polygon = [rect(b.x - 1, y, b.width + 2, h)];
      // The row as it is: each piece's part of it, and where the row's drawing ends on the dragged side.
      const parts = pieces.flatMap((pc) => (pc && pc.box.y <= y + h && pc.box.y + pc.box.h >= y ? [{ pc, slice: intersection(pc.poly, band) }] : [])).filter((q) => q.slice.length);
      if (!parts.length) continue;
      const boxes = parts.map((q) => boxOf(q.slice));
      const lo = Math.min(...boxes.map((q) => q.x)), hi = Math.max(...boxes.map((q) => q.x + q.w));
      const x0 = p.from === 'edge' ? (dir > 0 ? hi : lo) : lo + rand() * (hi - lo);
      // The column dragged: the thinnest strip of the row at x0 (on its inner side).
      const strip = Math.max(0.5, Math.min(2, (hi - lo) / 50));
      const column: Polygon = [rect(dir > 0 ? x0 - strip : x0, y, strip, h)];
      const cols = parts.map((q) => ({ pc: q.pc, col: intersection(q.slice, column) })).filter((q) => q.col.length);
      // What the drag covers is gone from the row.
      const covered: Polygon = [rect(dir > 0 ? x0 : x0 - p.length, y, p.length, h)];
      pieces = pieces.map((pc) => {
        if (!pc || !overlaps(pc.box, boxOf([covered]))) return pc;
        const rest = difference(pc.poly, covered);
        return rest.length ? { ...pc, poly: rest, box: boxOf(rest) } : null;
      });
      // The column stretched over Length, in Steps bands that fade out.
      for (const { pc, col } of cols) {
        for (let i = 0; i < steps; i++) {
          const a0 = (i / steps) * p.length, a1 = ((i + 1) / steps) * p.length;
          const stretched = col.map((poly) => poly.map((ring) => ring.map(([x, yy]) => {
            const t = dir > 0 ? (x - (x0 - strip)) / strip : (x0 + strip - x) / strip;
            return [x0 + dir * (a0 + t * (a1 - a0)), yy] as Pair;
          })));
          const opacity = Math.max(0, 1 - p.fade * (i + 0.5) / steps);
          const sh = opacity > 0.01 && toShape(pc, stretched);
          if (sh) smears.push({ ...sh, style: { ...sh.style, opacity: String(Number(sh.style.opacity ?? 1) * opacity) } });
        }
      }
    }
    const kept = pieces.filter((pc): pc is Piece => !!pc).map((pc) => toShape(pc, pc.poly)).filter((sh): sh is Shape => !!sh);
    const lines = geo.shapes.filter(isLine);
    return { viewBox: geo.viewBox, shapes: [...kept, ...lines, ...smears] };
  },
});

type Box = { x: number; y: number; w: number; h: number };
function boxOf(m: MultiPolygon): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of m) for (const [x, y] of poly[0] ?? []) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
const overlaps = (a: Box, b: Box) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
const rect = (x: number, y: number, w: number, h: number): Pair[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
const move = (m: MultiPolygon, dx: number, dy: number): MultiPolygon => m.map((poly) => poly.map((ring) => ring.map(([x, y]) => [x + dx, y + dy] as Pair)));

/**
 * The picture split into its red, green and blue channels: red shifted one way along Angle, blue the other, green
 * in place, added back (screen; on a light background the CMY plates, multiplied). Jitter jumps further at some
 * moments (Chance, Rate a second); with Band, rows of that height jump on their own.
 */
export const rgbsplit = defineModifier({
  type: 'rgbsplit',
  label: 'RGB Split',
  kind: 'filter',
  family: 'glitch',
  params: {
    distance: { type: 'number', default: 4, min: 0, max: 100, step: 0.5, unit: 'px', label: 'Distance' },
    angle: { type: 'angle', default: 0, label: 'Angle', ramp: false },
    jitter: { type: 'number', default: 0, min: 0, max: 200, step: 0.5, unit: 'px', label: 'Jitter' },
    chance: { type: 'number', display: 'percent', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Chance', ramp: false },
    rate: { ...RATE, default: 8 },
    band: { type: 'number', default: 0, min: 0, max: 400, step: 1, unit: 'px', label: 'Band', ramp: false },
    background: { type: 'enum', default: 'dark', options: ['dark', 'light'] as const, label: 'Background', animatable: false },
    seed: { type: 'seed', default: 1 },
    time: { ...TIME, idleWhen: { jitter: 0 } },
  },
  apply: (geo) => geo,
  filterPad: (p) => Math.max(0, p.distance) + Math.max(0, p.jitter) + 2,
  filter: (p, { input, out, id }, place) => {
    const d = rgbShift(p);
    const turn = ((p.angle + place.rotation) * Math.PI) / 180, ux = Math.cos(turn), uy = Math.sin(turn);
    const light = p.background === 'light';
    const keep = (k: number) => [0, 1, 2].map((row) => (row === k ? `${row === 0 ? 1 : 0} ${row === 1 ? 1 : 0} ${row === 2 ? 1 : 0} 0 0` : `0 0 0 0 ${light ? 1 : 0}`)).join(' ') + ' 0 0 0 1 0';
    const f = (v: number) => String(Math.round(v * 1000) / 1000);
    let bands = '', most = 0;
    if (p.band > 0 && p.jitter > 0) {
      // A map of rows: each row's jump as a colour (red: along x, green: along y, 0.5 none), read by both plates.
      const [x, y, w, h] = place.region, step = Math.max(1, p.band), w0 = glitchMoment(p.time, p.rate);
      const k0 = Math.floor(y / step), k1 = Math.min(k0 + 400, Math.ceil((y + h) / step));
      most = p.jitter;
      let rows = '';
      for (let k = k0; k < k1; k++) {
        const e = rgbJump(k, w0, p);
        if (!e) continue;
        const r = 50 + (50 * ux * e) / most, g = 50 + (50 * uy * e) / most;
        rows += `<rect x="0" y="${f(k * step - y)}" width="${f(w)}" height="${f(step)}" fill="rgb(${f(r)}%,${f(g)}%,50%)"/>`;
      }
      const map = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(Math.min(2048, w))}" height="${Math.ceil(Math.min(2048, h))}" viewBox="0 0 ${f(w)} ${f(h)}" preserveAspectRatio="none"><rect width="100%" height="100%" fill="rgb(50%,50%,50%)"/>${rows}</svg>`;
      bands = `<feImage href="data:image/svg+xml;utf8,${encodeURIComponent(map)}" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" preserveAspectRatio="none" result="${id}-bands"/>`;
    }
    // A plate: channel k shifted by `sign` × the split (and, with Band, its row's jump).
    const plate = (k: number, sign: number) => {
      const moved = `<feColorMatrix in="${input}" type="matrix" values="${keep(k)}" result="${id}-c${k}"/>` +
        `<feOffset in="${id}-c${k}" dx="${f(sign * ux * d)}" dy="${f(sign * uy * d)}" result="${id}-o${k}"/>`;
      return most && sign ? moved + `<feDisplacementMap in="${id}-o${k}" in2="${id}-bands" scale="${f(-sign * 2 * most)}" xChannelSelector="R" yChannelSelector="G" result="${id}-p${k}"/>` : moved + `<feOffset in="${id}-o${k}" result="${id}-p${k}"/>`;
    };
    const mode = light ? 'multiply' : 'screen';
    return bands + plate(0, -1) + plate(1, 0) + plate(2, 1) +
      `<feBlend in="${id}-p0" in2="${id}-p1" mode="${mode}" result="${id}-rg"/><feBlend in="${id}-rg" in2="${id}-p2" mode="${mode}" result="${out}"/>`;
  },
});
