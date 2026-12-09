import '@fontsource/commit-mono/400.css';
import '@fontsource/commit-mono/700.css';
// The Play page (play.html#p=…): a shared link's scene, full screen, with the
// same player as the exported code. It loads only the engine: no editor or its interface.
// And only what the scene uses: its effects load on demand (see "prepareScene").
import { t } from '@svertik/ui/i18n';
import { loadLocale } from './i18n';
import { runStages, type BootStage } from './stages';
import { createFpsMeter } from './fpsmeter';
import { createGLFrames, createGLPainter, keepRenderer, startRenderer, type GLFrames } from './gl-painter';
import { downloadFrame } from './capture';
import { stateFromHash, type SharedState } from './share';

/**
 * Play mode stages: the engine (runtime) and, with the scene, its effects (each its own chunk).
 * No UI: the play.html#p=… loader loads them and then starts the player.
 */
const PLAY_STAGES: BootStage[] = [
  { id: 'engine', label: 'Loading Engine', run: async () => { await import('@svertik/engine/player'); } },
];

const stage = document.getElementById('stage') as unknown as SVGSVGElement;
const msg = document.getElementById('msg')!;
const tools = document.getElementById('tools')!;
// Embeds can hide export controls; standalone playback keeps them by default.
const query = new URLSearchParams(location.search);
tools.hidden = query.get('controls') === '0';
const capture = document.getElementById('capture') as HTMLButtonElement;
const video = document.getElementById('video') as HTMLButtonElement;
const fullscreen = document.getElementById('fullscreen') as HTMLButtonElement;

// Full screen: the whole page (the stage and its buttons), where the browser allows it (not on an iPhone).
const FULLSCREEN_PATHS = { enter: 'M6 2.5H2.5V6 M10 2.5h3.5V6 M2.5 10v3.5H6 M13.5 10v3.5H10', exit: 'M2.5 6H6V2.5 M13.5 6H10V2.5 M2.5 10H6v3.5 M13.5 10H10v3.5' };
function showFullscreen() {
  const on = !!document.fullscreenElement, label = on ? t('Leave full screen') : t('Full screen');
  fullscreen.setAttribute('aria-label', label);
  fullscreen.title = label;
  fullscreen.setAttribute('aria-pressed', String(on));
  fullscreen.querySelector('path')?.setAttribute('d', on ? FULLSCREEN_PATHS.exit : FULLSCREEN_PATHS.enter);
}
if (document.fullscreenEnabled) {
  fullscreen.hidden = false;
  fullscreen.addEventListener('click', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  });
  document.addEventListener('fullscreenchange', () => {
    showFullscreen();
    // The page has moved under the pointer: the buttons stay a while before fading.
    tools.dataset.active = '';
    clearTimeout(toolsTimer);
    toolsTimer = setTimeout(() => delete tools.dataset.active, 2500);
  });
}
let sceneName = 'svertik';
capture.addEventListener('click', async () => {
  if (capture.disabled) return;
  capture.disabled = true;
  try {
    await downloadFrame(stage, getComputedStyle(document.body).backgroundColor, sceneName);
    say('Frame downloaded');
  } catch {
    say('Could not download the frame.');
  } finally {
    capture.disabled = false;
  }
});
let timer: ReturnType<typeof setTimeout> | undefined;
let toolsTimer: ReturnType<typeof setTimeout> | undefined;
addEventListener('pointermove', () => {
  tools.dataset.active = 'true';
  clearTimeout(toolsTimer);
  toolsTimer = setTimeout(() => delete tools.dataset.active, 1500);
}, { passive: true });
const say = (text: string, ms = 2400) => {
  // Texts come in English and show in the page's language.
  msg.textContent = t(text);
  msg.hidden = false;
  clearTimeout(timer);
  if (ms) timer = setTimeout(() => (msg.hidden = true), ms);
};

/** The scene file of a page without a scene in its address: scene.json next to it (a web export), or ?scene=<url>. */
async function sceneFile(): Promise<{ state: SharedState } | null> {
  try {
    const res = await fetch(query.get('scene') ?? 'scene.json');
    if (!res.ok) return null;
    const data = await res.json() as Partial<SharedState> & { version?: number };
    // A SharedState (as exported), a project file or a bare scene.
    const scene = data.scene ?? (data.version === 1 ? data as unknown as SharedState['scene'] : undefined);
    return scene ? { state: { scene, name: data.name ?? 'svertik', canvas: data.canvas } } : null;
  } catch {
    return null;
  }
}

