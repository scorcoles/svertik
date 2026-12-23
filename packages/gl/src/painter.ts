// svertikGL's painter: the frame's shapes as meshes, kept between frames where it can.
//
// - A shape with a `local` (the engine's `locals` option) is built once in its own coordinates: while its object
//   only moves, turns or tilts (placement, trailing Transform / Transform 3D), only its matrix and colours change.
// - Clone copies that are still exactly their source through a matrix (`Shape.instance`) share one build of that
//   source, and copies next to each other in painting order are drawn together as GPU instances (one draw per pass,
//   each copy with its matrix and colour) when that can't change the picture: they don't overlap, or they are
//   opaque strokes of one drawing (later copies cover earlier ones, as in SVG). Otherwise one by one.
// - A shape whose Noise was left to the GPU (`Shape.deform`, see deform.ts) is moved in the vertex shader.
// - An Each left whole to the GPU (`Shape.batch`, see each.ts) is one draw: its copies' floats in a buffer written
//   when they change, the frame's values as uniforms, and a shader that does the rest (batch.ts).
// - Single shapes that need no stencil (see `build`) and follow one another in painting order go together in one
//   mesh, a "sheet": their triangles stay on the GPU, each vertex saying which shape it is of, and a small table
//   (a row per shape: its matrix and colours) is all that is written each frame. three's cost is per mesh drawn.
// - Anything else is built for its frame only.
import { throughSample } from './texture3d';
import { bakedOf, bounds, imageFillMatrix, instanceOf, invert, isPendingCopy, multiply, parseColor, solidBatchOf, type SolidBatch, type FinishFill, type Geometry, type InstanceRef, type Mat, type Shape, type ShapeDeform, type SubPath, type TextureFill } from '@svertik/engine';
import {
  AlwaysStencilFunc, BackSide, Color, CustomBlending, OneFactor, OneMinusDstColorFactor, OneMinusSrcAlphaFactor, DecrementWrapStencilOp, DynamicDrawUsage, FrontSide, Group, IncrementWrapStencilOp, InstancedBufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer,
  InvertStencilOp, KeepStencilOp, ShapeUtils, Vector2, Matrix4, Mesh, Sphere, DataTexture, FloatType, NearestFilter, RGBAFormat, BufferAttribute, BufferGeometry as Geometry3, NotEqualStencilFunc, ReplaceStencilOp, ZeroStencilOp, type BufferGeometry,
  type MeshBasicMaterial,
} from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import { Fn, attribute, instancedDynamicBufferAttribute, int, ivec2, materialOpacity, mix, positionGeometry, select, texture, uniform, varying, vec2, vec3 } from 'three/tsl';
import { createNoiseTables, noiseNode, type NoiseTables } from './deform';
import { laidOut, liquidOf, marbleBatchOf, marbleSim, type GridSim, type Liquid, type MarbleBatch } from './marble';
import { createSand, sandBatchOf, type SandBatch } from './sand';
import { copyGeometry, coverGeometry, fanGeometry, fillMesh, material, materialParams, number, paintOf, strokeFrame, strokeGeometry, strokePoints, type Paint, type Pass } from './meshes';
import { attachInstances, instanceAlpha, instanceColor, instanceData, instancePosition, markInstances, writeInstance, type InstanceData } from './shader';
import { affine4, localMatrix, project } from './place';
import { boxOf as gradientBox, gradientOf, gradientPass, updateGradient, type GradientPass } from './gradient';
import { imagePass, picturePaint, pictureOf, type PicturePaint, setAdjust, sweepImages, tilingOf, type ImagePass } from './image';
import { faceValues, lookKey, patternColour, patternHeight, textureUniforms, reliefKind, reliefOver, reliefUniforms, texturePass, updateRelief, updateTexture, type ReliefUniforms, type TexturePass } from './texture';
import { tuning } from './tuning';
import { COPY, copyOf, eachBatchOf, type EachBatch, type EachBinding, type EachProgram } from './each';
import { createFlock, updateFlock, type Flock } from './flock';
import { castOf, fallOf, type Fall } from './fall';
import { fluidFits } from './fluid';
import { heightMapOf } from './height';
import { gridTexture } from './grids';
import { DEPTH_STEP, batchNodes, batchUniforms, warpedAll, type BatchUniforms } from './batch';
import { createRopes, ropeGeometry, ropeNodes, ropeUniforms, tipGeometry, tipNodes, tipUniforms, updateRopes, type RopeUniforms, type Ropes, type TipUniforms } from './ropes';
import { createParticles, particleBatchOf, particleNodes, particleUniforms, updateParticles, type ParticleBatch, type ParticleUniforms, type Particles } from './particles';
import { OVER, dyeCopies, partColour, partGeometry, placeCopies, middleOf, solidAlpha, solidLook, createFinish, type Finish, type Laid, type SolidWay, solidMaterial, solidMesh, solidValues, writeSolid, type SolidValues } from './solids';
import { wrapOf, type Blend } from './filters';

type PassMesh = Mesh<BufferGeometry, MeshBasicMaterial>;
type Mat2D = [number, number, number, number, number, number];
const IDENTITY: Mat2D = [1, 0, 0, 1, 0, 0];

/** One build of a drawing: its stencil and colour passes (`fill`, `stroke` take colours each frame). */
interface Built {
  /** What its geometry depends on besides the drawing: fill rule, stroke style, detail. */
  signature: string;
  meshes: PassMesh[];
  fill: PassMesh | null;
  stroke: PassMesh | null;
  /** Fill or stroke painted with a gradient (one shape, not copies): updated each frame. */
  fillGradient: GradientPass | null;
  strokeGradient: GradientPass | null;
  /** Fill painted with a picture (an image, or the Image effect's): updated each frame. */
  fillImage: ImagePass | TexturePass | null;
  /**
   * Fill and stroke in one mesh, each vertex with its colour (see `tinted`): the colours it holds, to write
   * them again only when they change.
   */
  tint: { position: Float32Array; colours: BufferAttribute | null; fill: number; last: string; drawn: string; rgba: Float32Array; ramp?: Float32Array; corner?: Int32Array; paint?: Float32Array; painted?: string } | null;
  /** Copies it can hold (0: a plain mesh for one shape, see shader.ts for the others). */
  capacity: number;
  /** Its stroke's copies are at their own depths. */
  depth: boolean;
  data: InstanceData | null;
  /** The frame it was last drawn in (builds not drawn in a frame are freed). */
  frame: number;
}

/** An Each's copies on the GPU: one mesh, its copies' floats and the frame's uniforms. */
interface BatchBuilt {
  signature: string;
  /** What its shader was made for, and the object it draws. */
  look: string;
  owner: string | undefined;
  mesh: PassMesh;
  buffer: InstancedInterleavedBuffer;
  capacity: number;
  uniforms: BatchUniforms;
  /** What its buffer holds: whose floats, and which version of them. */
  binding: EachBinding | null;
  version: number;
  seedsVersion: number;
  /** A Swarm's simulation on the GPU, when its copies are moved by one. */
  flock: Flock | null;
  /** An Arrange after that Swarm: each copy's counterpart and how far it goes towards it (each.ts Settle). */
  settle?: InstancedBufferAttribute | null;
  settleVersion?: number;
  frame: number;
}

/** Copies looked at on the CPU to size an Each's build (how fine, how short its pieces). */
/** A shape's first point; a placed copy's without making its points. */
function firstPoint(shape: Shape): readonly [number, number] | undefined {
  const placed = isPendingCopy(shape) ? instanceOf(shape) : null;
  if (!placed) return shape.subpaths[0]?.start;
  const p = placed.source[0]?.start, m = placed.matrix;
  return p && [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
}
/** The shape with this outline (`{ ...shape, subpaths }` would make a placed copy's points). */
function withOutline(shape: Shape, subpaths: SubPath[]): Shape {
  const out: Record<string, unknown> = { subpaths };
  for (const key of Object.keys(shape)) if (key !== 'subpaths') out[key] = (shape as unknown as Record<string, unknown>)[key];
  return out as unknown as Shape;
}

/** Rigid Pieces on the GPU: a drawing's centre and the step its copies' turn is measured across (as the engine's mapDeformer). */
const pivots = new WeakMap<object, [number, number, number]>();
function rigidPivot(drawing: Shape): [number, number, number] {
  let found = pivots.get(drawing.subpaths);
  if (!found) {
    const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [drawing] });
    pivots.set(drawing.subpaths, (found = [b.x + b.width / 2, b.y + b.height / 2, Math.max(Math.hypot(b.width, b.height) * 1e-4, 1e-3)]));
  }
  return found;
}

const SAMPLES = 16;
/**
 * How large an Each's copies get, swept a stretch at a time: each frame looks at SWEEP more copies and keeps the
 * largest of every stretch, so the build is fine enough for the largest copy (one copy grown among shrinking ones
 * stays round) without working out every copy on every frame. Keyed by the copies' count and first and last boxes,
 * not by the layout: one that changes its drawing each step (Life, a generation at a time) makes a new layout for
 * the same copies, and the sweep goes on over them.
 */
const SWEEP = 128;
const sweeps = new Map<string, { largest: Float64Array; next: number }>();

/**
 * The 2D matrix that took an Each's outline (a box, see each.ts) to where the shape that stands for it is now:
 * for a shape that doesn't say what it was (`local`).
 */
function moved(from: Shape['subpaths'], to: Shape['subpaths']): Mat2D | null {
  const a = from[0], b = to[0];
  if (!a || !b || a.segs.length < 3 || b.segs.length < 3) return null;
  const [x, y] = a.start, w = a.segs[0]!.p[0] - x, h = a.segs[2]!.p[1] - y;
  const p0 = b.start, p1 = b.segs[0]!.p, p3 = b.segs[2]!.p;
  const ax = w ? (p1[0] - p0[0]) / w : 1, ay = w ? (p1[1] - p0[1]) / w : 0;
  const cx = h ? (p3[0] - p0[0]) / h : 0, cy = h ? (p3[1] - p0[1]) / h : 1;
  return [ax, ay, cx, cy, p0[0] - ax * x - cx * y, p0[1] - ay * x - cy * y];
}

/** Detail in steps of √2: a small change of size doesn't rebuild a shape. */
/** A uniform's number, as it is set each frame. */
interface Uniform { value: number }
const bucket = (scale: number) => 2 ** (Math.round(Math.log2(Math.max(1e-6, scale)) * 2) / 2);
const WHITE = new Color(1, 1, 1);
/** The shortest piece of an outline the GPU bends (Noise), in screen pixels. */
const BENT_PIECE = 4;

interface BuildOptions {
  /** 0: a plain mesh (its stroke as wide as the drawing says); else copies, each with its data (shader.ts). */
  capacity: number;
  /** A stroke drawn as it comes (opaque: overlapping parts look the same drawn twice), without the stencil. */
  opaqueStroke: boolean;
  /** Copies of a stroke each at its own depth (see the run in `update`). */
  depthStroke: boolean;
  /** Kept between frames (worth a longer look at its outline when built). */
  kept: boolean;
  /** It goes on a sheet, where a stroke never paints a pixel twice (see the sheets in createPainter). */
  sheet: boolean;
  /** Copies with Noise: the tables, how long pieces may be, and the cover's margin. */
  deform: { tables: NoiseTables; maxLength: number; pad: number; layers: number } | null;
  /**
   * Meshes of builds that are over, by kind of pass (see `kindOf`): a shape redone every frame takes one with
   * its material and gives it its new geometry. A new mesh and material each frame would have three prepare
   * (and compile the nodes of) every one of them again.
   */
  spare: Map<string, PassMesh[]>;
  /** Texture passes shared by the faces of solids, by look (kept for the painter's life: one per Texture). */
  sharedTextures: Map<string, TexturePass>;
  /** A single shape's stroke, as wide as this in place of what the drawing says (kept in its own frame, see itemOf). */
  width?: number;
}

/** What a recycled mesh must share with the pass it is taken for: everything of its material but the colour. */
const kindOf = (paint: string, { color, side, func, ref, op, depth }: Pass) => `${paint}|${!!color}|${side ?? ''}|${func}|${ref ?? 0}|${op}|${!!depth}`;

/**
 * One material for every shape drawn in a single mesh (see `build`): the colour comes with each vertex. three's
 * cost is per mesh drawn, and less for meshes that share their material.
 */
/** Every mesh's bounding sphere: three would measure each new geometry to sort by distance, and order is ours (renderOrder). */
const NOWHERE = new Sphere();
let tintedMaterial: MeshBasicMaterial | null = null;
const tinted = (): MeshBasicMaterial => {
  if (!tintedMaterial) {
    const m = new MeshBasicNodeMaterial(materialParams({ color: { color: WHITE, opacity: 1 }, func: AlwaysStencilFunc, op: KeepStencilOp }) as never);
    m.colorNode = attribute('tint', 'vec4') as never;
    tintedMaterial = m as unknown as MeshBasicMaterial;
  }
  return tintedMaterial;
};

/**
 * A fill's linear gradient of two stops laid on its box (no transform of its own): where along it each point of the
 * drawing is (0–1). Null for any other gradient.
 */
/** Whether a shape's colours at its corners (`shading`) are still those of its fill (no effect has painted it since). */
function shadedFace(drawing: Shape): boolean {
  // (Without shading it isn't one: its points aren't read, so a placed copy's aren't made.)
  const n = drawing.shading?.length ?? 0;
  if (n < 12) return false;
  const first = drawing.subpaths[0];
  const fill = drawing.style.fill ?? '', had = drawing.shadingFill ?? '';
  // (A face's gradient may have been given another id since, keeping its start.)
  return n >= 12 && !!first && (fill === had || (had.startsWith('url(#svk-face-') && fill.startsWith('url(#svk-face-')));
}

/** Which corner of a shape's first contour each point is nearest (its vertices: the corners, grown a little). */
function cornersOf(drawing: Shape): (x: number, y: number) => number {
  return cornersOfCount(drawing, Math.floor(drawing.shading!.length / 4));
}

function cornersOfCount(drawing: Shape, n: number): (x: number, y: number) => number {
  const sp = drawing.subpaths[0]!;
  const pts = [sp.start, ...sp.segs.map((s) => s.p)].slice(0, n);
  return (x, y) => { let best = 0, d = Infinity; pts.forEach((p, i) => { const e = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (e < d) { d = e; best = i; } }); return best; };
}

/** How much of the frame's depths (−900…1000) a space's faces take, at most. */
const FACE_SPAN = 10;
/** Where things of one space stand among the frame's depths: `lo` + `by` × how near each is (1 / its distance). */
interface Slice { space: object; lo: number; by: number; span: number }

/**
 * A solid's face (Extrude, Revolve, a 3D shape…) as it came: plain colours at its corners and nothing else on it,
 * drawn with the faces next to it in one mesh written straight from its corners.
 */
function solidFace(shape: Shape): boolean {
  const style = shape.style;
  return shadedFace(shape) && !shape.texture && !shape.image && !shape.imageFill && !shape.relief && !shape.deform?.length
    && (style.stroke ?? 'none') === 'none' && (!style['mix-blend-mode'] || style['mix-blend-mode'] === 'normal');
}

/** A solid's face with a Texture whose faces share one material (not a look that reads how far inside each face's own outline it is: Contours, pixel.d). */
function faceTexture(drawing: Shape): boolean {
  const t = drawing.texture;
  return !!t && !!drawing.surface && !drawing.relief && t.pattern !== 'contours' && !(t.pattern === 'custom' && t.formula?.includes('pixel.d'));
}

/** What a solid's face shows that is laid on its surface, painted for all of them together: a liquid, or a Texture. */
function onSurface(shape: Shape): Liquid | TextureFill | null {
  const liquid = liquidOf(shape);
  if (liquid) return liquid;
  return shape.texture && shape.texture.mapping === 'local' && !shape.deform?.length && !shape.image && !shape.imageFill && (shape.style.stroke ?? 'none') === 'none' && faceTexture(shape) && laidOut(shape) ? shape.texture : null;
}
const samePaint = (a: Liquid | TextureFill | Shape, b: Liquid | TextureFill | Shape): boolean => ('spec' in a ? 'spec' in b && a.spec.key === b.spec.key : a === b);

function rampOf(drawing: Shape): ((x: number, y: number) => number) | null {
  const g = gradientOf(drawing, drawing.style.fill);
  if (!g || g.kind !== 'linear' || g.points?.length || g.stops.length !== 2 || g.gradientTransform || g.matrix || (g.gradientUnits ?? 'objectBoundingBox') !== 'objectBoundingBox' || (g.spreadMethod ?? 'pad') !== 'pad') return null;
  if (g.stops[0]!.offset !== 0 || g.stops[1]!.offset !== 1) return null;
  const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [drawing] });
  if (!(b.width > 0 && b.height > 0)) return null;
  const x1 = b.x + (g.x1 ?? 0) * b.width, y1 = b.y + (g.y1 ?? 0) * b.height, x2 = b.x + (g.x2 ?? 1) * b.width, y2 = b.y + (g.y2 ?? 0) * b.height;
  const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
  if (!(len2 > 1e-12)) return null;
  return (x, y) => Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len2));
}

/**
 * A fill's triangles when its outline doesn't cross itself (else null), kept by outline, fill rule and detail: the
 * painter asks first whether a copy's drawing is so (see `flatOf`) and then builds it, and copies of one outline,
 * each a drawing of its own, ask too. Only read, never changed.
 */
const flatMeshes = new WeakMap<SubPath[], Map<string, ReturnType<typeof fillMesh>>>();
function flatMesh(drawing: Shape, detail: number, checked: number): ReturnType<typeof fillMesh> {
  let byKey = flatMeshes.get(drawing.subpaths);
  if (!byKey) flatMeshes.set(drawing.subpaths, (byKey = new Map()));
  const key = `${detail}|${checked}|${drawing.style['fill-rule'] ?? ''}`;
  if (!byKey.has(key)) byKey.set(key, fillMesh(drawing, detail, Infinity, true, checked));
  return byKey.get(key)!;
}

