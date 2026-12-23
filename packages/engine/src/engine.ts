import { isCloneLike } from './solidflat';
import { bakedMotion, withBakes } from './bake';
import { rng } from './random';
import { interaction, SLOW } from './interaction';
import { stackProfile } from './stack-profile';
import { expandCompositions } from './composition';
import type { GroupNode, SceneNode } from './scene';
// The scene (what is saved and exported as JSON) and the engine that evaluates it.

import { createDocumentEvaluator, inputRef, withoutUnborn, type DocumentResult, type PastScenes, type SceneV1, type TargetLookup } from './document';
import { sampleScene } from './animation';
import { bounds, keepInner, type Bounds, type Geometry, type Vec2 } from './geometry';
import { importSVG } from './importer';
import { perSeededCopy, unseeded } from './copyseed';
import { chainFrom, type ChainFilter, type FilterChain } from './chain';
import { resolveParams, reseedParams, type HistoryLookup, type ModifierContext, type SceneSpace, type ModifierDef, type ResolvedModifier, type TrailLookup } from './modifier';
import { renderInto, toSVG, type ToSVGOptions } from './render';
import { effectGuides, type EffectGuide } from './guides';
import { createExpressionMemory, evaluateSceneExpressions, type ParamDefaults } from './expression';
import { shapeRegistry } from './shapes';
import { perSolid } from './solidshape';

export interface ModifierInstance {
  /** Runtime: written into Intersections before evaluating (neighbours.ts). Never author it. */
  linked?: { owner: string; effect: string; half?: boolean };
  /** Stable id: animation tracks refer to it. */
  id: string;
  type: string;
  /** Optional display name in editors (the stack shows it instead of the effect's label). Not rendered. */
  name?: string;
  enabled?: boolean;
  params?: Record<string, unknown>;
  /** Numeric custom props forwarded to nested modifiers. */
  props?: Record<string, unknown>;
  /** Modifiers nested in this one (Step applies them copy by copy). */
  children?: ModifierInstance[];
  /** Runtime only, never saved: added by an Effector node, so it measures in the scene (see `scene`). */
  space?: 'scene';
  /** Runtime only, never saved: the scene placement the document gives a `space: 'scene'` effect. */
  scene?: SceneSpace;
  /** Runtime only, never saved: inside a group with Physics (Gravity then hands its forces to it). */
  inWorld?: boolean;
  /** Its copies are turned in space after its stack, by a Transform 3D run apart or a 3D camera (see isCloneLike). */
  inSpace?: boolean;
  /** Gravity in a layer with a 3D camera: see ModifierContext.upright. */
  upright?: boolean;
  /** Runtime only, never saved: the document's light, worked out, for an effect that shades (Lift). */
  light?: import('./scene').ResolvedLight;
  /** Runtime only, never saved: the context an Each's children's formulas run in (from the formula pass). */
  eachContext?: unknown;
  /** What an Each's formulas read of the frame (see readsOf in expression.ts): its part of the step's key. */
  eachKey?: unknown;
  /** Runtime only, never saved: an Each's own formulas that read the element (Where), worked out per element. */
  eachOwn?: Record<string, unknown>;
  /** Runtime only, never saved: an effect of a stack whose result nothing else reads (see ModifierContext.final). */
  final?: boolean;
  /** Runtime only, never saved: the object, or a group around it, is translucent or blended (see ModifierContext.last). */
  seeThrough?: boolean;
  /** Runtime only, never saved: the name of its bake (`SceneV1.bakes`, see bake.ts). */
  baked?: string;
}

/**
 * A stack of effects on a loose SVG, without a scene (to test effects or show the chain step by step).
 * The result stays in the SVG's coordinates.
 */
export interface StackInput {
  source: string;
  stack: ModifierInstance[];
  /** Maximum segment length when subdividing, as a fraction of the drawing size. */
  resolution?: number;
}

export type { FilterChain } from './chain';

