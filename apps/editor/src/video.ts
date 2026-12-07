import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, canEncodeAudio, canEncodeVideo } from 'mediabunny';
import { hasSound, renderImpactAudio, sampleScene, type Engine, type SceneV1 } from '@svertik/engine/player';

type Geometry = ReturnType<Engine['evaluateDocument']>['geometry'];
import { sceneDuration } from '@svertik/engine/scene';
import { t } from '@svertik/ui/i18n';

/** How long the video of a scene is: one cycle, or for an Infinite scene the length asked, never less. */
export function videoDuration(scene: SceneV1, asked?: number): number {
  const cycle = sceneDuration(scene);
  return scene.animation?.infinite && asked !== undefined && Number.isFinite(asked) ? Math.max(cycle, asked) : cycle;
}

interface VideoOptions {
  background: string;
  name: string;
  /** CSS viewport and scene bounds captured at export start (mobile Play). */
  viewport?: {
    width: number; height: number; pixelRatio: number;
    scene: { x: number; y: number; width: number; height: number };
  };
  /**
   * svertikGL to paint the frames with (see createGLFrames), and an engine made with its effects: each frame is
   * evaluated and painted on the GPU as in Play, instead of drawn as an SVG and decoded as a picture.
   */
  gl?: { engine: Engine; canvas: HTMLCanvasElement; paint(geo: Geometry, width: number, height: number): void };
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
  /**
   * Seconds of video for an Infinite scene (its clock runs on past the timeline): never less than the
   * scene's duration. Ignored for a finite scene, which exports one cycle.
   */
  duration?: number;
}

/**
 * Render a single timeline cycle (an Infinite scene: `duration` seconds, at least one cycle), independently of
 * autoplay, loop and live interactions.
 */
