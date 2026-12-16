import { line, subdivide, type Geometry, type PinSpec, type Shape, type SoftMaterial, type SubPath, type Vec2, type WindSpec } from '../geometry';
import { airAt } from './wind-field';
import { insideFill, prepare } from './halftone';

export interface SoftSettings {
  acceleration: Vec2; friction: number; bounce: number; floor: Vec2 | null; rotation: number; collisions: boolean;
  /** Air drag (1/s): particles lose this fraction of their speed per second. */
  damping?: number;
}
interface Link { a: number; b: number; length: number; bend: boolean; body?: boolean; material: SoftMaterial; rigid: boolean }
interface Path { shape: number; sub: number; ids: number[]; source: SubPath; area: number; volume: number; group: string }
interface Body { ids: number[]; rest: Vec2[]; material: SoftMaterial; rigid: boolean }
/**
 * Pins, per particle: `free` (0 fixed: Immovable, or a Pin at Strength 1), how strongly it is held (`hold`,
 * 0 none), where (`anchor`, x y pairs), the Pin that holds it (`key`, '' none) and, for one that follows an
 * object, where that object was when the anchor was last set (`from`, x y pairs). They are chosen when an
 * element starts and travel with it in the state: a Region or object that moves later doesn't change them.
 */
export interface PinState { free: number[]; hold: Float64Array; anchor: Float64Array; key: string[]; from: Float64Array }
/** `pins`: absent, the plan's. `t`: the simulation's time (s), for the wind's gusts; absent, 0. */
export interface Frame { pos: Float64Array; vel: Float64Array; pending: Set<number>; pins?: PinState; t?: number }
type Plane = NonNullable<NonNullable<Shape['force']>['plane']>;
export interface SoftPlan {
  base: Geometry; rest: Float64Array; initial: Frame; free: number[]; radius: number[]; damping: number[]; surface: number[];
  /** The pins of an element that starts with this input; `follows`, where each Pin's object is now (by key). */
  pins: PinState; follows: Map<string, Vec2>;
  /** Per particle, its inverse mass when free (0 if Immovable): what a Pin that lets it go gives back. */
  lightness: number[];
  /** Per particle: the air it moves through (its shape's Winds) and its neighbours along its contour (x2: before, after; -1 none). */
  winds: WindSpec[][]; neighbours: Int32Array;
  /** Per particle: the pull and floors of a Gravity inside Physics (on top of the world's). */
  pull: Float64Array; planes: Plane[][];
  paths: Path[]; links: Link[]; bodies: Body[];
  /** `identity`: which element it is (node and element key), to carry it over when the input changes. */
  groups: { ids: number[]; paths: Path[]; identity: string }[];
  replay?: { key: string; stepper: SoftStepper; checkpoints: Frame[]; latest: { step: number; frame: Frame } };
}
interface Solid { polys: Vec2[][]; evenodd: boolean; box: [number, number, number, number] }
const HZ = 120, INTERVAL = 30, ITERATIONS = 8;
/** How much of an overlap that was already there is undone at each pass. */
const PART = 0.03;
/** A pin's spring at Strength just under 1 (rad/s): about 13 Hz; it scales with Strength. */
const PIN_RATE = 80;
/** How much of the air moving along a surface it still catches (a flag catches it broadside). */
const ALONG = 0.15;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
// Plans (and their replay checkpoints) by input content: the input geometry is a new object on every frame,
// so a cache keyed by object identity rebuilt the plan and re-simulated from 0 s each frame.
const materialPlans = new Map<string, SoftPlan>();

function inputKey(geo: Geometry, size: number): string {
  let hash = 2166136261;
  const add = (value: string) => { for (let i = 0; i < value.length; i++) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 16777619); } };
  for (const shape of geo.shapes) {
    add(JSON.stringify([shape.softBody ?? null, shape.pins ?? null, shape.wind ?? null, shape.impulse ?? null, shape.force ?? null, shape.bodyGroup ?? null, shape.clone ?? null, shape.node ?? null, shape.style.fill !== 'none']));
    for (const path of shape.subpaths) {
      add(JSON.stringify([path.closed, path.start]));
      for (const segment of path.segs) add(JSON.stringify([segment.c1, segment.c2, segment.p]));
    }
  }
  return `${(hash >>> 0).toString(36)}:${geo.shapes.length}:${size}`;
}

// Pinned points need the particle solver too: a Pin on a shape without Soft Body holds a rigid body by them.
/**
 * A Pin on a rigid shape (no Soft Body) that holds it fully at Strength 1 in place (two or more
 * Points, or a Region) or by one Point: the rigid simulation does it itself, a fixed body or a hinge, without
 * turning the world into particles. Anything else (a spring below Strength 1, Path ends, Anchor Object) is
 * material. Null when the shape has no such Pin.
 */
export function rigidPin(shape: Shape): { fixed: true } | { hinge: Vec2 } | null {
  if (!shape.pins?.length || shape.softBody) return null;
  if (shape.pins.some((pin) => pin.strength < 1 || pin.follow || pin.ends)) return null;
  const centres = shape.pins.flatMap((pin) => pin.centres ?? []);
  if (shape.pins.some((pin) => pin.region?.length) || centres.length >= 2) return { fixed: true };
  return centres.length === 1 ? { hinge: centres[0]! } : null;
}
export const hasSoftMaterial = (geo: Geometry) => geo.shapes.some((s) => (s.pins?.length && !rigidPin(s)) || (s.softBody && s.subpaths.some((path) => s.softBody!.mode === 'auto' || (s.softBody!.mode === 'fibers' ? !path.closed : path.closed))));

/** Internal constitutive solver. Gravity/Physics supply every force, clock and contact setting. */
export function materialDynamics(geo: Geometry, time: number, settings: SoftSettings, targets: Geometry[], size: number): Geometry {
  const plan = softPlanOf(geo, size);
  return plan.paths.length ? softGeometry(plan, simulateSoft(plan, time, settings, targets, size)) : geo;
}

/** The material plan of an input (kept by content: the input is a new object on every frame). */
export function softPlanOf(geo: Geometry, size: number): SoftPlan {
  const key = inputKey(geo, size);
  let plan = materialPlans.get(key);
  if (plan) { materialPlans.delete(key); materialPlans.set(key, plan); }
  else {
    plan = buildSoftPlan(geo, size);
    materialPlans.set(key, plan);
    if (materialPlans.size > 64) materialPlans.delete(materialPlans.keys().next().value!);
  }
  return plan;
}

