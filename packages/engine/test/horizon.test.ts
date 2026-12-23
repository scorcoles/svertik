import { expect, it } from 'vitest';
import { cameraGuides, type SceneV1 } from '../src/index';
import { inSpace, spaceOf } from '../src/space3d';
import { cameraView } from '../src/document';

const document = { width: 1920, height: 1080 };
const placed = (t: object) => ({ x: 0, y: 0, scale: 1, rotation: 0, ...t });
const seen = (t: object) => cameraGuides({ version: 1, document, objects: [{ kind: 'camera', id: 'cam', name: 'cam', stack: [], transform: placed(t) }] } as unknown as SceneV1, 'cam');
const horizon = (t: object) => seen(t)?.horizon ?? null;

it('is where a floor ends, however the camera is turned', () => {
  expect(seen({})).toBeNull();
  const flat = horizon({ perspective: 3 })!;
  expect([...flat.at, ...flat.along].map((v) => v + 0)).toEqual([0, 0, 1, 0]);
  for (const t of [{ rotateX: 4 }, { rotateX: -12, rotateY: 35 }, { rotateX: 8, rotateY: 200, rotation: 25, scale: 0.5, x: 90, y: -40 }]) {
    const { at, along } = horizon(t)!, p = placed(t) as never, s = spaceOf({ document }, p, cameraView({ document } as SceneV1, p))!;
    // Points of a floor very far off, in several directions: on the line.
    let tried = 0;
    for (let a = 0; a < 360; a += 15) {
      const far = 1e9, q = inSpace(s, [Math.cos((a * Math.PI) / 180) * far, 300, Math.sin((a * Math.PI) / 180) * far]);
      if (q[2] > -far * 0.2) continue;
      const f = s.distance / (s.distance - q[2]), x = s.centre[0] + q[0] * f - at[0], y = s.centre[1] + q[1] * f - at[1];
      expect(Math.abs(x * along[1] - y * along[0])).toBeLessThan(0.05);
      tried++;
    }
    expect(tried).toBeGreaterThan(3);
  }
  expect(horizon({ rotateX: 90 })).toBeNull();
});

it('has a squared floor at the bottom of the document, all on one side of the horizon', () => {
  const { floor, horizon: h } = seen({ perspective: 3 })!;
  expect(floor.step).toBe(200);
  const points = [...floor.rings.flat(), ...floor.axes].flat();
  expect(points.length).toBeGreaterThan(1000);
  for (const [, y] of points) expect(y).toBeGreaterThan(h!.at[1]);
  // Where what it looks at is as large as drawn (z 0), at the bottom edge; and it stays put as the camera moves along it.
  expect(points.some(([, y]) => Math.abs(y - 540) < 1e-6)).toBe(true);
  for (const t of [{ rotateX: 90 }, { rotateX: -60, rotateY: 120, scale: 0.1 }, { perspective: 0.1, rotateX: 45 }]) for (const [x, y] of seen(t)!.floor.rings.flat(2)) expect(Number.isFinite(x + y)).toBe(true);
});
