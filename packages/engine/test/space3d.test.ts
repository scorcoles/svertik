import { describe, expect, it } from 'vitest';
import { bounds, builtins, createEngine, validateScene, type SceneV1, type Shape } from '../src';

const scene = (camera: Record<string, unknown>, objects: unknown[]) => ({ version: 1, document: { width: 1000, height: 600 }, objects: [
  { kind: 'camera', id: 'cam', name: 'Camera', stack: [], transform: { x: 0, y: 0, scale: 1, rotation: 0, ...camera } }, ...objects,
] }) as unknown as SceneV1;
const shape = (id: string, kind: string, transform: Record<string, number>, params: Record<string, unknown> = {}, more = {}) => ({ kind: 'shape', id, name: id, shape: kind, params, transform, stack: [], ...more });
const run = (s: SceneV1) => createEngine(builtins).evaluateDocument(s);
const order = (shapes: Shape[]) => shapes.map((s) => s.node).filter((id, i, all) => id !== all[i - 1]);
const box = (shapes: Shape[], id: string) => bounds({ viewBox: [0, 0, 0, 0], shapes: shapes.filter((s) => s.node === id) });

describe('a layer in 3D', () => {
  it('seen straight on, an object nearer is larger and in front, whatever the order of the layers', () => {
    const s = scene({ perspective: 2 }, [shape('far', 'rectangle', { x: 100, y: 0, z: 0 }, { width: 100, height: 100 }), shape('near', 'rectangle', { x: 100, y: 0, z: 1000 }, { width: 100, height: 100 })]);
    expect(validateScene(s)).toEqual({ errors: [], warnings: [] });
    const { geometry, nodes } = run(s);
    expect(order(geometry.shapes)).toEqual(['far', 'near']);
    // The eye is 2000 px away: at 1000 it is seen twice as large, and twice as far from the middle.
    const b = box(geometry.shapes, 'near');
    expect([b.width, b.x + b.width / 2]).toEqual([expect.closeTo(200, 6), expect.closeTo(200, 6)]);
    expect(nodes.get('near')!.box.width).toBeCloseTo(200, 6);
    expect(box(geometry.shapes, 'far').width).toBeCloseTo(100, 6);
  });

  it('seen from behind, the planes are drawn the other way round', () => {
    const planes = [shape('a', 'rectangle', { x: 0, y: 0, z: 0 }), shape('b', 'rectangle', { x: 0, y: 0, z: 100 })];
    expect(order(run(scene({ rotateY: 0 }, planes)).geometry.shapes)).toEqual(['a', 'b']);
    expect(order(run(scene({ rotateY: 180 }, planes)).geometry.shapes)).toEqual(['b', 'a']);
  });

  it('aslant, a plane narrows on the far side', () => {
    const [plane] = run(scene({ rotateY: 60, perspective: 1 }, [shape('a', 'rectangle', { x: 0, y: 0 }, { width: 400, height: 200 })])).geometry.shapes;
    const points = [plane!.subpaths[0]!.start, ...plane!.subpaths[0]!.segs.map((g) => g.p)];
    const side = (x: number) => { const ys = points.filter((q) => Math.abs(q[0] - x) < 1).map((q) => q[1]); return Math.max(...ys) - Math.min(...ys); };
    const xs = points.map((q) => q[0]);
    expect(Math.abs(side(Math.min(...xs)) - side(Math.max(...xs)))).toBeGreaterThan(30);
  });

  it('sorts the faces of its solids together: a ring goes behind and in front of a ball, and a ball through a plane', () => {
    const ball = shape('ball', 'sphere', { x: 0, y: 0 }, { radius: 100 }), ring = shape('ring', 'torus', { x: 0, y: 0 }, { rotateX: 70 });
    const faces = order(run(scene({ perspective: 2 }, [ball, ring])).geometry.shapes);
    expect(faces.length).toBeGreaterThan(4);
    // (Without a camera in 3D, one is whole over the other.)
    expect(order(run(scene({}, [ball, ring])).geometry.shapes)).toEqual(['ring', 'ball']);
    expect(order(run(scene({ perspective: 2 }, [shape('half', 'sphere', { x: 0, y: 0 }, { radius: 100 }), shape('plane', 'rectangle', { x: 0, y: 0 })])).geometry.shapes)).toEqual(expect.arrayContaining(['plane', 'half']));
  });

  it('keeps an object\'s opacity, and a solid under a filter in one piece', () => {
    const { shapes } = run(scene({ perspective: 2 }, [
      shape('ball', 'sphere', { x: 0, y: 0 }, { radius: 100 }, { opacity: 0.5, stack: [{ id: 'bl', type: 'blur', params: {} }] }),
      shape('ring', 'torus', { x: 0, y: 0 }, { rotateX: 70 }),
    ])).geometry;
    const balls = shapes.filter((s) => s.node === 'ball');
    expect(new Set(balls.map((s) => Number(s.style.opacity)))).toEqual(new Set([0.5]));
    expect(order(shapes).filter((id) => id === 'ball')).toHaveLength(1);
    expect(balls[0]!.wrap).toEqual(['ball']);
  });

  it('a flat camera changes nothing: Z is not read', () => {
    const at = (z: number) => run(scene({ x: 20 }, [shape('a', 'rectangle', { x: 0, y: 0, z })])).geometry.shapes[0]!.subpaths;
    expect(at(0)).toEqual(at(500));
  });

  describe('depth of field', () => {
    const planes = [shape('near', 'rectangle', { x: 0, y: 0, z: 200 }), shape('mid', 'rectangle', { x: 0, y: 0, z: 0 }), shape('far', 'rectangle', { x: 0, y: 0, z: -200 })];
    const lensed = (camera: Record<string, unknown>, objects: unknown[], more = {}) => { const s = scene({ perspective: 2, ...camera }, objects); Object.assign(s.objects[0]!, more); return run(s); };
    const level = (hex: string) => parseInt(hex.slice(1, 3), 16);
    const stepOf = (geometry: ReturnType<typeof run>['geometry']) => geometry.filters?.['lens:0']?.steps?.[0];
    const tones = (geometry: ReturnType<typeof run>['geometry']) => Object.fromEntries(stepOf(geometry)!.map!.map((s) => [s.node, level(s.style.fill!)]));

    it('puts what the camera sees through one filter, with how blurred each thing is as its map', () => {
      const s = scene({ perspective: 2, aperture: 4 }, planes);
      expect(validateScene(s)).toEqual({ errors: [], warnings: [] });
      const { geometry } = run(s);
      expect(geometry.shapes.every((one) => one.wrap?.[0] === 'lens:0')).toBe(true);
      const t = tones(geometry);
      // (Mid grey is sharp; black in front of the focus, white behind.)
      expect(t.mid).toBeCloseTo(128, -0.5);
      expect(t.near).toBeLessThan(60);
      expect(t.far).toBeGreaterThan(t.mid!);
      // 200 px nearer at 4 px every 100: 8 px, more with the perspective.
      expect(stepOf(geometry)!.params.most).toBeCloseTo(4 * 2000 / 100 * (2000 / 1800 - 1), 5);
    });

    it('is sharp at its Focus, or at the object it focuses on', () => {
      expect(tones(lensed({ aperture: 4, focus: 200 }, planes).geometry).near).toBeCloseTo(128, -0.5);
      expect(tones(lensed({ aperture: 4 }, planes, { focusOn: 'far' }).geometry).far).toBeCloseTo(128, -0.5);
      expect(tones(lensed({ aperture: 4, focus: 400 }, planes, { focusOn: 'far' }).geometry).near).toBeCloseTo(128, -0.5);
    });

    it('changes nothing without an Aperture, or when all is in focus', () => {
      expect(run(scene({ perspective: 2, aperture: 0 }, planes)).geometry.filters).toBeUndefined();
      expect(run(scene({ perspective: 2, aperture: 4 }, [planes[1]])).geometry.filters).toBeUndefined();
    });

    it('a plane aslant is blurred gradually, and a solid corner by corner', () => {
      const { geometry } = run(scene({ rotateY: 40, aperture: 4 }, [shape('a', 'rectangle', { x: 0, y: 0 }, { width: 600, height: 100 }), shape('cube', 'cube', { x: 100, y: 0 })]));
      const map = stepOf(geometry)!.map!;
      expect(map.find((s) => s.node === 'a')!.gradients![0]!.gradientUnits).toBe('userSpaceOnUse');
      const face = map.find((s) => s.node === 'cube')!;
      expect(face.shading).toHaveLength(face.depths!.at.length * 4);
    });
  });
});
