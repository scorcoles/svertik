// A 3D model dropped or opened (GLB): read, made light enough to turn with ease, and added as a Model object.
import { GlbError, type GlbLeft } from '@svertik/engine';
import { t } from '@svertik/ui/i18n';
import type { Editor } from './editor.svelte';

export const isModelFile = (file: File) => /\.(glb|gltf)$/i.test(file.name) || /^model\/gltf/.test(file.type);
/** A model's pictures are kept at most this wide (px). */
const WIDEST = 2048;

/** A picture of a model as a data URL, no larger than it needs to be. */
async function lighter(bytes: Uint8Array<ArrayBuffer>, type: string): Promise<string> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type })), by = Math.min(1, WIDEST / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * by)), Math.max(1, Math.round(bitmap.height * by)));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const made = await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 });
  const blob = by < 1 || made.size < bytes.length ? made : new Blob([bytes], { type });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function problemOf(error: unknown): string {
  const problem = error instanceof GlbError ? error.problem : 'damaged';
  if (problem === 'draco') return t('This model is compressed with Draco, which svertik can’t read yet: export it again without compression.');
  if (problem === 'outside-files') return t('This .gltf keeps its data in other files: export it as .glb, which holds everything.');
  if (problem === 'empty') return t('This model has no surfaces to draw.');
  if (problem === 'extension') return t('This model uses {name}, which svertik can’t read.', { name: (error as GlbError).detail });
  if (problem === 'not-gltf') return t('That is not a glTF 2.0 model.');
  return t('Could not read this model.');
}

const LEFT: Record<GlbLeft, () => string> = {
  animation: () => t('its animation'), transparency: () => t('its transparency'), 'vertex-colors': () => t('its colors per vertex'), pictures: () => t('some of its pictures'),
};

/** Adds the model in the file; resolves what to say about it, or null when it couldn't be read (the editor shows why). */
export async function importModel(editor: Editor, file: File): Promise<string | null> {
  editor.error = null;
  try {
    const [{ modelFromGlb }, bytes] = await Promise.all([import('@svertik/gl/model'), file.arrayBuffer()]);
    const { mesh, triangles: [had, has], left } = await modelFromGlb(new Uint8Array(bytes), { picture: lighter });
    editor.addShape('model', {}, undefined, { mesh, name: file.name.replace(/\.(glb|gltf)$/i, '') });
    const number = (n: number) => Math.round(n).toLocaleString();
    return [
      t('Added {name}', { name: file.name }),
      ...(has < had ? [t('made lighter: {now} of its {before} triangles', { now: number(has), before: number(had) })] : []),
      ...(left.length ? [t('left out: {list}', { list: left.map((one) => LEFT[one]()).join(', ') })] : []),
    ].join('; ');
  } catch (error) {
    console.error('svertik: could not read the model', error);
    editor.error = problemOf(error);
    return null;
  }
}
