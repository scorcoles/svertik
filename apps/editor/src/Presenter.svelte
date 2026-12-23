<script lang="ts">
  import { iconMask } from './icon-mask';
  import { t } from '@svertik/ui';
  // Play mode: the scene full screen, with no tools, over the canvas colour. It uses the same
  // player as the exported code (timeline, hover, click, enter, "reduce motion"):
  // what shows here is what the web will show. Esc (or the ×) goes back to the editor.
  import { shareScene } from './share-action';
  import { createEngine, createPlayer, describeSceneVariables, evaluateSceneVariables, installWire, walkNodes, type SceneV1 } from '@svertik/engine';
  import { builtins } from './effects';
  import { captureFrame, downloadFrame } from './capture';
  import { previewCard } from './preview';
  import { onMount } from 'svelte';
  import { Icon } from '@svertik/ui';
  import { DEFAULT_CANVAS, stageBackground, type Editor } from './editor.svelte';
  import { createFpsMeter, type FpsMeter, type RendererChoice } from './fpsmeter';
  import { createGLPainter, keepRenderer, startRenderer, type GLPainter } from './gl-painter';
  let { editor }: { editor: Editor } = $props();
  let svg = $state<SVGSVGElement>();
  let hint = $state(true);
  let controlsVisible = $state(true);
  let pointerInControlsZone = false;
  let controlsTimer: ReturnType<typeof setTimeout> | undefined;
  let meter: FpsMeter | null = null;
  let wireOn = $state(false);
  let livePlayer: ReturnType<typeof createPlayer> | null = null;

  onMount(() => {
    const scene = $state.snapshot(editor.scene) as SceneV1;
    // As the editor counts them: every object but groups (and layers).
    const objectCount = [...walkNodes(scene.objects)].filter((x) => x.node.kind !== 'group').length;
    // svertikGL (the GPU) paints unless the debug panel chose another renderer (kept in this browser). To or from
    // it Play starts again: its engine is another.
    const wanted = startRenderer();
    let gl: GLPainter | null = null;
    let gone = false;
    const choose = (r: RendererChoice) => {
      keepRenderer(r);
      if ((r === 'gl') === !!gl) return;
      editor.presenting = false;
      setTimeout(() => (editor.presenting = true));
    };
    meter = createFpsMeter(document.body, editor.presentDebug, { onRenderer: choose, onWire: () => wire?.toggle() });
    const start = (painter: GLPainter | null) => {
      if (gone) return painter?.dispose();
      gl = painter;
      const initial = gl ? 'gl' : 'svg';
      livePlayer = svg ? createPlayer(createEngine(gl?.effects ?? builtins, gl ? { locals: true } : {}), svg, scene, { renderer: initial, painter: gl?.painter, muted: editor.soundMuted, pointer: () => meter?.visible() ?? false, onFrame: ({ ms, t, pointer, runtime, painted, shapes }) => {
        meter?.frame(ms);
        meter?.counts(objectCount, shapes);
        meter?.renderer(gl ? 'gl' : painted, livePlayer?.renderer() ?? initial);
        const values = evaluateSceneVariables(scene, t);
        meter?.variables(describeSceneVariables(values, pointer, runtime), values.custom);
      } }) : null;
    };
    if (wanted === 'gl') void createGLPainter(builtins, { onFrame: (info) => meter?.gl(info) }).then(start);
    else start(null);
    // W: Wire (outlines only), as in the canvas.
    const wire = svg ? installWire(svg, scene, { onChange: (on) => { wireOn = on; meter?.wire(on); } }) : null;
    const t = setTimeout(() => (hint = false), 2200);
    const initialControls = setTimeout(() => { if (!pointerInControlsZone) hideControls(); }, 500);
    return () => {
      // Leaving Play some other way (the editor closed it): out of full screen too.
      if (document.fullscreenElement) void document.exitFullscreen();
      clearTimeout(t);
      clearTimeout(initialControls);
      clearTimeout(sayTimer);
      clearTimeout(controlsTimer);
      gone = true;
      wire?.dispose();
      livePlayer?.stop();
      livePlayer = null;
      gl?.dispose();
      meter?.stop();
    };
  });
  const close = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    editor.presenting = false;
  };
  // Full screen: the whole page, where the browser allows it (not on an iPhone). Esc there leaves full screen
  // first (the browser's), and only a second Esc goes back to the editor.
  const canFullscreen = typeof document !== 'undefined' && document.fullscreenEnabled;
  let fullscreen = $state(false);
  let leftFullscreenAt = 0;
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  };
  const onFullscreenChange = () => {
    fullscreen = !!document.fullscreenElement;
    if (!fullscreen) leftFullscreenAt = performance.now();
    // The page has moved under the pointer: the buttons stay a while before fading, as when Play opens.
    pointerInControlsZone = false;
    controlsVisible = true;
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(hideControls, 2500);
  };
  function hideControls() {
    controlsVisible = false;
    clearTimeout(controlsTimer);
  }
  function showControls() {
    controlsVisible = true;
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(hideControls, 1500);
  }
  function trackMovement(e: PointerEvent) {
    if (e.pointerType === 'touch') return;
    const size = window.innerHeight * 0.2;
    const near = e.clientX >= window.innerWidth - size && e.clientY <= size;
    if (near) {
      pointerInControlsZone = true;
      controlsVisible = true;
      clearTimeout(controlsTimer);
    } else if (pointerInControlsZone) {
      pointerInControlsZone = false;
      clearTimeout(controlsTimer);
      controlsTimer = setTimeout(hideControls, 500);
    }
  }

  // Share: the link that opens this scene in Play. On mobile, the system share menu.
  let said = $state<string | null>(null);
  let sayTimer: ReturnType<typeof setTimeout> | undefined;
  /** A short notice; ms 0 keeps it until the next one. */
  const say = (text: string, ms = 2400) => {
    said = text;
    clearTimeout(sayTimer);
    if (ms) sayTimer = setTimeout(() => (said = null), ms);
  };
  const unsay = () => {
    clearTimeout(sayTimer);
    said = null;
  };
  let capturing = $state(false);
  async function capture() {
    if (!svg || capturing) return;
    capturing = true;
    try {
      await downloadFrame(svg, editor.background || 'transparent', editor.name);
      say(t('Frame downloaded'));
    } catch {
      say(t('Could not download the frame.'));
    } finally {
      capturing = false;
    }
  }
  // The preview card: the frame on screen as it is shared.
  const share = () => shareScene(editor, { say, clear: unsay }, 'play', async () => {
    if (!svg) throw new Error('No frame');
    const background = editor.background || DEFAULT_CANVAS;
    return previewCard(await captureFrame(svg, background), background);
  });