function build(drawing: Shape, detail: number, signature: string, { capacity, opaqueStroke, depthStroke, kept, sheet, deform, spare, sharedTextures, width }: BuildOptions): Built | null {
  const meshes: PassMesh[] = [];
  let fillMesh_: PassMesh | null = null, strokeMesh: PassMesh | null = null;
  const data = capacity ? instanceData(capacity) : null;
  let colourOf: 'fill' | 'stroke' = 'fill';
  // Only a single shape takes a gradient (copies are given plain colours: see itemOf).
  const gradients = { fill: !capacity && !!gradientOf(drawing, drawing.style.fill), stroke: !capacity && !!gradientOf(drawing, drawing.style.stroke) };
  const gradientPasses: { fill: GradientPass | null; stroke: GradientPass | null } = { fill: null, stroke: null };
  // A picture for a fill: an image (nothing else of it is drawn) or the Image effect's.
  // (Copies too: each its drawing's picture, laid on the drawing as it was before its matrix, see itemOf.)
  const pictured = !!(drawing.image || drawing.imageFill || drawing.texture) && (!capacity || !drawing.relief);
  let picturePass: ImagePass | TexturePass | null = null;
  const add = (geometry: BufferGeometry, pass: Pass, stroke = false) => {
    let mesh: PassMesh;
    if (data) {
      // Copies: position and colour from their data (white material); a geometry drawn once per copy.
      const picture = pass.color && pictured && colourOf === 'fill';
      let node: MeshBasicNodeMaterial;
      if (picture) {
        // Copies of a picture: its colour from the picture, where each point of the drawing lies on it.
        const p = drawing.texture ? texturePass(drawing.texture, materialParams(pass), '', true) : imagePass(materialParams(pass), '', true);
        node = p.material;
        picturePass = p;
      } else {
        node = new MeshBasicNodeMaterial(materialParams(pass.color ? { ...pass, color: { color: WHITE, opacity: 1 } } : pass) as never);
        if (pass.color) node.colorNode = instanceColor(colourOf) as never;
        // (A fill's copies may each have their own share of its opacity: see Item `alpha`.)
        if (pass.color && colourOf === 'fill') node.opacityNode = materialOpacity.mul(instanceAlpha() as never) as never;
      }
      node.positionNode = instancePosition(stroke, deform?.tables ?? null, deform?.layers);
      const copies = new InstancedBufferGeometry();
      copies.index = geometry.index;
      for (const [name, a] of Object.entries(geometry.attributes)) copies.setAttribute(name, a);
      attachInstances(copies, data);
      copies.instanceCount = 0;
      geometry.dispose();
      mesh = new Mesh(copies, node as unknown as MeshBasicMaterial);
      // The copies' data, to look at (tests, debugging).
      mesh.userData.instances = data;
    } else {
      const paint = pass.color && pictured && colourOf === 'fill' ? 'picture' : pass.color && gradients[colourOf] ? 'gradient' : 'plain';
      // (A Texture's pattern and mapping are its shader's shape: meshes are only reused with the same.)
      const relieved = colourOf === 'fill' ? reliefKind(drawing.relief) : '';
      const kind = kindOf(paint === 'picture' && drawing.texture ? `texture:${lookKey(drawing.texture)}:${drawing.texture.mapping}:${reliefKind(drawing.relief)}` : paint === 'picture' ? `picture:${reliefKind(drawing.relief)}` : paint === 'gradient' ? `gradient:${relieved}` : paint, pass);
        // Each vertex the light of the face's nearest corner (shade, shine), or the face's own where it has none.
        if (paint === 'picture' && drawing.texture && faceTexture(drawing)) {
          const pos = geometry.getAttribute('position'), light = new Float32Array(pos.count * 2);
          const corners = drawing.surface!.corners, nearest = corners && drawing.subpaths[0] ? cornersOfCount(drawing, corners.length / 2) : null;
          for (let i = 0; i < pos.count; i++) {
            const k = nearest ? nearest(pos.getX(i), pos.getY(i)) : -1;
            light[i * 2] = k >= 0 ? corners![k * 2]! : drawing.surface!.shade;
            light[i * 2 + 1] = k >= 0 ? corners![k * 2 + 1]! : drawing.surface!.shine;
          }
          geometry.setAttribute('light', new BufferAttribute(light, 2));
        }
      const old = spare.get(kind)?.pop();
      if (old) {
        mesh = old;
        refill(mesh, geometry);
      } else if (paint === 'picture' && drawing.texture) {
        // A Texture: its pattern worked out per pixel (texture.ts). The faces of a solid share one (each face's
        // frame and light on its own mesh): hundreds of faces, one material to build.
        // (Not a look that reads how far inside each face's own outline it is: Contours, pixel.d.)
        const face = faceTexture(drawing);
        const sharedKey = face ? kind : '';
        const p = (face && sharedTextures.get(sharedKey)) || texturePass(drawing.texture, materialParams(pass), reliefKind(drawing.relief), false, face);
        if (face) sharedTextures.set(sharedKey, p);
        mesh = new Mesh(geometry, p.material as unknown as MeshBasicMaterial);
        mesh.userData.pass = p;
        if (face) mesh.userData.shared = true;
      } else if (paint === 'picture') {
        const p = imagePass(materialParams(pass), reliefKind(drawing.relief));
        mesh = new Mesh(geometry, p.material as unknown as MeshBasicMaterial);
        mesh.userData.pass = p;
      } else if (paint === 'gradient') {
        // A gradient: painted per pixel (gradient.ts).
        const g = gradientPass(materialParams(pass), relieved);
        mesh = new Mesh(geometry, g.material as unknown as MeshBasicMaterial);
        mesh.userData.pass = g;
      } else mesh = new Mesh(geometry, material(pass));
      mesh.userData.kind = kind;
      if (paint === 'picture') picturePass = mesh.userData.pass as ImagePass | TexturePass;
      else if (paint === 'gradient') gradientPasses[colourOf] = mesh.userData.pass as GradientPass;
    }
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    meshes.push(mesh);
    return mesh;
  };
  const maxLength = deform?.maxLength ?? Infinity;
  const fill = drawing.image ? { color: WHITE, opacity: 1 } : paintOf(drawing, drawing.style.fill ?? '#000000');
  // A fill whose outline doesn't cross itself: its triangles, in one draw. (three's cost is per draw: the
  // stencil way takes three for a fill.) Not for a fill the GPU bends, which may come to cross itself.
  const flat = fill && !deform ? flatMesh(drawing, detail, kept ? 3000 : VOLATILE_CHECKED) : null;
  const stroke = drawing.image ? null : paintOf(drawing, drawing.style.stroke);
  // A single shape that needs no stencil (a fill that doesn't cross itself; a stroke that is opaque, or on a sheet)
  // and no picture or gradient: fill and stroke in one mesh, the stroke's triangles after the fill's (drawn over it).
  // A two-coloured linear gradient on a fill with no stroke (a solid's face, shaded smoothly): its colour per vertex,
  // so it joins the others in one draw instead of a gradient pass of its own.
  const ramp = gradients.fill && !gradients.stroke && !stroke ? rampOf(drawing) : null;
  // A face whose corners carry their colours (shaded smoothly): each vertex the colour of its corner, blended across.
  const shaded = ramp && shadedFace(drawing) ? cornersOf(drawing) : null;
  if (!data && !deform && !pictured && (!gradients.fill || ramp) && !gradients.stroke && (!fill || flat) && (!stroke || opaqueStroke || sheet) && (fill || stroke)) {
    const line = stroke ? strokePoints(drawing, detail, maxLength, width) : null;
    const inside = flat ? flat.index.length : 0;
    const count = inside + (line ? line.length / 3 : 0);
    if (count) {
      const position = new Float32Array(count * 3);
      for (let i = 0; i < inside; i++) { const v = flat!.index[i]! * 2; position[i * 3] = flat!.points[v]!; position[i * 3 + 1] = flat!.points[v + 1]!; }
      if (line) position.set(line, inside * 3);
      // Only its points: on a sheet they are copied there and its colours come from the table. Its own mesh, with
      // a colour per vertex, is made if it is drawn on its own (thousands of strokes redone every frame would each
      // make a mesh nobody draws).
      return { signature, meshes: [], fill: null, stroke: null, fillGradient: null, strokeGradient: null, fillImage: null, tint: { position, colours: null, fill: inside, last: '', drawn: '', rgba: new Float32Array(8), ...(ramp ? { ramp: Float32Array.from({ length: count }, (_, i) => ramp(position[i * 3]!, position[i * 3 + 1]!)) } : {}), ...(shaded ? { corner: Int32Array.from({ length: count }, (_, i) => shaded(position[i * 3]!, position[i * 3 + 1]!)), paint: new Float32Array(count * 4) } : {}) }, capacity, depth: false, data: null, frame: 0 };
    }
  }
  const fan = fill && !flat ? fanGeometry(drawing, detail, maxLength) : null;
  // The cover must still cover the shape once the noise has moved it.
  const cover = fan ? coverGeometry(drawing, deform?.pad ?? 0) : null;
  if (fill && flat) {
    const triangles = new Geometry3();
    const position = new Float32Array((flat.points.length / 2) * 3);
    for (let i = 0, j = 0; i < flat.points.length; i += 2, j += 3) { position[j] = flat.points[i]!; position[j + 1] = flat.points[i + 1]!; }
    triangles.setAttribute('position', new BufferAttribute(position, 3));
    triangles.setIndex(flat.index);
    colourOf = 'fill';
    fillMesh_ = add(triangles, { color: fill, func: AlwaysStencilFunc, op: KeepStencilOp, depth: depthStroke });
  } else if (fill && fan && cover) {
    if (drawing.style['fill-rule'] === 'evenodd') add(fan, { func: AlwaysStencilFunc, op: InvertStencilOp });
    else {
      add(fan, { side: FrontSide, func: AlwaysStencilFunc, op: IncrementWrapStencilOp });
      add(fan.clone(), { side: BackSide, func: AlwaysStencilFunc, op: DecrementWrapStencilOp });
    }
    colourOf = 'fill';
    fillMesh_ = add(cover, { color: fill, func: NotEqualStencilFunc, ref: 0, op: ZeroStencilOp });
  }
  // Copies: the stroke's frame, widened per copy; when it can't be made, as wide as the first copy's.
  colourOf = 'stroke';
  const frame = stroke && data ? strokeFrame(drawing, detail, maxLength) : null;
  const strip = stroke ? frame ?? strokeGeometry(drawing, detail, maxLength, width) : null;
  if (stroke && strip) {
    const widened = !!frame;
    if (depthStroke) strokeMesh = add(strip, { color: stroke, func: AlwaysStencilFunc, op: KeepStencilOp, depth: true }, widened);
    else if (opaqueStroke) strokeMesh = add(strip, { color: stroke, func: AlwaysStencilFunc, op: KeepStencilOp }, widened);
    else {
      strokeMesh = add(strip, { color: stroke, func: NotEqualStencilFunc, ref: 1, op: ReplaceStencilOp }, widened);
      add(strip.clone(), { func: AlwaysStencilFunc, op: ZeroStencilOp }, widened);
    }
  }
  if (!meshes.length) return null;
  return { signature, meshes, fill: fillMesh_, stroke: strokeMesh, fillGradient: gradientPasses.fill, strokeGradient: gradientPasses.stroke, fillImage: picturePass, tint: null, capacity, depth: depthStroke, data, frame: 0 };
}

/** Frames a mesh waits for another shape of its kind before it goes. */
const SPARE_FRAMES = 60;

/**
 * Another drawing's triangles in a mesh that has been drawn: written over the buffers it has while they fit, with
 * room to grow when they don't. three forgets a mesh's shader when its geometry is another, and making it again is
 * many times the cost of drawing it: a shape that changes every frame would pay it every frame.
 */
function refill(mesh: PassMesh, next: BufferGeometry) {
  const had = mesh.geometry, position = next.getAttribute('position') as BufferAttribute, index = next.index;
  const points = had.getAttribute('position') as BufferAttribute, order = had.index;
  const alone = (g: BufferGeometry) => Object.keys(g.attributes).length === 1;
  if (!alone(next) || !alone(had) || !index !== !order) { had.dispose(); mesh.geometry = next; return; }
  const fits = (held: BufferAttribute, wanted: BufferAttribute) => held.count >= wanted.count && held.count <= wanted.count * 4 + 4096;
  if (!fits(points, position) || (index && !(fits(order!, index) && order!.array instanceof Uint32Array))) {
    const roomy = new Geometry3();
    const at = new Float32Array(Math.ceil(position.count * 1.5) * 3);
    at.set(position.array);
    roomy.setAttribute('position', new BufferAttribute(at, 3));
    if (index) {
      const list = new Uint32Array(Math.ceil(index.count * 1.5));
      list.set(index.array);
      roomy.setIndex(new BufferAttribute(list, 1));
    }
    roomy.setDrawRange(0, (index ?? position).count);
    had.dispose();
    next.dispose();
    mesh.geometry = roomy;
    return;
  }
  points.array.set(position.array);
  points.needsUpdate = true;
  if (index) { order!.array.set(index.array); order!.needsUpdate = true; }
  had.setDrawRange(0, (index ?? position).count);
  next.dispose();
}

function free(built: Built) {
  for (const mesh of built.meshes) {
    mesh.geometry.dispose();
    if (mesh.material !== tintedMaterial && !mesh.userData.shared) mesh.material.dispose();
  }
}

/** A shape's colours as drawn: its paint and its total opacity. */
function colours(shape: Shape): { fill: Paint | null; stroke: Paint | null } {
  const opacity = number(shape.style.opacity, 1);
  const fill = paintOf(shape, shape.style.fill ?? '#000000');
  const stroke = paintOf(shape, shape.style.stroke);
  return {
    fill: fill && { color: fill.color, opacity: fill.opacity * opacity * number(shape.style['fill-opacity'], 1) },
    stroke: stroke && { color: stroke.color, opacity: stroke.opacity * opacity * number(shape.style['stroke-opacity'], 1) },
  };
}

/** The scale a matrix gives a drawing (its area's square root), and whether it keeps shapes (no stretch). */
function scaleOf(m: Matrix4): { scale: number; uniform: boolean; perspective: boolean } {
  const e = m.elements;
  const a = e[0]!, b = e[1]!, c = e[4]!, d = e[5]!, w = Math.abs(e[15]!) || 1;
  const sx = Math.hypot(a, b), sy = Math.hypot(c, d);
  const perspective = Math.abs(e[3]!) > 1e-12 || Math.abs(e[7]!) > 1e-12;
  const uniform = Math.abs(sx - sy) <= 1e-4 * Math.max(sx, sy) && Math.abs(a * c + b * d) <= 1e-4 * sx * sy;
  return { scale: Math.sqrt(Math.abs(a * d - b * c)) / w, uniform, perspective };
}

/** Whether a matrix keeps a drawing flat on the page (no perspective, nothing out of the plane that shows). */
const flatMatrix = (m: Matrix4) => { const e = m.elements; return Math.abs(e[3]!) < 1e-12 && Math.abs(e[7]!) < 1e-12 && Math.abs(e[15]! - 1) < 1e-12; };

const scale2D = (m: readonly number[]) => Math.sqrt(Math.abs(m[0]! * m[3]! - m[1]! * m[2]!));

/** A shape ready to draw: what is built (`drawing`, kept under `key`) and where it goes. */
interface Item {
  shape: Shape;
  key: object | null;
  drawing: Shape;
  /** A copy of a shared drawing (or a shape with Noise): drawn through shader.ts, together with others if it can. */
  shared: boolean;
  /** Not shared: its whole matrix (null: drawn as it is). */
  matrix: Matrix4 | null;
  detail: number;
  /** What its build depends on besides detail (fill rule, stroke style…). */
  look: string;
  /** Shared items drawn together must have the same group. */
  group: string;
  /** Its box in the document (null: unknown, it never joins others unless the order can't show). */
  box: [number, number, number, number] | null;
  /**
   * Strokes only, flat (no perspective): copies of one drawing may go together even when they overlap, each at
   * its own depth (see the run in `update`).
   */
  freeOrder: boolean;
  /**
   * Copies drawn in their order in one draw (no stencil, no stroke): they may overlap. Copies of a picture fill,
   * opaque; or of a plain fill, each with its own opacity (`alpha`): Cast Shadow's stretched bands.
   */
  inOrder?: boolean;
  /** A plain fill's copy in order: its fill's opacity, its own (its group doesn't go by opacity). */
  alpha?: number;
  /** Its step of depth, when its run draws several overlapping drawings at once (see flush). */
  z?: number;
  opaqueStroke: boolean;
  /** Not shared, flat on the page (no perspective): it can go on a sheet. */
  sheet: boolean;
  /** Shared: its matrix (when Noise ran, for a deformed one), what follows Noise, the object's matrix (the mesh's). */
  inst: Mat2D;
  after: Mat2D;
  mesh: Matrix4 | null;
  /** Its stroke's width in its drawing's units (0: as the drawing says). */
  width: number;
  /** Its colours as drawn (see `colours`). */
  paints: { fill: Paint | null; stroke: Paint | null };
  deform: ShapeDeform | null;
  /** Deformed: how long its pieces may be (in the drawing's units), and the cover's margin. */
  maxLength: number;
  pad: number;
}

export interface PainterStats {
  /** Shapes drawn from builds kept from earlier frames. */
  kept: number;
  /** Builds made this frame. */
  built: number;
  /** Instanced draws (each drawing several copies at once). */
  batches: number;
}

export interface Painter {
  readonly group: Group;
  /** The frame's shapes that blend with what is behind them, by the group their meshes say (see filters.ts). */
  readonly blends: ReadonlyMap<string, Blend>;
  /** The simulations this frame's batches read (flock.ts): the view runs their steps before drawing. */
  readonly flocks: readonly Flock[];
  /** The falls of solids this frame draws (Gravity on the GPU, fall.ts): the view runs their steps before drawing. */
  readonly falls: readonly Fall[];
  /** The ropes this frame draws, with the steps each owes (the view runs them before painting). */
  readonly ropes: readonly Ropes[];
  /** The particles this frame draws, with the steps each owes (particles.ts). */
  readonly particles: readonly Particles[];
  /** The simulations on a grid this frame paints (Marble, Sand), with the steps each owes. */
  readonly marbles: readonly GridSim[];
  /** Lays out a frame (`scale`: screen px per document unit). */
  update(geo: Geometry, scale: number): PainterStats;
  dispose(): void;
}

/**
 * A fill rebuilt every frame is triangulated only when its outline is this short (in pieces): looking for crossings
 * and cutting ears cost more each frame the longer it is. Long enough for a rounded cell or a shard, though: the
 * stencil's way is three meshes for three to prepare, and it cuts in two the sheet the shapes around it share.
 */
const VOLATILE_CHECKED = 256;

/**
 * An object with more shapes than this whose Noise was left to the GPU, each with an outline of its own (an Each ›
 * Trim that cuts every Clone copy its own way), has them drawn as the engine left them instead: deformed, kept
 * while nothing changes and together on a sheet, where each would have been a draw of its own.
 */
const CROWD = 16;

/** An object's shapes blend one by one up to this many in a row; more are blended together (see draw). */
const BLEND_TOGETHER = 12;

