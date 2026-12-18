// Distance grids (an Attractor towards outlines, attractor.ts) as textures for the shader: half floats, which filter.
import type { DistanceGrid } from '@svertik/engine';
import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat } from 'three';

const made = new WeakMap<DistanceGrid, DataTexture>();
let last: DataTexture[] = [];

/** The grid's texture, made once per grid (a few kept: the old ones are let go). */
export function gridTexture(grid: DistanceGrid): DataTexture {
  let t = made.get(grid);
  if (t) return t;
  const half = new Uint16Array(grid.data.length);
  for (let i = 0; i < half.length; i++) half[i] = DataUtils.toHalfFloat(grid.data[i]!);
  t = new DataTexture(half, grid.columns, grid.rows, RedFormat, HalfFloatType);
  t.minFilter = t.magFilter = LinearFilter;
  t.wrapS = t.wrapT = ClampToEdgeWrapping;
  t.needsUpdate = true;
  made.set(grid, t);
  last.push(t);
  if (last.length > 16) { last.shift()!.dispose(); }
  return t;
}
