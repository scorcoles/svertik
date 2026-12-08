import { bounds, type Geometry, type Shape, type SubPath, type Vec2 } from '../geometry';
import { defineModifier } from '../modifier';
import { elementsOf } from './each';
import { transform } from './transform';

/**
 * Arrange: moves each element (Clone copy, letter, piece…) to where its counterpart sits in another object: the
 * first to its first, the second to its second… Each one keeps its own drawing and goes from its place, turn and
 * size to the other's. `amount` from 0 to 1 plays it: animate it, or nest Arrange in a Stagger (one after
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
    amount: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Amount' },
    turn: { type: 'boolean', default: true, label: 'Turn', animatable: false },
    resize: { type: 'boolean', default: true, label: 'Resize', animatable: false },
  },
  apply(geo, p, ctx) {
    const other = p.target ? ctx.target?.(p.target) : null;
    if (!other || !geo.shapes.length) return geo;
    const t = Math.max(0, Math.min(1, p.amount));
    if (t <= 0) return geo;
    const tagged = geo.shapes.some((s) => s.clone !== undefined);
    // One element at a time (inside Stagger, Field, Each…): which one it is comes with it.
    const nested = ctx.element !== undefined;
    const mine = nested
      ? [{ shapes: geo.shapes, key: geo.shapes[0]!.clone ?? 0, index: ctx.element!.index }]
      : elementsOf(geo, 1).map((e, index) => ({ shapes: e.shapes, key: e.key, index }));
    const { moves, theirs } = arrangeMoves(mine, geo.viewBox, other, p.turn, p.resize);
    if (!theirs.length) return geo;
    const out: Shape[] = [];
    const moved = (shapes: Shape[], viewBox: Geometry['viewBox'], at: Vec2, x: number, y: number, rotation: number, scale: number) =>
      transform.apply({ viewBox, shapes }, { x, y, rotation, scale, scaleX: 1, scaleY: 1, pivot: [0.5, 0.5] }, { ...ctx, bounds: { x: at[0], y: at[1], width: 0, height: 0 }, children: [] }).shapes;
    mine.forEach(({ shapes, key }, i) => {
      const m = moves[i]!;
      for (const s of moved(shapes, geo.viewBox, m.at, m.x * t, m.y * t, m.rotation * t, 1 + m.scale * t)) out.push(tagged ? { ...s, clone: key } : s);
    });
    // The other object's spare elements grow in at their places, as elements after the last of these.
    if (!nested && theirs.length > mine.length) {
      let key = mine.reduce((most, e) => Math.max(most, e.key), -1);
      for (const extra of theirs.slice(mine.length)) {
        key++;
        for (const s of moved(extra.shapes, other.viewBox, extra.pose.c, 0, 0, 0, t)) out.push({ ...s, clone: key });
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
  if (!ref) return { c, rot: 0, size: Math.max(b.width, b.height) };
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
