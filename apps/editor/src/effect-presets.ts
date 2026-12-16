/**
 * Presets of effects: a few ready looks per effect, shown as live thumbnails of the selected object above its
 * parameters. A preset sets its own values and puts every other one back to its default, except what places
 * the effect on this drawing or links it to the scene (centres, targets, the clock, seeds), which it keeps
 * unless it sets them itself. Values may be formulas: those that move with `scene.time` animate on hover.
 */
import { t } from '@svertik/ui/i18n';
import type { ParamSpec } from '@svertik/engine';
import { PARTICLE_PRESETS } from './particle-presets';

export interface EffectPreset {
  name: string;
  tip?: string;
  params: Record<string, unknown>;
  /** For an effect that holds others (Keep Bounds): what goes inside it, replacing what was. */
  children?: { type: string; params: Record<string, unknown> }[];
}

const fx = (expr: string, fallback = 0) => ({ $expr: expr, fallback });

export const EFFECT_PRESETS: Record<string, EffectPreset[]> = {
  crack: [
    { name: t('Hairline'), params: { cracks: 4, length: 0.6, branching: 0.25, jagged: 0.3, width: 1, separation: 4 } },
    { name: t('Shattered'), params: { mode: 'shatter', cracks: 10, length: 1.2, branching: 0.6, separation: 14, variation: 0.6 } },
    { name: t('Sliced'), params: { pattern: 'slices', slices: 7, separation: 10, angleVariation: 8 } },
    { name: t('Earthquake'), params: { cracks: 8, length: 1.4, branching: 0.8, jagged: 0.9, separation: 20, growth: fx('clamp(scene.time / 2, 0, 1)', 1) } },
  ],
  keep: [
    { name: t('Disc'), tip: t('Only the elements within a circle'), params: { where: fx('1 - step(0.75, element.distance)', 1) } },
    { name: t('Ring'), params: { where: fx('step(0.45, element.distance) * (1 - step(0.85, element.distance))', 1) } },
    { name: t('Frame'), tip: t('Only the edge of the grid'), params: { where: fx('step(0.9, max(abs(element.u - 0.5), abs(element.v - 0.5)) * 2)', 1) } },
    { name: t('Checker'), params: { where: fx('mod(element.row + element.column, 2)', 1) } },
    { name: t('Diagonal'), params: { where: fx('step(element.u, element.v)', 1) } },
    { name: t('Scatter'), tip: t('About half, at random'), params: { where: fx('step(0.5, element.random)', 1) } },
    { name: t('Reveal'), tip: t('Grows from the middle outwards'), params: { where: fx('1 - step(mod(scene.time * 0.4, 1.2), element.distance)', 1) } },
  ],
  boolean: [
    { name: t('Union'), params: { mode: 'union' } },
    { name: t('Subtract'), params: { mode: 'subtract' } },
    { name: t('Intersect'), params: { mode: 'intersect' } },
    { name: t('Exclude'), params: { mode: 'exclude' } },
    { name: t('Fuse'), tip: t('Pieces close to each other joined with rounded necks'), params: { mode: 'union', bridge: 12 } },
    { name: t('Weld'), tip: t('The necks grow and shrink'), params: { mode: 'union', bridge: fx('12 + 10 * sin(scene.time * 2)', 12) } },
  ],
  clone: [
    { name: t('Grid'), params: { mode: 'grid', columns: 5, rows: 5, spacing: [1.2, 1.2] } },
    { name: t('Ring'), params: { mode: 'radial', count: 12, radius: 1.6 } },
    { name: t('Rings'), params: { mode: 'radial', count: 10, rings: 4, radius: 1.2, ringSpacing: 1.1 } },
    { name: t('Tunnel'), params: { mode: 'linear', count: 14, offset: [0, 0], scaleStep: 0.85, rotateStep: 12 } },
    { name: t('Scatter'), params: { mode: 'grid', columns: 6, rows: 6, spacing: [1.3, 1.3], jitter: [0.35, 0.35], scaleMin: 0.4, scaleMax: 1.2, rotateJitter: 180 } },
  ],
  noise: [
    { name: t('Wobble'), params: { amount: 0.02, scale: 3, evolution: fx('scene.time') } },
    { name: t('Jitter'), params: { amount: 0.05, scale: 12, evolution: fx('floor(scene.time * 8)') } },
    { name: t('Liquid'), params: { amount: 0.08, scale: 1.5, evolution: fx('scene.time * 0.5') } },
    { name: t('Scribble'), params: { amount: 0.03, scale: 25 } },
  ],
  wave: [
    { name: t('Flag'), params: { amplitude: 0.06, wavelength: 0.6, phase: fx('scene.time * 180') } },
    { name: t('Ripples'), params: { amplitude: 0.02, wavelength: 0.15, phase: fx('scene.time * 360') } },
    { name: t('Swell'), params: { amplitude: 0.15, wavelength: 1.5, phase: fx('scene.time * 90') } },
    { name: t('Vertical'), params: { amplitude: 0.05, wavelength: 0.4, direction: 90, phase: fx('scene.time * 180') } },
  ],
  ripple: [
    { name: t('Drop'), params: { amplitude: 0.03, wavelength: 0.12, decay: 2, phase: fx('scene.time * -360') } },
    { name: t('Sonar'), params: { amplitude: 0.05, wavelength: 0.3, decay: 0.5, phase: fx('scene.time * -180') } },
    { name: t('Tremor'), params: { amplitude: 0.01, wavelength: 0.05, decay: 0 } },
  ],
  twist: [
    { name: t('Swirl'), params: { angle: 180, radius: 0.8 } },
    { name: t('Vortex'), params: { angle: 540, radius: 1 } },
    { name: t('Twitch'), params: { angle: fx('45 * sin(scene.time * 4)'), radius: 0.6 } },
    { name: t('Unscrew'), params: { angle: -120, radius: 1.4 } },
  ],
  spherize: [
    { name: t('Bulge'), params: { strength: 0.6, radius: 0.6 } },
    { name: t('Pinch'), params: { strength: -0.6, radius: 0.6 } },
    { name: t('Lens'), params: { strength: 0.9, radius: 0.35 } },
    { name: t('Breathing'), params: { strength: fx('0.5 * sin(scene.time * 3)') } },
  ],
  bend: [
    { name: t('Arch'), params: { angle: 120 } },
    { name: t('Smile'), params: { angle: -90 } },
    { name: t('Ring'), params: { angle: 330 } },
    { name: t('Sway'), params: { angle: fx('60 * sin(scene.time * 2)') } },
  ],
  roughen: [
    { name: t('Hand-drawn'), params: { amount: 0.3, detail: 0.01 } },
    { name: t('Torn'), params: { amount: 0.9, detail: 0.03 } },
    { name: t('Fuzzy'), params: { amount: 0.6, detail: 0.005 } },
    { name: t('Koch'), params: { mode: 'koch', iterations: 3 } },
  ],
  spikes: [
    { name: t('Sun'), params: { count: 16, height: 40 } },
    { name: t('Thorns'), params: { count: 30, height: 22, curve: 0.8, width: 0.4 } },
    { name: t('Petals'), params: { count: 8, height: 40, curve: -0.8 } },
    { name: t('Spinning'), params: { count: 12, height: 35, phase: fx('mod(scene.time * 0.25, 1)') } },
  ],
  melt: [
    { name: t('Drip'), params: { amount: 0.25, drips: 6 } },
    { name: t('Meltdown'), params: { amount: 0.7, drips: 12, sharpness: 3 } },
    { name: t('Ooze'), params: { amount: fx('clamp(scene.time / 3, 0, 1) * 0.6', 0.3), drips: 8 } },
  ],
  explosion: [
    { name: t('Pop'), params: { amount: 0.4, force: 0.6 } },
    { name: t('Blast'), params: { amount: 1, force: 1.6, spin: 360, chaos: 0.8 } },
    { name: t('Drift'), params: { amount: 0.6, force: 0.3, spin: 30, shrink: 0, chaos: 0.2 } },
    { name: t('Boom'), params: { amount: fx('easeOut(clamp(scene.time / 1.5, 0, 1))', 1), force: 1.2, spin: 180 } },
    { name: t('Inertia'), tip: t('Thrown at Start, they fly on by themselves'), params: { motion: 'inertia', start: 1, force: 0.8, drag: 0.3, gravity: 0, spin: 180 } },
    { name: t('Fireworks'), params: { motion: 'inertia', start: 1, force: 1.4, drag: 1.5, gravity: 0.5, spin: 180, chaos: 0.8 } },
  ],
  mosaic: [
    { name: t('Tiles'), params: { columns: 10, rows: 10, gutter: [3, 3] } },
    { name: t('Hexagons'), params: { tile: 'hexagon', columns: 12, rows: 12, gutter: [2, 2] } },
    { name: t('Triangles'), params: { tile: 'triangle', columns: 8, rows: 8 } },
    { name: t('Dots'), params: { tile: 'circle', columns: 14, rows: 14, gutter: [2, 2] } },
    { name: t('Stars'), params: { tile: 'star', columns: 9, rows: 9, fit: 'whole' } },
  ],
  voronoi: [
    { name: t('Cells'), params: { spacing: 32, gap: 2 } },
    { name: t('Dry earth'), params: { spacing: 22, jitter: 1, gap: 4 } },
    { name: t('Shards'), params: { spacing: 80, gap: 6 } },
    { name: t('Living'), params: { spacing: 40, gap: 3, drift: 0.3, time: fx('scene.time') } },
  ],
  halftone: [
    { name: t('Newsprint'), params: { spacing: 7, angle: 45, min: 0.35, max: 0.8 } },
    { name: t('Lines'), params: { spacing: 10, shape: 'line', angle: 30, min: 0.55, max: 0.95 } },
    { name: t('Big dots'), params: { spacing: 26, angle: 0, min: 0.7, max: 1.1 } },
    { name: t('Rings'), params: { spacing: 18, shape: 'ring', angle: 0, min: 0.6, max: 1 } },
    { name: t('Diamonds'), params: { spacing: 14, shape: 'diamond', angle: 0, min: 0.8, max: 1.05 } },
  ],
  crosshatch: [
    { name: t('Pen'), params: { spacing: 6, layers: 3, gamma: 0.25 } },
    { name: t('Engraving'), params: { spacing: 3, layers: 2, width: 0.6, gamma: 0.25 } },
    { name: t('Sketch'), params: { spacing: 9, layers: 4, width: 1.4, gamma: 0.25 } },
    { name: t('Single'), params: { spacing: 5, layers: 1, angle: 30, gamma: 0.1 } },
  ],
  dithering: [
    { name: t('Bayer'), params: { algorithm: 'bayer', spacing: 6 } },
    { name: t('Floyd–Steinberg'), params: { algorithm: 'floyd-steinberg', spacing: 5 } },
    { name: t('Atkinson'), params: { algorithm: 'atkinson', spacing: 5 } },
    { name: t('Coarse'), params: { spacing: 14, matrix: '2' } },
  ],
  rgbsplit: [
    { name: t('Subtle'), params: { distance: 3 } },
    { name: t('Glitch'), params: { distance: 2, jitter: 14, chance: 0.4, rate: 6 } },
    { name: t('Torn rows'), params: { distance: 2, jitter: 40, chance: 0.25, rate: 10, band: 12 } },
    { name: t('Vertical'), params: { distance: 8, angle: 90 } },
  ],
  glow: [
    { name: t('Neon'), params: { size: 12, strength: 1.2, color: '#09fdd1' } },
    { name: t('Soft'), params: { size: 30, strength: 0.6, color: '#ffffff' } },
    { name: t('Hot'), params: { size: 18, strength: 1.5, color: '#ff5a1f' } },
    { name: t('Pulse'), params: { size: fx('12 + 8 * sin(scene.time * 4)', 12), strength: 1 } },
    { name: t('Own light'), tip: t('What is bright glows in its own colour'), params: { from: 'light', size: 40, threshold: 0.4, strength: 1.2 } },
    { name: t('Haze'), tip: t('All of it gives off light, far around'), params: { from: 'light', size: 120, threshold: 0, strength: 0.8 } },
  ],
  // (The colour is the drawing's business: these leave Halo's own, black, unless they are about light.)
  halo: [
    { name: t('Soft'), params: { reach: 60, density: 0.7, falloff: 2 } },
    { name: t('Smoke'), params: { reach: 140, density: 0.8, falloff: 2, variation: 0.8, densityVariation: 0.5, scale: 140, turbulence: 0.8, detail: 4, roughness: 0.6 } },
    { name: t('Charcoal'), params: { reach: 70, density: 1, falloff: 1.2, variation: 0.9, densityVariation: 0.6, scale: 60, turbulence: 0.7, detail: 5, roughness: 0.8, streaks: 0.4, streakWidth: 5 } },
    { name: t('Rays'), params: { reach: 90, density: 0.9, falloff: 1.5, variation: 0.6, scale: 180, streaks: 1, streakWidth: 8 } },
    { name: t('Corona'), params: { color: '#fff6dc', reach: 120, density: 0.85, falloff: 2.2, variation: 0.7, scale: 200, turbulence: 0.3, streaks: 0.8, streakWidth: 10 } },
    { name: t('Swirl'), params: { reach: 110, density: 0.85, falloff: 1.6, variation: 0.6, scale: 160, turbulence: 0.3, streaks: 1, streakWidth: 20, lean: 55 } },
    { name: t('Crescent'), params: { color: '#fff6dc', reach: 24, density: 1, falloff: 1.4, offset: [12, 9], variation: 0.7, densityVariation: 0.5, scale: 60 } },
    { name: t('Worn'), params: { side: 'inside', color: '#ffffff', reach: 40, density: 0.9, falloff: 1.5, variation: 0.9, scale: 80, turbulence: 0.7, detail: 4 } },
  ],
  shadow: [
    { name: t('Soft'), params: { offset: [0, 12], blur: 18, opacity: 0.4 } },
    { name: t('Hard'), params: { offset: [10, 10], blur: 0, opacity: 0.9 } },
    { name: t('Floating'), params: { offset: [0, 30], blur: 30, opacity: 0.3 } },
    { name: t('Retro'), params: { offset: [8, 8], blur: 0, color: '#ff2bd6', opacity: 1 } },
  ],
  innershadow: [
    { name: t('Soft'), params: { offset: [0, 8], blur: 20, opacity: 0.45 } },
    { name: t('Rim'), params: { offset: [0, 0], blur: 40, color: '#1e6466', opacity: 0.9 } },
    { name: t('Inset'), params: { offset: [4, 4], blur: 4, opacity: 0.7 } },
  ],
  grain: [
    { name: t('Film'), params: { amount: 0.25, size: 1 } },
    { name: t('Heavy'), params: { amount: 0.6, size: 2 } },
    { name: t('Fade'), params: { size: 1.5, area: 'points', points: [[0.5, 0, 0], [0.5, 1, 0.7]] } },
  ],
  taper: [
    { name: t('Wedge'), params: { amount: 0.8 } },
    { name: t('Flare'), params: { amount: -0.6 } },
    { name: t('Vase'), params: { amount: 0.5, curve: 1 } },
    { name: t('Point'), params: { amount: 1 } },
  ],
  shear: [
    { name: t('Italic'), params: { x: 15 } },
    { name: t('Lean back'), params: { x: -25 } },
    { name: t('Skew'), params: { x: 20, y: 10 } },
    { name: t('Wobbly'), params: { x: fx('15 * sin(scene.time * 3)') } },
  ],
  cylinder: [
    { name: t('Can'), params: { wrap: 0.5 } },
    { name: t('Wrap'), params: { wrap: 0.9, perspective: 0.3 } },
    { name: t('Rolling'), params: { wrap: 0.6, rotation: fx('scene.time * 90') } },
  ],
  rotate3d: [
    { name: t('Tilt'), params: { rotateX: 45 } },
    { name: t('Card'), params: { rotateX: 0, rotateY: 40 } },
    { name: t('Floor'), params: { rotateX: 65, perspective: 1.2 } },
    { name: t('Spin'), params: { rotateX: 0, rotateY: fx('scene.time * 90') } },
  ],
  perspective: [
    { name: t('Floor'), params: { topLeft: [0.3, 0], topRight: [0.7, 0] } },
    { name: t('Wall left'), params: { topLeft: [0, 0.15], topRight: [1, 0], bottomRight: [1, 1], bottomLeft: [0, 0.85] } },
    { name: t('Wall right'), params: { topLeft: [0, 0], topRight: [1, 0.15], bottomRight: [1, 0.85], bottomLeft: [0, 1] } },
    { name: t('Tower'), params: { topLeft: [0, 0], topRight: [1, 0], bottomRight: [0.85, 1], bottomLeft: [0.15, 1] } },
  ],
  texture: [
    { name: t('Stained glass'), params: { pattern: 'voronoi', mapping: 'local', colors: ['#111114', '#ff5a36', '#ffc857', '#09fdd1', '#4d8dff', '#b894f6'], size: 26, jitter: 0.9, edge: 4, evolution: 0, seed: 4, warp: 0 } },
    { name: t('Cells'), params: { pattern: 'voronoi', mapping: 'local', colors: ['#0d3b4f', '#09fdd1', '#4d8dff', '#0b6e8a'], size: 16, jitter: 1, edge: 0, evolution: fx('scene.time * 1.2'), seed: 2, warp: 0 } },
    { name: t('Marble'), params: { pattern: 'marble', mapping: 'local', colors: ['#f3ece0', '#c9c2b6', '#2a2c33'], size: 60, contrast: 1.4, evolution: fx('scene.time * 0.05'), seed: 7, warp: 0.6, warpScale: 0.4 } },
    { name: t('Smoke'), params: { pattern: 'smoke', mapping: 'world', colors: ['#1c2230', '#5a6b86', '#c9d4e6'], size: 120, contrast: 1, evolution: fx('scene.time * 0.3'), seed: 1, warp: 1.2, warpScale: 0.3 } },
    { name: t('Wood'), params: { pattern: 'wood', mapping: 'local', colors: ['#5b3a22', '#a8743f', '#d9a86c'], size: 50, contrast: 1, evolution: 0, seed: 3, warp: 0.3, warpScale: 0.6 } },
    { name: t('Strata'), params: { pattern: 'strata', mapping: 'local', colors: ['#050505', '#3a3a3a', '#7c7c7c', '#a2a2a0', '#e4e4de'], size: 60, rotation: -32, lines: 24, detail: 0.5, stretch: 0.65, contrast: 1, evolution: fx('scene.time * 0.05'), seed: 1, warp: 0 } },
    { name: t('Agate'), params: { pattern: 'strata', mapping: 'local', colors: ['#2b1430', '#b0413e', '#f2b98a', '#fff4e2', '#3f7f93'], size: 45, rotation: 0, lines: 16, detail: 0.35, stretch: 0.2, contrast: 1.2, evolution: fx('scene.time * 0.05'), seed: 4, warp: 0 } },
    { name: t('Pool'), params: { pattern: 'caustics', mapping: 'world', colors: ['#0b5f8a', '#7fe3ff'], size: 70, amount: 0.35, jitter: 0.9, evolution: fx('scene.time * 0.6'), seed: 5, warp: 0.4, warpScale: 0.5 } },
    { name: t('Glitter'), params: { pattern: 'glitter', mapping: 'local', colors: ['#2a1f3d', '#ffd36e', '#ffffff', '#ff9ad5'], size: 6, amount: 0.5, evolution: fx('scene.time * 2'), seed: 9, warp: 0 } },
    { name: t('Contours'), params: { pattern: 'contours', mapping: 'local', colors: ['#000000', '#ffffff'], size: 28, amount: 0.5, evolution: fx('scene.time * 0.5'), seed: 1, warp: 0 } },
    { name: t('Liquid'), params: { pattern: 'stripes', mapping: 'local', colors: ['#111114', '#ff5a36', '#f3ece0'], size: 24, amount: 0.5, rotation: 30, evolution: fx('scene.time * 0.4'), seed: 2, warp: 1.6, warpScale: 0.35 } },
    { name: t('Halftone'), params: { pattern: 'dots', mapping: 'world', colors: ['#f3ece0', '#2f4bd8'], size: 14, amount: 0.7, rotation: 45, evolution: 0, seed: 1, warp: 0 } },
    { name: t('Vortex'), params: { pattern: 'custom', mapping: 'local', colors: ['#111114', '#b894f6', '#09fdd1', '#f3ece0'], size: 40, contrast: 1, formula: '0.5 + 0.5 * sin(pixel.r * 5 + pixel.a * 3 - pixel.t * 3 + noise2(pixel.x, pixel.y, pixel.t) * 2)', evolution: fx('scene.time'), seed: 1, warp: 0 } },
    { name: t('Foam'), params: { pattern: 'bubbles', mapping: 'local', colors: ['#0b3954', '#bfd7ea', '#ffffff'], size: 30, contrast: 1.3, jitter: 1, evolution: fx('scene.time * 0.4'), seed: 6, warp: 0 } },
    { name: t('Checker'), params: { pattern: 'checker', mapping: 'local', colors: ['#111114', '#f3ece0'], size: 12, rotation: 0, warp: 0 } },
  ],
  marble: [
    { name: t('Inks'), tip: t('Bright inks stirred slowly'), params: {} },
    { name: t('Liquid stripes'), tip: t('Still stripes that turn liquid from a corner'), params: { colors: ['#000000', '#ffffff'], start: 'stripes', startSize: 24, startAmount: 0.4, startAngle: 90, stir: 'point', stirPoint: [0.95, 0.9], stirRadius: 120, stirSpread: 40, speed: 120, eddy: 180, change: 0.12, vorticity: 0, drops: 0, detail: 0, shine: 0, resolution: 768 } },
    { name: t('Ebru'), tip: t('Traditional paper marbling: muted inks, many drops'), params: { colors: ['#1d2a5a', '#c8462c', '#e9d8b0', '#2f6f8f', '#d9a13b'], speed: 50, eddy: 220, change: 0.08, vorticity: 1, drops: 1.5, dropSize: 70, detail: 0.6, shine: 0.3 } },
    { name: t('Oil slick'), params: { colors: ['#0b0b12', '#3d1f6e', '#1fb5a8', '#e0d25a', '#c23a8a'], speed: 60, eddy: 120, change: 0.2, vorticity: 2.5, drops: 0.4, dropSize: 40, detail: 0.3, shine: 0.9 } },
    { name: t('Lava'), params: { colors: ['#1a0500', '#7a0f00', '#e0400a', '#ffb21f', '#fff0b0'], speed: 40, eddy: 260, change: 0.1, vorticity: 0.8, drops: 0.3, dropSize: 90, detail: 0.4, shine: 0.6 } },
    { name: t('Paint pour'), tip: t('Acrylic pouring: tight swirls and frequent drops'), params: { colors: ['#f4efe6', '#0e7c86', '#f2b134', '#ed553b', '#20262e'], speed: 120, eddy: 140, change: 0.2, vorticity: 3, drops: 2, dropSize: 40, detail: 0.7, shine: 0.7 } },
    { name: t('Storm'), params: { colors: ['#e8f1ff', '#7aa7ff', '#2b3a8c', '#0d0f2a'], speed: 300, eddy: 90, change: 0.5, vorticity: 4, drops: 4, dropSize: 25, detail: 0.5, shine: 0.5 } },
    { name: t('Calm'), params: { colors: ['#ffd6e0', '#c1e7e3', '#fff1b6', '#cdb4ff'], speed: 25, eddy: 300, change: 0.05, vorticity: 0.5, drops: 0, detail: 0.2, shine: 0.4 } },
  ],
  fold: [
    { name: t('Curtain'), params: { profile: 'soft', folds: 7, amount: 0.35, perspective: 0.2, phase: fx('scene.time * 40', 0), shine: 0.2, lighting: 1 } },
    { name: t('Accordion'), params: { profile: 'sharp', folds: 6, amount: fx('0.35 + 0.25 * sin(scene.time * 1.5)', 0.35), perspective: 0.4, shine: 0.35, lighting: 1 } },
    { name: t('Folded card'), params: { profile: 'sharp', folds: 1, amount: 0.4, perspective: 0.5, shine: 0.4, lighting: 1 } },
    { name: t('Folded map'), params: { profile: 'sharp', folds: 3, amount: 0.25, perspective: 0.3, shine: 0.15, lighting: 0.8 } },
    { name: t('Close up'), params: { profile: 'sharp', folds: 4, amount: fx('0.5 - 0.48 * cos(scene.time * 0.8)', 0.3), perspective: 0.3, shine: 0.3, lighting: 1 } },
    { name: t('Rippling sheet'), params: { profile: 'soft', folds: 4, amount: 0.3, perspective: 0.3, phase: fx('scene.time * 60', 0), lighting: 0 } },
  ],
  relief: [
    { name: t('Stone'), params: { depth: 14, angle: 225, elevation: 35, ambient: 0.3, specular: 0.1, roughness: 0.9, light: '#fff4e6' } },
    { name: t('Hammered'), params: { depth: 8, angle: 210, elevation: 45, ambient: 0.25, specular: 0.9, roughness: 0.15, light: '#ffffff' } },
    { name: t('Emboss'), params: { depth: 5, angle: 135, elevation: 55, ambient: 0.55, specular: 0.15, roughness: 0.7, light: '#ffffff' } },
    { name: t('Glossy'), params: { depth: 10, angle: fx('scene.time * 45', 225), elevation: 50, ambient: 0.35, specular: 1, roughness: 0.05, light: '#ffffff' } },
    { name: t('Deep'), params: { depth: 14, angle: 225, elevation: 35, ambient: 0.3, specular: 0.2, roughness: 0.8, parallax: 10, view: fx('270 + sin(scene.time * 0.8) * 60', 270) } },
    { name: t('Chrome'), params: { depth: 7, angle: 225, elevation: 45, ambient: 0.2, specular: 1, roughness: 0.05, reflection: 1, metalness: 1, sky: '#e8eef7', ground: '#4a4642', envRotation: fx('scene.time * 20', 0) } },
    { name: t('Gold'), params: { depth: 7, angle: 225, elevation: 45, ambient: 0.25, specular: 0.9, roughness: 0.2, reflection: 0.9, metalness: 1, sky: '#fff6e0', ground: '#5a4320', envRotation: fx('scene.time * 15', 0) } },
    { name: t('Brushed'), params: { depth: 4, angle: 225, elevation: 40, ambient: 0.3, specular: 0.5, roughness: 0.6, reflection: 0.6, metalness: 0.9, sky: '#c9ced6', ground: '#3a3d42' } },
    { name: t('Soap'), params: { depth: 14, angle: 225, elevation: 50, ambient: 0.5, specular: 0.8, roughness: 0.1, reflection: 0.35, metalness: 0, iridescence: 1, thickness: fx('1 + sin(scene.time * 0.7) * 0.4', 1) } },
    { name: t('Beetle'), params: { depth: 10, angle: 225, elevation: 45, ambient: 0.2, specular: 0.9, roughness: 0.15, reflection: 0.8, metalness: 0.8, iridescence: 0.8, thickness: 1.6 } },
    { name: t('Disco'), tip: t('Little mirrors that sparkle as the studio turns'), params: { depth: 0, inflate: 1, angle: 225, elevation: 45, ambient: 0.05, specular: 0, reflection: 1, metalness: 1, sky: '#23252f', ground: '#020203', horizon: 0.5, dispersion: 0.015, spots: 70, tile: 16, gap: 1.6, tilt: 0.12, envRotation: fx('scene.time * 12', 0) } },
  ],
  imagefill: [
    { name: t('Tiles'), params: { mapping: 'local', repeat: 'repeat', fit: 'contain', scale: 0.25, rotation: 0 } },
    { name: t('Kaleido'), params: { mapping: 'local', repeat: 'mirror', fit: 'contain', scale: 0.35, rotation: fx('scene.time * 20', 0) } },
  ],
  keepbounds: [
    { name: t('Swirl'), params: { mode: 'edges', softness: 1 }, children: [{ type: 'twist', params: { angle: fx('sin(scene.time * 1.6) * 150', 120), radius: 0.8 } }] },
    { name: t('Hard rim'), params: { mode: 'edges', softness: 0.15 }, children: [{ type: 'twist', params: { angle: 70, radius: 1 } }] },
    { name: t('Fisheye'), params: { mode: 'edges', softness: 0.6 }, children: [{ type: 'spherize', params: { strength: 0.9, radius: 0.7 } }] },
    { name: t('Pond'), params: { mode: 'edges', softness: 1 }, children: [{ type: 'ripple', params: { amplitude: 0.03, wavelength: 0.15, phase: fx('scene.time * 360') } }] },
    { name: t('Flag'), params: { mode: 'box' }, children: [{ type: 'wave', params: { amplitude: 0.05, wavelength: 0.5, phase: fx('scene.time * 180') } }] },
  ],
  envelope: [
    { name: t('Arch'), params: { p10: [0.5, -0.3] } },
    { name: t('Bulge'), params: { p10: [0.5, -0.2], p12: [0.5, 1.2], p01: [-0.2, 0.5], p21: [1.2, 0.5] } },
    { name: t('Pinch'), params: { p10: [0.5, 0.2], p12: [0.5, 0.8], p01: [0.2, 0.5], p21: [0.8, 0.5] } },
    { name: t('Flag'), params: { p10: [0.5, -0.15], p12: [0.5, 0.85] } },
  ],
  compress: [
    { name: t('Band'), params: { strength: 0.9 } },
    { name: t('Spread'), params: { strength: -0.7 } },
    { name: t('Diagonal'), params: { start: 0.2, end: 0.8, strength: 0.8 } },
    { name: t('Vertical'), params: { axis: 'y', strength: 0.8 } },
  ],
  gather: [
    { name: t('Fan'), params: { start: 0.7, end: -0.7 } },
    { name: t('Lean'), params: { start: 0.6, end: 0.6 } },
    { name: t('Open'), params: { start: -0.5, end: 0.5 } },
    { name: t('Vertical'), params: { axis: 'y' } },
  ],
  blob: [
    { name: t('Pebble'), params: { roundness: 1 } },
    { name: t('Soft'), params: { roundness: 0.5 } },
    { name: t('Puffy'), params: { roundness: 1, inset: -20 } },
    { name: t('Slim'), params: { roundness: 1, inset: 15 } },
  ],
  roundcorners: [
    { name: t('Soft'), params: { radius: 12 } },
    { name: t('Pill'), params: { radius: 60 } },
    { name: t('Chamfer'), params: { shape: 'chamfer', radius: 16 } },
    { name: t('Random'), params: { corners: 'random', radius: 30 } },
  ],
  damage: [
    { name: t('Worn'), params: { cracks: 2, chips: 6, specks: 60 } },
    { name: t('Battered'), params: { cracks: 6, through: 2, chips: 16, specks: 150, roughness: 0.8 } },
    { name: t('Chipped'), params: { cracks: 0, chips: 20, chipSize: 0.05, specks: 10 } },
    { name: t('Aging'), params: { growth: fx('clamp(scene.time / 3, 0, 1)', 1), cracks: 5, chips: 10, specks: 120 } },
  ],
  slices: [
    { name: t('Glitch'), params: { count: 14, chance: 0.45, shift: 0.08 } },
    { name: t('Shredded'), params: { count: 40, chance: 0.8, shift: 0.03 } },
    { name: t('Jumpy'), params: { seed: fx('floor(scene.time * 8)', 1) } },
  ],
  blocks: [
    { name: t('Glitch'), params: { count: 14 } },
    { name: t('Datamosh'), params: { count: 40, grid: 8, size: 8, cluster: 0.85, repeat: 0.6, empty: 0.05, shift: 24 } },
    { name: t('Flicker'), params: { count: 18, rate: 10 } },
  ],
  radialcut: [
    { name: t('Pizza'), params: { count: 8, separation: 12 } },
    { name: t('Fan'), params: { count: 16, separation: 4, spin: 15 } },
    { name: t('Bloom'), params: { count: 12, separation: fx('20 + 20 * sin(scene.time * 2)', 20) } },
  ],
  pixelate: [
    { name: t('Pixels'), params: { size: 8 } },
    { name: t('Chunky'), params: { size: 20 } },
    { name: t('Dots'), params: { shape: 'dot', size: 10, gap: 2 } },
    { name: t('LED'), params: { shape: 'dot', size: 6, gap: 2 } },
  ],
  scanlines: [
    { name: t('CRT'), params: { count: 120, width: 0.5 } },
    { name: t('Blinds'), params: { count: 20, width: 3 } },
    { name: t('Gathered'), params: { count: 90, width: 1, focus: 0.8, curve: 'sine', widthVariation: 0.6 } },
    { name: t('Rolling'), params: { count: 60, width: 1.5, focus: 0.5, roll: 80 } },
  ],
  streaks: [
    { name: t('Drag'), params: { count: 8 } },
    { name: t('Smear'), params: { count: 24, height: 2, length: 400, fade: 0.9, direction: 'both' } },
    { name: t('Flicker'), params: { count: 10, rate: 12 } },
  ],
  trim: [
    { name: t('Half'), params: { end: 0.5 } },
    { name: t('Draw on'), params: { end: fx('clamp(scene.time / 2, 0, 1)', 1) } },
    { name: t('Runner'), params: { start: 0, end: 0.25, offset: fx('mod(scene.time * 0.5, 1)') } },
  ],
  fractal: [
    { name: t('Sierpinski'), params: { preset: 'sierpinski' } },
    { name: t('Carpet'), params: { preset: 'carpet' } },
    { name: t('Tree'), params: { preset: 'tree', depth: 7 } },
    { name: t('Spiral'), params: { preset: 'spiral', depth: 10 } },
  ],
  spirograph: [
    { name: t('Classic'), params: {} },
    { name: t('Flower'), params: { ring: 90, wheel: 30, pen: 1 } },
    { name: t('Outer'), params: { mode: 'epi', ring: 60, wheel: 20, pen: 0.8 } },
    { name: t('Turning'), params: { phase: fx('scene.time * 60') } },
  ],
  stringart: [
    { name: t('Rose'), params: { points: 120, skip: 37 } },
    { name: t('Star'), params: { points: 60, skip: 23 } },
    { name: t('Dense'), params: { points: 200, skip: 73 } },
    { name: t('Turning'), params: { phase: fx('scene.time * 20') } },
  ],
  spiderweb: [
    { name: t('Orb'), params: {} },
    { name: t('Neat'), params: { irregularity: 0, sag: 0.15 } },
    { name: t('Old'), params: { irregularity: 0.9, sag: 0.2, turns: 8 } },
    { name: t('Off centre'), params: { center: [0.35, 0.3], spokes: 24 } },
    { name: t('Tangle'), params: { web: 'tangle', irregularity: 0.6 } },
  ],
  wavelines: [
    { name: t('Ridges'), params: { spacing: 10, amplitude: 40, invert: true } },
    { name: t('Calm'), params: { amplitude: 8, wavelength: 300, invert: true } },
    { name: t('Dense'), params: { spacing: 5, width: 0.8, invert: true } },
    { name: t('Flowing'), params: { time: fx('scene.time'), speed: 1, invert: true } },
  ],
  weave: [
    { name: t('Tight'), params: { gap: 4 } },
    { name: t('Basket'), params: { gap: 12 } },
    { name: t('Loose'), params: { gap: 28 } },
    { name: t('Lace'), params: { gap: 48, samples: 16 } },
    { name: t('Breathing'), params: { gap: fx('16 + 12 * sin(scene.time * 3)', 16) } },
  ],
  metaball: [
    { name: t('Goo'), params: { reach: 15 } },
    { name: t('Melted'), params: { reach: 40 } },
    { name: t('Thin'), params: { reach: 10, grow: -10 } },
    { name: t('Fat'), params: { reach: 25, grow: 20 } },
  ],
  mirror: [
    { name: t('Side by side'), params: { axis: 'horizontal' } },
    { name: t('Above and below'), params: { axis: 'vertical' } },
    { name: t('Overlap'), params: { position: 0.5 } },
  ],
  color: [
    { name: t('Hue shift'), params: { mode: 'shift', hue: 60 } },
    { name: t('Random'), params: { mode: 'random', variation: 0.6 } },
    { name: t('Palette'), params: { mode: 'palette' } },
    { name: t('Gradient'), params: { mode: 'gradient' } },
    { name: t('Cycle'), params: { mode: 'shift', hue: fx('scene.time * 90') } },
  ],
  gradient: [
    { name: t('Mint'), params: {} },
    { name: t('Sunset'), params: { from: '#ff6b5e', to: '#ffc857', angle: 0 } },
    { name: t('Ocean'), params: { from: '#09fdd1', to: '#1b1464', angle: 45 } },
    { name: t('Radial'), params: { kind: 'radial', from: '#ffffff', to: '#5c3cff' } },
    { name: t('Neon'), params: { via: true, viaColor: '#ff2bd6' } },
  ],
  tint: [
    { name: t('Wash'), params: { color: '#ffffff', amount: 0.4 } },
    { name: t('Warm'), params: { color: '#ff8a3d', amount: 0.35 } },
    { name: t('Cool'), params: { color: '#4d8dff', amount: 0.35 } },
    { name: t('Night'), params: { color: '#1b1464', amount: 0.5 } },
  ],
  tone: [
    { name: t('Posterize'), params: { mode: 'posterize', levels: 4 } },
    { name: t('Duotone'), params: { mode: 'duotone' } },
    { name: t('Invert'), params: { mode: 'invert' } },
    { name: t('Riso'), params: { mode: 'duotone', dark: '#0078bf', light: '#ff48b0' } },
  ],
  vectorgrain: [
    { name: t('Stipple'), params: { source: 'replace', density: 3000, falloff: 40, interior: 0.5 } },
    { name: t('Soft edge'), params: { source: 'replace', falloff: 220 } },
    { name: t('Dusty'), params: { source: 'replace', density: 4000, shape: 'speck', interior: 0.15, size: 2 } },
    { name: t('Grit'), params: { source: 'replace', density: 4000, shape: 'square', interior: 0.6, size: 1.5 } },
    { name: t('Halo'), params: { edge: 'outside', falloff: 60, size: 2 } },
  ],
  blur: [
    { name: t('Soft'), params: { amount: 4 } },
    { name: t('Dreamy'), params: { amount: 12 } },
    { name: t('Motion'), params: { amount: 10, direction: 'horizontal' } },
    { name: t('Streak'), tip: t('A motion blur along a slanted line'), params: { amount: 14, direction: 'angle', along: 30 } },
    { name: t('Tilt-shift'), params: { amount: 14, area: 'band', invert: true, radius: 0.25, falloff: 1 } },
    // Graded by points: sharp at the top, more and more blurred towards the bottom.
    { name: t('Depth'), params: { area: 'points', points: [[0.5, 0, 0], [0.5, 1, 24]] } },
    { name: t('Focus'), params: { amount: 16, area: 'radial', invert: true, radius: 0.6, falloff: 1 } },
  ],
  feather: [
    { name: t('Soft'), params: { softness: 0.2 } },
    { name: t('Misty'), params: { softness: 0.5 } },
    { name: t('Round copies'), params: { mode: 'radial', softness: 0.3 } },
  ],
  expand: [
    { name: t('Grow'), params: { amount: 12 } },
    { name: t('Fat'), params: { amount: 40 } },
    { name: t('Thin'), params: { amount: -8 } },
    { name: t('Breathing'), params: { amount: fx('10 * sin(scene.time * 3)', 0) } },
  ],
  ink: [
    { name: t('Risograph'), tip: t('Uneven ink with fine gaps and faint roller bands'), params: { mottle: 0.35, scale: 140, dry: 0.35, grain: 1.2, edge: 0.1, width: 6, streaks: 0.15, angle: 0 } },
    { name: t('Screen print'), tip: t('Almost flat, a few gaps'), params: { mottle: 0.15, scale: 220, dry: 0.15, grain: 1, edge: 0.05, width: 4, streaks: 0, angle: 0 } },
    { name: t('Watercolour'), tip: t('Pale inside, the pigment gathered along the edge'), params: { mottle: 0.6, scale: 160, dry: 0.05, grain: 2, edge: 0.7, width: 14, streaks: 0, angle: 0 } },
    { name: t('Dry brush'), tip: t('Streaks and scratches along the stroke'), params: { mottle: 0.3, scale: 80, dry: 0.7, grain: 2.5, edge: 0.1, width: 6, streaks: 0.6, angle: 0 } },
    { name: t('Stamp'), tip: t('A rubber stamp pressed unevenly'), params: { mottle: 0.25, scale: 60, dry: 0.5, grain: 1.5, edge: 0.2, width: 4, streaks: 0, angle: 0 } },
    { name: t('Roller'), tip: t('Bands where the roller ran out of ink'), params: { mottle: 0.3, scale: 300, dry: 0.25, grain: 1.5, edge: 0, width: 4, streaks: 0.8, angle: 90 } },
    { name: t('Worn'), tip: t('Old print, much of the ink gone'), params: { mottle: 0.5, scale: 90, dry: 0.55, grain: 3, edge: 0.15, width: 6, streaks: 0.2, angle: 0 } },
  ],
  scrape: [
    { name: t('Pull right'), params: { amount: 90 } },
    { name: t('Open out'), params: { angle: 90, amount: 60, both: true } },
    { name: t('Moving seam'), params: { angle: -45, amount: 70, offset: fx('45 * sin(scene.time * 2)') } },
  ],
  neon: [
    { name: t('Glass ball'), params: {} },
    { name: t('Colors passing'), tip: t('Whole areas change colour, fast'), params: { speed: 0.5 } },
    { name: t('Nested threads'), tip: t('Lines inside lines, for smooth gradients'), params: { repeat: 6, width: 3 } },
    { name: t('Embers'), params: { colors: ['#0c0503', '#3a0d08', '#d8401f', '#ffb347'], rimColor: '#ffb08a' } },
    { name: t('Own colors'), tip: t('The colours of the drawing itself'), params: { coloring: 'drawing', body: 0.7 } },
    { name: t('Flat'), tip: t('Without the lens: for letters and wide drawings'), params: { lens: 0, rim: 5 } },
  ],
  edges: [
    { name: t('Threads'), tip: t('Thin lines in the colours of the change'), params: { width: 1.5, strength: 3 } },
    { name: t('Neon tubes'), params: { width: 8, strength: 3, threshold: 0.05 } },
    { name: t('Pencil'), tip: t('Dark lines alone'), params: { width: 2, strength: 2.5, colors: 'one', color: '#1c1c22' } },
    { name: t('Drawn over'), tip: t('White lines over the drawing'), params: { width: 2, strength: 2, colors: 'one', color: '#ffffff', keep: 1 } },
  ],
  pixelsorting: [
    { name: t('Light bands'), params: { low: 0.45, length: 24 } },
    { name: t('Vertical streaks'), params: { direction: 90, length: 32, stride: 3 } },
    { name: t('Colour sweep'), params: { channel: 'red', direction: -45, length: 24, stride: 2, offset: fx('scene.time * 30') } },
  ],
  glass: [
    { name: t('Reeded'), tip: t('Tilted ribs, blurred along, with colour fringes'), params: { profile: 'lens', width: 46, angle: 15, refraction: 1, frost: 12, dispersion: 0.25 } },
    { name: t('Fine'), params: { profile: 'lens', width: 14, angle: 0, refraction: 0.8, frost: 4, dispersion: 0.1 } },
    { name: t('Wide'), params: { profile: 'lens', width: 120, angle: 0, refraction: 0.6, frost: 0, dispersion: 0.15 } },
    { name: t('Subtle'), params: { profile: 'lens', width: 40, angle: 0, refraction: 0.3, frost: 2, dispersion: 0.05 } },
    { name: t('Prism'), tip: t('Each rib bends the same all across, with strong colour'), params: { profile: 'wedge', width: 60, angle: 0, refraction: 0.5, frost: 0, dispersion: 0.4 } },
    { name: t('Drift'), tip: t('The glass slides across'), params: { profile: 'lens', width: 46, angle: 15, refraction: 1, frost: 8, offset: fx('scene.time * 20', 0) } },
    { name: t('Focus pull'), tip: t('Sharp and blurred in turns'), params: { profile: 'lens', width: 46, angle: 15, refraction: 1, dispersion: 0.25, frost: fx('12 + 12 * sin(scene.time * 1.5)', 12) } },
    { name: t('Stacked'), tip: t('Slivers of the drawing side by side, each with rounded ends'), params: { profile: 'wedge', width: 75, angle: 0, refraction: -2, bulge: 0.35, dispersion: 0, frost: 0 } },
    { name: t('Barrel'), tip: t('Each rib magnifies its middle along its length'), params: { profile: 'lens', width: 90, angle: 0, refraction: 0.8, bulge: 0.6, dispersion: 0.15, frost: 2 } },
    { name: t('Tapered'), tip: t('Widest ribs at the centre, narrower outwards'), params: { profile: 'lens', width: 80, angle: 0, refraction: 1, taper: 0.15, dispersion: 0.2, frost: 4 } },
    { name: t('Bloom'), tip: t('Ribs flowing out of the centre'), params: { profile: 'lens', width: 80, angle: 0, refraction: 1, taper: 0.15, bulge: 0.25, dispersion: 0.2, frost: 4, offset: fx('scene.time * 30', 0) } },
    { name: t('Glass blocks'), tip: t('Square lenses, each magnifying its middle'), params: { layout: 'blocks', profile: 'lens', width: 90, angle: 0, refraction: 0.6, bulge: 0.35, dispersion: 0.2, frost: 1 } },
    { name: t('Tiles'), tip: t('Small flat blocks with colour fringes'), params: { layout: 'blocks', profile: 'wedge', width: 36, angle: 0, refraction: 0.4, dispersion: 0.35 } },
    { name: t('Concentric'), tip: t('Rings around the centre, a lens in the middle'), params: { layout: 'rings', profile: 'lens', width: 40, refraction: 1, dispersion: 0.2, frost: 3 } },
    { name: t('Ripple'), tip: t('Rings flowing out of the centre'), params: { layout: 'rings', profile: 'lens', width: 50, refraction: 0.8, taper: 0.08, dispersion: 0.2, frost: 2, offset: fx('scene.time * 30', 0) } },
    { name: t('Sunburst'), tip: t('Ribs out of the centre, like rays'), params: { layout: 'spokes', profile: 'lens', spokes: 24, angle: 0, refraction: 1, dispersion: 0.2, frost: 3 } },
    { name: t('Pinwheel'), tip: t('Rays that turn'), params: { layout: 'spokes', profile: 'wedge', spokes: 12, refraction: 0.6, dispersion: 0.3, frost: 0, angle: fx('scene.time * 20', 0) } },
    { name: t('Petals'), tip: t('Few wide rays, each magnifying outwards'), params: { layout: 'spokes', profile: 'lens', spokes: 8, angle: 0, refraction: 0.8, bulge: 0.4, dispersion: 0.15, frost: 2 } },
    { name: t('Spin'), tip: t('Rings, each turning what is behind it'), params: { layout: 'rings', profile: 'wedge', width: 36, refraction: -1, shift: 60, dispersion: 0.1, frost: 0 } },
  ],
  displace: [
    { name: t('Heat'), params: { amount: 6, scale: 20 } },
    { name: t('Water'), params: { amount: 20, scale: 80 } },
    { name: t('Rough'), params: { amount: 40, scale: 10, detail: 4 } },
    { name: t('Shimmer'), params: { amount: 8, scale: 30, seed: fx('floor(scene.time * 12)', 1) } },
    { name: t('Melt'), params: { scale: 30, area: 'points', points: [[0.5, 0, 0], [0.5, 1, 30]] } },
  ],
  bevel: [
    { name: t('Button'), params: {} },
    { name: t('Deep'), params: { depth: 12, height: 6 } },
    { name: t('Glossy'), params: { shine: 1.5, shininess: 60 } },
    { name: t('Soft'), params: { depth: 20, height: 2, strength: 0.5 } },
  ],
  thicken: [
    { name: t('Bold'), params: { amount: 6 } },
    { name: t('Thin'), params: { amount: -3 } },
    { name: t('Outline'), params: { mode: 'outline', amount: 4 } },
    { name: t('Sticker'), params: { mode: 'outline', amount: 12, color: '#ffffff' } },
  ],
  particles: [...PARTICLE_PRESETS] as EffectPreset[],
};

