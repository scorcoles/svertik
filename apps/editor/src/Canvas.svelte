<script lang="ts">
  import BrushStrip from './BrushStrip.svelte';
  import { boxSelection } from './box-selection';
  import { t } from '@svertik/ui';
  import { onDestroy, untrack } from 'svelte';
  import { apply, bounds, resizeOffset, resizeShapeParams, shapeResizes, buildShape, hasTextExpressions, type PathContour, createEngine, evaluateSceneExpressions, invert, isNumericExpression, pivotPoint, renderInto, resolveParams, sampleScene, toPathData, wireColors, wireBodyKinds, highlightWireRange, updateWirePatterns as refreshWirePatterns, type DocumentResult, type Geometry, type Mat, type NodeInfo, type SceneNode, type SceneV1, type Vec2, DEFAULT_DURATION, createImpactAudio, type ImpactAudio } from '@svertik/engine';
  import { placementOf, unlessFormula } from './placement';
  import { builtins } from './effects';
  import { objectsAt, shapes, freehandContour, walkNodes, interaction, gravityRoom, gravityRoomInSpace, cameraGuides, throughCamera, type Places } from '@svertik/engine';
  import { createGLPainter, startRenderer, type GLPainter } from './gl-painter';
  import { IconButton, type IconName } from '@svertik/ui';
  import { brushStroke, brushWidth, DEFAULT_CANVAS, locateNode, registry, stageBackground, type Editor } from './editor.svelte';
  import { align, distribute, type Align, type Move } from './arrange';
  import { hatchObjectAt } from './hit-regions';
  import { horizonMark, linesPath } from './horizon';
  import { lookingFrom, moveFrom, zoomOf, type LookFrom } from './look-from';
  import { hiddenIds } from './layer-of';
  import { CORNER_BOX, CORNER_SIZE, cornerTypes, drawingGizmo, gizmoFor, solidShapeGizmo, solidShapeGizmoDefaults, solidShapeTypes, solidSizeGizmo, gizmoReadout, type Drag, type Gizmo } from './gizmos';
  import PathEdit from './PathEdit.svelte';
  import MotionPath from './MotionPath.svelte';
  import TextEdit from './TextEdit.svelte';
  import DropArea from './DropArea.svelte';
  import { actualSize, FIT, fitScale, wheelFactor, wheelPixels, zoomAt, type View } from './viewport';
  import type { CanvasStatus } from './canvas-status';

  interface Props {
    editor: Editor;
    onimport: () => void;
    onfile: (file: File) => void;
    /** The canvas publishes here how to place a primitive at the centre of the view (the rail uses it). */
    placeAtCenter?: (type: string) => void;
    status?: CanvasStatus | null;
    ondiagnostic?: (level: 'error' | 'warning', message: string, stack?: string) => void;
    profileFrame?: { runId: number; index: number } | null;
    onprofileframe?: (runId: number, index: number, ms: number) => void;
  }
  let { editor, onimport, onfile, placeAtCenter = $bindable(), status = $bindable(null), ondiagnostic, profileFrame = null, onprofileframe }: Props = $props();

  // Canvas engine; "Redraw" swaps it for a new one (with nothing kept from before) and repaints everything.
  let engine = $state.raw(createEngine(builtins));
  function redraw() {
    engine = createEngine(builtins);
    if (gl) gl = { ...gl, engine: createEngine(gl.painter.effects, { locals: true }) };
    editor.fontsTick++;
  }
  // svertikGL paints the scene, with its own engine and a canvas the size of the stage under the overlays: a heavy
  // scene moves here as it does in Play. Nothing of it is in the DOM, so what is under the pointer is found in the
  // evaluated geometry (hit-test.ts). The SVG result is kept for what works on its paths: Wire. (A text being typed
  // stays on it too, dimmed under its field.) It follows the renderer chosen in Play's debug panel, where the
  // browser has WebGPU.
  let glHost = $state<HTMLDivElement>();
  let gl = $state.raw<{ painter: GLPainter; engine: ReturnType<typeof createEngine> } | null>(null);
  const glOn = $derived(!!gl);
  /** svertikGL is starting: nothing is painted meanwhile (a heavy scene would be drawn in SVG, slowly, for nothing). */
  let glStarting = $state(false);
  if (typeof navigator !== 'undefined' && 'gpu' in navigator && startRenderer() === 'gl') {
    glStarting = true;
    void createGLPainter(builtins, { patient: true, onFrame: (info) => { cancelAnimationFrame(catchUp); if (info.behind && !editor.playing) catchUp = requestAnimationFrame(presentGL); } }).then((painter) => {
      glStarting = false;
      if (!painter) return;
      painter.painter.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
      gl = { painter, engine: createEngine(painter.effects, { locals: true }) };
    });
  }
  $effect(() => { editor.canvasRenderer = glOn ? 'gl' : 'svg'; });
  /** The objects drawn under a client point, front first. */
  function drawnAt(x: number, y: number): string[] {
    if (!glOn || !paintedGeometry) {
      return document.elementsFromPoint(x, y).filter((el) => el.matches('path[data-node], image[data-node]')).map((el) => el.getAttribute('data-node')!);
    }
    const p = clientToDoc(x, y);
    if (!p) return [];
    if (editor.hideOutside && (p[0] < docViewBox[0] || p[0] > docViewBox[0] + docViewBox[2] || p[1] < docViewBox[1] || p[1] > docViewBox[1] + docViewBox[3])) return [];
    return objectsAt(paintedGeometry, p[0], p[1], 3 / Math.max(view.zoom * fit, 0.001), flown);
  }
  /** The frame svertikGL paints (the document's, with its background, which the GPU paints under everything). */
  let glFrame: Geometry | null = null;
  /** Where the GPU's simulations have their copies (a Swarm), read back once the canvas is still: to pick them. */
  let flown: Places | undefined;
  let flownTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * Paints the frame on the GPU's canvas: the part of the document the stage shows now, found through the SVG
   * result's own placement (so pan, zoom and rulers need nothing else). Hide outside clips the canvas to the document.
   */
  /** Each object's line colour in Wire (its kind's; a physics body's). */
  let wireLook = new Map<string, string>();
  /** The time of the last frame painted while still: another one means the playhead is being moved. */
  let stillAt: number | null = null;
  /** The next picture of a simulation that is still reaching the playhead (it started again: a value before it changed). */
  let catchUp = 0;
  onDestroy(() => cancelAnimationFrame(catchUp));
  function presentGL() {
    const on = glOn && glHost ? gl : null;
    if (!on || !glHost || !glFrame || !result) return;
    const at = result.getScreenCTM(), box = glHost.getBoundingClientRect();
    if (!at || box.width <= 0 || box.height <= 0) return;
    const inverse = at.inverse();
    const a = new DOMPoint(box.left, box.top).matrixTransform(inverse), b = new DOMPoint(box.right, box.bottom).matrixTransform(inverse);
    // Wire: the same frame as outlines, a pixel of the screen wide whatever the zoom.
    const frame = editor.showWire ? on.painter.wire(glFrame, (node) => wireLook.get(node ?? '') ?? '#22d3ee', 1 / Math.max(Math.hypot(at.a, at.b), 1e-6)) : glFrame;
    if (editor.playing) { stillAt = null; on.painter.painter.scrub?.(false); }
    else {
      if (stillAt !== null && stillAt !== editor.time) on.painter.painter.scrub?.(true);
      stillAt = editor.time;
    }
    // (While a camera's floor is shown behind the drawing, the stage paints the background, under it.)
    on.painter.painter.paint({ ...frame, ...(floor ? { background: undefined } : {}), viewBox: [a.x, a.y, b.x - a.x, b.y - a.y] });
    if (editor.hideOutside) {
      const [x, y, w, h] = docViewBox;
      const p = new DOMPoint(x, y).matrixTransform(at), q = new DOMPoint(x + w, y + h).matrixTransform(at);
      glHost.style.clipPath = `inset(${p.y - box.top}px ${box.right - q.x}px ${box.bottom - q.y}px ${p.x - box.left}px)`;
    } else glHost.style.clipPath = '';
    readFlown();
  }
  /** Asks where the GPU's simulations are, once the canvas has been still a moment (playing, it is not asked). */
  function readFlown() {
    clearTimeout(flownTimer);
    const on = gl;
    if (!on || editor.playing) return;
    flownTimer = setTimeout(() => { void on.painter.flocks().then((places) => { flown = places.size ? places : undefined; }); }, 150);
  }
  $effect(() => { if (!editor.playing) untrack(readFlown); });
  // The view moved (pan, zoom, the stage's size, the rulers): the same frame, seen from there.
  $effect(() => {
    void view.pan.x; void view.pan.y; void view.zoom; void stageSize; void viewBox; void editor.showRulers; void editor.hideOutside;
    untrack(presentGL);
  });
  onDestroy(() => clearTimeout(flownTimer));
  $effect(() => { if (gl && glHost && gl.painter.painter.canvas.parentNode !== glHost) glHost.append(gl.painter.painter.canvas); });
  onDestroy(() => gl?.painter.dispose());
  /** From where what is in 3D is seen (the camera, or a side to place things from). */
  const look = $derived(editor.lookFrom);
  /** Seen from a side: only looking, selecting and moving; what else is drawn over the objects is the camera's. */
  const aside = $derived(look !== 'camera');
  const looks: { from: LookFrom; icon: IconName; label: string }[] = [
    { from: 'camera', icon: 'camera', label: t('Camera view') },
    { from: 'front', icon: 'look-front', label: t('Front') },
    { from: 'top', icon: 'look-top', label: t('Top') },
    { from: 'left', icon: 'look-left', label: t('Left side') },
    { from: 'right', icon: 'look-right', label: t('Right side') },
  ];
  // (Drawing, points and texts are worked on as the camera shows them.)
  $effect(() => { if (editor.tool || editor.editingPath || editor.editingText) editor.lookFrom = 'camera'; });
  let result = $state<SVGSVGElement>();
  let wireHits = $state<SVGSVGElement>();
  let paintedGeometry = $state.raw<Geometry | null>(null);
  let evaluatedDocument = $state.raw<DocumentResult | null>(null);
  let hitContext: CanvasRenderingContext2D | null = null;
  let ghost = $state<SVGSVGElement>();
  let stage = $state<HTMLDivElement>();
  let renderError = $state<string | null>(null);
  let dimmedNodes = $state<string[]>([]);
  $effect(() => {
    const node = editor.currentNode;
    if (editor.tool === 'nodes' && node?.kind === 'shape' && node.shape === 'path' && !editor.isLocked(node.id)) editor.editingPath = node.id;
    else if (editor.editingPath && (editor.selected !== editor.editingPath || !editor.scene || !locateNode(editor.scene.objects, editor.editingPath) || editor.tool !== null && editor.tool !== 'nodes')) editor.editingPath = null;
  });
  /** How long recomputing and painting take (ms, smoothed). Above SLOW, a warning. */
  let cost = $state<number | null>(null);
  const SLOW = 50;
  /** ms without a redraw before the cost readout counts as idle. */
  const IDLE_AFTER = 600;
  let idle = $state(false);
  let smoothCost: number | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let slowReported = false;
  /** Redraws left of the warm-up (see the paint effect), and how many it takes. */
  const WARM_UP = 4;
  let warmUp = -1;
  /** Whether the last redraw was svertikGL's: a change of renderer warms up again. */
  let paintedWith = false;
  let impactAudio: ImpactAudio | null = null;
  onDestroy(() => impactAudio?.dispose());
  let lastSceneDiagnostic = '';

  function slowCandidates(items: SceneNode[]): string[] {
    const found: string[] = [];
    const modifierTypes = (stack: SceneNode['stack']): string[] => stack.flatMap((m) => [m.type, ...modifierTypes(m.children ?? [])]);
    const visit = (node: SceneNode) => {
      const types = modifierTypes(node.stack);
      if (types.length) {
        const effects = [...new Set(types)].map((type) => builtins.find((m) => m.type === type)?.label ?? type);
        found.push(`${node.name || node.id}: ${effects.join(', ')}`);
      }
      node.children?.forEach(visit);
    };
    items.forEach(visit);
    return found.slice(0, 4);
  }
  function updateWirePatterns() { if (result) refreshWirePatterns(result, editor.showWire); }
  let dropping = $state(false);
  /**
   * Canvas framing, in document coordinates. Set on opening and with Fit (⌘0);
   * moving or deforming does not change it, so the canvas does not jump while editing.
   */
  let viewBox = $state<[number, number, number, number]>([0, 0, 1, 1]);
  /** The viewBox the document would have now (it fits the content): the one Fit uses. */
  let docViewBox = $state.raw<[number, number, number, number]>([0, 0, 1, 1]);
  let framed = false;
  /** Info on each node after evaluation: reference box, matrix to the document and final box. */
  let nodes = $state.raw<Map<string, NodeInfo>>(new Map());

  // ── Pintar

  $effect(() => {
    if (!editor.scene || !result || glStarting) return;
    // A profile frame can request a fresh render even when it lands at the same playhead time.
    void profileFrame?.index;
    void editor.fontsTick; // when a font arrives, the text is drawn again
    // While a value is dragged, slow effects give a quick draft; when it ends, the real one.
    interaction.adjusting = editor.adjusting;
    const scene = $state.snapshot(editor.scene) as SceneV1;
    // While the script animates, its objects are painted (without touching the saved scene).
    if (editor.preview) scene.objects = $state.snapshot(editor.preview) as SceneNode[];
    // The time, for what comes with a delay (Effector Delay).
    scene.at = editor.time;
    try {
      const t0 = performance.now();
      const onGl = glOn && glHost ? gl : null;
      const doc = (onGl?.engine ?? engine).evaluateDocument(lookingFrom(scene, look));
      evaluatedDocument = doc;
      editor.drawn = doc;
      // Event › Sound: while playing, the notes whose time came (muted or paused, none).
      if (editor.hasSound) {
        impactAudio ??= createImpactAudio();
        impactAudio.muted = editor.soundMuted;
        impactAudio.volume = editor.volume;
        if (editor.playing) impactAudio.update(doc.geometry, editor.time);
      }
      // The limits effects hit, on their own rows (it stays while it lasts; the notice says it once).
      const warnings: Record<string, string> = {};
      for (const diagnostic of doc.diagnostics ?? []) {
        // An effect that reports a limit it hit: its message, on its row (a Flow that carries nothing).
        if (diagnostic.effectId) warnings[diagnostic.effectId] = t(diagnostic.message);
      }
      const diagnosticKey = JSON.stringify(warnings);
      if (diagnosticKey !== lastSceneDiagnostic) {
        const first = Object.values(warnings)[0];
        if (first) editor.notice = first;
        editor.effectWarnings = warnings;
      }
      lastSceneDiagnostic = diagnosticKey;
      docViewBox = doc.geometry.viewBox;
      if (!aside) editor.contentBox = bounds(doc.geometry);
      if (!framed) {
        viewBox = docViewBox;
        framed = true;
      }
      // Clone copies as <use>, except in Wire (its CSS styles paths); reading showWire repaints on toggle.
      if (onGl && glHost) {
        // The SVG result empty, and the frame on the GPU's canvas. What is being duplicated by dragging is dimmed.
        // With the document's background, so what blends (Overlay, Multiply…) blends with it as in the exports; the
        // Wire view keeps its own dark one.
        const { background: _background, ...bare } = doc.geometry;
        const frame = editor.showWire ? bare : doc.geometry;
        if (editor.showWire) {
          const kinds = wireBodyKinds(scene);
          wireLook = new Map([...wireColors(scene)].map(([id, color]) => [id, kinds.get(id) === 'fixed' ? '#facc15' : kinds.get(id) === 'mobile' ? '#22d3ee' : color]));
        }
        renderInto(result, { ...frame, shapes: [], filters: undefined }, { instances: false });
        result.setAttribute('viewBox', viewBox.join(' '));
        // (And a text being typed: its result dimmed under the field, as in SVG.)
        const faint = new Map<string, number>(dimmedNodes.map((id) => [id, 0.35]));
        if (editor.editingText) faint.set(editor.editingText, 0.25);
        const fainter = <S extends { style: Record<string, string | undefined> }>(shape: S, k: number): S => ({ ...shape, style: { ...shape.style, opacity: String(Number(shape.style.opacity ?? 1) * k) } });
        glFrame = faint.size ? { ...frame, shapes: frame.shapes.map((shape) => {
          const k = shape.node ? faint.get(shape.node) : undefined;
          return k === undefined ? shape : { ...fainter(shape, k), ...(shape.local ? { local: { ...shape.local, shape: fainter(shape.local.shape, k) } } : {}) };
        }) } : frame;
        untrack(presentGL);
      } else renderInto(result, doc.geometry, { instances: !editor.showWire });
      paintedGeometry = doc.geometry;
      const colors = wireColors(scene);
      const bodyKinds = wireBodyKinds(scene);
      updateWirePatterns();
      // Typing in a text: its result (with effects), dimmed under the field.
      const editing = editor.editingText;
      const dimmed = new Set(dimmedNodes);
      for (const p of result.querySelectorAll<SVGElement>('path[data-node], image[data-node]')) {
        const id = p.getAttribute('data-node');
        const bodyKind = bodyKinds.get(id ?? '');
        if (bodyKind) {
          p.setAttribute('data-wire-body', bodyKind);
          const color = bodyKind === 'fixed' ? '#facc15' : '#22d3ee';
          p.style.setProperty('--wire-color', color);
          p.style.setProperty('--wire-fill', `url(#wire-hatch-${bodyKind})`);
        } else {
          p.removeAttribute('data-wire-body');
          p.style.removeProperty('--wire-fill');
          p.style.setProperty('--wire-color', colors.get(id ?? '') ?? '#22d3ee');
        }
        p.style.opacity = editing && id === editing ? '0.25' : id && dimmed.has(id) ? '0.35' : '';
      }
      if (ghost) {
        renderInto(ghost, doc.sources);
      }
      nodes = doc.nodes;
      // (The editor measures in the layer, whichever side it is seen from.)
      editor.infos = aside ? new Map([...doc.nodes].map(([id, info]) => [id, info.placed ? { ...info, ...info.placed } : info])) : doc.nodes;
      renderError = null;
      // Recompute time, smoothed (for the performance warning).
      const ms = performance.now() - t0;
      // The warning follows a smoothed cost (one spike is not "slow"), restarted after the canvas has been
      // still: the first redraw after a pause (which may build caches) doesn't weigh on the ones after it.
      // Its first redraws after being still are a warm-up (shaders compiled, buffers and caches built, a simulation
      // caught up): they are not counted, so opening a scene or pressing play doesn't warn by itself.
      if (untrack(() => idle) || warmUp < 0 || paintedWith !== !!onGl) { warmUp = WARM_UP; smoothCost = null; }
      paintedWith = !!onGl;
      const warming = warmUp > 0 && !profileFrame;
      if (warming) warmUp--;
      const prev = smoothCost;
      const nextCost = warming ? 0 : prev === null ? ms : prev * 0.7 + ms * 0.3;
      smoothCost = warming ? null : nextCost;
      // The readout shows what the last redraw really took.
      cost = ms;
      // The readout says when the canvas has gone still (the cost stays as "last redraw").
      idle = false;
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => (idle = true), IDLE_AFTER);
      if (profileFrame) onprofileframe?.(profileFrame.runId, profileFrame.index, ms);
      if (nextCost > SLOW && !slowReported) {
        const candidates = slowCandidates(scene.objects);
        const detail = candidates.length ? ` Inspect: ${candidates.join(' · ')}.` : ' Inspect imported path and text complexity.';
        ondiagnostic?.('warning', `Render time is ${Math.round(nextCost)} ms (warning threshold: ${SLOW} ms).${detail}`);
        slowReported = true;
      } else if (nextCost <= SLOW && !warming) slowReported = false;
    } catch (e) {
      renderError = e instanceof Error ? e.message : String(e);
      ondiagnostic?.('error', renderError, e instanceof Error ? e.stack : undefined);
    }
  });

  // Pan and zoom only update the viewport; they must not reevaluate the scene geometry.
  $effect(() => {
    void paintedGeometry;
    if (!result) return;
    const current = editor.current;
    const ranges: string[] = [];
    const visit = (stack: { id: string; type: string; children?: unknown[] }[]) => {
      for (const item of stack) { if (item.type === 'range') ranges.push(item.id); if (item.children) visit(item.children as typeof stack); }
    };
    if (editor.currentNode) visit(editor.currentNode.stack);
    highlightWireRange(result, current?.type === 'range' ? current.id : null, Math.max(0, ranges.indexOf(current?.id ?? '')));
  });
  $effect(() => {
    if (!wireHits || !paintedGeometry) return;
    // Keep the original fill, stroke width, opacity and masks for interaction. Wire is only paint.
    renderInto(wireHits, paintedGeometry);
    wireHits.setAttribute('viewBox', viewBox.join(' '));
  });
  $effect(() => {
    const box = viewBox.join(' ');
    const wireWidth = `${1 / Math.max(view.zoom, 0.001)}px`;
    if (result) {
      result.setAttribute('viewBox', box);
      result.style.setProperty('--wire-width', wireWidth);
      updateWirePatterns();
    }
    ghost?.setAttribute('viewBox', box);
  });

  // ── Onion skin: the scene a few frames before and after the playhead, faded, under the result.
  // Paused only (while playing it would multiply the work); about 1/6 s apart, so motion reads at a glance.
  // Drawn once edits settle (ONION_DELAY ms without changes), so dragging a value costs one render, not five.
  const ONION = [-2, -1, 1, 2];
  const ONION_DELAY = 150;
  let onion = $state<SVGSVGElement[]>([]);
  $effect(() => {
    if (!editor.onionSkin || !editor.scene?.animation || editor.playing || editor.preview) return;
    void editor.fontsTick;
    const base = $state.snapshot(editor.scene) as SceneV1;
    const time = editor.time;
    const vb = viewBox.join(' ');
    const timer = setTimeout(() => drawOnion(base, time, vb), ONION_DELAY);
    return () => clearTimeout(timer);
  });
  function drawOnion(base: SceneV1, time: number, vb: string) {
    const fps = base.animation?.fps ?? 30;
    const duration = base.animation?.duration ?? DEFAULT_DURATION;
    const step = Math.max(1, Math.round(fps / 6)) / fps;
    ONION.forEach((offset, i) => {
      const svg = onion[i];
      if (!svg) return;
      const t = time + offset * step;
      if (t < -1e-6 || t > duration + 1e-6) return void svg.replaceChildren();
      try {
        renderInto(svg, engine.evaluateDocument(lookingFrom(sampleScene(base, t), look)).geometry);
        svg.setAttribute('viewBox', vb);
      } catch {
        svg.replaceChildren();
      }
    });
  }

  // ── Vista: zoom y desplazamiento

  let view = $state<View>(FIT);
  let stageSize = $state<[number, number]>([1, 1]);
  $effect(() => {
    if (!stage) return;
    const ro = new ResizeObserver(([e]) => (stageSize = [e!.contentRect.width, e!.contentRect.height]));
    ro.observe(stage);
    return () => ro.disconnect();
  });
  // Margin around the drawing (as in .view's CSS): fitting is measured inside it.
  // The ruler is 20 px and its separator 1 px: Fit starts on the other side of the edge.
  const INSET = $derived({ left: editor.showRulers ? 21 : 48, top: editor.showRulers ? 21 : 48, right: 48, bottom: 56 });
  const box = $derived([stageSize[0] - INSET.left - INSET.right, stageSize[1] - INSET.top - INSET.bottom] as const);
  const fit = $derived(fitScale(box[0], box[1], viewBox[2], viewBox[3]));
  const documentClip = $derived.by(() => {
    if (!editor.hideOutside || aside) return undefined;
    const [vx, vy, vw, vh] = viewBox;
    const [width, height] = box;
    if (vw <= 0 || vh <= 0 || width <= 0 || height <= 0) return undefined;
    const scale = Math.min(width / vw, height / vh);
    const d = editor.scene?.document;
    const x0 = d ? (d.x ?? 0) - d.width / 2 : docViewBox[0];
    const y0 = d ? (d.y ?? 0) - d.height / 2 : docViewBox[1];
    const x1 = d ? x0 + d.width : docViewBox[0] + docViewBox[2];
    const y1 = d ? y0 + d.height : docViewBox[1] + docViewBox[3];
    const offsetX = (width - vw * scale) / 2;
    const offsetY = (height - vh * scale) / 2;
    const px = (x: number) => Math.max(0, Math.min(width, offsetX + (x - vx) * scale));
    const py = (y: number) => Math.max(0, Math.min(height, offsetY + (y - vy) * scale));
    const left = px(x0), right = width - px(x1), top = py(y0), bottom = height - py(y1);
    return `inset(${top}px ${right}px ${bottom}px ${left}px)`;
  });
  const percent = $derived(Math.round(fit * view.zoom * 100));

  $effect(() => {
    // Publishes the canvas state and actions to the global bottom bar.
    void percent;
    void viewBox[2];
    void viewBox[3];
    void cost;
    void idle;
    status = editor.scene ? {
      percent,
      width: Math.round(viewBox[2]),
      height: Math.round(viewBox[3]),
      cost,
      slow: smoothCost !== null && smoothCost > SLOW,
      idle,
      fit: refit,
      actualSize: () => (view = actualSize(view, fit, box[0], box[1])),
      redraw,
      clearSelection: () => ((editor.selected = null), (editor.also = [])),
    } : null;
  });

  /**
   * The tool in use and how it is used, on a line at the top of the canvas (with Info on): what its button's
   * tooltip says, while drawing too, when the tooltip has gone.
   */
  const toolHelp = $derived.by((): { name: string; how: string } | null => {
    if (!editor.scene || editor.presenting) return null;
    const tool = editor.tool;
    if (editor.editingPath || tool === 'nodes') return { name: t('Edit points'), how: t('Drag points and handles (⇧ along one axis, ⌥ a handle on its own); ⇧-click or drag on empty space to pick several; double-click a segment to insert a point; Delete removes; double-click outside to finish.') };
    if (tool === 'pen') return { name: t('Path'), how: t('Click for corners, drag for curves; click the first point to close; Delete takes back the last point; Enter or a double-click finishes; Esc cancels.') };
    if (tool === 'brush') {
      const brush = editor.brushNode, name = brush.id.startsWith('basic-') ? t(brush.name) : brush.name;
      return { name: t('Brush'), how: t('Drag to paint with {name}: its look and effects, or its stamps along the stroke. Pick another brush below; right click an object › Use as brush to add it.', { name }) };
    }
    if (tool === 'pencil') return { name: t('Pencil'), how: t('Drag to draw freehand: it becomes a Path of smooth points you can edit; ending where it began closes it. Stays active, Esc goes back to Select.') };
    if (tool === 'text') return { name: t('Text'), how: t('Drag to add a text, or click one to type into it; stays active, Esc goes back to Select.') };
    if (tool) {
      const name = t(shapes.find((s) => s.type === tool)?.label ?? tool);
      if (tool === 'donut') return { name, how: t('Drag for its outer edge, then move for the inner one and click; double-click its button to add it in the centre; Esc cancels.') };
      if (tool === 'line') return { name, how: t('Drag on the canvas to draw it, or double-click its button to add it in the centre; stays active, Esc goes back to Select.') };
      return { name, how: t('Drag on the canvas to draw it (⇧: equal sides), or double-click its button to add it in the centre; stays active, Esc goes back to Select.') };
    }
    return { name: t('Select'), how: t('Click to select, ⇧-click to add; drag to move (⇧ along one axis, ⌥ a copy) or on empty space to select by area; arrows nudge (⇧ by 10); right click for the object menu.') };
  });

  /** Fit: the framing becomes the current content's, with no zoom or pan. */
  function refit() {
    viewBox = docViewBox;
    view = FIT;
  }

  // When the document gets a size or loses it, it is fitted; resized, the zoom and the framing stay as they were
  // (it grows or shrinks around what is in view).
  let lastDoc = '';
  $effect(() => {
    const d = JSON.stringify(editor.scene?.document ?? null);
    if (d === lastDoc) return;
    const first = lastDoc === '', had = lastDoc !== 'null';
    lastDoc = d;
    if (!first && had !== (d !== 'null')) untrack(() => queueMicrotask(refit));
  });

  // When a scene starts (or the document changes), it is fitted again.
  let lastFirst = '';
  $effect(() => {
    const first = editor.scene?.objects[0]?.id ?? '';
    if (first !== lastFirst) {
      lastFirst = first;
      framed = false;
      view = FIT;
    }
  });

  /** Pointer coordinates relative to the origin of the scaled layer. */
  const local = (e: { clientX: number; clientY: number }) => {
    const r = stage!.getBoundingClientRect();
    return [e.clientX - r.left - INSET.left, e.clientY - r.top - INSET.top] as const;
  };

  function wheel(e: WheelEvent) {
    if (!stage || !editor.scene) return;
    e.preventDefault();
    if (e.altKey) {
      view = {
        zoom: view.zoom,
        pan: {
          x: view.pan.x - wheelPixels(e.deltaX, e.deltaMode),
          y: view.pan.y - wheelPixels(e.deltaY, e.deltaMode),
        },
      };
      return;
    }
    const [x, y] = local(e);
    view = zoomAt(view, wheelFactor(e.deltaY, e.ctrlKey || e.metaKey, e.deltaMode), x, y);
  }
  // The wheel needs a non-passive listener to be able to cancel page scroll.
  $effect(() => {
    if (!stage) return;
    stage.addEventListener('wheel', wheel, { passive: false });
    return () => stage?.removeEventListener('wheel', wheel);
  });

  // Hold Space and drag, or use the middle button, to pan the canvas.
  let space = $state(false);
  let spacePanned = false;
  let panning = $state(false);
  const typing = (e: Event) => {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  };
  const shortcutBlocked = (e: Event) => {
    const target = e.target;
    return typing(e) || target instanceof Element && !!target.closest('button, select, a[href], [role="button"], [role="slider"]');
  };
  function canvasKeydown(e: KeyboardEvent) {
    if (typing(e) || editor.presenting || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    if (e.key.toLowerCase() === 'w') {
      editor.showWire = !editor.showWire;
      e.preventDefault();
    }
  }
  function keydown(e: KeyboardEvent) {
    heldKeys(e);
    // ⌘0: the Fit button, also while typing in a field (the browser would reset its own zoom).
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.code === 'Digit0' || e.code === 'Numpad0') && editor.scene && !editor.presenting) { e.preventDefault(); refit(); return; }
    if (typing(e) || !editor.scene || editor.presenting) return;
    if (e.key === 'Escape' && editor.resizingDocument) { editor.resizingDocument = false; e.preventDefault(); }
    else if (e.key === 'Escape' && donutPicking) { donutPicking(); e.preventDefault(); }
    else if (e.key === 'Escape' && editor.tool) { penPoints = []; editor.tool = null; e.preventDefault(); }
    else if (e.key === 'Enter' && editor.tool === 'pen' && penPoints.length >= 2) { e.preventDefault(); finishPen(); }
    // [ and ]: the Brush paints smaller or bigger.
    else if ((e.key === '[' || e.key === ']') && editor.tool === 'brush' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); editor.brushSize = editor.brushSize * (e.key === ']' ? 1.25 : 0.8); }
    // Delete, while drawing a path: takes back the last point (never an object).
    else if ((e.key === 'Delete' || e.key === 'Backspace') && editor.tool === 'pen' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); penPoints = penPoints.slice(0, -1); }
    else if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey && !shortcutBlocked(e)) { e.preventDefault(); editor.startPointEditing(); }
    else if (e.key.toLowerCase() === 'v' && !e.metaKey && !e.ctrlKey && !e.altKey) { editor.tool = null; editor.editingPath = null; }
    else if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey && !shortcutBlocked(e)) {
      e.preventDefault();
      if (!e.repeat) { space = true; spacePanned = false; }
    }
    else if (ARROWS[e.key] && !e.metaKey && !e.ctrlKey && !e.altKey && (e.target === document.body || e.target === stage || (e.target as Element | null)?.closest?.('[data-point-pick]'))) arrowKey(e, ARROWS[e.key]!);
    else if (e.shiftKey && e.code === 'Digit1') { e.preventDefault(); refit(); }
    else if (e.shiftKey && e.code === 'Digit0') { e.preventDefault(); view = actualSize(view, fit, box[0], box[1]); }
    // Enter, with a text selected: type into it.
    else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && editor.currentNode?.kind === 'shape' && ['text', 'path'].includes(editor.currentNode.shape)) { e.preventDefault(); editCanvasNode(editor.currentNode.id); }
  }
  const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  /**
   * Arrow keys: adjust the handle dragged last (1 screen px, 10 with Shift), or else move the selected
   * objects (1 document px, 10 with Shift). Repeated presses join one undo step (history is debounced).
   */
  function arrowKey(e: KeyboardEvent, [dx, dy]: [number, number]) {
    const step = e.shiftKey ? 10 : 1;
    const m = editor.current;
    const target = editor.handle && m && editor.handle.effect === m.id ? editor.handle : null;
    if (target?.point) {
      const h = handles.find((x) => x.name === target.point);
      if (h) { e.preventDefault(); nudgePoint(h, dx * step, dy * step); return; }
    }
    if (target?.gizmo && gizmoScreen && stage) {
      const h = gizmoScreen.handles.find((x) => x.label === target.gizmo);
      const r = stage.getBoundingClientRect();
      const from = h && toLocalNode(r.left + h.x, r.top + h.y);
      const to = h && toLocalNode(r.left + h.x + dx * step, r.top + h.y + dy * step);
      if (h && from && to) {
        e.preventDefault();
        for (const [k, v] of Object.entries(h.drag(liveParams(m!), from, to, false))) editor.setParam(k, v);
        return;
      }
    }
    const nodes = editor.selectedNodes.filter((n) => !editor.isLocked(n.id));
    if (!nodes.length) return;
    e.preventDefault();
    if (aside) { for (const n of nodes) if (n.kind !== 'camera') moveBy(n.id, placeOf(n), moveFrom(look, dx * step, dy * step)); return; }
    for (const n of nodes) {
      moveBy(n.id, placeOf(n), [dx * step, dy * step, 0]);
    }
  }
  const placeOf = (n: SceneNode) => ({ x: n.transform?.x, y: n.transform?.y, z: n.transform?.z });
  /** Puts an object that far from where it was, in the axes that change (what a formula holds stays). */
  function moveBy(id: string, from: ReturnType<typeof placeOf>, by: readonly [number, number, number]) {
    for (const [i, key] of (['x', 'y', 'z'] as const).entries()) {
      const was = from[key] ?? 0;
      if (Math.abs(by[i]!) > 1e-9 && typeof was === 'number') editor.setNode(id, key, Math.round((was + by[i]!) * 100) / 100);
    }
  }
  const isText = (n: SceneNode | null | undefined): n is SceneNode & { kind: 'shape' } => n?.kind === 'shape' && n.shape === 'text';
  let lastCanvasClick: { id: string; time: number; x: number; y: number } | null = null;
  function editCanvasNode(id: string) {
    const n = editor.scene ? locateNode(editor.scene.objects, id)?.node : null;
    if (!n || editor.isLocked(id)) return false;
    if (n.kind === 'group' && n.composition) {
      editor.selected = n.id;
      editor.openComposition(n.id);
      return true;
    }
    if (n.kind === 'shape' && n.shape === 'path') { editor.selected = n.id; editor.startPointEditing(n.id); return true; }
    return editor.editText(n.id);
  }
  /** The text object under a client point (with the Text tool: it is edited, not drawn over), or null. */
  function textAt(x: number, y: number): string | null {
    if (!editor.scene) return null;
    for (const id of drawnAt(x, y)) {
      if (isText(locateNode(editor.scene.objects, id)?.node) && !editor.isLocked(id)) return id;
    }
    return null;
  }
  // With the Text tool over a text: the text cursor, to click where the caret goes.
  let overText = $state(false);
  function hoverText(e: PointerEvent) {
    overText = editor.tool === 'text' && !editor.editingText && e.buttons === 0 && !!textAt(e.clientX, e.clientY);
  }
  /** The selected effect's list of pins (Pin › Points), if it has one. */
  const pinList = (): string | null => {
    const m = editor.current;
    return (m && Object.entries(registry.get(m.type)?.params ?? {}).find(([, s]) => s.type === 'points' && s.item === 'pin')?.[0]) ?? null;
  };
  /** The last press with a Pin selected: pressing there again adds a pin, whatever the first one selected. */
  let pinPress: { effect: string; time: number; x: number; y: number } | null = null;
  function pinByPressing(e: PointerEvent): boolean {
    const last = pinPress;
    pinPress = null;
    if (e.button !== 0 || e.shiftKey || editor.tool || !editor.scene) return false;
    if (last && e.timeStamp - last.time <= 500 && Math.hypot(e.clientX - last.x, e.clientY - last.y) <= 5) {
      editor.selected = last.effect;
      const list = pinList(), at = list && toFraction(e.clientX, e.clientY);
      if (!list || !at) return false;
      lastCanvasClick = null;
      const pins = $state.snapshot(editor.current?.params?.[list] ?? registry.get(editor.current!.type)?.params?.[list]?.default) as [number, number][];
      editor.setParam(list, [...pins, at]);
      editor.pickPoint(pins.length);
      return true;
    }
    if (pinList()) pinPress = { effect: editor.current!.id, time: e.timeStamp, x: e.clientX, y: e.clientY };
    return false;
  }
  /** Double-click on a text: type into it, on the canvas. */
  function dblclick(e: MouseEvent) {
    // (With a Pin selected it added a pin.)
    if (pinList()) return;
    if (editor.tool === 'pen') { e.preventDefault(); finishPen(); return; }
    // What is under the pointer (not e.target: on press the stage captures the pointer to drag
    // and the double-click reaches it, not the letter).
    const id = drawnAt(e.clientX, e.clientY)[0];
    if (id && editCanvasNode(id)) { e.preventDefault(); e.stopPropagation(); }
  }
  function keyup(e: KeyboardEvent) {
    heldKeys(e);
    if (e.code !== 'Space' || !space) return;
    e.preventDefault();
    space = false;
    if (!spacePanned && !shortcutBlocked(e) && editor.scene && !editor.presenting) editor.togglePlayback();
  }
  /** The canvas takes keyboard focus (arrows, shortcuts), leaving any inspector field it was in. */
  const takeFocus = () => stage?.focus({ preventScroll: true });
  function pointerdown(e: PointerEvent) {
    // The Brush's bar lies over the stage: its presses are its own (its slider listens on the document, so they bubble).
    if ((e.target as Element | null)?.closest?.('.brushes')) return;
    // Resize document ends with a click anywhere on the canvas but its handles (which stop the event).
    if (editor.resizingDocument && e.button === 0 && !space) editor.resizingDocument = false;
    if (e.button === 0 && !shortcutBlocked(e)) { e.preventDefault(); takeFocus(); }
    // A click on the canvas while it plays stops the playback, and does nothing else (what was under it was moving).
    if (editor.playing && e.button === 0 && !space) { editor.playing = false; return; }
    if (!(space || e.button === 1)) return pinByPressing(e) ? undefined : pick(e);
    e.preventDefault();
    if (space) spacePanned = true;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    panning = true;
    const x0 = e.clientX, y0 = e.clientY, p0 = view.pan;
    const move = (ev: PointerEvent) => (view = { zoom: view.zoom, pan: { x: p0.x + ev.clientX - x0, y: p0.y + ev.clientY - y0 } });
    const up = () => { panning = false; el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  // ── Handles: the selected effect's points are dragged over the drawing

  /** `px`: the point is an offset in px from the middle of the box (Halo's Offset), not a place in fractions of it. */
  interface Handle { name: string; label: string; x: number; y: number; from?: string; px?: boolean }
  let hover = $state<string | null>(null);
  let grabbing = $state<string | null>(null);

  const handleParams = $derived.by(() => {
    const m = editor.current;
    // Step gives each copy its own centre; Oscillate shares the nested modifier's pivot.
    const sharedPivot = editor.currentParent?.type === 'oscillate';
    const wiggleTransformPivot = editor.currentParent?.type === 'wiggle' && m?.type === 'transform';
    if (!m) return [];
    const def = registry.get(m.type);
    const params = def?.params ?? {};
    // Inside an effector an effect's points are places in each element, with no handle; but for those that stay
    // places in the whole drawing (Explosion's centre and vector).
    const nested = !!editor.currentParent && !sharedPivot && !wiggleTransformPivot;
    // Without those not shown (showIf): a filter's area centre, only with an area.
    const shown = (s: (typeof params)[string]) =>
      !s.showIf || Object.entries(s.showIf).every(([o, allowed]) => allowed.includes(String(m.params?.[o] ?? params[o]?.default)));
    return Object.entries(params)
      .filter(([, s]) => s.type === 'point' && s.handle !== false && (!nested || s.whole) && shown(s) && (s.in3d !== 'flat' || editor.in3d(m.id) !== 'solid'))
      .map(([name, s]) => ({ name, label: s.label ?? name, from: s.from, px: s.handle === true && (s as { unit?: string }).unit === 'px' }));
  });

  /** The node owning the selected effect: its reference box and its matrix to the document. */
  const ownerInfo = (): NodeInfo | undefined => {
    const node = editor.activeNode;
    const info = node ? nodes.get(node.id) : undefined;
    // A Field in an Effector node is a place in the scene: it measures on the document, not on a target.
    const effect = editor.currentParent ?? editor.current;
    if (!info || node?.kind !== 'effector' || effect?.type !== 'field') return info;
    const d = editor.scene?.document;
    const frame = d ? { x: (d.x ?? 0) - d.width / 2, y: (d.y ?? 0) - d.height / 2, width: d.width, height: d.height } : { x: -500, y: -500, width: 1000, height: 1000 };
    return { ...info, matrix: [1, 0, 0, 1, 0, 0], bounds: frame, refs: {} };
  };
  /**
   * The box the selected effect measures on (its fractions): the node's or, if it comes after a
   * Clone or a Mirror, what those generate. Inside Step or Range, its parent's.
   */
  const refBox = (info: NodeInfo) => {
    const id = editor.currentParent?.id ?? editor.current?.id;
    return (id && info.refs?.[id]) || info.bounds;
  };

  /** Document → stage pixels (with the current zoom and fit). */
  const docToStage = (x: number, y: number): [number, number] | null => {
    const ctm = result?.getScreenCTM();
    if (!ctm || !stage) return null;
    const p = new DOMPoint(x, y).matrixTransform(ctm);
    const r = stage.getBoundingClientRect();
    return [p.x - r.left, p.y - r.top];
  };
  let pathStageMatrix = $state<Mat>();
  $effect(() => {
    void view; void stageSize; void viewBox; void editor.showRulers;
    const frame = requestAnimationFrame(() => {
      const o = docToStage(0, 0), x = docToStage(1, 0), y = docToStage(0, 1);
      if (o && x && y) pathStageMatrix = [x[0]-o[0], x[1]-o[1], y[0]-o[0], y[1]-o[1], o[0], o[1]];
    });
    return () => cancelAnimationFrame(frame);
  });
  const clientToDoc = (clientX: number, clientY: number): [number, number] | null => {
    const ctm = result?.getScreenCTM();
    if (!ctm) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return [p.x, p.y];
  };

  const toScreen = (fx: number, fy: number): [number, number] | null => {
    const info = ownerInfo();
    if (!info) return null;
    const b = refBox(info);
    const [x, y] = apply(info.matrix, [b.x + fx * b.width, b.y + fy * b.height]);
    return docToStage(x, y);
  };
  const toFraction = (clientX: number, clientY: number): [number, number] | null => {
    const info = ownerInfo();
    const d = clientToDoc(clientX, clientY);
    const b = info && refBox(info);
    if (!info || !b || !d || b.width === 0 || b.height === 0) return null;
    const [x, y] = apply(invert(info.matrix), d);
    const r = (n: number) => Math.round(n * 1000) / 1000;
    return [r((x - b.x) / b.width), r((y - b.y) / b.height)];
  };

  /** An offset in px from the middle of the effect's box, as the fraction of the box where that is; and back. */
  const offsetToFraction = (v: [number, number]): [number, number] | null => {
    const info = ownerInfo();
    const b = info && refBox(info);
    return b && b.width > 0 && b.height > 0 ? [0.5 + v[0] / b.width, 0.5 + v[1] / b.height] : null;
  };
  const fractionToOffset = (f: [number, number]): [number, number] | null => {
    const info = ownerInfo();
    const b = info && refBox(info);
    const r = (n: number) => Math.round(n * 2) / 2;
    return b ? [r((f[0] - 0.5) * b.width), r((f[1] - 0.5) * b.height)] : null;
  };

  // ── Selection: the selected node's frame; click to select and drag to move

  type Rect = { x: number; y: number; w: number; h: number };
  type SnapFeatures = { x: number[]; y: number[] };
  let snapGuides = $state<SnapFeatures>({ x: [], y: [] });
  type GuideDrag = { axis: 'x' | 'y'; value: number; index: number | null };
  type RulerTick = { value: number; screen: number; label: string };
  let guideDrag = $state<GuideDrag | null>(null);
  let rulerTicks = $state<{ x: RulerTick[]; y: RulerTick[] }>({ x: [], y: [] });
  let selection = $state<Rect | null>(null);
  let marquee = $state<Rect | null>(null);
  /** Individual frames for every node in a multi-selection, including the active one. */
  let others = $state<Rect[]>([]);
  const rectOf = (id: string): Rect | null => {
    const info = nodes.get(id);
    if (!info || info.box.width + info.box.height === 0) return null;
    const a = docToStage(info.box.x, info.box.y);
    const b = docToStage(info.box.x + info.box.width, info.box.y + info.box.height);
    return a && b ? { x: a[0], y: a[1], w: b[0] - a[0], h: b[1] - a[1] } : null;
  };
  /**
   * A single object's frame turned as it is (rotated with it): its box before its placement, carried to the stage.
   * Null when it has no size or its placement skews it (a stretched child of a rotated group): then the upright box.
   */
  let frameTurn = $state<{ angle: number; flipped: boolean; cx: number; cy: number } | null>(null);
  const turnedOf = (id: string): { rect: Rect; angle: number; flipped: boolean } | null => {
    const info = nodes.get(id);
    if (!info) return null;
    const b = info.bounds;
    if (b.width + b.height === 0) return null;
    const q = ([[b.x, b.y], [b.x + b.width, b.y], [b.x + b.width, b.y + b.height], [b.x, b.y + b.height]] as [number, number][])
      .map((p) => docToStage(...apply(info.matrix, p)));
    if (q.some((p) => !p)) return null;
    const [q0, q1, q2, q3] = q as [number, number][];
    const u = [q1![0] - q0![0], q1![1] - q0![1]], v = [q3![0] - q0![0], q3![1] - q0![1]];
    const lu = Math.hypot(u[0]!, u[1]!), lv = Math.hypot(v[0]!, v[1]!);
    if (lu < 1e-6 || lv < 1e-6 || Math.abs(u[0]! * v[0]! + u[1]! * v[1]!) / (lu * lv) > 0.01) return null;
    const cx = (q0![0] + q2![0]) / 2, cy = (q0![1] + q2![1]) / 2;
    return { rect: { x: cx - lu / 2, y: cy - lv / 2, w: lu, h: lv }, angle: Math.atan2(u[1]!, u[0]!) * 180 / Math.PI, flipped: u[0]! * v[1]! - u[1]! * v[0]! < 0 };
  };
  $effect(() => {
    void view; void stageSize; void viewBox; void nodes;
    const node = editor.currentNode;
    const rest = editor.selectedNodes.filter((n) => n.id !== node?.id).map((n) => n.id);
    const frame = requestAnimationFrame(() => {
      const secondary = rest.map(rectOf).filter((r): r is Rect => !!r);
      const main = node ? rectOf(node.id) : null;
      const boxes = [...(main ? [main] : []), ...secondary];
      others = boxes.length > 1 ? boxes : [];
      frameTurn = null;
      if (boxes.length > 1) {
        const x = Math.min(...boxes.map(b => b.x)), y = Math.min(...boxes.map(b => b.y));
        selection = { x, y, w: Math.max(...boxes.map(b => b.x + b.w)) - x, h: Math.max(...boxes.map(b => b.y + b.h)) - y };
      } else {
        const turned = node && main && node.kind !== 'camera' && !aside ? turnedOf(node.id) : null;
        if (turned && (Math.abs(turned.angle) > 0.01 || turned.flipped)) {
          selection = turned.rect;
          frameTurn = { angle: turned.angle, flipped: turned.flipped, cx: turned.rect.x + turned.rect.w / 2, cy: turned.rect.y + turned.rect.h / 2 };
        } else selection = boxes[0] ?? null;
      }
    });
    return () => cancelAnimationFrame(frame);
  });

  function selectedTreeIds(): Set<string> {
    const ids = new Set<string>();
    const add = (node: SceneNode) => { ids.add(node.id); node.children?.forEach(add); };
    editor.selectedNodes.forEach(add);
    return ids;
  }
  function snapTargets(excluded: Set<string>): SnapFeatures {
    const x = [...(editor.scene?.guides?.x ?? [])], y = [...(editor.scene?.guides?.y ?? [])];
    if (editor.smartGuides) {
      const hidden = hiddenIds(editor.scene?.objects ?? []);
      for (const [id, info] of nodes) {
        if (excluded.has(id) || hidden.has(id) || info.kind === 'effector' || info.kind === 'camera' || info.box.width + info.box.height === 0) continue;
        const b = info.box;
        x.push(b.x, b.x + b.width / 2, b.x + b.width);
        y.push(b.y, b.y + b.height / 2, b.y + b.height);
      }
      const d = editor.scene?.document;
      const [x0, y0, width, height] = d
        ? [(d.x ?? 0) - d.width / 2, (d.y ?? 0) - d.height / 2, d.width, d.height]
        : docViewBox;
      const x1 = x0 + width, y1 = y0 + height;
      x.push(x0, (x0 + x1) / 2, x1);
      y.push(y0, (y0 + y1) / 2, y1);
    }
    return { x, y };
  }
  function snapAxis(moving: number[], targets: number[], threshold: number): { delta: number; guide: number } | null {
    let best: { delta: number; guide: number } | null = null;
    for (const a of moving) for (const b of targets) {
      const delta = b - a;
      if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) best = { delta, guide: b };
    }
    return best;
  }
  function snapBox(b: Rect, dx: number, dy: number, targets: SnapFeatures, threshold: number, axes: { x: boolean; y: boolean }) {
    const sx = axes.x ? snapAxis([b.x + dx, b.x + b.w / 2 + dx, b.x + b.w + dx], targets.x, threshold) : null;
    const sy = axes.y ? snapAxis([b.y + dy, b.y + b.h / 2 + dy, b.y + b.h + dy], targets.y, threshold) : null;
    snapGuides = { x: sx ? [sx.guide] : [], y: sy ? [sy.guide] : [] };
    return { dx: dx + (sx?.delta ?? 0), dy: dy + (sy?.delta ?? 0) };
  }
  function snapPoint(point: [number, number], targets: SnapFeatures, threshold: number, axes: { x: boolean; y: boolean }): [number, number] {
    const sx = axes.x ? snapAxis([point[0]], targets.x, threshold) : null;
    const sy = axes.y ? snapAxis([point[1]], targets.y, threshold) : null;
    snapGuides = { x: sx ? [sx.guide] : [], y: sy ? [sy.guide] : [] };
    return [point[0] + (sx?.delta ?? 0), point[1] + (sy?.delta ?? 0)];
  }
  function rebuildRulers() {
    const rect = stage?.getBoundingClientRect();
    const ctm = result?.getScreenCTM();
    if (!rect || !ctm) return (rulerTicks = { x: [], y: [] });
    const scale = Math.abs(ctm.a) || 1;
    const raw = 64 / scale;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= raw) ?? 10 * power;
    // One layout read for the whole pass: asking the DOM per tick (and per grid line) forced a layout
    // each time — hundreds per redraw on a tall document.
    const toStage = (x: number, y: number): [number, number] => {
      const p = new DOMPoint(x, y).matrixTransform(ctm);
      return [p.x - rect.left, p.y - rect.top];
    };
    const inv = ctm.inverse();
    const clientToDoc = (cx: number, cy: number): [number, number] => {
      const p = new DOMPoint(cx, cy).matrixTransform(inv);
      return [p.x, p.y];
    };
    const docToStage = toStage;
    const rulerTop = INSET.top;
    const x0 = clientToDoc(rect.left + INSET.left, rect.top + rulerTop)?.[0] ?? 0;
    const x1 = clientToDoc(rect.right, rect.top + rulerTop)?.[0] ?? 0;
    const y0 = clientToDoc(rect.left + INSET.left, rect.top + rulerTop)?.[1] ?? 0;
    const y1 = clientToDoc(rect.left + INSET.left, rect.bottom)?.[1] ?? 0;
    const make = (a: number, b: number, axis: 'x' | 'y'): RulerTick[] => {
      const lo = Math.min(a, b), hi = Math.max(a, b);
      const first = Math.ceil(lo / step) * step;
      const decimals = step >= 1 ? 0 : Math.min(4, Math.max(1, -Math.floor(Math.log10(step))));
      const out: RulerTick[] = [];
      for (let value = first, guard = 0; value <= hi && guard < 300; value += step, guard++) {
        const p = axis === 'x' ? docToStage(value, 0) : docToStage(0, value);
        if (p) out.push({ value, screen: axis === 'x' ? p[0] : p[1], label: Number(value.toFixed(decimals)).toString() });
      }
      return out;
    };
    rulerTicks = { x: make(x0, x1, 'x'), y: make(y0, y1, 'y') };
    rebuildGrid(rect, scale, toStage, clientToDoc);
  }

  // ── Grid (View > Grid): document-aligned lines in stage pixels. The step is the smallest 1-2-5 step that
  // keeps lines at least GRID_MIN px apart on screen; every 5th (step 2…) or 10th line is a major one.
  const GRID_MIN = 12;
  let grid = $state<{ minor: string; major: string }>({ minor: '', major: '' });
  function rebuildGrid(rect: DOMRect, scale: number, docToStage: (x: number, y: number) => [number, number], clientToDoc: (x: number, y: number) => [number, number]) {
    if (!editor.showGrid) return void (grid = { minor: '', major: '' });
    const raw = GRID_MIN / scale;
    const power = 10 ** Math.floor(Math.log10(raw));
    const mantissa = [1, 2, 5, 10].find((n) => n * power >= raw) ?? 10;
    const step = mantissa * power;
    const every = mantissa === 2 ? 5 : 10;
    const a = clientToDoc(rect.left, rect.top), b = clientToDoc(rect.right, rect.bottom);
    if (!a || !b) return void (grid = { minor: '', major: '' });
    let minor = '', major = '';
    const lines = (lo: number, hi: number, axis: 'x' | 'y') => {
      const first = Math.ceil(Math.min(lo, hi) / step);
      const last = Math.floor(Math.max(lo, hi) / step);
      for (let k = first, guard = 0; k <= last && guard < 2000; k++, guard++) {
        const p = axis === 'x' ? docToStage(k * step, 0) : docToStage(0, k * step);
        if (!p) continue;
        const v = Math.round(axis === 'x' ? p[0] : p[1]) + 0.5;
        const d = axis === 'x' ? `M${v} 0V${rect.height}` : `M0 ${v}H${rect.width}`;
        if (k % every === 0) major += d;
        else minor += d;
      }
    };
    lines(a[0], b[0], 'x');
    lines(a[1], b[1], 'y');
    grid = { minor, major };
  }
  $effect(() => {
    void view; void stageSize; void viewBox; void nodes; void editor.scene?.document; void editor.showGrid;
    const frame = requestAnimationFrame(rebuildRulers);
    return () => cancelAnimationFrame(frame);
  });

  function setGuides(axis: 'x' | 'y', values: number[]) {
    if (!editor.scene) return;
    editor.scene.guides = { x: [...(editor.scene.guides?.x ?? [])], y: [...(editor.scene.guides?.y ?? [])], [axis]: values };
    if (!editor.scene.guides.x.length && !editor.scene.guides.y.length) delete editor.scene.guides;
    editor.record(true);
  }
  function removeGuide(axis: 'x' | 'y', index: number, e: MouseEvent) {
    e.preventDefault(); e.stopPropagation();
    const values = [...(editor.scene?.guides?.[axis] ?? [])];
    values.splice(index, 1);
    setGuides(axis, values);
  }
  function dragGuide(axis: 'x' | 'y', e: PointerEvent, index: number | null = null) {
    if (!editor.scene || !stage || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const initial = index === null ? clientToDoc(e.clientX, e.clientY)?.[axis === 'x' ? 0 : 1] : editor.scene.guides?.[axis][index];
    if (initial === undefined) return;
    guideDrag = { axis, index, value: initial };
    const move = (ev: PointerEvent) => {
      const p = clientToDoc(ev.clientX, ev.clientY);
      if (p) guideDrag = { axis, index, value: p[axis === 'x' ? 0 : 1] };
    };
    const up = (ev: PointerEvent) => {
      const current = guideDrag;
      const rect = stage!.getBoundingClientRect();
      const onRuler = editor.showRulers && (axis === 'x'
        ? ev.clientY >= rect.top && ev.clientY <= rect.top + 20
        : ev.clientX >= rect.left && ev.clientX <= rect.left + 20);
      if (current && (index !== null || !onRuler)) {
        const values = [...(editor.scene?.guides?.[axis] ?? [])];
        if (onRuler && index !== null) values.splice(index, 1);
        else if (index === null) values.push(current.value);
        else values[index] = current.value;
        setGuides(axis, values);
      }
      guideDrag = null;
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  // ── Arrange: align and distribute the selection (in the document), flip

  function arrange(moves: Move[]) {
    if (!editor.scene) return;
    // Seen from a side: along the axes seen, in depth too.
    if (aside) {
      for (const { id, dx, dy } of moves) {
        const at = locateNode(editor.scene.objects, id), parent = at?.parent ? nodes.get(at.parent.id) : undefined;
        if (!at || at.node.kind === 'camera' || (!dx && !dy)) continue;
        const zoom = zoomOf(nodes.get(id), look), [x, y, z] = moveFrom(look, dx / zoom, dy / zoom), m = parent ? invert((parent.placed ?? parent).matrix) : [1, 0, 0, 1, 0, 0];
        moveBy(id, placeOf(at.node), [m[0]! * x + m[2]! * y, m[1]! * x + m[3]! * y, z]);
      }
      editor.record(true);
      return;
    }
    // From the document to each one's group coordinates.
    editor.moveNodes(
      moves.map(({ id, dx, dy }) => {
        const at = locateNode(editor.scene!.objects, id);
        const parentInfo = at?.parent ? nodes.get(at.parent.id) : undefined;
        if (!parentInfo) return { id, dx, dy };
        const m = invert(parentInfo.matrix);
        return { id, dx: m[0] * dx + m[2] * dy, dy: m[1] * dx + m[3] * dy };
      }),
    );
  }
  const items = () => editor.selectedNodes.flatMap((n) => {
    const info = nodes.get(n.id);
    return info ? [{ id: n.id, box: info.box }] : [];
  });
  const booleans = [
    { mode: 'union', icon: 'bool-union', label: t('union') },
    { mode: 'subtract', icon: 'bool-subtract', label: t('subtract (back minus front)') },
    { mode: 'intersect', icon: 'bool-intersect', label: t('intersect') },
    { mode: 'exclude', icon: 'bool-exclude', label: t('exclude') },
  ];
  // Arrange toolbar readout: the label of the button under the pointer or with focus.
  let arrangeHint = $state<string | null>(null);
  let arrangeHintHideTimer: ReturnType<typeof setTimeout> | undefined;
  function showArrangeHint(e: Event) {
    clearTimeout(arrangeHintHideTimer);
    const label = (e.target as Element).closest('button')?.getAttribute('aria-label');
    // Separators have no label: keep the previous hint while the pointer crosses them.
    if (label) arrangeHint = label;
  }
  function hideArrangeHintSoon() {
    clearTimeout(arrangeHintHideTimer);
    arrangeHintHideTimer = setTimeout(() => (arrangeHint = null), 140);
  }
  const alignments: { how: Align; icon: string; label: string }[] = [
    { how: 'left', icon: 'align-left', label: t('Align left') },
    { how: 'hcenter', icon: 'align-hcenter', label: t('Align centers horizontally') },
    { how: 'right', icon: 'align-right', label: t('Align right') },
    { how: 'top', icon: 'align-top', label: t('Align top') },
    { how: 'vcenter', icon: 'align-vcenter', label: t('Align centers vertically') },
    { how: 'bottom', icon: 'align-bottom', label: t('Align bottom') },
  ];

  // ── Scale and rotate from the frame: corners to scale (uniformly), just outside them to rotate.
  // Everything rotates and scales around the node's centre (its pivot), as in its attributes.

  type Corner = 'nw' | 'ne' | 'se' | 'sw';
  const corners: Corner[] = ['nw', 'ne', 'se', 'sw'];
  type Edge = 'n' | 'e' | 's' | 'w';
  const edges: Edge[] = ['n', 'e', 's', 'w'];
  const cornerAt = (c: Corner, b: { x: number; y: number; w: number; h: number }) => ({
    x: c === 'nw' || c === 'sw' ? b.x : b.x + b.w,
    y: c === 'nw' || c === 'ne' ? b.y : b.y + b.h,
  });
  const edgeAt = (edge: Edge, b: { x: number; y: number; w: number; h: number }) => ({
    x: edge === 'w' ? b.x : edge === 'e' ? b.x + b.w : b.x + b.w / 2,
    y: edge === 'n' ? b.y : edge === 's' ? b.y + b.h : b.y + b.h / 2,
  });
  // ── The document's own frame: after Document › Resize document, its corners and edges resize it (a click
  // anywhere else on the canvas, Escape, a selection or a tool ends it). An edge moves alone
  // (the opposite one stays, and so does the drawing: the document's centre follows); ⌥ grows it around its
  // centre; ⇧ on a corner keeps its proportions.
  let docFrame = $state<Rect | null>(null);
  $effect(() => {
    void view; void stageSize; void viewBox;
    const d = editor.scene?.document;
    const b = d ? { x: (d.x ?? 0) - d.width / 2, y: (d.y ?? 0) - d.height / 2, w: d.width, h: d.height } : null;
    const frame = requestAnimationFrame(() => {
      const p = b && docToStage(b.x, b.y), q = b && docToStage(b.x + b.w, b.y + b.h);
      docFrame = p && q ? { x: p[0], y: p[1], w: q[0] - p[0], h: q[1] - p[1] } : null;
    });
    return () => cancelAnimationFrame(frame);
  });
  $effect(() => {
    if (editor.resizingDocument && (editor.selectedNodes.length || editor.tool || editor.playing || !editor.scene?.document)) editor.resizingDocument = false;
  });
  function resizeDocument(e: PointerEvent, handle: Corner | Edge) {
    const d = editor.scene?.document;
    const start = clientToDoc(e.clientX, e.clientY);
    if (!d || !start || e.button !== 0 || !stage) return;
    e.preventDefault();
    e.stopPropagation();
    const d0 = { width: d.width, height: d.height, x: d.x ?? 0, y: d.y ?? 0 };
    const sx = handle.includes('e') ? 1 : handle.includes('w') ? -1 : 0;
    const sy = handle.includes('s') ? 1 : handle.includes('n') ? -1 : 0;
    const r = stage.getBoundingClientRect();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const now = clientToDoc(ev.clientX, ev.clientY);
      if (!now) return;
      const k = ev.altKey ? 2 : 1;
      let w = Math.max(1, Math.round(d0.width + sx * (now[0] - start[0]) * k));
      let h = Math.max(1, Math.round(d0.height + sy * (now[1] - start[1]) * k));
      if (ev.shiftKey && sx && sy) {
        const f = Math.max(w / d0.width, h / d0.height);
        [w, h] = [Math.max(1, Math.round(d0.width * f)), Math.max(1, Math.round(d0.height * f))];
      }
      editor.setDocument({
        width: w, height: h,
        x: ev.altKey ? d0.x : d0.x + (sx * (w - d0.width)) / 2,
        y: ev.altKey ? d0.y : d0.y + (sy * (h - d0.height)) / 2,
      }, false);
      gesture = { text: `${w} × ${h} px`, x: ev.clientX - r.left + 14, y: ev.clientY - r.top + 14 };
    };
    const up = () => {
      gesture = null;
      editor.flush();
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  /** What is being done with the frame, for the label next to the pointer. */
  let gesture = $state<{ text: string; x: number; y: number; left?: boolean } | null>(null);
  // The keys held, for a 3D shape's axis handles: none moves it, Alt turns it, Cmd grows it along the axis,
  // Cmd + Shift grows it all over.
  let held = $state({ alt: false, ctrl: false, shift: false });
  const heldKeys = (e: KeyboardEvent | PointerEvent) => { held = { alt: e.altKey, ctrl: e.metaKey, shift: e.shiftKey }; };
  const solidMode = $derived(held.alt ? 'turn' : held.ctrl && held.shift ? 'scaleAll' : held.ctrl ? 'scale' : 'move');

  function transformFrom(e: PointerEvent, mode: 'scale' | 'rotate' | 'stretch-x-left' | 'stretch-x-right' | 'stretch-y-top' | 'stretch-y-bottom') {
    const node = editor.currentNode && nodes.has(editor.currentNode.id) ? editor.currentNode : editor.selectedNodes.find(n => nodes.has(n.id));
    const info = node ? nodes.get(node.id) : undefined;
    if (!node || !info || !stage || space) return;
    e.preventDefault();
    e.stopPropagation();
    // Cancelling the pointerdown keeps focus where it was (an inspector field…): take it, so the
    // arrow keys move the object just scaled or rotated, not the last effect handle.
    takeFocus();
    editor.handle = null;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const multiple = editor.selectedNodes.length > 1;
    const scaleAll = multiple && mode === 'scale' ? editor.captureSelectionScale() : null;
    const pivot: [number, number] | null = multiple && selection ? [selection.x + selection.w / 2, selection.y + selection.h / 2] : docToStage(...apply(info.matrix, info.pivot ?? pivotPoint(info.bounds, placementOf(node).pivot)));
    if (!pivot) return;
    const r = stage.getBoundingClientRect();
    const at = (ev: PointerEvent) => [ev.clientX - r.left - pivot[0], ev.clientY - r.top - pivot[1]] as const;
    const [x0, y0] = at(e);
    const p0 = placementOf(node);
    const d0 = Math.hypot(x0, y0) || 1;
    const a0 = Math.atan2(y0, x0);
    const startDoc = clientToDoc(e.clientX, e.clientY);
    const pivotDoc = apply(info.matrix, info.pivot ?? pivotPoint(info.bounds, p0.pivot));
    const toLocal = invert(info.matrix);
    const localStart = startDoc ? apply(toLocal, startDoc) : null;
    const localPivot = apply(toLocal, pivotDoc);
    const targets = snapTargets(selectedTreeIds());
    const threshold = 8 / Math.abs(result?.getScreenCTM()?.a || 1);
    // A primitive resizes through its size values (width, radius…), not its scale: formulas that read them
    // keep working, and the scale stays for whoever sets it on purpose.
    const byValues = !multiple && node.kind === 'shape' && !!info.pivot && !!info.origin ? shapeResizes(node.shape) : null;
    const params0 = node.kind === 'shape' ? $state.snapshot(node.params) as Record<string, unknown> : {};
    // `free`: a stretch on one or both axes, which shapes sized by one value (a Donut's radius) can't take.
    const resizeTo = (sx: number, sy: number, fixed: Vec2, free: boolean) => {
      if (node.kind !== 'shape' || !byValues || !info.pivot || !info.origin) return false;
      if (!(free ? byValues.axes : byValues.uniform)) return false;
      const params = resizeShapeParams(node.shape, params0, sx, sy);
      if (!params) return false;
      // The offset is in the node's parent space, the same as x and y.
      const [dx, dy] = resizeOffset(p0, info.pivot, info.origin, fixed, sx, sy);
      editor.resizeShape(node.id, params, p0.x + dx, p0.y + dy);
      return true;
    };
    const sizeText = (sx: number, sy: number) => {
      const w = info.bounds.width * sx, h = info.bounds.height * sy;
      return `${Math.round(w)} × ${Math.round(h)} px`;
    };
    const move = (ev: PointerEvent) => {
      let [x, y] = at(ev);
      const label = { x: ev.clientX - r.left + 14, y: ev.clientY - r.top + 14 };
      if (mode === 'scale' || mode.startsWith('stretch-')) {
        let doc = clientToDoc(ev.clientX, ev.clientY);
        if (doc) {
          const axes = mode === 'stretch-x-left' || mode === 'stretch-x-right' ? { x: true, y: false }
            : mode === 'stretch-y-top' || mode === 'stretch-y-bottom' ? { x: false, y: true }
              : { x: true, y: true };
          doc = snapPoint(doc, targets, threshold, axes);
          const snapped = docToStage(doc[0], doc[1]);
          if (snapped) [x, y] = [snapped[0] - pivot[0], snapped[1] - pivot[1]];
        } else snapGuides = { x: [], y: [] };
        const edgeStretch = mode.startsWith('stretch-');
        const freeform = edgeStretch || (ev.shiftKey && !multiple);
        if (freeform && !multiple && localStart && doc) {
          const local = apply(toLocal, doc);
          const fixedX = mode === 'stretch-x-left' ? info.bounds.x + info.bounds.width : info.bounds.x;
          const fixedY = mode === 'stretch-y-top' ? info.bounds.y + info.bounds.height : info.bounds.y;
          const measureX = edgeStretch ? fixedX : localPivot[0];
          const measureY = edgeStretch ? fixedY : localPivot[1];
          const rx = Math.max(0.01, Math.abs((local[0] - measureX) / (localStart[0] - measureX || 1)));
          const ry = Math.max(0.01, Math.abs((local[1] - measureY) / (localStart[1] - measureY || 1)));
          const vx = mode.startsWith('stretch-y-') ? 1 : rx, vy = mode.startsWith('stretch-x-') ? 1 : ry;
          if (resizeTo(vx, vy, edgeStretch ? [fixedX, fixedY] : info.pivot ?? localPivot, true)) {
            gesture = { text: sizeText(vx, vy), ...label };
            return;
          }
          const sx = Math.max(0.01, p0.stretch?.[0] ?? 1) * rx;
          const sy = Math.max(0.01, p0.stretch?.[1] ?? 1) * ry;
          const next: [number, number] = [mode.startsWith('stretch-y-') ? (p0.stretch?.[0] ?? 1) : sx, mode.startsWith('stretch-x-') ? (p0.stretch?.[1] ?? 1) : sy];
          editor.setNode(node.id, 'stretch', next);
          if (edgeStretch) {
            const axisX = mode.startsWith('stretch-x-');
            const factor = axisX ? next[0] / (p0.stretch?.[0] ?? 1) - 1 : next[1] / (p0.stretch?.[1] ?? 1) - 1;
            const distance = (axisX ? fixedX - localPivot[0] : fixedY - localPivot[1]) * factor;
            const dx = axisX ? -info.matrix[0] * distance : -info.matrix[2] * distance;
            const dy = axisX ? -info.matrix[1] * distance : -info.matrix[3] * distance;
            const parent = editor.scene ? locateNode(editor.scene.objects, node.id)?.parent : null;
            const parentMatrix = parent ? nodes.get(parent.id)?.matrix : null;
            const parentInv = parentMatrix ? invert(parentMatrix) : [1, 0, 0, 1, 0, 0] as const;
            const px = parentInv[0] * dx + parentInv[2] * dy;
            const py = parentInv[1] * dx + parentInv[3] * dy;
            if (!isNumericExpression(node.transform?.x)) editor.setNode(node.id, 'x', p0.x + px);
            if (!isNumericExpression(node.transform?.y)) editor.setNode(node.id, 'y', p0.y + py);
          }
          gesture = { text: `${next[0].toFixed(2)} × ${next[1].toFixed(2)}`, ...label };
          return;
        }
        const factor = Math.max(0.01, Math.hypot(x, y) / d0);
        if (info.pivot && resizeTo(factor, factor, info.pivot, false)) {
          gesture = { text: sizeText(factor, factor), ...label };
          return;
        }
        const k = Math.round((scaleAll ? factor : p0.scale * factor) * 100) / 100;
        if (scaleAll) scaleAll(k); else editor.setNode(node.id, 'scale', k);
        gesture = { text: `× ${k.toFixed(2)}`, ...label };
      } else {
        snapGuides = { x: [], y: [] };
        let deg = p0.rotation + ((Math.atan2(y, x) - a0) * 180) / Math.PI;
        deg = ev.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
        deg = ((((deg + 180) % 360) + 360) % 360) - 180;
        editor.setNode(node.id, 'rotation', deg);
        gesture = { text: `${deg}°`, ...label };
      }
    };
    const up = () => {
      gesture = null;
      snapGuides = { x: [], y: [] };
      editor.flush();
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  // ── Transform centre: a cross with a circle that is dragged (⇧ = corners, edges and centre)

  let pivotAt = $state<[number, number] | null>(null);
  $effect(() => {
    void view; void stageSize; void viewBox; void nodes;
    const node = editor.currentNode;
    const pv = node ? $state.snapshot(placementOf(node).pivot) : undefined;
    const frame = requestAnimationFrame(() => {
      const info = node ? nodes.get(node.id) : undefined;
      // The pivot the engine turns it on (a text with live values turns on its anchor unless given one).
      pivotAt = info ? docToStage(...apply(info.matrix, info.pivot ?? pivotPoint(info.bounds, pv as [number, number] | undefined))) : null;
    });
    return () => cancelAnimationFrame(frame);
  });

  function dragPivot(e: PointerEvent) {
    const node = editor.currentNode;
    const info = node ? nodes.get(node.id) : undefined;
    if (!node || !info || space) return;
    e.preventDefault();
    e.stopPropagation();
    takeFocus();
    editor.handle = null;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const b = info.bounds;
    // The starting matrix: while dragging, the object does not move.
    const inv = invert(info.matrix);
    const r = stage!.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const d = clientToDoc(ev.clientX, ev.clientY);
      if (!d || !b.width || !b.height) return;
      const [lx, ly] = apply(inv, d);
      let f: [number, number] = [(lx - b.x) / b.width, (ly - b.y) / b.height];
      if (ev.shiftKey) f = [Math.round(f[0] * 2) / 2, Math.round(f[1] * 2) / 2];
      editor.setPivot(node.id, f);
      gesture = { text: `pivot ${f[0].toFixed(2)}, ${f[1].toFixed(2)}`, x: ev.clientX - r.left + 14, y: ev.clientY - r.top + 14 };
    };
    const up = () => {
      gesture = null;
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  // ── Drawing primitives: with a tool armed, dragging sets size and place.
  // While dragging, the real shape shows (with its default style), not a rectangle.

  /** Parameters and centre (in the document) of a primitive drawn from `a` to `b`. */
  function sized(type: string, a: [number, number], b: [number, number], square: boolean) {
    let dx = b[0] - a[0], dy = b[1] - a[1];
    if ((square || type === 'donut') && type !== 'line') dx = dy = Math.max(Math.abs(dx), Math.abs(dy)) * Math.sign(dx || 1);
    const center = { x: a[0] + dx / 2, y: a[1] + dy / 2 };
    const r2 = (n: number) => Math.max(1, Math.round(n));
    const params: Record<string, unknown> =
      type === 'rectangle' || type === 'ellipse'
        ? { width: r2(Math.abs(dx)), height: r2(Math.abs(dy)) }
        : type === 'line'
          ? { length: r2(Math.hypot(dx, dy)), angle: Math.round((Math.atan2(dy, dx) * 180) / Math.PI) }
          : type === 'arrow'
            ? { length: r2(Math.abs(dx)), width: r2(Math.abs(dy) / 3) }
          : type === 'cross'
            ? { size: r2(Math.max(Math.abs(dx), Math.abs(dy))), width: r2(Math.max(Math.abs(dx), Math.abs(dy)) * 0.2) }
          : type === 'donut'
            ? { radius: r2(Math.max(Math.abs(dx), Math.abs(dy)) / 2), innerRadius: r2(Math.max(Math.abs(dx), Math.abs(dy)) * 0.28) }
          : type === 'pawn'
            ? { height: r2(Math.max(Math.abs(dy), Math.abs(dx) * (200 / 120))) }
            : type === 'text'
              ? { size: r2(Math.abs(dy)) }
            : { radius: r2(Math.max(Math.abs(dx), Math.abs(dy)) / 2) };
    return { params, center };
  }

  /** The shape being drawn: path and style, already placed in the document. */
  let draft = $state<{ d: string; fill: string; stroke?: string; width?: string; x: number; y: number; inner?: number } | null>(null);
  let penPoints = $state<{ x: number; y: number; hx: number; hy: number }[]>([]);
  let penPreview = $derived(penPoints.map((p, i) => i === 0 ? `M${p.x} ${p.y}` : `C${penPoints[i - 1]!.hx} ${penPoints[i - 1]!.hy} ${p.x - (p.hx - p.x)} ${p.y - (p.hy - p.y)} ${p.x} ${p.y}`).join(' '));
  function finishPen(closed = false) {
    if (penPoints.length < 2 || !editor.scene) return;
    const points = [...penPoints];
    const last = points.at(-1)!, before = points.at(-2)!;
    if (Math.hypot(last.x - before.x, last.y - before.y) < 1) points.pop();
    if (points.length < 2) return;
    placePath({ closed, points: points.map((p) => ({
      point: [p.x, p.y], in: [p.x - p.hx, p.y - p.hy], out: [p.hx - p.x, p.hy - p.y],
      mode: Math.hypot(p.hx - p.x, p.hy - p.y) > .01 ? 'symmetric' : 'corner',
    })) });
    penPoints = []; editor.startPointEditing();
  }
  /**
   * A drawn contour (points and handles in document coordinates) as a new Path: inside the selected group
   * when there is one (in its coordinates), centred on its points, with the editor's stroke colour.
   */
  function placePath(contour: PathContour, keepTool = false, record = true) {
    const group = editor.currentNode;
    const parent = group?.kind === 'group' && !group.composition ? nodes.get(group.id) : undefined;
    const inv = parent ? invert(parent.matrix) : null;
    const local = (p: Vec2): Vec2 => inv ? apply(inv, p) as Vec2 : p;
    const pts = contour.points.map((q) => {
      const point = local(q.point);
      const handle = (h: Vec2): Vec2 => { const a = local([q.point[0] + h[0], q.point[1] + h[1]]); return [a[0] - point[0], a[1] - point[1]]; };
      return { ...q, point, in: handle(q.in), out: handle(q.out) };
    });
    const cx = pts.reduce((sum, p) => sum + p.point[0], 0) / pts.length;
    const cy = pts.reduce((sum, p) => sum + p.point[1], 0) / pts.length;
    const contours: PathContour[] = [{ closed: contour.closed, points: pts.map((p) => ({ ...p, point: [p.point[0] - cx, p.point[1] - cy] })) }];
    editor.addShape('path', { contours, fill: contour.closed, stroke: true, strokeColor: editor.strokeOn ? editor.strokeColor : editor.fillColor, strokeWidth: 2 }, { x: cx, y: cy }, { keepTool, record });
  }
  /**
   * The pencil: a freehand stroke while the pointer is down, made a Path on release (thinned to a few
   * smooth points, about 2 screen px from the stroke; closed when it ends where it began). It stays armed.
   */
  // Each sample: x, y (document px), when (s) and the pen's pressure (0–1; a mouse gives 0.5).
  let pencilStroke = $state<[number, number, number, number][]>([]);
  const pencilPreview = $derived(pencilStroke.length > 1 ? `M${pencilStroke.map((p) => `${p[0]} ${p[1]}`).join(' L')}` : '');
  /**
   * The Brush while it paints: the stroke so far, made with the brush (its look, or its stamps along it), once a
   * frame. Released, the stroke is placed as ever and this goes.
   */
  let liveBrush = $state<SVGSVGElement | null>(null);
  let liveFrame = 0;
  const liveEngine = createEngine(builtins);
  function paintLive() {
    liveFrame = 0;
    const el = liveBrush, scene = editor.scene;
    if (!el || !scene || pencilStroke.length < 2) { el?.replaceChildren(); return; }
    const px = 1 / Math.abs(result?.getScreenCTM()?.a || 1);
    const stroke = { kind: 'shape', id: 'live-brush-stroke', name: 'Stroke', shape: 'path', stack: [],
      params: { contours: [freehandContour(pencilStroke, 2 * px, false)], fill: false, stroke: true, strokeColor: editor.strokeOn ? editor.strokeColor : editor.fillColor, strokeWidth: 2 } } as const;
    try {
      const node = structuredClone(stroke) as unknown as Parameters<typeof brushStroke>[1];
      const stamp = brushStroke(scene.objects, node, editor.brushNode, editor.brushSize);
      renderInto(el, liveEngine.evaluateDocument({ version: 1, objects: stamp ? [stamp, { ...node, visible: false }] : [node] }).geometry);
      // (renderInto frames it to the drawing: it stays in the canvas's view.)
      el.setAttribute('viewBox', viewBox.join(' '));
    } catch { el.replaceChildren(); }
  }
  /** The Brush's cursor: where the pointer is over the canvas (document px), to draw a circle as wide as it paints. */
  let brushAt = $state<Vec2 | null>(null);
  const brushRadius = $derived(editor.tool === 'brush' ? (brushWidth(editor.brushNode) * editor.brushSize) / 2 : 0);
  function trackBrush(e: PointerEvent) {
    brushAt = editor.tool === 'brush' && !(e.target as Element | null)?.closest?.('.brushes') ? clientToDoc(e.clientX, e.clientY) : null;
  }
  function drawPencil(e: PointerEvent) {
    const q = clientToDoc(e.clientX, e.clientY); if (!q || !editor.scene) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const px = 1 / Math.abs(result?.getScreenCTM()?.a || 1);
    const pressure = (ev: PointerEvent) => ev.pointerType === 'mouse' || !ev.pressure ? 0.5 : ev.pressure;
    pencilStroke = [[q[0], q[1], e.timeStamp / 1000, pressure(e)]];
    const move = (ev: PointerEvent) => {
      for (const c of ev.getCoalescedEvents?.() ?? [ev]) { const h = clientToDoc(c.clientX, c.clientY); if (h) pencilStroke.push([h[0], h[1], c.timeStamp / 1000, pressure(c)]); }
      if (editor.tool === 'brush' && !liveFrame) liveFrame = requestAnimationFrame(paintLive);
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      const stroke = pencilStroke; pencilStroke = [];
      if (liveFrame) cancelAnimationFrame(liveFrame);
      liveFrame = 0; liveBrush?.replaceChildren();
      if (stroke.length < 2) return;
      const first = stroke[0]!, last = stroke.at(-1)!;
      let length = 0;
      for (let i = 1; i < stroke.length; i++) length += Math.hypot(stroke[i]![0] - stroke[i - 1]![0], stroke[i]![1] - stroke[i - 1]![1]);
      if (length < 3 * px) return;
      const closed = length > 40 * px && Math.hypot(last[0] - first[0], last[1] - first[1]) < 10 * px;
      // The Brush: the stroke made like the brush (its effects, or stamps along it), as one step.
      const brush = editor.tool === 'brush';
      placePath(freehandContour(stroke, 2 * px, closed), true, !brush);
      if (brush && editor.selected) editor.paintWithBrush(editor.selected);
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  function drawPen(e: PointerEvent) {
    const q = clientToDoc(e.clientX, e.clientY); if (!q) return;
    e.preventDefault();
    if (penPoints.length >= 3) { const first = docToStage(penPoints[0]!.x, penPoints[0]!.y), r = stage!.getBoundingClientRect(); if (first && Math.hypot(first[0]+r.left-e.clientX, first[1]+r.top-e.clientY) < 10) return finishPen(true); }
    const p = { x: q[0], y: q[1], hx: q[0], hy: q[1] };
    penPoints = [...penPoints, p];
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => { const h = clientToDoc(ev.clientX, ev.clientY); if (h) penPoints[penPoints.length - 1] = { ...p, hx: h[0], hy: h[1] }; };
    const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  function drawShape(e: PointerEvent) {
    const type = editor.tool;
    if (!type || !stage) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY;
    const start = clientToDoc(sx, sy);
    const move = (ev: PointerEvent) => {
      const now = clientToDoc(ev.clientX, ev.clientY);
      if (!start || !now || Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return (draft = null, gesture = null);
      const { params, center } = sized(type, start, now, ev.shiftKey);
      const built = buildShape(type, params);
      const shape = built.shapes[0]!;
      const st = shape.style;
      draft = { d: toPathData(shape), fill: st.fill ?? 'none', stroke: st.stroke, width: st['stroke-width'], x: center.x, y: center.y };
      // Its size beside the pointer, as when resizing (a line: its length and angle).
      const box = bounds(built), r = stage!.getBoundingClientRect();
      const text = type === 'line' ? `${params.length} px · ${params.angle}°` : `${Math.round(box.width)} × ${Math.round(box.height)} px`;
      gesture = { text, x: ev.clientX - r.left + 14, y: ev.clientY - r.top + 14 };
    };
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      draft = null;
      gesture = null;
      const end = clientToDoc(ev.clientX, ev.clientY);
      if (!start || !end) return;
      // A click: at its default size, centred where clicked.
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return editor.addShape(type, {}, { x: start[0], y: start[1] }, { keepTool: true });
      const { params, center } = sized(type, start, end, ev.shiftKey);
      // Donut: the outer circle is drawn; now the pointer sets the hole and a click fixes it.
      if (type === 'donut') return pickDonutInner(Number(params.radius), center);
      editor.addShape(type, params, center, { keepTool: true });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  /**
   * Second step of drawing a Donut: its inner circle, highlighted, follows the pointer (its distance to
   * the centre) until a click fixes it. Escape cancels the donut.
   */
  let donutPicking: (() => void) | null = null;
  function pickDonutInner(radius: number, center: { x: number; y: number }) {
    const show = (inner: number) => {
      const shape = buildShape('donut', { radius, innerRadius: inner }).shapes[0]!;
      const st = shape.style;
      draft = { d: toPathData(shape), fill: st.fill ?? 'none', stroke: st.stroke, width: st['stroke-width'], x: center.x, y: center.y, inner };
    };
    const innerAt = (ev: PointerEvent) => {
      const p = clientToDoc(ev.clientX, ev.clientY);
      return p ? Math.min(radius, Math.max(0, Math.round(Math.hypot(p[0] - center.x, p[1] - center.y)))) : (draft?.inner ?? 0);
    };
    const move = (ev: PointerEvent) => show(innerAt(ev));
    const down = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      const inner = innerAt(ev);
      stop();
      editor.addShape('donut', { radius, innerRadius: inner }, center, { keepTool: true });
    };
    const stop = () => {
      draft = null;
      donutPicking = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', down, true);
    };
    donutPicking = stop;
    show(Math.round(radius * 0.56));
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerdown', down, true);
  }
  $effect(() => () => donutPicking?.());

  /** Double-click on the tool: the primitive, at its default size, at the centre of the view. */
  function centerShape(type: string) {
    const r = stage?.getBoundingClientRect();
    const c = r && clientToDoc(r.left + r.width / 2, r.top + r.height / 2);
    editor.addShape(type, {}, c ? { x: c[0], y: c[1] } : undefined);
  }
  // Passed to the app so the rail (outside the canvas) can place primitives at the centre.
  $effect(() => {
    placeAtCenter = centerShape;
  });

  function selectByDragging(e: PointerEvent) {
    if (!stage || editor.playing || editor.tool || editor.editingPath || editor.editingText) return;
    const start = clientToDoc(e.clientX, e.clientY);
    if (!start) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    const rect = stage.getBoundingClientRect();
    const previous = editor.selectedNodes.map(n => n.id);
    const additive = e.shiftKey;
    el.setPointerCapture(e.pointerId);
    let dragged = false;
    let hits: string[] = [];
    const move = (ev: PointerEvent) => {
      if (!dragged && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
      const end = clientToDoc(ev.clientX, ev.clientY);
      if (!end) return;
      dragged = true;
      marquee = { x: Math.min(e.clientX, ev.clientX) - rect.left, y: Math.min(e.clientY, ev.clientY) - rect.top, w: Math.abs(ev.clientX - e.clientX), h: Math.abs(ev.clientY - e.clientY) };
      const layer = editor.activeLayer;
      hits = layer && (layer.visible === false || editor.isLocked(layer.id)) ? [] : boxSelection(editor.root,
        { x: Math.min(start[0], end[0]), y: Math.min(start[1], end[1]), width: Math.abs(end[0] - start[0]), height: Math.abs(end[1] - start[1]) },
        id => nodes.get(id)?.box, id => editor.isLocked(id));
    };
    const finish = (ev: PointerEvent) => {
      if (ev.type === 'pointerup') {
        move(ev);
        if (dragged || !additive) {
          const ids = [...new Set([...(additive ? previous : []), ...hits])];
          editor.selected = ids[0] ?? null;
          ids.slice(1).forEach(id => editor.toggleSelect(id));
        }
      }
      marquee = null;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', finish);
      el.removeEventListener('pointercancel', finish);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', finish);
  }

  /** The lights of the scene where they are on the stage (they draw nothing: a mark each). */
  const lightMarks = $derived.by(() => {
    if (!editor.scene || !pathStageMatrix || editor.playing || editor.preview) return [];
    const hidden = hiddenIds(editor.scene.objects), out: { id: string; x: number; y: number; color: string }[] = [];
    for (const { node } of walkNodes(editor.scene.objects)) {
      const box = node.kind === 'shape' && node.shape === 'light' && !hidden.has(node.id) ? nodes.get(node.id)?.box : undefined;
      if (!box || node.kind !== 'shape') continue;
      const [x, y] = apply(pathStageMatrix, [box.x + box.width / 2, box.y + box.height / 2]);
      out.push({ id: node.id, x, y, color: typeof node.params.color === 'string' ? node.params.color : '#ffffff' });
    }
    return out;
  });
  /** The light whose mark is at a point of the screen. */
  function lightAt(clientX: number, clientY: number): string | null {
    const p = clientToDoc(clientX, clientY);
    if (!p || !pathStageMatrix) return null;
    const [x, y] = apply(pathStageMatrix, p);
    return lightMarks.find((m) => Math.hypot(m.x - x, m.y - y) < 14 && !editor.isLocked(m.id))?.id ?? null;
  }

  /** A right click on an object: the objects' menu (on the selected group it belongs to, as a click would pick). */
  function objectMenu(e: MouseEvent) {
    if (!editor.scene || editor.tool || (e.target as Element).closest?.('input, textarea, [contenteditable]')) return;
    let id: string | null | undefined = lightAt(e.clientX, e.clientY) ?? (glOn ? drawnAt(e.clientX, e.clientY)[0] : (e.target as Element).closest?.('path[data-node], image[data-node]')?.getAttribute('data-node'));
    // Nothing drawn under the pointer, but inside an object's box (a gap between copies, a ring's hole): that
    // object's menu. A selected one first; otherwise the frontmost whose box holds the point.
    if (!id) id = boxedAt(e.clientX, e.clientY);
    if (!id) return;
    for (let at = locateNode(editor.scene.objects, id)?.parent; at; at = locateNode(editor.scene.objects, at.id)?.parent) {
      if (editor.isSelected(at.id)) { id = at.id; break; }
    }
    editor.openObjectMenu(e, id);
  }

  /** The object whose box holds a point of the screen (a selected one first, then the frontmost), or null. */
  function boxedAt(clientX: number, clientY: number): string | null {
    const p = clientToDoc(clientX, clientY);
    if (!p || !editor.scene) return null;
    const inside = (id: string) => { const b = nodes.get(id)?.box; return !!b && p[0] >= b.x && p[0] <= b.x + b.width && p[1] >= b.y && p[1] <= b.y + b.height; };
    const selected = editor.selectedNodes.find((n) => n.kind !== 'camera' && inside(n.id));
    if (selected) return selected.id;
    for (const { node } of walkNodes(editor.scene.objects)) {
      if (node.kind === 'camera' || (node.kind === 'group' && node.layer) || node.visible === false || editor.isLocked(node.id)) continue;
      if (inside(node.id)) return node.id;
    }
    return null;
  }

  function pick(e: PointerEvent) {
    if (space || e.button !== 0 || !editor.scene) return;
    if (editor.tool === 'pen') return drawPen(e);
    if (editor.tool === 'pencil' || editor.tool === 'brush') return drawPencil(e);
    // The Text tool on a text edits it, with the caret where it was clicked.
    if (editor.tool === 'text') {
      const id = textAt(e.clientX, e.clientY), at = id ? clientToDoc(e.clientX, e.clientY) : null;
      if (id && at) { e.preventDefault(); overText = false; editor.editText(id, [at[0], at[1]]); return; }
    }
    if (editor.tool && editor.tool !== 'nodes') return drawShape(e);
    let id: string | null | undefined = lightAt(e.clientX, e.clientY) ?? (glOn ? drawnAt(e.clientX, e.clientY)[0] : (e.target as Element).closest?.('path[data-node], image[data-node]')?.getAttribute('data-node'));
    if (!id && paintedGeometry) {
      const p = clientToDoc(e.clientX, e.clientY);
      const insideClip = p && (!editor.hideOutside || (p[0] >= docViewBox[0] && p[0] <= docViewBox[0] + docViewBox[2] && p[1] >= docViewBox[1] && p[1] <= docViewBox[1] + docViewBox[3]));
      if (p && insideClip) id = hatchObjectAt(editor.scene, paintedGeometry, nodes, p[0], p[1]);
    }
    // Group level metaball/boolean effects merge their children into one rendered path,
    // whose DOM hit target belongs to just one child. Resolve the click against the
    // individual evaluated child geometries so each source object remains draggable.
    const pointer = clientToDoc(e.clientX, e.clientY);
    if (id && pointer && evaluatedDocument) {
      let at = locateNode(editor.scene.objects, id);
      let combiningGroup: SceneNode | null = null;
      while (at) {
        if (at.node.kind === 'group' && at.node.stack.some((m) => m.enabled !== false && ['metaball', 'boolean'].includes(m.type))) {
          combiningGroup = at.node;
          break;
        }
        at = at.parent ? locateNode(editor.scene.objects, at.parent.id) : null;
      }
      if (combiningGroup?.children?.length) {
        hitContext ??= document.createElement('canvas').getContext('2d');
        const contains = (geo: Geometry | null) => geo?.shapes.some((shape) => {
          if (!hitContext) return false;
          const path = new Path2D();
          for (const sp of shape.subpaths) {
            path.moveTo(sp.start[0], sp.start[1]);
            for (const seg of sp.segs) path.bezierCurveTo(seg.c1[0], seg.c1[1], seg.c2[0], seg.c2[1], seg.p[0], seg.p[1]);
            if (sp.closed) path.closePath();
          }
          if (shape.style.fill !== 'none' && shape.subpaths.some((sp) => sp.closed)
            && hitContext.isPointInPath(path, pointer[0], pointer[1], shape.style['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero')) return true;
          const strokeWidth = Number(shape.style['stroke-width'] ?? 0);
          if (shape.style.stroke !== 'none' && strokeWidth > 0) {
            hitContext.lineWidth = strokeWidth;
            return hitContext.isPointInStroke(path, pointer[0], pointer[1]);
          }
          return false;
        }) ?? false;
        const descendants: SceneNode[] = [];
        const collect = (node: SceneNode) => {
          if (node.kind === 'shape') descendants.push(node);
          node.children?.forEach(collect);
        };
        combiningGroup.children.forEach(collect);
        const sourceHit = descendants.find((child) => contains(evaluatedDocument!.geometryOf(child.id)));
        if (sourceHit) id = sourceHit.id;
      }
    }
    if (id && editor.isLocked(id)) return;
    // Nothing under the pointer, but inside the box of the selection (a gap between Clone copies, between
    // two selected objects): dragging moves the selection instead of starting a marquee. ⇧ still marquees.
    let inGap = false;
    if (!id && pointer && !e.shiftKey) {
      // (A camera's box is the whole document: never dragged from it, set its X, Y, Scale and Rotation instead.)
      const selected = editor.selectedNodes.filter((n) => !editor.isLocked(n.id) && n.kind !== 'camera');
      const boxes = selected.flatMap((n) => { const b = nodes.get(n.id)?.box; return b ? [b] : []; });
      if (boxes.length) {
        const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
        const x1 = Math.max(...boxes.map((b) => b.x + b.width)), y1 = Math.max(...boxes.map((b) => b.y + b.height));
        if (pointer[0] >= x0 && pointer[0] <= x1 && pointer[1] >= y0 && pointer[1] <= y1) { id = selected[0]!.id; inGap = true; }
      }
    }
    if (!id) {
      lastCanvasClick = null;
      selectByDragging(e);
      return;
    }
    e.preventDefault();
    if (editor.tool === 'nodes') { editor.selected = id; editor.startPointEditing(id); return; }
    // ⇧ + click: add to or remove from the selection (without moving).
    if (e.shiftKey) { lastCanvasClick = null; return editor.toggleSelect(id); }
    // Selection redraws SVG paths between clicks; native dblclick can lose its target.
    const previous = lastCanvasClick;
    lastCanvasClick = null;
    if (previous?.id === id && e.timeStamp - previous.time <= 500
      && Math.hypot(e.clientX - previous.x, e.clientY - previous.y) <= 5
      && editCanvasNode(id)) return;
    const pointerStart = clientToDoc(e.clientX, e.clientY);
    // Inside something selected (a shape of a selected group): dragging moves the whole selection; a click
    // without moving still picks the shape under the pointer (on release).
    const hit = id;
    for (let at = locateNode(editor.scene.objects, id)?.parent; at; at = locateNode(editor.scene.objects, at.id)?.parent) {
      if (editor.isSelected(at.id)) { id = at.id; break; }
    }
    // Clicking another hit target switches selection immediately; clicking the current
    // target keeps it selected so the same gesture can move it.
    if (!editor.isSelected(id)) editor.selected = id;
    // Alt on a 3D shape turns it, as a trackball (down leans it towards the viewer, across spins it), instead of the
    // copy Alt makes of anything else; ⇧ snaps to 15°.
    const solid = editor.selectedNodes.length === 1 && editor.selectedNodes[0]!.kind === 'shape' && solidShapeTypes.has(editor.selectedNodes[0]!.shape) ? editor.selectedNodes[0]! : null;
    if (e.altKey && solid?.kind === 'shape' && !aside) return turnSolid(e, solid);
    let ids = editor.selectedNodes.map((n) => n.id);
    const originalTree = selectedTreeIds();
    const partsFor = (which: string[]) => which.flatMap((nid) => {
      const at = locateNode(editor.scene!.objects, nid);
      if (!at) return [];
      const parentInfo = at.parent ? nodes.get(at.parent.id) : undefined;
      return [{ id: nid, toParent: parentInfo ? invert((aside && parentInfo.placed ? parentInfo.placed : parentInfo).matrix) : null, zoom: aside ? zoomOf(nodes.get(nid), look) : 1, from: placeOf(at.node), t0: { x: at.node.transform?.x ?? 0, y: at.node.transform?.y ?? 0 } }];
    });
    const boxFor = (which: string[]): Rect | null => {
      const bs = which.flatMap((nid) => { const b = nodes.get(nid)?.box; return b ? [b] : []; });
      if (!bs.length) return null;
      const x = Math.min(...bs.map(b => b.x)), y = Math.min(...bs.map(b => b.y));
      return { x, y, w: Math.max(...bs.map(b => b.x + b.width)) - x, h: Math.max(...bs.map(b => b.y + b.height)) - y };
    };
    let parts = partsFor(ids);
    const originalBox = boxFor(ids);
    let startBox = originalBox;
    let targets = snapTargets(originalTree);
    const threshold = 8 / Math.abs(result?.getScreenCTM()?.a || 1);
    const cloneOnStart = e.altKey;
    let cloned = false;
    let dragStarted = false;
    let dragOrigin = pointerStart;
    let appliedDelta = { dx: 0, dy: 0 };
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const now = clientToDoc(ev.clientX, ev.clientY);
      if (!dragOrigin || !now || !editor.scene) return;
      if (!dragStarted && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) >= 3) dragStarted = true;
      const cloneRequested = cloneOnStart || ev.altKey;
      if (cloneRequested && !dragStarted) return;
      if (cloneRequested && dragStarted && !cloned) {
        const copied = editor.copySelection();
        if (copied && editor.paste(copied, 0, false)) {
          cloned = true;
          ids = editor.selectedNodes.map((n) => n.id);
          parts = partsFor(ids);
          dimmedNodes = [...selectedTreeIds()];
          if (!cloneOnStart) {
            startBox = originalBox ? { ...originalBox, x: originalBox.x + appliedDelta.dx, y: originalBox.y + appliedDelta.dy } : null;
            dragOrigin = now;
            appliedDelta = { dx: 0, dy: 0 };
          } else startBox = originalBox;
          const excluded = selectedTreeIds();
          originalTree.forEach((oldId) => excluded.add(oldId));
          targets = snapTargets(excluded);
        }
      }
      const r = (n: number) => Math.round(n * 100) / 100;
      // ⇧: only along the axis it moved most (horizontal or vertical, in the document).
      let mx = now[0] - dragOrigin[0];
      let my = now[1] - dragOrigin[1];
      if (ev.shiftKey) {
        if (Math.abs(mx) >= Math.abs(my)) my = 0;
        else mx = 0;
      }
      if (startBox) ({ dx: mx, dy: my } = snapBox(startBox, mx, my, targets, threshold, {
        x: !ev.shiftKey || Math.abs(now[0] - dragOrigin[0]) >= Math.abs(now[1] - dragOrigin[1]),
        y: !ev.shiftKey || Math.abs(now[1] - dragOrigin[1]) > Math.abs(now[0] - dragOrigin[0]),
      }));
      else snapGuides = { x: [], y: [] };
      for (const p of parts) {
        if (aside) {
          const [x, y, z] = moveFrom(look, mx / p.zoom, my / p.zoom), m = p.toParent ?? [1, 0, 0, 1, 0, 0];
          moveBy(p.id, p.from, [m[0]! * x + m[2]! * y, m[1]! * x + m[3]! * y, z]);
          continue;
        }
        let dx = mx;
        let dy = my;
        if (p.toParent) [dx, dy] = [p.toParent[0] * dx + p.toParent[2] * dy, p.toParent[1] * dx + p.toParent[3] * dy];
        const n = locateNode(editor.scene.objects, p.id)?.node;
        if (n) n.transform = { ...n.transform, x: unlessFormula(n.transform?.x, r(p.t0.x + dx)), y: unlessFormula(n.transform?.y, r(p.t0.y + dy)) };
      }
      appliedDelta = { dx: mx, dy: my };
      if (!cloned) editor.record();
    };
    const up = (ev: PointerEvent) => {
      const clicked = !dragStarted && !cloned && ev.type === 'pointerup';
      if (clicked && hit !== id) editor.selected = hit;
      lastCanvasClick = clicked && !inGap ? { id: hit, time: ev.timeStamp, x: ev.clientX, y: ev.clientY } : null;
      snapGuides = { x: [], y: [] };
      if (cloned) { dimmedNodes = []; editor.record(true); }
      else if (dragStarted) editor.flush();
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  // Computed after painting (with the zoom already applied in the DOM), not before.
  let handles = $state<Handle[]>([]);
  $effect(() => {
    void view; void stageSize; void viewBox; void nodes;
    const m = editor.current;
    // A point the scene doesn't store (written by hand or by an agent) still has its default: show it too.
    const defaults = m ? registry.get(m.type)?.params : undefined;
    const values = handleParams.map(({ name }) => ($state.snapshot(m?.params?.[name]) ?? defaults?.[name]?.default) as [number, number] | undefined);
    const frame = requestAnimationFrame(() => {
      handles = handleParams.flatMap(({ name, label, from, px }, i) => {
        const v = values[i] && px ? offsetToFraction(values[i]!) : values[i];
        const at = v && toScreen(v[0], v[1]);
        return at ? [{ name, label, x: at[0], y: at[1], from, px }] : [];
      });
    });
    return () => cancelAnimationFrame(frame);
  });

  /** The vectors between point handles (`from` on the tip's parameter): a line and an arrowhead short of the tip's handle. */
  const vectors = $derived(handles.flatMap((tip) => {
    const start = tip.from ? handles.find((h) => h.name === tip.from) : undefined;
    if (!start) return [];
    const dx = tip.x - start.x, dy = tip.y - start.y, len = Math.hypot(dx, dy);
    if (len < 24) return [];
    const ux = dx / len, uy = dy / len;
    // From the edge of one handle to the edge of the other.
    const ax = start.x + ux * 8, ay = start.y + uy * 8, bx = tip.x - ux * 9, by = tip.y - uy * 9;
    const wing = (side: number) => `${bx - ux * 8 + -uy * 4 * side} ${by - uy * 8 + ux * 4 * side}`;
    return [{ name: tip.name, d: `M${ax} ${ay}L${bx} ${by}M${wing(1)}L${bx} ${by}L${wing(-1)}` }];
  }));

  // ── Effect guides in the Wire view (Bones' bones, Intersection's points): every object's, in stage pixels. The
  // selected effect draws its own through its actuator, with handles; an Intersection, which has none, shows its
  // points in any view while it (or an effect inside it) is selected.
  let guides = $state<{ lines: string[]; points: [number, number, boolean][] } | null>(null);
  // Drawn on the next frame (the result's position must be laid out first). While playing, every frame
  // changes the drawing: a pending frame is never cancelled, it just draws the latest state. The guides come
  // from the evaluated document (formulas resolved at the playhead), as in the players.
  let guidesInput: { doc: DocumentResult | null; wire?: boolean; selected?: string; points?: string } = { doc: null };
  let guidesFrame = 0;
  $effect(() => {
    void view; void stageSize; void viewBox;
    const selected = editor.current?.id;
    const points = [editor.current, editor.currentParent].find((m) => m?.type === 'intersection')?.id;
    guidesInput = { doc: editor.showWire || points ? evaluatedDocument : null, wire: editor.showWire, selected, points };
    if (!guidesFrame) guidesFrame = requestAnimationFrame(drawGuides);
  });
  $effect(() => () => { if (guidesFrame) cancelAnimationFrame(guidesFrame); });
  function drawGuides() {
    guidesFrame = 0;
    const { doc, wire, selected, points } = guidesInput;
    const out: { lines: string[]; points: [number, number, boolean][] } = { lines: [], points: [] };
    for (const g of doc?.guides?.() ?? []) {
      if (g.effect !== points && (!wire || g.effect === selected)) continue;
      out.lines.push(...g.lines.map((l) => l.map((q) => docToStage(q[0], q[1])).filter((q): q is [number, number] => !!q).map((q) => q.join(',')).join(' ')));
      g.points.forEach((q, i) => { const xy = docToStage(q[0], q[1]); if (xy) out.points.push([xy[0], xy[1], i === 0 && g.lines.length > 0]); });
    }
    guides = out.lines.length || out.points.length ? out : null;
  }

  // ── Actuators of the selected effect: its wire and its handles (see gizmos.ts)

  /**
   * The effect's params as the actuator should draw them: formulas resolved at the playhead, so a handle
   * sits where the drawing is. (Dragging still writes a plain number, replacing the formula.)
   */
  function liveParams(m: { id: string; params?: Record<string, unknown> }): Record<string, unknown> {
    const raw = $state.snapshot(m.params ?? {}) as Record<string, unknown>;
    const formula = (v: unknown) => isNumericExpression(v) || (Array.isArray(v) && v.some(isNumericExpression));
    if (!editor.scene || !Object.values(raw).some(formula)) return raw;
    const resolved = evaluateSceneExpressions(sampleScene($state.snapshot(editor.scene) as SceneV1, editor.time));
    type Item = { id: string; params?: Record<string, unknown>; children?: Item[] };
    const inStack = (items: Item[] | undefined): Item | undefined => {
      for (const it of items ?? []) { if (it.id === m.id) return it; const hit = inStack(it.children); if (hit) return hit; }
    };
    const inNodes = (nodes: SceneNode[]): Item | undefined => {
      for (const n of nodes) { const hit = inStack(n.stack as Item[] | undefined) ?? inNodes(n.children ?? []); if (hit) return hit; }
    };
    return inNodes(resolved.objects)?.params ?? raw;
  }

  /** A 3D camera selected: a floor in its perspective, and the horizon it sees, or which way it is when it is out of sight. */
  const cameraView = $derived.by(() => {
    // (From a side, always: the floor is what tells how high and how deep things are.)
    const current = editor.currentNode, node = aside && editor.scene && current?.kind !== 'camera' ? (current && editor.camera3dOf(current.id)) ?? [...walkNodes(editor.scene.objects)].find(({ node }) => node.kind === 'camera' && editor.is3d(node))?.node : current;
    if (node?.kind !== 'camera' || !editor.is3d(node) || !editor.scene || (editor.playing && !aside) || editor.preview) return null;
    // (The floor where what its layer drops lands, if something falls there; else the document's bottom edge.)
    void evaluatedDocument;
    const falls = (list: SceneNode[]): number | undefined => {
      for (const n of list) {
        const m = n.visible === false ? undefined : n.stack?.find((m) => m.type === 'gravity' && m.enabled !== false && gravityRoomInSpace(m.id)), y = m ? gravityRoomInSpace(m.id)!.floor : n.kind === 'group' ? falls(n.children) : undefined;
        if (y !== undefined) return y;
      }
    };
    const parent = locateNode(editor.scene.objects, node.id)?.parent;
    return cameraGuides(sceneNow(), node.id, falls(parent?.kind === 'group' ? parent.children : editor.scene.objects));
  });
  /** The scene with its formulas worked out, at the playhead. */
  const sceneNow = () => evaluateSceneExpressions(lookingFrom(sampleScene($state.snapshot(editor.scene) as SceneV1, editor.time), look));
  const horizon = $derived(cameraView?.horizon && pathStageMatrix && !aside ? horizonMark(cameraView.horizon, pathStageMatrix, stageSize) : null);
  const floor = $derived.by(() => {
    if (!cameraView || !pathStageMatrix) return null;
    const { rings, axes } = cameraView.floor;
    return { rings: rings.map((ring) => linesPath(ring, pathStageMatrix!, stageSize)), axes: linesPath(axes, pathStageMatrix, stageSize) };
  });

  const gizmo = $derived.by(() => {
    if (aside) return null;
    const m = editor.current;
    const info = ownerInfo();
    // Inside Step each copy uses its own centre; the actuator is drawn over the whole object
    // and changes the values just the same (the first copy's; the others multiply them).
    // A 3D shape with nothing of its own selected: its size handles, on the profile its solid starts from.
    if (!m && info && solidNode) return solidSizeGizmo(solidNode.shape, $state.snapshot(solidNode.params) as Record<string, unknown>, info.refs?.[`${solidNode.id}~solid`] ?? info.bounds, solidMode);
    if (!m || !info) return null;
    if (cornerTypes.has(m.type)) return drawingGizmo(m.type, liveParams(m), refBox(info));
    const doc = editor.scene?.document;
    const frame = doc ? { x: (doc.x ?? 0) - doc.width / 2, y: (doc.y ?? 0) - doc.height / 2, width: doc.width, height: doc.height } : undefined;
    // (Their handles are the flat drawing's: a solid is bent in its own space.)
    const g = ['twist', 'bend', 'taper', 'spherize', 'wave', 'ripple'].includes(m.type) && editor.in3d(m.id) === 'solid' ? null : gizmoFor(m.type, liveParams(m), refBox(info), info.matrix, frame);
    // Gravity on solids: the room they fall in, in perspective, instead of the flat floor line; dragging its floor
    // (or the handle) moves it up and down. (Its turn is a flat floor's: not there.)
    let room = m.type === 'gravity' && editor.infos ? gravityRoom(m.id) : undefined;
    // (Under a 3D camera, as it sees that room.)
    const camera = room && gravityRoomInSpace(m.id) && editor.activeNode ? editor.camera3dOf(editor.activeNode.id) : null;
    if (camera) { const back = invert(info.matrix); room = throughCamera(sceneNow(), camera.id, gravityRoomInSpace(m.id)!.lines)?.map((line) => line.map((q) => apply(back, q) as Vec2)) ?? room; }
    if (g && room?.length) {
      const floor = g.handles.find((h) => h.label === 'Floor position');
      return {
        lines: room.map((pts, i) => ({ pts, dashed: i > 0, ...(i === 0 && floor ? { drag: floor.drag, label: 'Move floor' } : {}) })),
        handles: floor ? [floor] : [],
      };
    }
    return g;
  });
  /** The actuator in the corner box (Rotate 3D), in its own pixels. */
  /** A 3D shape selected (or one of its effects with no rings of its own): its rings turn the shape itself. */
  const solidNode = $derived.by(() => {
    const n = editor.activeNode;
    const own = editor.current && cornerTypes.has(editor.current.type);
    return !own && n?.kind === 'shape' && solidShapeTypes.has(n.shape) && editor.selectedNodes.length <= 1 ? n : null;
  });
  const cornerGizmo = $derived.by(() => {
    if (aside) return null;
    const m = editor.current;
    const n = solidNode;
    if (!n && (!m || !cornerTypes.has(m.type))) return null;
    const g = n ? solidShapeGizmo(n.shape, $state.snapshot(n.params ?? {}) as Record<string, unknown>) : gizmoFor(m!.type, $state.snapshot(m!.params ?? {}) as Record<string, unknown>, CORNER_BOX);
    if (!g) return null;
    const d = (pts: readonly (readonly [number, number])[], closed?: boolean) =>
      pts.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('') + (closed ? 'Z' : '');
    return {
      lines: g.lines.map((l) => ({ d: d(l.pts, l.closed), tone: l.tone ?? 'accent', dashed: !!l.dashed, ribbon: !!l.ribbon, area: !!l.area, drag: l.drag, label: l.label })),
      handles: g.handles.map((h) => ({ x: h.at[0], y: h.at[1], label: h.label, drag: h.drag, tone: h.tone ?? 'accent' })),
    };
  });
  let cornerEl = $state<HTMLDivElement>();
  /** From the pointer to corner box pixels. */
  const toCorner = (clientX: number, clientY: number): Vec2 | null => {
    const r = cornerEl?.querySelector('svg')?.getBoundingClientRect();
    return r ? [clientX - r.left, clientY - r.top] : null;
  };
  /** The gizmo already in stage pixels (recomputed after painting, like the handles). */
  let gizmoScreen = $state<{ lines: { d: string; tone: string; dashed: boolean; ribbon: boolean; drag?: Drag; label?: string }[]; handles: { x: number; y: number; label: string; drag: Drag; tone: string; mark?: 'move' | 'turn' | 'scale'; angle?: number; remove?: (p0: Record<string, unknown>) => Record<string, unknown> }[] } | null>(null);
  // Like the guides: a pending frame is never cancelled (while playing, the gizmo changes every frame
  // and cancelling would starve it); it draws the latest gizmo.
  let gizmoInput: Gizmo | null = null;
  let gizmoFrame = 0;
  $effect(() => {
    void view; void stageSize; void viewBox;
    gizmoInput = gizmo;
    if (!gizmoFrame) gizmoFrame = requestAnimationFrame(() => {
      gizmoFrame = 0;
      const g = gizmoInput;
      const info = ownerInfo();
      if (!g || !info) return (gizmoScreen = null);
      const s = (pt: Vec2) => docToStage(...apply(info.matrix, pt));
      gizmoScreen = {
        lines: g.lines.map((l) => {
          const pts = l.pts.map(s).filter((q): q is [number, number] => !!q);
          const d = pts.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('') + (l.closed ? 'Z' : '');
          return { d, tone: l.tone ?? 'accent', dashed: !!l.dashed, ribbon: !!l.ribbon, drag: l.drag, label: l.label };
        }),
        handles: g.handles.flatMap((h) => {
          const q = s(h.at);
          const w = h.toward ? s(h.toward) : null;
          const angle = q && w ? (Math.atan2(w[1] - q[1], w[0] - q[0]) * 180) / Math.PI : 0;
          return q ? [{ x: q[0], y: q[1], label: h.label, drag: h.drag, tone: h.tone ?? 'accent', mark: h.mark, angle, ...(h.remove ? { remove: h.remove } : {}) }] : [];
        }),
      };
    });
  });
  $effect(() => () => { if (gizmoFrame) cancelAnimationFrame(gizmoFrame); });
  let gizmoActive = $state(false);
  let gizmoHover = $state(false);

  // ── Donut: a handle for its inner radius (right after drawing it, and whenever it is selected).
  /** A number param as drawn: a formula counts as its fallback. */
  const drawnNumber = (v: unknown, fallback: number) =>
    typeof v === 'number' ? v : v && typeof v === 'object' && typeof (v as { fallback?: unknown }).fallback === 'number' ? (v as { fallback: number }).fallback : fallback;
  /** Where the inner radius handle sits, in local coordinates: on the hole's edge, up and to the right. */
  const DONUT_ANGLE = -Math.PI / 4;
  let donutScreen = $state<{ x: number; y: number } | null>(null);
  $effect(() => {
    void view; void stageSize; void viewBox; void nodes;
    const n = editor.activeNode;
    const ok = n?.kind === 'shape' && n.shape === 'donut' && !editor.current && !editor.isLocked(n.id);
    const inner = ok ? drawnNumber(n.params.innerRadius, 45) : 0;
    const frame = requestAnimationFrame(() => {
      const info = ok ? nodes.get(n.id) : undefined;
      const q = info && docToStage(...apply(info.matrix, [Math.cos(DONUT_ANGLE) * inner, Math.sin(DONUT_ANGLE) * inner]));
      donutScreen = q ? { x: q[0], y: q[1] } : null;
    });
    return () => cancelAnimationFrame(frame);
  });
  function dragDonutInner(e: PointerEvent) {
    const n = editor.activeNode;
    if (space || n?.kind !== 'shape' || n.shape !== 'donut' || !stage) return;
    e.preventDefault();
    e.stopPropagation();
    takeFocus();
    const el = e.currentTarget as Element;
    el.setPointerCapture(e.pointerId);
    const outer = drawnNumber(n.params.radius, 80);
    const r = stage.getBoundingClientRect();
    gizmoActive = true;
    const move = (ev: PointerEvent) => {
      const info = nodes.get(n.id);
      const d = clientToDoc(ev.clientX, ev.clientY);
      if (!info || !d) return;
      const local = apply(invert(info.matrix), d);
      const inner = Math.min(outer, Math.max(0, Math.round(Math.hypot(local[0], local[1]))));
      editor.setShapeParam(n.id, 'innerRadius', inner);
      gesture = { text: t('Inner radius {value}', { value: `${inner} px` }), x: ev.clientX - r.left + 14, y: ev.clientY - r.top + 14 };
    };
    const up = () => {
      gizmoActive = false;
      gesture = null;
      editor.flush();
      el.removeEventListener('pointermove', move as EventListener);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move as EventListener);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  /** From the pointer to local coordinates of the node owning the effect. */
  const toLocalNode = (clientX: number, clientY: number): Vec2 | null => {
    const info = ownerInfo();
    const d = clientToDoc(clientX, clientY);
    return info && d ? apply(invert(info.matrix), d) : null;
  };

  /** A handle's double click or Delete: what it takes away (Area › Points: its point). */
  function removeGizmo(remove: (p0: Record<string, unknown>) => Record<string, unknown>) {
    const m = editor.current;
    if (!m) return;
    for (const [k, v] of Object.entries(remove(liveParams(m)))) editor.setParam(k, v);
    editor.handle = null;
  }
  /**
   * Turns a 3D shape as a trackball while the pointer drags (down leans it towards the viewer, across spins it about
   * its upright axis); ⇧ snaps to 15°. Alt+drag on the shape or on any of its handles.
   */
  function turnSolid(e: PointerEvent, solid: Extract<SceneNode, { kind: 'shape' }>) {
    e.preventDefault();
    e.stopPropagation();
    const def = solidShapeGizmoDefaults(solid.shape);
    const num = (v: unknown, d: number) => (Number.isFinite(Number(v ?? d)) ? Number(v ?? d) : d);
    const x0 = num(solid.params.rotateX, def[0]), y0 = num(solid.params.rotateY, def[1]);
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    editor.adjusting = true;
    const r = stage!.getBoundingClientRect();
    const snap = (v: number, on: boolean) => Math.round(on ? Math.round(v / 15) * 15 : v);
    const move = (ev: PointerEvent) => {
      const rx = snap(x0 - (ev.clientY - e.clientY) * 0.5, ev.shiftKey), ry = snap(y0 + (ev.clientX - e.clientX) * 0.5, ev.shiftKey);
      editor.setShapeParam(solid.id, 'rotateX', rx);
      editor.setShapeParam(solid.id, 'rotateY', ry);
      gesture = { text: `Rotate X ${rx}° · Y ${ry}°`, x: ev.clientX - r.left + 14, y: ev.clientY - r.top + 14 };
    };
    const up = () => {
      gesture = null;
      el.removeEventListener('pointermove', move as EventListener);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move as EventListener);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  function dragGizmo(e: PointerEvent, drag: Drag, label: string, toLocal = toLocalNode) {
    const m = editor.current;
    // (A 3D shape's own rings: its values, not an effect's.)
    const shape = toLocal === toCorner || !m ? solidNode : null;
    // (Alt on a 3D shape's own axis handle turns it about that axis; on an effect's handles, the trackball.)
    if (e.altKey && solidNode?.kind === 'shape' && !space && !(shape && toLocal === toLocalNode)) return turnSolid(e, solidNode);
    if (space || (!m && !shape)) return;
    heldKeys(e);
    e.preventDefault();
    e.stopPropagation();
    takeFocus();
    const el = e.currentTarget as Element;
    el.setPointerCapture(e.pointerId);
    const from = toLocal(e.clientX, e.clientY);
    if (toLocal === toLocalNode && m) editor.handle = { effect: m.id, gizmo: label };
    // Start from the values as drawn (formulas resolved), so a handle never jumps on the first move.
    const p0 = shape ? ($state.snapshot(shape.params) as Record<string, unknown>) : liveParams(m!);
    const place0 = (() => { const p = shape ? placementOf(shape) : null; const n = (v: unknown, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d); return { x: n(p?.x, 0), y: n(p?.y, 0), scale: n(p?.scale, 1), rotation: n(p?.rotation, 0) }; })();
    const r = stage!.getBoundingClientRect();
    gizmoActive = true;
    editor.adjusting = true; // (until the pointer is let go: App)
    const move = (ev: PointerEvent) => {
      const to = toLocal(ev.clientX, ev.clientY);
      if (!from || !to) return;
      const changed = drag(p0, from, to, ev.shiftKey);
      // A move along an axis: its place, from where it was (its own coordinates turned and scaled as it is).
      if (shape && ('@dx' in changed || '@dy' in changed)) {
        const dx = Number(changed['@dx'] ?? 0), dy = Number(changed['@dy'] ?? 0);
        const a = (place0.rotation * Math.PI) / 180, k = place0.scale;
        editor.setNodePosition(shape.id, [place0.x + k * (dx * Math.cos(a) - dy * Math.sin(a)), place0.y + k * (dx * Math.sin(a) + dy * Math.cos(a))]);
        delete changed['@dx']; delete changed['@dy'];
      }
      for (const [k, v] of Object.entries(changed)) shape ? editor.setShapeParam(shape.id, k, v) : editor.setParam(k, v);
      // In the corner box, the value goes on its left (next to the pointer it would cover the rings).
      const box = toLocal === toCorner ? cornerEl?.getBoundingClientRect() : undefined;
      const text = gizmoReadout(shape ? (toLocal === toCorner ? 'rotate3d' : shape.shape) : m!.type, changed, label);
      gesture = box
        ? { text, x: box.left - r.left - 8, y: box.top - r.top + box.height / 2 - 8, left: true }
        : { text, x: ev.clientX - r.left + 14, y: ev.clientY - r.top + 14 };
    };
    const up = () => {
      gizmoActive = false;
      gesture = null;
      el.removeEventListener('pointermove', move as EventListener);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move as EventListener);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  /** A point handle's animation (the parameter's diamond): none, animated, or a key at the playhead. */
  const handleTarget = (param: string) => ({ node: editor.activeNode?.id ?? '', on: 'modifier' as const, modifier: editor.current?.id, param });
  const handleKey = (param: string) => (void editor.time, void editor.animation?.tracks.length, editor.current ? editor.keyState(handleTarget(param)) : undefined);
  function grab(e: PointerEvent, h: Handle) {
    if (space) return;
    e.preventDefault();
    e.stopPropagation();
    // Alt+click: a key for this point at the playhead (or none, if there is one), as its diamond does.
    if (e.altKey && editor.current && editor.activeNode) { editor.toggleKey(handleTarget(h.name)); return; }
    takeFocus();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    grabbing = h.name;
    editor.adjusting = true;
    if (editor.current) editor.handle = { effect: editor.current.id, point: h.name };
    const v0 = $state.snapshot(editor.current?.params?.[h.name]) as [number, number] | undefined;
    const move = (ev: PointerEvent) => {
      const where = toFraction(ev.clientX, ev.clientY);
      const f = where && h.px ? fractionToOffset(where) : where;
      if (!f) return;
      // ⇧: only the value (the point's X or Y) that moved most changes; the other stays as it was.
      if (ev.shiftKey && v0) {
        if (Math.abs(f[0] - v0[0]) >= Math.abs(f[1] - v0[1])) f[1] = v0[1];
        else f[0] = v0[0];
      }
      editor.setParam(h.name, f);
    };
    const up = () => { grabbing = null; el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  function nudgeHandle(e: KeyboardEvent, h: Handle) {
    const d = ARROWS[e.key];
    if (!d || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (editor.current) editor.handle = { effect: editor.current.id, point: h.name };
    const step = e.shiftKey ? 10 : 1;
    nudgePoint(h, d[0] * step, d[1] * step);
  }
  /** Moves a point handle by (dx, dy) screen pixels, as dragging it would. */
  function nudgePoint(h: Handle, dx: number, dy: number) {
    const v = (liveParams(editor.current!)[h.name] ?? registry.get(editor.current!.type)?.params?.[h.name]?.default) as [number, number] | undefined;
    if (!v || !stage) return;
    const r = stage.getBoundingClientRect();
    // The change in fraction that the same move would make when dragging (any offset cancels out).
    const a = toFraction(r.left + h.x, r.top + h.y), b = toFraction(r.left + h.x + dx, r.top + h.y + dy);
    if (!a || !b) return;
    if (h.px) {
      const from = fractionToOffset(a), to = fractionToOffset(b);
      if (from && to) editor.setParam(h.name, [v[0] + to[0] - from[0], v[1] + to[1] - from[1]]);
      return;
    }
    const q = (n: number) => Math.round(n * 1000) / 1000;
    editor.setParam(h.name, [q(v[0] + b[0] - a[0]), q(v[1] + b[1] - a[1])]);
  }

  function drop(e: DragEvent) {
    e.preventDefault();
    dropping = false;
    // Several files at once: one object for each.
    for (const file of Array.from(e.dataTransfer?.files ?? [])) if (/svg|json|image\/(png|webp|jpeg)/i.test(file.type) || /\.(svg|png|webp|jpe?g|json|glb|gltf)$/i.test(file.name)) onfile(file);
  }
</script>

<svelte:window onkeydown={keydown} onkeyup={keyup} onblur={() => { space = false; spacePanned = false; held = { alt: false, ctrl: false, shift: false }; }} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<section
  class="canvas"
  aria-label={t('Canvas')}
  style:--canvas={glOn && !editor.showWire && !floor ? DEFAULT_CANVAS : stageBackground(editor.background)}
  data-wire={editor.showWire && editor.scene ? true : undefined}
  data-empty={!editor.scene || undefined}
  data-dragging={dropping || undefined}
  ondragover={(e) => { e.preventDefault(); dropping = true; }}
  ondragleave={() => (dropping = false)}
  ondrop={drop}
  oncontextmenu={objectMenu}
>
  {#if editor.compositionPath.length > 0}
    <button class="composition-back" style:top="{editor.showRulers ? 28 : 12}px" type="button" onclick={() => editor.leaveComposition()} aria-label={t('Back to parent composition')} title={t('Back to parent composition')}>{t('← Back')}</button>
  {/if}
  {#if editor.scene}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex: the canvas takes focus for its keyboard shortcuts. -->
    <div class="stage" bind:this={stage} tabindex="0" aria-label={t('Canvas workspace. Press W to toggle Wire view.')} data-space={space || undefined} data-panning={panning || undefined} data-tool={editor.tool || undefined} data-over-text={overText || undefined} onpointerdown={pointerdown} onpointermove={(e) => { hoverText(e); trackBrush(e); }} onpointerleave={() => { overText = false; brushAt = null; }} onkeydown={canvasKeydown} ondblclick={dblclick}>
      {#snippet under()}
        {#if editor.showOriginal}<svg class="ghost" bind:this={ghost} aria-hidden="true"></svg>{/if}
        {#if editor.onionSkin && editor.animation && !editor.playing}
          {#each ONION as offset, i (offset)}
            <svg class="onion" data-side={offset < 0 ? 'before' : 'after'} style:opacity={Math.abs(offset) === 1 ? 0.32 : 0.14} bind:this={onion[i]} aria-hidden="true"></svg>
          {/each}
        {/if}
      {/snippet}
      <!-- The floor and the horizon of the selected 3D camera: behind the drawing, so what stands on the floor covers it. -->
      {#if floor}
        <svg class="horizon" aria-hidden="true">
          {#each floor.rings as d, i (i)}{#if d}<path class="floor" {d} style:opacity={0.55 * (1 - i / floor.rings.length)} />{/if}{/each}
          <path class="floor" d={floor.axes} />
          {#if horizon && 'line' in horizon}
            {@const [a, b] = horizon.line}
            <line class="under" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
            <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
          {/if}
        </svg>
      {/if}
      <!-- Under svertikGL's canvas, what goes under the result: the original and the onion skin, in a view of their own. -->
      {#if glOn}
        <div class="view" data-hide-outside={(editor.hideOutside && !aside) || undefined} style:--document-clip={documentClip} style:inset="{editor.showRulers ? '21px 48px 56px 21px' : '48px 48px 56px'}" style:transform="translate({view.pan.x}px, {view.pan.y}px) scale({view.zoom})">{@render under()}</div>
      {/if}
      <div class="gl" bind:this={glHost} style:visibility={glOn ? 'visible' : 'hidden'} aria-hidden="true"></div>
      <div class="view" data-hide-outside={(editor.hideOutside && !aside) || undefined} style:--document-clip={documentClip} style:inset="{editor.showRulers ? '21px 48px 56px 21px' : '48px 48px 56px'}" style:transform="translate({view.pan.x}px, {view.pan.y}px) scale({view.zoom})">
        {#if !glOn}{@render under()}{/if}
        <svg class="result" class:wire={editor.showWire} bind:this={result} role="img" aria-label={t('Result')}></svg>
        {#if editor.showWire && !glOn}<svg class="wire-hits" bind:this={wireHits} aria-hidden="true"></svg>{/if}
        {#if editor.showBounds && (!aside || look === 'front')}
          {@const [bx, by, bw, bh] = docViewBox}
          {@const fixed = !!editor.scene.document}
          <!-- The document border (what is exported). Fixed: the outside darkened; automatic: dashed. -->
          <svg class="bounds" viewBox={viewBox.join(' ')} aria-hidden="true">
            {#if fixed}<path class="outside" fill-rule="evenodd" d="M{bx - 1e5} {by - 1e5}h{bw + 2e5}v{bh + 2e5}h{-(bw + 2e5)}z M{bx} {by}h{bw}v{bh}h{-bw}z" />{/if}
            <rect class="frame" data-auto={!fixed || undefined} x={bx} y={by} width={bw} height={bh} />
          </svg>
        {/if}
        {#if draft}
          <svg class="draft" viewBox={viewBox.join(' ')} aria-hidden="true">
            <path d={draft.d} transform="translate({draft.x} {draft.y})" fill={draft.fill} stroke={draft.stroke} stroke-width={draft.width} stroke-linejoin="round" stroke-linecap="round" />
            <path class="outline" d={draft.d} transform="translate({draft.x} {draft.y})" />
            {#if draft.inner !== undefined}<circle class="inner" cx={draft.x} cy={draft.y} r={draft.inner} />{/if}
          </svg>
        {/if}
        {#if editor.tool === 'brush'}
          <svg class="draft" bind:this={liveBrush} viewBox={viewBox.join(' ')} aria-hidden="true"></svg>
          <svg class="draft" viewBox={viewBox.join(' ')} aria-hidden="true">
            {#if brushAt && brushRadius > 0}<circle class="brush-cursor" cx={brushAt[0]} cy={brushAt[1]} r={brushRadius} vector-effect="non-scaling-stroke"/>{/if}
          </svg>
        {:else if pencilPreview}
          <svg class="draft" viewBox={viewBox.join(' ')} aria-hidden="true"><path d={pencilPreview} fill="none" stroke={editor.strokeOn ? editor.strokeColor : editor.fillColor} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>
        {/if}
        {#if penPoints.length}
          <svg class="draft" viewBox={viewBox.join(' ')} aria-hidden="true"><path d={penPreview} fill="none" stroke={editor.strokeOn ? editor.strokeColor : editor.fillColor} stroke-width="2" vector-effect="non-scaling-stroke"/>{#each penPoints as p, i}
            <line x1={2*p.x-p.hx} y1={2*p.y-p.hy} x2={p.hx} y2={p.hy} stroke="var(--sv-canvas-accent)" stroke-width="1" vector-effect="non-scaling-stroke" />
            <circle cx={p.x} cy={p.y} r={4 / (Math.abs(result?.getScreenCTM()?.a ?? 1) || 1)} fill={i === 0 ? 'var(--sv-canvas-accent)' : 'var(--sv-surface-panel)'} stroke="var(--sv-canvas-accent)" vector-effect="non-scaling-stroke" />
          {/each}</svg>
        {/if}
      </div>
      {#if snapGuides.x.length || snapGuides.y.length}
        <svg class="snap-guides" viewBox="0 0 {stageSize[0]} {stageSize[1]}" aria-hidden="true">
          {#each snapGuides.x as x (x)}
            {@const p = docToStage(x, 0)}
            {#if p}<line x1={p[0]} y1="0" x2={p[0]} y2={stageSize[1]} />{/if}
          {/each}
          {#each snapGuides.y as y (y)}
            {@const p = docToStage(0, y)}
            {#if p}<line x1="0" y1={p[1]} x2={stageSize[0]} y2={p[1]} />{/if}
          {/each}
        </svg>
      {/if}
      {#if editor.showGrid}
        <svg class="grid" viewBox="0 0 {stageSize[0]} {stageSize[1]}" aria-hidden="true">
          <path class="grid-minor" d={grid.minor} />
          <path class="grid-major" d={grid.major} />
        </svg>
      {/if}
      {#if editor.showRulers}
      <svg class="rulers" viewBox="0 0 {stageSize[0]} {stageSize[1]}" aria-hidden="true">
        <rect class="ruler-corner" x="0" y="0" width="20" height="20" />
        <rect class="ruler-bg" x="20" y="0" width={Math.max(0, stageSize[0] - 20)} height="20" />
        <rect class="ruler-bg" x="0" y="20" width="20" height={Math.max(0, stageSize[1] - 20)} />
        <line class="ruler-edge" x1="20" y1="20" x2={stageSize[0]} y2="20" />
        <line class="ruler-edge" x1="20" y1="20" x2="20" y2={stageSize[1]} />
        {#each rulerTicks.x as tick (tick.value)}
          <line class="ruler-tick" x1={tick.screen} y1="14" x2={tick.screen} y2="20" />
          <text class="ruler-label" x={tick.screen + 2} y="11">{tick.label}</text>
        {/each}
        {#each rulerTicks.y as tick (tick.value)}
          <line class="ruler-tick" x1="14" y1={tick.screen} x2="20" y2={tick.screen} />
          <text class="ruler-label vertical" transform="rotate(-90 12 {tick.screen - 2})" x="12" y={tick.screen - 2}>{tick.label}</text>
        {/each}
      </svg>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="ruler-zone horizontal" style:left="{editor.showRulers ? 20 : 48}px" title={t('Drag to create a horizontal guide')} onpointerdown={(e) => dragGuide('y', e)}></div>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="ruler-zone vertical" style:left={editor.showRulers ? '0px' : '28px'} style:width={editor.showRulers ? '20px' : '20px'} title={t('Drag to create a vertical guide')} onpointerdown={(e) => dragGuide('x', e)}></div>
      {/if}
      {#if editor.showGuides}<svg class="document-guides" viewBox="0 0 {stageSize[0]} {stageSize[1]}" aria-hidden="true">
        {#each editor.scene?.guides?.x ?? [] as value, i (`x-${i}`)}
          {@const p = docToStage(value, 0)}
          {#if p}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <line class="guide-hit" x1={p[0]} y1={editor.showRulers ? 21 : 0} x2={p[0]} y2={stageSize[1]} onpointerdown={(e) => dragGuide('x', e, i)} ondblclick={(e) => removeGuide('x', i, e)}><title>{t('Drag to move · Double-click to remove')}</title></line>
            <line class="guide-line" x1={p[0]} y1={editor.showRulers ? 21 : 0} x2={p[0]} y2={stageSize[1]} />
          {/if}
        {/each}
        {#each editor.scene?.guides?.y ?? [] as value, i (`y-${i}`)}
          {@const p = docToStage(0, value)}
          {#if p}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <line class="guide-hit" x1={editor.showRulers ? 21 : 0} y1={p[1]} x2={stageSize[0]} y2={p[1]} onpointerdown={(e) => dragGuide('y', e, i)} ondblclick={(e) => removeGuide('y', i, e)}><title>{t('Drag to move · Double-click to remove')}</title></line>
            <line class="guide-line" x1={editor.showRulers ? 21 : 0} y1={p[1]} x2={stageSize[0]} y2={p[1]} />
          {/if}
        {/each}
        {#if guideDrag}
          {@const p = guideDrag.axis === 'x' ? docToStage(guideDrag.value, 0) : docToStage(0, guideDrag.value)}
          {#if p}<line class="guide-preview" x1={guideDrag.axis === 'x' ? p[0] : (editor.showRulers ? 21 : 0)} y1={guideDrag.axis === 'x' ? (editor.showRulers ? 21 : 0) : p[1]} x2={guideDrag.axis === 'x' ? p[0] : stageSize[0]} y2={guideDrag.axis === 'x' ? stageSize[1] : p[1]} />{/if}
        {/if}
      </svg>
      {/if}
      {#if toolHelp && editor.showInfo}
        <p class="tool-help" style:top="{editor.showRulers ? 25 : 12}px" style:left="{editor.showRulers ? 25 : 12}px"><strong>{toolHelp.name}</strong> <span>{toolHelp.how}</span></p>
      {/if}
      {#if editor.tool === 'brush'}<BrushStrip {editor} />{/if}
      {#if editor.tool === 'pen' && penPoints.length >= 2}
        <button class="finish-pen" type="button" onclick={() => finishPen()}>{t('Finish path')} <kbd>{t('Enter')}</kbd></button>
      {/if}
      {#if editor.editingPath && editor.scene && editor.selected === editor.editingPath}
        {@const pn = locateNode(editor.scene.objects, editor.editingPath)?.node}
        {@const pi = nodes.get(editor.editingPath)}
        {#if pn?.kind === 'shape' && pn.shape === 'path' && pi && !editor.isLocked(pn.id)}
          {#key pn.id}<PathEdit {editor} node={pn} info={pi} stageMatrix={pathStageMatrix} {docToStage} {clientToDoc} />{/key}
        {/if}
      {/if}
      {#if editor.editingText && editor.scene}
        {@const tn = locateNode(editor.scene.objects, editor.editingText)?.node}
        {@const ti = nodes.get(editor.editingText)}
        {#if tn && tn.kind === 'shape' && ti}
          {#key tn.id}<TextEdit {editor} node={tn} info={ti} {docToStage} caret={editor.textCaret} onclose={() => { editor.editingText = null; editor.textCaret = null; }} />{/key}
        {/if}
      {/if}
      {#if guides && !editor.tool}
        <!-- Effect guides in the Wire view (the bones): segments and joints. -->
        <svg class="guides" aria-hidden="true">
          <!-- A dark stroke below and a light one on top: readable over any colour. -->
          {#each guides.lines as l, i (i)}<polyline class="under" points={l} /><polyline points={l} />{/each}
          {#each guides.points as [cx, cy, root], i (i)}<circle {cx} {cy} r={root ? 5 : 4} data-root={root || undefined} />{/each}
        </svg>
      {/if}
      {#if horizon && 'edge' in horizon}
        <svg class="horizon" aria-hidden="true">
          <g transform="translate({horizon.edge[0]} {horizon.edge[1]}) rotate({horizon.angle})">
            <path class="under" d="M-14 0H8M1-7l7 7-7 7M12-14v28" />
            <path d="M-14 0H8M1-7l7 7-7 7M12-14v28" />
          </g>
        </svg>
      {/if}
      {#if !aside && editor.motionPath && editor.animation && editor.scene && pathStageMatrix && !editor.preview && !editor.editingPath && !editor.tool && editor.currentNode && editor.currentNode.kind !== 'effector' && editor.selectedNodes.length < 2}
        {@const mn = editor.currentNode}
        {@const mi = nodes.get(mn.id)}
        {@const mp = locateNode(editor.scene.objects, mn.id)?.parent}
        {#if mi}<MotionPath {editor} node={mn} info={mi} parent={(mp && nodes.get(mp.id)?.matrix) || [1, 0, 0, 1, 0, 0]} stageMatrix={pathStageMatrix} {clientToDoc} />{/if}
      {/if}
      {#if lightMarks.length && !editor.tool}
        <svg class="lights" aria-hidden="true">
          {#each lightMarks as m (m.id)}
            <g transform="translate({m.x} {m.y})">
              {#each ['under', ''] as part (part)}<path class={part} d="M0-12v3M0 12V9M-12 0h3M12 0H9M-8.5-8.5l2 2M8.5 8.5l-2-2M-8.5 8.5l2-2M8.5-8.5l-2 2" />{/each}
              <circle r="5" style:fill={m.color} />
            </g>
          {/each}
        </svg>
      {/if}
      {#if marquee}
        <span class="marquee" style:left="{marquee.x}px" style:top="{marquee.y}px" style:width="{marquee.w}px" style:height="{marquee.h}px" aria-hidden="true"></span>
      {/if}
      {#if docFrame && !aside && editor.resizingDocument && !editor.tool && !editor.playing && !editor.editingPath}
        {#each edges as edge (edge)}
          {@const p = edgeAt(edge, docFrame)}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <span
            class="doc-edge"
            data-edge={edge}
            style:left="{p.x}px"
            style:top="{p.y}px"
            style:width="{edge === 'n' || edge === 's' ? Math.max(12, docFrame.w - 24) : 10}px"
            style:height="{edge === 'e' || edge === 'w' ? Math.max(12, docFrame.h - 24) : 10}px"
            title={t('Resize the document (⌥ from its centre)')}
            onpointerdown={(e) => resizeDocument(e, edge)}
          ></span>
        {/each}
        {#each corners as c (c)}
          {@const p = cornerAt(c, docFrame)}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <span class="doc-corner" data-corner={c} style:left="{p.x}px" style:top="{p.y}px" title={t('Resize the document (⇧ keeps its proportions, ⌥ from its centre)')} onpointerdown={(e) => resizeDocument(e, c)}></span>
        {/each}
      {/if}
      <!-- (A 3D shape has its own: its axis arrows and the rings in the corner.) -->
      {#if aside && selection && !editor.playing && editor.currentNode?.kind !== 'camera'}<span class="selection" style:left="{selection.x}px" style:top="{selection.y}px" style:width="{selection.w}px" style:height="{selection.h}px" aria-hidden="true"></span>{/if}
      {#if !aside && selection && !editor.tool && !editor.playing && !editor.editingPath && editor.currentNode?.kind !== 'camera' && !(editor.currentNode?.kind === 'shape' && solidShapeTypes.has(editor.currentNode.shape))}
        {#if editor.currentNode?.kind === 'shape' && editor.currentNode.shape === 'text' && hasTextExpressions(editor.currentNode.params.text)}
          <button class="text-fx-badge" type="button" style:left="{selection.x + selection.w + 10}px" style:top="{selection.y - 22}px" title={t('Edit text expressions')} onpointerdown={(e) => e.stopPropagation()} onclick={() => { if (editor.currentNode) editor.openTextFx(editor.currentNode.id); }}>ƒx</button>
        {/if}
        <!-- The frame turns with a single rotated object; its handles turn with it. -->
        <div class="frame-turn" style:transform-origin={frameTurn ? `${frameTurn.cx}px ${frameTurn.cy}px` : undefined} style:rotate={frameTurn ? `${frameTurn.angle}deg` : undefined}>
        <span class="selection" style:left="{selection.x}px" style:top="{selection.y}px" style:width="{selection.w}px" style:height="{selection.h}px" aria-hidden="true"></span>
        {#each corners as c (c)}
          {@const p = cornerAt(c, selection)}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          {#if editor.selectedNodes.length < 2}<span class="rotate" data-corner={c} style:left="{p.x}px" style:top="{p.y}px" title={t('Rotate (⇧ snaps to 15°)')} onpointerdown={(e) => transformFrom(e, 'rotate')}></span>{/if}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <span class="corner" data-corner={c} style:left="{p.x}px" style:top="{p.y}px" title={t('Scale (hold ⇧ to stretch freely)')} onpointerdown={(e) => transformFrom(e, 'scale')}></span>
        {/each}
        {#if editor.selectedNodes.length < 2}
          {#each edges as edge (edge)}
            {@const p = edgeAt(edge, selection)}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <span
              class="edge-zone"
              data-edge={edge}
              style:left="{p.x}px"
              style:top="{p.y}px"
              style:width="{edge === 'n' || edge === 's' ? Math.max(12, selection.w - 24) : 16}px"
              style:height="{edge === 'e' || edge === 'w' ? Math.max(12, selection.h - 24) : 16}px"
              title={edge === 'n' || edge === 's' ? t('Stretch height') : t('Stretch width')}
              onpointerdown={(e) => transformFrom(e,
                // A flipped frame has the object's top at its bottom edge.
                (edge === 'n') !== !!frameTurn?.flipped && (edge === 'n' || edge === 's') ? 'stretch-y-top' : edge === 'n' || edge === 's' ? 'stretch-y-bottom' : edge === 'w' ? 'stretch-x-left' : 'stretch-x-right')}
            ></span>
          {/each}
        {/if}
        </div>
      {/if}
      {#if !aside && pivotAt && selection && !editor.editingPath && !editor.tool && !editor.playing && !editor.current && editor.selectedNodes.length < 2}
        <button
          type="button"
          class="pivot"
          style:left="{pivotAt[0]}px"
          style:top="{pivotAt[1]}px"
          title={t('Transform center: drag to move it (⇧ snaps to corners, edges and center)')}
          aria-label={t('Transform center')}
          onpointerdown={dragPivot}
        ></button>
      {/if}
      {#if !editor.playing}
        {#each others as o, i (i)}
          <span class="selection other" style:left="{o.x}px" style:top="{o.y}px" style:width="{o.w}px" style:height="{o.h}px" aria-hidden="true"></span>
        {/each}
      {/if}
      {#if gesture}<span class="gesture" data-left={gesture.left || undefined} style:left="{gesture.x}px" style:top="{gesture.y}px">{gesture.text}</span>{/if}
      {#if gizmoScreen && !editor.tool}
        <svg class="gizmo" data-active={gizmoActive || gizmoHover || editor.busy || undefined} aria-hidden="true">
          {#each gizmoScreen.lines as l, i (i)}
            <path class="halo" d={l.d} data-ribbon={l.ribbon || undefined} />
            <path class="line" d={l.d} data-tone={l.tone} data-dashed={l.dashed || undefined} data-ribbon={l.ribbon || undefined} />
            {#if l.drag}
              {@const drag = l.drag}
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <path
                class="hit"
                data-ribbon={l.ribbon || undefined}
                d={l.d}
                onpointerdown={(e) => dragGizmo(e, drag, l.label ?? '')}
                onpointerenter={() => (gizmoHover = true)}
                onpointerleave={() => (gizmoHover = false)}
              ><title>{l.label}</title></path>
            {/if}
          {/each}
        </svg>
        {#each gizmoScreen.handles as h (h.label)}
          <button
            type="button"
            class="gizmo-handle"
            data-tone={h.tone}
            data-mark={h.mark}
            style:--angle="{h.angle ?? 0}deg"
            data-handle={h.label}
            data-picked={editor.pickedPoint !== null && h.label === `Point ${editor.pickedPoint + 1}` ? '' : undefined}
            data-offset={editor.current?.type === 'crosshatch' && h.label === 'Offset' ? '' : undefined}
            style:left="{h.x}px"
            style:top="{h.y}px"
            title={h.remove ? t('{handle}: double-click or Delete removes it', { handle: h.label }) : h.label}
            aria-label={h.remove ? t('{handle} (arrow keys nudge, Delete removes it)', { handle: h.label }) : t('{handle} (arrow keys nudge)', { handle: h.label })}
            onpointerdown={(e) => dragGizmo(e, h.drag, h.label)}
            ondblclick={h.remove ? (e) => { e.stopPropagation(); removeGizmo(h.remove!); } : undefined}
            onkeydown={(e) => {
              if (h.remove && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); e.stopPropagation(); removeGizmo(h.remove); return; }
              if (!ARROWS[e.key] || e.metaKey || e.ctrlKey || e.altKey || !editor.current) return;
              e.stopPropagation();
              editor.handle = { effect: editor.current.id, gizmo: h.label };
              arrowKey(e, ARROWS[e.key]!);
            }}
            onpointerenter={() => (gizmoHover = true)}
            onpointerleave={() => (gizmoHover = false)}
          ></button>
        {/each}
      {/if}
      {#if donutScreen && !aside && !editor.tool}
        <button
          type="button"
          class="gizmo-handle"
          data-handle="Inner radius"
          style:left="{donutScreen.x}px"
          style:top="{donutScreen.y}px"
          title={t('Inner radius')}
          aria-label={t('Inner radius')}
          onpointerdown={dragDonutInner}
          onpointerenter={() => (gizmoHover = true)}
          onpointerleave={() => (gizmoHover = false)}
        ></button>
      {/if}
      {#if vectors.length && !aside}
        <!-- A point that is the tip of a vector (Crack's break vector): the line from its start, with an arrowhead. -->
        <svg class="vectors" aria-hidden="true">
          {#each vectors as v (v.name)}
            <path class="halo" d={v.d} />
            <path d={v.d} />
          {/each}
        </svg>
      {/if}
      {#each aside ? [] : handles as h (h.name)}
        {@const keyed = handleKey(h.name)}
        <button
          type="button"
          class="handle"
          data-key={keyed === 'animated' || keyed === 'key' ? keyed : undefined}
          style:left="{h.x}px"
          style:top="{h.y}px"
          data-active={editor.marker || hover === h.name || grabbing === h.name ? '' : undefined}
          aria-label={t('Move {handle} (arrow keys nudge)', { handle: h.label })}
          title={`${h.label} · ${t('Alt+click: key')}`}
          onpointerdown={(e) => grab(e, h)}
          onpointerenter={() => (hover = h.name)}
          onpointerleave={() => (hover = null)}
          onkeydown={(e) => nudgeHandle(e, h)}
        ></button>
      {/each}
    </div>
    {#if cornerGizmo && !editor.tool}
      <div class="corner-gizmo" bind:this={cornerEl} data-active={gizmoActive || gizmoHover || editor.busy || undefined}>
        <svg class="gizmo" width={CORNER_SIZE} height={CORNER_SIZE} viewBox="0 0 {CORNER_SIZE} {CORNER_SIZE}" aria-hidden="true">
          {#each cornerGizmo.lines as l, i (i)}
            {#if !l.area}
              <path class="halo" d={l.d} data-ribbon={l.ribbon || undefined} />
              <path class="line" d={l.d} data-tone={l.tone} data-dashed={l.dashed || undefined} data-ribbon={l.ribbon || undefined} />
            {/if}
            {#if l.drag}
              {@const drag = l.drag}
              <!-- svelte-ignore a11y_no_static_element_interactions -->
              <path
                class="hit"
                data-ribbon={l.ribbon || undefined}
                data-area={l.area || undefined}
                d={l.d}
                onpointerdown={(e) => dragGizmo(e, drag, l.label ?? '', toCorner)}
                onpointerenter={() => (gizmoHover = true)}
                onpointerleave={() => (gizmoHover = false)}
              ><title>{l.label}</title></path>
            {/if}
          {/each}
        </svg>
        {#each cornerGizmo.handles as h (h.label)}
          <button
            type="button"
            class="gizmo-handle"
            data-tone={h.tone}
            style:left="{h.x}px"
            style:top="{h.y}px"
            title={h.label}
            aria-label={h.label}
            onpointerdown={(e) => dragGizmo(e, h.drag, h.label, toCorner)}
          ></button>
        {/each}
      </div>
    {/if}
    <!-- One row at the bottom: from where it is seen, and what arranges the selection. -->
    <div class="bars">
      {#if editor.canLook && !editor.tool}
        <div class="look" role="toolbar" aria-label={t('Look from')}>
          {#each looks as l (l.from)}
            <IconButton icon={l.icon} label={l.label} active={look === l.from} aria-pressed={look === l.from} onclick={() => (editor.lookFrom = l.from)} />
            {#if l.from === 'camera'}<span class="rule" aria-hidden="true"></span>{/if}
          {/each}
        </div>
      {/if}
      {#if editor.selectedNodes.length > (aside ? 1 : 0) && !editor.tool}
        {@const n = editor.selectedNodes.length}
        {@const canBool = n > 1 || editor.selectedNodes[0]?.kind === 'group'}
        <!-- Readout: says what the button under the pointer (or with focus) does, disabled ones included with
             their reason. Native tooltips don't show on disabled buttons, so these use aria-disabled. -->
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div
          class="arrange"
          role="toolbar"
          aria-label={t('Arrange')}
          tabindex="-1"
          onpointerover={showArrangeHint}
          onfocusin={showArrangeHint}
          onpointerleave={hideArrangeHintSoon}
          onfocusout={hideArrangeHintSoon}
        >
          <!-- With one object, align/distribute (and booleans, unless it is a group) don't apply: a short note
               replaces those 12 disabled buttons. -->
          {#if n >= 2}
            {#each alignments as a (a.how)}
              <IconButton icon={a.icon as IconName} label={a.label} title={undefined} onclick={() => arrange(align(items(), a.how))} />
            {/each}
            <span class="rule" aria-hidden="true"></span>
            <IconButton icon="distribute-h" label={`Distribute horizontally${n < 3 ? ' · select 3+ objects' : ''}`} title={undefined} aria-disabled={n < 3} onclick={() => n >= 3 && arrange(distribute(items(), 'x'))} />
            <IconButton icon="distribute-v" label={`Distribute vertically${n < 3 ? ' · select 3+ objects' : ''}`} title={undefined} aria-disabled={n < 3} onclick={() => n >= 3 && arrange(distribute(items(), 'y'))} />
          {:else}
            {#if editor.showInfo}<span class="arrange-note">{t('⇧-click another object to align')}</span>{/if}
          {/if}
          <!-- (From a side, only what places things: flips, booleans and the order are the drawing's.) -->
          {#if !aside}
          <span class="rule" aria-hidden="true"></span>
          <IconButton icon="flip-h" label={t('Flip horizontally')} title={undefined} onclick={() => editor.flip('x')} />
          <IconButton icon="flip-v" label={t('Flip vertically')} title={undefined} onclick={() => editor.flip('y')} />
          <span class="rule" aria-hidden="true"></span>
          {#if canBool}
            {#each booleans as b (b.mode)}
              <IconButton icon={b.icon as IconName} label={`Boolean: ${b.label}`} title={undefined} onclick={() => editor.booleanize(b.mode)} />
            {/each}
            <span class="rule" aria-hidden="true"></span>
          {/if}
          <IconButton icon="order-front" label={t('Bring to front (⇧⌘])')} title={undefined} onclick={() => editor.reorder('front')} />
          <IconButton icon="order-forward" label={t('Bring forward (⌘])')} title={undefined} onclick={() => editor.reorder('forward')} />
          <IconButton icon="order-backward" label={t('Send backward (⌘[)')} title={undefined} onclick={() => editor.reorder('backward')} />
          <IconButton icon="order-back" label={t('Send to back (⇧⌘[)')} title={undefined} onclick={() => editor.reorder('back')} />
          {/if}
          {#if arrangeHint && editor.showInfo}<p class="arrange-hint" aria-hidden="true">{arrangeHint}</p>{/if}
        </div>
      {/if}
    </div>
    {#if renderError}<p class="error" role="alert">{renderError}</p>{/if}
  {:else}
    <DropArea {editor} {onimport} />
  {/if}
</section>

<style>
  .canvas {
    position: relative;
    display: grid;
    place-items: center;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    background: var(--canvas, #ffffff);
  }
  /* Wire view: a fixed dark background behind the grey wires, whatever canvas colour the user picked. */
  .stage { --sv-accent-fill: var(--sv-canvas-accent); }
  .canvas[data-wire] { background: #101216; }
  /* No scene yet: the night console, not the default document colour (which new documents still get). */
  .canvas[data-empty] { background: color-mix(in srgb, var(--sv-surface-app) 81%, #000); }
  .canvas[data-dragging] { outline: 1px dashed var(--sv-accent-fill); outline-offset: -8px; }
  .composition-back { position: absolute; z-index: 20; top: var(--sv-space-12); right: var(--sv-space-12); height: 32px; padding: 0 var(--sv-space-8); color: var(--sv-text-primary); background: color-mix(in srgb, var(--sv-surface-panel) 88%, transparent); border: var(--sv-border-1) solid var(--sv-rule-strong); font: inherit; cursor: pointer; backdrop-filter: blur(8px); }
  .composition-back:hover { border-color: var(--sv-accent-fill); }
  /* Panning is handled by the view transform. Focus/caret scrolling must not move the stage. */
  .stage { position: absolute; inset: 0; overflow: clip; user-select: none; }
  .text-fx-badge { position: absolute; z-index: 6; padding: 0 4px; height: 18px; border: 0; border-radius: 0; color: #123d34; background: var(--sv-canvas-accent); font: 11px var(--sv-font-mono); cursor: pointer; }
  .stage:focus-visible { outline: 1px solid var(--sv-accent-fill); outline-offset: -1px; }
  .stage[data-space] { cursor: grab; }
  .stage[data-tool] { cursor: crosshair; }
  .stage[data-tool] :global(path[data-node]), .stage[data-tool] :global(image[data-node]) { cursor: crosshair; }
  .stage { --sv-point-cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath d='M3 2v16l4-4 3 7 3-1-3-7h6z' fill='white' stroke='%23202522' stroke-width='1.5'/%3E%3Crect x='17' y='3' width='5' height='5' fill='%236fe4c7' stroke='%23202522'/%3E%3C/svg%3E") 3 2, crosshair; }
  /* The Text tool over a text: it edits it there, so the text cursor. */
  .stage[data-tool='text'][data-over-text], .stage[data-tool='text'][data-over-text] :global(path[data-node]) { cursor: text; }
  .stage[data-tool='nodes'], .stage[data-tool='nodes'] :global(path[data-node]), .stage[data-tool='nodes'] :global(image[data-node]) { cursor: var(--sv-point-cursor); }
  .draft { pointer-events: none; }
  /* The Brush's size: a thin ring that reads on light and dark. */
  .brush-cursor { fill: none; stroke: #fff; stroke-width: 1; mix-blend-mode: difference; }
  /* The tool in use and how it is used: one line, cut short where the canvas ends (all of it in its title). */
  .tool-help { position: absolute; z-index: 11; right: var(--sv-space-12); margin: 0; overflow: hidden; color: var(--sv-text-muted); font-size: var(--sv-font-size-11, 11px); white-space: nowrap; text-overflow: ellipsis; pointer-events: none; }
  .tool-help strong { margin-right: var(--sv-space-6); color: var(--sv-text-secondary); font-weight: var(--sv-font-weight-bold); }
  .finish-pen { position: absolute; right: var(--sv-space-12); bottom: var(--sv-space-12); z-index: 12; display: flex; align-items: center; gap: var(--sv-space-8); height: 32px; padding: 0 var(--sv-space-8); color: var(--sv-text-primary); background: color-mix(in srgb, var(--sv-surface-panel) 90%, transparent); border: var(--sv-border-1) solid var(--sv-rule-strong); font: inherit; cursor: pointer; backdrop-filter: blur(8px); }
  .finish-pen:hover { border-color: var(--sv-accent-fill); }
  .finish-pen kbd { color: var(--sv-text-muted); font: inherit; font-size: var(--sv-font-size-10); }
  .guides { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
  .guides polyline { fill: none; stroke: #fff; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
  .guides polyline.under { stroke: var(--sv-overlay-ink-strong); stroke-width: 5; }
  .guides circle { fill: #fff; stroke: var(--sv-overlay-ink-strong); stroke-width: 2; }
  /* The floor and the horizon of the selected 3D camera, and an arrow against a line when that is out of sight: it is that way. */
  /* Lights draw nothing: each has its mark, in its colour. */
  .lights { position: absolute; inset: 0; width: 100%; height: 100%; overflow: hidden; pointer-events: none; }
  .lights :is(path, circle) { stroke: var(--sv-accent-fill); stroke-width: 1.5; fill: none; }
  .lights .under { stroke: var(--sv-overlay-ink); stroke-width: 4; }
  .horizon { position: absolute; inset: 0; width: 100%; height: 100%; overflow: hidden; pointer-events: none; }
  .horizon :is(line, path) { fill: none; stroke: var(--sv-accent-fill); stroke-width: 1.5; }
  .horizon .floor { stroke-width: 1; }
  .horizon .under { stroke: var(--sv-overlay-ink); stroke-width: 4; }
  .guides circle[data-root] { fill: var(--sv-accent-fill); }
  .snap-guides { position: absolute; z-index: 3; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; }
  .snap-guides line { stroke: var(--sv-accent-fill); stroke-width: 1; stroke-dasharray: 3 3; vector-effect: non-scaling-stroke; }
  .rulers { position: absolute; z-index: 4; inset: 0; width: 100%; height: 100%; pointer-events: none; }
  .ruler-bg { fill: var(--sv-surface-panel); }
  .ruler-corner { fill: var(--sv-surface-field); }
  .ruler-edge { stroke: var(--sv-rule-strong); stroke-width: 1; vector-effect: non-scaling-stroke; }
  .ruler-tick { stroke: var(--sv-text-muted); stroke-width: 1; vector-effect: non-scaling-stroke; }
  .ruler-label { fill: var(--sv-text-secondary); font: 8px var(--sv-font-mono); }
  .ruler-zone { position: absolute; z-index: 5; touch-action: none; background: transparent; }
  .ruler-zone.horizontal { top: 0; right: 0; left: 48px; height: 20px; cursor: ns-resize; }
  .ruler-zone.vertical { top: 20px; bottom: 0; left: 28px; width: 20px; cursor: ew-resize; }
  /* Grid: white lines in difference blend, so they read on light and dark artwork alike. */
  .grid { position: absolute; z-index: 2; inset: 0; width: 100%; height: 100%; pointer-events: none; mix-blend-mode: difference; }
  .grid path { fill: none; stroke: #fff; stroke-width: 1; shape-rendering: crispEdges; }
  .grid-minor { opacity: 0.12; }
  .grid-major { opacity: 0.28; }
  .document-guides { position: absolute; z-index: 6; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
  .document-guides .guide-hit { stroke: transparent; stroke-width: 12; pointer-events: stroke; touch-action: none; }
  .document-guides .guide-line { stroke: var(--sv-accent-fill); stroke-width: 1; stroke-dasharray: 5 3; vector-effect: non-scaling-stroke; pointer-events: none; }
  .document-guides .guide-preview { stroke: var(--sv-accent-fill); stroke-width: 1; vector-effect: non-scaling-stroke; pointer-events: none; }
  .bounds { pointer-events: none; }
  .bounds .outside { fill: color-mix(in srgb, var(--sv-overlay-ink) 81%, #000); }
  .bounds .frame { fill: none; stroke: var(--sv-text-secondary); stroke-width: 1px; vector-effect: non-scaling-stroke; }
  .bounds .frame[data-auto] { stroke: var(--sv-text-muted); stroke-dasharray: 4 4; }
  .draft .outline { fill: none; stroke: var(--sv-accent-fill); stroke-width: 1px; vector-effect: non-scaling-stroke; }
  .draft .inner { fill: none; stroke: var(--sv-accent-fill); stroke-width: 2.5px; vector-effect: non-scaling-stroke; }
  .stage[data-panning] { cursor: grabbing; }
  .gl { position: absolute; inset: 0; pointer-events: none; }
  .view { position: absolute; inset: 48px 48px 56px; transform-origin: 0 0; }
  .view svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
  .view[data-hide-outside] svg:not(.bounds) { clip-path: var(--document-clip); }
  /* Handle: a small square at rest; with the cross on hover, while dragging, or when the point changes from the field. */
  /* Effect point handle (centre, pivot…): a white ring with a turquoise dot, easy to see. */
  .handle {
    position: absolute;
    width: 13px;
    height: 13px;
    padding: 0;
    translate: -50% -50%;
    background: radial-gradient(circle, var(--sv-accent-fill) 0 2.5px, transparent 3px);
    border: 2px solid #fff;
    border-radius: 50%;
    box-shadow: 0 0 0 1px var(--sv-overlay-ink), inset 0 0 0 1px var(--sv-overlay-ink-soft);
    cursor: move;
  }
  .handle:hover { scale: 1.15; }
  /* Animated: a diamond, outlined in turquoise; with a key at the playhead, filled (like the parameter's diamond). */
  .handle[data-key] { width: 12px; height: 12px; rotate: 45deg; border-radius: 0; border-color: var(--sv-accent-fill); background: #fff; }
  .handle[data-key='key'] { background: var(--sv-accent-fill); }
  .handle[data-key]::before, .handle[data-key]::after { rotate: -45deg; }
  .handle::before,
  .handle::after { content: ''; position: absolute; display: none; background: var(--sv-signal-error); pointer-events: none; }
  .handle::before { left: 50%; top: -9px; width: 1px; height: 27px; translate: -50% 0; }
  .handle::after { top: 50%; left: -9px; height: 1px; width: 27px; translate: 0 -50%; }
  .handle[data-active]::before,
  .handle[data-active]::after { display: block; }
  .handle:focus-visible { outline: 1px solid var(--sv-accent-fill); outline-offset: 2px; }
  .stage[data-space] .handle { pointer-events: none; }
  .result :global(path[data-node]), .result :global(image[data-node]) { cursor: default; }
  /* Frame of the selected object or group. */
  .marquee { position: absolute; pointer-events: none; border: 1px solid var(--sv-accent-fill); background: color-mix(in srgb, var(--sv-accent-fill) 10%, transparent); box-sizing: border-box; }
  .frame-turn { position: absolute; inset: 0; pointer-events: none; }
  .frame-turn > :not(.selection) { pointer-events: auto; }
  .selection { position: absolute; pointer-events: none; outline: 1px solid var(--sv-accent-fill); box-shadow: 0 0 0 2px rgb(0 0 0 / 0.4); }
  .selection.other { outline-style: dashed; }
  /* Transform centre: a circle with a cross. */
  .pivot {
    position: absolute;
    width: 11px;
    height: 11px;
    padding: 0;
    translate: -50% -50%;
    background: none;
    border: 1px solid var(--sv-accent-fill);
    border-radius: 50%;
    box-shadow: 0 0 0 1px #26594f, 0 0 0 2px rgb(255 255 255 / 0.8);
    cursor: move;
  }
  .pivot::before,
  .pivot::after { content: ''; position: absolute; background: var(--sv-accent-fill); }
  .pivot::before { left: 50%; top: -4px; bottom: -4px; width: 1px; translate: -50% 0; }
  .pivot::after { top: 50%; left: -4px; right: -4px; height: 1px; translate: 0 -50%; }
  .stage[data-space] .pivot { pointer-events: none; }
  /* Actuator in a corner (Rotate 3D): a fixed box at the bottom right, over the canvas footer. */
  .corner-gizmo {
    position: absolute;
    right: var(--sv-space-16);
    bottom: 40px;
    z-index: 2;
  }
  .corner-gizmo .gizmo { position: static; display: block; width: auto; height: auto; opacity: 1; }
  /* Arrange: at the top, centre of the canvas, while something is selected. */
  /* Docked to the canvas bottom: that band (56 px) always fits it, with or without rulers, so it never
     covers a fitted artboard. */
  .bars { position: absolute; bottom: var(--sv-space-12); left: var(--sv-space-12); right: var(--sv-space-12); z-index: 2; display: flex; flex-wrap: wrap; justify-content: center; gap: var(--sv-space-8); pointer-events: none; }
  .arrange, .look {
    position: relative;
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: var(--sv-space-2);
    padding: var(--sv-space-4);
    background: var(--sv-surface-panel);
    border: var(--sv-border-1) solid var(--sv-rule-default);
  }
  :is(.arrange, .look) .rule { width: 1px; height: 16px; margin: 0 var(--sv-space-4); background: var(--sv-rule-default); }
  .arrange-note { padding: 0 var(--sv-space-6); color: var(--sv-text-muted); font-size: var(--sv-font-size-10); white-space: nowrap; }
  .arrange-hint {
    position: absolute;
    bottom: 100%;
    left: -1px;
    right: -1px;
    margin: 0;
    padding: var(--sv-space-4) var(--sv-space-8);
    color: var(--sv-text-secondary);
    font-size: var(--sv-font-size-10);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    background: var(--sv-surface-panel);
    border: var(--sv-border-1) solid var(--sv-rule-default);
    border-bottom: 0;
    pointer-events: none;
  }
  /* Corners: scale; sides: stretch one axis; outside the corners: rotate. */
  .corner,
  .rotate { position: absolute; translate: -50% -50%; }
  .corner { width: 9px; height: 9px; background: var(--sv-accent-fill); box-shadow: 0 0 0 1px #26594f, 0 0 0 2px rgb(255 255 255 / 0.8); }
  .corner::before { content: ''; position: absolute; inset: -4px; }
  .doc-corner, .doc-edge { position: absolute; transform: translate(-50%, -50%); z-index: 2; }
  .doc-corner { width: 7px; height: 7px; background: var(--sv-surface-panel, #1b1b1f); box-shadow: 0 0 0 1px var(--sv-text-secondary); }
  .doc-corner::before { content: ''; position: absolute; inset: -5px; }
  .doc-corner[data-corner='nw'], .doc-corner[data-corner='se'] { cursor: nwse-resize; }
  .doc-corner[data-corner='ne'], .doc-corner[data-corner='sw'] { cursor: nesw-resize; }
  .doc-edge[data-edge='n'], .doc-edge[data-edge='s'] { cursor: ns-resize; }
  .doc-edge[data-edge='e'], .doc-edge[data-edge='w'] { cursor: ew-resize; }
  .corner[data-corner='nw'],
  .corner[data-corner='se'] { cursor: nwse-resize; }
  .corner[data-corner='ne'],
  .corner[data-corner='sw'] { cursor: nesw-resize; }
  .edge-zone { position: absolute; z-index: 1; translate: -50% -50%; }
  .edge-zone[data-edge='n'],
  .edge-zone[data-edge='s'] { cursor: ns-resize; }
  .edge-zone[data-edge='e'],
  .edge-zone[data-edge='w'] { cursor: ew-resize; }
  .rotate {
    width: 28px;
    height: 28px;
    cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20' viewBox='0 0 20 20'%3E%3Cpath d='M4 11a6 6 0 1 0 2-5' fill='none' stroke='%23000' stroke-width='3'/%3E%3Cpath d='M4 11a6 6 0 1 0 2-5' fill='none' stroke='%23fff' stroke-width='1.2'/%3E%3Cpath d='M3 3v5h5' fill='none' stroke='%23000' stroke-width='3'/%3E%3Cpath d='M3 3v5h5' fill='none' stroke='%23fff' stroke-width='1.2'/%3E%3C/svg%3E") 10 10, alias;
  }
  /* The rotate zone sticks out of the frame, not into it. */
  .rotate[data-corner='nw'] { translate: -80% -80%; }
  .rotate[data-corner='ne'] { translate: -20% -80%; }
  .rotate[data-corner='se'] { translate: -20% -20%; }
  .rotate[data-corner='sw'] { translate: -80% -20%; }
  .stage[data-space] .corner,
  .stage[data-space] .edge-zone,
  .stage[data-space] .rotate { pointer-events: none; }
  .gesture[data-left] { translate: -100% 0; }
  .gesture {
    position: absolute;
    z-index: 5;
    padding: 1px var(--sv-space-4);
    pointer-events: none;
    background: var(--sv-surface-panel);
    color: var(--sv-text-primary);
    font-size: var(--sv-font-size-10);
    white-space: nowrap;
  }
  /* Effect wire: faint at rest; lit on hover, while dragging or when its values change. */
  .gizmo { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; opacity: 0.8; transition: opacity 120ms; }
  .vectors { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
  .vectors path { fill: none; stroke: var(--sv-accent-fill); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .vectors .halo { stroke: var(--sv-overlay-ink); stroke-width: 3.5; }
  .gizmo[data-active] { opacity: 1; }
  .gizmo .halo { fill: none; stroke: var(--sv-overlay-ink); stroke-width: 3.5; }
  .gizmo .line { fill: none; stroke: var(--sv-accent-fill); stroke-width: 1.25; }
  .gizmo .line[data-tone='x'], .gizmo .line[data-tone='y'], .gizmo .line[data-tone='z'] { stroke-width: 1.75; }
  .gizmo .line[data-dashed] { stroke-dasharray: 4 3; }
  .gizmo .line[data-tone='x'] { stroke: #ff5c5c; }
  .gizmo .line[data-tone='y'] { stroke: #6bdc6b; }
  .gizmo .line[data-tone='z'] { stroke: #5c8cff; }
  /* Ribbons: a wide translucent band of their colour, with a dark edge below. */
  .gizmo .halo[data-ribbon] { stroke: var(--sv-overlay-ink-soft); stroke-width: 11; }
  .gizmo .line[data-ribbon] { stroke-width: 8; stroke-opacity: 0.8; }
  .gizmo .hit[data-ribbon] { stroke-width: 12; }
  /* The ball: grabbed from inside (invisible fill). */
  .gizmo .hit[data-area] { fill: transparent; stroke: none; pointer-events: fill; cursor: move; }
  .gizmo .hit { fill: none; stroke: transparent; stroke-width: 10; pointer-events: stroke; cursor: grab; }
  .gizmo-handle {
    position: absolute;
    width: 7px;
    height: 7px;
    padding: 0;
    translate: -50% -50%;
    background: var(--sv-accent-fill);
    border: 0;
    border-radius: 0;
    box-shadow: 0 0 0 1px var(--sv-overlay-ink);
    cursor: move;
  }
  .gizmo-handle::before { content: ''; position: absolute; inset: -4px; }
  .gizmo-handle[data-offset] { width: 13px; height: 13px; border-radius: 50%; border: 2px solid var(--sv-surface-panel); background: var(--sv-accent-fill); }
  .gizmo-handle[data-offset]::before { inset: -7px; border-radius: 50%; }
  .gizmo-handle[data-tone='x'],
  .gizmo-handle[data-tone='y'],
  .gizmo-handle[data-tone='z'] { width: 9px; height: 9px; border-radius: 50%; }
  /* A 3D shape's axis handles: an arrow head (move), a ring (turn), a square (grow). */
  .gizmo-handle[data-mark='move'] { width: 13px; height: 13px; border-radius: 0; clip-path: polygon(100% 50%, 0 0, 0 100%); transform: rotate(var(--angle)); box-shadow: none; }
  .gizmo-handle[data-mark='turn'] { width: 12px; height: 12px; border-radius: 50%; background: transparent !important; border: 2.5px solid currentColor; }
  .gizmo-handle[data-mark='scale'] { width: 10px; height: 10px; border-radius: 0; }
  .gizmo-handle[data-mark='turn'][data-tone='x'] { color: #ff5c5c; }
  .gizmo-handle[data-mark='turn'][data-tone='y'] { color: #6bdc6b; }
  .gizmo-handle[data-mark='turn'][data-tone='z'] { color: #5c8cff; }
  .gizmo-handle[data-tone='x'] { background: #ff5c5c; }
  .gizmo-handle[data-tone='y'] { background: #6bdc6b; }
  .gizmo-handle[data-tone='z'] { background: #5c8cff; }
  .gizmo-handle[data-handle='Emitter position'] { width: 11px; height: 11px; border: 2px solid var(--sv-surface-panel); border-radius: 50%; background: var(--sv-accent-fill); }
  /* The point being worked on, of several: larger, white inside the accent, and over the others. */
  .gizmo-handle[data-picked] { z-index: 1; box-sizing: border-box; width: 15px; height: 15px; border: 4px solid var(--sv-accent-fill); border-radius: 50%; background: #fff; }
  .stage[data-space] .gizmo-handle,
  .stage[data-space] .gizmo .hit { pointer-events: none; }
  .ghost { opacity: 0.2; }
  .result.wire { pointer-events: none; }
  .wire-hits { opacity: 0; }
  /* Onion skin tint: before the playhead bluish, after it greenish (as in classic animation tools). */
  .onion { pointer-events: none; }
  .onion[data-side='before'] { filter: grayscale(1) sepia(1) hue-rotate(180deg) saturate(4); }
  .onion[data-side='after'] { filter: grayscale(1) sepia(1) hue-rotate(70deg) saturate(4); }
  .wire :global(path[data-svertik-shape]) {
    fill: none !important;
    stroke: var(--wire-color, #22d3ee) !important;
    stroke-width: var(--wire-width, 1px) !important;
    opacity: 0.78;
    vector-effect: non-scaling-stroke;
  }
  /* Outlines only: no filter (a Blur would smear the lines). */
  .wire :global(g[filter]) { filter: none !important; }
  .wire :global(path[data-svertik-shape][data-wire-body]) { fill: var(--wire-fill) !important; }
  .wire :global(path[data-svertik-shape][data-wire-selected]) { stroke: var(--wire-selection-color, #ff6b9d) !important; }
  .wire :global(path[data-svertik-shape][data-wire-body][data-wire-selected]) { fill: url(#wire-hatch-selected) !important; }
  .error { margin: 0; color: var(--sv-signal-error); font-size: var(--sv-font-size-11); }
  .canvas > .error { position: absolute; top: 28px; left: var(--sv-space-12); }
</style>
