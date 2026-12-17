/**
 * Relief › Inflate: a drawing's outline made a rounded surface. A field of how high each point of the drawing stands,
 * from how far it is from the outline (a circular profile: a circle becomes a sphere, a letter a puffed-up letter),
 * worked out once per drawing on the CPU and read by the shader as a texture over the drawing's box. The texture
 * holds the distance itself, signed (negative outside) and as a fraction of the deepest: across the outline it
 * changes evenly, so read between texels it still puts the outline where it is, and the shader makes the profile
 * from it (`inflateHeight`). (Heights, which rise straight up at the outline, would put it on the texels' grid,
 * and the light would draw that grid as steps along it.)
 */
import { fieldValues, type SubPath, type Vec2 } from '@svertik/engine';

export { fieldValues };
import type { Solver } from './fields';
import { paintAgain } from './image';
import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, type Texture } from 'three';

/** Texels across the field's longer side: about one every two px of the drawing, within these. */
const MIN_SIZE = 32, MAX_SIZE = 256;

export interface InflateField {
  texture: Texture;
  /** The box the texture spans, in the drawing's own coordinates: x, y, width, height. */
  box: [number, number, number, number];
  /** How far the deepest point is from the outline (px in the drawing). */
  depth: number;
  /** How high the inflated surface stands at its top (px in the drawing): the height at Inflate 100 %. */
  height: number;
  /** Solved on the GPU (fields.ts): where the texture holds its Depth and Height themselves (alpha, blue), to be multiplied by the ones here. */
  solved?: [number, number];
}

/** What solves, on the GPU, the fields of drawings that change from frame to frame: the view painting now sets it. */
let solver: Solver | null = null;
export function solveFieldsWith(one: Solver | null) { solver = one; }
/** A field the GPU solved, and whose square it is. */
interface Solved { by: Solver; slot: number; turn: number }
const solvedByKey = new Map<string, { field: InflateField; solved: Solved }>();
const still = (s: Solved): boolean => s.by === solver && s.by.holds(s.slot, s.turn);

/** A field as found for a drawing: where it is, the key of its full field, and whether this one is coarser. */
interface Found { placed: InflateField | null; key: string; coarse: boolean; k: number; o: Vec2; solved?: Solved }
const byDrawing = new WeakMap<readonly SubPath[], Found>();
/** The same, for the fields made with the membrane. */
const bySwell = new WeakMap<readonly SubPath[], Found>();
const byKey = new Map<string, InflateField | null>();

/** A cheap key for a drawing (its outline's points, rounded): the same drawing on another frame finds its field. */
function keyOf(subpaths: readonly SubPath[]): string {
  let out = `${subpaths.length}`;
  for (const sp of subpaths) {
    out += `|${sp.start[0].toFixed(1)},${sp.start[1].toFixed(1)}`;
    for (const s of sp.segs) out += `;${s.c1[0].toFixed(1)},${s.c1[1].toFixed(1)},${s.c2[0].toFixed(1)},${s.c2[1].toFixed(1)},${s.p[0].toFixed(1)},${s.p[1].toFixed(1)}`;
  }
  return out;
}

/**
 * Time (ms) a frame may spend making fields: past it, a drawing takes the last field of an outline like its own (the
 * same drawing a frame ago, when it changes from frame to frame) and its own is made later. So a stack of changing
 * drawings (Layers under a Contours, a Noise after it) stays fluid instead of freezing the page.
 */
const BUDGET = 12;
// (A frame is painted in one go: the time spent is counted until the page gets its turn again.)
let spent = 0, counting = false;
/** How many changing drawings this frame asked a field for, and the frame before: many at once are made coarser. */
let asked = 0, crowd = 0;
const spare = (_t: number): boolean => {
  if (!counting) {
    counting = true;
    setTimeout(() => { counting = false; spent = 0; crowd = asked; asked = 0; }, 0);
  }
  asked++;
  return spent < BUDGET;
};
/** The detail of a field made while its drawing changes: half, or a quarter when several change at once. */
const moving = (size: number): number => Math.max(MIN_SIZE, size / (Math.max(crowd, asked) > 3 ? 4 : 2));
/** The last field made for an outline of each rough look (its size, pieces and a few points, coarsely). */
const bySketch = new Map<string, InflateField | null>();
function sketchOf(moved: readonly SubPath[], size: number, swell: boolean): string {
  let out = `${size}${swell ? 's' : 'd'}:${moved.length}`;
  for (const sp of moved) {
    const n = sp.segs.length;
    out += `|${n > 40 ? Math.round(n / 10) : n}`;
    for (let i = 0; i < 6; i++) {
      const g = sp.segs[Math.floor((i * n) / 6)];
      if (g) out += `;${Math.round(g.p[0] / 12)},${Math.round(g.p[1] / 12)}`;
    }
  }
  return out;
}

