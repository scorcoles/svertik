import { modelCorners } from './solidmesh';
import { bounds, mapPoints, type Geometry, type Shape, type Vec2 } from './geometry';
import { apply, IDENTITY, type Mat } from './matrix';
import { faceItems, grownBy, turned, type Face, type SolidModel, type SolidView, type Vec3 } from './modifiers/extrude';
import { cardItems, type CardModel } from './modifiers/clone3d';
import { allFaces, rowsOf, seenBox, solidBatchOf, solidsApart } from './solidshape';
import type { Placement, ResolvedLight, SceneV1 } from './scene';

/**
 * The 3D space of a layer: what a camera with Rotate X, Rotate Y or Perspective sees. The flat drawings are planes
 * parallel to one another, each at its object's Z, and the solids (3D shapes, Extrude, Revolve, Polyhedron, Clone 3D)
 * stand among them, their faces sorted together: two solids cut each other, and a solid goes through a drawing. Its
 * camera may have a lens (Focus, Aperture): what is far from the focus is blurred (see blurMap).
 */
export interface Space {
  /** The camera's flat part (where it looks, its turn and zoom), as a 2D view. */
  flat: Mat;
  zoom: number;
  rotateX: number;
  rotateY: number;
  /** What the camera looks at, on the page, and how far it stands (px). */
  centre: Vec2;
  distance: number;
  /** Whether its planes are seen aslant (otherwise they are only moved and scaled, and may stay on the GPU). */
  tilted: boolean;
  /** Depth of field: what is sharp (px from what it looks at, or from an object) and how much the rest is blurred (px every 100 px). */
  lens?: { focus: number; aperture: number; on?: string };
}

const deg = (a: number) => (a * Math.PI) / 180;

/** The space a camera opens, or null when it only moves over a flat layer. */
export function spaceOf(scene: Pick<SceneV1, 'document'>, p: Placement, view: Mat | null, focusOn?: string): Space | null {
  if (p.rotateX === undefined && p.rotateY === undefined && p.perspective === undefined) return null;
  const d = scene.document, centre: Vec2 = [d?.x ?? 0, d?.y ?? 0];
  const num = (v: unknown, otherwise: number) => (Number.isFinite(Number(v ?? otherwise)) ? Number(v ?? otherwise) : otherwise);
  const rotateX = num(p.rotateX, 0), rotateY = num(p.rotateY, 0);
  const aperture = Math.max(0, num(p.aperture, 0));
  return {
    ...(aperture > 0 ? { lens: { focus: num(p.focus, 0), aperture, ...(focusOn ? { on: focusOn } : {}) } } : {}),
    flat: view ?? IDENTITY, zoom: 1 / Math.max(1e-4, num(p.scale, 1)), rotateX, rotateY, centre,
    distance: Math.max(0.1, num(p.perspective, 3)) * Math.max(d?.width ?? 1000, d?.height ?? 1000),
    tilted: rotateX % 360 !== 0 || rotateY % 360 !== 0,
  };
}

/** A point of the layer (x, y in the document, z towards the viewer) as the camera has it, about what it looks at. */
export function inSpace(s: Space, [x, y, z]: Vec3): Vec3 {
  const [u, v] = apply(s.flat, [x, y]);
  return turned({ pivot: s.centre, rotateX: s.rotateX, rotateY: s.rotateY, rotateZ: 0, distance: s.distance }, [u, v, z * s.zoom]);
}

/**
 * The horizon a space's camera sees: the line where a floor lying flat (across the page and into it) would end, as the
 * point of it nearest to what the camera looks at and its direction, on the page. Null when it looks straight up or down.
 */
