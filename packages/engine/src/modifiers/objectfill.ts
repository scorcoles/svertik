import { bounds, instanceOf, mapPoints, placedCopy, type Geometry, type Shape, type SubPath } from '../geometry';
import { defineModifier } from '../modifier';
import { polylines } from '../paths';
import { rng } from '../random';
import { rasterize } from './flow';
import { interaction } from '../interaction';
import { apply as applyMat, IDENTITY, multiply, type Mat } from '../matrix';

/**
 * Object Fill: this drawing (the container) filled with copies of other objects, each as large as fits where it
 * goes and turned to fit best, until they cover Fill of it. The largest copy goes in the largest free space first,
 * then the next, so they spread evenly; Size variation lets the copies get smaller to fill the gaps left between the
 * big ones (0: all the same size). Turn: how far each copy may turn to fit (0: upright). Gap: px kept between
 * copies and from the container's edge. Seed: another arrangement. Each copy is an element, in Order (largest first,
 * nearest to Origin, lowest or highest first: what a Stagger after it goes by), with its object's own paint; Hide container leaves only the copies.
 */
export const objectfill = defineModifier({
  type: 'objectfill',
  label: 'Object Fill',
  kind: 'generator',
  onRelease: false,
  params: {
    objects: { type: 'nodes', default: [], label: 'Objects', animatable: false, random: false },
    size: { type: 'number', display: 'percent', default: 0.3, min: 0.01, max: 1, step: 0.01, label: 'Size', ramp: false, animatable: false },
    fill: { type: 'number', display: 'percent', default: 0.6, min: 0.05, max: 0.95, step: 0.01, label: 'Fill', ramp: false, animatable: false },
    variation: { type: 'number', display: 'percent', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Size variation', ramp: false, animatable: false },
    turn: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Turn', ramp: false, animatable: false },
    // Pressure: once placed, each copy moves a little, turns (within Turn) and grows until it touches its
    // neighbours, a few times over (up to twice Size): the gaps as small as the shapes allow; Fill is then the least.
    pressure: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Pressure', ramp: false, animatable: false },
    gap: { type: 'number', default: 2, min: -100, max: 100, step: 0.5, unit: 'px', label: 'Gap', ramp: false, animatable: false },
    // Order: the copies' order as elements (what a Stagger after it goes by): largest first, nearest to Origin
    // first, lowest first (filling up, as poured) or highest first.
    order: { type: 'enum', default: 'size', options: ['size', 'origin', 'bottom', 'top'] as const, label: 'Order', animatable: false },
    origin: { type: 'point', default: [0.5, 1], unit: 'fraction', label: 'Origin', showIf: { order: ['origin'] } },
    hide: { type: 'boolean', default: true, label: 'Hide container', animatable: false },
    seed: { type: 'seed', default: 1, label: 'Seed' },
  },
  apply(geo, p, ctx) {
    const container = geo.shapes.length ? geo : null;
    const found = (Array.isArray(p.objects) ? (p.objects as string[]) : []).map((id) => ({ id, geo: ctx.target?.(id, true) })).filter((f): f is { id: string; geo: Geometry } => !!f.geo && f.geo.shapes.length > 0);
    // The objects as the scene shows them, whichever way the container (or a group it is in) is turned, flipped or
    // scaled: what is packed goes with it, and is not worked out again while it turns or grows. (A stretched one
    // keeps its copies undistorted, so there they are packed as it sees them.)
    const [wa, wb, wc, wd] = ctx.scene?.world ?? IDENTITY, flat = 1e-6 * (wa * wa + wb * wb);
    const seen: Mat = flat > 0 && Math.abs(wa * wc + wb * wd) < flat && Math.abs(wa * wa + wb * wb - wc * wc - wd * wd) < flat ? [wa, wb, wc, wd, 0, 0] : IDENTITY;
    if (!container || !found.length) return p.hide && container ? { ...geo, shapes: [] } : geo;
    const items = found.map((f) => prepare(f.geo, f.id, seen)).filter((t): t is Item => !!t);
    if (!items.length) return geo;
    const settings: Settings = { size: p.size, fill: p.fill, variation: p.variation, turn: p.turn, gap: p.gap, pressure: p.pressure, seed: p.seed };
    const key = `${JSON.stringify(settings)}|${fingerprint(container)}|${items.map((t) => t.key).join('|')}`;
    let placed = cache.get(key);
    if (!placed && interaction.adjusting) {
      // (While a value is being dragged, a quick draft; the engine asks again when the drag ends.)
      placed = drafts.get(key) ?? pack(container, items, settings, true);
      drafts.set(key, placed);
      if (drafts.size > 24) drafts.delete(drafts.keys().next().value!);
      interaction.drafted = true;
    }
    if (!placed) {
      placed = pack(container, items, settings);
      cache.set(key, placed);
      if (cache.size > 12) cache.delete(cache.keys().next().value!);
    }
    const shapes: Shape[] = p.hide ? [] : geo.shapes.slice();
    const box = bounds(container);
    const [ox, oy] = Array.isArray(p.origin) ? (p.origin as [number, number]) : [0.5, 1];
    const from: [number, number] = [box.x + ox * box.width, box.y + oy * box.height];
    const rank = (at: Placement): number =>
      p.order === 'origin' ? Math.hypot(at.x - from[0], at.y - from[1]) : p.order === 'bottom' ? -at.y : p.order === 'top' ? at.y : 0;
    const ordered = p.order === 'size' ? placed : placed.slice().sort((a, b) => rank(a) - rank(b));
    ordered.forEach((at, index) => {
      const item = items[at.item]!;
      const c = Math.cos(at.angle) * at.scale, s = Math.sin(at.angle) * at.scale;
      // (Each copy is its object made again with its own seeds: a Color › Random in it gives each its colour.)
      const own = ctx.target?.variant?.(item.id, index + 1);
      const [ox, oy] = item.center;
      // From the object's own coordinates to where the copy goes: its points, and a picture or texture in it,
      // as Clone's copies (one in the document's place stays).
      const matrix: Mat = multiply([c, s, -s, c, at.x - c * ox + s * oy, at.y - s * ox - c * oy], seen);
      const drawing = own ?? item.source;
      drawing.shapes.forEach((shape, part) => {
        // A placed copy of the object's drawing (its points made only if something reads them): a renderer draws
        // copies of one drawing as instances, and Physics moves them by their matrix.
        const base = item.source.shapes[part];
        const same = !!base && sameOutline(shape.subpaths, base.subpaths);
        const known = instanceOf(shape);
        const from = known ? known.source : same ? base!.subpaths : shape.subpaths;
        const placedBy = known ? multiply(matrix, known.matrix) : matrix;
        const { subpaths: _points, instance: _was, ...rest } = shape;
        shapes.push(placedCopy({
          ...rest,
          instance: { source: from, matrix: placedBy },
          ...(shape.imageFill?.mapping === 'world' ? {}
            : shape.imageFill || shape.texture ? { patternTransform: multiply(matrix, shape.patternTransform ?? IDENTITY) }
            : shape.materialTransform ? { materialTransform: multiply(matrix, shape.materialTransform) } : {}),
          clone: index, ...(drawing.shapes.length > 1 ? { part } : {}),
        }, from, placedBy, true));
      });
    });
    return { ...geo, shapes };
  },
});

interface Settings { size: number; fill: number; variation: number; turn: number; gap: number; pressure: number; seed: number }
/** An object to copy: its drawing about its centre, points that stand for it (inside and on its outline), its area. */
interface Item { id: string; center: [number, number]; source: Geometry; geo: Geometry; points: Float64Array; area: number; long: number; outer: number; inner: number; key: string }
/** A copy: which object, where its centre goes, its turn (radians) and its scale. */
interface Placement { item: number; x: number; y: number; angle: number; scale: number }

const cache = new Map<string, Placement[]>(), drafts = new Map<string, Placement[]>();

/** A quick number for a drawing's points: what is packed holds while it doesn't change. (A little off round numbers, so a last decimal that wavers as the container turns doesn't change it.) */
function fingerprint(geo: Geometry): string {
  let h = 2166136261;
  const mix = (v: number) => { h = Math.imul(h ^ Math.round(v * 100 + 0.137), 16777619); };
  for (const shape of geo.shapes) for (const sp of shape.subpaths) {
    mix(sp.start[0]); mix(sp.start[1]); mix(sp.closed ? 1 : 0);
    for (const seg of sp.segs) { mix(seg.c1[0]); mix(seg.c1[1]); mix(seg.c2[0]); mix(seg.c2[1]); mix(seg.p[0]); mix(seg.p[1]); }
  }
  return (h >>> 0).toString(36);
}

function prepare(source: Geometry, id: string, seen: Mat): Item | null {
  const turned = seen === IDENTITY ? source : mapPoints(source, (q) => applyMat(seen, q) as [number, number]);
  const b = bounds(turned);
  if (!(b.width > 0 && b.height > 0)) return null;
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  const geo = mapPoints(turned, ([x, y]) => [x - cx, y - cy]);
  // Points along its outline first (where a copy that doesn't fit usually fails: checked first), then inside it,
  // one every other cell of a 20 × 20 grid over its box (the room around each point covers the rest).
  const n = 20, cw = b.width / n, ch = b.height / n;
  const mask = rasterize([geo], [-b.width / 2, -b.height / 2, b.width, b.height], n, n);
  const pts: number[] = [];
  const outline: number[] = [];
  for (const line of polylines(geo, 6)) for (const q of line.pts) outline.push(q[0], q[1]);
  const every = Math.max(1, Math.round(outline.length / 2 / 64));
  for (let k = 0; k < outline.length / 2; k += every) pts.push(outline[2 * k]!, outline[2 * k + 1]!);
  let cells = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (mask[j * n + i]) {
    cells++;
    if (i % 2 === 1 && j % 2 === 1) pts.push(-b.width / 2 + i * cw, -b.height / 2 + j * ch);
  }
  if (!cells) return null;
  // How far its farthest point is from its middle, and its nearest outline point (what any size has room for).
  let outer = 0, inner = Infinity;
  for (let k = 0; k < pts.length; k += 2) outer = Math.max(outer, Math.hypot(pts[k]!, pts[k + 1]!));
  for (let k = 0; k < outline.length; k += 2) inner = Math.min(inner, Math.hypot(outline[k]!, outline[k + 1]!));
  return { id, center: [cx, cy], source, geo, points: Float64Array.from(pts), area: cells * cw * ch, long: Math.max(b.width, b.height), outer, inner: Number.isFinite(inner) ? inner : 0, key: fingerprint(geo) };
}

/** The most copies a fill makes. */
const MOST = 600;

/**
 * Packs the container: copies at most Size across (px of their longer side), and smaller if that can't cover Fill
 * (the largest size that does, tried on a coarse grid); then that packing on a finer grid, stopped once it covers
 * Fill.
 */
function pack(container: Geometry, items: Item[], s: Settings, draft = false): Placement[] {
  const b = bounds(container);
  // The largest any copy could be: one alone in the container, and at most Size.
  const coarse = new Grid(container, 72, s.gap);
  let fit = 0;
  for (let k = 0; k < items.length; k++) fit = Math.max(fit, coarse.largest(items[k]!, coarse.best(), 0, 1e9, s.turn, rng(s.seed + k)).scale * items[k]!.long);
  const top = Math.min(fit, s.size * Math.min(b.width, b.height));
  if (!(top > 0)) return [];
  // (Coverage at a size, on the coarse grid; the size that covers most is kept for when none reaches Fill.)
  let most = { size: top, coverage: -1 };
  const covers = (size: number) => {
    const coverage = new Grid(container, 72, s.gap).run(items, size, s, s.fill).coverage;
    if (coverage > most.coverage) most = { size, coverage };
    return coverage >= s.fill;
  };
  let size = top;
  if (!covers(top)) {
    // (Down to a third of Size at most: smaller copies only cover a little more, many more of them.)
    let lo = Math.log(top / 3), hi = Math.log(top), reached = false;
    for (let k = 0; k < (draft ? 1 : 4); k++) {
      const mid = (lo + hi) / 2;
      if (covers(Math.exp(mid))) { lo = mid; reached = true; } else hi = mid;
    }
    if (!reached && !covers(Math.exp(lo))) size = most.size;
    else size = Math.exp(lo);
  }
  // (A draft, while a value is being dragged: placed on a coarser grid, Pressure in one round.)
  const fine = new Grid(container, draft ? 72 : 192, s.gap);
  const placed = fine.run(items, size, s, s.fill).placed;
  if (s.pressure > 0 && !draft) fine.press(items, placed, s, size * (1 + s.pressure));
  return placed;
}

/** The container on a grid: what is free, and how far each free cell is from anything taken (in cells). */
class Grid {
  cols: number; rows: number; cell: number; x0: number; y0: number;
  free: Uint8Array; dist: Float32Array; inside: number; taken = 0; gapCells: number;
  /** A negative Gap: px each copy is fitted and marked smaller by, towards its middle, so neighbours overlap. */
  tuck: number;
  /** Which copy took each cell (−1 none, −2 left out), and each copy's cells. */
  owner: Int32Array;
  cellsOf: number[][] = [];
  /** The cells inside the container (where the largest room is looked for). */
  within: Int32Array;
  constructor(private container: Geometry, size: number, gap: number) {
    const b = bounds(container);
    this.cell = Math.max(b.width, b.height) / size;
    this.cols = Math.ceil(b.width / this.cell) + 2;
    this.rows = Math.ceil(b.height / this.cell) + 2;
    this.x0 = b.x - this.cell;
    this.y0 = b.y - this.cell;
    this.free = rasterize([container], [this.x0, this.y0, this.cols * this.cell, this.rows * this.cell], this.cols, this.rows);
    this.inside = this.free.reduce((a, v) => a + v, 0);
    this.within = new Int32Array(this.inside);
    for (let k = 0, n = 0; k < this.free.length; k++) if (this.free[k]) this.within[n++] = k;
    this.dist = new Float32Array(this.cols * this.rows);
    this.owner = new Int32Array(this.cols * this.rows).fill(-1);
    this.gapCells = Math.max(0, gap) / this.cell;
    this.tuck = Math.max(0, -gap / 2);
    this.measure();
  }

  /** Distances from what is taken (exact, squared then rooted: Felzenszwalb's two passes). */
  /**
   * Distances from what is taken, over the whole grid or only a window of it (`win`: its edge counts as taken, and
   * `fits` sees nothing beyond it until the whole grid is measured again).
   */
  measure(win: [number, number, number, number] | null = null) {
    const { cols, free, dist } = this;
    this.win = win;
    const [i0, j0, i1, j1] = win ?? [0, 0, this.cols, this.rows];
    const INF = 1e12, w = i1 - i0, h = j1 - j0;
    const grid = new Float64Array(w * h);
    const edge = (i: number, j: number) => !!win && (i === i0 || j === j0 || i === i1 - 1 || j === j1 - 1);
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) grid[(j - j0) * w + (i - i0)] = free[j * cols + i] && !edge(i, j) ? INF : 0;
    const f = new Float64Array(Math.max(w, h)), d = new Float64Array(f.length), v = new Int32Array(f.length), z = new Float64Array(f.length + 1);
    edt(f, d, v, z, grid, w, h);
    let room = 0;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = Math.sqrt(grid[j * w + i]!); dist[(j + j0) * cols + i + i0] = x; if (x > room) room = x; }
    if (!win) this.room = room;
  }
  win: [number, number, number, number] | null = null;
  /** The largest room on the grid, as last measured or found (cells). */
  room = 0;

  /**
   * After cells were taken (`cells`, their indices): distances only go down, and only within the largest room of
   * them, so only there: each the nearer of what it was and its distance from the new cells.
   */
  lower(cells: number[]) {
    if (!cells.length) return;
    const { cols, dist } = this;
    let i0 = Infinity, j0 = Infinity, i1 = -1, j1 = -1;
    for (const k of cells) { const i = k % cols, j = (k - i) / cols; if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }
    const R = Math.ceil(this.room) + 2;
    i0 = Math.max(0, i0 - R); j0 = Math.max(0, j0 - R); i1 = Math.min(this.cols, i1 + R + 1); j1 = Math.min(this.rows, j1 + R + 1);
    const w = i1 - i0, h = j1 - j0, INF = 1e12;
    const grid = new Float64Array(w * h).fill(INF);
    for (const k of cells) { const i = k % cols, j = (k - i) / cols; grid[(j - j0) * w + (i - i0)] = 0; }
    const f = new Float64Array(Math.max(w, h)), d = new Float64Array(f.length), v = new Int32Array(f.length), z = new Float64Array(f.length + 1);
    edt(f, d, v, z, grid, w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = (j + j0) * cols + i + i0, nd = Math.sqrt(grid[j * w + i]!);
      if (nd < dist[k]!) dist[k] = nd;
    }
  }

  /** The middle of the largest free space (a little jitter, so another seed finds another of two alike). */
  best(random?: () => number): [number, number, number] {
    // (A heap of the cells by their room: rooms only shrink, so the top is checked and, when it shrank, pushed
    // down again. A little jitter of each cell's own, so another seed finds another of two alike.)
    if (!this.heap) {
      const salt = random ? Math.floor(random() * 4294967296) : 0, scale = random ? 0.7 / 4294967296 : 0;
      this.jitter = (k: number) => (Math.imul(k ^ salt, 2654435761) >>> 0) * scale;
      const n = this.within.length, keys = new Float64Array(n), ids = new Int32Array(n);
      for (let m = 0; m < n; m++) { ids[m] = this.within[m]!; keys[m] = this.dist[ids[m]!]! + this.jitter(ids[m]!); }
      this.heap = { keys, ids, size: n };
      for (let m = (n >> 1) - 1; m >= 0; m--) this.sink(m);
    }
    const h = this.heap;
    while (h.size) {
      const k = h.ids[0]!, now = this.dist[k]! + this.jitter(k);
      if (now < h.keys[0]! - 1e-9) { h.keys[0] = now; this.sink(0); continue; }
      this.room = this.dist[k]! + 0.7;
      return [this.x0 + ((k % this.cols) + 0.5) * this.cell, this.y0 + (Math.floor(k / this.cols) + 0.5) * this.cell, this.dist[k]!];
    }
    return [0, 0, 0];
  }
  heap: { keys: Float64Array; ids: Int32Array; size: number } | null = null;
  jitter: (k: number) => number = () => 0;
  sink(m: number) {
    const { keys, ids, size } = this.heap!;
    for (;;) {
      const l = 2 * m + 1, r = l + 1;
      let top = m;
      if (l < size && keys[l]! > keys[top]!) top = l;
      if (r < size && keys[r]! > keys[top]!) top = r;
      if (top === m) return;
      const tk = keys[m]!, ti = ids[m]!;
      keys[m] = keys[top]!; ids[m] = ids[top]!; keys[top] = tk; ids[top] = ti;
      m = top;
    }
  }

  /** Whether `item` fits there, as far from what is taken as the gap. */
  fits(item: Item, x: number, y: number, angle: number, scale: number): boolean {
    const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale, pts = item.points;
    // (Distances are between cells' middles: a little over none keeps them apart, as close as the grid tells.)
    const need = this.gapCells + 0.3;
    const tuck = this.tuck;
    for (let k = 0; k < pts.length; k += 2) {
      let ox = c * pts[k]! - s * pts[k + 1]!, oy = s * pts[k]! + c * pts[k + 1]!;
      if (tuck > 0) { const len = Math.hypot(ox, oy), keep = len > tuck ? 1 - tuck / len : 0; ox *= keep; oy *= keep; }
      const px = x + ox, py = y + oy;
      const i = Math.floor((px - this.x0) / this.cell), j = Math.floor((py - this.y0) / this.cell);
      if (i < 0 || j < 0 || i >= this.cols || j >= this.rows || this.dist[j * this.cols + i]! < need) return false;
      if (this.win && (i <= this.win[0] || j <= this.win[1] || i >= this.win[2] - 1 || j >= this.win[3] - 1)) return false;
    }
    return true;
  }

  /** The largest scale (up to `most`) at which `item` fits at a spot, trying turns within Turn. */
  largest(item: Item, [x, y, room]: [number, number, number], least: number, most: number, turn: number, random: () => number): { angle: number; scale: number } {
    let found = { angle: 0, scale: 0 };
    // (What the room there allows: at least what fits in it whole whatever the turn, at most what its nearest
    // outline point leaves.)
    const sure = (Math.max(0, room - this.gapCells - 1.5) * this.cell + this.tuck) / item.outer;
    const hi0 = Math.min(most, item.inner > 0 ? ((room + 1) * this.cell + this.tuck) / item.inner : most);
    if (hi0 < least) return found;
    const lo0 = Math.max(least, Math.min(sure, hi0));
    const tries = turn > 0 ? 5 : 1;
    for (let t = 0; t < tries; t++) {
      const angle = t === 0 ? 0 : turn * Math.PI * (2 * random() - 1);
      let lo = lo0;
      if (!this.fits(item, x, y, angle, lo)) {
        if (lo > least && this.fits(item, x, y, angle, least)) lo = least;
        else continue;
      }
      let hi = hi0;
      if (this.fits(item, x, y, angle, hi)) lo = hi;
      else for (let k = 0; k < 7; k++) { const mid = (lo + hi) / 2; if (this.fits(item, x, y, angle, mid)) lo = mid; else hi = mid; }
      if (lo > found.scale) found = { angle, scale: lo };
    }
    return found;
  }

  /** The room (in cells) at a point. */
  roomAt(x: number, y: number): number {
    const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((y - this.y0) / this.cell);
    return i < 0 || j < 0 || i >= this.cols || j >= this.rows ? 0 : this.dist[j * this.cols + i]!;
  }

  /** Marks a copy's cells taken. */
  take(item: Item, at: Placement, index: number) {
    const c = Math.cos(at.angle) * at.scale, s = Math.sin(at.angle) * at.scale, tuck = this.tuck;
    const moved = mapPoints(item.geo, ([x, y]) => {
      let ox = c * x - s * y, oy = s * x + c * y;
      if (tuck > 0) { const len = Math.hypot(ox, oy), keep = len > tuck ? 1 - tuck / len : 0; ox *= keep; oy *= keep; }
      return [at.x + ox, at.y + oy];
    });
    // (Only over the cells around it.)
    const b = bounds(moved);
    const i0 = Math.max(0, Math.floor((b.x - this.x0) / this.cell) - 1), j0 = Math.max(0, Math.floor((b.y - this.y0) / this.cell) - 1);
    const i1 = Math.min(this.cols, Math.ceil((b.x + b.width - this.x0) / this.cell) + 1), j1 = Math.min(this.rows, Math.ceil((b.y + b.height - this.y0) / this.cell) + 1);
    const w = i1 - i0, h = j1 - j0;
    if (w <= 0 || h <= 0) return;
    const fresh: number[] = [];
    const mask = rasterize([moved], [this.x0 + i0 * this.cell, this.y0 + j0 * this.cell, w * this.cell, h * this.cell], w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const k = (j0 + j) * this.cols + i0 + i;
      if (mask[j * w + i] && this.free[k]) { this.free[k] = 0; this.owner[k] = index; this.taken++; fresh.push(k); }
    }
    this.cellsOf[index] = fresh;
    this.lower(fresh);
  }

  /** Frees a copy's cells. */
  release(index: number) {
    for (const k of this.cellsOf[index] ?? []) if (this.owner[k] === index) { this.owner[k] = -1; this.free[k] = 1; this.taken--; }
    this.cellsOf[index] = [];
  }

  /**
   * Pressure: each copy in turn, taken out, goes back where it is as large as it gets nearby (moved a little, turned a
   * little within Turn), up to `most` px across; a few rounds, so the copies close up on each other.
   */
  press(items: Item[], placed: Placement[], s: Settings, most: number, rounds = 1 + Math.round(s.pressure)) {
    const random = rng(s.seed * 104729 + 3);
    const order = placed.map((_, i) => i);
    for (let round = 0; round < rounds; round++) {
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
      for (const i of order) {
        const at = placed[i]!, item = items[at.item]!;
        this.release(i);
        // (Each round a copy grows at most by 60 %, so only the room around it is measured again.)
        const reach = at.scale * item.long * 0.5, top = Math.min(most / item.long, at.scale * 1.6);
        // (Only the room around it is measured again: as far as it may move and grow.)
        {
          const ci = Math.floor((at.x - this.x0) / this.cell), cj = Math.floor((at.y - this.y0) / this.cell);
          const half = Math.ceil((1.3 * reach + top * item.outer) / this.cell) + 3;
          this.measure([Math.max(0, ci - half), Math.max(0, cj - half), Math.min(this.cols, ci + half + 1), Math.min(this.rows, cj + half + 1)]);
        }
        let best = at;
        const angles = s.turn > 0 ? [at.angle, at.angle + 0.12 * Math.PI * s.turn * (2 * random() - 1), at.angle + 0.25 * Math.PI * s.turn * (2 * random() - 1)] : [at.angle];
        const spots: [number, number][] = [[at.x, at.y]];
        // The middle of the room it leaves (the farthest from everything within its reach): there it grows most.
        {
          const ci = Math.floor((at.x - this.x0) / this.cell), cj = Math.floor((at.y - this.y0) / this.cell), w = Math.ceil(reach / this.cell);
          let far = -1, fx = at.x, fy = at.y;
          for (let j = Math.max(0, cj - w); j <= Math.min(this.rows - 1, cj + w); j++) for (let i = Math.max(0, ci - w); i <= Math.min(this.cols - 1, ci + w); i++) {
            const v = this.dist[j * this.cols + i]!;
            if (v > far) { far = v; fx = this.x0 + (i + 0.5) * this.cell; fy = this.y0 + (j + 0.5) * this.cell; }
          }
          spots.push([fx, fy], [(fx + at.x) / 2, (fy + at.y) / 2]);
        }
        for (const d of [0.08, 0.18, 0.3]) for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + random(); spots.push([at.x + Math.cos(a) * d * reach, at.y + Math.sin(a) * d * reach]); }
        for (const [x, y] of spots) for (const angle of angles) {
          if (!this.fits(item, x, y, angle, best.scale)) continue;
          let lo = best.scale, hi = Math.min(top, item.inner > 0 ? ((this.roomAt(x, y) + 1) * this.cell + this.tuck) / item.inner : top);
          if (hi <= lo) continue;
          if (this.fits(item, x, y, angle, hi)) lo = hi;
          else for (let k = 0; k < 8; k++) { const mid = (lo + hi) / 2; if (this.fits(item, x, y, angle, mid)) lo = mid; else hi = mid; }
          if (lo > best.scale * 1.001) best = { item: at.item, x, y, angle, scale: lo };
        }
        placed[i] = best;
        this.take(item, best, i);
      }
    }
  }

  /** Packs with copies `top` px across down to top × (1 − 0.9 × variation), until it covers `stop` or nothing fits. */
  run(items: Item[], top: number, s: Settings, stop: number): { placed: Placement[]; coverage: number } {
    const random = rng(s.seed * 7919 + 13);
    const least = top * (1 - 0.9 * s.variation);
    const placed: Placement[] = [];
    let misses = 0;
    while (placed.length < MOST && this.taken / this.inside < stop && misses < 200) {
      const spot = this.best(random);
      if (spot[2] <= this.gapCells + 0.3) break;
      // Each object (four at most, at random) tried there: one that covers much, mostly by chance (all of them show).
      const order = items.map((_, k) => k).sort(() => random() - 0.5).slice(0, 4);
      let pick: Placement | null = null, score = 0;
      for (const k of order) {
        const item = items[k]!;
        const got = this.largest(item, spot, least / item.long, top / item.long, s.turn, random);
        const value = Math.sqrt(got.scale * got.scale * item.area) * (0.3 + random());
        if (got.scale > 0 && value > score) { score = value; pick = { item: k, x: spot[0], y: spot[1], angle: got.angle, scale: got.scale }; }
      }
      if (pick) {
        misses = 0;
        placed.push(pick);
        this.take(items[pick.item]!, pick, placed.length - 1);
      } else {
        // Nothing fits there: that spot is left out from now on (not counted as covered).
        misses++;
        const i = Math.floor((spot[0] - this.x0) / this.cell), j = Math.floor((spot[1] - this.y0) / this.cell);
        const r = 1, out: number[] = [];
        for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
          const ii = i + di, jj = j + dj;
          if (ii >= 0 && jj >= 0 && ii < this.cols && jj < this.rows && di * di + dj * dj <= r * r && this.free[jj * this.cols + ii]) { this.free[jj * this.cols + ii] = 0; this.owner[jj * this.cols + ii] = -2; out.push(jj * this.cols + ii); }
        }
        this.lower(out);
      }
    }
    return { placed, coverage: this.taken / this.inside };
  }
}