function made(moved: readonly SubPath[], size: number, swell: boolean): InflateField | null {
  const t0 = now();
  const field = making(moved, size, swell);
  spent += now() - t0;
  if (bySketch.size > 512) bySketch.clear();
  bySketch.set(sketchOf(moved, size, swell), field);
  return field;
}

function making(moved: readonly SubPath[], size: number, swell: boolean): InflateField | null {
  const values = fieldValues(moved, size, swell);
  if (!values) return null;
  // Red: the signed distance (Texture's pixel.d, Contours, Occlusion's outline); green: Inflate's surface.
  // (Four channels, as the GPU's own: a shader first built for a texture of two would never read the others.)
  const half = new Uint16Array(values.values.length * 4);
  for (let n = 0; n < values.values.length; n++) {
    half[n * 4] = DataUtils.toHalfFloat(values.values[n]!);
    half[n * 4 + 1] = swell ? DataUtils.toHalfFloat(values.swell[n]!) : 0;
  }
  const texture = new DataTexture(half, values.width, values.height, RGBAFormat, HalfFloatType);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return { texture, box: values.box, depth: values.depth, height: values.top };
}

function keep(key: string, field: InflateField | null) {
  if (byKey.size > 256) byKey.clear();
  byKey.set(key, field);
}

/**
 * While the drawing changes frame after frame (its shape being edited: each frame a new outline), its fields are
 * solved on the GPU (fields.ts) where there is one; without it they are made at half the detail, four times sooner (a quarter when several drawings change at once); once it has been still for `SETTLE` ms, the last one is made in full
 * and painted again.
 */
const SETTLE = 250;
let lastMade = -Infinity, settling: ReturnType<typeof setTimeout> | null = null;
/** The full fields owed, by key: made when the drawings are still. */
const owed = new Map<string, { moved: SubPath[]; size: number; swell: boolean; at: number }>();
function settle() {
  settling = null;
  // (Still changing: later.)
  if (now() - lastMade < SETTLE - 10) { settling = setTimeout(settle, SETTLE); return; }
  // Only those of the last frame (made within a moment of the last one): the outlines passed by are drawn no more.
  // A few at a time (a frame's budget), painting after each few, so many owed fields don't freeze the page at once.
  let any = false;
  const t0 = now();
  for (const [key, { moved, size, swell, at }] of [...owed]) {
    owed.delete(key);
    if (at < lastMade - 50 || byKey.has(key)) continue;
    keep(key, making(moved, size, swell));
    any = true;
    if (now() - t0 > BUDGET) break;
  }
  if (owed.size) settling = setTimeout(settle, 0);
  if (any) paintAgain();
}
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * The field of a drawing (its outline in its own coordinates), made once and kept; the same outline elsewhere
 * (moved, not resized) shares it: its box is then where it is. `swell`: whether what reads it needs Inflate's
 * membrane (green) too, the costly part; without it only the distance (red) is made, and a field with both serves.
 */