export function horizonOf(s: Space): { at: Vec2; along: Vec2 } | null {
  const o = inSpace(s, [0, 0, 0]), way = (q: Vec3): Vec3 => { const p = inSpace(s, q); return [p[0] - o[0], p[1] - o[1], p[2] - o[2]]; };
  const [a, b, c] = way([1, 0, 0]), [d, e, f] = way([0, 0, 1]), n: Vec3 = [b * f - c * e, c * d - a * f, a * e - b * d], flat = Math.hypot(n[0], n[1]);
  if (!(flat > 1e-6 * Math.hypot(...n))) return null;
  // (What a point of the page at (x, y) looks towards is (x, y, −distance): on the floor's directions, square to n.)
  const k = (n[2] * s.distance) / (flat * flat), turn = n[1] < 0 ? -1 : 1;
  return { at: [s.centre[0] + n[0] * k, s.centre[1] + n[1] * k], along: [(n[1] / flat) * turn, (-n[0] / flat) * turn] };
}

/** How far a floor's grid goes, in squares each way, and into how many distances it is told apart. */
const FLOOR_REACH = 40, FLOOR_RINGS = 5;
/** A floor's grid as a camera sees it: stretches of its lines on the page, from those around what it looks at (ring 0) to the furthest. */
export interface FloorGrid { /** The side of its squares (px of the document). */ step: number; rings: [Vec2, Vec2][][]; /** The two lines through the document's middle. */ axes: [Vec2, Vec2][] }

/**
 * A floor lying flat at height `y`, squared, as a space's camera sees it: a reference for how it is turned. It stays where
 * it is in the layer: only which squares are drawn, and how large they are (1, 2 or 5 × 10ⁿ px), follow the camera.
 */
export function floorGrid(s: Space, y: number, look: Vec2, side: number): FloorGrid {
  const rough = side / s.zoom / 10, ten = 10 ** Math.floor(Math.log10(rough)), step = ten * (rough / ten < 1.5 ? 1 : rough / ten < 3.5 ? 2 : rough / ten < 7.5 ? 5 : 10);
  const rings: [Vec2, Vec2][][] = Array.from({ length: FLOOR_RINGS }, () => []), axes: [Vec2, Vec2][] = [], near = s.distance * 0.85;
  const see = (q: Vec3): Vec2 => { const f = s.distance / (s.distance - q[2]); return [s.centre[0] + q[0] * f, s.centre[1] + q[1] * f]; };
  /** A stretch seen, without what is behind the camera or at its very feet. */
  const seen = (from: Vec3, to: Vec3): [Vec2, Vec2] | null => {
    let a = inSpace(s, from), b = inSpace(s, to);
    if (a[2] > near && b[2] > near) return null;
    const cut = (u: Vec3, v: Vec3): Vec3 => { const t = (near - u[2]) / (v[2] - u[2]); return [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, near]; };
    if (a[2] > near) a = cut(a, b); else if (b[2] > near) b = cut(b, a);
    return [see(a), see(b)];
  };
  const cx = Math.round((look[0] - s.centre[0]) / step), R = FLOOR_REACH, long = 4;
  for (const across of [true, false]) {
    for (let i = -R; i <= R; i++) {
      const line = across ? i : i + cx;
      for (let k = -R; k < R; k += long) {
        const ring = Math.floor((Math.hypot(i, k + long / 2) / R) * FLOOR_RINGS);
        if (ring >= FLOOR_RINGS) continue;
        const at = (v: number): Vec3 => (across ? [s.centre[0] + (v + cx) * step, y, line * step] : [s.centre[0] + line * step, y, v * step]);
        const piece = seen(at(k), at(k + long));
        if (piece) (line === 0 ? axes : rings[ring]!).push(piece);
      }
    }
  }
  return { step, rings, axes };
}

const onPage = (s: Space, [x, y, z]: Vec3): Vec2 => {
  const f = s.distance / Math.max(s.distance - z, s.distance * 0.05);
  return [s.centre[0] + x * f, s.centre[1] + y * f];
};

/** Where a point of the layer's space is seen on the page. */
export const seenIn = (s: Space, q: Vec3): Vec2 => onPage(s, inSpace(s, q));