/** Squared distances to the zero cells of `grid` (w × h), in place: Felzenszwalb's two passes. */
function edt(f: Float64Array, d: Float64Array, v: Int32Array, z: Float64Array, grid: Float64Array, w: number, h: number) {
  const INF = 1e12;
  const line = (n: number) => {
    let k = 0;
    v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
      while (s <= z[k]!) { k--; s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!); }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) { while (z[k + 1]! < q) k++; d[q] = (q - v[k]!) * (q - v[k]!) + f[v[k]!]!; }
  };
  for (let i = 0; i < w; i++) {
    for (let j = 0; j < h; j++) f[j] = grid[j * w + i]!;
    line(h);
    for (let j = 0; j < h; j++) grid[j * w + i] = d[j]!;
  }
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) f[i] = grid[j * w + i]!;
    line(w);
    for (let i = 0; i < w; i++) grid[j * w + i] = d[i]!;
  }
}

/** Whether two drawings have the same points (a copy made again with other seeds that only changed its paint). */
function sameOutline(a: SubPath[], b: SubPath[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!, q = b[i]!;
    if (p.segs.length !== q.segs.length || p.closed !== q.closed || p.start[0] !== q.start[0] || p.start[1] !== q.start[1]) return false;
    for (let j = 0; j < p.segs.length; j++) if (p.segs[j]!.p[0] !== q.segs[j]!.p[0] || p.segs[j]!.p[1] !== q.segs[j]!.p[1]) return false;
  }
  return true;
}
