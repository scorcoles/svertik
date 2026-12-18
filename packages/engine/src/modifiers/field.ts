import { brightnessAt, brightnessSampler } from '../brightness';
import { bounds, flatten, insidePolygons, type Geometry, type Vec2 } from '../geometry';
import { ease, type Ease } from '../animation';
import { apply } from '../matrix';
import { defineModifier, fromFraction, type FieldPatch } from '../modifier';
import { noise2D } from '../random';
import { areaWithin } from './area';
import { weighedDeformers } from './keepbounds';
import { applyWeighted, keyFor, smooth, weightsBefore } from './weighted';

/**
 * Field: the nested effects act more or less on each element
 * depending on where it is relative to a shape (ellipse, plane, box, or another object of the scene). Moving the field sweeps the drawing.
 * Circle and Box take Width and Height (and turn with Angle); Linear fades over Distance in the direction of Angle.
 * Object: full inside the outline of that object (as it is drawn now: it may move, be hidden, be a text or a
 * drawing) and fading over Distance outside it; with Outline only, full on its outline and fading over Distance to
 * both sides (a band that follows the edge: elements light up as the outline passes them).
 * Image: another object as a map: each element weighs as bright as that object is under it (white 1, black or
 * nothing 0), its fills, gradients and pictures as they are drawn now (it may be hidden, move, be a photo); Curve
 * shapes the brightness and Invert takes the dark parts.
 * Noise: a soft random pattern over the drawing instead of a place: Frequency is how fine it is, Coverage how much
 * of the drawing it reaches, and Speed makes it change in time (patches that come and go, without moving sideways).
 * Contain says when an element is inside: its centre, all of it (full) or any part of it (partial). Points weighs
 * every point of the drawing where it is instead: only the nested deformers act (Lift, Noise, Twist, Wave…), each
 * point going as far as the field's weight there, so a drawing bends more where the field is (a Linear field: whole
 * at the top, all lifted at the bottom). Blend and Decay don't apply to it.
 * Softness: how much of the edge is a transition (0, a hard cut; 1, all gradient).
 * Curve: how the weight goes across that transition (Smooth by default; the others, the timeline's curves).
 * Blend: how its weight meets the one the Field before it in the stack gave each element (Normal: its own alone).
 * So two Fields make one area: a circle Multiplied by a plane is half a circle; Subtract cuts a hole. A Field with
 * nothing nested only gives its weight to the next one.
 * Decay (seconds): an element the field has left keeps its weight and loses it over that time, so a moving field
 * leaves a wake. It remembers the frame before, as smooth() does: only while the scene plays on, frame after frame.
 * From an Effector node, the field is a place in the scene (fractions of the document) shared by all its targets.
 */
/**
 * Decay's memory: each element's weight at the last time seen, per Field. `now` is being written for this time;
 * `before` is the time before it (kept apart, so the same frame worked out again gives the same answer).
 */
interface Wake { t: number; now: Map<number, number>; before: Map<number, number> | null; tBefore: number }
const wakes = new Map<string, Wake>();
function wakeOf(id: string, time: number): { now: Map<number, number>; before: Map<number, number> | null; elapsed: number } {
  let wake = wakes.get(id);
  // Nothing remembered, a step back in time or a jump of more than a second: it starts again from what there is.
  if (!wake || !Number.isFinite(time) || time < wake.t - 1e-9 || time - wake.t > 1) {
    if (wakes.size > 64) wakes.clear();
    wakes.set(id, (wake = { t: time, now: new Map(), before: null, tBefore: time }));
  } else if (time > wake.t + 1e-9) {
    wake.before = wake.now;
    wake.tBefore = wake.t;
    wake.t = time;
  }
  wake.now = new Map();
  return { now: wake.now, before: wake.before, elapsed: wake.t - wake.tBefore };
}

/** How the weight crosses the soft edge: Smooth (the usual one) or one of the timeline's curves. */
const CURVES = ['smooth', 'linear', 'ease-in', 'ease-out', 'ease-in-out', 'expo-in', 'expo-out', 'bounce-out'] as const;