export function buildSoftPlan(geo: Geometry, size: number): SoftPlan {
  let length = 0;
  for (const s of geo.shapes) for (const path of s.subpaths) {
    let from = path.start;
    for (const seg of path.segs) { length += Math.hypot(seg.c1[0] - from[0], seg.c1[1] - from[1]) + Math.hypot(seg.c2[0] - seg.c1[0], seg.c2[1] - seg.c1[1]) + Math.hypot(seg.p[0] - seg.c2[0], seg.p[1] - seg.c2[1]); from = seg.p; }
  }
  // A contour's particle count follows its perimeter, not the source object's longest side.
  // Long thin arms need a coarse material cage, rather than hundreds of render vertices.
  const base: Geometry = { ...geo, shapes: geo.shapes.map((shape) => ({ ...shape, subpaths: shape.subpaths.map((path) => {
    let perimeter = 0, from = path.start;
    for (const seg of path.segs) { perimeter += Math.hypot(seg.c1[0] - from[0], seg.c1[1] - from[1]) + Math.hypot(seg.c2[0] - seg.c1[0], seg.c2[1] - seg.c1[1]) + Math.hypot(seg.p[0] - seg.c2[0], seg.p[1] - seg.c2[1]); from = seg.p; }
    const samples = Math.max(4, Math.min(64, shape.softBody?.segments ?? 16));
    return subdivide({ viewBox: geo.viewBox, shapes: [{ ...shape, subpaths: [path] }] }, Math.max(perimeter / samples, length / 4096, 0.25)).shapes[0]!.subpaths[0]!;
  }) })) };
  const points: number[] = [], velocities: number[] = [], free: number[] = [], radius: number[] = [], damping: number[] = [], surface: number[] = [];
  const pull: number[] = [], planes: Plane[][] = [], winds: WindSpec[][] = [];
  const identities = new Map<string, string>();
  const paths: Path[] = [], links: Link[] = [];
  const groups = new Map<string, { ids: number[]; closed: boolean; paths: number; explicit: boolean; material: SoftMaterial; rigid: boolean }>();
  base.shapes.forEach((s, si) => s.subpaths.forEach((source, sub) => {
    if (!source.segs.length) return;
    const material = s.softBody;
    const rigid = !material || (material.mode === 'fibers' && source.closed) || (material.mode === 'bodies' && !source.closed);
    const p: SoftMaterial = rigid ? { mode: 'auto', body: 'outline', stiffness: 1, bending: 1, volume: 0, damping: 0, recovery: 10, segments: 24 } : material!;
    let path = source;
    const end = path.segs.at(-1)!.p;
    if (path.closed && Math.hypot(end[0] - path.start[0], end[1] - path.start[1]) > 1e-8) path = { ...path, segs: [...path.segs, line(end, path.start)] };
    const samples = [path.start, ...path.segs.map((seg) => seg.p)];
    if (path.closed) samples.pop();
    const ids: number[] = [], internalIds: number[] = [], center: Vec2 = [samples.reduce((n, v) => n + v[0], 0) / samples.length, samples.reduce((n, v) => n + v[1], 0) / samples.length];
    const [vx, vy] = s.impulse?.velocity ?? [0, 0], spin = s.impulse?.spin ?? 0;
    const force = s.force, own = force?.plane ? [force.plane] : [];
    const air = s.wind ?? [];
    const forceOf = () => { pull.push(force?.acceleration[0] ?? 0, force?.acceleration[1] ?? 0); planes.push(own); winds.push(air); };
    samples.forEach((q, i) => {
      forceOf();
      ids.push(points.length / 2); points.push(q[0], q[1]);
      velocities.push(vx - spin * (q[1] - center[1]), vy + spin * (q[0] - center[0]));
      damping.push(p.damping);
      free.push(s.impulse?.immovable ? 0 : 1);
      radius.push(path.closed || !s.style.stroke || s.style.stroke === 'none' ? 0 : Math.max(0, Number(s.style['stroke-width'] ?? 1)) / 2);
      surface.push(1);
    });
    const connect = (a: number, b: number, bend: boolean) => links.push({ a, b, bend, material: p, rigid, length: Math.hypot(points[a * 2]! - points[b * 2]!, points[a * 2 + 1]! - points[b * 2 + 1]!) });
    const n = ids.length;
    for (let i = 0; i < n - (path.closed ? 0 : 1); i++) connect(ids[i]!, ids[(i + 1) % n]!, false);
    if (n > 2) for (let i = 0; i < n - (path.closed ? 0 : 2); i++) connect(ids[i]!, ids[(i + 2) % n]!, true);
    // A beam adds a flexible inner spine and cross-sections. The paired surface
    // points keep each section together, so contact bends the whole body instead
    // of letting its lower outline fold independently.
    if (path.closed && !rigid && p.body === 'beam' && n >= 8) {
      const local = ids.map((id) => [points[id * 2]!, points[id * 2 + 1]!] as Vec2);
      const mx = local.reduce((sum, q) => sum + q[0], 0) / n, my = local.reduce((sum, q) => sum + q[1], 0) / n;
      let xx = 0, xy = 0, yy = 0;
      for (const q of local) { const x = q[0] - mx, y = q[1] - my; xx += x * x; xy += x * y; yy += y * y; }
      const angle = Math.atan2(2 * xy, xx - yy) / 2, axis: Vec2 = [Math.cos(angle), Math.sin(angle)], normal: Vec2 = [-Math.sin(angle), Math.cos(angle)];
      const along = local.map((q) => q[0] * axis[0] + q[1] * axis[1]), across = local.map((q) => q[0] * normal[0] + q[1] * normal[1]);
      const min = Math.min(...along), max = Math.max(...along), thickness = Math.max(...across) - Math.min(...across), length = max - min;
      if (length > Math.max(thickness * 2.5, 1)) {
        const sections = Math.max(3, Math.min(24, Math.floor(n / 2), Math.ceil(length / Math.max(thickness, 1))));
        const spine: number[] = [], sectionLinks = new Set<string>();
        for (let section = 0; section <= sections; section++) {
          const sAt = min + length * section / sections, halfWindow = length / sections * 0.55;
          let candidates = ids.map((id, i) => ({ id, i, distance: Math.abs(along[i]! - sAt) })).filter((q) => q.distance <= halfWindow);
          if (candidates.length < 2) candidates = ids.map((id, i) => ({ id, i, distance: Math.abs(along[i]! - sAt) })).sort((a, b) => a.distance - b.distance).slice(0, Math.min(8, n));
          const top = candidates.reduce((a, b) => across[a.i]! < across[b.i]! ? a : b);
          const bottom = candidates.reduce((a, b) => across[a.i]! > across[b.i]! ? a : b);
          if (top.id === bottom.id || Math.hypot(points[top.id * 2]! - points[bottom.id * 2]!, points[top.id * 2 + 1]! - points[bottom.id * 2 + 1]!) < thickness * 0.35) continue;
          const key = `${Math.min(top.id, bottom.id)}:${Math.max(top.id, bottom.id)}`;
          if (sectionLinks.has(key)) continue;
          sectionLinks.add(key);
          const id = points.length / 2, x = (points[top.id * 2]! + points[bottom.id * 2]!) / 2, y = (points[top.id * 2 + 1]! + points[bottom.id * 2 + 1]!) / 2;
          points.push(x, y); velocities.push(vx - spin * (y - center[1]), vy + spin * (x - center[0])); forceOf();
          free.push(s.impulse?.immovable ? 0 : 1); radius.push(0); damping.push(p.damping); surface.push(0);
          internalIds.push(id); spine.push(id);
          connect(top.id, bottom.id, false); connect(id, top.id, false); connect(id, bottom.id, false);
        }
        for (let i = 0; i < spine.length - 1; i++) connect(spine[i]!, spine[i + 1]!, false);
        for (let i = 0; i < spine.length - 2; i++) connect(spine[i]!, spine[i + 2]!, true);
      }
    }
    const area = path.closed ? samples.reduce((sum, q, i) => { const r = samples[(i + 1) % n]!; return sum + q[0] * r[1] - r[0] * q[1]; }, 0) / 2 : 0;
    const key = s.bodyGroup !== undefined ? `body:${s.bodyGroup}` : s.clone !== undefined ? `clone:${s.clone}` : `shape:${si}`;
    if (!identities.has(key)) identities.set(key, `${s.node ?? ''}#${s.bodyGroup ?? s.clone ?? si}`);
    paths.push({ shape: si, sub, ids, source: path, area, volume: rigid ? 0 : p.volume, group: key });
    const group = groups.get(key) ?? { ids: [], closed: false, paths: 0, explicit: s.bodyGroup !== undefined, material: p, rigid };
    group.ids.push(...ids, ...internalIds); group.closed ||= path.closed || rigid; group.paths++;
    groups.set(key, group);
  }));
  const bodies: Body[] = [];
  for (const group of groups.values()) {
    if (!group.closed && !(group.explicit && group.paths > 1)) continue;
    const { ids } = group;
    const cx = ids.reduce((sum, id) => sum + points[id * 2]!, 0) / ids.length, cy = ids.reduce((sum, id) => sum + points[id * 2 + 1]!, 0) / ids.length;
    bodies.push({ ids, material: group.material, rigid: group.rigid, rest: ids.map((id) => [points[id * 2]! - cx, points[id * 2 + 1]! - cy]) });
  }
  const rest = new Float64Array(points);
  // How free each particle is when nothing holds it (its inverse mass), before Pins fix some.
  const lightness = free.slice();
  const { pins, follows } = pinsOf(base, paths, rest, free);
  const neighbours = new Int32Array(free.length * 2).fill(-1);
  for (const { ids, source } of paths) ids.forEach((id, i) => {
    const n = ids.length;
    neighbours[id * 2] = i > 0 ? ids[i - 1]! : source.closed && n > 2 ? ids[n - 1]! : -1;
    neighbours[id * 2 + 1] = i < n - 1 ? ids[i + 1]! : source.closed && n > 2 ? ids[0]! : -1;
  });
  const bodyParticles = new Set(bodies.flatMap((body) => body.ids));
  for (const link of links) link.body = bodyParticles.has(link.a) && bodyParticles.has(link.b);
  return { base, rest, initial: { pos: rest.slice(), vel: new Float64Array(velocities), pending: new Set(), pins }, free, radius, damping, surface, pins, follows, lightness, winds, neighbours, pull: new Float64Array(pull), planes, paths, links, bodies, groups: [...groups.entries()].map(([key, g]) => ({ ids: g.ids, paths: paths.filter((p) => p.group === key), identity: identities.get(key)! })) };
}

