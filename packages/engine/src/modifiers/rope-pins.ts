import { cutContour, sealed, type Cut } from '../crossings';
import { cubicAt, type Cubic, type Geometry, type PinSpec, type SubPath, type Vec2 } from '../geometry';
import { insideFill } from './halftone';

// Pin before Rope: what hangs is what is left between the points it holds. A path, closed or open, is cut at them and
// each stretch from one to the next is a rope (one point on a closed path: the whole of it, from that point back to it);
// the stretches they hold (a Radius or a Region over the path) stay as drawn. An open path then hangs from them alone.

/** A rope to run: `path` is open and starts where it is held (`reversed`: it was drawn the other way). */
export interface Piece { shape: number; sub: number; path: SubPath; /** Its far end hangs free. */ free: boolean; reversed: boolean }
export interface Pieces {
  ropes: Piece[];
  /** Of each path cut by pins (`shape:sub`), its stretches in order: a rope (its index) or a stretch as drawn. */
  cut: Map<string, (number | SubPath)[]>;
}

/** Looks at each curve this many times for where a Pin begins and ends to hold it. */
const LOOKS = 12;

const point = (sp: SubPath, seg: number, t: number) => cubicAt(seg ? sp.segs[seg - 1]!.p : sp.start, sp.segs[seg]!, t);
const far = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** A path the other way round. */
export function reversed({ start, segs }: { start: Vec2; segs: Cubic[] }): { start: Vec2; segs: Cubic[] } {
  const out: Cubic[] = [];
  for (let i = segs.length - 1; i >= 0; i--) out.push({ c1: segs[i]!.c2, c2: segs[i]!.c1, p: i ? segs[i - 1]!.p : start });
  return { start: segs.length ? segs[segs.length - 1]!.p : start, segs: out };
}

/** Where a path is nearest to a point. */
function nearest(sp: SubPath, c: Vec2): { seg: number; t: number; d: number } {
  let best = { seg: 0, t: 0, d: Infinity };
  sp.segs.forEach((_, seg) => { for (let i = 0; i <= LOOKS; i++) { const d = far(point(sp, seg, i / LOOKS), c); if (d < best.d) best = { seg, t: i / LOOKS, d }; } });
  for (let step = 0.5 / LOOKS; step > 1e-5; step /= 2) for (const t of [best.t - step, best.t + step]) {
    if (t < 0 || t > 1) continue;
    const d = far(point(sp, best.seg, t), c);
    if (d < best.d) best = { seg: best.seg, t, d };
  }
  return best;
}

const holds = (pins: readonly PinSpec[], q: Vec2) => pins.some((pin) =>
  pin.centres?.some((c) => far(c, q) <= (pin.radius ?? 0)) || pin.region?.some((area) => insideFill(area.polys, q, area.evenodd)));

/** The ropes of a drawing: its open paths, or what its Pins leave loose. `free`: an open path no Pin touches hangs from its start only. */
export function piecesOf(geo: Geometry, free: boolean): Pieces {
  const ropes: Piece[] = [], cut: Pieces['cut'] = new Map();
  const paths = geo.shapes.map((shape) => (shape.pins?.length ? shape.subpaths.map(sealed) : []));
  // Each point of a Pin holds at least the path nearest to it, of all the shapes that carry that Pin.
  const closest = new Map<string, { where: string; d: number }>();
  paths.forEach((subs, si) => subs.forEach((sp, pi) => geo.shapes[si]!.pins!.forEach((pin) => pin.centres?.forEach((c) => {
    if (!sp.segs.length) return;
    const { d } = nearest(sp, c), key = `${c}`, had = closest.get(key);
    if (!had || d < had.d) closest.set(key, { where: `${si}:${pi}`, d });
  }))));
  geo.shapes.forEach((shape, si) => shape.subpaths.forEach((own, pi) => {
    if (!own.segs.length) return;
    const pins = shape.pins ?? [], key = `${si}:${pi}`, sp = paths[si]![pi] ?? own, cuts: Cut[] = [];
    const add = (seg: number, t: number) => cuts.push({ seg, t, point: 1 });
    if (pins.length) {
      // Where they begin and end to hold it.
      sp.segs.forEach((_, seg) => {
        let before = holds(pins, point(sp, seg, 0));
        for (let i = 1; i <= LOOKS; i++) {
          const now = holds(pins, point(sp, seg, i / LOOKS));
          if (now !== before) {
            let a = (i - 1) / LOOKS, b = i / LOOKS;
            for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (holds(pins, point(sp, seg, m)) === before) a = m; else b = m; }
            add(seg, (a + b) / 2);
          }
          before = now;
        }
      });
      for (const pin of pins) {
        for (const c of pin.centres ?? []) {
          const at = nearest(sp, c);
          if (at.d <= (pin.radius ?? 0) || closest.get(`${c}`)?.where === key) add(at.seg, at.t);
        }
        if (!sp.closed && pin.ends && pin.ends !== 'end') add(0, 0);
        if (!sp.closed && pin.ends && pin.ends !== 'start') add(sp.segs.length - 1, 1);
      }
    }
    if (!cuts.length) {
      // A closed path held whole by a Region, or by nothing: as it is.
      if (!own.closed && !(pins.length && holds(pins, own.start))) ropes.push({ shape: si, sub: pi, path: own, free, reversed: false });
      return;
    }
    const { path, at } = cutContour(sp, cuts), n = path.segs.length;
    const held = at.flatMap((v, i) => (v >= 0 && !(path.closed && i === n) ? [i] : []));
    const stretches: (number | SubPath)[] = [];
    const take = (from: number, to: number, startHeld: boolean, endHeld: boolean) => {
      if (to <= from) return;
      const segs = Array.from({ length: to - from }, (_, k) => path.segs[(from + k) % n]!), start = from % n ? path.segs[(from % n) - 1]!.p : path.start;
      const stretch: SubPath = { start, segs, closed: false }, half = segs[segs.length >> 1]!;
      const middle = segs.length > 1 ? cubicAt(segs[(segs.length >> 1) - 1]!.p, half, 0.5) : cubicAt(start, half, 0.5);
      if (startHeld && endHeld && holds(pins, middle)) { stretches.push(stretch); return; }
      stretches.push(ropes.length);
      ropes.push({ shape: si, sub: pi, path: startHeld ? stretch : { ...reversed(stretch), closed: false }, free: !(startHeld && endHeld), reversed: !startHeld });
    };
    if (path.closed) held.forEach((from, k) => take(from, held[k + 1] ?? held[0]! + n, true, true));
    else {
      take(0, held[0]!, false, true);
      held.forEach((from, k) => take(from, held[k + 1] ?? n, true, k + 1 < held.length));
    }
    cut.set(key, stretches);
  }));
  return { ropes, cut };
}