/**
 * Effects whose look lives in fine detail (dots, lines, grain): their thumbnails show a close-up of the middle
 * of the drawing, this fraction of its size, instead of the whole of it.
 */
/** Effects only svertikGL paints (or paints in full: Glass's rings, Fold's light): their thumbnails are drawn by it when the canvas uses it (PresetStrip). */
export const GPU_PRESETS = new Set(['pixelsorting', 'edges', 'neon', 'texture', 'imagefill', 'relief', 'glass', 'fold', 'marble']);

export const PRESET_ZOOM: Record<string, number> = {
  halftone: 0.35, dithering: 0.35, crosshatch: 0.4, pixelate: 0.5, scanlines: 0.4, wavelines: 0.5, grain: 0.4,
};

/** What a preset keeps from the effect as it is (unless it sets it): its place on the drawing and its links. */
const KEPT_POINTS = new Set(['center', 'impact', 'pivot', 'start', 'end', 'target', 'focus']);
const kept = (name: string, spec: ParamSpec) =>
  name === 'time' || (spec.type === 'point' && KEPT_POINTS.has(name)) || spec.type === 'node' || spec.type === 'nodes' || spec.type === 'seed';

/** The effect's values with the preset applied: the preset's, the kept ones as they are, the rest at their default. */
/** A plain copy (values may come from the editor's reactive state, which structuredClone refuses). */
const copy = (value: unknown) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

