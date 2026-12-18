import { bounds, mapPoints, type Geometry, type Shape, type Vec2 } from './geometry';
import { apply, IDENTITY, type Mat } from './matrix';
import { faceItems, turned, type Face, type SolidModel, type SolidView, type Vec3 } from './modifiers/extrude';
import { cardItems, type CardModel } from './modifiers/clone3d';
import type { Placement, ResolvedLight, SceneV1 } from './scene';

/**
 * The 3D space of a layer: what a camera with Rotate X, Rotate Y or Perspective sees. The flat drawings are planes
 * parallel to one another, each at its object's Z, and the solids (3D shapes, Extrude, Revolve, Polyhedron, Clone 3D)
 * stand among them, their faces sorted together: two solids cut each other, and a solid goes through a drawing.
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
}

const deg = (a: number) => (a * Math.PI) / 180;

/** The space a camera opens, or null when it only moves over a flat layer. */
export function spaceOf(scene: Pick<SceneV1, 'document'>, p: Placement, view: Mat | null): Space | null {
  if (p.rotateX === undefined && p.rotateY === undefined && p.perspective === undefined) return null;
  const d = scene.document, centre: Vec2 = [d?.x ?? 0, d?.y ?? 0];
  const num = (v: unknown, otherwise: number) => (Number.isFinite(Number(v ?? otherwise)) ? Number(v ?? otherwise) : otherwise);
  const rotateX = num(p.rotateX, 0), rotateY = num(p.rotateY, 0);
  return {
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

const onPage = (s: Space, [x, y, z]: Vec3): Vec2 => {
  const f = s.distance / Math.max(s.distance - z, s.distance * 0.05);
  return [s.centre[0] + x * f, s.centre[1] + y * f];
};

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
export interface Standing { solid?: SolidModel; cards?: CardModel; /** The opacity of its first shape, before its object's. */ opacity: number }

export interface SpaceContext {
  /** An object's place in the document, and its Z (with those of the groups it is in). */
  matrixOf(node: string): Mat | null;
  zOf(node: string): number;
  standing(node: string): Standing | undefined;
  light: ResolvedLight | undefined;
  move(geo: Geometry, m: Mat): Geometry;
}

const boxless: Geometry['viewBox'] = [0, 0, 0, 0];

/** What a layer draws (its shapes in the document, from the back to the front), seen through its camera. */
export function throughSpace(shapes: Shape[], s: Space, ctx: SpaceContext): Shape[] {
  // One after another: a run of each object's shapes.
  const planes = new Map<number, Shape[]>();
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
    const z = node ? ctx.zOf(node) : 0, plane = planes.get(z);
    if (plane) plane.push(shape); else planes.set(z, [shape]);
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
    const items: { depth: number; z: number; shape: Shape }[] = [];
    if (standing.solid) {
      // (Seen in a mirror, by a flip of the object or of the camera, its faces run the other way round.)
      const mirrored = (m[0] * m[3] - m[1] * m[2]) * (s.flat[0] * s.flat[3] - s.flat[1] * s.flat[2]) < 0;
      const heightOf = new Map<Face, number>();
      const faces = standing.solid.faces.map((f): Face => {
        const points = f.points.map(world);
        const turn = (list: Vec3[]) => { const out = list.map((q) => inSpace(s, q)); return mirrored ? out.reverse() : out; };
        const face: Face = { ...f, points: turn(points), ...(f.holes ? { holes: f.holes.map((h) => turn(h.map(world))) } : {}), ...(f.uv && mirrored ? { uv: f.uv.slice().reverse() } : {}) };
        heightOf.set(face, points.reduce((sum, q) => sum + q[2], 0) / Math.max(1, points.length));
        return face;
      });
      for (const item of faceItems(faces, view, ctx.light, standing.solid.shade)) items.push({ depth: item.depth, z: heightOf.get(item.face) ?? z0, shape: item.shape });
    } else {
      const cards = standing.cards!;
      for (const item of cardItems(cards.cards, cards.mid, view, ctx.light, cards.shade, boxless, (q) => inSpace(s, world(q)))) items.push({ depth: item.depth, z: world(item.centre)[2], shape: item.shape });
    }
    if (!items.length) continue;
    // Under a filter or a mask it is one picture: whole, where its middle is.
    if (first.wrap?.length) {
      const mean = (f: (i: (typeof items)[number]) => number) => items.reduce((sum, i) => sum + f(i), 0) / items.length;
      between[slabOf(mean((i) => i.z))]!.push({ depth: mean((i) => i.depth), shapes: items.map((i) => dress(i.shape)) });
    } else for (const item of items) between[slabOf(item.z)]!.push({ depth: item.depth, shapes: [dress(item.shape)] });
  }
  const slabs = between.map((list) => list.sort((a, b) => a.depth - b.depth).flatMap((i) => i.shapes));
  const flats = heights.map((z) => planes.get(z)!.map((shape) => flatShape(shape, s, z, ctx)));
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