export interface Engine {
  /** Applies a stack to an SVG; reuses what was computed if the start of the stack hasn't changed. */
  evaluateStack(input: StackInput): Geometry;
  /** The result of each step of the stack: [source, after the 1st, after the 2nd, …]. */
  evaluateStackSteps(input: StackInput): Geometry[];
  /** The scene: the whole document, the placed sources and per-node info. */
  evaluateDocument(scene: SceneV1): DocumentResult;
  toSVG(scene: SceneV1, options?: ToSVGOptions): string;
  /** Draws the scene into an <svg> and returns how to update it. */
  mount(svg: SVGSVGElement, scene: SceneV1, options?: ToSVGOptions): { update(scene: SceneV1): void; doc(): DocumentResult | null };
}

const DEFAULT_RESOLUTION = 0.01;

/** What `runStack` keeps for a node between evaluations: the geometry it started from and each step's result. */
export interface StepMemo {
  base?: Geometry;
  resolution?: number;
  /** `deps`: what a step that looked at other objects saw of them (fingerprints); absent when it can't be reused. */
  steps: { key: string; geo: Geometry; dynamic: boolean; ref: Bounds; deps?: [string, number][]; drafted?: boolean; /** How long it took to work out (ms). */ took?: number }[];
}

/**
 * The box each effect of a stack measures on (by its id): the source's or that of the last one that changed it.
 * The empty key ('') holds the one at the end of the stack: the filters', which apply after everything.
 */
/** The box each effect measures on, by id; an Intersection's also has its input (for the objects linked to it) and its points. */
export type StackRefs = Record<string, Bounds & { input?: Geometry; marks?: Vec2[] }>;

export interface EngineOptions {
  /** Each evaluated shape carries its `local` (see ShapeLocal), for renderers that place shapes themselves. */
  locals?: boolean;
}

/** What a Wind before them carries (besides Rope and Gravity). */
const CARRIED = new Set(['physics', 'swarm', 'particles', 'cloth', 'marble', 'sand']);

