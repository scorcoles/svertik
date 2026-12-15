import { bounds, mapPoints, type Geometry, type Shape, type SubPath, type Vec2 } from '../geometry';
import { defineModifier } from '../modifier';
import { elementsOf } from './each';
import { transform } from './transform';

/**
 * Arrange: moves each element (Clone copy, letter, piece…) to where its counterpart sits in another object: the
 * first to its first, the second to its second… Each one keeps its own drawing and goes from its place, turn and
 * size to the other's. `amount` from 0 to 1 plays it (and on through the objects of Then, one more each 100 %: 200 %
 * at the first, 300 % at the next…): animate it, or nest Arrange in a Stagger (one after
 * another), a Field (a sweep) or an Each (a formula per element).
 * With more elements here than there, the spare ones shrink to nothing where they are; with fewer, the other
 * object's spare ones grow in at their places (only when Arrange is not nested: there it sees one element at a time).
 */
export const arrange = defineModifier({
  type: 'arrange',
  label: 'Arrange',
  kind: 'deformer',
  params: {
    target: { type: 'node', default: '', label: 'To' },
    // One destination after another: To at 100 %, the first of Then at 200 %, the next at 300 %…
    then: { type: 'nodes', default: [], label: 'Then', animatable: false, random: false },
    amount: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 9, step: 0.01, label: 'Amount' },
    turn: { type: 'boolean', default: true, label: 'Turn', animatable: false },
    resize: { type: 'boolean', default: true, label: 'Resize', animatable: false },
  },
  apply(geo, p, ctx) {
    const other = p.target ? ctx.target?.(p.target) : null;
    if (!other || !geo.shapes.length) return geo;
    const later = (Array.isArray(p.then) ? p.then as string[] : []).map((id) => ctx.target?.(id)).filter((g): g is Geometry => !!g);
    const t = Math.max(0, Math.min(1 + later.length, p.amount));
    if (t <= 0) return geo;
    const tagged = geo.shapes.some((s) => s.clone !== undefined);
    // One element at a time (inside Stagger, Field, Each…): which one it is comes with it.
    const nested = ctx.element !== undefined;
    const mine = nested
      ? [{ shapes: geo.shapes, key: geo.shapes[0]!.clone ?? 0, index: ctx.element!.index }]
      : elementsOf(geo, 1).map((e, index) => ({ shapes: e.shapes, key: e.key, index }));
    const { moves: first, theirs } = arrangeMoves(mine, geo.viewBox, other, p.turn, p.resize);
    if (!theirs.length) return geo;
    // Past To, on to the next destinations: the way to each, and where between them Amount is.
    const moves = t <= 1 || !later.length ? first : alongMoves([first, ...later.map((g) => arrangeMoves(mine, geo.viewBox, g, p.turn, p.resize).moves)], t);
    const share = t <= 1 || !later.length ? t : 1;
    const out: Shape[] = [];
    const moved = (shapes: Shape[], viewBox: Geometry['viewBox'], at: Vec2, x: number, y: number, rotation: number, scale: number) =>
      transform.apply({ viewBox, shapes }, { x, y, rotation, scale, scaleX: 1, scaleY: 1, pivot: [0.5, 0.5] }, { ...ctx, bounds: { x: at[0], y: at[1], width: 0, height: 0 }, children: [] }).shapes;
    mine.forEach(({ shapes, key }, i) => {
      const m = moves[i]!;
      for (const s of moved(shapes, geo.viewBox, m.at, m.x * share, m.y * share, m.rotation * share, 1 + m.scale * share)) out.push(tagged ? { ...s, clone: key } : s);
    });
    // The other object's spare elements grow in at their places, as elements after the last of these.
    if (!nested && !later.length && theirs.length > mine.length) {
      let key = mine.reduce((most, e) => Math.max(most, e.key), -1);
      for (const extra of theirs.slice(mine.length)) {
        key++;
        for (const s of moved(extra.shapes, other.viewBox, extra.pose.c, 0, 0, 0, Math.min(1, t))) out.push({ ...s, clone: key });
      }
      if (!tagged) return { viewBox: geo.viewBox, shapes: out.map((s, i) => (i < geo.shapes.length ? { ...s, clone: i } : s)) };
    }
    const untouched = tagged && !nested ? geo.shapes.filter((s) => (s.clone ?? -1) < 0) : [];
    return { viewBox: geo.viewBox, shapes: [...out, ...untouched] };
  },
});

/**
 * What takes an element all the way (Amount 1) to its counterpart: how far it moves, how much it turns (degrees)
 * and how much it grows (0: its own size; −1: to nothing), about `at`, its centre. With Amount in between, that
 * share of each. An element with no counterpart shrinks away where it is.
 */
