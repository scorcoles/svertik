import { transformForce, withTags, type Geometry, type Shape, type Vec2 } from '../geometry';
import { defineModifier, deg, fromFraction, resolveParams, type ModifierContext } from '../modifier';
import { apply, IDENTITY, invert, uprightBounds } from '../matrix';
import { physics, playBaked } from './physics';
import { bakedMotion } from '../bake';
import { fall3d, fallOnGPU, noteRoom3d, standing } from './gravity3d';
import { solidBatchOf } from '../solidshape';

const MAX_TIME = 3600;

/**
 * Gravity: drops each element of the drawing onto a floor. It runs in Physics' live world (it steps forward from
 * the previous frame), so what it drops may change while it falls (Noise, Partition's Drift, an animated shape):
 * the bodies follow, nothing is replayed from the start. Its own pull and floor go on every shape; with Document
 * → Walls, the document's edges hold them too. Inside a group with Physics it doesn't simulate on its own: that
 * Physics takes its pull and floor for these bodies.
 */
export const gravity = defineModifier({
  type: 'gravity',
  label: 'Gravity',
  kind: 'effector',
  history: true,
  params: {
    time: { type: 'number', default: 1, defaultExpr: 'scene.time', min: 0, max: MAX_TIME, step: 0.01, label: 'Time (s)', sliderCurve: 'quadratic' },
    gravity: { type: 'number', default: 1, min: 0, max: 100, step: 0.01, label: 'Gravity', unit: 'fraction', sliderCurve: 'quadratic' },
    // An object that pulls them from every side, instead of down (svertikGL: solids and a Clone's flat copies).
    towards: { type: 'node', default: '', label: 'Towards' },
    // Document: on the document's bottom edge (its centre), wherever the object is; Object: Floor position, in fractions of the object's box.
    floorAt: { type: 'enum', default: 'document', options: ['document', 'object'] as const, label: 'Floor', animatable: false },
    floor: { type: 'point', default: [0.5, 1.5], unit: 'fraction', label: 'Floor position', handle: false, showIf: { floorAt: ['object'] } },
    rotation: { type: 'angle', default: 0, label: 'Floor rotation', ramp: false },
    collisions: { type: 'boolean', default: false, label: 'Body collisions', animatable: false, group: 'Contacts' },
    solids: { type: 'nodes', default: [], label: 'Solids', animatable: false, random: false, group: 'Contacts' },
    friction: { type: 'number', display: 'percent', default: 0.7, min: 0, max: 1, step: 0.01, label: 'Friction', ramp: false },
    bounce: { type: 'number', display: 'percent', default: 0.15, min: 0, max: 1, step: 0.01, label: 'Bounce', ramp: false },
    settle: { type: 'number', default: 0, min: 0, max: 120, step: 0.5, unit: 's', label: 'Rest after', group: 'Contacts', animatable: false },
  },
  apply(geo, p, ctx): Geometry {
    // Nothing to drop, or no time yet: the input as it is (a solid's room noted for the editor).
    if (!geo.shapes.length || (!ctx.inWorld && !(p.time > 0))) {
      const one = geo.solid3d && geo.solid3d.shapes === geo.shapes ? geo.solid3d : geo.solids3d;
      if (!ctx.inWorld && one && geo.shapes.length) noteRoom3d(geo, one, p, ctx);
      return geo;
    }
    const baked = ctx.inWorld ? null : bakedMotion(ctx.baked);
    if (baked) return playBaked(geo, baked, Math.min(MAX_TIME, p.time), ctx.history?.now);
    // A solid or a Clone 3D's copies: rigid bodies that fall and tumble in depth.
    // (Where the renderer keeps solids whole, svertikGL, it simulates their fall too.)
    const fall = ctx.solids && geo.shapes.every((shape) => !!solidBatchOf(shape)) ? fallOnGPU : fall3d;
    if (!ctx.inWorld && geo.solid3d && geo.solid3d.shapes === geo.shapes) return fall(...standing(geo, geo.solid3d, ctx), { ...p, time: Math.min(MAX_TIME, p.time) }, ctx);
    if (!ctx.inWorld && geo.solids3d && geo.solids3d.flatMap((one) => one.shapes).every((shape, i) => shape === geo.shapes[i]) && geo.solids3d.reduce((n, one) => n + one.shapes.length, 0) === geo.shapes.length) return fall(...standing(geo, geo.solids3d, ctx), { ...p, time: Math.min(MAX_TIME, p.time) }, ctx);
    const force = gravityPull(p, ctx);
    const mark = (g: Geometry): Geometry => ({ ...g, shapes: g.shapes.map((shape) => withTags(shape, { force })) });
    const marked = mark(geo);
    // Inside a group with Physics, that Physics owns the clock, the contacts and the bodies.
    if (ctx.inWorld) return marked;
    // Physics reads its input in the past (to start from it, and to see when the pieces changed): there too the
    // shapes carry this pull and floor, or the world would start without them and only feel them from now on.
    const history = ctx.history && { ...ctx.history, at: (t: number) => { const then = ctx.history!.at(t); return then ? { ...then, geo: mark(then.geo) } : null; } };
    return physics.apply(marked, worldOf(p), { ...ctx, ...(history ? { history } : {}) });
  },
});

