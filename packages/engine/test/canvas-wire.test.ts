// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { builtins, createEngine, type Geometry, type SceneV1 } from '../src';
import { mountCanvas, type ExternalPainter } from '../src/canvas';

const scene = { version: 1, document: { width: 200, height: 100 }, objects: [{ kind: 'shape', id: 'dot', name: 'Dot', shape: 'ellipse', params: { width: 40, height: 40 }, stack: [] }] } as unknown as SceneV1;
const svgOf = () => { const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); document.body.append(svg); return svg as unknown as SVGSVGElement; };

describe('Wire on the painter', () => {
  it('paints Wire on the painter that can draw it, as outlines', () => {
    const painted: Geometry[] = [];
    const wires: string[] = [];
    const painter: ExternalPainter = {
      canvas: document.createElement('canvas'),
      paint: (geo) => painted.push(geo),
      wire: (geo, color) => { wires.push(color('dot')); return { ...geo, shapes: geo.shapes.map((s) => ({ ...s, style: { ...s.style, fill: 'none' } })) }; },
    };
    const svg = svgOf();
    svg.classList.add('wire');
    const mounted = mountCanvas(createEngine(builtins), svg, scene, painter);
    expect(wires).toHaveLength(1);
    expect(painted.at(-1)!.shapes[0]!.style.fill).toBe('none');
    mounted.destroy();
  });

  it('puts nothing but the canvas in the <svg>', () => {
    const painted: Geometry[] = [];
    const painter: ExternalPainter = { canvas: document.createElement('canvas'), paint: (geo) => painted.push(geo), wire: (geo) => geo };
    const svg = svgOf();
    const mounted = mountCanvas(createEngine(builtins), svg, scene, painter);
    expect(painted.at(-1)!.shapes).toHaveLength(1);
    expect(svg.querySelectorAll('path')).toHaveLength(0);
    expect(mounted.surface()).toBe(painter.canvas);
    mounted.destroy();
    expect(svg.querySelector('canvas')).toBeNull();
  });
});