export async function downloadMP4(engine: Engine, original: SceneV1, options: VideoOptions): Promise<void> {
  const scene = structuredClone(original);
  const duration = videoDuration(scene, options.duration);
  const fps = scene.animation?.fps ?? 30;
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(fps) || fps <= 0) {
    throw new Error(t('The scene needs a positive duration and frame rate.'));
  }
  options.signal?.throwIfAborted();
  // Event › Sound: the notes of every frame, rendered as the clip's audio at the end (whatever the mute button says).
  const sounding = hasSound(scene);
  const cues: NonNullable<ReturnType<Engine['evaluateDocument']>['geometry']['shapes'][number]['sounds']> = [];
  const gl = options.gl;
  const geometryAt = (t: number) => {
    const geo = gl!.engine.evaluateDocument({ ...sampleScene(scene, t), at: t }).geometry;
    if (sounding) for (const shape of geo.shapes) cues.push(...(shape.sounds ?? []));
    return geo;
  };
  const firstGeometry = gl ? geometryAt(0) : null;
  const frameAt = (t: number) => {
    if (firstGeometry) return `<svg viewBox="${firstGeometry.viewBox.join(' ')}"/>`;
    const frame = sampleScene(scene, t);
    if (sounding) for (const shape of engine.evaluateDocument({ ...frame, at: t }).geometry.shapes) cues.push(...(shape.sounds ?? []));
    return engine.toSVG({ ...frame, at: t });
  };
  const first = frameAt(0);
  // Keep framing fixed for the whole clip, including auto-sized documents.
  const viewBox = /viewBox="([^"]+)"/.exec(first)?.[1];
  const dimensions = viewBox?.trim().split(/\s+/).map(Number);
  if (!dimensions || dimensions.length !== 4 || !dimensions.every(Number.isFinite)) throw new Error('Invalid video bounds.');
  const viewport = options.viewport;
  if (viewport && (![viewport.width, viewport.height, viewport.pixelRatio, viewport.scene.width, viewport.scene.height].every(n => Number.isFinite(n) && n > 0) ||
    ![viewport.scene.x, viewport.scene.y].every(Number.isFinite))) throw new Error('Invalid screen bounds.');
  const width = Math.max(2, Math.ceil((viewport ? viewport.width * viewport.pixelRatio : dimensions[2]!) / 2) * 2);
  const height = Math.max(2, Math.ceil((viewport ? viewport.height * viewport.pixelRatio : dimensions[3]!) / 2) * 2);
  if (!await canEncodeVideo('avc', { width, height, frameRate: fps, quality: QUALITY_HIGH })) {
    throw new Error(t('MP4 export is not supported in this browser. Try Chrome, Edge or Safari.'));
  }
  const canvas = Object.assign(document.createElement('canvas'), { width, height });
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable.');
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const source = new CanvasSource(canvas, { codec: 'avc', quality: QUALITY_HIGH });
  // Explicit durations allow the last frame to end exactly at the scene's duration.
  output.addVideoTrack(source);
  // A sound track when the scene makes sounds and the browser can encode AAC (else the video goes without it).
  const audio = sounding && await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000 }) ? new AudioBufferSource({ codec: 'aac', bitrate: QUALITY_HIGH }) : null;
  if (audio) output.addAudioTrack(audio);
  try {
    await output.start();
    const count = Math.ceil(duration * fps);
    for (let i = 0; i < count; i++) {
      options.signal?.throwIfAborted();
      const t = i / fps;
      if (gl) {
        const geo = i === 0 ? firstGeometry! : geometryAt(t);
        // The part of the document the frame shows: its first viewBox, or what the player's screen showed.
        let box = dimensions as [number, number, number, number];
        if (viewport) {
          const rect = viewport.scene, fit = Math.min(rect.width / box[2], rect.height / box[3]);
          const cx = box[0] + box[2] / 2, cy = box[1] + box[3] / 2;
          box = [cx - (rect.x + rect.width / 2) / fit, cy - (rect.y + rect.height / 2) / fit, viewport.width / fit, viewport.height / fit];
        }
        gl.paint({ ...geo, viewBox: box }, width, height);
        ctx.fillStyle = options.background;
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(gl.canvas, 0, 0, width, height);
        await source.add(t, Math.min(1 / fps, duration - t));
        options.onProgress?.((i + 1) / count);
        await new Promise(resolve => setTimeout(resolve, 0));
        continue;
      }
      let svg = (i === 0 ? first : frameAt(t)).replace(/viewBox="[^"]+"/, `viewBox="${viewBox}"`);
      if (viewport) {
        const rect = viewport.scene;
        // A nested SVG preserves the player's aspect-fit placement and visible overflow.
        const nested = svg.replace('<svg ', `<svg x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}" overflow="visible" `);
        svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${viewport.width} ${viewport.height}">${nested}</svg>`;
      } else {
        svg = svg.replace('<svg ', `<svg width="${width}" height="${height}" `);
      }
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        ctx.fillStyle = options.background;
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(image, 0, 0, width, height);
      } finally {
        URL.revokeObjectURL(url);
      }
      await source.add(t, Math.min(1 / fps, duration - t));
      options.onProgress?.((i + 1) / count);
      // Yield for progress updates and cancellation, even when encoding is very fast.
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    options.signal?.throwIfAborted();
    if (audio) {
      // The notes heard over the clip, or silence when nothing hit.
      const rendered = await renderImpactAudio(cues, duration, scene.volume ?? 1, 48000);
      await audio.add(rendered ?? new AudioBuffer({ length: Math.max(1, Math.ceil(duration * 48000)), numberOfChannels: 2, sampleRate: 48000 }));
    }
    options.signal?.throwIfAborted();
    await output.finalize();
    options.signal?.throwIfAborted();
    if (!output.target.buffer) throw new Error(t('Could not encode the MP4.'));
    const url = URL.createObjectURL(new Blob([output.target.buffer], { type: 'video/mp4' }));
    const link = Object.assign(document.createElement('a'), {
      href: url, download: `${options.name.replace(/[\\/:*?"<>|]/g, '_') || 'svertik'}.mp4`,
    });
    document.body.append(link);
    try { link.click(); } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  } catch (error) {
    await output.cancel().catch(() => {});
    throw error;
  } finally {
    source.close();
    audio?.close();
  }
}
