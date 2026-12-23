import { createImpactAudio } from './impact-audio';
import { createMouseInstances, type MouseEventKind } from './mouse';
import { adaptedDocument, neutralPointer, neutralRuntime, sceneDuration, VIEWPORT_ASPECT, viewportFit, type SceneBurst, type SceneDrag, type ScenePoke, type SceneSweep, type ScenePointer, type SceneRuntime } from './scene';
// Interactions: something happens (the pointer enters or leaves an object, a click, the drawing scrolls
// into view) and svertik does something:
// - tween: a value goes to another with its duration and curve, and comes back (on leave, or the next click);
// - play: the timeline runs a segment (on enter, forwards; on leave, back; click: from the start);
// - seed: a new seed for an effect (a different Glitch or Damage on each click);
// - toggle: turns an effect on or off;
// - follow (with the "pointer" trigger): a value follows the pointer while it is over the drawing: an
//   object's position or an effect's point goes under the pointer; a number runs from `range[0]` to
//   `range[1]` depending on where the pointer is in the document (across or down). `duration`: the lag (s).
//   On leave, it goes back to its place (unless `stay`).
// `createPlayer` puts this together with the timeline: exported code and the editor's Play mode use it.
import { ease, lerpValue, readTarget, sampleScene, writeTarget, type Ease, type Track } from './animation';
import { sceneHasExpressions } from './expression';
import type { DocumentResult, SceneNode, SceneV1 } from './document';
import type { Shape } from './geometry';
import { apply as applyMat, invert } from './matrix';
import type { Engine } from './engine';
import { mountCanvas, type ExternalPainter, type Renderer } from './canvas';
import { drawGuides } from './guides';

export type Trigger = 'hover' | 'click' | 'enter' | 'pointer';
export type Action = 'tween' | 'play' | 'seed' | 'toggle' | 'follow';

export interface Interaction {
  id: string;
  /** Object or group that fires it (a group, with any of its children). With "enter", the whole drawing. */
  node: string;
  trigger: Trigger;
  /** What it does (tween by default). */
  action?: Action;
  /** On what: the value (tween, seed) or the effect (toggle: node and modifier are enough). */
  target: Pick<Track, 'node' | 'on' | 'modifier' | 'param'>;
  /** tween: the value it goes to. */
  to: unknown;
  /** tween: segundos. */
  duration: number;
  ease?: Ease;
  /** play: the timeline segment, in seconds [from, to]. */
  segment?: [number, number];
  /** follow: which pointer axis counts (for a point or the position, `both`: both). */
  axis?: 'x' | 'y' | 'both';
  /** follow, on a number: the value with the pointer at one edge of the document and at the other. */
  range?: [number, number];
  /** follow: when the pointer leaves, it stays where it was (otherwise it goes back to its place). */
  stay?: boolean;
}

interface State {
  /** tween and toggle: 0 = at rest, 1 = at its target (toggle jumps). */
  progress: number;
  /** Where it is heading: 1 (to the target) or -1 (back). */
  dir: 1 | -1;
  /** seed: the seed set by the interaction. */
  seed?: number;
  /** play: the playhead and where it is heading. */
  head?: number;
  goal?: number;
  /** follow: the current value and where it is heading (`rest`: back to its place). */
  value?: unknown;
  aim?: unknown;
}

const actionOf = (it: Interaction): Action => it.action ?? 'tween';

/** follow: the value at rest (the scene's). The position, as [x, y]. */
function restOf(scene: SceneV1, it: Interaction): unknown {
  if (it.target.on === 'node' && it.target.param === 'position') {
    return [Number(readTarget(scene, { ...it.target, param: 'x' }) ?? 0), Number(readTarget(scene, { ...it.target, param: 'y' }) ?? 0)];
  }
  return readTarget(scene, it.target);
}
function writeFollow(scene: SceneV1, it: Interaction, v: unknown) {
  if (it.target.on === 'node' && it.target.param === 'position' && Array.isArray(v)) {
    writeTarget(scene, { ...it.target, param: 'x' }, v[0]);
    writeTarget(scene, { ...it.target, param: 'y' }, v[1]);
  } else writeTarget(scene, it.target, v);
}
const isPair = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'number');