async function start(m: typeof import('@svertik/engine/player')) {
  const { startStackProfile, stopStackProfile, createEngine, createPlayer, prepareScene, effectTypes, sceneEffectTypes, evaluateSceneVariables, describeSceneVariables } = m;
  // #p=…: the scene itself; #l=…: a short link's scene, fetched from the link service.
  if (location.hash.startsWith('#l=')) say('Loading scene…', 0);
  // No scene in the address: a web export (Export › Web), whose scene is the scene.json next to the page.
  const found = location.hash ? await stateFromHash(location.hash) : await sceneFile();
  if (!found) return say('No scene in this link.', 0);
  // A web export is a published page: no download buttons (the sound button stays).
  if (!location.hash) { capture.hidden = true; video.hidden = true; }
  msg.hidden = true;
  const { state } = found;
  const scene = state.scene;
  stage.classList.toggle('full-viewport', !!m.viewportFit(scene));
  sceneName = state.name;
  document.title = `${state.name} · svertik`;
  // The scene's background fills the whole page, not only the stage (no grey frame around it);
  // older links without one keep their editor canvas colour.
  const pageBackground = scene.background ?? state.canvas;
  if (pageBackground) document.body.style.background = pageBackground;
  // The effects the scene asks for (and only those). Unknown ones are reported in the console.
  const unknown = sceneEffectTypes(scene).filter((t) => !effectTypes.includes(t));
  if (unknown.length) console.warn(`svertik: effects that don't exist: ${unknown.join(', ')}`);
  // Its texts' fonts, from Fontsource (only with text), and the importer if it carries raw SVG.
  const effects = await prepareScene(scene);
  // svertikGL (the GPU) paints unless told otherwise: ?renderer=gl|svg in the URL chooses, or else what the debug
  // panel last chose. Where it can't start (no WebGPU), SVG.
  const asked = startRenderer(query.get('renderer'));
  const holdAt = Number(query.get('hold')) || 0;
  let onGL: ((info: { ms: number; batches: number; built: number }) => void) | undefined;
  const gl = asked === 'gl' ? await createGLPainter(effects, { onFrame: (info) => onGL?.(info) }) : null;
  const initial: 'svg' | 'gl' = gl ? 'gl' : 'svg';
  const engineEffects = gl?.effects ?? effects;
  const engineOptions: { locals?: boolean } = gl ? { locals: true } : {};
  const painter = gl?.painter;
  let player: ReturnType<typeof createPlayer> | null = null;
  let soundHint = false;
  // Performance: D or ?debug in the URL.
  // As the editor counts them: every object but groups (and layers).
  const objectCount = [...m.walkNodes(scene.objects)].filter((x) => x.node.kind !== 'group').length;
  // The panel's choice is kept for the next visits. To or from svertikGL the page starts again (another engine).
  const choose = (r: 'svg' | 'gl') => {
    keepRenderer(r);
    if (r === initial) return;
    const url = new URL(location.href);
    url.searchParams.set('renderer', r);
    history.replaceState(null, '', url);
    location.reload();
  };
  const meter = createFpsMeter(document.body, query.has('debug') && query.get('debug') !== 'line', { costs: () => { const rows = stopStackProfile(scene); startStackProfile(); return rows; }, onRenderer: choose, onWire: () => wire.toggle(), line: query.get('debug') === 'line' });
  onGL = (info) => meter.gl(info);
  addEventListener('keydown', (e) => e.key.toLowerCase() === 'd' && !e.metaKey && !e.ctrlKey && meter.toggle());
  // Wire (W, or ?wire in the URL): outlines only, as in the editor's canvas.
  const wire = m.installWire(stage, scene, { initial: query.has('wire'), onChange: (on) => { document.body.classList.toggle('wire', on); meter.wire(on); } });
  player = createPlayer(createEngine(engineEffects, engineOptions), stage, scene, { renderer: initial, painter, muted: (() => { try { return localStorage.getItem('svertik.soundMuted') === '1'; } catch { return false; } })(), pointer: () => meter.visible(), onFrame: ({ ms, t, pointer, runtime, painted, shapes }) => {
    meter.frame(ms);
    // ?hold=<seconds> in the address freezes the frame at that time: to compare renderers on the same frame.
    if (holdAt > 0 && t >= holdAt) player?.hold();
    // The browser keeps sound off until a gesture: say so once while a note is waiting for it.
    const blocked = player?.soundBlocked() ?? false;
    if (blocked !== soundHint) { soundHint = blocked; if (blocked) say('Click or tap to hear the sound', 0); else msg.hidden = true; }
    meter.counts(objectCount, shapes);
meter.renderer(initial === 'gl' ? 'gl' : painted, player?.renderer() ?? initial);
    const values = evaluateSceneVariables(scene, t);
    meter.variables(describeSceneVariables(values, pointer, runtime), values.custom);
  } });
  // Driven by the page that embeds Play in an <iframe>: it posts { svertik: 'play' | 'pause' | 'restart' | 'seek' |
  // 'set' | 'state', time?, name?, value? } and is answered with the state; the parent is told once when it is ready.
  const live = player;
  const stateNow = (kind: 'ready' | 'state') => ({ svertik: kind, time: live.time(), duration: live.duration(), paused: live.held(), variables: live.variables() });
  addEventListener('message', (event) => {
    const data = event.data as { svertik?: unknown; time?: unknown; name?: unknown; value?: unknown } | null;
    if (!data || typeof data !== 'object' || typeof data.svertik !== 'string') return;
    if (data.svertik === 'play') live.resume();
    else if (data.svertik === 'pause') live.hold();
    else if (data.svertik === 'restart') { live.resume(); live.seek(0); }
    else if (data.svertik === 'seek' && typeof data.time === 'number') live.seek(data.time);
    else if (data.svertik === 'set' && typeof data.name === 'string' && typeof data.value === 'number') live.setVariable(data.name, data.value);
    else if (data.svertik !== 'state') return;
    (event.source as Window | null)?.postMessage(stateNow('state'), { targetOrigin: '*' });
  });
  if (parent !== window) parent.postMessage(stateNow('ready'), '*');
  // The scene's sounds (Event › Sound): a button only when it has some; the editor's setting, remembered.
  if (player.sounds()) {
    const soundButton = document.getElementById('sound') as HTMLButtonElement;
    const paths = { on: 'M2.5 6h2.5l3.5-3v10l-3.5-3h-2.5z M11 5.5a3.5 3.5 0 0 1 0 5 M12.8 3.8a6 6 0 0 1 0 8.4', off: 'M2.5 6h2.5l3.5-3v10l-3.5-3h-2.5z M11 6l3.5 4 M14.5 6l-3.5 4' };
    const show = () => {
      const muted = player!.muted(), label = muted ? t('Sound off: turn it on') : t('Sound on: mute it');
      soundButton.setAttribute('aria-label', label);
      soundButton.title = label;
      soundButton.setAttribute('aria-pressed', String(!muted));
      soundButton.querySelector('path')?.setAttribute('d', muted ? paths.off : paths.on);
    };
    soundButton.hidden = false;
    show();
    soundButton.addEventListener('click', () => {
      const muted = !player!.muted();
      player!.setMuted(muted);
      try { localStorage.setItem('svertik.soundMuted', muted ? '1' : '0'); } catch { /* no storage */ }
      show();
    });
  }
  capture.disabled = false;
  video.disabled = false;
  let exportController: AbortController | null = null;
  const videoIcon = [...video.childNodes];
  video.addEventListener('click', async () => {
    if (exportController) { exportController.abort(); return; }
    const controller = exportController = new AbortController();
    // Freeze the mobile screen framing before loading the encoder or changing orientation.
    const rect = stage.getBoundingClientRect();
    const viewport = matchMedia('(pointer: coarse)').matches ? {
      width: window.innerWidth, height: window.innerHeight, pixelRatio: window.devicePixelRatio || 1,
      scene: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    } : undefined;
    video.textContent = t('Cancel');
    video.setAttribute('aria-label', t('Cancel MP4 export'));
    video.title = t('Cancel MP4 export');
    say('Preparing MP4…', 0);
    let frames: GLFrames | null = null;
    try {
      // Keep the encoder out of the normal playback download.
      const { downloadMP4 } = await import('./video');
      // Painted by svertikGL when the scene is (its own, so its simulations start from zero).
      frames = gl ? await createGLFrames(effects) : null;
      await downloadMP4(createEngine(effects), scene, {
        ...(frames ? { gl: { engine: createEngine(frames.effects, { locals: true }), canvas: frames.canvas, paint: frames.paint } } : {}),
        background: getComputedStyle(document.body).backgroundColor,
        name: sceneName,
        viewport,
        signal: controller.signal,
        onProgress: progress => say(t('Exporting MP4… {percent}%', { percent: Math.round(progress * 100) }), 0),
      });
      say('MP4 downloaded');
    } catch (error) {
      say(controller.signal.aborted ? 'MP4 export cancelled' : error instanceof Error ? error.message : 'Could not export MP4.');
    } finally {
      frames?.dispose();
      exportController = null;
      video.replaceChildren(...videoIcon);
      video.setAttribute('aria-label', t('Export one cycle as MP4'));
      video.title = t('Export one cycle as MP4');
    }
  });
}

void (async () => {
  // The language first: the loading screen and the buttons already speak it.
  await loadLocale();
  showFullscreen();
  for (const button of [capture, video]) {
    const label = t(button.getAttribute('aria-label') ?? '');
    button.setAttribute('aria-label', label);
    button.title = label;
  }
  await runStages(PLAY_STAGES.map((s) => ({ ...s, label: t(s.label) })), async () => {
    const m = await import('@svertik/engine/player');
    start(m);
  });
})();