/** More Fields than these in a row are weighed by the engine. */
const MOST_PATCHES = 4;

export const field = defineModifier({
  type: 'field',
  label: 'Field',
  kind: 'effector',
  params: {
    shape: { type: 'enum', default: 'circle', options: ['circle', 'linear', 'box', 'object', 'image', 'noise'] as const, animatable: false },
    target: { type: 'node', default: '', label: 'Object', showIf: { shape: ['object', 'image'] } },
    edge: { type: 'boolean', default: false, label: 'Outline only', animatable: false, showIf: { shape: ['object'] } },
    center: { type: 'point', default: [0.5, 0.5], unit: 'fraction', label: 'Center', showIf: { shape: ['circle', 'linear', 'box'] } },
    width: { type: 'number', default: 0.7, min: 0.01, max: 4, step: 0.01, unit: 'fraction', label: 'Width', ramp: false, showIf: { shape: ['circle', 'box'] } },
    height: { type: 'number', default: 0.7, min: 0.01, max: 4, step: 0.01, unit: 'fraction', label: 'Height', ramp: false, showIf: { shape: ['circle', 'box'] } },
    distance: { type: 'number', default: 0.35, min: 0.01, max: 2, step: 0.01, unit: 'fraction', label: 'Distance', ramp: false, showIf: { shape: ['linear', 'object'] } },
    frequency: { type: 'number', default: 3, min: 0.1, max: 40, step: 0.1, label: 'Frequency', ramp: false, showIf: { shape: ['noise'] } },
    coverage: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Coverage', ramp: false, showIf: { shape: ['noise'] } },
    speed: { type: 'number', default: 0, min: 0, max: 10, step: 0.01, label: 'Speed', ramp: false, showIf: { shape: ['noise'] } },
    seed: { type: 'seed', default: 1, showIf: { shape: ['noise'] } },
    contain: { type: 'enum', default: 'center', options: ['center', 'full', 'partial', 'points'] as const, label: 'Contain', animatable: false },
    softness: { type: 'number', display: 'percent', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Softness', ramp: false, showIf: { shape: ['circle', 'linear', 'box', 'object', 'noise'] } },
    curve: { type: 'enum', default: 'smooth', options: CURVES, label: 'Curve', animatable: false },
    angle: { type: 'angle', default: 0, ramp: false, label: 'Angle', showIf: { shape: ['circle', 'linear', 'box'] } },
    invert: { type: 'boolean', default: false, label: 'Invert', animatable: false },
    amount: { type: 'number', display: 'percent', default: 1, min: 0, max: 1, step: 0.01, label: 'Amount', ramp: false },
    decay: { type: 'number', default: 0, min: 0, max: 10, step: 0.01, unit: 's', label: 'Decay', group: 'Decay', ramp: false },
    time: { type: 'number', default: 0, defaultExpr: 'scene.time', idleWhen: { decay: 0, speed: 0 }, min: 0, step: 0.01, unit: 's', group: 'Decay', label: 'Time', random: false, ramp: false },
    blend: { type: 'enum', default: 'normal', options: ['normal', 'add', 'subtract', 'multiply', 'min', 'max'] as const, label: 'Blend', animatable: false },
    unit: { type: 'enum', default: 'elements', options: ['elements', 'words', 'lines'] as const, animatable: false },
  },
  apply(geo, p, ctx) {
    // Where the field is measured: the scene's document (from an Effector node) or this drawing's box.
    const space = ctx.scene;
    const b = space?.frame ?? ctx.bounds;
    // Another object's outline comes in this drawing's own coordinates: measured there.
    const toField = space && p.shape !== 'object' && p.shape !== 'image' ? (q: Vec2) => apply(space.world, q) : (q: Vec2) => q;
    const size = Math.max(b.width, b.height) || 1;
    const c = fromFraction(b, p.center);
    // Half extents of the circle/box and the fade distance of the plane, in px.
    const hw = Math.max(1e-6, (p.width * size) / 2);
    const hh = Math.max(1e-6, (p.height * size) / 2);
    const D = Math.max(1e-6, p.distance * size);
    const a = (p.angle * Math.PI) / 180;
    const [ux, uy] = [Math.cos(a), Math.sin(a)];
    // Object: its outlines as polylines; inside the closed ones is the field at full.
    let outlines: { points: Vec2[]; closed: boolean }[] = [];
    if (p.shape === 'object') {
      const other = p.target ? ctx.target?.(p.target) : null;
      if (!other) return geo;
      outlines = other.shapes.flatMap((s) => s.subpaths.map((sp) => ({ points: flatten(sp), closed: !!sp.closed }))).filter((o) => o.points.length > 1);
      if (!outlines.length) return geo;
    }
    // Image: the other object as it is drawn now, a map of brightness.
    let map: Geometry | null = null;
    if (p.shape === 'image') {
      // (Its paint counts: brightness is what it reads.)
      map = p.target ? ctx.target?.(p.target, true) ?? null : null;
      if (!map) return geo;
    }
    // (For many elements, the map is worked out once on a grid and read from it.)
    const bright = map ? (geo.shapes.length > 2000 ? brightnessSampler(map, bounds(map)) : (q: Vec2) => brightnessAt(map!, q)) : null;
    const around = outlines.length ? areaWithin(outlines, bounds(ctx.target!(p.target)!), D) : null;
    const outside = (q: Vec2) => (!p.edge && around!.inside(q) ? 0 : around!.near(q) / D);
    // Noise: two patterns, the one of this moment of its evolution and the next, crossed over as time goes by.
    const turn = p.speed * p.time, step = Math.floor(turn), between = smooth(turn - step);
    const patterns = p.shape === 'noise' ? [noise2D(p.seed * 7919 + step), noise2D(p.seed * 7919 + step + 1)] as const : null;
    const f = Math.max(0.1, p.frequency) / size;
    const share = Math.max(1e-6, Math.min(1, p.coverage));
    // Normalised distance of a point (0 at the centre of the shape, 1 at its edge).
    const distance = ([px, py]: Vec2) => {
      if (p.shape === 'object') return outside([px, py]);
      // (As a distance: 0 where the map is white, 1 where it is black; all of it is the edge.)
      if (bright) return 1 - bright([px, py]);
      if (patterns) {
        const u = (px - b.x) * f, v = (py - b.y) * f;
        const n = patterns[0](u, v) * (1 - between) + patterns[1](u, v) * between;
        // The noise's values gather around 0: spread, so Coverage is about the share of the drawing it reaches.
        return (1 - Math.max(0, Math.min(1, 0.5 + n * 1.2))) / share;
      }
      const [x, y] = [px - c[0], py - c[1]];
      if (p.shape === 'linear') {
        // Plane: full behind the line (in the direction of the angle) and fading over Distance.
        const s = x * ux + y * uy;
        return s <= 0 ? 0 : s / D;
      }
      // Local axes of the shape, turned by Angle.
      const [lx, ly] = [(x * ux + y * uy) / hw, (-x * uy + y * ux) / hh];
      return p.shape === 'box' ? Math.max(Math.abs(lx), Math.abs(ly)) : Math.hypot(lx, ly);
    };
    const elementDistance = (part: Geometry) => {
      if (p.contain === 'center') {
        const pb = bounds(part);
        return distance(toField([pb.x + pb.width / 2, pb.y + pb.height / 2]));
      }
      // Its outline: all of it inside (full) is its farthest point; touching (partial), its nearest one.
      const polys = part.shapes.flatMap((s) => s.subpaths.map((sp) => flatten(sp).map(toField)));
      const ds = polys.flat().map(distance);
      if (!ds.length) return Infinity;
      if (p.contain === 'full') return Math.max(...ds);
      // The field can also sit inside the element without touching its outline.
      if ((p.shape === 'circle' || p.shape === 'box') && insidePolygons(polys, c)) return 0;
      return Math.min(...ds);
    };
    // Normalised distance → weight, with a softened edge.
    const falloff = (d: number) => {
      const inner = map ? 0 : 1 - Math.max(0, Math.min(1, p.softness));
      if (d <= inner) return 1;
      if (d >= 1) return 0;
      const t = 1 - (d - inner) / (1 - inner || 1);
      return p.curve === 'smooth' ? smooth(t) : Math.max(0, Math.min(1, ease(p.curve as Ease, t)));
    };
    if (p.contain === 'points') {
      const children = ctx.children.filter((c) => c.enabled && c.def.kind === 'deformer');
      if (!children.length || !geo.shapes.length) return geo;
      return weighedDeformers(geo, children, ctx, (q) => {
        const w = falloff(distance(toField(q)));
        return Math.max(0, Math.min(1, (p.invert ? 1 - w : w) * p.amount));
      });
    }
    const earlier = p.blend === 'normal' ? undefined : weightsBefore(geo, ctx.id);
    const wake = p.decay > 0 ? wakeOf(`${ctx.id ?? ''}|${p.unit}|${space ? space.world.join(',') : ''}`, p.time) : null;
    // A Noise by each element's centre is a rule a renderer can follow by itself, after others that are too.
    let patches: FieldPatch[] | undefined;
    if (patterns && p.contain === 'center' && p.unit === 'elements' && !space && !wake && (p.curve === 'smooth' || p.curve === 'linear') && (!earlier || (earlier.patches && earlier.patches.length < MOST_PATCHES))) {
      patches = [...(earlier?.patches ?? []), {
        seed: p.seed, step, between, x: b.x, y: b.y, frequency: f, share, inner: 1 - Math.max(0, Math.min(1, p.softness)), amount: p.amount,
        curve: p.curve, invert: p.invert, blend: (earlier ? p.blend : 'normal') as FieldPatch['blend'],
      }];
    }
    // What the weights come from, if nothing but the drawing, these values and the object's outline.
    const seen = p.shape === 'object' ? ctx.target?.fingerprint?.(p.target) : 0;
    const still = wake || earlier || map || (patterns && p.speed) || seen === undefined ? undefined : JSON.stringify([{ ...p, time: 0 }, seen, space?.frame, space?.world]);
    // A renderer's packed copies, by their centres: each one's weight with no shape made for it.
    const at = ctx.atPoints;
    if (at) {
      if (p.contain !== 'center' || p.unit !== 'elements' || wake || earlier) return geo;
      for (let i = 0, n = at.weights.length; i < n; i++) {
        const w = falloff(distance(toField([at.points[i * 2]!, at.points[i * 2 + 1]!])));
        at.weights[i] = Math.max(0, Math.min(1, (p.invert ? 1 - w : w) * p.amount));
      }
      at.done = true;
      return geo;
    }
    const made = applyWeighted(
      geo,
      ctx,
      keyFor(geo, p.unit),
      (key, _i, _n, part) => {
        const w = falloff(elementDistance(part));
        let reach = p.invert ? 1 - w : w;
        if (wake) {
          // What it had the frame before, less what that time takes away.
          if (wake.before) reach = Math.max(reach, (wake.before.get(key) ?? 0) - wake.elapsed / p.decay);
          wake.now.set(key, reach);
        }
        const own = reach * p.amount;
        // What the Field before left on this element; the first Field of a stack has nothing to blend with.
        const before = earlier?.weights().get(part.shapes[0]!);
        if (before === undefined) return own;
        switch (p.blend) {
          case 'add': return before + own;
          case 'subtract': return before - own;
          case 'multiply': return before * own;
          case 'min': return Math.min(before, own);
          default: return Math.max(before, own);
        }
      },
      1,
      [0, 1],
      undefined,
      true,
      patches,
      still,
    );
    // (A wake is of every frame: what each element had in this one is worked out even if nothing asks for it.)
    if (wake && made === geo) weightsBefore(geo, undefined)?.weights();
    return made;
  },
});