/** State of a scene's interactions: it is told about events and gives the scene of the moment. */
export function createInteractions(getScene: () => SceneV1) {
  const states = new Map<string, State>();
  const parents = () => {
    const map = new Map<string, string | null>();
    const walk = (nodes: SceneNode[], parent: string | null) => {
      for (const n of nodes) {
        map.set(n.id, parent);
        if (n.children?.length) walk(n.children, n.id);
      }
    };
    walk(getScene().objects, null);
    return map;
  };
  /** Is the touched object the interaction's, or inside it? */
  const hits = (interaction: Interaction, hit: string, up: Map<string, string | null>) => {
    for (let id: string | null | undefined = hit; id; id = up.get(id)) if (id === interaction.node) return true;
    return false;
  };
  const list = () => getScene().interactions ?? [];
  const stateOf = (it: Interaction) => {
    let st = states.get(it.id);
    if (!st) states.set(it.id, (st = { progress: 0, dir: -1 }));
    return st;
  };

  /** What an interaction does when fired (forward) or undone (pointer leaves, another click). */
  function fire(it: Interaction, forward: boolean, restart = false) {
    const st = stateOf(it);
    const act = actionOf(it);
    if (act === 'seed') {
      if (forward) st.seed = 1 + Math.floor(Math.random() * 9999);
      return;
    }
    if (act === 'play') {
      const [a, b] = it.segment ?? [0, getScene().animation?.duration ?? 0];
      if (restart) st.head = a;
      st.head ??= a;
      st.goal = forward ? b : a;
      return;
    }
    st.dir = forward ? 1 : -1;
    if (act === 'toggle') st.progress = forward ? 1 : 0;
  }

  /** follow: where the value goes with the pointer at `q` (in the document), depending on what follows. */
  function aimOf(it: Interaction, q: [number, number], doc: DocumentResult, up: Map<string, string | null>): unknown {
    const scene = getScene();
    const rest = restOf(scene, it);
    const axis = it.axis ?? 'both';
    const keep = (p: [number, number]): [number, number] =>
      isPair(rest) ? [axis === 'y' ? rest[0] : p[0], axis === 'x' ? rest[1] : p[1]] : p;
    const t = it.target;
    if (t.on === 'node' && t.param === 'position') {
      // In its group's coordinates (if any): its centre, under the pointer.
      const parent = up.get(t.node);
      const m = parent ? doc.nodes.get(parent)?.matrix : null;
      const p = m ? applyMat(invert(m), q) : q;
      return keep([p[0], p[1]]);
    }
    if (isPair(rest)) {
      // A point of an effect (fractions of the box the effect measures on): under the pointer.
      const info = doc.nodes.get(t.node);
      if (!info) return rest;
      const box = (t.modifier && info.refs?.[t.modifier]) || info.bounds;
      const local = applyMat(invert(info.matrix), q);
      const f = (v: number, a: number, w: number) => Math.round(((v - a) / (w || 1)) * 1000) / 1000;
      return keep([f(local[0], box.x, box.width), f(local[1], box.y, box.height)]);
    }
    // A number: from range[0] to range[1] across (or down) the document.
    const [vx, vy, vw, vh] = doc.geometry.viewBox;
    const k = Math.max(0, Math.min(1, axis === 'y' ? (q[1] - vy) / (vh || 1) : (q[0] - vx) / (vw || 1)));
    const [a, b] = it.range ?? [0, 1];
    return a + (b - a) * k;
  }

  return {
    /** The pointer over the drawing (in document coordinates), or null if it left. For "follow". */
    pointer(q: [number, number] | null, doc: DocumentResult | null) {
      const up = parents();
      for (const it of list()) {
        if (it.trigger !== 'pointer' || actionOf(it) !== 'follow') continue;
        const st = stateOf(it);
        if (q && doc) st.aim = aimOf(it, q, doc, up);
        else if (!it.stay) st.aim = 'rest';
      }
    },
    /** An event on object `hit` (the id of the touched shape). "view": the drawing scrolls into view. */
    event(kind: 'enter' | 'leave' | 'click' | 'view', hit: string | null) {
      const up = parents();
      for (const it of list()) {
        if (it.trigger === 'enter') {
          if (kind === 'view') fire(it, true, true);
        } else if (it.trigger === 'hover' && kind !== 'click' && kind !== 'view') {
          if (kind === 'enter' && hit && hits(it, hit, up)) fire(it, true);
          if (kind === 'leave' && (!hit || !hits(it, hit, up))) fire(it, false);
        } else if (it.trigger === 'click' && kind === 'click' && hit && hits(it, hit, up)) {
          const act = actionOf(it);
          // Click: tween and toggle alternate; play starts over; seed, a new one each time.
          if (act === 'play' || act === 'seed') fire(it, true, true);
          else fire(it, stateOf(it).dir !== 1);
        }
      }
    },
    /** Advances `dt` seconds. Returns whether something is still moving. */
    step(dt: number): boolean {
      let moving = false;
      for (const it of list()) {
        const st = states.get(it.id);
        if (!st) continue;
        const act = actionOf(it);
        if (act === 'play' && st.head !== undefined && st.goal !== undefined && st.head !== st.goal) {
          const d = st.goal - st.head;
          st.head = Math.abs(d) <= dt ? st.goal : st.head + Math.sign(d) * dt;
          moving = true;
        } else if (act === 'follow') {
          if (st.aim === undefined) continue;
          const goal = st.aim === 'rest' ? restOf(getScene(), it) : st.aim;
          const from = st.value ?? restOf(getScene(), it);
          // Lag: gets a little closer every frame (exponential: independent of the fps).
          const k = it.duration > 0 ? 1 - Math.exp(-dt / it.duration) : 1;
          const next = lerpValue(from, goal, k);
          const close = isPair(next) && isPair(goal) ? Math.hypot(next[0] - goal[0], next[1] - goal[1]) < 1e-3 : typeof next === 'number' && typeof goal === 'number' ? Math.abs(next - goal) < 1e-3 : true;
          if (close) {
            st.value = st.aim === 'rest' ? undefined : goal;
            if (st.aim === 'rest') st.aim = undefined;
            else moving = moving || st.value !== from;
          } else {
            st.value = next;
            moving = true;
          }
        } else if (act === 'tween') {
          const next = Math.max(0, Math.min(1, st.progress + (st.dir * dt) / Math.max(0.001, it.duration)));
          if (next !== st.progress) moving = true;
          st.progress = next;
        }
      }
      return moving;
    },
    /** The playhead "play" interactions ask for (the last one that moved), or null. */
    playhead(): number | null {
      let head: number | null = null;
      for (const it of list()) {
        const st = states.get(it.id);
        if (actionOf(it) === 'play' && st?.head !== undefined) head = st.head;
      }
      return head;
    },
    /** The scene with the interactions' values on top (a copy if needed). */
    apply(scene: SceneV1): SceneV1 {
      const touched = list().filter((it) => {
        const st = states.get(it.id);
        if (!st) return false;
        const act = actionOf(it);
        return act === 'seed' ? st.seed !== undefined : act === 'play' ? false : act === 'follow' ? st.value !== undefined : st.progress > 0;
      });
      if (!touched.length) return scene;
      const out = scene === getScene() ? (structuredClone(scene) as SceneV1) : scene;
      for (const it of touched) {
        const st = states.get(it.id)!;
        const act = actionOf(it);
        if (act === 'follow') writeFollow(out, it, st.value);
        else if (act === 'seed') writeTarget(out, it.target, st.seed);
        else if (act === 'toggle') toggleEnabled(out, it.target.node, it.target.modifier);
        else writeTarget(out, it.target, lerpValue(readTarget(out, it.target), it.to, ease(it.ease ?? 'ease-out', st.progress)));
      }
      return out;
    },
    /** Is any interaction away from rest? */
    isActive(): boolean {
      return list().some((it) => {
        const st = states.get(it.id);
        return !!st && (st.progress > 0 || st.seed !== undefined || st.head !== undefined || st.value !== undefined);
      });
    },
    reset() {
      states.clear();
    },
  };
}

/** toggle: flips the effect's state (on ↔ off). */
function toggleEnabled(scene: SceneV1, nodeId: string, modifier: string | undefined) {
  const find = (nodes: SceneNode[]): SceneNode | null => {
    for (const n of nodes) {
      if (n.id === nodeId) return n;
      if (n.children?.length) {
        const r = find(n.children);
        if (r) return r;
      }
    }
    return null;
  };
  const n = find(scene.objects);
  const walk = (list: SceneNode['stack']): boolean => {
    for (const m of list) {
      if (m.id === modifier) {
        m.enabled = m.enabled === false;
        return true;
      }
      if (m.children && walk(m.children)) return true;
    }
    return false;
  };
  if (n) walk(n.stack ?? []);
}

/** The shape: the scene object id (data-node) of an element. */
const nodeOfEl = (el: EventTarget | null) => ((el as Element | null)?.closest?.('[data-node]')?.getAttribute('data-node')) ?? null;
const nodeOf = (e: Event) => nodeOfEl(e.target);

/**
 * Plays a scene in an <svg>: its timeline (looping or once; or only through "play" interactions if it
 * has no autoplay) and its interactions. With "reduced motion", no transitions: everything jumps to its end.
 * The timeline advances at the scene's fps (30 by default): on a 120 Hz screen the same frame isn't
 * computed four times. `onFrame` gets how long each computed frame took (to measure).
 */
export interface PlayerOptions {
  /** `pointer`: the live pointer (see `pointer` below), when it is being tracked. */
  onFrame?: (info: { ms: number; t: number; pointer?: ScenePointer; runtime?: SceneRuntime; painted: 'svg' | 'gl'; /** Shapes drawn in the frame (clones and Mouse copies included). */ shapes: number }) => void;
  /**
   * Track the pointer for `onFrame` even if no formula reads `scene.mouse.*` (a debug panel does): `true`, or a
   * function that says when (it is asked on every pointer event, so a hidden panel costs no repaints). While it
   * is on, `onFrame` also gets `runtime` (frame time, scroll, density, clock).
   */
  pointer?: boolean | (() => boolean);
  /** Who paints: `svg` (default, live SVG elements) or `gl` (the `painter` given, on its own canvas over the stage). */
  renderer?: Renderer;
  /** What paints with `renderer: 'gl'` (svertikGL; see ExternalPainter). */
  painter?: ExternalPainter;
  /** Starts silent (Event › Sound); `setMuted` changes it. */
  muted?: boolean;
}