/** The flat move that comes closest to how the plane at `z` is seen around a point. */
export function flatAt(s: Space, at: Vec2, z: number): Mat {
  const see = (x: number, y: number) => onPage(s, inSpace(s, [x, y, z]));
  // (A plane seen straight on is moved and scaled the same everywhere.)
  const h = s.tilted ? 0.5 : 500, o = see(at[0], at[1]);
  const [x0, x1, y0, y1] = [see(at[0] - h, at[1]), see(at[0] + h, at[1]), see(at[0], at[1] - h), see(at[0], at[1] + h)];
  const a = (x1[0] - x0[0]) / (2 * h), b = (x1[1] - x0[1]) / (2 * h), c = (y1[0] - y0[0]) / (2 * h), d = (y1[1] - y0[1]) / (2 * h);
  return [a, b, c, d, o[0] - a * at[0] - c * at[1], o[1] - b * at[0] - d * at[1]];
}

/** A solid or the cards of a Clone 3D of an object, as its stack left it. */
export interface Standing { solid?: SolidModel; cards?: CardModel; /** Several solids, its shapes one after another (`Geometry.solids3d`). */ solids?: SolidModel[]; /** The opacity of its first shape, before its object's. */ opacity: number }

export interface SpaceContext {
  /** An object's place in the document, and its Z (with those of the groups it is in). */
  matrixOf(node: string): Mat | null;
  zOf(node: string): number;
  standing(node: string): Standing | undefined;
  light: ResolvedLight | undefined;
  move(geo: Geometry, m: Mat): Geometry;
}

const boxless: Geometry['viewBox'] = [0, 0, 0, 0];

/** How near each point of a flat piece is (1 / its distance), as it runs straight across the page: base + x·page x + y·page y. */
type Nearness = [base: number, x: number, y: number];

/** The nearness of the plane through some points in front of the camera. */
function nearnessOf(s: Space, points: Vec3[]): Nearness {
  const seen = points.map((q) => { const [x, y] = onPage(s, q); return [x, y, 1 / Math.max(s.distance - q[2], s.distance * 0.05)] as const; });
  const [a] = seen, mean = seen.reduce((sum, q) => sum + q[2], 0) / Math.max(1, seen.length);
  if (!a) return [1 / s.distance, 0, 0];
  // (The widest of its triangles: the others may be a line.)
  let best = 0, out: Nearness = [mean, 0, 0];
  for (let i = 1; i + 1 < seen.length; i++) {
    const b = seen[i]!, c = seen[i + 1]!;
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - a[0], vy = c[1] - a[1], area = ux * vy - uy * vx;
    if (Math.abs(area) <= best || Math.abs(area) < 1e-3) continue;
    best = Math.abs(area);
    const du = b[2] - a[2], dv = c[2] - a[2], gx = (du * vy - dv * uy) / area, gy = (dv * ux - du * vx) / area;
    out = [a[2] - gx * a[0] - gy * a[1], gx, gy];
  }
  return out;
}