export function createEngine(modifiers: readonly ModifierDef<any>[], engineOptions: EngineOptions = {}): Engine {
  const registry = new Map(modifiers.map((m) => [m.type, m]));

  // Cache: the imported source and the result of each step, with the key that produced it.
  let sourceKey: string | null = null;
  let sourceGeo: Geometry | null = null;
  let steps: { key: string; geo: Geometry; ref: Bounds }[] = [];

  function load(scene: StackInput): Geometry {
    const key = `${scene.resolution ?? DEFAULT_RESOLUTION}\n${scene.source}`;
    if (key !== sourceKey || !sourceGeo) {
      sourceGeo = importSVG(scene.source);
      sourceKey = key;
      steps = [];
    }
    return sourceGeo;
  }

  function evaluateStackSteps(scene: StackInput): Geometry[] {
    const source = load(scene);
    const b = bounds(source);
    const ctx: ModifierContext = {
      bounds: b,
      resolution: Math.max(b.width, b.height) * (scene.resolution ?? DEFAULT_RESOLUTION) || 1,
      children: [],
    };
    const out: Geometry[] = [source];
    let geo = source;
    let ref = b;
    let reusable = true;
    scene.stack.forEach((inst, i) => {
      const key = JSON.stringify([inst.id, inst.type, inst.enabled ?? true, inst.params ?? {}, inst.children ?? []]);
      const cached = steps[i];
      if (reusable && cached && cached.key === key) {
        geo = cached.geo;
        ref = cached.ref;
      } else {
        reusable = false;
        const def = registry.get(inst.type);
        if (!def) throw new Error(`svertik: unknown modifier "${inst.type}"`);
        // Filters and masks don't change the geometry (they apply when the object is painted).
        if (inst.enabled !== false && def.kind !== 'filter' && !def.mask) {
          const following = scene.stack.slice(i + 1).filter((other) => other.enabled !== false).map((other) => other.type);
          const values = resolveParams(def.params, inst.params);
          const run = (geo: Geometry, reseed?: number, within?: Partial<ModifierContext>) => def.apply(geo, reseedParams(def.params, values, reseed), { ...ctx, id: inst.id, bounds: ref, children: resolveChildren(inst.children), following, ...within });
          const each = perSeededCopy(geo, def, values, (part, reseed, box) => run(part, reseed, { bounds: box, resolution: Math.max(box.width, box.height) * (scene.resolution ?? DEFAULT_RESOLUTION) || 1, following: ['randomseed'] }));
          geo = keepInner(geo, unseeded(each ?? perSolid(geo, inst, following, undefined, (geo, reseed) => run(geo, reseed)), inst.type));
          if (def.reframe || isCloneLike(inst, following)) {
            const nb = bounds(geo);
            if (nb.width > 0 || nb.height > 0) ref = nb;
          }
        }
        steps[i] = { key, geo, ref };
      }
      out.push(geo);
    });
    steps.length = scene.stack.length;
    return out;
  }

  function resolveChildren(children: ModifierInstance[] = []): ResolvedModifier[] {
    return children.map((c) => {
      const def = registry.get(c.type);
      if (!def) throw new Error(`svertik: unknown modifier "${c.type}"`);
      return { id: c.id, def, params: def.freeParams ? { ...(c.params ?? {}) } : resolveParams(def.params, c.params), enabled: c.enabled !== false, children: resolveChildren(c.children), ...(c.baked ? { baked: c.baked } : {}) };
    });
  }

  const evaluateStack = (input: StackInput) => evaluateStackSteps(input).at(-1)!;

  /**
   * A Wind is for the simulation after it. One put after a Rope or a Gravity, with no simulation left for it to
   * blow, is taken as if it were before the last of them: the order they were added in doesn't matter.
   */
  function airFirst(stack: ModifierInstance[]): ModifierInstance[] {
    const blown = stack.reduce((last, inst, i) => (inst.enabled !== false && (inst.type === 'rope' || inst.type === 'gravity') ? i : last), -1);
    const after = blown < 0 ? [] : stack.slice(blown + 1), winds = after.filter((inst) => inst.type === 'wind' && inst.enabled !== false);
    if (!winds.length || after.some((inst) => inst.enabled !== false && CARRIED.has(inst.type))) return stack;
    return [...stack.slice(0, blown), ...winds, stack[blown]!, ...after.filter((inst) => !winds.includes(inst))];
  }

  /**
   * A stack applied to a geometry with its reference box (for objects and groups).
   * With `memo`, it keeps each step's result: if the starting geometry is the same and the first
   * effects haven't changed, they are reused (animating the last of the stack doesn't redo the ones above).
   * A step that looks at another object is not reused (the other may have changed).
   */
  function runStack(geo: Geometry, stack: ModifierInstance[], ref: Bounds, resolution: number, target?: TargetLookup, memo?: StepMemo, refs?: StackRefs, trail?: TrailLookup, history?: (inst: ModifierInstance) => HistoryLookup | undefined, rebuild?: (params: Record<string, number>, weight?: number, from?: Record<string, number>) => Geometry | null, alternatives?: { sources: Geometry[]; seed: number }): Geometry {
    // Subdivision follows the reference box, which changes after an effect that reframes (a Clone grid): a
    // deformer after it bends at the scale of the whole grid, so tiny copies must not be cut at the source's scale.
    stack = airFirst(stack);
    let res = Math.max(ref.width, ref.height) * resolution || 1;
    let reuse = !!memo && memo.base === geo && memo.resolution === resolution;
    if (memo && !reuse) Object.assign(memo, { base: geo, resolution, steps: [] });
    const firstClone = stack.findIndex(inst => (inst.type === 'clone' || inst.type === 'clone3d') && inst.enabled !== false);
    // In a stack marked final, an effect is so if nothing after it reads its geometry as shapes: no mask, and
    // after it only filters and effects that take what a renderer was left (`batches`).
    // (A flat Clone 3D is a Clone for what comes after it.)
    const after = (i: number) => stack.slice(i + 1).filter((other) => other.enabled !== false).map((other) => other.type);
    const typeOf = (inst: ModifierInstance, i: number) => (inst.type === 'clone3d' && isCloneLike(inst, after(i)) ? 'clone' : inst.type);
    const isFinal = (inst: ModifierInstance, i: number) => !!inst.final && stack.every((other, j) => {
      if (other === inst || other.enabled === false) return true;
      const def = registry.get(other.type);
      return !def?.mask && (j < i || def?.kind === 'filter' || !!def?.batches || !!def?.batchesOf?.includes(typeOf(inst, i)));
    });
    const isLast = (inst: ModifierInstance, i: number) => isFinal(inst, i) && !inst.seeThrough && stack.slice(i + 1).every((other) => other.enabled === false || other.type === 'wind' || registry.get(other.type)?.kind === 'filter');
    stack.forEach((inst, i) => {
      if (refs) refs[inst.id] = inst.linked ? { ...ref, input: geo } : ref;
      const marked = () => { if (refs && inst.linked && geo.marks) refs[inst.id]!.marks = geo.marks; };
      const key = JSON.stringify([inst.id, inst.type, inst.enabled ?? true, inst.params ?? {}, inst.children ?? [], inst.scene ?? 0, inst.inWorld ?? false, inst.inSpace ?? false, inst.upright ?? false, inst.light ?? 0, inst.eachKey ?? inst.eachContext ?? 0, inst.eachOwn ?? 0, isFinal(inst, i), isLast(inst, i), inst.baked ?? 0, inst.seeThrough ?? false]);
      const cached = memo?.steps[i];
      // A step that looked at other objects is reused while they look the same (a Clone on a hidden shape).
      const same = (deps: [string, number][] | undefined) => !!deps && !!target?.fingerprint && deps.every(([id, h]) => target.fingerprint!(id) === h);
      // (A quick draft made while adjusting is worked out properly once that ends.)
      if (reuse && cached && cached.key === key && (!cached.dynamic || same(cached.deps)) && !(cached.drafted && !interaction.adjusting)) {
        geo = cached.geo;
        marked();
        ref = cached.ref;
        res = Math.max(ref.width, ref.height) * resolution || 1;
        return;
      }
      // (Its own values are being dragged and it is slow: as it was until they are let go.)
      if (reuse && cached && interaction.adjusting && cached.key !== key && cached.key.startsWith(JSON.stringify([inst.id, inst.type, inst.enabled ?? true]).slice(0, -1) + ',')) {
        const wait = registry.get(inst.type)?.onRelease ?? (cached.took ?? 0) > SLOW;
        if (wait) {
          memo!.steps[i] = { ...cached, drafted: true };
          geo = cached.geo;
          marked();
          ref = cached.ref;
          res = Math.max(ref.width, ref.height) * resolution || 1;
          return;
        }
      }
      reuse = false;
      const begun = performance.now();
      let dynamic = false, drafted = false;
      // Fingerprints of the objects this step looks at; dropped when it also reads the past (it can't be reused).
      let deps: [string, number][] | undefined = [];
      const look = target && ((id: string, paint?: boolean) => {
        dynamic = true;
        // (Kept with the mark the lookup gives a painted reference, so checking it again sees the paint too.)
        if (deps && target.fingerprint) deps.push([paint ? id + '\u0001' : id, target.fingerprint(id, paint)]); else deps = undefined;
        return target(id, paint);
      }) as ModifierContext['target'];
      // (What an effect keeps of its own by what another object looks like: a lookup as any other, for reuse.)
      if (look && target?.fingerprint) look.fingerprint = (id, paint) => {
        dynamic = true;
        const now = target.fingerprint!(id, paint);
        deps?.push([paint ? id + '\u0001' : id, now]);
        return now;
      };
      if (look && target?.variant) look.variant = (id, salt) => {
        dynamic = true;
        if (deps && target.fingerprint) deps.push([id + '\u0001', target.fingerprint(id, true)]); else deps = undefined;
        return target.variant!(id, salt);
      };
      if (look && target?.space) look.space = (id) => {
        dynamic = true;
        if (deps && target.fingerprint) deps.push([id, target.fingerprint(id)]); else deps = undefined;
        return target.space!(id);
      };
      if (look && target?.input) look.input = (id, effect) => {
        dynamic = true;
        const from = inputRef(id, effect);
        if (deps && target.fingerprint) deps.push([from, target.fingerprint(from)]); else deps = undefined;
        return target.input!(id, effect);
      };
      const past: TrailLookup | undefined = trail && ((...args) => ((dynamic = true), (deps = undefined), trail(...args)));
      if (inst.enabled !== false) {
        const def = registry.get(inst.type);
        if (!def) throw new Error(`svertik: unknown modifier "${inst.type}"`);
        if (def.kind !== 'filter' && !def.mask) {
          // What depends on its past is redone every time (the past can change without its input changing).
          // (A baked simulation has no past to read, but its hits are told at the scene's time.)
          const own = def.history && !(inst.baked && bakedMotion(inst.baked)?.hits.length === 0) ? history?.(inst) : undefined;
          if (own) dynamic = true, deps = undefined;
          const copySource = alternatives && i === firstClone ? (() => {
            const prepared = new Map<number, Geometry>();
            return (index: number) => {
              const pick = Math.floor(rng(alternatives.seed + index * 7919)() * alternatives.sources.length);
              if (!prepared.has(pick)) {
                const source = alternatives.sources[pick]!;
                prepared.set(pick, runStack(source, stack.slice(0, i), bounds(source), resolution, target, undefined, undefined, trail, history));
              }
              return prepared.get(pick)!;
            };
          })() : undefined;
          const startedAt = stackProfile.on ? performance.now() : 0;
          interaction.drafted = false;
          const following = after(i);
          const values = resolveParams(def.params, inst.params);
          const run = (geo: Geometry, reseed?: number, within?: Partial<ModifierContext>) => def.apply(geo, reseedParams(def.params, values, reseed), { id: inst.id, ...(inst.baked ? { baked: inst.baked } : {}), ...(inst.linked ? { linked: inst.linked } : {}), bounds: ref, resolution: res, copySource, target: look, trail: past, children: resolveChildren(inst.children), history: own, ...(inst.scene ? { scene: inst.scene } : {}), ...(inst.inWorld ? { inWorld: true } : {}), ...(inst.inSpace ? { inSpace: true } : {}), ...(inst.upright ? { upright: true } : {}), ...(inst.light ? { light: inst.light } : {}), ...(isFinal(inst, i) ? { final: true } : {}), ...(inst.seeThrough ? { seeThrough: true } : {}), following, ...(isLast(inst, i) ? { last: true } : {}), ...((inst.type === 'clone' || inst.type === 'keep' || inst.type === 'sort') && inst.eachOwn ? { expressions: inst.eachContext, perElement: inst.eachOwn } : {}), ...((inst.type === 'field' || inst.type === 'range' || inst.type === 'stagger') && rebuild ? { rebuild } : {}), ...(inst.type === 'each' || inst.type === 'event' || (inst.type === 'clone3d' && inst.eachContext) ? { expressions: inst.eachContext, ...((inst.type === 'each' || inst.type === 'clone3d') && inst.eachKey !== undefined ? { expressionsKey: inst.eachKey } : {}), ...(inst.eachOwn ? { perElement: inst.eachOwn } : {}), ...(rebuild ? { rebuild } : {}) } : {}) , ...within });
          const each = perSeededCopy(geo, def, values, (part, reseed, box) => run(part, reseed, { bounds: box, resolution: Math.max(box.width, box.height) * resolution || 1, following: ['randomseed'], final: undefined, last: undefined }));
          geo = keepInner(geo, unseeded(each ?? perSolid(geo, inst, following, inst.light, (geo, reseed) => run(geo, reseed)), inst.type));
          drafted = interaction.drafted;
          if (stackProfile.on) stackProfile.add(inst.id, inst.type, performance.now() - startedAt);
          if (def.reframe || typeOf(inst, i) === 'clone') {
            const b = bounds(geo);
            if (b.width > 0 || b.height > 0) {
              ref = b;
              res = Math.max(ref.width, ref.height) * resolution || 1;
            }
          }
        }
      }
      marked();
      if (memo) memo.steps[i] = { key, geo, dynamic, ref, ...(dynamic && deps ? { deps } : {}), ...(drafted ? { drafted } : {}), took: performance.now() - begun };
    });
    // Mask is a post-process, even when it precedes Clone in the stack.
    const lastMask = [...stack].reverse().find(inst => inst.enabled !== false && registry.get(inst.type)?.mask && inst.params?.source);
    if (lastMask) {
      const def = registry.get(lastMask.type)!;
      geo = keepInner(geo, def.apply(geo, resolveParams(def.params, lastMask.params), { bounds: ref, resolution: res, target, trail, children: [] }));
    }
    if (memo) memo.steps.length = stack.length;
    if (refs) refs[''] = ref;
    return geo;
  }
  /**
   * The filters of a stack (the active ones, in order): how far they reach in total and how to write their
   * chained primitives once it is known where the object is.
   */
  function filtersOf(stack: ModifierInstance[]): FilterChain | null {
    // (Nested in a filter, deformers count too: they are for its picture. Halo's.)
    const listed = (all: ModifierInstance[], nested = false): ChainFilter[] =>
      all.flatMap((inst) => {
        const def = registry.get(inst.type);
        return inst.enabled !== false && (def?.kind === 'filter' || (nested && def?.kind === 'deformer')) ? [{ def, params: resolveParams(def.params, inst.params) as Record<string, unknown>, children: listed(inst.children ?? [], true) }] : [];
      });
    const filters = listed(stack);
    // Halo › Hide object is the object's: one Halo that hides it hides it for all of them.
    if (filters.some((f) => f.def.type === 'halo' && f.params.hide === true)) for (const f of filters) if (f.def.type === 'halo') f.params.hide = true;
    return chainFrom(filters);
  }

  /** The mask of a stack (the last active one), with its parameters. */
  function maskOf(stack: ModifierInstance[]): { source: string; mode: string; invert: boolean; whole: boolean } | null {
    let out: { source: string; mode: string; invert: boolean; whole: boolean } | null = null;
    for (const inst of stack) {
      const def = registry.get(inst.type);
      if (inst.enabled === false || !def?.mask) continue;
      const p = resolveParams(def.params, inst.params) as Record<string, unknown>;
      if (p.source) out = { source: String(p.source), mode: String(p.mode ?? 'shape'), invert: !!p.invert, whole: !!p.whole };
    }
    return out;
  }

  /** Filters and masks: they apply after the geometry, and leave it as it is. */
  const passive = (inst: ModifierInstance) => { const def = registry.get(inst.type); return def?.kind === 'filter' || !!def?.mask; };
  // What an effect's parameters say of other objects: its `node` and `nodes` values (all of them for an unknown effect),
  // but those it reads as drawn (`asDrawn`).
  const references = (inst: ModifierInstance): unknown[] => {
    const def = registry.get(inst.type);
    if (!def) return [inst.params];
    return Object.entries(def.params as Record<string, { type: string; asDrawn?: boolean }>).filter(([, spec]) => (spec.type === 'node' || spec.type === 'nodes') && !spec.asDrawn).map(([name]) => inst.params?.[name]);
  };
  // Every Seed of a stack moved by `salt` (an object drawn once per copy, each its own: Object Fill); null if it has none.
  const reseed = (stack: ModifierInstance[], salt: number): ModifierInstance[] | null => {
    let changed = false;
    const walk = (list: ModifierInstance[]): ModifierInstance[] => list.map((inst) => {
      const def = registry.get(inst.type);
      const seeds = def ? Object.entries(def.params as Record<string, { type: string; default?: unknown }>).filter(([, spec]) => spec.type === 'seed') : [];
      let params = inst.params;
      if (seeds.length && inst.enabled !== false) {
        params = { ...inst.params };
        for (const [name, spec] of seeds) {
          const own = Number(inst.params?.[name] ?? spec.default ?? 1);
          params[name] = ((Number.isFinite(own) ? own : 1) + salt * 7919) % 2147483647;
        }
        changed = true;
      }
      return { ...inst, params, ...(inst.children ? { children: walk(inst.children) } : {}) };
    });
    const out = walk(stack);
    return changed ? out : null;
  };
  const documents = createDocumentEvaluator(runStack, filtersOf, { maskOf, passive, references, reseed, locals: !!engineOptions.locals });
  // The past, for effects that read it (`history`): the scene at other times, with every stack cut right
  // before them (so they see their input, and don't ask for their own past again). Kept per time while the
  // scene, apart from its time, doesn't change: while playing, each frame adds one time at most.
  const cut = (stack: ModifierInstance[]) => {
    const i = stack.findIndex((m) => m.enabled !== false && registry.get(m.type)?.history);
    return i < 0 ? stack : stack.slice(0, i);
  };
  const pastDocuments = createDocumentEvaluator(runStack, filtersOf, { maskOf, passive, trails: false, cut });
  const pastCache = { key: '', at: new Map<number, { doc: DocumentResult; scene: SceneV1 }>() };
  const pastOf = (raw: SceneV1): PastScenes => {
    let key: string | undefined, scope: string | undefined;
    const { at: _now, ...base } = raw;
    // What identifies the scene apart from its time: the live pointer, clock, scroll and dt change on every
    // frame of Play without the scene changing (hashing them would start the past, and Physics, over each frame).
    const { pointer: _pointer, runtime: _runtime, pokes: _pokes, bursts: _bursts, drags: _drags, sweeps: _sweeps, ...authored } = base;
    let sampled: SceneV1 | undefined;
    const atZero = () => (sampled ??= sampleScene(authored as SceneV1, 0));
    return {
      // Animated values count at time 0: the editor writes the current ones into the scene as it plays.
      key: () => (key ??= hashText(JSON.stringify(atZero(), (k, v) => (k === 'at' ? undefined : v)))),
      // Runtime copies (`since`) left out too: a click doesn't change it, an edit does.
      scope: () => (scope ??= hashText(JSON.stringify(atZero(), (k, v) => (k === 'at' ? undefined : Array.isArray(v) && k === 'children' ? v.filter((n: { since?: number }) => n?.since === undefined) : v)))),
      at(t) {
        const k = this.key();
        if (pastCache.key !== k) pastCache.key = k, pastCache.at.clear();
        let hit = pastCache.at.get(t);
        if (!hit) {
          const then = expandCompositions(evaluateSceneExpressions(withoutUnborn({ ...sampleScene(base as SceneV1, t), at: t }), { defaults }), registry);
          hit = { doc: pastDocuments.evaluate(then), scene: then };
          pastCache.at.set(t, hit);
          if (pastCache.at.size > 2000) pastCache.at.delete(pastCache.at.keys().next().value!);
        }
        return hit;
      },
    };
  };
  const usesHistory = (scene: SceneV1) => {
    const types = new Set([...registry.values()].filter((d) => d.history).map((d) => d.type));
    if (!types.size) return false;
    const text = JSON.stringify(scene);
    return [...types].some((t) => text.includes(`"type":"${t}"`));
  };
  /** A short fingerprint of a long text (FNV-1a). */
  const hashText = (text: string) => {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h >>> 0).toString(36) + ':' + text.length;
  };
  /** Parameters with a default formula (`defaultExpr`, a Time that follows scene.time) that a scene leaves out. */
  const defaultExpressions = new Map<string, [string, string, number, [string, number, number][]][]>();
  for (const def of registry.values()) {
    const list = Object.entries(def.params as Record<string, import('./modifier').ParamSpec>).flatMap(([name, spec]) => spec.type === 'number' && spec.defaultExpr ? [[name, spec.defaultExpr, spec.default, Object.entries(spec.idleWhen ?? {}).map(([other, value]) => [other, value, (def.params as Record<string, { default?: unknown }>)[other]?.default as number])] as [string, string, number, [string, number, number][]]] : []);
    if (list.length) defaultExpressions.set(def.type, list);
  }
  const withDefaultExpressions = (scene: SceneV1): SceneV1 => {
    if (!defaultExpressions.size) return scene;
    let changed = false;
    const stack = (list: ModifierInstance[]): ModifierInstance[] => {
      let out: ModifierInstance[] | null = null;
      list.forEach((m, i) => {
        const wanted = defaultExpressions.get(m.type)?.filter(([name, , , idle]) => m.params?.[name] === undefined && !(idle.length && idle.every(([other, value, standard]) => (m.params?.[other] ?? standard) === value))) ?? [];
        const children = m.children?.length ? stack(m.children) : m.children;
        if (!wanted.length && children === m.children) return;
        out ??= list.slice();
        out[i] = { ...m, params: { ...m.params, ...Object.fromEntries(wanted.map(([name, $expr, fallback]) => [name, { $expr, fallback }])) }, ...(children ? { children } : {}) };
      });
      if (out) changed = true;
      return out ?? list;
    };
    const nodes = (list: SceneNode[]): SceneNode[] => {
      let out: SceneNode[] | null = null;
      list.forEach((n, i) => {
        const s = n.stack?.length ? stack(n.stack) : n.stack;
        const children = n.children?.length ? nodes(n.children) : n.children;
        const composition = n.kind === 'group' && n.composition ? withDefaultExpressions(n.composition.scene) : undefined;
        if (s === n.stack && children === n.children && (!composition || composition === (n as GroupNode).composition!.scene)) return;
        out ??= list.slice();
        out[i] = { ...n, stack: s, ...(children ? { children } : {}), ...(composition ? { composition: { ...(n as GroupNode).composition!, scene: composition } } : {}) } as SceneNode;
      });
      if (out) changed = true;
      return out ?? list;
    };
    const objects = nodes(scene.objects);
    return changed ? { ...scene, objects } : scene;
  };
  // smooth() and spring() remember the last frame here: only this frame-by-frame evaluation writes it.
  const memory = createExpressionMemory();
  // Default values by type, for `this.name` formulas that read a parameter the scene leaves unset.
  const defaultsCache = new Map<string, Record<string, unknown> | undefined>();
  const defaults: ParamDefaults = (owner, type) => {
    const key = `${owner}:${type}`;
    if (!defaultsCache.has(key)) {
      const schema = owner === 'shape' ? shapeRegistry.get(type)?.params : registry.get(type)?.params;
      defaultsCache.set(key, schema ? resolveParams(schema) as Record<string, unknown> : undefined);
    }
    return defaultsCache.get(key);
  };
  const evaluateDocument = (scene: SceneV1) => {
    // Copies born at runtime are filtered before compositions expand (expansion drops their birth time).
    const raw = withoutUnborn(withDefaultExpressions(withBakes(scene)));
    const resolved = expandCompositions(evaluateSceneExpressions(raw, { memory, defaults }), registry);
    const doc = documents.evaluate(resolved, usesHistory(raw) ? pastOf(raw) : undefined);
    let guides: EffectGuide[] | undefined;
    return { ...doc, guides: () => (guides ??= effectGuides(resolved, doc.nodes, registry, doc)) };
  };
  const flat = (scene: SceneV1) => evaluateDocument(scene).geometry;

  return {
    evaluateStack,
    evaluateStackSteps,
    evaluateDocument,
    toSVG: (scene, options) => toSVG(flat(scene), options),
    mount(svg, scene, options) {
      // The last thing painted (to know where each object is: "follow" needs it).
      let last: DocumentResult | null = null;
      const paint = (s: SceneV1) => {
        last = evaluateDocument(s);
        renderInto(svg, last.geometry, options);
      };
      paint(scene);
      return { update: paint, doc: () => last };
    },
  };
}
