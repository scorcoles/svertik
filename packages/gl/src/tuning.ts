// Choices under trial: set from the view's options (the Play page's address) before anything is built, to compare
// them on a device. Each has the value in use by default.
export const tuning = {
  /**
   * Noise without tables: each lattice corner's gradient from arithmetic on its coordinates and the seed's row,
   * not from the engine's permutation (six table reads per noise). Same kind of noise, other waves: what the GPU
   * draws no longer matches the engine's own Noise.
   */
  fastNoise: false,
  /**
   * Pieces a wave of Noise is cut into along an outline. The engine's own drawing takes about 16; 8 looks the
   * same on a screen and halves the vertices (6,000 filaments on a phone: 25-33 fps with 16, 40-60 with 8).
   */
  wavePieces: 8,
  /**
   * Simulations as compute shaders (Swarm: flock.ts). Set by the view when it starts; off (tests, no view),
   * the engine's own run on the CPU.
   */
  compute: false,
  /**
   * The frame being painted is a moment looked for, not the next one (see GLView.scrub): set by the view for each
   * frame. Simulations that can be taken back (Marble) then keep their states (see rewind.ts).
   */
  scrubbing: false,
  /**
   * Set by the view for each frame: whoever paints it asks for more while a simulation is `behind` (see
   * GLViewOptions.patient), so a fall started again far into the scene catches up over several frames.
   */
  patient: false,
  /** A simulation of the frame being painted has steps left to reach its time. */
  behind: false,
};
