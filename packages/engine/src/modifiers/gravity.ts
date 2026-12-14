import { transformForce, withTags, type Geometry, type Vec2 } from '../geometry';
import { defineModifier, deg, fromFraction, resolveParams, type ModifierContext } from '../modifier';
import { apply, IDENTITY, invert, uprightBounds } from '../matrix';
import { physics } from './physics';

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
    gravity: { type: 'number', default: 1, min: 0, max: 10, step: 0.01, label: 'Gravity', unit: 'fraction' },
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
    // Nothing to drop, or no time yet: the input as it is.
    if (!geo.shapes.length || (!ctx.inWorld && !(p.time > 0))) return geo;
    const force = forceOf(p, ctx);
    const mark = (g: Geometry): Geometry => ({ ...g, shapes: g.shapes.map((shape) => withTags(shape, { force })) });
    const marked = mark(geo);
    // Inside a group with Physics, that Physics owns the clock, the contacts and the bodies.
    if (ctx.inWorld) return marked;
    // On its own: a Physics world of these elements, with no pull of its own (each shape carries Gravity's).
    const settings = resolveParams(physics.params, {
      time: Math.min(MAX_TIME, Math.max(0, p.time)), acceleration: [0, 0], collisions: p.collisions, solids: p.solids,
      friction: p.friction, bounce: p.bounce, settle: p.settle,
    });
    // Physics reads its input in the past (to start from it, and to see when the pieces changed): there too the
    // shapes carry this pull and floor, or the world would start without them and only feel them from now on.
    const history = ctx.history && { ...ctx.history, at: (t: number) => { const then = ctx.history!.at(t); return then ? { ...then, geo: mark(then.geo) } : null; } };
    return physics.apply(marked, settings, { ...ctx, ...(history ? { history } : {}) });
  },
});

/**
 * The pull (straight down the page, Gravity × the drawing's larger side per s²) and the floor (on the document's
 * bottom edge, or at Floor position in the drawing's box; Floor rotation from the scene's horizon), in this stack's
 * coordinates: worked out in the scene (where "down" and the horizon are) and brought back.
 */
function forceOf(p: { gravity: number; floorAt: string; floor: [number, number]; rotation: number }, ctx: ModifierContext) {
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
