// @vitest-environment happy-dom
// Builds the WGSL of shaders that carry statements (loops, early stops), which only show they are there once
// compiled: TSL drops a Loop or If built outside a function of its own, and the material still builds without it.
import { describe, expect, it } from 'vitest';
import { builtins, createEngine, sampleScene, type SceneV1 } from '@svertik/engine';
import { Mesh, PerspectiveCamera, PlaneGeometry, Scene, WGSLNodeBuilder, WebGPURenderer, type Object3D } from 'three/webgpu';
import { glModifiers } from '../src/modifiers';
import { createPainter } from '../src/painter';
import { materialParams } from '../src/meshes';
import { worldPass } from '../src/world';

/** The fragment shader of `mesh`'s material, built as the WebGPU renderer would (no GPU needed). */
function fragmentOf(mesh: Mesh): string {
  const renderer = new WebGPURenderer() as unknown as { _bindings?: unknown };
  // (Without a device there is no bind group cache to share groups through.)
  renderer._bindings = undefined;
  const builder = new WGSLNodeBuilder(mesh, renderer as never) as unknown as { scene: Scene; camera: PerspectiveCamera; material: unknown; build(): void; fragmentShader: string };
  builder.scene = new Scene();
  builder.camera = new PerspectiveCamera();
  builder.material = mesh.material;
  builder.build();
  return builder.fragmentShader;
}

const SCENES = ['sphere', 'blobs', 'lattice'] as const;
// (Validated on a real GPU too while writing World, with Deno's WebGPU: these checks keep what that found.)

describe('WGSL', () => {
  it('World marches its rays in a loop that stops when it hits or goes too far, and measures its edge outside it', () => {
    for (const scene of SCENES) for (const background of ['fill', 'transparent'] as const) {
      const pass = worldPass({ scene, quality: 'low', background } as never, materialParams({ color: { color: 0xffffff as never, opacity: 1 } } as never) as never);
      const wgsl = fragmentOf(new Mesh(new PlaneGeometry(), pass.material as never));
      expect(wgsl, scene).toContain(`fn world_${scene}_d`);
      // It reads no uniforms itself (inside a function of its own their names don't reach the right values on a
      // real device: everything comes in as arguments).
      const body = wgsl.slice(wgsl.indexOf(`fn world_${scene}_d`), wgsl.indexOf('\n}', wgsl.indexOf(`fn world_${scene}_d`)));
      expect(body).not.toContain('object.');
      expect(wgsl).toMatch(/for \( var i : i32 = 0; i < 48; i \+\+ \)/);
      expect(wgsl.match(/break;/g)?.length).toBe(2);
      // (dpdx only in uniform control flow: before the loop.)
      expect(wgsl.indexOf('dpdx')).toBeLessThan(wgsl.indexOf('for ('));
    }
  });

  it('World on a Clone\'s copies marches in the batch\'s shader too', () => {
    const engine = createEngine(glModifiers(builtins), { locals: true });
    for (const scene of SCENES) {
      const s = {
        version: 1, document: { width: 400, height: 400 },
        objects: [{ kind: 'shape', id: 'o', name: 'O', shape: 'ellipse', params: { width: 30, height: 30, fill: true, fillColor: '#202020' },
          stack: [{ id: 'c', type: 'clone', params: { mode: 'grid', columns: 4, rows: 4 } }, { id: 'w', type: 'world', params: { scene, quality: 'low' } }] }],
        animation: { duration: 1, fps: 30, tracks: [] },
      } as unknown as SceneV1;
      const painter = createPainter();
      painter.update(engine.evaluateDocument({ ...sampleScene(s, 0), at: 0 } as SceneV1).geometry, 1);
      const meshes: Mesh[] = [];
      painter.group.traverse((o: Object3D) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });
      const wgsl = meshes.map(fragmentOf).find((w) => w.includes(`fn world_${scene}_d`));
      expect(wgsl, scene).toBeTruthy();
      expect(wgsl).toMatch(/for \( var i : i32 = 0; i < 48; i \+\+ \)/);
      painter.dispose();
    }
  });
});