export interface ArrangeMove { at: Vec2; x: number; y: number; rotation: number; scale: number }

const placesOf = new WeakMap<Geometry, { pose: Pose; shapes: Shape[] }[]>();

/** The moves of these elements (each with its order among them all) towards `other`'s, and `other`'s elements. */
export function arrangeMoves(mine: readonly { shapes: Shape[]; index: number }[], viewBox: Geometry['viewBox'], other: Geometry, turn: boolean, resize: boolean): { moves: ArrangeMove[]; theirs: { pose: Pose; shapes: Shape[] }[] } {
  // Asked once per element when Arrange is nested: the other object's places are worked out once per drawing of it.
  let theirs = placesOf.get(other);
  if (!theirs) placesOf.set(other, (theirs = elementsOf(other, 1).map((e) => ({ pose: poseOf(e.shapes, other.viewBox), shapes: e.shapes }))));
  const moves = mine.map(({ shapes, index }): ArrangeMove => {
    const from = poseOf(shapes, viewBox), to = theirs[index]?.pose;
    if (!to) return { at: from.c, x: 0, y: 0, rotation: 0, scale: -1 };
    return { at: from.c, x: to.c[0] - from.c[0], y: to.c[1] - from.c[1], rotation: turn ? nearest(to.rot - from.rot) : 0, scale: resize && from.size > 0 ? to.size / from.size - 1 : 0 };
  });
  return { moves, theirs };
}

/**
 * The moves at `amount` along a row of destinations (`ways[k]`: the moves to the k-th, from where the elements
 * are): from the one before to the one after, that share of the way. Amount 1 is the first, 2 the second…
 */
export function alongMoves(ways: ArrangeMove[][], amount: number): ArrangeMove[] {
  const last = ways.length, at = Math.max(1, Math.min(last, amount)), k = Math.min(last - 1, Math.floor(at)), f = at - k;
  const from = ways[k - 1]!, to = ways[k] ?? from;
  return from.map((a, i) => {
    const b = to[i] ?? a;
    // Spare elements (no counterpart in one of them) shrink away there, as with one destination.
    const grow = (1 + a.scale) * (1 - f) + (1 + b.scale) * f - 1;
    return { at: a.at, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, rotation: a.rotation + nearest(b.rotation - a.rotation) * f, scale: grow };
  });
}

/** Where an element is, how it is turned (degrees) and how big it is. */
interface Pose { c: Vec2; rot: number; size: number }

const sourceSizes = new WeakMap<SubPath[], number>();
/**
 * A Clone copy says how it was placed (its matrix): its turn, and its size without the turn's effect on its box.
 * Anything else: the centre and the larger side of its box, not turned.
 */
function poseOf(shapes: Shape[], viewBox: Geometry['viewBox']): Pose {
  const b = bounds({ viewBox, shapes });
  const c: Vec2 = [b.x + b.width / 2, b.y + b.height / 2];
  const ref = shapes[0]?.instance;
  if (!ref) {
    // Moved as a body (Physics, Gravity): its turn is in the matrix that carries what is drawn on it. Its size is
    // that of its box turned back, so a piece that landed on its side keeps its size.
    const pt = shapes[0]?.patternTransform;
    const turn = pt ? Math.atan2(pt[1], pt[0]) : 0;
    if (Math.abs(turn) < 1e-9) return { c, rot: 0, size: Math.max(b.width, b.height) };
    const cs = Math.cos(-turn), sn = Math.sin(-turn);
    const back = mapPoints({ viewBox, shapes }, ([x, y]) => [c[0] + (x - c[0]) * cs - (y - c[1]) * sn, c[1] + (x - c[0]) * sn + (y - c[1]) * cs]);
    const u = bounds(back);
    // The centre of that box, where it lies now: turning back about it leaves the box centred there.
    const ux = u.x + u.width / 2 - c[0], uy = u.y + u.height / 2 - c[1], ct = Math.cos(turn), st = Math.sin(turn);
    return { c: [c[0] + ux * ct - uy * st, c[1] + ux * st + uy * ct], rot: (turn * 180) / Math.PI, size: Math.max(u.width, u.height) };
  }
  let size = sourceSizes.get(ref.source);
  if (size === undefined) {
    const sb = bounds({ viewBox, shapes: [{ subpaths: ref.source, style: {} }] });
    sourceSizes.set(ref.source, (size = Math.max(sb.width, sb.height)));
  }
  const [m0, m1] = ref.matrix;
  return { c, rot: (Math.atan2(m1, m0) * 180) / Math.PI, size: Math.hypot(m0, m1) * size };
}

/** The shorter way round to an angle. */
const nearest = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;