</script>

<svelte:document onfullscreenchange={onFullscreenChange} />

<svelte:window
  onpointermove={trackMovement}
  onpointerdown={(e) => { if (e.pointerType === 'touch') showControls(); }}
  onkeydown={(e) => {
    if (e.key === 'Escape') { if (!document.fullscreenElement && performance.now() - leftFullscreenAt > 300) close(); }
    // D: the performance meter.
    else if (e.key.toLowerCase() === 'd' && !e.metaKey && !e.ctrlKey) meter?.toggle();
  }}
/>

<div class="presenter" role="dialog" aria-label={t('Play')} style:background={wireOn ? '#101216' : stageBackground(editor.background)}>
  <svg bind:this={svg} class="stage" class:full-viewport={!!editor.viewportFit} aria-label={t('svertik scene')}></svg>
  <div class="tools" data-active={controlsVisible || undefined}>
    <button use:iconMask type="button" onclick={() => livePlayer?.restart()} aria-label={t('Restart the scene')} title={t('Restart the scene')}>
      <Icon name="restart" />
    </button>
    <button use:iconMask type="button" onclick={capture} disabled={capturing} aria-label={t('Download current frame as PNG')} title={t('Download current frame as PNG')}>
      <Icon name="image" />
    </button>
    <button use:iconMask type="button" onclick={share} aria-label={t('Share a link to this scene')} title={t('Share a link to this scene')}>
      <Icon name="share" />
    </button>
    {#if editor.hasSound}
      <!-- The scene's sounds (Event › Sound): the same setting as the editor's, remembered. -->
      <button use:iconMask type="button" onclick={() => { editor.setSoundMuted(!editor.soundMuted); livePlayer?.setMuted(editor.soundMuted); }} aria-pressed={!editor.soundMuted} aria-label={editor.soundMuted ? t('Sound off: turn it on') : t('Sound on: mute it')} title={editor.soundMuted ? t('Sound off: turn it on') : t('Sound on: mute it')}><Icon name={editor.soundMuted ? 'mute' : 'sound'} /></button>
    {/if}
    {#if canFullscreen}
      <button use:iconMask type="button" onclick={toggleFullscreen} aria-pressed={fullscreen} aria-label={fullscreen ? t('Leave full screen') : t('Full screen')} title={fullscreen ? t('Leave full screen') : t('Full screen')}>
        <Icon name={fullscreen ? 'minimize' : 'maximize'} />
      </button>
    {/if}
    <button use:iconMask type="button" onclick={close} aria-label={t('Back to the editor (Esc)')} title={t('Back to the editor (Esc)')}><Icon name="close" /></button>
  </div>
  <p class="hint" data-hidden={(!hint && !said) || undefined} aria-live="polite">{said ?? t('Esc goes back to the editor, D shows debug and W the wire.')}</p>
</div>

<style>
  .presenter { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; }
  .stage { width: min(92vw, 100%); height: 92vh; overflow: visible; }
  .stage.full-viewport { width: 100vw; height: 100dvh; overflow: hidden; }
  .tools {
    position: absolute;
    top: max(16px, env(safe-area-inset-top));
    right: max(16px, env(safe-area-inset-right));
    display: flex;
    align-items: center;
    gap: 4px;
    pointer-events: none;
  }
  .tools[data-active], .tools:hover, .tools:focus-within { pointer-events: auto; }
  .tools button {
    position: relative;
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    padding: 0;
    background: none;
    border: 0;
    border-radius: 0;
    cursor: pointer;
  }
  /* The icon alone, in black or white, whichever shows over what is behind it (icon-mask.ts gives `--icon`). */
  .tools button::before {
    content: '';
    position: absolute;
    inset: calc(50% - 8px);
    opacity: 0;
    -webkit-backdrop-filter: blur(6px) grayscale(1) invert(1) contrast(1000);
    backdrop-filter: blur(6px) grayscale(1) invert(1) contrast(1000);
    -webkit-mask: var(--icon, linear-gradient(#0000, #0000)) center / 16px 16px no-repeat;
    mask: var(--icon, linear-gradient(#0000, #0000)) center / 16px 16px no-repeat;
    transition: opacity 180ms;
  }
  .tools[data-active] button::before, .tools:hover button::before, .tools:focus-within button::before { opacity: 0.4; }
  .tools button:hover::before, .tools button:focus-visible::before { opacity: 0.8; }
  .tools button:disabled { cursor: wait; }
  .tools button:disabled::before { opacity: 0.2; }
  .tools button:focus-visible { outline: 2px solid var(--sv-accent-fill, #09fdd1); outline-offset: 1px; }
  .tools :global(.sv-icon) { visibility: hidden; width: 16px; height: 16px; }
  @media (pointer: coarse) {
    .tools button { width: 40px; height: 40px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .tools button::before { transition: none; }
  }
  .hint {
    position: absolute;
    bottom: var(--sv-space-16);
    margin: 0;
    padding: var(--sv-space-4) var(--sv-space-8);
    color: var(--sv-overlay-light-strong);
    background: rgb(24 25 24 / 0.6);
    border: 1px solid var(--sv-overlay-light-soft);
    backdrop-filter: blur(12px);
    font-size: var(--sv-font-size-10);
    transition: opacity 400ms, background 180ms, border-color 180ms;
  }
  .hint[data-hidden] { opacity: 0; }
</style>