export function inflateField(subpaths: readonly SubPath[], swell = true): InflateField | null {
  const known = (swell ? bySwell : byDrawing).get(subpaths) ?? (swell || bySwell.get(subpaths)?.solved ? undefined : bySwell.get(subpaths));
  if (known && !known.coarse) return known.placed;
  // (A coarse one stands until its full field is made.)
  if (known) {
    const full = byKey.get(known.key);
    if (full === undefined && (!known.solved || still(known.solved))) return known.placed;
    if (full !== undefined) {
      const placed = place(full, known.k, known.o);
      (swell ? bySwell : byDrawing).set(subpaths, { ...known, placed, coarse: false, solved: undefined });
      return placed;
    }
  }
  // Kept apart from where it is and how big: moved to its first point and scaled to a size of 100, so the same
  // drawing at other places and sizes (a Clone's copies made into shapes, an Each that sizes them) shares one field.
  const o: Vec2 = subpaths[0]?.start ?? [0, 0];
  let reach = 0;
  for (const sp of subpaths) for (const p of [sp.start, ...sp.segs.flatMap((g) => [g.c1, g.c2, g.p])]) reach = Math.max(reach, Math.abs(p[0] - o[0]), Math.abs(p[1] - o[1]));
  const k = reach > 0 ? 100 / reach : 1;
  const at = (p: Vec2): Vec2 => [(p[0] - o[0]) * k, (p[1] - o[1]) * k];
  const moved: SubPath[] = subpaths.map((sp) => ({ start: at(sp.start), closed: sp.closed, segs: sp.segs.map((g) => ({ c1: at(g.c1), c2: at(g.c2), p: at(g.p) })) }));
  // Its detail still follows its real size, in steps (a big letter keeps a fine field; balls of near sizes share one).
  const size = Math.min(MAX_SIZE, Math.max(MIN_SIZE, 2 ** Math.round(Math.log2(Math.max(reach, 1)))));
  const key = `${size}${swell ? 's' : 'd'}:${keyOf(moved)}`;
  let field = byKey.get(key) ?? (swell ? undefined : byKey.get(`${size}s:${keyOf(moved)}`));
  let coarse = false, solved: Solved | undefined;
  if (field === undefined) {
    const t = now(), busy = t - lastMade < SETTLE && size > MIN_SIZE;
    lastMade = t;
    const room = spare(t), given = swell && solver && (busy || !room) ? solve(key, moved, size) : null;
    if (given) {
      ({ field, solved } = given);
      coarse = true;
      if (owed.size > 256) owed.clear();
      owed.set(key, { moved, size, swell, at: t });
      settling ??= setTimeout(settle, SETTLE);
    } else if (!room) {
      // (Out of time this frame: an outline like it, or none, until its own is made.)
      field = bySketch.get(sketchOf(moved, size, swell)) ?? bySketch.get(sketchOf(moved, moving(size), swell)) ?? null;
      coarse = true;
      if (owed.size > 256) owed.clear();
      owed.set(key, { moved, size, swell, at: t });
      settling ??= setTimeout(settle, SETTLE);
    } else if (busy) {
      // Changing: half the detail now, the full field once it stops.
      const small = moving(size), smallKey = `${small}${swell ? 's' : 'd'}:${keyOf(moved)}`;
      field = byKey.get(smallKey);
      if (field === undefined) keep(smallKey, (field = made(moved, small, swell)));
      coarse = true;
      if (owed.size > 256) owed.clear();
      owed.set(key, { moved, size, swell, at: t });
      settling ??= setTimeout(settle, SETTLE);
    } else keep(key, (field = made(moved, size, swell)));
  }
  const placed = place(field, k, o);
  (swell ? bySwell : byDrawing).set(subpaths, { placed, key, coarse, k, o, ...(solved ? { solved } : {}) });
  return placed;
}

/** The field of a drawing solved on the GPU, or the one it solved for the same outline; null when it can't take more. */
function solve(key: string, moved: readonly SubPath[], size: number): { field: InflateField; solved: Solved } | null {
  const had = solvedByKey.get(key);
  if (had && still(had.solved)) return had;
  const one = solver!.add(moved, size);
  if (!one) return null;
  const given = { field: one.field, solved: { by: solver!, slot: one.slot, turn: one.turn } };
  if (solvedByKey.size > 256) solvedByKey.clear();
  solvedByKey.set(key, given);
  return given;
}

const place = (field: InflateField | null, k: number, o: Vec2): InflateField | null =>
  field ? { ...field, depth: field.depth / k, height: field.height / k, box: [field.box[0] / k + o[0], field.box[1] / k + o[1], field.box[2] / k, field.box[3] / k] } : null;

/**
 * The height (0–1) at a signed distance `s` from the outline (as a fraction of the deepest point's): a circular
 * profile, as high as a sphere of that radius there; 0 outside.
 */
export function inflateHeight(s: number): number {
  const t = Math.min(1, s);
  return t > 0 ? Math.sqrt(t * (2 - t)) : 0;
}
