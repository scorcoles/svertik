// Image › Adjust › Apply: the adjustments written into the picture's own pixels. Each <image> of the SVG is drawn on
// a canvas at its own size, its pixels go through the engine's adjustPixel (as SVG and svertikGL draw it), and it
// comes back as a data: URL (JPEG when it was one, else PNG).
import { adjustPixel, type ImageAdjust } from '@svertik/engine';

/** The picture at `href` with `a` written into it, as a data: URL. Throws when it can't be read (another site's). */
export async function bakePicture(href: string, a: ImageAdjust): Promise<string> {
  const img = new Image();
  if (!href.startsWith('data:') && !href.startsWith('blob:')) img.crossOrigin = 'anonymous';
  await new Promise<void>((done, fail) => { img.onload = () => done(); img.onerror = () => fail(new Error('the picture could not be loaded')); img.src = href; });
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx || !canvas.width || !canvas.height) throw new Error('the picture has no size');
  ctx.drawImage(img, 0, 0);
  // (Another site's picture without permission can't be read back: getImageData throws.)
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const px = data.data;
  // (The engine's adjustPixel, as SVG and svertikGL draw it; once per distinct colour, which photos repeat a lot.)
  const seen = new Map<number, [number, number, number]>();
  for (let i = 0; i < px.length; i += 4) {
    const key = (px[i]! << 16) | (px[i + 1]! << 8) | px[i + 2]!;
    let out = seen.get(key);
    if (!out) {
      out = adjustPixel(a, px[i]! / 255, px[i + 1]! / 255, px[i + 2]! / 255);
      if (seen.size < 1 << 20) seen.set(key, out);
    }
    px[i] = 255 * out[0];
    px[i + 1] = 255 * out[1];
    px[i + 2] = 255 * out[2];
  }
  ctx.putImageData(data, 0, 0);
  const jpeg = /^data:image\/jpe?g/i.test(href);
  return jpeg ? canvas.toDataURL('image/jpeg', 0.92) : canvas.toDataURL('image/png');
}

/** An SVG with every <image>'s picture baked through `a` (href and xlink:href alike). */
export async function bakeSource(source: string, a: ImageAdjust): Promise<string> {
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  const images = Array.from(doc.getElementsByTagNameNS('http://www.w3.org/2000/svg', 'image'));
  for (const el of images) {
    const href = el.getAttribute('href') ?? el.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    if (!href) continue;
    const baked = await bakePicture(href, a);
    el.removeAttributeNS('http://www.w3.org/1999/xlink', 'href');
    el.setAttribute('href', baked);
  }
  return new XMLSerializer().serializeToString(doc.documentElement);
}