export function presetValues(schema: Record<string, ParamSpec>, current: Record<string, unknown>, preset: EffectPreset, keep = kept): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, spec] of Object.entries(schema)) {
    if (name in preset.params) out[name] = copy(preset.params[name]);
    else if (keep(name, spec) && name in current) out[name] = copy(current[name]);
    else out[name] = copy((spec as { default?: unknown }).default);
  }
  return out;
}

/** Whether the effect is exactly as the preset leaves it (what it keeps aside), and so is what it holds. */
export function matchesPreset(schema: Record<string, ParamSpec>, current: Record<string, unknown>, preset: EffectPreset, keep = kept, children?: readonly { type: string; params?: Record<string, unknown> }[]): boolean {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (preset.children && !same((children ?? []).map((c) => [c.type, c.params ?? {}]), preset.children.map((c) => [c.type, c.params]))) return false;
  return Object.entries(schema).every(([name, spec]) => {
    const value = name in current ? current[name] : (spec as { default?: unknown }).default;
    if (name in preset.params) return same(value, preset.params[name]);
    return keep(name, spec) || same(value, (spec as { default?: unknown }).default);
  });
}

/**
 * Presets of the generator primitives (Draw › Random wave, Random bars): they change the signal and keep the
 * object's size, style, seed and clock.
 */
