import { contour, orient } from './modifiers/metaball';

type Pair = [number, number];

/**
 * The outline of a picture's opaque part, as SVG path data: `alpha` (0–255, `width` × `height` pixels, row by row)
 * traced where it crosses `threshold`, the pixels laid over `box` (where the picture is drawn, in the units the path
 * is wanted in). Specks smaller than `speck` pixels go; straight runs are simplified to within `tolerance` pixels.
 * Holes come out the other way round, so the path fills with the nonzero rule too. Empty if nothing is opaque.
 */
export function outlineFromAlpha(
  alpha: ArrayLike<number>, width: number, height: number,
  box: { x: number; y: number; width: number; height: number },
  options: { threshold?: number; tolerance?: number; speck?: number } = {},
): string {
  const threshold = options.threshold ?? 128, tolerance = options.tolerance ?? 0.7, speck = options.speck ?? 6;
  // (A pixel of margin all round, outside, so every outline closes.)
  const nx = width + 2, ny = height + 2;
  const f = new Float64Array(nx * ny).fill(1);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) f[(j + 1) * nx + i + 1] = (threshold - alpha[j * width + i]!) / 255 || 1e-6;
  const loops = contour(f, nx, ny, 0, 0, 1)
    .filter((loop) => Math.abs(area(loop)) >= speck)
    .map((loop) => simplify(loop, tolerance))
    .filter((loop) => loop.length >= 3);
  const sx = box.width / width, sy = box.height / height;
  // (Grid point k stands for pixel k − 1, whose middle is k − 0.5 pixels into the box.)
  const at = ([px, py]: Pair) => `${round(box.x + (px - 0.5) * sx)} ${round(box.y + (py - 0.5) * sy)}`;
  return orient(loops).map((loop) => `M${at(loop[0]!)}${loop.slice(1).map((q) => `L${at(q)}`).join('')}Z`).join('');
}

const round = (v: number) => String(Math.round(v * 100) / 100);

function area(loop: Pair[]): number {
  let s = 0;
  for (let i = 0; i < loop.length; i++) { const a = loop[i]!, b = loop[(i + 1) % loop.length]!; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}

/** A closed ring with fewer points, none farther than `tolerance` from the original (Douglas–Peucker, both halves). */
function simplify(loop: Pair[], tolerance: number): Pair[] {
  if (loop.length < 8) return loop;
  // (Split at the point farthest from the first, so each half is an open run.)
  let far = 0, most = -1;
  for (let i = 1; i < loop.length; i++) { const d = Math.hypot(loop[i]![0] - loop[0]![0], loop[i]![1] - loop[0]![1]); if (d > most) { most = d; far = i; } }
  const run = (pts: Pair[]): Pair[] => {
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack: [number, number][] = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop()!;
      const [ax, ay] = pts[a]!, [bx, by] = pts[b]!;
      const len = Math.hypot(bx - ax, by - ay) || 1;
      let worst = -1, at = -1;
      for (let k = a + 1; k < b; k++) {
        const d = Math.abs((bx - ax) * (ay - pts[k]![1]) - (ax - pts[k]![0]) * (by - ay)) / len;
        if (d > worst) { worst = d; at = k; }
      }
      if (worst > tolerance) { keep[at] = 1; stack.push([a, at], [at, b]); }
    }
    return pts.filter((_, k) => keep[k]);
  };
  const first = run(loop.slice(0, far + 1)), second = run([...loop.slice(far), loop[0]!]);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}
