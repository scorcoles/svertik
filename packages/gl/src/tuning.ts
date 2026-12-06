// Choices under trial: set from the view's options (the Play page's address) before anything is built, to compare
// them on a device. Each has the value in use by default.
export const tuning = {
  /**
   * Noise without tables: each lattice corner's gradient from arithmetic on its coordinates and the seed's row,
   * not from the engine's permutation (six table reads per noise). Same kind of noise, other waves: what the GPU
   * draws no longer matches the engine's own Noise.
   */
  fastNoise: false,
  /** Pieces a wave of Noise is cut into along an outline (the engine's own need is about 16). */
  wavePieces: 16,
};