export const SHAPE_PRESETS: Record<string, EffectPreset[]> = {
  randomwave: [
    { name: t('Noise'), params: { waveform: 'random', cycles: 3 } },
    { name: t('Sine'), params: { waveform: 'sine', cycles: 3 } },
    { name: t('Square'), params: { waveform: 'square', cycles: 4 } },
    { name: t('Triangle'), params: { waveform: 'triangle', cycles: 5 } },
    { name: t('Saw'), params: { waveform: 'sawtooth', cycles: 6 } },
    { name: t('Calm'), params: { waveform: 'sine', cycles: 1, amplitude: 0.25, speed: 0.2 } },
    { name: t('Racing'), params: { waveform: 'sine', cycles: 10, speed: 3 } },
    { name: t('Jagged'), params: { waveform: 'random', cycles: 14, amplitude: 0.8, points: 240 } },
  ],
  randombars: [
    { name: t('Equalizer'), params: { bars: 48, gap: 0.3 } },
    { name: t('Barcode'), params: { bars: 160, gap: 0, amplitude: 1 } },
    { name: t('Skyline'), params: { bars: 40, gap: 0.1, direction: 'top' } },
    { name: t('Fine'), params: { bars: 200, gap: 0.4, amplitude: 0.6 } },
    { name: t('Reflection'), params: { bars: 64, direction: 'bottom' } },
  ],
};
/** What a generator preset keeps: size, style, seed and clock. */
export const keptByShapes = (name: string, spec: ParamSpec) =>
  ['width', 'height', 'time', 'fps'].includes(name) || spec.type === 'seed' || (spec as { group?: string }).group === 'Style';