/**
 * Which particles the shapes' Pins hold, how strongly and where (where they are: the anchor of one that
 * follows an object moves later with it). A particle held by several Pins takes the strongest. A fixed
 * particle (strength 1) is no longer free. A Pin's key is its node and place in the shape's Pins.
 */
function pinsOf(base: Geometry, paths: Path[], rest: Float64Array, free: number[]): { pins: PinState; follows: Map<string, Vec2> } {
  const count = rest.length / 2, hold = new Float64Array(count), anchor = rest.slice(), from = new Float64Array(count * 2);
  const keys: string[] = new Array(count).fill('');
  const follows = new Map<string, Vec2>();
  const bySpec = new Map<string, { spec: PinSpec; key: string; ids: Set<number>; shapes: number[] }>();
  const byShape = new Map<number, Path[]>();
  for (const path of paths) byShape.set(path.shape, [...(byShape.get(path.shape) ?? []), path]);
  base.shapes.forEach((shape, si) => {
    const own = byShape.get(si) ?? [];
    (shape.pins ?? []).forEach((spec, k) => {
      const key = `${shape.node ?? ''}|${k}`;
      if (spec.follow) follows.set(key, spec.follow);
      const same = `${key}|${JSON.stringify(spec)}`;
      const entry = bySpec.get(same) ?? { spec, key, ids: new Set<number>(), shapes: [] };
      bySpec.set(same, entry);
      for (const path of own) {
        const { ids } = path;
        if (spec.ends && !path.source.closed) {
          if (spec.ends !== 'end') entry.ids.add(ids[0]!);
          if (spec.ends !== 'start') entry.ids.add(ids[ids.length - 1]!);
        }
        if (spec.region) for (const id of ids) if (spec.region.some((area) => insideFill(area.polys, [rest[id * 2]!, rest[id * 2 + 1]!], area.evenodd))) entry.ids.add(id);
        if (spec.centres) {
          const r2 = (spec.radius ?? 0) ** 2;
          for (const id of ids) if (spec.centres.some(([cx, cy]) => (rest[id * 2]! - cx) ** 2 + (rest[id * 2 + 1]! - cy) ** 2 <= r2)) entry.ids.add(id);
        }
      }
      entry.shapes.push(si);
    });
  });
  for (const { spec, key, ids, shapes } of bySpec.values()) {
    // Each Point holds at least the particle nearest to it (a pin smaller than the cage's spacing).
    for (const [cx, cy] of spec.centres ?? []) {
      let best = -1, distance = Infinity;
      for (const si of shapes) for (const id of (byShape.get(si) ?? []).flatMap((path) => path.ids)) {
        const d = (rest[id * 2]! - cx) ** 2 + (rest[id * 2 + 1]! - cy) ** 2;
        if (d < distance) { distance = d; best = id; }
      }
      if (best >= 0) ids.add(best);
    }
    if (!ids.size) continue;
    const strength = clamp(spec.strength);
    for (const id of ids) {
      if (strength < hold[id]!) continue;
      hold[id] = strength; keys[id] = key;
      if (spec.follow) { from[id * 2] = spec.follow[0]; from[id * 2 + 1] = spec.follow[1]; }
      if (strength >= 1) free[id] = 0;
    }
  }
  return { pins: { free, hold, anchor, key: keys, from }, follows };
}

