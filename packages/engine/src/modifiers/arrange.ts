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
    const theirs = elementsOf(other, 1).map((e) => ({ pose: poseOf(e.shapes, other.viewBox), shapes: e.shapes }));
    if (!theirs.length) return geo;
    const tagged = geo.shapes.some((s) => s.clone !== undefined);
    // One element at a time (inside Stagger, Field, Each…): which one it is comes with it.
    const nested = ctx.element !== undefined;
    const mine = nested
      ? [{ shapes: geo.shapes, key: geo.shapes[0]!.clone ?? 0, index: ctx.element!.index }]
      : elementsOf(geo, 1).map((e, index) => ({ shapes: e.shapes, key: e.key, index }));
    const out: Shape[] = [];
    const moved = (shapes: Shape[], viewBox: Geometry['viewBox'], at: Pose, x: number, y: number, rotation: number, scale: number) =>
      transform.apply({ viewBox, shapes }, { x, y, rotation, scale, scaleX: 1, scaleY: 1, pivot: [0.5, 0.5] }, { ...ctx, bounds: { x: at.c[0], y: at.c[1], width: 0, height: 0 }, children: [] }).shapes;
    for (const { shapes, key, index } of mine) {
      const from = poseOf(shapes, geo.viewBox), to = theirs[index]?.pose;
      // No counterpart: it shrinks away where it is.
      const made = to
        ? moved(shapes, geo.viewBox, from, (to.c[0] - from.c[0]) * t, (to.c[1] - from.c[1]) * t, p.turn ? nearest(to.rot - from.rot) * t : 0, p.resize && from.size > 0 ? 1 + (to.size / from.size - 1) * t : 1)
        : moved(shapes, geo.viewBox, from, 0, 0, 0, 1 - t);
      for (const s of made) out.push(tagged ? { ...s, clone: key } : s);
    }
    // The other object's spare elements grow in at their places, as elements after the last of these.
    if (!nested && theirs.length > mine.length) {
      let key = mine.reduce((most, e) => Math.max(most, e.key), -1);
      for (const extra of theirs.slice(mine.length)) {
        key++;
        for (const s of moved(extra.shapes, other.viewBox, extra.pose, 0, 0, 0, t)) out.push({ ...s, clone: key });
      }
      if (!tagged) return { viewBox: geo.viewBox, shapes: out.map((s, i) => (i < geo.shapes.length ? { ...s, clone: i } : s)) };
    }
    const untouched = tagged && !nested ? geo.shapes.filter((s) => (s.clone ?? -1) < 0) : [];
    return { viewBox: geo.viewBox, shapes: [...out, ...untouched] };
  },
});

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
