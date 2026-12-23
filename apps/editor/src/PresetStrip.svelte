<script lang="ts">
  // Presets of the selected effect (or, with `shape`, of the selected generator primitive) as live thumbnails:
  // the selected object with each preset applied. Hover one to see it move; click to apply it. The one the
  // effect or primitive matches now is marked.
  import { hasSolid, presetScene } from './preset-scene';
  import { backdropFor as backdropOf } from './thumb-backdrop';
  import { t } from '@svertik/ui';
  import { bounds, createEngine, menuOf, renderInto, sampleScene, shapeRegistry, onlyFor, walkNodes, type Geometry, type ModifierInstance, type ParamSpec, type SceneNode, type SceneV1 } from '@svertik/engine';
  import { builtins } from './effects';
  import { registry, stageBackground, type Editor } from './editor.svelte';
  import { shareGLFrames, type GLFrames } from './gl-painter';
  import { EFFECT_PRESETS, GPU_PRESETS, PRESET_ZOOM, SHAPE_PRESETS, keptByShapes, matchesPreset, presetValues, type EffectPreset } from './effect-presets';

  let { editor, shape = false }: { editor: Editor; shape?: boolean } = $props();

  // An engine of its own: thumbnails must not disturb the canvas's caches or live worlds.
  const engine = createEngine(builtins);
  /** Effects simulated on the GPU (Marble): their thumbnails evaluated with svertikGL's effects, each preset its own liquid. */
  const SIMULATED = new Set(['marble']);
  let glEngine: ReturnType<typeof createEngine> | null = null;
  /** Still thumbnails show this moment, so presets that grow with time (a crack, a blast) are seen. */
  const STILL = 1.2;
  /** Hovered thumbnails loop over this many seconds. */
  const LOOP = 4;

  const m = $derived(shape ? null : editor.current);
  /** The generator primitive (shape mode): the selected object, if it is one. */
  const primitive = $derived.by(() => { const n = shape ? editor.currentNode : null; return n?.kind === 'shape' ? n : null; });
  const presets = $derived(m ? EFFECT_PRESETS[m.type] ?? [] : primitive ? SHAPE_PRESETS[primitive.shape] ?? [] : []);
  const schema = $derived((m ? registry.get(m.type)?.params ?? {} : primitive ? shapeRegistry.get(primitive.shape)?.params ?? {} : {}) as Record<string, ParamSpec>);
  const values = $derived(((m ?? primitive)?.params ?? {}) as Record<string, unknown>);
  const keep = $derived(primitive ? keptByShapes : undefined);
  const active = $derived(presets.findIndex((p) => matchesPreset(schema, values, p, keep, m?.children)));

  let tiles = $state<SVGSVGElement[]>([]);
  let failed = $state<boolean[]>([]);
  /** A tile's own backdrop, when its drawing would hardly show on the canvas's colour (see `backdropFor`). */
  let backdrops = $state<(string | undefined)[]>([]);

  const backdropFor = (geometry: Geometry) => backdropOf(geometry, editor.background);

  /** The selected object alone, at time `at`, with this effect set to the preset (and centred). */
  function sceneFor(preset: EffectPreset, at: number): SceneV1 | null {
    const scene = editor.scene, owner = primitive ?? editor.activeNode, effect = m;
    if (!scene || !owner || (!effect && !primitive)) return null;
    const sampled = sampleScene($state.snapshot(scene) as SceneV1, at);
    const found = [...walkNodes(sampled.objects)].find(({ node }) => node.id === owner.id)?.node;
    if (!found) return null;
    const node = structuredClone(found) as SceneNode;
    // (A liquid already stirred, coarser: a thumbnail of it costs little.)
    const simulated = !!effect && SIMULATED.has(effect.type);
    if (primitive && node.kind === 'shape') node.params = presetValues(schema, node.params as Record<string, unknown>, preset, keep) as typeof node.params;
    const swap = (list: ModifierInstance[] | undefined): ModifierInstance[] | undefined => list?.map((inst) =>
      inst.id === effect?.id ? { ...inst, ...(simulated ? { id: `${inst.id}~${presets.indexOf(preset)}` } : {}), enabled: true, params: { ...presetValues(schema, (inst.params ?? {}) as Record<string, unknown>, preset), ...(simulated ? { resolution: 128 } : {}) }, ...(preset.children ? { children: preset.children.map((c, k) => ({ id: `preset-${k}`, type: c.type, params: structuredClone(c.params) })) } : {}) } : { ...inst, ...(inst.children ? { children: swap(inst.children) } : {}) });
    node.stack = trimmed(swap(node.stack) ?? [], effect?.id);
    // (As itself, wherever its own fade or growth is at that moment.)
    node.transform = { ...node.transform, x: 0, y: 0, z: 0, scale: 1 };
    node.opacity = 1;
    node.visible = true;
    const made = presetScene(sampled, node);
    return simulated ? { ...made, headStart: 8 } : made;
  }

  /**
   * The stack a thumbnail draws: only what the preset needs. What comes after the effect is left out (a Glass after
   * a Clone, drawn over every copy of each of a Clone's presets, took the page down), and so are the other filters;
   * a filter's presets are shown on the drawing alone, without the copies made before it (one copy shows the look,
   * and a filter over a whole Clone is a large picture for each thumbnail); so are the looks the GPU paints (Texture,
   * Relief…). Simulations before it are left out too (Gravity, Physics…): each thumbnail would run its own from the
   * start (seconds, for a pile of bodies), and the presets show the effect, not where the bodies are.
   */
  function trimmed(stack: ModifierInstance[], id: string | undefined): ModifierInstance[] {
    if (!id) return stack;
    const holds = (inst: ModifierInstance): boolean => inst.id === id || (inst.children ?? []).some(holds);
    const at = stack.findIndex(holds);
    if (at < 0) return stack;
    const kind = (inst: ModifierInstance) => registry.get(inst.type)?.kind;
    const look = kind(stack[at]!) === 'filter' || GPU_PRESETS.has(stack[at]!.type);
    return stack.slice(0, at + 1).filter((inst, i) => i === at || (kind(inst) !== 'filter' && !registry.get(inst.type)?.history && !(look && menuOf({ type: inst.type, ...(registry.get(inst.type) ?? {}) }) === 'Repeat')));
  }

  // Effects only the GPU paints (a Texture): their thumbnails drawn by a svertikGL of their own, when the canvas uses it.
  let gl: GLFrames | null = null, glShare: ReturnType<typeof shareGLFrames> | null = null;
  // So are the solids: whole, as on the canvas, instead of hundreds of faces a copy in SVG.
  const solid = $derived.by(() => {
    const owner = primitive ?? editor.activeNode;
    return !!owner && !!editor.scene && hasSolid(onlyFor($state.snapshot(editor.scene) as SceneV1, owner.id).objects);
  });
  const onGpu = $derived(!!m && (solid || GPU_PRESETS.has(m.type)) && editor.canvasRenderer === 'gl');
  /** The GPU's painter is on its way (or can't start: SVG then). Until it is known nothing is drawn. */
  let glReady = $state(false);
  $effect(() => {
    if (!onGpu || glShare) return;
    const share = (glShare = shareGLFrames(builtins));
    void share.frames.then((made) => { if (glShare !== share) return; gl = made; glEngine = made ? createEngine(made.effects, { locals: true }) : null; glReady = true; });
  });
  $effect(() => () => { glShare?.release(); glShare = null; gl = null; glEngine = null; glReady = false; });
  const THUMB = 160;

  function draw(i: number, at: number) {
    const el = tiles[i], preset = presets[i];
    if (!el || !preset || (onGpu && !glReady)) return;
    const began = performance.now();
    try {
      const scene = sceneFor(preset, at);
      if (!scene) return;
      const geometry = (onGpu && glEngine && m && (solid || SIMULATED.has(m.type)) ? glEngine : engine).evaluateDocument(scene).geometry;
      backdrops[i] = backdropFor(geometry);
      // Fine detail: a close-up of the middle of the drawing (a square, so it fills the tile).
      const zoom = m ? PRESET_ZOOM[m.type] : undefined;
      let box: number[] | null = null;
      if (zoom) {
        const b = bounds(geometry), side = Math.max(b.width, b.height) * zoom;
        if (side > 0) box = [b.x + b.width / 2 - side / 2, b.y + b.height / 2 - side / 2, side, side];
      }
      if (onGpu && gl) {
        // A square around the drawing, painted by the GPU and shown as a picture in the tile.
        const b = bounds(geometry), side = Math.max(b.width, b.height) * 1.08;
        const vb = (box ?? [b.x + b.width / 2 - side / 2, b.y + b.height / 2 - side / 2, side, side]) as [number, number, number, number];
        gl.paint({ ...geometry, viewBox: vb }, THUMB, THUMB);
        el.setAttribute('viewBox', `0 0 ${THUMB} ${THUMB}`);
        // The same picture element each frame, only its pixels changed: an element replaced under the pointer
        // between press and release would lose the click.
        let picture = el.querySelector(':scope > image[data-gl]');
        if (!picture) {
          el.replaceChildren();
          picture = document.createElementNS('http://www.w3.org/2000/svg', 'image');
          picture.setAttribute('data-gl', '');
          picture.setAttribute('width', String(THUMB));
          picture.setAttribute('height', String(THUMB));
          el.appendChild(picture);
        }
        picture.setAttribute('href', gl.canvas.toDataURL());
      } else {
        el.querySelector(':scope > image[data-gl]')?.remove();
        renderInto(el, geometry);
        if (box) el.setAttribute('viewBox', box.join(' '));
      }
      failed[i] = false;
    } catch {
      failed[i] = true;
    }
    cost[i] = performance.now() - began;
  }
  /** How long each thumbnail last took to draw, in ms. */
  const cost: number[] = [];
  /** A thumbnail slower than this stays still when hovered. */
  const PLAYABLE = 50;

  // Still thumbnails: redrawn when the object changes (this effect's own values aside, which the presets
  // replace), a moment after the last change so dragging a value elsewhere doesn't redraw them each step.
  const objectKey = $derived.by(() => {
    const owner = primitive ?? editor.activeNode, effect = m;
    if (!owner || (!effect && !primitive)) return '';
    const copy = $state.snapshot(owner) as SceneNode;
    const blank = (list: ModifierInstance[] | undefined): unknown => list?.map((inst) => inst.id === effect?.id ? { id: inst.id } : { ...inst, children: blank(inst.children) });
    // A primitive's presets replace its own values (its style aside, which they keep).
    const params = primitive ? Object.fromEntries(Object.entries(copy.kind === 'shape' ? copy.params : {}).filter(([name]) => keptByShapes(name, schema[name] ?? ({} as ParamSpec)))) : undefined;
    return JSON.stringify([effect?.type ?? primitive?.shape, { ...copy, transform: undefined, stack: blank(copy.stack), ...(params ? { params } : {}) }, editor.scene ? onlyFor($state.snapshot(editor.scene) as SceneV1, owner.id).objects : [], editor.fontsTick]);
  });
  $effect(() => {
    void objectKey; void presets; void onGpu; void glReady;
    // (Not while a value is being dragged: once it is let go.)
    if (editor.adjusting) return;
    // One at a time, resting as long as each took: the page answers in between, and choosing something else leaves the rest.
    let i = 0;
    const next = () => {
      if (i === hovered) i++;
      if (i >= presets.length) return;
      cost[i] = 0;
      draw(i, STILL);
      timer = setTimeout(next, Math.min(400, cost[i++]!));
    };
    let timer = setTimeout(next, 200);
    return () => clearTimeout(timer);
  });

  // Hover: that thumbnail plays.
  let hovered = -1;
  let frame = 0;
  function enter(i: number) {
    hovered = i;
    cancelAnimationFrame(frame);
    const start = performance.now();
    const tick = () => {
      if (hovered !== i || (cost[i] ?? 0) > PLAYABLE) return;
      draw(i, ((performance.now() - start) / 1000) % LOOP);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }
  function leave(i: number) {
    if (hovered !== i) return;
    hovered = -1;
    cancelAnimationFrame(frame);
    draw(i, STILL);
  }
  $effect(() => () => cancelAnimationFrame(frame));

  // The strip's height: dragged from the bar under it (at least a row and a bit, at most all the rows) and
  // remembered in the browser; double-click goes back to the usual one.
  const USUAL_HEIGHT = 240;
  const readHeight = () => { try { const h = Number(localStorage.getItem('svertik.presets.height')); return h > 0 ? h : USUAL_HEIGHT; } catch { return USUAL_HEIGHT; } };
  let height = $state(readHeight());
  let grid = $state<HTMLDivElement>();
  function setHeight(h: number, keep = true) {
    const first = grid?.querySelector<HTMLElement>('.preset');
    const top = grid ? parseFloat(getComputedStyle(grid).paddingTop) || 0 : 0;
    const least = first ? top + first.offsetHeight * 1.35 : 80;
    height = Math.round(Math.max(least, Math.min(Math.max(least, grid?.scrollHeight ?? h), h)));
    if (keep) try { localStorage.setItem('svertik.presets.height', String(height)); } catch { /* the browser keeps none */ }
  }
  function startResize(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const y0 = e.clientY, h0 = grid?.clientHeight ?? height;
    const move = (ev: PointerEvent) => setHeight(h0 + ev.clientY - y0);
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }
  function resetHeight() {
    height = USUAL_HEIGHT;
    try { localStorage.removeItem('svertik.presets.height'); } catch { /* the browser keeps none */ }
  }

  function apply(preset: EffectPreset) {
    const next = presetValues(schema, $state.snapshot(values) as Record<string, unknown>, preset, keep);
    editor.flush();
    if (primitive) editor.setShapeParams(primitive.id, next);
    else if (m) {
      for (const [name, value] of Object.entries(next)) editor.setParam(name, value);
      if (preset.children) editor.setChildren(preset.children);
    }
    editor.flush();
  }
</script>

{#if presets.length}
  <div class="strip">
  <div class="presets" role="group" aria-label={t('Presets')} bind:this={grid} style:max-height="{height}px">
    {#each presets as preset, i ((m?.type ?? primitive?.shape) + ':' + i)}
      <button type="button" class="preset" data-active={i === active || undefined} title={preset.tip ?? preset.name}
        aria-pressed={i === active} onclick={() => apply(preset)} onpointerenter={() => enter(i)} onpointerleave={() => leave(i)}>
        <svg bind:this={tiles[i]} class="thumb" style:background={backdrops[i] ?? stageBackground(editor.background)} data-failed={failed[i] || undefined} aria-hidden="true" preserveAspectRatio="xMidYMid meet"></svg>
        <span class="name">{preset.name}</span>
      </button>
    {/each}
  </div>
  <button type="button" class="resize" aria-label={t('Resize the presets')} title={t('Drag to resize; double-click for the usual height')} onpointerdown={startResize} ondblclick={resetHeight}></button>
  </div>
{/if}

<style>
  /* Four a row, no taller than the height dragged from the bar under them (about two and a half rows at first):
     the rest scroll, so the effect's values below stay in sight however many presets it has. */
  .strip { margin-bottom: var(--sv-space-16); }
  .presets {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: var(--sv-space-4);
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--sv-space-6) var(--sv-space-8) var(--sv-space-8);
  }
  .resize {
    display: block;
    width: 100%;
    height: 6px;
    padding: 0;
    cursor: ns-resize;
    touch-action: none;
    background: none;
    border: 0;
    border-bottom: var(--sv-border-1) solid var(--sv-rule-default);
    border-radius: 0;
  }
  .resize:hover, .resize:active { background: var(--sv-accent-selection); }
  .resize:focus-visible { outline: 1px solid var(--sv-accent-text); outline-offset: -1px; }
  .preset {
    display: flex;
    flex-direction: column;
    gap: var(--sv-space-2);
    min-width: 0;
    padding: var(--sv-space-2);
    font: inherit;
    color: var(--sv-text-secondary);
    background: none;
    border: var(--sv-border-1) solid var(--sv-rule-default);
    border-radius: 0;
    cursor: pointer;
  }
  .preset:hover { color: var(--sv-text-primary); border-color: var(--sv-text-muted); }
  .preset[data-active] { color: var(--sv-accent-text); border-color: var(--sv-accent-fill); }
  .preset:focus-visible { outline: 1px solid var(--sv-accent-text); outline-offset: 1px; }
  /* The thumbnails sit on the canvas's colour: the drawing reads as it does on the canvas. */
  /* (The drawing lets the pointer through to its button: what it draws changes while hovered.) */
  .thumb { pointer-events: none; display: block; width: 100%; aspect-ratio: 1; padding: 6px; box-sizing: border-box; overflow: hidden; }
  .thumb[data-failed] { opacity: 0.3; }
  .name { overflow: hidden; font-size: var(--sv-font-size-10); text-align: left; text-overflow: ellipsis; white-space: nowrap; }
</style>