/** The most a lens blurs (px of the document). */
const MOST_BLUR = 60;
const grey = (v: number) => { const h = Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0'); return `#${h}${h}${h}`; };

/**
 * Depth of field, as data for the renderer that does it (svertikGL): the same shapes painted with how blurred they are,
 * mid grey what is in focus, white `most` px behind it and black `most` px in front. `focus`: how far from the camera
 * is sharp. Null when nothing is blurred.
 */
export function blurMap(drawn: { shape: Shape; near: Nearness }[], s: Space, focus: number): { most: number; shapes: Shape[] } | null {
  const F = Math.max(s.distance * 0.05, focus), k = ((s.lens?.aperture ?? 0) * F) / 100;
  const blurAt = (w: number) => k * (1 - F * w);
  let most = 0;
  const each = drawn.map(({ shape, near: [base, gx, gy] }) => {
    const b = bounds({ viewBox: boxless, shapes: [shape] });
    const ends = shape.space ? shape.space.reach.map(blurAt) : shape.depths ? shape.depths.at.map(blurAt) : [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => blurAt(base + gx * x! + gy * y!));
    for (const e of ends) most = Math.max(most, Math.abs(e));
    return ends;
  });
  most = Math.min(MOST_BLUR, most);
  if (most < 0.25) return null;
  const tone = (blur: number) => 0.5 + blur / most / 2;
  const shapes = drawn.flatMap(({ shape, near: [base, gx, gy] }, i): Shape[] => {
    const { texture: _t, image, imageFill, relief: _r, marble, liquid: _q, sand, local: _l, instance: _i, gradients: _g, shading: _s, shadingFill: _f, surface: _u, ...rest } = shape;
    if (!(Number(shape.style.opacity ?? 1) > 0)) return [];
    const ends = each[i]!, style: Shape['style'] = { ...shape.style, opacity: '1' };
    delete style['mix-blend-mode']; delete style['fill-opacity']; delete style['stroke-opacity'];
    if (shape.space) return [{ ...shape, style, tone: [0.5 + k / most / 2, (-k * F) / most / 2] }];
    const filled = !!image || !!imageFill || !!marble || !!sand || (style.fill ?? 'none') !== 'none', lined = (style.stroke ?? 'none') !== 'none';
    const flat = grey(tone(ends.reduce((sum, e) => sum + e, 0) / Math.max(1, ends.length)));
    const paint = (fill: string) => ({ ...style, ...(filled ? { fill } : {}), ...(lined ? { stroke: fill } : {}) });
    // (A solid's face: each corner its own, mixed across it.)
    if (shape.depths) return [{ ...rest, style: { ...paint(flat), stroke: 'none' }, shading: ends.flatMap((e) => [tone(e), tone(e), tone(e), 1]), shadingFill: flat }];
    if (Math.max(...ends) - Math.min(...ends) < most / 64) return [{ ...rest, style: paint(flat) }];
    // Aslant, the blur runs straight across the page too: a gradient from its least (black) to its most (white).
    const sx = -k * F * gx, sy = -k * F * gy, c = blurAt(base), steep = sx * sx + sy * sy;
    const at = (blur: number): Vec2 => [(sx * (blur - c)) / steep, (sy * (blur - c)) / steep];
    const [x1, y1] = at(-most), [x2, y2] = at(most), id = `svk-blur-${i}`;
    return [{ ...rest, style: paint(`url(#${id})`), gradients: [{ id, kind: 'linear', gradientUnits: 'userSpaceOnUse', x1, y1, x2, y2, stops: [{ offset: 0, color: '#000000' }, { offset: 1, color: '#ffffff' }] }] }];
  });
  return { most, shapes };
}

/** What a layer draws (its shapes in the document, from the back to the front), seen through its camera. */
export function throughSpace(given: Shape[], s: Space, ctx: SpaceContext, nearness?: Map<Shape, Nearness>): Shape[] {
  // (A solid left to the renderer that another effect has moved since is a flat drawing: its faces.)
  const shapes = given.flatMap((shape) => (solidBatchOf(shape) && !(shape.node && ctx.standing(shape.node)) ? solidsApart({ viewBox: boxless, shapes: [shape] }, ctx.move).shapes : [shape]));
  // One after another: a run of each object's shapes.
  const planes = new Map<number, Shape[]>();
  const flocks: { z: number; shape: Shape }[] = [];
  const solids: { node: string; was: Shape[]; standing: Standing }[] = [];
  const known = new Map<string, { node: string; was: Shape[]; standing: Standing }>();
  for (const shape of shapes) {
    const node = shape.node ?? '', standing = node ? ctx.standing(node) : undefined;
    if (standing) {
      let run = known.get(node);
      if (!run) { known.set(node, (run = { node, was: [], standing })); solids.push(run); }
      run.was.push(shape);
      continue;
    }
    const z = node ? ctx.zOf(node) : 0, flies = depthOf(shape);
    if (flies > 0) { flocks.push({ z, shape: flockShape(shape, s, z, flies) }); continue; }
    const plane = planes.get(z);
    if (plane) plane.push(shape); else planes.set(z, [shape]);
  }
  // (Several solids in one object: each on its own, its shapes those that come one after another.)
  for (let r = solids.length - 1; r >= 0; r--) {
    const { node, was, standing } = solids[r]!;
    if (!standing.solids) continue;
    let k = 0;
    const apart = standing.solids.map((solid) => { const run = { node, was: was.slice(k, k + solid.shapes.length), standing: { solid, opacity: standing.opacity } }; k += solid.shapes.length; return run; }).filter((run) => run.was.length);
    solids.splice(r, 1, ...apart);
  }
  const heights = [...planes.keys()].sort((a, b) => a - b);
  // Between planes: the faces that stand there, sorted among themselves.
  const between: { depth: number; shapes: Shape[] }[][] = Array.from({ length: heights.length + 1 }, () => []);
  const slabOf = (z: number) => { let i = 0; while (i < heights.length && z >= heights[i]! - 1e-6) i++; return i; };
  const view: SolidView = { pivot: s.centre, rotateX: 0, rotateY: 0, rotateZ: 0, distance: s.distance };
  for (const { node, was, standing } of solids) {
    const m = ctx.matrixOf(node) ?? IDENTITY, z0 = ctx.zOf(node), scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    const model = (standing.solid ?? standing.cards)!, own = model.seen ?? model.view;
    const world = (q: Vec3): Vec3 => {
      const [x, y, z] = turned(own, q), [u, v] = apply(m, [x + own.pivot[0], y + own.pivot[1]]);
      return [u, v, z * scale + z0];
    };
    const first = was[0]!, fade = standing.opacity > 0 ? Number(first.style.opacity ?? 1) / standing.opacity : 1;
    const one = standing.solid && solidBatchOf(first);
    if (one) {
      // Left to the renderer: how the camera sees it. Where it goes through flat drawings, a part of it on each side.
      const corners = modelCorners(one), height = rowsOf(world).slice(8), seen = rowsOf((q) => inSpace(s, world(q)));
      const { outline, reach } = seenBox(corners, seen, s.centre, s.distance);
      let least = Infinity, most = -Infinity;
      for (let i = 0; i < corners.at.length; i += 3) { const z = height[0]! * corners.at[i]! + height[1]! * corners.at[i + 1]! + height[2]! * corners.at[i + 2]! + height[3]!; least = Math.min(least, z); most = Math.max(most, z); }
      const whole: Shape = { ...first, subpaths: outline, batch: { ...one, light: ctx.light }, space: { view: seen, centre: s.centre, distance: s.distance, reach, key: s, height } };
      // (Under a filter or a mask it is one picture: whole, where its middle is.)
      const from = slabOf(first.wrap?.length ? (least + most) / 2 : least), to = first.wrap?.length ? from : slabOf(most);
      for (let i = from; i <= to; i++) {
        const part: Shape = from === to ? whole : { ...whole, space: { ...whole.space!, between: [heights[i - 1] ?? -Infinity, heights[i] ?? Infinity], ...(i > from ? { again: true } : {}) } };
        if (nearness) nearness.set(part, [0, 0, 0]);
        between[i]!.push({ depth: s.distance - 2 / (reach[0] + reach[1]), shapes: [part] });
      }
      continue;
    }
    const dress = (shape: Shape): Shape => ({
      ...shape, node,
      ...(shape.depths ? { depths: { at: shape.depths.at, space: s } } : {}),
      ...(first.wrap ? { wrap: first.wrap } : {}),
      style: {
        ...shape.style,
        ...(Math.abs(fade - 1) > 1e-9 ? { opacity: String(Number(shape.style.opacity ?? 1) * fade) } : {}),
        ...(first.style['mix-blend-mode'] ? { 'mix-blend-mode': first.style['mix-blend-mode'] } : {}),
      },
    });
    const items: { depth: number; z: number; shape: Shape; near?: Nearness }[] = [];
    if (standing.solid) {
      // (Seen in a mirror, by a flip of the object or of the camera, its faces run the other way round.)
      const mirrored = (m[0] * m[3] - m[1] * m[2]) * (s.flat[0] * s.flat[3] - s.flat[1] * s.flat[2]) < 0;
      const heightOf = new Map<Face, number>();
      const faces = allFaces(standing.solid).map((f): Face => {
        const points = f.points.map(world);
        const turn = (list: Vec3[]) => { const out = list.map((q) => inSpace(s, q)); return mirrored ? out.reverse() : out; };
        const face: Face = { ...f, points: turn(points), ...(f.holes ? { holes: f.holes.map((h) => turn(h.map(world))) } : {}), ...(f.uv && mirrored ? { uv: f.uv.slice().reverse() } : {}), ...(f.corners && mirrored ? { corners: f.corners.slice().reverse(), angles: f.angles?.slice().reverse() } : {}) };
        heightOf.set(face, points.reduce((sum, q) => sum + q[2], 0) / Math.max(1, points.length));
        return face;
      });
      for (const item of faceItems(faces, view, ctx.light, standing.solid.shade)) items.push({ depth: item.depth, z: heightOf.get(item.face) ?? z0, shape: item.shape, ...(nearness ? { near: item.shape.depths ? [0, 0, 0] as Nearness : nearnessOf(s, item.face.points) } : {}) });
    } else {
      const cards = standing.cards!;
      for (const item of cardItems(cards.cards, cards.mid, view, ctx.light, cards.shade, boxless, (q) => inSpace(s, world(q)), grownBy(own))) items.push({ depth: item.depth, z: world(item.centre)[2], shape: item.shape, ...(nearness ? { near: nearnessOf(s, item.plane) } : {}) });
    }
    if (!items.length) continue;
    const dressed = (i: (typeof items)[number]) => { const shape = dress(i.shape); if (i.near) nearness!.set(shape, i.near); return shape; };
    // Under a filter or a mask it is one picture: whole, where its middle is.
    if (first.wrap?.length) {
      const mean = (f: (i: (typeof items)[number]) => number) => items.reduce((sum, i) => sum + f(i), 0) / items.length;
      between[slabOf(mean((i) => i.z))]!.push({ depth: mean((i) => i.depth), shapes: items.map(dressed) });
    } else for (const item of items) between[slabOf(item.z)]!.push({ depth: item.depth, shapes: [dressed(item)] });
  }
  // (Copies that fly in depth: beside the solids of their slab, with which the renderer sorts them pixel by pixel.)
  for (const { z, shape } of flocks) {
    // (Those on each side of a plane on its side of it: drawn slab by slab, each one in its own.)
    const far = depthOf(shape) * scaleOf(shape.node ? ctx.matrixOf(shape.node) : null), first = slabOf(z - far), last = slabOf(z + far);
    for (let i = first; i <= last; i++) {
      const part = first === last ? shape : { ...shape, space: { ...shape.space!, between: [(heights[i - 1] ?? -Infinity) - z, (heights[i] ?? Infinity) - z] as [number, number], ...(i > first ? { again: true } : {}) } };
      if (nearness) nearness.set(part, [0, 0, 0]);
      // (Particles are seen through, so they don't hide what is drawn after them: they go last, hidden by what is nearer.)
      between[i]!.push({ depth: (shape.batch as Flying).kind === 'particles' ? Infinity : -Infinity, shapes: [part] });
    }
  }
  const slabs = between.map((list) => list.sort((a, b) => a.depth - b.depth).flatMap((i) => i.shapes));
  const flats = heights.map((z) => planes.get(z)!.map((shape) => {
    const out = flatShape(shape, s, z, ctx);
    if (nearness) nearness.set(out, nearnessOf(s, ([[0, 0], [1000, 0], [0, 1000]] as Vec2[]).map(([x, y]) => inSpace(s, [s.centre[0] + x, s.centre[1] + y, z]))));
    return out;
  }));
  // From the furthest from the eye to the nearest: the planes under it going up, those over it going down.
  const up = turned({ ...view, pivot: [0, 0], rotateX: s.rotateX, rotateY: s.rotateY }, [0, 0, 1]);
  const eye = (s.distance * up[2]) / s.zoom;
  const at = heights.filter((z) => z <= eye).length;
  const out: Shape[] = [];
  const add = (list: Shape[]) => { for (const shape of list) out.push(shape); };
  for (let i = 0; i < at; i++) { add(slabs[i]!); add(flats[i]!); }
  for (let i = heights.length; i > at; i--) { add(slabs[i]!); add(flats[i - 1]!); }
  add(slabs[at]!);
  return out;
}

/** How far a Swarm or Particles with Depth left to the renderer fly nearer and further (it places them in space itself); 0 for any other shape. */
const depthOf = (shape: Shape): number => { const b = shape.batch as Flying | undefined; return Number((b?.kind === 'particles' ? b.spec?.depth : b?.flock?.depth) ?? 0); };
interface Flying { kind?: string; flock?: { depth?: number }; /** Particles: `wide`, how far from their drawing they get. */ spec?: { depth?: number; wide?: number } }

/** How much an object's placement scales it. */
const scaleOf = (m: Mat | null): number => (m ? Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1 : 1);

/** Copies the renderer moves in depth: they stay as they are in the document, with how the camera sees it. */
function flockShape(shape: Shape, s: Space, z0: number, depth: number): Shape {
  const at = (q: Vec3) => inSpace(s, [q[0], q[1], q[2] + z0]);
  const o = at([0, 0, 0]), axes = [at([1, 0, 0]), at([0, 1, 0]), at([0, 0, 1])];
  const view = [0, 1, 2].flatMap((r) => [...axes.map((a) => a[r]! - o[r]!), o[r]!]);
  // (They fly beyond where they start: half as far again.)
  const b = bounds({ viewBox: boxless, shapes: [shape] }), middle = at([b.x + b.width / 2, b.y + b.height / 2, 0])[2];
  // (Particles: as far as they get, within what the camera has in front of it.)
  const wide = (shape.batch as Flying).spec?.wide;
  const far = wide === undefined ? Math.hypot(Math.hypot(b.width, b.height) * 0.75, depth) * s.zoom : Math.min(Math.hypot(wide, depth) * s.zoom, s.distance * 0.6);
  const near = (z: number) => 1 / Math.max(s.distance - z, s.distance * 0.05);
  return { ...shape, space: { view, centre: s.centre, distance: s.distance, reach: [near(middle - far), near(middle + far)], key: s } };
}

/** A flat drawing at `z`: seen straight on it is only moved and scaled; aslant, its points go where they are seen. */
function flatShape(shape: Shape, s: Space, z: number, ctx: SpaceContext): Shape {
  const one: Geometry = { viewBox: boxless, shapes: [shape] };
  const b = bounds(one), m = flatAt(s, [b.x + b.width / 2, b.y + b.height / 2], z);
  let out = ctx.move(one, m).shapes[0]!;
  const width = shape.style['stroke-width'], by = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
  if (width !== undefined && Number.isFinite(Number(width)) && Math.abs(by - s.zoom) > 1e-6) out = { ...out, style: { ...out.style, 'stroke-width': String(Number(width) * (by / s.zoom)) } };
  // (What the renderer works out itself, a picture's frame too, can only be moved: its plane as it is at its middle.)
  if (!s.tilted || shape.batch || shape.packed || shape.deform?.length || shape.image) return out;
  const exact = mapPoints(one, ([x, y]) => onPage(s, inSpace(s, [x, y, z]))).shapes[0]!;
  const { local: _local, instance: _instance, ...rest } = out;
  return { ...rest, subpaths: exact.subpaths };
}