/** A drawing placed by `b` in a 3D space (its depth grows with it) and then seen by the camera `v`, as the rows of one matrix. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function standCamera(rows: readonly any[], v: number[], b: ArrayLike<number>, grown: number): void {
  const w = b[15]!;
  rows.forEach((row, r) => {
    const [x, y, z, o] = [v[r * 4]!, v[r * 4 + 1]!, v[r * 4 + 2]!, v[r * 4 + 3]!];
    row.value.set((x * b[0]! + y * b[1]!) / w, (x * b[4]! + y * b[5]!) / w, z * grown, (x * b[12]! + y * b[13]!) / w + o);
  });
}

export interface Crew { flocks: Map<string, Flock>; clouds: Map<string, { particles: Particles; look: string; /** The painter that runs it, and when it last did. */ by: string; frame: number }> }
export const createCrew = (): Crew => ({ flocks: new Map(), clouds: new Map() });

/**
 * `tag`: told apart from other painters' blend groups in the same frame (a mask's painter). `crew`: the Swarms and the
 * Particles the frame's own painter runs, for those that draw the same ones again (a map of blur).
 */
export function createPainter(tag = '', crew = createCrew()): Painter {
  const blends = new Map<string, Blend>();
  const flocks: Flock[] = [];
  const falls: Fall[] = [];
  const ropes: Ropes[] = [];
  const particles: Particles[] = [];
  const particlePool = new Map<string, { particles: Particles; mesh: PassMesh; uniforms: ParticleUniforms; look: string; signature: string; frame: number }>();
  const dropParticles = (b: { mesh: PassMesh }) => { b.mesh.geometry.dispose(); b.mesh.material.dispose(); };
  const marbles: GridSim[] = [];
  /** Simulations on a grid (Marble, Sand), by their effect's id: the simulation, its mesh and when it was last drawn. */
  const marblePool = new Map<string, { marble: GridSim; mesh: PassMesh; look: string; signature: string; frame: number; bent: string; warps: Uniform[][]; relief?: ReliefUniforms; thrown?: PassMesh }>();
  const dropMarble = (b: { mesh: PassMesh; thrown?: PassMesh }) => { dropParticles(b); if (b.thrown) dropParticles({ mesh: b.thrown }); };
  /** Marbles on solids, by their effect's id: the liquid, its paint (one for all the faces that show it) and the meshes of their runs. */
  const liquidPool = new Map<string, { sim: GridSim; look: string; material: MeshBasicMaterial; solids: Map<string, MeshBasicMaterial>; sheet: string; walls: BufferGeometry; meshes: Mesh[]; used: number; frame: number }>();
  /** Textures on solids, by their pattern: the paint and the meshes of the faces that show it. */
  /** Materials (Material, on solids): a solid's, each frame, with the shaders made for it. */
  const finishPool: { finish: Finish; looks: Map<string, MeshBasicMaterial>; frame: number }[] = [];
  /** What tells one paint's shader from another's, under a Material. */
  const paintIds = new WeakMap<object, number>();
  let paintCount = 0;
  const paintId = (built: object): number => { let id = paintIds.get(built); if (id === undefined) paintIds.set(built, (id = ++paintCount)); return id; };
  const picturePool: { picture: PicturePaint; base: Shape; solids: Map<string, MeshBasicMaterial>; frame: number }[] = [];
  const patternPool = new Map<string, { u: ReturnType<typeof textureUniforms>; fill: TextureFill; material: MeshBasicMaterial; solids: Map<string, MeshBasicMaterial>; meshes: Mesh[]; used: number; frame: number }[]>();
  /** The solids drawn whole (solids.ts): a mesh for each stretch of one paint, and the shaders of those in plain colours. */
  const solidPool = new Map<string, { mesh: PassMesh; /** Translucent: where its nearest side stands, painted before it. */ ahead?: PassMesh; colours: string; /** Each copy's own, where they differ. */ dye?: readonly string[]; frame: number; /** Copies it has room for, and those it holds. */ room: number; copies: object | null; /** Its copy rows are a fall's (fall.ts): not its own to free. */ falling?: boolean }>(), solidLooks = new Map<string, MeshBasicMaterial>();
  const dropPattern = (b: { material: MeshBasicMaterial; solids: Map<string, MeshBasicMaterial>; meshes: Mesh[] }) => { b.material.dispose(); for (const m of b.solids.values()) m.dispose(); for (const mesh of b.meshes) mesh.geometry.dispose(); };
  const dropLiquid = (b: { material: MeshBasicMaterial; solids: Map<string, MeshBasicMaterial>; walls: BufferGeometry; meshes: Mesh[] }) => { b.material.dispose(); for (const m of b.solids.values()) m.dispose(); b.walls.dispose(); for (const mesh of b.meshes) mesh.geometry.dispose(); };
  const dropRopes = (b: { mesh: PassMesh; tips?: { mesh: PassMesh } }) => { b.mesh.geometry.dispose(); b.mesh.material.dispose(); b.tips?.mesh.geometry.dispose(); b.tips?.mesh.material.dispose(); };
  /** Ropes on the GPU, by their Rope's id: the simulation, its mesh and when it was last drawn. */
  const ropePool = new Map<string, { ropes: Ropes; mesh: PassMesh; uniforms: RopeUniforms; look: string; frame: number; tips?: { mesh: PassMesh; uniforms: TipUniforms; look: string } }>();
  const group = new Group();
  const pools = new Map<object, Built[]>();
  /** How many of each object's shapes in this frame have their Noise left to the GPU (see CROWD). */
  const crowd = new Map<string, number>();
  const batchPools = new Map<EachProgram, BatchBuilt[]>();
  const valid = new WeakMap<Shape, InstanceRef | null>();
  const boxes = new WeakMap<SubPath[], [number, number, number, number]>();
  const tables = createNoiseTables();
  // Fields › Noise change their patterns as time goes by: tables of their own, whose rows are used again.
  const patchTables = createNoiseTables(1024);
  let transient: Built[] = [];
  const spare = new Map<string, PassMesh[]>();
  const sharedTextures = new Map<string, TexturePass>();
  let frame = 0;
  // (A mesh whose copy rows are a fall's leaves them to it.)
  const freeSolid = (b: { mesh: PassMesh; falling?: boolean }) => { if (b.falling) for (const name of ['copy0', 'copy1', 'copy2']) b.mesh.geometry.deleteAttribute(name); b.mesh.geometry.dispose(); };
  /**
   * A build that is over: its geometry goes, and its meshes stay as spare ones for the next shapes of their kind
   * (see BuildOptions.spare). Copies keep nothing: their materials read their own data.
   */
  const retire = (b: Built) => {
    if (b.data || b.tint) { free(b); return; }
    for (const mesh of b.meshes) {
      const kind = mesh.userData.kind as string;
      mesh.userData.since = frame;
      const held = spare.get(kind);
      if (held) held.push(mesh);
      else spare.set(kind, [mesh]);
    }
  };
  // Sheets: meshes that hold the single shapes drawn together. Their geometry is made again only when the
  // shapes on them change; their table (four texels a shape: its matrix and depth, its fill, its stroke) every frame.
  interface Sheet { mesh: PassMesh; members: Built[]; table: ReturnType<typeof texture>; data: Float32Array; rows: number }
  const sheets: Sheet[] = [];
  /** Shapes on one sheet at most (a texture's rows). */
  const MAX_SHEET_ROWS = 8192;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type N = any;
  const tableOf = (rows: number, data: Float32Array) => {
    const t = new DataTexture(data, 4, rows, RGBAFormat, FloatType);
    t.magFilter = t.minFilter = NearestFilter;
    t.needsUpdate = true;
    return t;
  };
  // Meshes for runs of solid faces (see `solidFace`), reused frame after frame.
  const facePool: Mesh[] = [];
  const newFaces = (): Mesh => {
    // (With depth: where two faces of one space cross, each pixel shows the nearer one.)
    const m = new MeshBasicNodeMaterial(materialParams({ color: { color: WHITE, opacity: 1 }, func: AlwaysStencilFunc, op: KeepStencilOp, depth: true }) as never);
    m.colorNode = varying(attribute('paint', 'vec4')) as never;
    const mesh = new Mesh(new Geometry3(), m as unknown as MeshBasicMaterial);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    return mesh;
  };

  const newSheet = (): Sheet => {
    const rows = 64, data = new Float32Array(rows * 16);
    const table = texture(tableOf(rows, data));
    // Every fill and stroke at its own depth, nearer than all before it, and painted only where it is nearer than
    // what is there: it covers what came before, as in SVG, and a translucent stroke never paints a pixel of its
    // own twice (where it lies over itself), without the stencil.
    const m = new MeshBasicNodeMaterial(materialParams({ color: { color: WHITE, opacity: 1 }, func: AlwaysStencilFunc, op: KeepStencilOp, depth: true }) as never);
    // Each vertex: which shape (its row of the table) and which part of it (0 its fill, 1 its stroke).
    const part = attribute('part', 'vec3') as N, row = int(part.x);
    const at = (column: number): N => (table as N).load(ivec2(column, row));
    const local = attribute('position', 'vec3') as N, ab = at(0), xy = at(1);
    m.positionNode = vec3(ab.x.mul(local.x).add(ab.z.mul(local.y)).add(xy.x), ab.y.mul(local.x).add(ab.w.mul(local.y)).add(xy.y), xy.z.add(part.y.mul(DEPTH_STEP))) as never;
    const paint = attribute('paint', 'vec4') as N;
    m.colorNode = varying(select(paint.w.greaterThanEqual(0), paint, mix(at(2), at(3), part.z))) as never;
    const mesh = new Mesh(new Geometry3(), m as unknown as MeshBasicMaterial);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    return { mesh, members: [], table, data, rows };
  };

  const sourceBox = (source: SubPath[]) => {
    let box = boxes.get(source);
    if (!box) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      const add = (p: readonly number[]) => { x0 = Math.min(x0, p[0]!); x1 = Math.max(x1, p[0]!); y0 = Math.min(y0, p[1]!); y1 = Math.max(y1, p[1]!); };
      for (const sp of source) { add(sp.start); for (const s of sp.segs) { add(s.c1); add(s.c2); add(s.p); } }
      boxes.set(source, (box = [x0, y0, x1, y1]));
    }
    return box;
  };

  const onSources = new WeakMap<SubPath[], Map<string, Shape>>();
  /** Whether a drawing's fill is triangles with no stencil (an outline that doesn't cross itself), per detail. */
  // (By its outline and fill rule: copies of one outline, each a drawing of its own, are found out once, and
  // what is found is what `build` then draws.)
  const flatOf = (drawing: Shape, detail: number): boolean => !!flatMesh(drawing, detail, 3000);
  const plain = (shape: Shape, scale: number, opaqueStroke: boolean, paints: Item['paints'], matrix: Matrix4 | null = null, key: object | null = null, drawing = shape, detail = bucket(scale), look = '', width = 0): Item => ({
    shape, key, drawing, shared: false, matrix, detail, look: look && `${look}|${!matrix || flatMatrix(matrix)}`, group: '', box: null, freeOrder: false, opaqueStroke,
    sheet: !matrix || flatMatrix(matrix),
    inst: IDENTITY, after: IDENTITY, mesh: null, width, paints, deform: null, maxLength: Infinity, pad: 0,
  });

  /**
   * A placed copy's drawing in its source's coordinates, with its picture or texture where it lies on that source:
   * one object per source and picture placement, so the copies of one drawing share what is built of it.
   */
  const pictureOnSource = (shape: Shape, ref: InstanceRef): Shape => {
    const onSource = multiply(invert(ref.matrix), shape.patternTransform ?? IDENTITY);
    const fill = shape.imageFill, tex = shape.texture;
    const id = `${onSource.map((v) => Math.round(v * 1e4)).join(',')}|${fill ? JSON.stringify({ ...fill, href: fill.href.length > 64 ? `${fill.href.length}:${fill.href.slice(-48)}` : fill.href }) : ''}|${tex ? lookKey(tex) : ''}|${shape.image ? shape.image.href.length : ''}`;
    let bySource = onSources.get(ref.source);
    if (!bySource) onSources.set(ref.source, (bySource = new Map()));
    let kept = bySource.get(id);
    if (!kept) {
      const rest: Record<string, unknown> = {};
      for (const key of Object.keys(shape)) if (key !== 'subpaths' && key !== 'instance' && key !== 'local') rest[key] = (shape as unknown as Record<string, unknown>)[key];
      kept = { ...(rest as Omit<Shape, 'subpaths'>), subpaths: ref.source, patternTransform: onSource as Mat2D };
      bySource.set(id, kept);
      if (bySource.size > 64) bySource.delete(bySource.keys().next().value!);
    }
    return kept;
  };

  /** How a shape is drawn this frame (see Item), or null when there is nothing to draw. */
  const itemOf = (shape: Shape, scale: number): Item | null => {
    // (A placed copy that comes in as it was, of thousands where a few change: as last frame.)
    const had = items.get(shape);
    if (had && had.scale === scale && isPendingCopy(shape)) { if (had.item) had.item.z = undefined; return had.item; }
    const item = makeItem(shape, scale);
    if (isPendingCopy(shape) && !item?.deform) items.set(shape, { scale, item });
    return item;
  };
  const items = new WeakMap<Shape, { scale: number; item: Item | null }>();
  const makeItem = (shape: Shape, scale: number): Item | null => {
    if (!(number(shape.style.opacity, 1) > 0)) return null;
    const style = shape.style;
    const pictured = !!(shape.image || shape.imageFill || shape.texture);
    const paints = colours(shape);
    const hasFill = !!paints.fill || !!shape.image;
    const hasStroke = !!paints.stroke && !shape.image;
    const width = number(style['stroke-width'], 1);
    // An opaque stroke looks the same where it lies over itself: drawn as it comes, without the stencil.
    const opaqueStroke = hasStroke && paints.stroke!.opacity >= 1 && !gradientOf(shape, style.stroke);
    const local = shape.local;
    let base: Matrix4 | null = local ? localMatrix(local) : null;
    // Kept only if the matrix really takes the local drawing where the engine drew it (first point).
    if (local && base) {
      // (A placed copy's first point from its source, without making its points: read, it stops being one.)
      const a = firstPoint(local.shape), b = firstPoint(shape);
      const [x, y] = a ? project(base, a[0], a[1]) : [NaN, NaN];
      if (!a || !b || !(Math.abs(x - b[0]) + Math.abs(y - b[1]) < 0.5 + 1e-4 * (Math.abs(b[0]) + Math.abs(b[1])))) base = null;
    }
    let own = base && local ? local.shape : shape;
    // A placed copy with a picture or texture (Object Fill's, Clone's, moved by Physics): kept as its source's
    // drawing with the picture where it lies on it, and placed by its matrix, so it isn't built again each frame.
    // Those of one drawing and one picture placement on it are drawn together, as instances (unless lit by a Relief
    // or patterned in the document's frame: each then on its own, still built once).
    let pictureRef: InstanceRef | null = null;
    if (pictured && shape.imageFill?.mapping !== 'world' && !own.deform?.length) {
      if (own !== shape && !valid.has(own)) valid.set(own, instanceOf(own));
      const placed = own === shape ? instanceOf(shape) : valid.get(own)!;
      if (placed) {
        const alone = !!own.relief || own.texture?.mapping === 'world' || !!gradientOf(shape, style.stroke);
        if (alone) base = (base ?? new Matrix4()).clone().multiply(affine4(placed.matrix));
        else pictureRef = placed;
        own = pictureOnSource(own, placed);
      }
    }
    // A Clone copy: its source's outline through a matrix (in the local drawing, or else as drawn).
    let ref: InstanceRef | null = pictureRef;
    if (!pictured) {
      if (own === shape) ref = instanceOf(shape);
      else {
        if (!valid.has(own)) valid.set(own, instanceOf(own));
        ref = valid.get(own)!;
      }
    }
    // Noise left to the GPU: in the drawing's own frame (a shape that is neither kept nor a copy has lost it,
    // and is drawn without it).
    const deform = base || ref ? own.deform?.[0] ?? null : null;
    const whole = ref ? (base ?? new Matrix4()).clone().multiply(affine4(ref.matrix)) : base;
    if (!whole) return plain(shape, scale, opaqueStroke, paints);
    // A gradient is laid on the shape's own box: a copy can't share it (drawn alone, built for its frame).
    const graded = !!gradientOf(shape, style.fill) || !!gradientOf(shape, style.stroke);
    if ((graded || (pictured && !pictureRef)) && (ref || deform)) return plain(shape, scale, opaqueStroke, paints);
    // The engine doesn't scale strokes with their shape: drawn thinner by the scale (a stretched one can't be kept).
    const { scale: s, uniform, perspective } = scaleOf(whole);
    if (hasStroke && !uniform && !perspective) return plain(shape, scale, opaqueStroke, paints);
    const localWidth = hasStroke ? Math.min(width * 20, width / Math.max(1e-6, s)) : 0;
    const detail = bucket(scale * s);
    const look = `${style['fill-rule'] ?? ''}|${hasFill}|${hasStroke}|${graded}|${pictured}|${shape.texture ? `${lookKey(shape.texture)}:${shape.texture.mapping}` : ''}|${reliefKind(shape.relief)}|${style['stroke-linejoin'] ?? ''}|${style['stroke-linecap'] ?? ''}|${style['stroke-miterlimit'] ?? ''}|${style['stroke-dasharray'] ?? ''}|${style['stroke-dashoffset'] ?? ''}|${opaqueStroke}`;
    if (!ref && deform && shape.node !== undefined && (crowd.get(shape.node) ?? 0) > CROWD) {
      // (Kept by what it was drawn from, for as long as its Noise and its place are the same.)
      const now = `${whole.elements.join(',')}|${JSON.stringify(deform.params)}|${deform.bounds.x},${deform.bounds.y},${deform.bounds.width},${deform.bounds.height}|${(deform.before ?? IDENTITY).join(',')}`;
      return plain(shape, scale, opaqueStroke, paints, null, own, shape, bucket(scale), `${look}|${width}|${bucket(scale)}|${now}`);
    }
    if (!ref && !deform) {
      // Kept as a whole: one mesh, its stroke built as wide as it is drawn.
      // (Drawn with the style it has now, should the kept drawing carry another.)
      return plain(shape, scale, opaqueStroke, paints, whole, own, own.style === style ? own : { ...own, style }, detail, `${look}|${Math.round(localWidth * 1000) / 1000}|${detail}`, localWidth);
    }
    // Deformed: built at the copy's size when Noise ran, the noise's wave cut in pieces of a sixteenth (in steps, so
    // copies whose boxes differ a little share a build), the cover's margin rounded up.
    const before: Mat2D = (deform?.before ?? IDENTITY) as Mat2D;
    const beforeScale = scale2D(before) || 1;
    const size = deform ? Math.max(deform.bounds.width, deform.bounds.height) : 0;
    const amount = deform ? (deform.params.amount ?? 0) * size : 0;
    const layers = deform?.params.layers ?? 1;
    const maxLength = deform ? bucket(Math.max(size / 1024, size / (Math.max(0.1, deform.params.scale ?? 4) * 2 ** (layers - 1) * tuning.wavePieces)) / beforeScale) : Infinity;
    const pad = deform && amount > 0 ? 2 ** (Math.ceil(Math.log2((amount * 1.5 * (2 - 2 ** (1 - layers))) / beforeScale) * 2) / 2) : 0;
    const subpaths = ref ? ref.source : own.subpaths;
    const drawing = withOutline(own, subpaths);
    // (Pictured copies: by their drawing with its picture placement, one object per such pair.)
    const key = pictureRef ? own : ref ? ref.source : own;
    const at = (ref ? ref.matrix : IDENTITY) as Mat2D;
    const inst = deform ? before : at;
    const after = deform ? (multiply(at, invert(before)) as Mat2D) : IDENTITY;
    const mesh = base;
    const flat = !perspective && !(mesh && scaleOf(mesh).perspective);
    // A plain fill's copies with no stroke, whose triangles need no stencil: drawn in order in one draw, each with
    // its own opacity (so not grouped by it), as SVG paints them one over another: Cast Shadow's bands.
    const plainInOrder = !pictureRef && !pictured && !graded && !deform && hasFill && !hasStroke && flat && !style['mix-blend-mode'] && flatOf(drawing, detail);
    const group = `${sourceId(key)}|${look}|${plainInOrder ? 'α' : paints.fill?.opacity ?? ''}|${paints.stroke?.opacity ?? ''}|${deform ? `noise${layers}` : ''}|${mesh ? mesh.elements.join(',') : ''}`;
    let box: Item['box'] = null;
    if (!perspective) {
      const [x0, y0, x1, y1] = sourceBox(subpaths);
      const corners = [project(whole, x0, y0), project(whole, x1, y0), project(whole, x1, y1), project(whole, x0, y1)];
      // Room for the stroke (and its corners), the noise and the edge's smoothing.
      const reach = (hasStroke ? width * Math.max(1, number(style['stroke-miterlimit'], 4)) : 0) + amount * 1.5 * (2 - 2 ** (1 - layers)) * (s / beforeScale) + 1 / Math.max(1e-6, scale);
      box = [Math.min(...corners.map((p) => p[0])) - reach, Math.min(...corners.map((p) => p[1])) - reach, Math.max(...corners.map((p) => p[0])) + reach, Math.max(...corners.map((p) => p[1])) + reach];
    }
    return {
      shape, key, drawing, shared: true, matrix: null, detail, look, group, box, freeOrder: !hasFill && hasStroke && flat, opaqueStroke, sheet: false,
      // A picture fill with no stroke, whose triangles need no stencil: in one draw each copy covers the ones
      // before it, as in SVG, so its copies go together even where they overlap.
      inOrder: plainInOrder || (!!pictureRef && hasFill && !hasStroke && flat && number(style.opacity, 1) >= 1 && number(style['fill-opacity'], 1) >= 1 && !style['mix-blend-mode'] && flatOf(own, detail)),
      ...(plainInOrder ? { alpha: paints.fill!.opacity } : {}),
      inst, after, mesh, width: localWidth, paints, deform, maxLength, pad,
    };
  };

  return {
    group,
    blends,
    flocks,
    falls,
    ropes,
    particles,
    marbles,
    update(geo, scale) {
      frame++;
      sweepImages();
      // The meshes of the shapes built for the last frame only wait for this one's (see `retire`).
      for (const b of transient) retire(b);
      transient = [];
      group.clear();
      let order = 0, reused = 0, made = 0, batches = 0;
      crowd.clear();
      for (const shape of geo.shapes) {
        if (shape.node !== undefined && (shape.local?.shape ?? shape).deform?.[0]) crowd.set(shape.node, (crowd.get(shape.node) ?? 0) + 1);
      }
      blends.clear();
      flocks.length = 0;
      falls.length = 0;
      ropes.length = 0;
      particles.length = 0;
      marbles.length = 0;
      // The filter groups of the shapes being drawn (see filters.ts): every mesh says which it is in.
      let wrap: string[] = wrapOf(undefined, undefined);
      // Depths for strokes drawn together, growing nearer through the frame (the camera sees -1000…1000).
      let depth = 0;
      const woven = new Map<object, number>();
      // The sheet being filled: the shapes waiting to go on it, and how many sheets the frame has used.
      let waiting: { built: Built; matrix: Matrix4 | null }[] = [], waitingVertices = 0, used = 0;
      // (A member's colours per vertex changed: its sheet's vertices are written again.)
      let sheetDirty = false;
      // Solid faces waiting to be drawn together, and how many face meshes the frame has used.
      let faceRun: Shape[] = [], faceSlices: (Slice | null)[] = [], facesUsed = 0;
      // Each space (solids that cut one another, and the copies of a Swarm with Depth among them) has a slice of the
      // frame's depths, nearer than all before it, where each thing stands as far as it is. Once something else is
      // drawn, what comes after takes another slice, in front of it.
      let slice: Slice | null = null;
      // (Solids of one object seen by one camera, as the pieces of a broken one, are one space too.)
      const together = new Map<object, Map<string, object>>();
      const spaceOf = (one: Shape, solid: SolidBatch): object => {
        if (one.space) return one.space.key;
        let own = together.get(solid.seen);
        if (!own) together.set(solid.seen, (own = new Map()));
        const node = one.node ?? '';
        let key = own.get(node);
        if (!key) own.set(node, (key = {}));
        return key;
      };
      const standsIn = (one: Shape): [object, readonly number[]] | null => {
        const solid = solidBatchOf(one);
        if (solid) return [spaceOf(one, solid), one.space?.reach ?? solid.reach];
        if (one.space && particleBatchOf(one)) return [one.space.key, one.space.reach];
        const flock = eachBatchOf(one)?.flock;
        if (flock && (flock.depth ?? 0) > 0) {
          if (one.space) return [one.space.key, one.space.reach];
          const far = flock.depth!, from = far * Math.max(1.1, flock.perspective ?? 2);
          return [one, [1 / (from + far), 1 / (from - far)]];
        }
        return one.depths && (solidFace(one) || onSurface(one)) ? [one.depths.space, one.depths.at] : null;
      };
      let spaces = 0;
      { const all = new Set<object>(); for (const one of geo.shapes) { if (one.depths) all.add(one.depths.space); const solid = solidBatchOf(one); if (solid) all.add(spaceOf(one, solid)); } spaces = all.size; }
      const sliceAt = (at: number, space: object): Slice => {
        if (slice?.space === space) return slice;
        let lo = Infinity, hi = -Infinity;
        for (let i = at; i < geo.shapes.length; i++) {
          const stands = standsIn(geo.shapes[i]!);
          if (stands?.[0] !== space) break;
          for (const w of stands[1]) { if (w < lo) lo = w; if (w > hi) hi = w; }
        }
        const span = Math.min(FACE_SPAN, (FACE_SPAN * 40) / Math.max(1, spaces)), by = span / Math.max(1e-12, hi * 0.02, hi - lo);
        // (Seen straight on, all as far: what little there is between them isn't stretched without end.)
        slice = { space, lo: -900 + depth * DEPTH_STEP - lo * by, by, span };
        // (And a little more, for the drawings that lie over others in one plane.)
        depth += Math.ceil((span * (1 + OVER)) / DEPTH_STEP) + 2;
        return slice;
      };
      const flushFaces = () => {
        if (!faceRun.length) return;
        const mesh = (facePool[facesUsed] ??= newFaces());
        facesUsed++;
        // Each face's corners (its outline's points, the closing one left out) and its triangles: a fan when it
        // has three or four, cut into triangles when it has more (a cap may be concave).
        const corners = faceRun.map((shape) => {
          const sp = shape.subpaths[0]!, n = Math.floor(shape.shading!.length / 4);
          return [sp.start, ...sp.segs.map((g) => g.p)].slice(0, n);
        });
        const tris = faceRun.map((_, i) => {
          const pts = corners[i]!;
          if (pts.length <= 4) { const t: number[] = []; for (let k = 1; k + 1 < pts.length; k++) t.push(0, k, k + 1); return t; }
          return ShapeUtils.triangulateShape(pts.map((p) => new Vector2(p[0], p[1])), []).flat();
        });
        const count = tris.reduce((n, t) => n + t.length, 0);
        let held = mesh.geometry.getAttribute('position') as BufferAttribute | undefined;
        if (!held || held.count < count || held.count > count * 4 + 4096) {
          const room = Math.ceil(count * 1.25) + 64;
          mesh.geometry.dispose();
          const geometry = new Geometry3();
          geometry.setAttribute('position', (held = new BufferAttribute(new Float32Array(room * 3), 3).setUsage(DynamicDrawUsage)));
          geometry.setAttribute('paint', new BufferAttribute(new Float32Array(room * 4), 4).setUsage(DynamicDrawUsage));
          geometry.boundingSphere = NOWHERE;
          mesh.geometry = geometry;
        }
        const paints = mesh.geometry.getAttribute('paint') as BufferAttribute;
        const position = held.array as Float32Array, paint = paints.array as Float32Array;
        let at = 0;
        faceRun.forEach((shape, i) => {
          const pts = corners[i]!, c = shape.shading!, near = shape.depths;
          const slice = faceSlices[i];
          const own = slice ? 0 : -900 + depth++ * DEPTH_STEP;
          const alpha = number(shape.style.opacity, 1) * number(shape.style['fill-opacity'], 1);
          for (const k of tris[i]!) {
            const p = pts[k]!;
            position[at * 3] = p[0]; position[at * 3 + 1] = p[1]; position[at * 3 + 2] = slice ? slice.lo + (near!.at[k] ?? 0) * slice.by : own;
            paint[at * 4] = c[k * 4]!; paint[at * 4 + 1] = c[k * 4 + 1]!; paint[at * 4 + 2] = c[k * 4 + 2]!; paint[at * 4 + 3] = c[k * 4 + 3]! * alpha;
            at++;
          }
        });
        held.needsUpdate = paints.needsUpdate = true;
        mesh.geometry.setDrawRange(0, count);
        mesh.renderOrder = order++;
        mesh.userData.wrap = wrap;
        group.add(mesh);
        batches++;
        faceRun = [];
        faceSlices = [];
      };
      /** The faces that show one liquid, one after another in front of those before: drawn together. */
      let wetRun: Shape[] = [], wetSlices: (Slice | null)[] = [], wet: Liquid | TextureFill | null = null;
      /** A solid's faces painted together, with `colour` at each place of its surface, in their light. */
      const onFaces = (colour: (at: N) => N): MeshBasicMaterial => {
        // (With depth, as the plain faces: where two of one space cross, each pixel shows the nearer one.)
        const node = new MeshBasicNodeMaterial(materialParams({ color: { color: WHITE, opacity: 1 }, func: AlwaysStencilFunc, op: KeepStencilOp, depth: true }) as never);
        const at = varying(attribute('sheet', 'vec3')) as N, light = varying(attribute('light', 'vec3')) as N;
        node.colorNode = colour(at.xy.div(at.z)).mul(light.x).add(light.y);
        node.opacityNode = light.z;
        return node as unknown as MeshBasicMaterial;
      };
      /** The Texture's paint for this one: those of one pattern share their shaders from frame to frame, in order. */
      const ofPattern = (fill: TextureFill) => {
        const key = lookKey(fill);
        let held = patternPool.get(key);
        if (!held) patternPool.set(key, (held = []));
        let built = held.find((b) => b.frame === frame && b.fill === fill) ?? held.find((b) => b.frame !== frame);
        if (!built) {
          const u = textureUniforms();
          held.push((built = { u, fill, material: onFaces((at) => patternColour(fill, u, at)), solids: new Map(), meshes: [], used: 0, frame: 0 }));
          made++;
        }
        if (built.frame !== frame) { built.frame = frame; built.used = 0; built.fill = fill; updateTexture(built.u, fill); }
        return built;
      };
      /** A picture on a solid's surface (`base`: what the faces are painted with). */
      const ofPicture = (base: Shape) => {
        let built = picturePool.find((b) => b.frame === frame && b.base === base) ?? picturePool.find((b) => b.frame !== frame);
        if (!built) { picturePool.push((built = { picture: picturePaint(), base, solids: new Map(), frame: 0 })); made++; }
        if (built.frame !== frame) { built.frame = frame; built.base = base; built.picture.update(base); }
        return built;
      };
      const ofLiquid = (liquid: Liquid) => {
        const { spec } = liquid, start = spec.fill.start;
        const look = `${spec.cols}x${spec.rows}|${spec.wrap}|${start ? lookKey(start) : ''}|${spec.tiles ? JSON.stringify(spec.tiles) : ''}`;
        let built = liquidPool.get(spec.key);
        if (built && built.look !== look) { dropLiquid(built); liquidPool.delete(spec.key); built = undefined; }
        if (!built) {
          const sim = marbleSim(spec.key, spec.cols, spec.rows, noiseNode(tables), start, spec.wrap);
          liquidPool.set(spec.key, (built = { sim, look, material: onFaces((at) => sim.inks!.colour(at)), solids: new Map(), sheet: '', walls: new Geometry3(), meshes: [], used: 0, frame: 0 }));
          made++;
        }
        if (built.frame !== frame) {
          built.frame = frame;
          built.used = 0;
          built.sim.update(spec as never, tables);
          // Its walls: the sheet, open where its sides meet.
          const [x, y, w, h] = spec.box, sheet = spec.box.join();
          if (built.sheet !== sheet) {
            const cell = w / spec.cols, mx = spec.wrap?.[0] ? -cell : 2 * cell, my = spec.wrap?.[1] ? -cell : 2 * cell;
            // (One liquid per copy: each in its own tile, walled in.)
            const rects: [number, number, number, number][] = spec.tiles
              ? Array.from({ length: spec.tiles.count }, (_, k) => { const ox = (k % spec.tiles!.cols) * spec.tiles!.step[0], oy = Math.floor(k / spec.tiles!.cols) * spec.tiles!.step[1]; return [ox, oy, ox + spec.tiles!.size[0], oy + spec.tiles!.size[1]]; })
              : [[x + mx, y + my, x + w - mx, y + h - my]];
            built.walls.dispose();
            built.walls = new Geometry3();
            built.walls.setAttribute('position', new BufferAttribute(new Float32Array(rects.flatMap(([l, t, r, b]) => [l, t, 0, r, t, 0, r, b, 0, l, t, 0, r, b, 0, l, b, 0])), 3));
            built.sheet = sheet;
          }
          built.sim.outline?.(built.walls);
          marbles.push(built.sim);
        }
        return built;
      };
      const flushWet = () => {
        if (!wetRun.length || !wet) return;
        const built = 'spec' in wet ? ofLiquid(wet) : ofPattern(wet);
        let mesh = built.meshes[built.used];
        if (!mesh) {
          mesh = new Mesh(new Geometry3(), built.material);
          mesh.frustumCulled = false;
          mesh.matrixAutoUpdate = false;
          built.meshes.push(mesh);
        }
        built.used++;
        const rings = wetRun.map((shape) => shape.subpaths.map((sp) => [sp.start, ...sp.segs.slice(0, -1).map((g) => g.p)]));
        const tris = rings.map(([outline, ...holes]) => {
          const pts = outline!;
          if (!holes.length && pts.length <= 4) { const t: number[] = []; for (let k = 1; k + 1 < pts.length; k++) t.push(0, k, k + 1); return t; }
          const ring = (list: readonly (readonly [number, number])[]) => list.map((p) => new Vector2(p[0], p[1]));
          return ShapeUtils.triangulateShape(ring(pts), holes.map(ring)).flat();
        });
        const count = tris.reduce((n, t) => n + t.length, 0);
        let held = mesh.geometry.getAttribute('position') as BufferAttribute | undefined;
        if (!held || held.count < count || held.count > count * 4 + 4096) {
          const room = Math.ceil(count * 1.25) + 64;
          mesh.geometry.dispose();
          const geometry = new Geometry3();
          geometry.setAttribute('position', (held = new BufferAttribute(new Float32Array(room * 3), 3).setUsage(DynamicDrawUsage)));
          for (const name of ['sheet', 'light']) geometry.setAttribute(name, new BufferAttribute(new Float32Array(room * 3), 3).setUsage(DynamicDrawUsage));
          geometry.boundingSphere = NOWHERE;
          mesh.geometry = geometry;
        }
        const places = mesh.geometry.getAttribute('sheet') as BufferAttribute, lights = mesh.geometry.getAttribute('light') as BufferAttribute;
        const position = held.array as Float32Array, place = places.array as Float32Array, light = lights.array as Float32Array;
        let n = 0;
        wetRun.forEach((shape, i) => {
          const pts = rings[i]!.flat(), s = shape.surface!, on = wetSlices[i];
          const own = on ? 0 : -900 + depth++ * DEPTH_STEP;
          const alpha = number(shape.style.opacity, 1) * number(shape.style['fill-opacity'], 1);
          for (const k of tris[i]!) {
            const p = pts[k]!, o = n * 3;
            position[o] = p[0]; position[o + 1] = p[1]; position[o + 2] = on ? on.lo + (shape.depths!.at[k] ?? 0) * on.by : own;
            place[o] = s.at![k * 3]!; place[o + 1] = s.at![k * 3 + 1]!; place[o + 2] = s.at![k * 3 + 2]!;
            light[o] = s.corners?.[k * 2] ?? s.shade; light[o + 1] = s.corners?.[k * 2 + 1] ?? s.shine; light[o + 2] = alpha;
            n++;
          }
        });
        held.needsUpdate = places.needsUpdate = lights.needsUpdate = true;
        mesh.geometry.setDrawRange(0, count);
        mesh.renderOrder = order++;
        mesh.userData.wrap = wrap;
        group.add(mesh);
        batches++;
        wetRun = [];
        wetSlices = [];
        wet = null;
      };
      const closeSheet = () => {
        if (!waiting.length) return;
        const sheet = (sheets[used] ??= newSheet());
        used++;
        const n = waiting.length;
        if (sheetDirty || sheet.members.length !== n || waiting.some((w, i) => w.built !== sheet.members[i])) {
          sheetDirty = false;
          // Other shapes than last frame: their triangles one after another, each vertex with its row and part.
          // Written over the buffers there are while they fit (shapes redone every frame: no new buffers on the
          // GPU each time); larger ones, with room to grow, when they don't.
          let held = sheet.mesh.geometry.getAttribute('position') as BufferAttribute | undefined;
          if (!held || held.count < waitingVertices || held.count > waitingVertices * 4 + 4096) {
            const room = Math.ceil(waitingVertices * 1.25);
            sheet.mesh.geometry.dispose();
            const geometry = new Geometry3();
            geometry.setAttribute('position', (held = new BufferAttribute(new Float32Array(room * 3), 3).setUsage(DynamicDrawUsage)));
            geometry.setAttribute('part', new BufferAttribute(new Float32Array(room * 3), 3).setUsage(DynamicDrawUsage));
            geometry.setAttribute('paint', new BufferAttribute(new Float32Array(room * 4), 4).setUsage(DynamicDrawUsage));
            geometry.boundingSphere = NOWHERE;
            sheet.mesh.geometry = geometry;
          }
          const parts = sheet.mesh.geometry.getAttribute('part') as BufferAttribute, paints = sheet.mesh.geometry.getAttribute('paint') as BufferAttribute;
          const position = held.array as Float32Array, part = parts.array as Float32Array, paintOf_ = paints.array as Float32Array;
          let at = 0;
          waiting.forEach(({ built }, row) => {
            const from = built.tint!.position;
            position.set(from, at * 3);
            const count = from.length / 3, inside = built.tint!.fill, ramp = built.tint!.ramp;
            // (Row, part, and how far towards the second colour: a stroke all the way, a gradient's vertex its ramp.)
            for (let i = 0; i < count; i++) { const o = (at + i) * 3, stroke = i < inside ? 0 : 1; part[o] = row; part[o + 1] = stroke; part[o + 2] = ramp ? ramp[i]! : stroke; }
            // (Its own colour per vertex, or none: alpha −1 takes the table's.)
            const own = built.tint!.paint;
            if (own) paintOf_.set(own, at * 4);
            else for (let i = 0; i < count; i++) paintOf_[(at + i) * 4 + 3] = -1;
            at += count;
          });
          held.needsUpdate = parts.needsUpdate = paints.needsUpdate = true;
          sheet.mesh.geometry.setDrawRange(0, waitingVertices);
          sheet.members = waiting.map((w) => w.built);
        }
        if (sheet.rows < n) {
          sheet.rows = 2 ** Math.ceil(Math.log2(n));
          sheet.data = new Float32Array(sheet.rows * 16);
          sheet.table.value.dispose();
          sheet.table.value = tableOf(sheet.rows, sheet.data);
        }
        const data = sheet.data;
        sheet.mesh.userData.depth = depth;
        waiting.forEach(({ built, matrix }, row) => {
          const o = row * 16, e = matrix?.elements;
          data[o] = e ? e[0]! : 1; data[o + 1] = e ? e[1]! : 0; data[o + 2] = e ? e[4]! : 0; data[o + 3] = e ? e[5]! : 1;
          data[o + 4] = e ? e[12]! : 0; data[o + 5] = e ? e[13]! : 0;
          data[o + 6] = -900 + depth * DEPTH_STEP;
          depth += 2;
          data.set(built.tint!.rgba, o + 8);
        });
        sheet.table.value.needsUpdate = true;
        sheet.mesh.renderOrder = order++;
        sheet.mesh.userData.wrap = wrap;
        sheet.mesh.geometry.boundingSphere ??= NOWHERE;
        group.add(sheet.mesh);
        waiting = [];
        waitingVertices = 0;
      };

      /** Draws items: a shape that isn't shared, or a group of shared ones (copies). */
      const draw = (items: Item[]) => {
        const first = items[0]!;
        const shared = first.shared;
        // Several strokes together, overlapping: each copy at its own depth, nearer than the ones before it, and
        // painted only where it is nearer than what is there: it covers earlier copies as in SVG, and never
        // paints a pixel of its own twice (a translucent stroke doesn't darken where it crosses itself).
        // (Picture copies of a run where several drawings overlap: each at the depth of its place in the run, see flush.)
        const depthStroke = shared && ((items.length > 1 && first.freeOrder) || first.z !== undefined);
        const capacity = shared ? 2 ** Math.ceil(Math.log2(items.length)) : 0;
        // Shared: as fine as the largest copy needs, pieces as short as the finest noise needs.
        const detail = shared ? Math.max(...items.map((i) => i.detail)) : first.detail;
        const maxLength = shared ? Math.min(...items.map((i) => i.maxLength)) : first.maxLength;
        const pad = shared ? Math.max(...items.map((i) => i.pad)) : first.pad;
        const signature = shared ? `${first.look}|${detail}|${first.deform ? `${maxLength}|${pad}|${first.deform.params.layers ?? 1}` : ''}` : first.look;
        const options: BuildOptions = { capacity, opaqueStroke: first.opaqueStroke, depthStroke, kept: !!first.key, sheet: first.sheet, deform: first.deform ? { tables, maxLength, pad, layers: first.deform.params.layers ?? 1 } : null, spare, sharedTextures, width: !shared && first.width > 0 ? first.width : undefined };
        let built: Built | undefined;
        if (first.key) {
          const pool = pools.get(first.key) ?? [];
          built = pool.find((b) => b.frame !== frame && b.signature === signature && b.depth === depthStroke && (shared ? b.capacity >= items.length : b.capacity === 0));
          if (built) reused += items.length;
          else {
            const b = build(first.drawing, detail, signature, options);
            if (!b) return;
            pool.push(b);
            pools.set(first.key, pool);
            built = b;
            made++;
          }
        } else {
          const b = build(first.drawing, detail, '', options);
          if (!b) return;
          transient.push(b);
          made++;
          built = b;
        }
        built.frame = frame;
        const paints = shared ? items.map((item) => item.paints) : [first.paints];
        if (shared) {
          if (items.length > 1) batches++;
          // (What waits on a sheet goes before these: it takes its depths first.)
          if (depthStroke) closeSheet();
          const data = built.data!;
          items.forEach((item, i) => writeInstance(data, i, item.inst, item.z !== undefined ? -900 + item.z * DEPTH_STEP : depthStroke ? -900 + (depth++) * DEPTH_STEP : 0, item.width, item.deform ? { d: item.deform, after: item.after, tables } : null, paints[i]!.fill?.color ?? null, paints[i]!.stroke?.color ?? null, item.alpha ?? 1));
          markInstances(data);
          // One opacity for all of them (items are grouped by it).
          // (Or each its own, in its data: see Item `alpha`.)
          if (built.fill) built.fill.material.opacity = first.alpha !== undefined ? 1 : paints[0]!.fill?.opacity ?? 1;
          // Their picture, laid on their shared drawing (see pictureOnSource).
          if (built.fillImage) built.fillImage.update(first.drawing, number(first.shape.style.opacity, 1) * number(first.shape.style['fill-opacity'], 1));
          if (built.stroke) built.stroke.material.opacity = paints[0]!.stroke?.opacity ?? 1;
          for (const mesh of built.meshes) (mesh.geometry as InstancedBufferGeometry).instanceCount = items.length;
        } else {
          const p = paints[0]!;
          const shape = first.shape, own = number(shape.style.opacity, 1);
          const fillGradient = built.fillGradient && gradientOf(shape, shape.style.fill);
          const strokeGradient = built.strokeGradient && gradientOf(shape, shape.style.stroke);
          if (built.tint) {
            // Its colours, written when they change.
            const f = p.fill, k = p.stroke;
            // (A gradient on a vertex ramp: its two stops, the second where a stroke's colour goes.)
            const g = built.tint.ramp ? gradientOf(shape, shape.style.fill) : null;
            const stop = (i: number) => { const c = parseColor(g!.stops[i]!.color) ?? [0, 0, 0, 1]; return [c[0] / 255, c[1] / 255, c[2] / 255, c[3] * (g!.stops[i]!.opacity ?? 1) * own * number(shape.style['fill-opacity'], 1)]; };
            const key = g ? `ramp|${g.stops[0]!.color}|${g.stops[1]!.color}|${own}|${shape.style['fill-opacity'] ?? ''}` : `${f ? `${f.color.r},${f.color.g},${f.color.b},${f.opacity}` : ''}|${k ? `${k.color.r},${k.color.g},${k.color.b},${k.opacity}` : ''}`;
            if (key !== built.tint.last) {
              built.tint.last = key;
              built.tint.rgba.set(g ? [...stop(0), ...stop(1)] : [f?.color.r ?? 0, f?.color.g ?? 0, f?.color.b ?? 0, f?.opacity ?? 0, k?.color.r ?? 0, k?.color.g ?? 0, k?.color.b ?? 0, k?.opacity ?? 0]);
            }
            // Each vertex its corner's colour (a smooth face): written when they change.
            const tint = built.tint;
            if (tint.paint && tint.corner) {
              const c = shadedFace(shape) ? shape.shading! : null;
              const alpha = own * number(shape.style['fill-opacity'], 1);
              const painted = c ? `${c.join(',')}|${alpha}` : '';
              if (painted !== tint.painted) {
                tint.painted = painted;
                for (let i = 0; i < tint.corner.length; i++) {
                  const o = tint.corner[i]! * 4;
                  if (c) { tint.paint[i * 4] = c[o]!; tint.paint[i * 4 + 1] = c[o + 1]!; tint.paint[i * 4 + 2] = c[o + 2]!; tint.paint[i * 4 + 3] = c[o + 3]! * alpha; }
                  else tint.paint[i * 4 + 3] = -1;
                }
                sheetDirty = true;
                tint.drawn = '';
              }
            }
            if (!first.sheet && !built.meshes.length) {
              const geometry = new Geometry3();
              geometry.setAttribute('position', new BufferAttribute(built.tint.position, 3));
              const mesh: PassMesh = new Mesh(geometry, tinted());
              mesh.frustumCulled = false;
              mesh.matrixAutoUpdate = false;
              built.meshes.push(mesh);
            }
            if (!first.sheet && built.tint.drawn !== key) {
              built.tint.drawn = key;
              const geometry = built.meshes[0]!.geometry;
              if (!built.tint.colours) geometry.setAttribute('tint', (built.tint.colours = new BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 4), 4)));
              const a = built.tint.colours.array as Float32Array, split = built.tint.fill * 4, rgba = built.tint.rgba, ramp = built.tint.ramp, paint = built.tint.paint;
              for (let i = 0; i < a.length; i += 4) {
                if (paint && paint[i + 3]! >= 0) { a[i] = paint[i]!; a[i + 1] = paint[i + 1]!; a[i + 2] = paint[i + 2]!; a[i + 3] = paint[i + 3]!; continue; }
                const t = ramp ? ramp[i / 4]! : i < split ? 0 : 1;
                for (let c = 0; c < 4; c++) a[i + c] = rgba[c]! + (rgba[4 + c]! - rgba[c]!) * t;
              }
              built.tint.colours.needsUpdate = true;
            }
          } else if (built.fillImage) {
            built.fillImage.update(shape, own * (shape.image ? 1 : number(shape.style['fill-opacity'], 1)));
            // (A solid's face sharing its Texture's material: its own frame and light, read when it is drawn.)
            if (shape.surface && shape.texture) for (const mesh of built.meshes) mesh.userData.face = faceValues(shape);
          }
          else if (fillGradient) built.fillGradient!.update(shape, fillGradient, own * number(shape.style['fill-opacity'], 1));
          else if (built.fill && p.fill) { built.fill.material.color.copy(p.fill.color); built.fill.material.opacity = p.fill.opacity; }
          if (strokeGradient) built.strokeGradient!.update(shape, strokeGradient, own * number(shape.style['stroke-opacity'], 1));
          else if (built.stroke && p.stroke) { built.stroke.material.color.copy(p.stroke.color); built.stroke.material.opacity = p.stroke.opacity; }
        }
        // A single shape in one mesh, flat (no perspective): on the sheet, with the others.
        if (built.tint && first.sheet) {
          // (A sheet's table is a texture, a row a shape: past the rows a texture may have, another sheet.)
          if (waiting.length >= MAX_SHEET_ROWS) closeSheet();
          waiting.push({ built, matrix: first.matrix });
          waitingVertices += built.tint.position.length / 3;
          return;
        }
        closeSheet();
        const own = shared ? first.mesh : first.matrix;
        for (const mesh of built.meshes) {
          mesh.renderOrder = order++;
          if (own) mesh.matrix.copy(own);
          else mesh.matrix.identity();
          mesh.matrixWorldNeedsUpdate = true;
          mesh.userData.wrap = wrap;
          mesh.geometry.boundingSphere ??= NOWHERE;
          group.add(mesh);
        }
      };

      /** Draws an Each's copies (see each.ts): `shape` stands for them all. */
      const drawBatch = (shape: Shape, batch: EachBatch, stands: Slice | null = null) => {
        const { binding } = batch;
        const { layout, program } = binding;
        const warps = batch.warps ?? [], warpKinds = warps.map((warp) => warp.type);
        const pre = batch.pre ?? [], preKinds = pre.map((warp) => warp.type);
        const tints = batch.tints ?? [], tintTargets = tints.map((tint) => tint.target);
        const fields = batch.fields ?? [], fieldTargets = fields.map((field) => field.target + (field.settled ? '+' : ''));
        const paints = colours(shape);
        const filled = layout.fill && !!paints.fill, stroked = layout.stroke && !!paints.stroke;
        if ((!filled && !stroked) || !(number(shape.style.opacity, 1) > 0)) return;
        // Where the copies go as a whole: what the shape says it was moved by, or what its outline shows.
        const local = shape.local;
        let base: Matrix4 | null = local && eachBatchOf(local.shape) ? localMatrix(local) : null;
        if (local && base) {
          const a = local.shape.subpaths[0]?.start, b = shape.subpaths[0]?.start;
          const [x, y] = a ? project(base, a[0], a[1]) : [NaN, NaN];
          if (!a || !b || !(Math.abs(x - b[0]) + Math.abs(y - b[1]) < 0.5 + 1e-4 * (Math.abs(b[0]) + Math.abs(b[1])))) base = null;
        }
        if (!base) {
          const m = moved(layout.outline, shape.subpaths);
          if (!m) return;
          base = affine4(m);
        }
        const { scale: baseScale, perspective } = scaleOf(base);
        if (batch.ropes) {
          // A Rope's chains (ropes.ts): simulated on the GPU, each drawn as a ribbon along its nodes.
          const spec = batch.ropes, flat = !perspective;
          // (Room for more than there are: a count that changes every frame doesn't build them again each time.)
          const room = 2 ** Math.ceil(Math.log2(Math.max(1, spec.count)));
          if (!paints.stroke) return;
          const look = `${room}|${spec.nodes}|${flat}`;
          let built = ropePool.get(spec.key);
          if (built && built.look !== look) { dropRopes(built); built = undefined; }
          if (!built) {
            const sim = createRopes(spec.key, room, spec.nodes, tables), uniforms = ropeUniforms(), nodes = ropeNodes(sim, uniforms);
            const node = new MeshBasicNodeMaterial(materialParams({ color: { color: WHITE, opacity: 1 }, func: AlwaysStencilFunc, op: KeepStencilOp, depth: flat }) as never);
            node.positionNode = nodes.position;
            node.colorNode = nodes.color;
            node.opacityNode = nodes.opacity;
            const mesh: PassMesh = new Mesh(ropeGeometry(spec.nodes), node as unknown as MeshBasicMaterial);
            mesh.frustumCulled = false;
            mesh.matrixAutoUpdate = false;
            ropePool.set(spec.key, (built = { ropes: sim, mesh, uniforms, look, frame: 0 }));
            made++;
          }
          if (built.frame === frame) return;
          built.frame = frame;
          updateRopes(built.ropes, spec, tables);
          ropes.push(built.ropes);
          // (What waits on a sheet goes before these: it takes its depths first.)
          closeSheet();
          built.uniforms.depth.value = flat ? -900 + depth * DEPTH_STEP : 0;
          depth += spec.count + 1;
          built.uniforms.width.value = number(shape.style['stroke-width'], 1);
          built.uniforms.scale.value = scale * baseScale;
          // Its dashes and caps, as the style says them.
          const pattern = (shape.style['stroke-dasharray'] ?? '').split(/[\s,]+/).map(Number).filter((v) => Number.isFinite(v));
          built.uniforms.dash.value = pattern[0] ?? 0;
          built.uniforms.gap.value = pattern.length ? pattern[1] ?? pattern[0]! : 0;
          built.uniforms.offset.value = number(shape.style['stroke-dashoffset'], 0);
          built.uniforms.round.value = shape.style['stroke-linecap'] === 'round' ? 1 : 0;
          built.uniforms.opacity.value = paints.stroke.opacity;
          (built.mesh.geometry as InstancedBufferGeometry).instanceCount = spec.count;
          built.mesh.renderOrder = order++;
          built.mesh.matrix.copy(base);
          built.mesh.matrixWorldNeedsUpdate = true;
          built.mesh.userData.wrap = wrap;
          built.mesh.geometry.boundingSphere ??= NOWHERE;
          group.add(built.mesh);
          // Ends after it: a dot where each rope's ends are now, in front of the ropes.
          const tips = spec.tips, tipLook = tips ? `${tips.start}|${tips.end}` : '';
          if (built.tips && built.tips.look !== tipLook) { built.tips.mesh.geometry.dispose(); built.tips.mesh.material.dispose(); built.tips = undefined; }
          if (tips) {
            if (!built.tips) {
              const uniforms = tipUniforms(), nodes = tipNodes(built.ropes, uniforms);
              const node = new MeshBasicNodeMaterial(materialParams({ color: { color: WHITE, opacity: 1 }, func: AlwaysStencilFunc, op: KeepStencilOp, depth: flat }) as never);
              node.positionNode = nodes.position;
              node.colorNode = nodes.color;
              node.opacityNode = nodes.opacity;
              const mesh: PassMesh = new Mesh(tipGeometry(tips.start, tips.end), node as unknown as MeshBasicMaterial);
              mesh.frustumCulled = false;
              mesh.matrixAutoUpdate = false;
              mesh.geometry.boundingSphere = NOWHERE;
              built.tips = { mesh, uniforms, look: tipLook };
            }
            const t = built.tips;
            t.uniforms.depth.value = flat ? -900 + depth * DEPTH_STEP : 0;
            depth += spec.count + 1;
            t.uniforms.size.value = tips.size;
            t.uniforms.scale.value = scale * baseScale;
            t.uniforms.own.value = tips.color ? 1 : 0;
            if (tips.color) (t.uniforms.color.value as { set(x: number, y: number, z: number): void }).set(tips.color[0], tips.color[1], tips.color[2]);
            t.uniforms.opacity.value = tips.color ? tips.opacity * number(shape.style.opacity, 1) : paints.stroke.opacity;
            (t.mesh.geometry as InstancedBufferGeometry).instanceCount = spec.count;
            t.mesh.renderOrder = order++;
            t.mesh.matrix.copy(base);
            t.mesh.matrixWorldNeedsUpdate = true;
            t.mesh.userData.wrap = wrap;
            group.add(t.mesh);
          }
          batches++;
          return;
        }
        // How fine to build, and how short the pieces Noise bends: from a few copies, as the shader places them.
        let largest = 0, maxLength = Infinity;
        // (A copy Shape stretches is as large as its longer side.)
        const sizeOf = (copy: ReturnType<typeof copyOf>) => scale2D(multiply(copy.after as Mat2D, copy.before as Mat2D)) * Math.max(copy.stretch[0], copy.stretch[1]);
        const samples = Math.min(SAMPLES, layout.count);
        for (let k = 0; k < samples; k++) {
          const copy = copyOf(batch, samples > 1 ? Math.round((k * (layout.count - 1)) / (samples - 1)) : 0, true);
          const stretched = Math.max(copy.stretch[0], copy.stretch[1]);
          largest = Math.max(largest, sizeOf(copy));
          if (copy.noise) {
            const size = Math.max(copy.noise.bounds.width, copy.noise.bounds.height);
            if (size > 0) maxLength = Math.min(maxLength, bucket(Math.max(size / 1024, size / (Math.max(0.1, copy.noise.scale) * 2 ** (copy.noise.layers - 1) * tuning.wavePieces)) / ((scale2D(copy.before) || 1) * stretched)));
          }
        }
        // The largest copy, a stretch of copies more each frame (see SWEEP).
        if (layout.count > samples) {
          const stretches = Math.ceil(layout.count / SWEEP);
          // (A plain Clone's layout has no boxes: its copies' placements instead.)
          const b0 = layout.boxes[0], b1 = layout.boxes[layout.count - 1], last = (layout.count - 1) * 6;
          const ends = b0 && b1 ? [b0.x, b0.y, b0.width, b0.height, b1.x, b1.y] : layout.placed ? [...layout.placed.subarray(0, 6), layout.placed[last + 4], layout.placed[last + 5]] : [sourceId(layout.matrices)];
          const id = `${layout.count}|${ends.join('|')}`;
          let sweep = sweeps.get(id);
          if (!sweep) {
            if (sweeps.size > 64) sweeps.clear();
            sweeps.set(id, (sweep = { largest: new Float64Array(stretches), next: 0 }));
          }
          const k = sweep.next, end = Math.min(layout.count, (k + 1) * SWEEP);
          let most = 0;
          for (let i = k * SWEEP; i < end; i++) most = Math.max(most, sizeOf(copyOf(batch, i, true)));
          sweep.largest[k] = most;
          sweep.next = (k + 1) % stretches;
          for (const size of sweep.largest) largest = Math.max(largest, size);
        }
        // A warp bends straight pieces too: none longer than a small part of what it bends across.
        for (const warp of warps) if (Number.isFinite(warp.size)) maxLength = Math.min(maxLength, bucket(warp.size / 24 / (largest || 1)));
        // (The drawing's own warps bend it in its own units.)
        for (const warp of pre) if (Number.isFinite(warp.size)) maxLength = Math.min(maxLength, bucket(warp.size / 24));
        const detail = bucket(scale * baseScale * (largest || 1));
        // …but no shorter than a few pixels on the screen: finer than that is not seen, and every vertex is bent.
        if (Number.isFinite(maxLength)) maxLength = Math.max(maxLength, bucket(BENT_PIECE / detail));
        const style = shape.style, width = number(style['stroke-width'], 1);
        // Overlapping strokes together: each copy at its own depth (see `draw`); a tilted drawing has no depth to use.
        const flat = !perspective;
        // Screen on copies drawn together: the GPU's own blending, each copy adding its light to what is there
        // (the copies of its own object included, unlike SVG, which blends the object as a whole): no picture of
        // the object nor of what is behind it, which a pass per object would need.
        const lit = style['mix-blend-mode'] === 'screen';
        // What its shader depends on, and with the outline, what its mesh does.
        const settle = batch.flock ? batch.settle ?? null : null;
        const rigid = !!batch.rigid && warps.length > 0;
        const tex = filled ? shape.texture ?? null : null;
        const pic = filled && !tex ? shape.imageFill ?? null : null;
        const rel = (tex || pic) ? shape.relief ?? null : null;
        // A gradient fill (a drawing of its own: see plainBatch), painted per pixel.
        const grad = filled && !tex && !pic ? gradientOf(layout.drawing, style.fill) : null;
        const look = [filled, stroked, flat, warpKinds.join(), preKinds.join(), tintTargets.join(), lit, fieldTargets.join(), settle ? (settle.turn ? 2 : 1) : 0, rigid, tex ? `${lookKey(tex)}:${tex.mapping}:${tex.copyStep ? 'step' : ''}` : '', pic ? `image:${pic.mapping ?? 'local'}` : '', reliefKind(rel), !!grad, shape.tone ? 'tone' : ''].join('|');
        const signature = [sourceId(layout.drawing.subpaths), style['fill-rule'], style['stroke-linejoin'], style['stroke-linecap'], style['stroke-miterlimit'], detail, maxLength, look].join('|');
        const pool = batchPools.get(program) ?? [];
        const swarm = batch.flock ?? null;
        // (Drawn again, in a map of blur or on the other side of a flat drawing: the same copies, where the frame's own
        // painter has them.)
        const borrows = !!swarm && (!!shape.tone || !!shape.space?.again), lent = borrows ? crew.flocks.get(swarm!.key) ?? null : null;
        if (borrows && !lent) return;
        const fits = (b: BatchBuilt) => b.frame !== frame && (lent ? b.flock === lent : swarm ? b.flock?.key === swarm.key && b.flock.count === swarm.count && b.flock.deep === (swarm.depth ?? 0) > 0 && fluidFits(b.flock.fluid, swarm.flow ?? null) : !b.flock && b.capacity >= layout.count);
        let built = pool.find((b) => b.signature === signature && fits(b));
        if (built) reused += layout.count;
        // The same object with another outline (it is being edited, or is seen at another size): its shader stays,
        // which is what takes long to make, and only its mesh is made again.
        else if ((built = pool.find((b) => b.look === look && b.owner === shape.node && fits(b)))) {
          const strip = copyGeometry({ ...layout.drawing, style }, detail, maxLength, { fill: filled, stroke: stroked, fine: warpKinds.includes('lift') });
          if (!strip) return;
          const copies = new InstancedBufferGeometry();
          copies.index = strip.index;
          for (const [name, a] of Object.entries(strip.attributes)) copies.setAttribute(name, a);
          strip.dispose();
          built.mesh.geometry.dispose();
          built.mesh.geometry = copies;
          built.signature = signature;
          made++;
        } else {
          const capacity = 2 ** Math.ceil(Math.log2(layout.count));
          const buffer = new InstancedInterleavedBuffer(new Float32Array(capacity * program.stride), program.stride);
          buffer.setUsage(DynamicDrawUsage);
          const uniforms = batchUniforms(program, warpKinds, tintTargets, fieldTargets, !!tex, !!pic, reliefKind(rel), preKinds, !!grad);
          const drawing: Shape = { ...layout.drawing, style };
          const strip = copyGeometry(drawing, detail, maxLength, { fill: filled, stroke: stroked, fine: warpKinds.includes('lift') });
          if (!strip) return;
          const flock = lent ?? (swarm ? createFlock(swarm.key, swarm.count, tables, swarm.flow ? [swarm.flow.cols, swarm.flow.rows, swarm.flow.layers] : null, (swarm.depth ?? 0) > 0) : null);
          const settling = flock && settle ? new InstancedBufferAttribute(new Float32Array(swarm!.count * 4), 4) : null;
          settling?.setUsage(DynamicDrawUsage);
          const nodes = batchNodes(program, buffer, uniforms, tables, warpKinds, tintTargets, flock ? { ...flock, unsorted: lit, toned: !!shape.tone, ...(settling ? { settle: instancedDynamicBufferAttribute(settling as never, 'vec4'), turn: settle!.turn } : {}) } : null, fieldTargets, rigid, tex ? { pattern: tex.pattern, formula: tex.formula, mapping: tex.mapping, stepped: !!tex.copyStep } : null, pic ? pic.mapping ?? 'local' : null, preKinds, !!grad, patchTables);
          const node = new MeshBasicNodeMaterial(materialParams({ color: { color: WHITE, opacity: 1 }, func: AlwaysStencilFunc, op: KeepStencilOp, depth: flat }) as never);
          node.positionNode = nodes.position;
          node.colorNode = nodes.color as never;
          node.opacityNode = nodes.opacity as never;
          if (lit) {
            // Screen: what is there plus the copy's light where there is none yet: S + D · (1 − S), S times its opacity.
            node.colorNode = (nodes.color as never as { mul(n: unknown): unknown }).mul(nodes.opacity) as never;
            node.blending = CustomBlending;
            node.blendSrc = OneMinusDstColorFactor;
            node.blendDst = OneFactor;
            node.blendSrcAlpha = OneFactor;
            node.blendDstAlpha = OneMinusSrcAlphaFactor;
          }
          const copies = new InstancedBufferGeometry();
          copies.index = strip.index;
          for (const [name, a] of Object.entries(strip.attributes)) copies.setAttribute(name, a);
          strip.dispose();
          const mesh: PassMesh = new Mesh(copies, node as unknown as MeshBasicMaterial);
          mesh.frustumCulled = false;
          mesh.matrixAutoUpdate = false;
          mesh.userData.batch = buffer;
          mesh.userData.uniforms = uniforms;
          built = { signature, look, owner: shape.node, mesh, buffer, capacity, uniforms, binding: null, version: 0, seedsVersion: 0, flock, settle: settling, frame: 0 };
          pool.push(built);
          batchPools.set(program, pool);
          made++;
        }
        built.frame = frame;
        // The copies' floats, when they changed; Noise's seeds become rows of the tables here.
        if (built.binding !== binding || built.version !== binding.version || built.seedsVersion !== binding.seedsVersion) {
          const a = built.buffer.array as Float32Array;
          a.set(binding.data);
          const seeds = binding.seeds;
          if (seeds) for (let i = 0; i < layout.count; i++) {
            const o = i * program.stride + COPY.rows;
            a[o] = tables.row(seeds[i]!);
            a[o + 1] = tables.row(seeds[i]! + 7919);
          }
          built.buffer.needsUpdate = true;
          built.binding = binding;
          built.version = binding.version;
          built.seedsVersion = binding.seedsVersion;
        }
        if (built.flock && swarm && !lent) { updateFlock(built.flock, swarm, tables);
          if (swarm.fall?.from !== undefined) {
            const { fall, fresh } = fallOf(swarm.fall, frame);
            if (fresh) falls.push(fall);
            castOf(fall, built.flock.state, swarm.fall.from, swarm.count);
          } else flocks.push(built.flock);
          crew.flocks.set(swarm.key, built.flock); }
        if (built.settle && settle && built.settleVersion !== settle.version) { (built.settle.array as Float32Array).set(settle.to); built.settle.needsUpdate = true; built.settleVersion = settle.version; }
        const { uniforms, mesh } = built;
        uniforms.frame.forEach((u, i) => { u.value = batch.frame[i]; });
        // (A Field › Noise's two patterns: their rows in place of its seed.)
        for (const [seed, step] of program.patches) {
          const first = batch.frame[seed]! * 7919 + batch.frame[step]!;
          uniforms.frame[seed]!.value = patchTables.row(first);
          uniforms.frame[step]!.value = patchTables.row(first + 1);
        }
        uniforms.stretch.forEach((u, i) => { u.value = binding.stretch[i]; });
        uniforms.tints.forEach((us, i) => us.forEach((u: { value: number }, j: number) => { u.value = tints[i]!.values[j]!; }));
        uniforms.warps.forEach((us, i) => us.forEach((u: { value: number }, j: number) => { u.value = warps[i]!.values[j] ?? 0; }));
        // (A Noise's seed: the rows of the tables its two noises are in.)
        warps.forEach((warp, i) => { if (warp.type === 'noise') { uniforms.warps[i]![5]!.value = tables.row(warp.values[5]!); uniforms.warps[i]![6]!.value = tables.row(warp.values[5]! + 7919); } else if (warp.type === 'lift') uniforms.warps[i]![5]!.value = tables.row(warp.values[5]!);
          else if (warp.type === 'attractfield') { if (warp.grid && uniforms.attractMap) uniforms.attractMap.value = gridTexture(warp.grid); }
          else if (warp.type === 'liftmap') {
            // (The object a Lift reads, as the view painted it this frame: until then, the noise alone.)
            const got = warp.map ? heightMapOf(warp.map) : null, us = uniforms.warps[i]!;
            if (got && uniforms.liftMap) { uniforms.liftMap.value = got.texture; us[4]!.value = got.part[0]; us[5]!.value = got.part[1]; }
            us[6]!.value = got && uniforms.liftMap ? 1 : 0;
          } });
        uniforms.pre.forEach((us, i) => us.forEach((u: { value: number }, j: number) => { u.value = pre[i]!.values[j] ?? 0; }));
        if (tex && uniforms.texture) updateTexture(uniforms.texture, tex, undefined, { subpaths: layout.drawing.subpaths, toLocal: IDENTITY, local: true });
        if (grad && uniforms.gradient) updateGradient(uniforms.gradient, grad, gradientBox(layout.drawing));
        let pictureAt: Mat | null = null;
        if (pic && uniforms.picture) {
          // The picture in the copies' drawing (Local) or the document (World): the shape's own frame is not the copies'.
          const u = uniforms.picture, got = pictureOf(pic.href);
          const place = got && got.width ? imageFillMatrix({ ...shape, patternTransform: undefined }, got.width, got.height) : null;
          pictureAt = place;
          const back = place ? invert(place) : null;
          if (got && back) { u.across.value.set(back[0], back[2], back[4]); u.down.value.set(back[1], back[3], back[5]); u.map.value = got.texture; u.texels.value.set(got.width, got.height); }
          u.shown.value = got && back ? 1 : 0;
          u.tiling.value = tilingOf(shape);
          const bg = parseColor(pic.background);
          u.under.value.set(bg ? bg[0] / 255 : 0, bg ? bg[1] / 255 : 0, bg ? bg[2] / 255 : 0, bg ? bg[3] : 0);
          setAdjust(u.adjust, pic.adjust);
        }
        // (A picture that stays in the document is not laid on the copies' drawing: the height map covers that one.)
        if (rel && uniforms.relief) updateRelief(uniforms.relief, rel, { subpaths: layout.drawing.subpaths, toLocal: IDENTITY, local: true, ...(pic && pic.mapping !== 'world' ? { picture: pictureAt, tiling: tilingOf(shape) } : {}) });
        if (rigid || warpKinds.includes('whole')) {
          // Each copy's pivot: its drawing's centre; its turn measured a short step away (the engine's mapDeformer).
          const b = rigidPivot(layout.drawing);
          (uniforms.rigid as unknown as { value: { set(x: number, y: number, z: number): void } }).value.set(b[0], b[1], b[2]);
        }
        uniforms.fields.forEach((u, i) => {
          const { radius, points } = fields[i]!;
          u.radius.value = radius;
          u.count.value = points.length / 5;
          for (let k = 0; k * 5 < points.length; k++) { u.at[k].value.set(points[k * 5]!, points[k * 5 + 1]!); u.rgb[k].value.set(points[k * 5 + 2]!, points[k * 5 + 3]!, points[k * 5 + 4]!); }
        });
        // A copy with fill and stroke takes two steps of depth: its stroke over its fill.
        const layers = filled && stroked ? 2 : 1;
        const weave = batch.weave;
        // (What waits on a sheet goes before these: it takes its depths first.)
        closeSheet();
        // (Woven batches share their steps of depth: taken by the first of them that is drawn.)
        let from = depth;
        // A Lift's copies each take many steps, to sort their own sheet's points by how near they come (batch.ts).
        const span = !weave && warpKinds.includes('lift') ? Math.max(1, Math.min(512, Math.floor(200000 / (layout.count * layers)))) : 1;
        if (!weave) depth += layout.count * layers * span + 1;
        else if (woven.has(weave.group)) from = woven.get(weave.group)!;
        else { woven.set(weave.group, from); depth += layout.count * weave.stride + 1; }
        uniforms.depth.value = flat ? -900 + (from + (weave?.offset ?? 0)) * DEPTH_STEP : 0;
        mesh.userData.depth = from;
        uniforms.layers.value = layers;
        if (stands && built.flock) {
          const { rows, centre, distance, slice: at, tone, between } = uniforms.space, own = built.flock.uniforms, sp = shape.space;
          if (sp) {
            // The drawing's place in the document first (its depth grows with it), then the camera.
            standCamera(rows, sp.view, base.elements, baseScale);
            centre.value.set(sp.centre[0], sp.centre[1]);
            distance.value = sp.distance;
          } else {
            const mid = own.mid.value as { x: number; y: number };
            rows[0].value.set(1, 0, 0, -mid.x); rows[1].value.set(0, 1, 0, -mid.y); rows[2].value.set(0, 0, 1, 0);
            centre.value.set(mid.x, mid.y);
            distance.value = own.distance.value;
          }
          const [least, most] = sp?.between ?? [-Infinity, Infinity], grown = sp ? baseScale : 1;
          between.value.set(Math.max(-1e9, least / grown), Math.min(1e9, most / grown));
          at.value.set(stands.lo, stands.by);
          if (shape.tone) tone.value.set(shape.tone[0], shape.tone[1]);
        }
        uniforms.stride.value = weave?.stride || layers * span;
        uniforms.width.value = width;
        uniforms.scale.value = shape.space ? 1 : baseScale;
        // (A gradient's own opacity is the shader's: not its first stop's.)
        uniforms.fillOpacity.value = grad ? number(style.opacity, 1) * number(style['fill-opacity'], 1) : paints.fill?.opacity ?? 0;
        uniforms.strokeOpacity.value = paints.stroke?.opacity ?? 0;
        (mesh.geometry as InstancedBufferGeometry).instanceCount = layout.count;
        mesh.renderOrder = order++;
        // (In a 3D space the shader takes them all the way to the page.)
        if (shape.space) mesh.matrix.identity(); else mesh.matrix.copy(base);
        mesh.matrixWorldNeedsUpdate = true;
        mesh.userData.wrap = wrap;
        mesh.geometry.boundingSphere ??= NOWHERE;
        group.add(mesh);
        batches++;
      };

      /** A liquid's paint, its drawing bent by `kinds` (the deformers after it, their numbers in `us`). */
      const marbleMaterial = (sim: GridSim, kinds: readonly string[], us: Uniform[][], light?: ReliefUniforms): MeshBasicMaterial => {
        const node = new MeshBasicNodeMaterial(materialParams({ color: { color: WHITE, opacity: 1 }, func: AlwaysStencilFunc, op: KeepStencilOp, depth: false }) as never);
        node.colorNode = (light && sim.inks ? reliefOver(light, sim.inks) : sim.paint) as never;
        if (kinds.length) node.positionNode = Fn(() => { const [x, y] = warpedAll(kinds, us as never, positionGeometry.x, positionGeometry.y, tables); return vec3(x as never, y as never, 0); })() as never;
        return node as unknown as MeshBasicMaterial;
      };

      /** Paints a Marble left to the GPU (marble.ts): `shape` stands for its drawing, filled with the liquid's inks. */
      const drawMarble = (shape: Shape, batch: MarbleBatch | SandBatch) => {
        const { spec, drawing } = batch;
        if (!(number(shape.style.opacity, 1) > 0)) return;
        const m = moved(batch.outline, shape.subpaths);
        if (!m) return;
        const base = affine4(m);
        const { scale: baseScale } = scaleOf(base);
        const start = batch.kind === 'marble' ? batch.spec.fill.start : undefined;
        const look = `${batch.kind}|${spec.cols}x${spec.rows}|${start ? lookKey(start) : ''}`;
        // Deformers after a Marble bend it as it is painted: cut in pieces short enough to follow them.
        const warps = batch.kind === 'marble' ? batch.warps ?? [] : [], kinds = warps.map((warp) => warp.type);
        const light = batch.kind === 'marble' ? shape.relief : undefined, bent = `${kinds.join()}|${reliefKind(light)}`;
        const maxLength = warps.reduce((least, warp) => (Number.isFinite(warp.size) ? Math.min(least, bucket(warp.size / 24)) : least), Infinity);
        let built = marblePool.get(spec.key);
        // It is one drawing, cut in many pieces: made again as a camera comes near or goes away it would stall at every
        // step, so it keeps the finest it has been, and when it needs more it goes well ahead.
        const wanted = bucket(scale * baseScale), drawn = [sourceId(drawing.subpaths), drawing.style['fill-rule'], maxLength].join('|');
        const had = built?.signature.startsWith(`${drawn}|`) ? Number(built.signature.slice(drawn.length + 1)) : 0;
        const detail = had >= wanted ? had : had ? wanted * 4 : wanted;
        const signature = `${drawn}|${detail}`;
        if (built && built.look !== look) { dropMarble(built); marblePool.delete(spec.key); built = undefined; }
        if (!built || built.signature !== signature) {
          const geometry = copyGeometry(batch.kind === 'marble' ? { ...drawing, marble: batch.spec.fill } : drawing, detail, maxLength, { fill: true, stroke: false });
          if (!geometry) return;
          if (built) {
            refill(built.mesh, geometry);
            built.signature = signature;
          } else {
            const marble = batch.kind === 'sand' ? createSand(spec.key, spec.cols, spec.rows) : marbleSim(spec.key, spec.cols, spec.rows, noiseNode(tables), start);
            const mesh: PassMesh = new Mesh(geometry, marbleMaterial(marble, [], []));
            mesh.frustumCulled = false;
            mesh.matrixAutoUpdate = false;
            marblePool.set(spec.key, (built = { marble, mesh, look, signature, frame: 0, bent: '|', warps: [] }));
          }
          made++;
        }
        // (Other deformers, or a Relief: another material, the liquid runs on.)
        if (built.bent !== bent) {
          built.mesh.material.dispose();
          built.warps = warps.map(() => Array.from({ length: 8 }, () => uniform(0) as unknown as Uniform));
          built.relief = light ? reliefUniforms(reliefKind(light)) : undefined;
          built.mesh.material = marbleMaterial(built.marble, kinds, built.warps, built.relief);
          built.bent = bent;
        }
        if (built.frame === frame) return;
        built.frame = frame;
        built.warps.forEach((us, i) => {
          const { type, values } = warps[i]!;
          us.forEach((u, j) => { u.value = values[j] ?? 0; });
          if (type === 'noise') { us[5]!.value = tables.row(values[5]!); us[6]!.value = tables.row(values[5]! + 7919); } else if (type === 'lift') us[5]!.value = tables.row(values[5]!);
        });
        if (light && built.relief) updateRelief(built.relief, light, { subpaths: drawing.subpaths, toLocal: IDENTITY });
        built.marble.update(spec as never, tables);
        built.marble.outline?.(built.mesh.geometry);
        marbles.push(built.marble);
        let { mesh } = built;
        const blast = batch.kind === 'sand' ? batch.blast : undefined, sim = built.marble;
        if (blast && sim.thrown) {
          // An Explosion after a Sand: its grains one by one, in flight.
          if (!built.thrown) {
            const square = new InstancedBufferGeometry();
            square.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
            square.setIndex([0, 1, 2, 0, 2, 3]);
            square.instanceCount = sim.thrown.count;
            const node = new MeshBasicNodeMaterial(materialParams({ color: { color: WHITE, opacity: 1 }, func: AlwaysStencilFunc, op: KeepStencilOp, depth: false }) as never);
            node.positionNode = sim.thrown.position;
            node.colorNode = sim.thrown.color;
            built.thrown = new Mesh(square, node as unknown as MeshBasicMaterial) as PassMesh;
            built.thrown.frustumCulled = false;
            built.thrown.matrixAutoUpdate = false;
          }
          sim.blast!(blast);
          mesh = built.thrown;
        }
        closeSheet();
        mesh.renderOrder = order++;
        mesh.matrix.copy(base);
        mesh.matrixWorldNeedsUpdate = true;
        mesh.userData.wrap = wrap;
        mesh.geometry.boundingSphere ??= NOWHERE;
        group.add(mesh);
        batches++;
      };

      /** Draws a solid left whole to the GPU (solids.ts): a mesh for each stretch of its faces in one paint. */
      const solidsSeen = new Map<string, number>();
      // Glass and translucent solids wait for the rest of their space and go over it, the furthest first (glass, over a
      // picture of it all: filters.ts).
      let clearMeshes: { near: number; meshes: PassMesh[] }[] = [];
      let clearSpace: object | null = null;
      const flushClear = () => {
        if (!clearMeshes.length) return;
        flushFaces(); flushWet(); flush(); closeSheet();
        for (const mesh of clearMeshes.sort((a, b) => a.near - b.near).flatMap((one) => one.meshes)) { mesh.renderOrder = order++; group.add(mesh); batches++; }
        clearMeshes = []; clearSpace = null;
      };
      const finishOf = (fill: FinishFill): { finish: Finish; looks: Map<string, MeshBasicMaterial>; frame: number } => {
        let built = finishPool.find((b) => b.frame !== frame);
        if (!built) { finishPool.push((built = { finish: createFinish(), looks: new Map(), frame: 0 })); made++; }
        built.frame = frame;
        built.finish.set(fill);
        return built;
      };
      const drawSolid = (shape: Shape, batch: SolidBatch, stands: Slice) => {
        const affine = moved(batch.outline, shape.subpaths), alpha = solidAlpha(shape, batch);
        if (!affine || !(alpha > 0)) return;
        const ahead: PassMesh[] = [], after: PassMesh[] = [];
        const mesh = solidMesh(batch), look = solidLook(shape, batch), toned = !!shape.tone;
        const values = solidValues();
        writeSolid(values, shape, batch, affine, stands);
        const m = middleOf(mesh);
        values.middle.set(m[0], m[1], m[2], m[3]);
        const bumpOfPart = (i: number): number => (toned ? 0 : batch.faces[mesh.parts[i]!.first]!.base.bump ?? 0);
        const paintOfPart = (i: number): Liquid | TextureFill | Shape | null => { const b = batch.faces[mesh.parts[i]!.first]!.base; return toned ? null : (b.liquid as Liquid | undefined) ?? b.texture ?? (b.imageFill ? b : null); };
        closeSheet();
        const finishOfPart = (i: number) => (toned ? undefined : batch.faces[mesh.parts[i]!.first]!.base.finish);
        // Copies each in a colour of their own (Color after a Clone 3D).
        const dyeOfPart = (i: number) => { const f = batch.faces[mesh.parts[i]!.first]!; return toned || !batch.copies || paintOfPart(i) ? undefined : f.base.perCopy?.[f.paint]; };
        const finishes = new Map<FinishFill, ReturnType<typeof finishOf>>();
        for (let i = 0; i < mesh.parts.length;) {
          const fill = finishOfPart(i), paint = paintOfPart(i), bump = bumpOfPart(i), dye = dyeOfPart(i), { from, shade } = mesh.parts[i]!, start = i;
          let count = 0;
          for (; i < mesh.parts.length && mesh.parts[i]!.shade === shade; i++) {
            const other = paintOfPart(i);
            if (finishOfPart(i) !== fill || bumpOfPart(i) !== bump || dyeOfPart(i) !== dye) break;
            if (other !== paint && !(other && paint && samePaint(other, paint))) break;
            count += mesh.parts[i]!.count;
          }
          const built = paint ? ('spec' in paint ? ofLiquid(paint) : 'subpaths' in paint ? ofPicture(paint) : ofPattern(paint)) : null, looks = built?.solids ?? solidLooks;
          let finished = fill && finishes.get(fill);
          if (fill && !finished) finishes.set(fill, (finished = finishOf(fill)));
          const clear = !!fill && fill.glass > 0, way: SolidWay = clear ? 'glass' : alpha < 1 ? 'through' : 'solid', bumpy = !!built && bump > 0, fillOf = built && 'fill' in built ? built.fill : null, through = fillOf?.through === undefined ? undefined : Math.min(batch.bends?.length ?? 0, Math.max(0, fillOf.through - bakedOf(batch.body))), dressed = bumpy || through !== undefined ? solidLook(shape, batch, bumpy, through) : dye ? `dye:${look}` : look, own3 = finished ? `${dressed}|${way}|${built ? paintId(built) : ''}` : `${dressed}|${way}`, kept = finished?.looks ?? looks;
          let material = kept.get(own3);
          if (!material) {
            const tiles = built && 'sim' in built ? (paint as Liquid).spec.tiles : undefined;
            // (One liquid per copy: copy k reads the tile of liquid k, again from the first after the last.)
            const tiled = (at: N, copy: N): N => {
              if (!tiles) return at;
              const k: N = copy.mod(tiles.count), col: N = k.mod(tiles.cols), row: N = k.div(tiles.cols).floor();
              return at.add(vec2(col.mul(tiles.step[0]), row.mul(tiles.step[1])));
            };
            // (Per copy: each copy that much further into the pattern's evolution than the one before.)
            const ofCopy = (u: ReturnType<typeof textureUniforms>, copy: N): typeof u => (batch.copies ? { ...u, evolution: u.evolution.add(copy.round().mul(u.copyStep)) } : u);
            const on = !built ? undefined : 'sim' in built ? (at: N, copy: N) => built.sim.inks!.colour(tiled(at, copy)) : 'picture' in built ? (at: N) => built.picture.at(at) : (at: N, copy: N) => (through === undefined ? patternColour(built.fill, ofCopy(built.u, copy), at) : throughSample(built.fill, ofCopy(built.u, copy), at).colour);
            const bumps: Laid | undefined = !built || !bumpy ? undefined : 'sim' in built ? { height: (at, copy) => built.sim.inks!.height(tiled(at, copy)), step: built.sim.inks!.step } : 'picture' in built ? { height: (at) => built.picture.height(at), step: built.picture.step } : { height: (at, copy) => (through === undefined ? patternHeight(built.fill, ofCopy(built.u, copy), at) : throughSample(built.fill, ofCopy(built.u, copy), at).height) };
            kept.set(own3, (material = solidMaterial(dressed, materialParams({ color: { color: WHITE, opacity: 1 }, func: AlwaysStencilFunc, op: KeepStencilOp, depth: true }), on, finished?.finish, way, !!built && 'picture' in built, bumps)));
            made++;
          }
          const key = `${sourceId(mesh)}|${start}|${count}${batch.copies?.fall ? `|fall:${batch.copies.fall.key}:${batch.copies.fall.kind}` : ''}`, n = solidsSeen.get(key) ?? 0;
          solidsSeen.set(key, n + 1);
          const { copies } = batch, many = copies?.places.length ?? 0;
          let held = solidPool.get(`${key}|${n}`);
          if (held && (!!held.room !== !!many || held.room < many)) { freeSolid(held); held = undefined; }
          if (!held) {
            const room = many ? Math.ceil(many * 1.25) : 0, drawn: PassMesh = new Mesh(partGeometry(mesh, from, count, room || undefined), material);
            drawn.frustumCulled = false;
            drawn.matrixAutoUpdate = false;
            drawn.geometry.boundingSphere = NOWHERE;
            solidPool.set(`${key}|${n}`, (held = { mesh: drawn, colours: '', frame, room, copies: null }));
            made++;
          }
          held.frame = frame;
          held.mesh.material = material;
          const falling = copies?.fall;
          if (falling) {
            // Its copies where the bodies of its fall are: rows the GPU writes (fall.ts).
            const { fall, fresh } = fallOf(falling, frame);
            if (fresh) falls.push(fall);
            const rows = fall.rows[falling.kind]!, geometry = held.mesh.geometry as InstancedBufferGeometry;
            if (geometry.getAttribute('copy0') !== rows[0].value) { ['copy0', 'copy1', 'copy2'].forEach((name, r) => geometry.setAttribute(name, rows[r]!.value)); held.falling = true; }
            geometry.instanceCount = fall.world.kinds[falling.kind]!.count;
            held.copies = copies ?? null;
          } else if (copies && held.copies !== copies) { placeCopies(held.mesh.geometry, copies); held.copies = copies; }
          if (dye) { if (held.dye !== dye) { dyeCopies(held.mesh.geometry, dye, held.room); held.dye = dye; } }
          else if (!paint && !toned) {
            // Its own colours, a drawing after another.
            const parts = mesh.parts.slice(start, i), own = parts.map((part) => partColour(batch.faces[part.first]!)), colours = own.join();
            if (held.colours !== colours) {
              let attr = held.mesh.geometry.getAttribute('paint') as BufferAttribute | undefined;
              if (!attr) held.mesh.geometry.setAttribute('paint', (attr = new BufferAttribute(new Float32Array(mesh.count * 3), 3)));
              parts.forEach((part, k) => { for (let j = part.from; j < part.from + part.count; j++) (attr!.array as Float32Array).set(own[k]!, j * 3); });
              attr.needsUpdate = true;
              held.colours = colours;
            }
          }
          let own: SolidValues = values;
          if (shade !== undefined) { own = { ...values, look: values.look.clone().setZ(shade) }; }
          if (bumpy) { const { x, y, z } = own.row0, turn0 = own.turn0.clone(); turn0.w = bump * Math.hypot(x, y, z); own = { ...own, turn0 }; }
          // (A pattern through the pieces of a broken solid: from the middle of what they were.)
          if (through !== undefined && batch.middle) own = { ...own, middle: own.middle.clone().set(...batch.middle, m[3]) };
          held.mesh.userData.solid = own;
          // What filters that work copy by copy read (Neon): which copy is where.
          if (many) {
            let ids = solidLooks.get(`${look}|copies`);
            if (!ids) { solidLooks.set(`${look}|copies`, (ids = solidMaterial(look, materialParams({ color: { color: WHITE, opacity: 1 }, func: AlwaysStencilFunc, op: KeepStencilOp, depth: true }), undefined, undefined, 'copies'))); made++; }
            held.mesh.userData.copyMap = ids;
          } else held.mesh.userData.copyMap = undefined;
          held.mesh.userData.wrap = wrap;
          held.mesh.userData.glass = clear ? { finish: finished!.finish, of: shape } : undefined;
          if (way === 'through') {
            let first = solidLooks.get(`${look}|ahead`);
            if (!first) { solidLooks.set(`${look}|ahead`, (first = solidMaterial(look, materialParams({ color: { color: WHITE, opacity: 1 }, func: AlwaysStencilFunc, op: KeepStencilOp, depth: true }), undefined, undefined, 'ahead'))); made++; }
            if (!held.ahead) {
              held.ahead = new Mesh(held.mesh.geometry, first);
              held.ahead.frustumCulled = false;
              held.ahead.matrixAutoUpdate = false;
            }
            held.ahead.geometry = held.mesh.geometry;
            held.ahead.material = first;
            held.ahead.userData.solid = own;
            held.ahead.userData.wrap = wrap;
            ahead.push(held.ahead);
          }
          if (way !== 'solid') { after.push(held.mesh); continue; }
          held.mesh.renderOrder = order++;
          group.add(held.mesh);
          batches++;
        }
        if (after.length) { const [least, most] = shape.space?.reach ?? batch.reach; clearMeshes.push({ near: least! + most!, meshes: [...ahead, ...after] }); clearSpace = stands.space; }
      };

      /** Draws a Particles left to the GPU (particles.ts): `shape` stands for them all. */
      const drawParticles = (shape: Shape, batch: ParticleBatch, stands: Slice | null) => {
        const { spec, drawing } = batch;
        const paints = colours(shape);
        const filled = batch.fill && !!paints.fill, stroked = batch.stroke && !!paints.stroke;
        if ((!filled && !stroked) || !(number(shape.style.opacity, 1) > 0)) return;
        // Where they go as a whole: how the box that stands for them was moved.
        const m = moved(batch.outline, shape.subpaths);
        if (!m) return;
        const base = affine4(m);
        const { scale: baseScale } = scaleOf(base);
        const style = shape.style;
        const lit = style['mix-blend-mode'] === 'screen';
        // As fine as the largest particle is drawn.
        const detail = bucket(scale * baseScale * spec.size * Math.max(1, spec.sizeEnd) * (spec.depth > 0 ? 1.5 : 1));
        const deep = spec.depth > 0, sp = shape.space, toned = !!shape.tone;
        // The simulation, one for all that draw it: the picture, what of it goes in front of a flat drawing, a map of blur.
        const simLook = [spec.count, deep, spec.flow ? `${spec.flow.cols}x${spec.flow.rows}x${spec.flow.layers ?? 0}` : ''].join('|');
        let cloud = crew.clouds.get(spec.key);
        if (!cloud || cloud.look !== simLook) crew.clouds.set(spec.key, (cloud = { particles: createParticles(spec.key, spec.count, tables, spec.flow ? [spec.flow.cols, spec.flow.rows, spec.flow.layers] : null, deep), look: simLook, by: tag, frame: -1 }));
        const look = [simLook, filled, stroked, lit, toned, !!sp].join('|'), key = `${spec.key}|${toned ? 'tone' : ''}|${sp?.between?.[0] ?? ''}`;
        const signature = [sourceId(drawing.subpaths), style['fill-rule'], style['stroke-linejoin'], style['stroke-linecap'], style['stroke-miterlimit'], detail].join('|');
        let built = particlePool.get(key);
        if (built && (built.look !== look || built.particles !== cloud.particles)) { dropParticles(built); particlePool.delete(key); built = undefined; }
        if (!built || built.signature !== signature) {
          const strip = copyGeometry({ ...drawing, style }, detail, Infinity, { fill: filled, stroke: stroked });
          if (!strip) return;
          const copies = new InstancedBufferGeometry();
          copies.index = strip.index;
          for (const [name, a] of Object.entries(strip.attributes)) copies.setAttribute(name, a);
          strip.dispose();
          if (built) {
            // Seen at another size: the simulation and its shader stay, only the mesh is made again.
            built.mesh.geometry.dispose();
            built.mesh.geometry = copies;
            built.signature = signature;
          } else {
            const sim = cloud.particles, uniforms = particleUniforms(), nodes = particleNodes(sim, uniforms, toned);
            // (No depth: particles lie over each other in any order, as they come. Among the solids of a 3D space, hidden
            // by what is nearer.)
            const node = new MeshBasicNodeMaterial(materialParams({ color: { color: WHITE, opacity: 1 }, func: AlwaysStencilFunc, op: KeepStencilOp, depth: !!sp }) as never);
            node.depthWrite = false;
            node.positionNode = nodes.position;
            node.colorNode = nodes.color;
            node.opacityNode = nodes.opacity;
            if (lit) {
              // Screen, by the GPU's own blending (see `lit` in drawBatch): each particle adds its light.
              node.colorNode = nodes.color.mul(nodes.opacity);
              node.blending = CustomBlending;
              node.blendSrc = OneMinusDstColorFactor;
              node.blendDst = OneFactor;
              node.blendSrcAlpha = OneFactor;
              node.blendDstAlpha = OneMinusSrcAlphaFactor;
            }
            const mesh: PassMesh = new Mesh(copies, node as unknown as MeshBasicMaterial);
            mesh.frustumCulled = false;
            mesh.matrixAutoUpdate = false;
            particlePool.set(key, (built = { particles: sim, mesh, uniforms, look, signature, frame: 0 }));
          }
          made++;
        }
        if (built.frame === frame) return;
        built.frame = frame;
        if (!toned && cloud.frame !== frame) { cloud.frame = frame; updateParticles(built.particles, spec, tables); particles.push(built.particles); }
        const { uniforms, mesh } = built;
        uniforms.width.value = stroked ? number(style['stroke-width'], 1) : 0;
        uniforms.scale.value = sp ? scale : scale * baseScale;
        if (deep) {
          const { rows, centre, distance, turn, slice: at, reach, between, tone } = uniforms.space, b = base.elements;
          if (sp) {
            standCamera(rows, sp.view, b, baseScale);
            centre.value.set(sp.centre[0], sp.centre[1]); distance.value = sp.distance; turn.value = Math.atan2(b[1]!, b[0]!);
            reach.value.set(Math.min(...sp.reach), Math.max(...sp.reach));
            between.value.set(Math.max(-1e9, (sp.between?.[0] ?? -Infinity) / baseScale), Math.min(1e9, (sp.between?.[1] ?? Infinity) / baseScale));
            if (stands) at.value.set(stands.lo, stands.by);
          } else {
            const [x, y] = spec.emitter === 4 ? spec.centre : spec.origin;
            rows[0].value.set(1, 0, 0, -x); rows[1].value.set(0, 1, 0, -y); rows[2].value.set(0, 0, 1, 0);
            centre.value.set(x, y); distance.value = spec.distance;
          }
          if (shape.tone) tone.value.set(shape.tone[0], shape.tone[1]);
        }
        if (paints.fill) uniforms.fill.value.set(paints.fill.color.r, paints.fill.color.g, paints.fill.color.b);
        if (paints.stroke) uniforms.stroke.value.set(paints.stroke.color.r, paints.stroke.color.g, paints.stroke.color.b);
        uniforms.fillOpacity.value = paints.fill?.opacity ?? 0;
        uniforms.strokeOpacity.value = paints.stroke?.opacity ?? 0;
        (mesh.geometry as InstancedBufferGeometry).instanceCount = spec.count;
        closeSheet();
        mesh.renderOrder = order++;
        // (In a 3D space the shader takes them all the way to the page.)
        if (sp) mesh.matrix.identity(); else mesh.matrix.copy(base);
        mesh.matrixWorldNeedsUpdate = true;
        mesh.userData.wrap = wrap;
        mesh.geometry.boundingSphere ??= NOWHERE;
        group.add(mesh);
        batches++;
      };

      // A run of items next to each other in painting order, drawn by groups: the groups' order among themselves
      // must not show (no two overlap), unless the whole run is one group of opaque strokes (instances are drawn
      // in their order: later copies cover earlier ones, as in SVG).
      let run: Item[] = [];
      let runGroup: string | null = null;
      let runInOrder = true;
      // The groups in the run, and the last one's.
      let runGroups = new Set<string>();
      let lastGroup: string | null = null;
      let cells = new Map<number, number[]>();
      let cell = 1;
      const cellsOf = (b: [number, number, number, number]) => {
        const keys: number[] = [];
        const x0 = Math.floor(b[0] / cell), x1 = Math.floor(b[2] / cell), y0 = Math.floor(b[1] / cell), y1 = Math.floor(b[3] / cell);
        if ((x1 - x0 + 1) * (y1 - y0 + 1) > 64) return null;
        for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) keys.push(x * 0x4000000 + y);
        return keys;
      };
      const overlaps = (b: [number, number, number, number] | null) => {
        if (!b) return true;
        const keys = cellsOf(b);
        if (!keys) return true;
        for (const k of keys) for (const i of cells.get(k) ?? []) {
          const o = run[i]!.box;
          if (!o || (b[0] < o[2] && o[0] < b[2] && b[1] < o[3] && o[1] < b[3])) return true;
        }
        return false;
      };
      const flush = () => {
        if (!run.length) return;
        // Opaque picture copies of several drawings that overlap: drawn a drawing at a time, each copy at the depth
        // of its place in the run, so the nearer ones cover the others as in SVG whatever the order of the draws.
        if (runInOrder && runGroup === '') {
          closeSheet();
          for (const item of run) item.z = depth++;
          depth++;
        }
        const groups = new Map<string, Item[]>();
        for (const item of run) {
          const list = groups.get(item.group);
          if (list) list.push(item); else groups.set(item.group, [item]);
        }
        for (const items of groups.values()) draw(items);
        run = [];
        runGroup = null;
        runInOrder = true;
        runGroups = new Set();
        lastGroup = null;
        cells = new Map();
      };
      const add = (item: Item) => {
        const keys = item.box ? cellsOf(item.box) : null;
        if (keys) for (const k of keys) {
          const list = cells.get(k);
          if (list) list.push(run.length); else cells.set(k, [run.length]);
        }
        run.push(item);
        runGroup = runGroup === null || runGroup === item.group ? item.group : '';
        runInOrder &&= !!item.inOrder;
        runGroups.add(item.group);
        lastGroup = item.group;
      };
      const startRun = (item: Item) => {
        flush();
        // The grid's cells follow the first copy's size.
        cell = item.box ? Math.max(1e-6, item.box[2] - item.box[0], item.box[3] - item.box[1]) : 1;
        add(item);
      };

      // An object of many blended shapes (a Halftone's dots, a hatch): blended as one, not a pass per shape (where
      // its own shapes overlap they don't blend with each other, unlike SVG).
      let shared: { id: string; left: number } | null = null;
      // A filtered object that blends: its filtered picture is what blends with what is behind, as in SVG, where
      // the blend goes on the filter's <g> when every shape in it blends the same way. So that blend is a group
      // around the filter's, not inside it (where there is nothing behind to blend with).
      const around = new Map<string, string | null>();
      // Each filter group's blend: that of all the shapes in it, when they share one (render.ts' filterBlends).
      for (const shape of geo.shapes) {
        const mode = shape.style['mix-blend-mode'] ?? null;
        for (const id of wrapOf(shape.wrap, geo.filters)) {
          if (!around.has(id)) around.set(id, mode);
          else if (around.get(id) !== mode) around.set(id, null);
        }
      }
      for (const [at, shape] of geo.shapes.entries()) {
        const liquid = onSurface(shape), face = !liquid && solidFace(shape);
        if (!face) flushFaces();
        if (!liquid || !wet || !samePaint(liquid, wet)) flushWet();
        // Shapes of different filter groups are never drawn together.
        let groups = wrapOf(shape.wrap, geo.filters);
        // A shape that blends with what is behind is a group of its own, the innermost.
        const mode = shape.style['mix-blend-mode'];
        // (Copies in one draw that blend as light are blended by the GPU itself as they are drawn: see `lit`.)
        if (mode && mode !== 'normal' && groups.length && around.get(groups.at(-1)!) === mode) {
          // A filter isolates what it holds: every filter group that shares the blend blends as a whole (so shapes
          // inside a filtered group still blend with each other, and the group with what is behind it).
          const chain: string[] = [];
          for (const g of groups) {
            if (around.get(g) === mode) {
              const id = `blend:${tag}around:${g}`;
              if (!blends.has(id)) blends.set(id, { mode, box: geo.filters?.[g]?.region ?? null });
              chain.push(id);
            }
            chain.push(g);
          }
          groups = chain;
        }
        // Inside it too, a shape blends with the shapes before it (RGB Split's plates add up there).
        if (mode && mode !== 'normal' && !(mode === 'screen' && (eachBatchOf(shape) || particleBatchOf(shape)))) {
          const boxOf = (one: Shape): Blend['box'] => {
            // Where it paints: its box and its stroke (copies in one draw: anywhere).
            if (eachBatchOf(one) || particleBatchOf(one)) return null;
            const b = bounds({ viewBox: [0, 0, 0, 0], shapes: [one] });
            const reach = one.style.stroke && one.style.stroke !== 'none' ? number(one.style['stroke-width'], 1) * Math.max(1, number(one.style['stroke-miterlimit'], 4)) : 0;
            return [b.x - reach, b.y - reach, b.width + reach * 2, b.height + reach * 2];
          };
          if (shared && shared.left > 0) shared.left--;
          else {
            const id = `blend:${tag}${blends.size}`;
            let box = boxOf(shape);
            // The shapes after it of the same object, blended the same way and in the same groups.
            let end = at + 1;
            while (end < geo.shapes.length) {
              const next = geo.shapes[end]!;
              if (next.node !== shape.node || next.style['mix-blend-mode'] !== mode || (next.wrap ?? []).join('|') !== (shape.wrap ?? []).join('|')) break;
              end++;
            }
            shared = null;
            if (end - at > BLEND_TOGETHER) {
              for (let i = at + 1; i < end && box; i++) {
                const other = boxOf(geo.shapes[i]!);
                if (!other) { box = null; break; }
                const x0 = Math.min(box[0], other[0]), y0 = Math.min(box[1], other[1]);
                box = [x0, y0, Math.max(box[0] + box[2], other[0] + other[2]) - x0, Math.max(box[1] + box[3], other[1] + other[3]) - y0];
              }
              shared = { id, left: end - at - 1 };
            }
            blends.set(id, { mode, box });
            if (!shared) shared = { id, left: 0 };
          }
          groups = [...groups, shared.id];
        } else shared = null;
        if (groups !== wrap && (groups.length !== wrap.length || groups.some((id, i) => id !== wrap[i]))) {
          flushFaces();
          flushWet();
          flush();
          closeSheet();
          flushClear();
          wrap = groups;
          slice = null;
        }
        if (clearMeshes.length && standsIn(shape)?.[0] !== clearSpace) flushClear();
        if (liquid) {
          if (!wetRun.length) { flush(); closeSheet(); }
          wet = liquid;
          wetRun.push(shape);
          wetSlices.push(shape.depths ? sliceAt(at, shape.depths.space) : null);
          if (!shape.depths) slice = null;
          continue;
        }
        if (face) {
          if (!faceRun.length) { flush(); closeSheet(); }
          faceRun.push(shape);
          faceSlices.push(shape.depths ? sliceAt(at, shape.depths.space) : null);
          if (!shape.depths) slice = null;
          continue;
        }
        const solid = solidBatchOf(shape);
        if (solid) {
          flush();
          const space = spaceOf(shape, solid);
          if ((slice as Slice | null)?.space !== space) closeSheet();
          drawSolid(shape, solid, sliceAt(at, space));
          continue;
        }
        const cloud = particleBatchOf(shape);
        if (cloud) {
          flush();
          const stands = standsIn(shape);
          if (!stands) slice = null;
          else if ((slice as Slice | null)?.space !== stands[0]) closeSheet();
          drawParticles(shape, cloud, stands ? sliceAt(at, stands[0]) : null);
          continue;
        }
        const batch = eachBatchOf(shape);
        if (batch) {
          flush();
          const stands = standsIn(shape);
          if (!stands) slice = null;
          // (What waits on a sheet takes its depths as it closes: before this one's.)
          else if ((slice as Slice | null)?.space !== stands[0]) closeSheet();
          drawBatch(shape, batch, stands ? sliceAt(at, stands[0]) : null);
          continue;
        }
        slice = null;
        const marbled = marbleBatchOf(shape) ?? sandBatchOf(shape);
        if (marbled) {
          flush();
          drawMarble(shape, marbled);
          continue;
        }
        const item = itemOf(shape, scale);
        if (!item) continue;
        if (!item.shared) {
          flush();
          draw([item]);
          continue;
        }
        if (!run.length) { startRun(item); continue; }
        // Opaque strokes of the run's only group go along even when they overlap; anything else must not.
        // (A translucent copy in order only after its own group's, or as a new group: a group is drawn whole, and an
        // earlier group's later copy, nearer, would hide what is drawn after it instead of showing it through.)
        const inOrder = item.inOrder && runInOrder && ((item.alpha ?? 1) >= 1 || lastGroup === item.group || !runGroups.has(item.group));
        if ((item.freeOrder && runGroup === item.group) || inOrder || !overlaps(item.box)) add(item);
        else startRun(item);
      }
      flushFaces();
      flushWet();
      flush();
      closeSheet();
      flushClear();
      // Spare meshes no shape has taken for a while go. (Not at once: the same picture painted again takes none, and
      // the next one would have to make them all anew, shaders included.)
      for (const [kind, meshes] of spare) {
        const kept = meshes.filter((mesh) => {
          if (frame - (mesh.userData.since as number) <= SPARE_FRAMES) return true;
          mesh.geometry.dispose(); if (!mesh.userData.shared) mesh.material.dispose();
          return false;
        });
        if (kept.length) spare.set(kind, kept); else spare.delete(kind);
      }
      // Builds not drawn this frame are gone (their object changed, or left): their meshes, spare for the next.
      for (const [key, pool] of pools) {
        const live = pool.filter((b) => b.frame === frame);
        for (const b of pool) if (b.frame !== frame) retire(b);
        if (live.length) pools.set(key, live); else pools.delete(key);
      }
      // (Ropes not drawn for a while are let go: their chains start again if they come back.)
      for (const [key, b] of ropePool) if (frame - b.frame > 120) { dropRopes(b); ropePool.delete(key); }
      for (const [key, b] of particlePool) if (frame - b.frame > 120) { dropParticles(b); particlePool.delete(key); }
      for (const [key, c] of crew.clouds) if (c.by === tag && c.frame >= 0 && frame - c.frame > 120) crew.clouds.delete(key);
      for (const [key, b] of solidPool) if (frame - b.frame > 120) { freeSolid(b); solidPool.delete(key); }
      for (const [key, b] of marblePool) if (frame - b.frame > 120) { dropMarble(b); marblePool.delete(key); }
      for (const [key, b] of liquidPool) if (frame - b.frame > 120) { dropLiquid(b); liquidPool.delete(key); }
      for (const [key, held] of patternPool) { const live = held.filter((b) => frame - b.frame <= 120 || (dropPattern(b), false)); if (live.length) patternPool.set(key, live); else patternPool.delete(key); }
      for (const [key, pool] of batchPools) {
        const live = pool.filter((b) => b.frame === frame);
        for (const b of pool) if (b.frame !== frame) { b.mesh.geometry.dispose(); b.mesh.material.dispose(); }
        if (live.length) batchPools.set(key, live); else batchPools.delete(key);
      }
      return { kept: reused, built: made, batches };
    },
    dispose() {
      for (const b of transient) free(b);
      for (const meshes of spare.values()) for (const mesh of meshes) { mesh.geometry.dispose(); mesh.material.dispose(); }
      spare.clear();
      for (const pool of pools.values()) for (const b of pool) free(b);
      for (const pool of batchPools.values()) for (const b of pool) { b.mesh.geometry.dispose(); b.mesh.material.dispose(); }
      pools.clear();
      batchPools.clear();
      for (const b of ropePool.values()) dropRopes(b);
      ropePool.clear();
      for (const b of particlePool.values()) dropParticles(b);
      particlePool.clear();
      for (const b of solidPool.values()) freeSolid(b);
      solidPool.clear();
      for (const m of solidLooks.values()) m.dispose();
      solidLooks.clear();
      for (const b of finishPool) for (const m of b.looks.values()) m.dispose();
      finishPool.length = 0;
      for (const b of marblePool.values()) dropMarble(b);
      marblePool.clear();
      for (const b of liquidPool.values()) dropLiquid(b);
      liquidPool.clear();
      for (const b of picturePool) for (const m of b.solids.values()) m.dispose();
      picturePool.length = 0;
      for (const held of patternPool.values()) for (const b of held) dropPattern(b);
      patternPool.clear();
      transient = [];
      tables.dispose();
      patchTables.dispose();
      for (const sheet of sheets) { sheet.mesh.geometry.dispose(); sheet.mesh.material.dispose(); sheet.table.value.dispose(); }
      sheets.length = 0;
      for (const mesh of facePool) { mesh.geometry.dispose(); (mesh.material as MeshBasicMaterial).dispose(); }
      facePool.length = 0;
      group.clear();
    },
  };
}

/** A number per drawing, to group copies by it in a map key. */
const sourceIds = new WeakMap<object, number>();
let nextSourceId = 1;
function sourceId(source: object): number {
  let id = sourceIds.get(source);
  if (id === undefined) sourceIds.set(source, (id = nextSourceId++));
  return id;
}
