declare module 'three/src/extras/lib/earcut.js' {
  /** Triangles (three indices each) of a polygon given as x, y pairs, its holes starting at `holeIndices`. */
  export default function earcut(data: ArrayLike<number>, holeIndices?: ArrayLike<number> | null, dim?: number): number[];
}