/** Whether a scene (or a composition in it) has a Sound anywhere: only then is the audio set up. */
export function hasSound(scene: SceneV1): boolean {
  const inStack = (stack: { type: string; children?: unknown[] }[] | undefined): boolean => (stack ?? []).some((m) => m.type === 'sound' || inStack(m.children as never));
  const inNodes = (nodes: SceneNode[]): boolean => nodes.some((n) => inStack(n.stack as never) || inNodes(n.children ?? []) || (n.kind === 'group' && !!n.composition && hasSound(n.composition.scene)));
  return inNodes(scene.objects);
}

export function createPlayer(engine: Engine, svg: SVGSVGElement, scene: SceneV1, options: PlayerOptions = {}) {
  // Seed on load: this visit's own seed, before anything reads the scene.
  if (scene.seedOnLoad) scene = { ...scene, seedGenerator: Math.floor(Math.random() * 1_000_000) };
  // Sound (Event › Sound): set up only for scenes that make some.
  const audio = hasSound(scene) ? createImpactAudio() : null;
  if (audio) { audio.muted = !!options.muted; audio.volume = Math.max(0, Math.min(1, scene.volume ?? 1)); }
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const inter = createInteractions(() => scene);
  const mouse = createMouseInstances(scene);
  let mouseDirty = false;
  // Clicks on bodies of a Physics with Poke: kept on scene time, like Mouse copies in a group (going back
  // before one forgets it).
  const pokesOn = (() => { const text = JSON.stringify(scene); return text.includes('"type":"physics"') && (text.includes('"poke":') || text.includes('"burst":') || text.includes('"drag":true')); })();
  let pokes: ScenePoke[] = [];
  // Double-clicks that burst a body (Physics with Burst), on scene time too.
  let bursts: SceneBurst[] = [];
  // Bodies dragged with the pointer (Drag & throw): the path on scene time, in document coordinates.
  let drags: SceneDrag[] = [];
  let poked: Event | null = null;
  // Hover push (a Physics with `push`): the pointer's recent path over the stage, on scene time.
  const sweepOn = (() => { const text = JSON.stringify(scene); return text.includes('"type":"physics"') && /"push":(\{|[1-9]|0\.\d*[1-9])/.test(text); })();
  let sweeps: SceneSweep[] = [];
  // `scene.mouse.*` formulas: the pointer is tracked only when the scene reads it, and repaints when it moves.
  const usesPointer = /scene\.mouse\./.test(JSON.stringify(scene));
  /** Is the pointer being followed right now (a formula reads it, or the host asked for it)? */
  const hostWants = () => (typeof options.pointer === 'function' ? options.pointer() : !!options.pointer);
  const wantsPointer = () => usesPointer || hostWants();
  const sceneText = JSON.stringify(scene);
  const usesClickMs = /scene\.mouse\.clickMs/.test(sceneText);
  // `scene.dt`, `scene.scroll`, `scene.pixelRatio`, `scene.clock.*`: supplied by the player each frame it is used.
  const usesClock = /scene\.clock\./.test(sceneText), usesScroll = /scene\.scroll/.test(sceneText);
  const usesRuntime = /scene\.(dt|scroll|pixelRatio|clock\.|device\.)/.test(sceneText);
  const usesDevice = /scene\.device\./.test(sceneText);
  const wantsRuntime = () => usesRuntime || hostWants();
  const runtimeNow: SceneRuntime = neutralRuntime(scene);
  let clickAt = 0;
  const pointerNow: ScenePointer = neutralPointer(scene);
  let pointerDirty = false;
  let downAt = 0;
  let rightAt = 0;
  let lastMoveAt = 0;
  let lastPos: [number, number] | null = null;
  /** Velocity or a held button keep changing without events: the loop must keep painting. */
  const pointerBusy = () => wantsPointer() && (pointerNow.down === 1 || pointerNow.rightDown === 1 || Math.abs(pointerNow.velX) > 0 || Math.abs(pointerNow.velY) > 0 || (pointerNow.clicks > 0 && (usesClickMs || hostWants())));
  /** Values that change every frame by themselves: the real clock. */
  const runtimeBusy = () => usesClock || (hostWants() && wantsRuntime());
  const anim = scene.animation?.infinite || scene.animation?.tracks.length || sceneHasExpressions(scene)
    ? scene.animation ?? { duration: sceneDuration(scene), loop: true, fps: 30, tracks: [] }
    : null;
  let autoplay = !!anim && anim.autoplay !== false;
  const originalAspectRatio = svg.getAttribute('preserveAspectRatio');
  const fit = viewportFit(scene);
  if (fit) svg.setAttribute('preserveAspectRatio', VIEWPORT_ASPECT[fit]);
  // Adapt: the document takes the <svg>'s shape on screen, so every frame is evaluated with that document
  // (its size, `scene.width`/`height`, the Physics bounds). It follows resizes.
  const measureAdapted = () => {
    if (fit !== 'adapt' || typeof svg.getBoundingClientRect !== 'function') return null;
    const r = svg.getBoundingClientRect();
    return adaptedDocument(scene, r.width, r.height);
  };
  let adapted = measureAdapted();
  const withDocument = (s: SceneV1): SceneV1 => (adapted ? { ...s, document: adapted } : s);
  const renderer = options.renderer ?? 'svg';
  const first = withDocument(anim ? sampleScene(scene, reduce && autoplay ? anim.duration : 0) : scene);
  const live: { update(s: SceneV1): void; doc(): DocumentResult | null; onCanvas?(): boolean; hit?(x: number, y: number): string | null; surface?(): HTMLCanvasElement | null; renderer?(): Renderer; setRenderer?(r: Renderer): void; destroy?(): void } =
    // Without a renderer option: the plain SVG mount. With one (even `svg`), the switchable one.
    options.renderer === undefined ? engine.mount(svg, first) : mountCanvas(engine, svg, first, renderer, undefined, options.painter);
  // Clip to the document: nothing outside it shows in Play (the stage lets drawing overflow, and Contain
  // leaves bands). A CSS inset on the <svg>, in its own pixels, from where the viewBox lands on screen; it
  // follows resizes and a changing viewBox. A painter's canvas already stops at the viewBox.
  const originalClip = svg.style.clipPath;
  // The scene's background, on the whole stage (Contain's bands too); Clip also clips it.
  const originalBackground = svg.style.background;
  if (scene.background) svg.style.background = scene.background;
  let clipKey = '';
  const clipToDocument = () => {
    if (!scene.clipToDocument || typeof svg.getScreenCTM !== 'function') return;
    const vb = svg.viewBox?.baseVal;
    const m = svg.getScreenCTM();
    const r = svg.getBoundingClientRect();
    if (!vb || !m || !r.width || !r.height) return;
    const x0 = m.a * vb.x + m.c * vb.y + m.e - r.left, y0 = m.b * vb.x + m.d * vb.y + m.f - r.top;
    const x1 = m.a * (vb.x + vb.width) + m.c * (vb.y + vb.height) + m.e - r.left, y1 = m.b * (vb.x + vb.width) + m.d * (vb.y + vb.height) + m.f - r.top;
    const px = (v: number) => `${Math.round(v * 100) / 100}px`;
    const key = `inset(${px(Math.min(y0, y1))} ${px(r.width - Math.max(x0, x1))} ${px(r.height - Math.max(y0, y1))} ${px(Math.min(x0, x1))})`;
    if (key !== clipKey) svg.style.clipPath = clipKey = key;
  };
  // Wire: the effects' guides (Bones' chain) over the drawing, redrawn with every frame and when Wire is
  // toggled (also while paused).
  const guides = () => drawGuides(svg, svg.classList.contains('wire') ? live.doc()?.guides?.() ?? null : null);
  let wireOn = svg.classList.contains('wire');
  const wireWatch = typeof MutationObserver === 'function' ? new MutationObserver(() => {
    const on = svg.classList.contains('wire');
    if (on !== wireOn) { wireOn = on; guides(); }
  }) : null;
  wireWatch?.observe(svg, { attributes: true, attributeFilter: ['class'] });
  guides();
  let lastViewBox = svg.getAttribute('viewBox');
  const resized = typeof ResizeObserver === 'function' && scene.clipToDocument ? new ResizeObserver(clipToDocument) : null;
  resized?.observe(svg);
  if (scene.clipToDocument && typeof window !== 'undefined') window.addEventListener('resize', clipToDocument);
  clipToDocument();
  /** The object under the pointer: the DOM knows it for SVG frames; a painter's frame is asked (see Mounted.hit). */
  const nodeAt = (e: MouseEvent) => (live.onCanvas?.() ? live.hit!(e.clientX, e.clientY) : nodeOf(e));
  let t0 = performance.now();
  let last = t0;
  let frame = 0;
  const fps = anim?.fps ?? 30;
  let shown: number | null = null;
  // Held (see `hold`): the frame on screen stays, nothing steps, and `resume` goes on from the same time.
  let heldAt: number | null = null;
  const clockAt = (now: number) => {
    let t = 0;
    if (anim && autoplay) {
      // A frame's timestamp can come from before the player started (rAF stamps the frame's start): never negative.
      const e = Math.max(0, (now - t0) / 1000);
      t = reduce ? anim.duration : anim.infinite ? e : anim.loop === false ? Math.min(e, anim.duration) : e % anim.duration;
    }
    // "play" interactions drive the playhead while they have one.
    const head = inter.playhead();
    if (anim && head !== null) t = head;
    // At the scene's pace: the time falls on its frame; if it's the same and nothing else moves, nothing is painted.
    if (anim) t = Math.min(anim.infinite ? Infinity : anim.duration, Math.floor(t * fps + 1e-6) / fps);
    return t;
  };
  const draw = (now: number) => {
    if (heldAt !== null) {
      frame = 0;
      return;
    }
    const dt = (now - last) / 1000;
    last = now;
    const moving = inter.step(reduce ? 1e6 : dt);
    const t = clockAt(now);
    if (wantsRuntime()) {
      const d = new Date();
      runtimeNow.dt = Math.min(dt, 1) || runtimeNow.dt;
      runtimeNow.hour = d.getHours(); runtimeNow.minute = d.getMinutes(); runtimeNow.second = d.getSeconds() + d.getMilliseconds() / 1000;
      runtimeNow.pixelRatio = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
      const el = typeof document !== 'undefined' ? document.documentElement : null;
      runtimeNow.scroll = el && el.scrollHeight > el.clientHeight ? Math.max(0, Math.min(1, (window.scrollY || el.scrollTop) / (el.scrollHeight - el.clientHeight))) : 0;
      if (runtimeBusy()) pointerDirty = true;
    }
    if (pointerBusy()) {
      if (pointerNow.clicks > 0) pointerNow.clickMs = now - clickAt;
      // The button held, the pointer coasting to a stop: values that change between events.
      if (pointerNow.down) pointerNow.downMs = now - downAt;
      if (pointerNow.rightDown) pointerNow.rightDownMs = now - rightAt;
      if (now - lastMoveAt > 50) {
        const decay = Math.exp(-dt / 0.1);
        pointerNow.velX = Math.abs(pointerNow.velX * decay) < 1 ? 0 : pointerNow.velX * decay;
        pointerNow.velY = Math.abs(pointerNow.velY * decay) < 1 ? 0 : pointerNow.velY * decay;
      }
      pointerDirty = true;
    }
    if (t !== shown || moving || mouseDirty || pointerDirty || mouse.active()) {
      const c0 = performance.now();
      const sampled = anim ? sampleScene(scene, t) : scene;
      const stepped = inter.apply(sampled);
      // The pointer goes on the frame before Mouse Instances read it, and on to whatever draws it.
      if (pokes.length) pokes = pokes.filter((poke) => poke.at <= t + 1e-6);
      if (bursts.length) bursts = bursts.filter((burst) => burst.at <= t + 1e-6);
      if (drags.length) drags = drags.filter((drag) => drag.points[0]!.at <= t + 1e-6);
      // Sweeps only push forward: the last second is all a frame needs (older ones were already applied).
      if (sweeps.length) sweeps = sweeps.filter((sample) => sample.at <= t + 1e-6 && sample.at >= t - 1);
      const withPokes = pokes.length || bursts.length || drags.length || sweeps.length ? { ...stepped, ...(pokes.length ? { pokes } : {}), ...(bursts.length ? { bursts } : {}), ...(drags.length ? { drags: drags.map((d) => ({ ...d, points: d.points.slice() })) } : {}), ...(sweeps.length ? { sweeps: sweeps.slice() } : {}) } : stepped;
      const framed = mouse.apply(usesPointer || usesRuntime ? { ...withPokes, ...(usesPointer ? { pointer: { ...pointerNow } } : {}), ...(usesRuntime ? { runtime: { ...runtimeNow } } : {}) } : withPokes, now / 1000);
      live.update(withDocument(framed));
      // Event › Sound: the notes whose time came.
      if (audio) { const played = live.doc(); if (played) audio.update(played.geometry, t); }
      if (wireOn) guides();
      if (scene.clipToDocument && svg.getAttribute('viewBox') !== lastViewBox) { lastViewBox = svg.getAttribute('viewBox'); clipToDocument(); }
      mouseDirty = false;
      pointerDirty = false;
      shown = t;
      options.onFrame?.({ ms: performance.now() - c0, t, painted: live.onCanvas?.() ? 'gl' : 'svg', shapes: live.doc()?.geometry.shapes?.length ?? 0, ...(wantsPointer() ? { pointer: { ...pointerNow } } : {}), ...(wantsRuntime() ? { runtime: { ...runtimeNow } } : {}) });
    }
    const keepGoing = (autoplay && !reduce && (anim!.infinite || anim!.loop !== false || t < anim!.duration)) || moving || mouse.active() || pointerBusy() || runtimeBusy();
    frame = keepGoing ? requestAnimationFrame(draw) : 0;
  };
  const wake = () => {
    if (!frame && heldAt === null) {
      last = performance.now();
      frame = requestAnimationFrame(draw);
    }
  };
  const readapt = () => {
    const next = measureAdapted();
    if (!next || (adapted && next.width === adapted.width && next.height === adapted.height)) return;
    adapted = next;
    mouseDirty = true;
    wake();
  };
  // Once the resize settles: new walls make a Physics recompute its world from the start.
  let readaptTimer: ReturnType<typeof setTimeout> | undefined;
  const adaptObserver = fit === 'adapt' && scene.document && typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => { clearTimeout(readaptTimer); readaptTimer = setTimeout(readapt, 150); })
    : null;
  adaptObserver?.observe(svg);
  const enter = (e: Event) => {
    if (live.onCanvas?.()) return;
    inter.event('enter', nodeOf(e));
    wake();
  };
  // On leaving a shape, what matters is where the pointer goes (another shape of the same object, or nothing).
  const leave = (e: PointerEvent) => {
    if (live.onCanvas?.()) return;
    inter.event('leave', nodeOfEl(e.relatedTarget));
    wake();
  };
  const click = (e: MouseEvent) => {
    inter.event('click', nodeAt(e));
    wake();
  };
  // On the canvas there are no elements to enter or leave: the pointer's moves say which object it is over.
  const touchable = new Set((scene.interactions ?? []).filter((it) => it.trigger !== 'enter' && it.trigger !== 'pointer').map((it) => it.node));
  let hovered: string | null = null;
  const hoverCanvas = (e: PointerEvent) => {
    if (!live.onCanvas?.()) return;
    const n = live.hit!(e.clientX, e.clientY);
    if (n === hovered) return;
    hovered = n;
    inter.event('leave', n);
    if (n) inter.event('enter', n);
    const surface = live.surface?.();
    if (surface) surface.style.cursor = n && touchable.has(n) ? 'pointer' : '';
    wake();
  };
  const leaveCanvas = () => {
    if (!live.onCanvas?.() || hovered === null) return;
    hovered = null;
    inter.event('leave', null);
    wake();
  };
  // "pointer": where the pointer is, in document coordinates (those of the <svg> viewBox).
  const move = (e: PointerEvent) => {
    const m = svg.getScreenCTM?.();
    if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    inter.pointer([p.x, p.y], live.doc());
    wake();
  };
  const out = () => {
    inter.pointer(null, null);
    wake();
  };
  /** `scene.mouse.*`: position (scene coordinates and 0–1 across the viewBox), speed, button and how long it was held. */
  const updatePointer = (e: MouseEvent) => {
    const m = svg.getScreenCTM?.();
    if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const now = performance.now();
    if (lastPos && now > lastMoveAt) {
      const dt = (now - lastMoveAt) / 1000;
      // A smoothed speed; a long pause means the pointer came back from somewhere else, not a fast move.
      if (dt < 0.2) {
        const k = 1 - Math.exp(-dt / 0.04);
        pointerNow.velX += ((p.x - lastPos[0]) / dt - pointerNow.velX) * k;
        pointerNow.velY += ((p.y - lastPos[1]) / dt - pointerNow.velY) * k;
      } else { pointerNow.velX = 0; pointerNow.velY = 0; }
    }
    lastPos = [p.x, p.y];
    lastMoveAt = now;
    const [vx, vy, vw, vh] = live.doc()?.geometry.viewBox ?? [0, 0, 1, 1];
    pointerNow.posX = p.x;
    pointerNow.posY = p.y;
    pointerNow.fracX = (p.x - vx) / (vw || 1);
    pointerNow.fracY = (p.y - vy) / (vh || 1);
    const down = e.buttons & 1 ? 1 : 0;
    if (down && !pointerNow.down) downAt = now;
    if (down || pointerNow.down) pointerNow.downMs = now - downAt;
    pointerNow.down = down;
    const right = e.buttons & 2 ? 1 : 0;
    if (right && !pointerNow.rightDown) rightAt = now;
    if (right || pointerNow.rightDown) pointerNow.rightDownMs = now - rightAt;
    pointerNow.rightDown = right;
    pointerNow.middleDown = e.buttons & 4 ? 1 : 0;
    pointerNow.inside = 1;
    if (wantsPointer()) pointerDirty = true;
  };
  const trackPointer = (e: PointerEvent) => { updatePointer(e); if (wantsPointer()) wake(); };
  const leavePointer = () => {
    if (pointerNow.down) pointerNow.downMs = performance.now() - downAt;
    if (pointerNow.rightDown) pointerNow.rightDownMs = performance.now() - rightAt;
    pointerNow.inside = 0;
    pointerNow.down = 0;
    pointerNow.rightDown = 0;
    pointerNow.middleDown = 0;
    if (wantsPointer()) { pointerDirty = true; wake(); }
  };
  const countClick = (e: MouseEvent) => {
    if (e.button !== 0) return;
    pointerNow.clicks++;
    pointerNow.clickMs = 0;
    clickAt = performance.now();
    if (wantsPointer()) { pointerDirty = true; wake(); }
  };
  // A right click: counted, and (when the scene reads the right button) the browser's menu is kept away.
  const readsRight = /scene\.mouse\.right/.test(sceneText);
  const countRight = (e: MouseEvent) => {
    pointerNow.rightClicks++;
    if (readsRight) e.preventDefault();
    if (wantsPointer()) { pointerDirty = true; wake(); }
  };
  const countWheel = (e: WheelEvent) => {
    pointerNow.wheel += e.deltaY / 100;
    if (wantsPointer()) { pointerDirty = true; wake(); }
  };
  const scrolled = () => { if (usesScroll || hostWants()) { pointerDirty = true; wake(); } };
  // `scene.device.*`: the phone's tilt, from the position it was held in when the sensor started (and again
  // after the screen turns). The axes follow the screen, so tilting right is right in portrait and landscape.
  let tiltRest: [number, number] | null = null;
  const screenAngle = () => (typeof screen !== 'undefined' && screen.orientation ? screen.orientation.angle : Number((globalThis as { orientation?: number }).orientation) || 0);
  const oriented = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null || !Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;
    const a = ((screenAngle() % 360) + 360) % 360;
    const [x, y] = a === 90 ? [e.beta, -e.gamma] : a === 180 ? [-e.gamma, -e.beta] : a === 270 ? [-e.beta, e.gamma] : [e.gamma, e.beta];
    tiltRest ??= [x, y];
    const unit = (v: number) => Math.max(-1, Math.min(1, v / 30));
    runtimeNow.tiltX = unit(x - tiltRest[0]);
    runtimeNow.tiltY = unit(y - tiltRest[1]);
    runtimeNow.deviceActive = 1;
    pointerDirty = true;
    wake();
  };
  const turned = () => { tiltRest = null; };
  let listeningTilt = false;
  const listenTilt = () => {
    if (listeningTilt || typeof window === 'undefined') return;
    listeningTilt = true;
    window.addEventListener('deviceorientation', oriented);
    window.addEventListener('orientationchange', turned);
  };
  // iOS asks for permission, and only from a tap: the first one on the drawing asks.
  type Permission = { requestPermission?: () => Promise<string> };
  const askTilt = () => {
    const ask = (globalThis as { DeviceOrientationEvent?: Permission }).DeviceOrientationEvent?.requestPermission;
    svg.removeEventListener('click', askTilt);
    if (!ask) return;
    ask().then((answer) => { if (answer === 'granted') listenTilt(); }, () => {});
  };
  const emit = (kind: MouseEventKind, e: MouseEvent) => {
    const m = svg.getScreenCTM?.();
    if (!m) return false;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const now = performance.now();
    // Mouse Instance formulas read scene.mouse.* at this event: bring it up to date first.
    if (usesPointer) updatePointer(e);
    const handled = mouse.event(kind, [q.x, q.y], now / 1000, e.buttons, clockAt(now), live.doc(), usesPointer ? { ...pointerNow } : undefined);
    if (handled) { mouseDirty = true; wake(); }
    return handled;
  };
  // A click on a body of a Physics with Poke pushes it (away from the click) and is not a Mouse Instance click.
  // A click on a body that a click or double-click acts on (Poke, Burst) is never a Mouse Instance click.
  /**
   * Which body of node `node` is at `q` (document coordinates), among those drawn: the one whose outline holds
   * the point, or else the nearest. Its identity is the node and its element key (one letter of a Text, one
   * piece of a burst body), as Physics knows it. `only`: just bodies with that mark.
   */
  const bodyAt = (doc: DocumentResult, node: string, q: [number, number], only: (shape: Shape) => boolean): { body: string; shapes: Shape[] } | null => {
    const bodies = new Map<string, Shape[]>();
    for (const shape of doc.geometry.shapes) if (shape.node === node && only(shape)) {
      const body = shape.body ?? `${node}#${shape.bodyGroup ?? shape.clone ?? 0}`;
      bodies.set(body, [...(bodies.get(body) ?? []), shape]);
    }
    let nearest: { body: string; shapes: Shape[] } | null = null, distance = Infinity;
    for (const [body, shapes] of bodies) {
      let inside = false, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const shape of shapes) for (const path of shape.subpaths) {
        const ring = [path.start, ...path.segs.map((seg) => seg.p)];
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const [ax, ay] = ring[i]!, [bx, by] = ring[j]!;
          x0 = Math.min(x0, ax); y0 = Math.min(y0, ay); x1 = Math.max(x1, ax); y1 = Math.max(y1, ay);
          if (path.closed && (ay > q[1]) !== (by > q[1]) && q[0] < ((bx - ax) * (q[1] - ay)) / (by - ay) + ax) inside = !inside;
        }
      }
      if (inside) return { body, shapes };
      const d = Math.hypot((x0 + x1) / 2 - q[0], (y0 + y1) / 2 - q[1]);
      if (!nearest || d < distance) { distance = Number.isFinite(d) ? d : Infinity; nearest = { body, shapes }; }
    }
    return nearest;
  };
  // The body the last click touched: the clicks that follow it closely (the rest of a double-click) belong
  // to the same gesture, even if the first one pushed that body from under the pointer.
  let lastTouch: { node: string; body: string; ms: number; x: number; y: number } | null = null;
  const GESTURE_MS = 500, GESTURE_PX = 40;
  const sameGesture = (e: MouseEvent) => !!lastTouch && performance.now() - lastTouch.ms < GESTURE_MS && Math.hypot(e.clientX - lastTouch.x, e.clientY - lastTouch.y) < GESTURE_PX;
  // Touch: browsers don't give a dependable dblclick for a double tap (each tap comes as a click of its own),
  // so two taps close in time and place are a double-click here.
  let pointerType = '';
  let lastTap: { ms: number; x: number; y: number } | null = null;
  const TAP_MS = 350, TAP_PX = 40;
  const notePointer = (e: PointerEvent) => { pointerType = e.pointerType; };
  const poke = (e: MouseEvent) => {
    if (e.button !== 0) return;
    // The click that ends a drag is not a click.
    if (dragged) { dragged = false; poked = e; return; }
    if (pointerType === 'touch') {
      const now = performance.now();
      if (lastTap && now - lastTap.ms < TAP_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < TAP_PX) {
        lastTap = null;
        // The second tap: on a body (or the one the first tap pushed away), a burst; never a copy.
        if (sameGesture(e)) { poked = e; burstAt(e); return; }
      } else lastTap = { ms: now, x: e.clientX, y: e.clientY };
    }
    // The second click of a double-click on a body: part of that gesture (no copy, no second push).
    if (e.detail >= 2 && sameGesture(e)) { poked = e; return; }
    const doc = live.doc(), hit = nodeAt(e), m = svg.getScreenCTM?.();
    if (!doc || !hit || !m) return;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const touched = bodyAt(doc, hit, [q.x, q.y], (shape) => !!(shape.pokeable || shape.burstable));
    if (!touched) return;
    poked = e;
    lastTouch = { node: hit, body: touched.body, ms: performance.now(), x: e.clientX, y: e.clientY };
    const shapes = touched.shapes.filter((shape) => shape.pokeable);
    if (!shapes.length) return;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const shape of shapes) for (const path of shape.subpaths) for (const [x, y] of [path.start, ...path.segs.map((seg) => seg.p)]) { x0 = Math.min(x0, x!); y0 = Math.min(y0, y!); x1 = Math.max(x1, x!); y1 = Math.max(y1, y!); }
    const dx = (x0 + x1) / 2 - q.x, dy = (y0 + y1) / 2 - q.y, length = Math.hypot(dx, dy);
    // Right on its centre: straight up.
    pokes.push({ at: clockAt(performance.now()), node: hit, body: touched.body, dir: length > 1e-6 ? [dx / length, dy / length] : [0, -1] });
    mouseDirty = true;
    wake();
  };
  // A double-click on a body of a Physics with Burst breaks it into pieces (once), instead of a Mouse double-click.
  let burstEvent: Event | null = null;
  const burst = (e: MouseEvent) => burstAt(e);
  const burstAt = (e: MouseEvent) => {
    const doc = live.doc(), q = docPoint(e);
    if (!doc || !q) return;
    const burstable = (node: string, body: string) => doc.geometry.shapes.some((shape) => shape.node === node && shape.burstable && (shape.body ?? `${node}#${shape.bodyGroup ?? shape.clone ?? 0}`) === body);
    // The body the double-click began on, even if its first click moved it away; else the one under it.
    const pointed = nodeAt(e), under = pointed ? bodyAt(doc, pointed, q, (shape) => !!shape.burstable) : null;
    const target = sameGesture(e) && burstable(lastTouch!.node, lastTouch!.body) ? { node: lastTouch!.node, body: lastTouch!.body } : under && pointed ? { node: pointed, body: under.body } : null;
    if (!target) return;
    burstEvent = e;
    if (bursts.some((b) => b.body === target.body)) return;
    bursts.push({ at: clockAt(performance.now()), node: target.node, body: target.body });
    mouseDirty = true;
    wake();
  };
  // Drag & throw: pressing on such a body and moving more than a few pixels grabs it; it follows the pointer
  // and, let go, keeps the speed it was given. A press that doesn't move stays a click.
  let pressed: { node: string; body: string; x: number; y: number; at: number; doc: [number, number]; pointer: number } | null = null;
  let held: SceneDrag | null = null;
  let dragged = false;
  let dragIds = 0;
  const DRAG_PX = 5;
  const docPoint = (e: MouseEvent): [number, number] | null => {
    const m = svg.getScreenCTM?.();
    if (!m) return null;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [q.x, q.y];
  };
  const sweepMove = (e: PointerEvent) => {
    const q = docPoint(e);
    if (!q) return;
    sweeps.push({ at: clockAt(performance.now()), x: q[0], y: q[1] });
    if (sweeps.length > 240) sweeps = sweeps.slice(-240);
    mouseDirty = true;
    wake();
  };
  // Leaving the stage ends the stroke: coming back elsewhere is not a sweep across.
  const sweepLeave = () => { sweeps = []; };
  const pressBody = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const doc = live.doc(), hit = nodeAt(e), q = docPoint(e);
    const touched = doc && hit && q ? bodyAt(doc, hit, q, (shape) => !!shape.draggable) : null;
    if (!touched || !hit || !q) return;
    pressed = { node: hit, body: touched.body, x: e.clientX, y: e.clientY, at: clockAt(performance.now()), doc: q, pointer: e.pointerId };
  };
  const moveBody = (e: PointerEvent) => {
    if (!pressed && !held) return;
    const q = docPoint(e);
    if (!q) return;
    if (!held && pressed) {
      if (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < DRAG_PX) return;
      held = { id: ++dragIds, node: pressed.node, body: pressed.body, points: [{ at: pressed.at, x: pressed.doc[0], y: pressed.doc[1] }] };
      drags.push(held);
      try { svg.setPointerCapture?.(pressed.pointer); } catch { /* not capturable: moves outside are lost */ }
    }
    held!.points.push({ at: clockAt(performance.now()), x: q[0], y: q[1] });
    mouseDirty = true;
    wake();
  };
  const releaseBody = (e: PointerEvent) => {
    if (held) {
      const q = docPoint(e);
      if (q) held.points.push({ at: clockAt(performance.now()), x: q[0], y: q[1] });
      held.end = clockAt(performance.now());
      dragged = true;
      try { svg.releasePointerCapture?.(e.pointerId); } catch { /* already released */ }
      mouseDirty = true;
      wake();
    }
    held = null;
    pressed = null;
  };
  const mouseClick = (e: MouseEvent) => { if (poked !== e) emit('click', e); };
  const mouseDouble = (e: MouseEvent) => { if (burstEvent !== e) emit('double-click', e); };
  const mouseContext = (e: MouseEvent) => { if (emit('right-click', e)) e.preventDefault(); };
  const mouseMiddle = (e: MouseEvent) => { if (e.button === 1 && emit('middle-click', e)) e.preventDefault(); };
  const mouseMove = (e: PointerEvent) => { emit('move', e); };
  const mouseWheel = (e: WheelEvent) => { if (e.deltaY && emit(e.deltaY < 0 ? 'wheel-up' : 'wheel-down', e)) e.preventDefault(); };
  // Before the Mouse Instances: a click that pokes a body doesn't also generate copies.
  // On a touch screen: no double-tap zoom over bodies a gesture acts on, and no page scroll while dragging one.
  const touchAction = svg.style.touchAction;
  // A formula that follows the pointer (its position, speed or "inside"): a finger dragging over the scene moves it,
  // instead of scrolling or zooming the page (which would cancel the pointer mid-gesture).
  const followsPointer = /scene\.mouse\.(posX|posY|fracX|fracY|velX|velY|inside|moving)/.test(sceneText);
  if (pokesOn || sweepOn || followsPointer) svg.style.touchAction = sweepOn || followsPointer || sceneText.includes('"drag":true') ? 'none' : 'manipulation';
  if (sweepOn) {
    svg.addEventListener('pointermove', sweepMove);
    svg.addEventListener('pointerleave', sweepLeave);
  }
  if (pokesOn) {
    svg.addEventListener('pointerdown', notePointer);
    svg.addEventListener('click', poke);
    svg.addEventListener('dblclick', burst);
    svg.addEventListener('pointerdown', pressBody);
    svg.addEventListener('pointermove', moveBody);
    svg.addEventListener('pointerup', releaseBody);
    svg.addEventListener('pointercancel', releaseBody);
  }
  if (mouse.enabled) {
    svg.addEventListener('click', mouseClick);
    svg.addEventListener('dblclick', mouseDouble);
    svg.addEventListener('contextmenu', mouseContext);
    svg.addEventListener('mousedown', mouseMiddle);
    svg.addEventListener('pointermove', mouseMove);
    svg.addEventListener('wheel', mouseWheel, { passive: false });
  }
  if (typeof window !== 'undefined' && (usesScroll || options.pointer)) window.addEventListener('scroll', scrolled, { passive: true });
  if (usesDevice && typeof window !== 'undefined' && 'DeviceOrientationEvent' in window) {
    if (typeof (window.DeviceOrientationEvent as unknown as Permission).requestPermission === 'function') svg.addEventListener('click', askTilt);
    else listenTilt();
  }
  if (usesPointer || options.pointer) {
    svg.addEventListener('pointermove', trackPointer);
    svg.addEventListener('pointerdown', trackPointer);
    svg.addEventListener('pointerup', trackPointer);
    svg.addEventListener('pointerleave', leavePointer);
    svg.addEventListener('click', countClick);
    svg.addEventListener('contextmenu', countRight);
    svg.addEventListener('wheel', countWheel, { passive: true });
  }
  // "enter": when the drawing scrolls into view (every time it comes back).
  let io: IntersectionObserver | null = null;
  const list = scene.interactions ?? [];
  if (list.length) {
    svg.addEventListener('pointerover', enter);
    svg.addEventListener('pointerout', leave);
    svg.addEventListener('click', click);
    if (options.renderer !== undefined) {
      svg.addEventListener('pointermove', hoverCanvas);
      svg.addEventListener('pointerleave', leaveCanvas);
    }
    if (list.some((it) => it.trigger === 'pointer')) {
      svg.addEventListener('pointermove', move);
      svg.addEventListener('pointerleave', out);
    }
    // Show that it can be touched.
    for (const it of list) if (it.trigger !== 'enter' && it.trigger !== 'pointer') for (const el of svg.querySelectorAll(`[data-node]`)) if (el.getAttribute('data-node') === it.node) (el as SVGElement).style.cursor = 'pointer';
    if (list.some((it) => it.trigger === 'enter')) {
      if (typeof IntersectionObserver === 'function') {
        io = new IntersectionObserver((entries) => {
          if (entries.some((x) => x.isIntersecting)) {
            inter.event('view', null);
            wake();
          }
        }, { threshold: 0.3 });
        io.observe(svg);
      } else inter.event('view', null);
    }
  }
  wake();
  return {
    /** Paints again (if a script changed the scene). */
    refresh: wake,
    /** Starts or restarts the visual timeline at zero. Useful when synchronizing an external transport. */
    start() {
      if (!anim) return;
      autoplay = true;
      t0 = performance.now();
      shown = null;
      wake();
    },
    /** Pauses the visual timeline at its initial frame. */
    pause() {
      if (!anim || !autoplay) return;
      autoplay = false;
      shown = null;
      wake();
    },
    /** Freezes the frame on screen: the clock, physics and pointer stop until `resume`. */
    hold() {
      if (heldAt !== null) return;
      heldAt = performance.now();
      cancelAnimationFrame(frame);
      frame = 0;
    },
    /** Goes on after `hold` from the same time, without a jump. */
    resume() {
      if (heldAt === null) return;
      t0 += performance.now() - heldAt;
      heldAt = null;
      options.painter?.scrub?.(false);
      wake();
    },
    /** Whether `hold` froze it. */
    held: () => heldAt !== null,
    /** The scene's time now, in seconds (as `scene.time`). */
    time: () => clockAt(heldAt ?? performance.now()),
    /** The length of the scene's timeline, in seconds (0 without animation). */
    duration: () => anim?.duration ?? 0,
    /**
     * Goes to a time of the timeline (seconds) and carries on from there; held, it shows that frame and stays held.
     * Simulations (Physics, Swarm) that only step forwards start again when the time goes back.
     * Held, the painter is told the moment is looked for (see ExternalPainter.scrub): a Marble goes back from the states it keeps.
     */
    seek(seconds: number) {
      if (!anim || !Number.isFinite(seconds)) return;
      const at = heldAt;
      autoplay = true;
      t0 = (at ?? performance.now()) - Math.max(0, seconds) * 1000;
      shown = null;
      if (at === null) { wake(); return; }
      // Held: this one frame, then still again.
      options.painter?.scrub?.(true);
      heldAt = null;
      cancelAnimationFrame(frame);
      frame = 0;
      draw(at);
      cancelAnimationFrame(frame);
      frame = 0;
      heldAt = at;
    },
    /**
     * Starts the scene again as it was when it opened, playing: its time at zero, simulations from their start, and nothing
     * left of what the visitor did (Mouse copies, clicks, pushes, interactions). The seed and the variables given stay.
     */
    restart() {
      mouse.clear();
      inter.reset();
      pokes = []; bursts = []; drags = []; sweeps = [];
      Object.assign(pointerNow, { clicks: 0, clickMs: 0, rightClicks: 0, wheel: 0, downMs: 0, rightDownMs: 0 });
      mouseDirty = pointerDirty = true;
      // (It is in view, as it was when it came into it.)
      if (list.some((it) => it.trigger === 'enter')) inter.event('view', null);
      this.resume();
      this.seek(0);
      wake();
    },
    /**
     * Gives a document variable (`custom`, read in formulas as `$name`) another value while it plays: a number.
     * Returns false when the scene has no such variable (none is created).
     */
    setVariable(name: string, value: number): boolean {
      if (!scene.custom || !(name in scene.custom) || !Number.isFinite(value)) return false;
      scene = { ...scene, custom: { ...scene.custom, [name]: value } };
      shown = null;
      if (heldAt === null) wake();
      else this.seek(clockAt(heldAt));
      return true;
    },
    /** The document variables that are plain numbers, with their values now. */
    variables(): Record<string, number> {
      const out: Record<string, number> = {};
      for (const [name, value] of Object.entries(scene.custom ?? {})) if (typeof value === 'number') out[name] = value;
      return out;
    },
    /** The chosen renderer (see `PlayerOptions.renderer`). */
    renderer: (): Renderer => live.renderer?.() ?? 'svg',
    /**
     * Switches renderer while playing. A player created without a `renderer` (plain SVG mount) cannot switch:
     * it returns false.
     */
    setRenderer(next: Renderer): boolean {
      if (!live.setRenderer) return false;
      live.setRenderer(next);
      shown = null;
      wake();
      return true;
    },
    /** Silences (or not) the scene's sounds (Event › Sound). */
    setMuted(next: boolean) { if (audio) audio.muted = next; },
    muted: () => audio?.muted ?? true,
    /** True while the browser keeps the scene's sound off until a click, tap or key on the page (see ImpactAudio). */
    soundBlocked: () => !!audio && !audio.muted && audio.blocked,
    /** Whether the scene makes any sound (has a Sound): a host shows its mute button only then. */
    sounds: () => !!audio,
    stop() {
      audio?.dispose();
      cancelAnimationFrame(frame);
      io?.disconnect();
      resized?.disconnect();
      wireWatch?.disconnect();
      drawGuides(svg, null);
      adaptObserver?.disconnect();
      clearTimeout(readaptTimer);
      if (scene.clipToDocument) {
        if (typeof window !== 'undefined') window.removeEventListener('resize', clipToDocument);
        svg.style.clipPath = originalClip;
      }
      if (scene.background) svg.style.background = originalBackground;
      mouse.clear();
      if (fit) {
        if (originalAspectRatio === null) svg.removeAttribute('preserveAspectRatio');
        else svg.setAttribute('preserveAspectRatio', originalAspectRatio);
      }
      svg.removeEventListener('pointermove', trackPointer);
      svg.removeEventListener('pointerdown', trackPointer);
      svg.removeEventListener('pointerup', trackPointer);
      svg.removeEventListener('pointerleave', leavePointer);
      svg.removeEventListener('click', countClick);
      svg.removeEventListener('contextmenu', countRight);
      svg.removeEventListener('wheel', countWheel);
      if (typeof window !== 'undefined') {
        window.removeEventListener('scroll', scrolled);
        window.removeEventListener('deviceorientation', oriented);
        window.removeEventListener('orientationchange', turned);
      }
      svg.removeEventListener('click', askTilt);
      svg.removeEventListener('pointerdown', notePointer);
      if (pokesOn || sweepOn || followsPointer) svg.style.touchAction = touchAction;
      svg.removeEventListener('pointermove', sweepMove);
      svg.removeEventListener('pointerleave', sweepLeave);
      svg.removeEventListener('click', poke);
      svg.removeEventListener('dblclick', burst);
      svg.removeEventListener('pointerdown', pressBody);
      svg.removeEventListener('pointermove', moveBody);
      svg.removeEventListener('pointerup', releaseBody);
      svg.removeEventListener('pointercancel', releaseBody);
      svg.removeEventListener('click', mouseClick);
      svg.removeEventListener('dblclick', mouseDouble);
      svg.removeEventListener('contextmenu', mouseContext);
      svg.removeEventListener('mousedown', mouseMiddle);
      svg.removeEventListener('pointermove', mouseMove);
      svg.removeEventListener('wheel', mouseWheel);
      svg.removeEventListener('pointerover', enter);
      svg.removeEventListener('pointerout', leave);
      svg.removeEventListener('click', click);
      svg.removeEventListener('pointermove', move);
      svg.removeEventListener('pointerleave', out);
      svg.removeEventListener('pointermove', hoverCanvas);
      svg.removeEventListener('pointerleave', leaveCanvas);
      live.destroy?.();
    },
  };
}