function solidsOf(targets: Geometry[], detail: number): Solid[] {
  return targets.flatMap((geo) => geo.shapes.flatMap((s) => {
    const l = prepare(s, detail);
    return l?.fill && l.polys.length ? [{ polys: l.polys, box: l.box, evenodd: l.evenodd }] : [];
  }));
}

/** Project to a closed solid's closest boundary, or the first boundary crossed this step. */
function solidContact(s: Solid, x: number, y: number, ox: number, oy: number, radius: number, sweep: boolean): [number, number, number, number] | null {
  const b = s.box;
  if (Math.max(x, ox) + radius < b[0] || Math.min(x, ox) - radius > b[2] || Math.max(y, oy) + radius < b[1] || Math.min(y, oy) - radius > b[3]) return null;
  const inside = insideFill(s.polys, [x, y], s.evenodd);
  let best = Infinity, qx = x, qy = y, nx = 0, ny = -1, first = Infinity;
  const vx = x - ox, vy = y - oy;
  const wasInside = sweep && insideFill(s.polys, [ox, oy], s.evenodd);
  for (const poly of s.polys) for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!, c = poly[i]!, dx = c[0] - a[0], dy = c[1] - a[1], length2 = dx * dx + dy * dy;
    if (length2 < 1e-16) continue;
    if (sweep && !wasInside) {
      const det = vx * dy - vy * dx;
      if (Math.abs(det) > 1e-12) {
        const ax = a[0] - ox, ay = a[1] - oy, t = (ax * dy - ay * dx) / det, u = (ax * vy - ay * vx) / det;
        if (t >= 0 && t <= 1 && u >= 0 && u <= 1 && t < first) {
          first = t; qx = ox + vx * t; qy = oy + vy * t;
          const len = Math.sqrt(length2), sign = (-dy * vx + dx * vy) > 0 ? -1 : 1;
          nx = -dy / len * sign; ny = dx / len * sign;
        }
      }
    }
    if (first !== Infinity) continue;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length2));
    const px = a[0] + dx * t, py = a[1] + dy * t, d2 = (px - x) ** 2 + (py - y) ** 2;
    if (d2 < best) {
      best = d2; qx = px; qy = py;
      const d = Math.sqrt(d2), sign = inside ? 1 : -1;
      nx = d > 1e-10 ? (px - x) / d * sign : -dy / Math.sqrt(length2);
      ny = d > 1e-10 ? (py - y) / d * sign : dx / Math.sqrt(length2);
    }
  }
  if (first === Infinity && !inside && best >= radius * radius) return null;
  return [qx + nx * (radius + 1e-5), qy + ny * (radius + 1e-5), nx, ny];
}

/** One fixed material input, stepped forward (see Stepper in gravity-collisions). */
export interface SoftStepper {
  plan: SoftPlan;
  /** Pairs of groups that start overlapping are ignored until they separate. `fresh`: only pairs with one of these. */
  pendingOf(pos: Float64Array, fresh?: Set<number>): Set<number>;
  advance(frame: Frame, dt: number): Frame;
}