/** What fallTogether keeps between frames for elements that come in the same. */
export interface Fall { pull?: string; marked?: Geometry }

/**
 * In a Field, Range or Stagger: all its elements in one world (they can hit one another), each with the pull its weight
 * gives it, measured on the whole drawing as outside one. The elements as they end up, in order.
 */
export function fallTogether(parts: { geo: Geometry; weight: number }[], params: Record<string, unknown>, ctx: ModifierContext, kept: Fall = {}): Geometry[] {
  const p = resolveParams(gravity.params, params), whole: ModifierContext = { ...ctx, bounds: ctx.whole ?? ctx.bounds, children: [], weight: undefined, element: undefined };
  if (!ctx.inWorld && !(p.time > 0)) return parts.map((part) => part.geo);
  const forces = new Map<number, ReturnType<typeof gravityPull>>();
  // Each element's number, if the drawing has them (a Clone's copies, letters): nothing to write and put back then.
  const partOf = new Map<number, number>();
  const numbered = parts.every(({ geo }, i) => geo.shapes.every(({ clone }) => clone !== undefined && clone >= 0 && (partOf.get(clone) ?? i) === i && !!partOf.set(clone, i)));
  const pull = JSON.stringify([gravityPull(p, whole), numbered]);
  const shapes = kept.pull === pull ? [] : parts.flatMap(({ geo, weight }, i) => {
    let force = forces.get(weight);
    if (!force) forces.set(weight, (force = gravityPull({ ...p, gravity: p.gravity * weight }, whole)));
    return geo.shapes.map((shape) => withTags(shape, numbered ? { force } : { force, clone: i }));
  });
  // (The same elements under the same pull: the very same drawing, so Physics knows it without reading it again.)
  const marked: Geometry = kept.pull === pull ? kept.marked! : { viewBox: parts[0]!.geo.viewBox, shapes };
  kept.pull = pull;
  kept.marked = marked;
  const out = ctx.inWorld ? marked : physics.apply(marked, worldOf(p), whole);
  const back = parts.map(({ geo }) => ({ ...geo, shapes: [] as Shape[] }));
  for (const shape of out.shapes) {
    if (numbered) back[partOf.get(shape.clone!)!]!.shapes.push(shape);
    else { const i = shape.clone!; back[i]!.shapes.push(withTags(shape, { clone: parts[i]!.geo.shapes[0]!.clone })); }
  }
  return back;
}

/** A Physics world of its elements, with no pull of its own (each shape carries Gravity's). */
const worldOf = (p: { time: number; collisions: boolean; solids: string[]; friction: number; bounce: number; settle: number }) => resolveParams(physics.params, {
  time: Math.min(MAX_TIME, Math.max(0, p.time)), acceleration: [0, 0], collisions: p.collisions, solids: p.solids,
  friction: p.friction, bounce: p.bounce, settle: p.settle,
});

/**
 * The pull (straight down the page, Gravity × the drawing's larger side per s²) and the floor (on the document's
 * bottom edge, or at Floor position in the drawing's box; Floor rotation from the scene's horizon), in this stack's
 * coordinates: worked out in the scene (where "down" and the horizon are) and brought back.
 */
export function gravityPull(p: { gravity: number; floorAt: string; floor: [number, number]; rotation: number }, ctx: ModifierContext) {
  const frame = ctx.scene?.documentFrame ?? ctx.scene?.frame;
  const onDocument: Vec2 | null = p.floorAt === 'document' && ctx.scene?.document && frame
    ? apply(ctx.scene.document, [frame.x + frame.width / 2, frame.y + frame.height]) as Vec2 : null;
  const world = ctx.scene?.world;
  const turned = !!world && !world.every((v, i) => v === IDENTITY[i]) && Math.abs(world[0] * world[3] - world[1] * world[2]) > 1e-12;
  const box = uprightBounds(ctx.bounds, turned ? world! : IDENTITY);
  const size = Math.max(box.width, box.height) || 1, angle = deg(p.rotation);
  const inScene = {
    acceleration: [0, Math.max(0, p.gravity) * size] as Vec2,
    plane: { point: onDocument ? (turned ? apply(world!, onDocument) as Vec2 : onDocument) : fromFraction(box, p.floor), normal: [-Math.sin(angle), Math.cos(angle)] as Vec2 },
  };
  return turned ? transformForce(inScene, invert(world!)) : inScene;
}