export function softStepper(plan: SoftPlan, p: SoftSettings, targets: Geometry[], size: number): SoftStepper {
  const boxes = (pos: Float64Array) => plan.groups.map((group) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of group.ids) { const x = pos[id * 2]!, y = pos[id * 2 + 1]!, r = plan.radius[id]!; x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r); }
    return [x0, y0, x1, y1];
  });
  const overlap = (a: number[], b: number[]) => a[0]! <= b[2]! && b[0]! <= a[2]! && a[1]! <= b[3]! && b[1]! <= a[3]!;
  // Only open fibres (a hatching screen) may be born crossed on purpose; closed bodies born touching (a cell
  // dropped by a click next to a pile) must push each other apart, not pass through until their boxes part.
  const fibres = plan.groups.map((group) => group.paths.length > 0 && group.paths.every((path) => !path.source.closed));
  const pendingOf = (pos: Float64Array, fresh?: Set<number>) => {
    const pending = new Set<number>(), b = boxes(pos);
    if (p.collisions) for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
      if (fresh && !fresh.has(i) && !fresh.has(j)) continue;
      if (fibres[i] && fibres[j] && overlap(b[i]!, b[j]!)) pending.add(i * b.length + j);
    }
    return pending;
  };
  const solids = solidsOf(targets, Math.max(0.25, size / 1000));
  const { radius, damping, surface, pull, planes, winds, neighbours } = plan;
  // Links as flat arrays, with their strength per iteration worked out once per step length (it only
  // depends on the material and, for bodies, on the step).
  const linkCount = plan.links.length, linkA = new Int32Array(linkCount), linkB = new Int32Array(linkCount), linkRest = new Float64Array(linkCount);
  plan.links.forEach((link, l) => { linkA[l] = link.a; linkB[l] = link.b; linkRest[l] = link.length; });
  const strengthCache = new Map<number, Float64Array>();
  const strengthsFor = (dt: number) => {
    let out = strengthCache.get(dt);
    if (out) return out;
    out = new Float64Array(linkCount);
    plan.links.forEach((link, l) => {
      out![l] = link.body
        ? (link.rigid ? 1 : 1 - Math.exp(-((12 + 80 * clamp(link.material.stiffness)) ** 2) * dt * dt / ITERATIONS)) * (link.bend ? clamp(link.material.bending) : 1)
        : 1 - Math.pow(1 - clamp(link.bend ? link.material.bending : link.material.stiffness), 1 / ITERATIONS);
    });
    // The fixed step is kept; a fractional one (the last of a frame) is worked out each time.
    if (Math.abs(dt * HZ - 1) < 1e-9) strengthCache.set(dt, out);
    return out;
  };
  const touchable = solids.length > 0 || !!p.floor || planes.some((list) => list.length > 0);
  const count = plan.free.length, nx = -Math.sin(p.rotation), ny = Math.cos(p.rotation);
  const advance = (frame: Frame, dt: number): Frame => {
    const pos = frame.pos.slice(), vel = frame.vel.slice(), contact = new Float64Array(count * 2), contactSpeed = new Float64Array(count);
    const projected = frame.pos.slice();
    const pending = new Set(frame.pending);
    const pins = frame.pins ?? plan.pins, { free, hold, anchor } = pins, t = frame.t ?? 0;
    // Wind: each outline particle is dragged towards the air's speed, across its contour (a surface catches
    // the air broadside, hardly along itself), `catch` per second.
    const air: [number, number] = [0, 0];
    const windOf = (id: number, vx: number, vy: number): [number, number] => {
      const list = winds[id]!;
      if (!list.length || !surface[id]) return [0, 0];
      air[0] = air[1] = 0;
      airAt(list, frame.pos[id * 2]!, frame.pos[id * 2 + 1]!, t, air);
      let k = 0;
      for (const w of list) k = Math.max(k, w.catch);
      const rx = air[0] - vx, ry = air[1] - vy;
      const a = neighbours[id * 2]!, b = neighbours[id * 2 + 1]!;
      if (a < 0 && b < 0) return [rx * k, ry * k];
      const from = a < 0 ? id : a, to = b < 0 ? id : b;
      let tx = frame.pos[to * 2]! - frame.pos[from * 2]!, ty = frame.pos[to * 2 + 1]! - frame.pos[from * 2 + 1]!;
      const length = Math.hypot(tx, ty);
      if (length < 1e-9) return [rx * k, ry * k];
      tx /= length; ty /= length;
      const along = rx * tx + ry * ty;
      return [(rx - along * tx + along * tx * ALONG) * k, (ry - along * ty + along * ty * ALONG) * k];
    };
    const held: number[] = [];
    for (let i = 0; i < count; i++) if (free[i] && hold[i]! > 0) held.push(i);

    // Body elasticity is a physical relaxation rate, rather than a near-rigid correction
    // repeated 120 times per second. Fibres keep strong axial links while bending freely.
    const relaxation = (material: SoftMaterial, rigid: boolean) => rigid ? 1 : 1 - Math.exp(-((12 + 80 * clamp(material.stiffness)) ** 2) * dt * dt / ITERATIONS);
    // Material damping removes strain velocity while preserving translation and rigid spin.
    for (const group of plan.groups) {
      const n = group.ids.length;
      let cx = 0, cy = 0, vx = 0, vy = 0;
      for (const id of group.ids) { cx += pos[id * 2]!; cy += pos[id * 2 + 1]!; vx += vel[id * 2]!; vy += vel[id * 2 + 1]!; }
      cx /= n; cy /= n; vx /= n; vy /= n;
      let spin = 0, inertia = 0;
      for (const id of group.ids) { const x = pos[id * 2]! - cx, y = pos[id * 2 + 1]! - cy; spin += x * (vel[id * 2 + 1]! - vy) - y * (vel[id * 2]! - vx); inertia += x * x + y * y; }
      spin = inertia > 1e-12 ? spin / inertia : 0;
      for (const id of group.ids) if (free[id]) {
        const keep = Math.exp(-Math.max(0, damping[id]!) * 160 * dt);
        const rigidX = vx - spin * (pos[id * 2 + 1]! - cy), rigidY = vy + spin * (pos[id * 2]! - cx);
        const [wx, wy] = windOf(id, vel[id * 2]!, vel[id * 2 + 1]!);
        vel[id * 2] = rigidX + (vel[id * 2]! - rigidX) * keep + (p.acceleration[0] + pull[id * 2]! + wx) * dt;
        vel[id * 2 + 1] = rigidY + (vel[id * 2 + 1]! - rigidY) * keep + (p.acceleration[1] + pull[id * 2 + 1]! + wy) * dt;
        pos[id * 2] = pos[id * 2]! + vel[id * 2]! * dt;
        pos[id * 2 + 1] = pos[id * 2 + 1]! + vel[id * 2 + 1]! * dt;
      }
    }
    // Bodies that overlap (born on one another) are parted at PART of their depth a step at most, and that move gives
    // them no speed: `parted` is how far each was carried by it, taken off when the speeds are worked out.
    const parted = new Float64Array(count * 2);
    // What each touched point bounces and rubs against moves too: the speed halfway between both bodies' (a wall: 0).
    const against = new Float64Array(count * 2);
    const project = () => {
      // Nothing to collide with (no Solids, floor or planes): nothing to do.
      if (!touchable) return;
      for (let i = 0; i < count; i++) if (free[i] && surface[i]) {
        let x = pos[i * 2]!, y = pos[i * 2 + 1]!;
        const beforeX = x, beforeY = y;
        for (const s of solids) {
          const hit = solidContact(s, x, y, projected[i * 2]!, projected[i * 2 + 1]!, radius[i]!, true);
          if (hit) { [x, y] = hit; against[i * 2] = against[i * 2 + 1] = 0; contact[i * 2] = hit[2]; contact[i * 2 + 1] = hit[3]; }
        }
        const depth = p.floor ? (x - p.floor[0]) * nx + (y - p.floor[1]) * ny + radius[i]! : -Infinity;
        if (depth > 0) { x -= nx * depth; y -= ny * depth; against[i * 2] = against[i * 2 + 1] = 0; contact[i * 2] = -nx; contact[i * 2 + 1] = -ny; }
        for (const plane of planes[i]!) {
          const [qx, qy] = plane.normal, below = (x - plane.point[0]) * qx + (y - plane.point[1]) * qy + radius[i]!;
          if (below > 0) { x -= qx * below; y -= qy * below; against[i * 2] = against[i * 2 + 1] = 0; contact[i * 2] = -qx; contact[i * 2 + 1] = -qy; }
        }
        contactSpeed[i] = Math.max(contactSpeed[i]!, Math.hypot(x - beforeX, y - beforeY) / dt);
        pos[i * 2] = x; pos[i * 2 + 1] = y;
        projected[i * 2] = x; projected[i * 2 + 1] = y;
      }
    };
    const bodyContacts = () => {
      if (!p.collisions || plan.groups.length < 2) return;
      const b = boxes(pos), count = b.length;
      const contours = new Map(plan.groups.map((group, i) => [group, { box: b[i]!, open: group.paths.some((path) => !path.source.closed), polys: group.paths.filter((path) => path.source.closed).map((path) => path.ids.map((i): Vec2 => [pos[i * 2]!, pos[i * 2 + 1]!])) }]));
      const centres = new Map(plan.groups.map((group) => {
        let cx = 0, cy = 0;
        for (const id of group.ids) { cx += pos[id * 2]!; cy += pos[id * 2 + 1]!; }
        return [group, [cx / group.ids.length, cy / group.ids.length] as Vec2];
      }));
      const contactPoint = (id: number, own: SoftPlan['groups'][number], other: SoftPlan['groups'][number]) => {
        if (!free[id]) return;
        const x = pos[id * 2]!, y = pos[id * 2 + 1]!;
        const outline = contours.get(other)!, box = outline.box, pad = radius[id]!;
        if (x + pad < box[0]! || x - pad > box[2]! || y + pad < box[1]! || y - pad > box[3]!) return;
        const polys = outline.polys;
        const inside = polys.length > 0 && insideFill(polys, [x, y], true);
        if (!inside && !pad && !outline.open) return;
        // Inside, which side to leave by: the edge nearest the particle is wrong when it went more than halfway
        // in (it would come out the far side of a thin body) or deep into a body (each particle would pull
        // another way and the bodies would stay overlapped). The side is the one its body is on: the edge
        // nearest its body's centre; for a body swallowed whole, beyond the other on the line between centres.
        let reference: Vec2 | null = null;
        if (inside) {
          const centre = centres.get(own)!;
          if (!insideFill(polys, centre, true)) reference = centre;
          else {
            const otherCentre = centres.get(other)!, reachOut = Math.hypot(box[2]! - box[0]!, box[3]! - box[1]!) + 1;
            let dx = centre[0] - otherCentre[0], dy = centre[1] - otherCentre[1];
            const length = Math.hypot(dx, dy);
            if (length > 1e-9) { dx /= length; dy /= length; } else { dx = 0; dy = -1; }
            reference = [otherCentre[0] + dx * reachOut, otherCentre[1] + dy * reachOut];
          }
        }
        let nearest: { a: number; b: number; t: number; nx: number; ny: number; depth: number; distance: number } | null = null;
        if (reference) for (const path of other.paths) for (let j = 0; j < path.ids.length - (path.source.closed ? 0 : 1); j++) {
          const a = path.ids[j]!, c = path.ids[(j + 1) % path.ids.length]!, ax = pos[a * 2]!, ay = pos[a * 2 + 1]!;
          const dx = pos[c * 2]! - ax, dy = pos[c * 2 + 1]! - ay, length = dx * dx + dy * dy;
          if (length < 1e-12) continue;
          const [rx, ry] = reference;
          const t = Math.max(0, Math.min(1, ((rx - ax) * dx + (ry - ay) * dy) / length)), qx = ax + dx * t, qy = ay + dy * t;
          const distance = Math.hypot(rx - qx, ry - qy), reach = radius[id]! + (path.source.closed ? 0 : radius[a]!);
          // Out through that edge: towards the reference point, as far as the edge (plus the particle's reach).
          const nx = distance > 1e-10 ? (rx - qx) / distance : -dy / Math.sqrt(length), ny = distance > 1e-10 ? (ry - qy) / distance : dx / Math.sqrt(length);
          const depth = (qx - x) * nx + (qy - y) * ny + reach;
          if (depth > 0 && (!nearest || distance < nearest.distance)) nearest = { a, b: c, t, nx, ny, depth, distance };
        }
        else for (const path of other.paths) for (let j = 0; j < path.ids.length - (path.source.closed ? 0 : 1); j++) {
          const a = path.ids[j]!, c = path.ids[(j + 1) % path.ids.length]!, ax = pos[a * 2]!, ay = pos[a * 2 + 1]!;
          const dx = pos[c * 2]! - ax, dy = pos[c * 2 + 1]! - ay, length = dx * dx + dy * dy;
          if (length < 1e-12) continue;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)), qx = ax + dx * t, qy = ay + dy * t;
          const distance = Math.hypot(x - qx, y - qy), reach = radius[id]! + (path.source.closed ? 0 : radius[a]!);
          if (!inside && distance >= reach) continue;
          const sign = inside ? -1 : 1, nx = distance > 1e-10 ? (x - qx) / distance * sign : -dy / Math.sqrt(length), ny = distance > 1e-10 ? (y - qy) / distance * sign : dx / Math.sqrt(length);
          if (!nearest || distance < nearest.distance) nearest = { a, b: c, t, nx, ny, depth: inside ? distance + reach : reach - distance, distance };
        }
        if (!nearest) return;
        const { a, b, t, nx, ny, depth } = nearest, wa = free[a]! * (1 - t), wb = free[b]! * t, sum = free[id]! + wa * (1 - t) + wb * t;
        if (!sum) return;
        // How much of the depth they came into each other by in this step: that is a collision, and stops them. The
        // rest was there before.
        const came = Math.max(0, -((x - frame.pos[id * 2]! - (pos[a * 2]! - frame.pos[a * 2]!) * (1 - t) - (pos[b * 2]! - frame.pos[b * 2]!) * t) * nx
          + (y - frame.pos[id * 2 + 1]! - (pos[a * 2 + 1]! - frame.pos[a * 2 + 1]!) * (1 - t) - (pos[b * 2 + 1]! - frame.pos[b * 2 + 1]!) * t) * ny));
        // (No more than the speeds they had bring them: their links pulling a parted point back in are not a collision.)
        const meant = Math.max(0, -((vel[id * 2]! * free[id]! - vel[a * 2]! * wa - vel[b * 2]! * wb) * nx + (vel[id * 2 + 1]! * free[id]! - vel[a * 2 + 1]! * wa - vel[b * 2 + 1]! * wb) * ny)) * dt;
        const struck = Math.min(depth, came, meant), deep = (depth - struck) * PART;
        const correction = (struck * 0.8 + deep) / sum, apart = deep / sum;
        const part = (i: number, k: number) => { parted[i * 2] = parted[i * 2]! + nx * k; parted[i * 2 + 1] = parted[i * 2 + 1]! + ny * k; };
        part(id, apart * free[id]!); part(a, -apart * wa); part(b, -apart * wb);
        pos[id * 2] = pos[id * 2]! + nx * correction * free[id]!; pos[id * 2 + 1] = pos[id * 2 + 1]! + ny * correction * free[id]!;
        pos[a * 2] = pos[a * 2]! - nx * correction * wa; pos[a * 2 + 1] = pos[a * 2 + 1]! - ny * correction * wa;
        pos[b * 2] = pos[b * 2]! - nx * correction * wb; pos[b * 2 + 1] = pos[b * 2 + 1]! - ny * correction * wb;
        contact[id * 2] = nx; contact[id * 2 + 1] = ny;
        const ux = vel[a * 2]! * (1 - t) + vel[b * 2]! * t, uy = vel[a * 2 + 1]! * (1 - t) + vel[b * 2 + 1]! * t;
        const half = !free[id] ? 1 : wa || wb ? 0.5 : 0;
        const mx = vel[id * 2]! * half + ux * (1 - half), my = vel[id * 2 + 1]! * half + uy * (1 - half);
        for (const i of wa && wb ? [id, a, b] : wa ? [id, a] : wb ? [id, b] : [id]) { against[i * 2] = mx; against[i * 2 + 1] = my; }
        if (wa) { contact[a * 2] = -nx; contact[a * 2 + 1] = -ny; }
        if (wb) { contact[b * 2] = -nx; contact[b * 2 + 1] = -ny; }
      };
      for (let i = 0; i < count; i++) for (let j = i + 1; j < count; j++) {
        const pair = i * count + j;
        if (!overlap(b[i]!, b[j]!)) { pending.delete(pair); continue; }
        if (pending.has(pair)) continue;
        for (const id of plan.groups[i]!.ids) if (surface[id]) contactPoint(id, plan.groups[i]!, plan.groups[j]!);
        for (const id of plan.groups[j]!.ids) if (surface[id]) contactPoint(id, plan.groups[j]!, plan.groups[i]!);
      }
    };
    project();
    for (let iteration = 0; iteration < ITERATIONS; iteration++) {
      const strengths = strengthsFor(dt);
      for (let l = 0; l < linkCount; l++) {
        const a = linkA[l]!, b = linkB[l]!, fa = free[a]!, fb = free[b]!, w = fa + fb;
        if (!w) continue;
        const dx = pos[b * 2]! - pos[a * 2]!, dy = pos[b * 2 + 1]! - pos[a * 2 + 1]!;
        const length = Math.sqrt(dx * dx + dy * dy);
        if (length < 1e-12) continue;
        const k = (length - linkRest[l]!) / length * strengths[l]! / w;
        pos[a * 2] = pos[a * 2]! + dx * k * fa; pos[a * 2 + 1] = pos[a * 2 + 1]! + dy * k * fa;
        pos[b * 2] = pos[b * 2]! - dx * k * fb; pos[b * 2 + 1] = pos[b * 2 + 1]! - dy * k * fb;
      }
      for (const body of plan.bodies) {
        const cx = body.ids.reduce((sum, id) => sum + pos[id * 2]!, 0) / body.ids.length, cy = body.ids.reduce((sum, id) => sum + pos[id * 2 + 1]!, 0) / body.ids.length;
        // Beam deformation is temporary: elastic shape memory lets impact flex the
        // body, then gradually restores its rigid rest pose without cancelling bounce.
        let memory = 1;
        if (!body.rigid && body.material.body === 'beam') {
          const n = body.ids.length;
          let vx = 0, vy = 0;
          for (const id of body.ids) { vx += vel[id * 2]!; vy += vel[id * 2 + 1]!; }
          vx /= n; vy /= n;
          let spin = 0, inertia = 0;
          for (const id of body.ids) {
            const x = pos[id * 2]! - cx, y = pos[id * 2 + 1]! - cy;
            spin += x * (vel[id * 2 + 1]! - vy) - y * (vel[id * 2]! - vx); inertia += x * x + y * y;
          }
          spin = inertia > 1e-12 ? spin / inertia : 0;
          let strainSpeed2 = 0, impactSpeed = 0;
          for (const id of body.ids) {
            const rigidX = vx - spin * (pos[id * 2 + 1]! - cy), rigidY = vy + spin * (pos[id * 2]! - cx);
            strainSpeed2 += (vel[id * 2]! - rigidX) ** 2 + (vel[id * 2 + 1]! - rigidY) ** 2;
            impactSpeed = Math.max(impactSpeed, contactSpeed[id]!);
          }
          const scale = Math.max(1, Math.sqrt(inertia / n));
          const activity = Math.max(Math.sqrt(strainSpeed2 / n), impactSpeed);
          const stillness = 1 - clamp(activity / Math.max(5, scale * 0.2));
          memory = clamp(body.material.recovery / 100) * stillness;
        }
        const bodyStrength = relaxation(body.material, body.rigid) * memory;
        let a = 0, b = 0;
        body.ids.forEach((id, j) => { const q = body.rest[j]!, x = pos[id * 2]! - cx, y = pos[id * 2 + 1]! - cy; a += q[0] * x + q[1] * y; b += q[0] * y - q[1] * x; });
        const angle = Math.atan2(b, a), c = Math.cos(angle), s = Math.sin(angle);
        body.ids.forEach((id, j) => {
          if (!free[id]) return;
          const q = body.rest[j]!;
          pos[id * 2] = pos[id * 2]! + (cx + c * q[0] - s * q[1] - pos[id * 2]!) * bodyStrength;
          pos[id * 2 + 1] = pos[id * 2 + 1]! + (cy + s * q[0] + c * q[1] - pos[id * 2 + 1]!) * bodyStrength;
        });
      }
      for (const path of plan.paths) if (path.volume && path.source.closed && Math.abs(path.area) > 1e-10) {
        const { ids } = path, n = ids.length;
        let area = 0, weight = 0;
        for (let j = 0; j < n; j++) {
          const a = ids[j]!, b = ids[(j + 1) % n]!, prev = ids[(j + n - 1) % n]!;
          area += (pos[a * 2]! * pos[b * 2 + 1]! - pos[b * 2]! * pos[a * 2 + 1]!) / 2;
          const gx = (pos[b * 2 + 1]! - pos[prev * 2 + 1]!) / 2, gy = (pos[prev * 2]! - pos[b * 2]!) / 2;
          weight += free[a]! * (gx * gx + gy * gy);
        }
        if (weight > 1e-12) {
          const lambda = (path.area - area) / weight * (1 - Math.pow(1 - clamp(path.volume), 1 / ITERATIONS));
          const changes = ids.map((id, j) => { const prev = ids[(j + n - 1) % n]!, next = ids[(j + 1) % n]!; return [(pos[next * 2 + 1]! - pos[prev * 2 + 1]!) / 2 * lambda * free[id]!, (pos[prev * 2]! - pos[next * 2]!) / 2 * lambda * free[id]!] as Vec2; });
          ids.forEach((id, j) => { pos[id * 2] = pos[id * 2]! + changes[j]![0]; pos[id * 2 + 1] = pos[id * 2 + 1]! + changes[j]![1]; });
        }
      }
      // Pins under 1: a spring towards the anchor (Strength 1 is fixed: it isn't free).
      for (const id of held) {
        const k = 1 - Math.exp(-((PIN_RATE * hold[id]!) ** 2) * dt * dt / ITERATIONS);
        pos[id * 2] = pos[id * 2]! + (anchor[id * 2]! - pos[id * 2]!) * k;
        pos[id * 2 + 1] = pos[id * 2 + 1]! + (anchor[id * 2 + 1]! - pos[id * 2 + 1]!) * k;
      }
      bodyContacts();
      project();
    }
    const drag = p.damping ? Math.exp(-p.damping * dt) : 1;
    // (Its links have carried the push to the whole body: it is taken off as the body's, not point by point.)
    for (const group of plan.groups) {
      let x = 0, y = 0;
      for (const id of group.ids) { x += parted[id * 2]!; y += parted[id * 2 + 1]!; }
      for (const id of group.ids) { parted[id * 2] = x / group.ids.length; parted[id * 2 + 1] = y / group.ids.length; }
    }
    for (let i = 0; i < count; i++) {
      if (!free[i]) { pos[i * 2] = anchor[i * 2]!; pos[i * 2 + 1] = anchor[i * 2 + 1]!; vel[i * 2] = vel[i * 2 + 1] = 0; continue; }
      let vx = (pos[i * 2]! - frame.pos[i * 2]! - parted[i * 2]!) / dt, vy = (pos[i * 2 + 1]! - frame.pos[i * 2 + 1]! - parted[i * 2 + 1]!) / dt;
      const cx = contact[i * 2]!, cy = contact[i * 2 + 1]!;
      if (cx || cy) {
        const ax = against[i * 2]!, ay = against[i * 2 + 1]!;
        vx -= ax; vy -= ay;
        const normal = Math.max(0, vx * cx + vy * cy, -((vel[i * 2]! - ax) * cx + (vel[i * 2 + 1]! - ay) * cy) * clamp(p.bounce));
        const tangent = (-vx * cy + vy * cx) * (1 - clamp(p.friction));
        vx = normal * cx - tangent * cy + ax; vy = normal * cy + tangent * cx + ay;
      }
      vel[i * 2] = vx * drag; vel[i * 2 + 1] = vy * drag;
    }
    return { pos, vel, pending, pins, t: t + dt };
  };
  return { plan, pendingOf, advance };
}

export function simulateSoft(plan: SoftPlan, time: number, p: SoftSettings, targets: Geometry[], size: number): Frame {
  const key = JSON.stringify([p, targets.map((g) => g.shapes.map((s) => [s.subpaths, s.style.fill, s.style['fill-rule']]))]);
  let replay = plan.replay;
  if (!replay || replay.key !== key) {
    const stepper = softStepper(plan, p, targets, size);
    const initial = { ...plan.initial, pending: stepper.pendingOf(plan.initial.pos) };
    replay = plan.replay = { key, stepper, checkpoints: [initial], latest: { step: 0, frame: initial } };
  }
  const { advance } = replay.stepper;
  const whole = Math.floor(time * HZ + 1e-9), at = Math.min(Math.floor(whole / INTERVAL), replay.checkpoints.length - 1);
  let step = at * INTERVAL, frame = replay.checkpoints[at]!;
  if (replay.latest.step <= whole && replay.latest.step > step) { step = replay.latest.step; frame = replay.latest.frame; }
  for (; step < whole; step++) {
    frame = advance(frame, 1 / HZ);
    if ((step + 1) % INTERVAL === 0 && (step + 1) / INTERVAL === replay.checkpoints.length) replay.checkpoints.push(frame);
  }
  replay.latest = { step: whole, frame };
  const fraction = time - whole / HZ;
  return fraction > 1e-12 ? advance(frame, fraction) : frame;
}

/** Add the sampled displacement to the original cubics: the rest pose stays exact. */
export function softGeometry(plan: SoftPlan, frame: Frame): Geometry {
  const paths = new Map<string, SubPath>();
  for (const path of plan.paths) {
    const { ids, source } = path;
    const displacement = (id: number): Vec2 => [frame.pos[id * 2]! - plan.rest[id * 2]!, frame.pos[id * 2 + 1]! - plan.rest[id * 2 + 1]!];
    const at = (id: number): Vec2 => [frame.pos[id * 2]!, frame.pos[id * 2 + 1]!];
    paths.set(`${path.shape}:${path.sub}`, { ...source, start: at(ids[0]!), segs: source.segs.map((seg, i) => {
      const a = displacement(ids[i % ids.length]!), b = displacement(ids[(i + 1) % ids.length]!);
      return { c1: [seg.c1[0] + (a[0] * 2 + b[0]) / 3, seg.c1[1] + (a[1] * 2 + b[1]) / 3], c2: [seg.c2[0] + (a[0] + b[0] * 2) / 3, seg.c2[1] + (a[1] + b[1] * 2) / 3], p: at(ids[(i + 1) % ids.length]!) };
    }) });
  }
  return { ...plan.base, shapes: plan.base.shapes.map((shape, si): Shape => {
    const { impulse: _impulse, patternTransform: _frame, ...rest } = shape;
    return { ...rest, subpaths: shape.subpaths.map((path, pi) => paths.get(`${si}:${pi}`) ?? path) };
  }) };
}
