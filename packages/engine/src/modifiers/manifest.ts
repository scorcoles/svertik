// The effects, one by one, so that a player can load only the ones a scene uses.
//
// Each entry is a dynamic import: the bundler makes a chunk per effect module, and the minimal player
// ("@svertik/engine/player") only downloads the ones that the scene's JSON mentions. The editor and the
// CLI, which need all of them, keep using the barrel (`./index`).
//
// The name of the effect is the key here; it must match the `type` of the modifier it loads
// (there is a test that checks it).

import type { ModifierDef } from '../modifier';

/** Loads the definition of an effect (a module can hold more than one). */
export type EffectLoader = () => Promise<ModifierDef<any>[]>;

/** One effect of a module. */
const one =
  (load: () => Promise<Record<string, unknown>>, key: string): EffectLoader =>
  async () => [(await load())[key] as ModifierDef<any>];

/** Every effect, by name: what the scene's JSON asks for. */
export const effectLoaders: Record<string, EffectLoader> = {
  // Deform
  bend: one(() => import('./bend'), 'bend'),
  bones: one(() => import('./bones'), 'bones'),
  cylinder: one(() => import('./cylinder'), 'cylinder'),
  envelope: one(() => import('./envelope'), 'envelope'),
  keepbounds: one(() => import('./keepbounds'), 'keepbounds'),
  fold: one(() => import('./fold'), 'fold'),
  texture: one(() => import('./texture'), 'texture'),
  relief: one(() => import('./relief'), 'relief'),
  followpath: one(() => import('./followpath'), 'followpath'),
  lookat: one(() => import('./lookat'), 'lookat'),
  swarm: one(() => import('./swarm'), 'swarm'),
  melt: one(() => import('./melt'), 'melt'),
  noise: one(() => import('./noise'), 'noise'),
  pathwrap: one(() => import('./pathwrap'), 'pathwrap'),
  perspective: one(() => import('./perspective'), 'perspective'),
  ripple: one(() => import('./ripple'), 'ripple'),
  rotate3d: one(() => import('./rotate3d'), 'rotate3d'),
  roughen: one(() => import('./roughen'), 'roughenModifier'),
  roundcorners: one(() => import('./roundcorners'), 'roundcorners'),
  blob: one(() => import('./blob'), 'blob'),
  shear: one(() => import('./shear'), 'shear'),
  spherize: one(() => import('./spherize'), 'spherize'),
  rigidpieces: one(() => import('./rigidpieces'), 'rigidpieces'),
  spikes: one(() => import('./spikes'), 'spikes'),
  taper: one(() => import('./taper'), 'taper'),
  gather: one(() => import('./gather'), 'gather'),
  compress: one(() => import('./compress'), 'compress'),
  rope: one(() => import('./rope'), 'rope'),
  ends: one(() => import('./ends'), 'ends'),
  transform: one(() => import('./transform'), 'transform'),
  twist: one(() => import('./twist'), 'twist'),
  wave: one(() => import('./wave'), 'wave'),
  // Generate
  boolean: one(() => import('./boolean'), 'boolean'),
  clone: one(() => import('./clone'), 'clone'),
  connect: one(() => import('./connect'), 'connect'),
  crack: one(() => import('./crack'), 'crack'),
  radialcut: one(() => import('./radialcut'), 'radialcut'),
  partition: one(() => import('./partition'), 'partition'),
  event: one(() => import('./event'), 'event'),
  sound: one(() => import('./sound'), 'sound'),
  damage: one(() => import('./damage'), 'damage'),
  explosion: one(() => import('./explosion'), 'explosion'),
  fractal: one(() => import('./fractal'), 'fractal'),
  halftone: one(() => import('./halftone'), 'halftone'),
  vectorgrain: one(() => import('./vectorgrain'), 'vectorGrain'),
  crosshatch: one(() => import('./crosshatch'), 'crosshatch'),
  dithering: one(() => import('./dithering'), 'dithering'),
  contour: one(() => import('./contour'), 'contour'),
  metaball: one(() => import('./metaball'), 'metaball'),
  expand: one(() => import('./expand'), 'expand'),
  inline: one(() => import('./inline'), 'inline'),
  hop: one(() => import('./hop'), 'hop'),
  mirror: one(() => import('./mirror'), 'mirror'),
  morph: one(() => import('./morph'), 'morph'),
  arrange: one(() => import('./arrange'), 'arrange'),
  mosaic: one(() => import('./mosaic'), 'mosaic'),
  voronoi: one(() => import('./voronoi'), 'voronoi'),
  wavelines: one(() => import('./wavelines'), 'wavelines'),
  particles: one(() => import('./particles'), 'particles'),
  pixelate: one(() => import('./pixelate'), 'pixelate'),
  trace: one(() => import('./trace'), 'trace'),
  echo: one(() => import('./echo'), 'echo'),
  trim: one(() => import('./trim'), 'trim'),
  flowfield: one(() => import('./flowfield'), 'flowfield'),
  network: one(() => import('./network'), 'network'),
  spirograph: one(() => import('./spirograph'), 'spirograph'),
  stringart: one(() => import('./stringart'), 'stringart'),
  weave: one(() => import('./weave'), 'weave'),
  // Effect (per element)
  gravity: one(() => import('./gravity'), 'gravity'),
  softbody: one(() => import('./softbody'), 'softbody'),
  cloth: one(() => import('./cloth'), 'cloth'),
  pin: one(() => import('./pin'), 'pin'),
  wind: one(() => import('./wind'), 'wind'),
  physics: one(() => import('./physics'), 'physics'),
  rigidbody: one(() => import('./rigidbody'), 'rigidbody'),
  field: one(() => import('./field'), 'field'),
  life: one(() => import('./life'), 'life'),
  range: one(() => import('./range'), 'range'),
  stagger: one(() => import('./stagger'), 'stagger'),
  pulse: one(() => import('./pulse'), 'pulse'),
  shake: one(() => import('./shake'), 'shake'),
  oscillate: one(() => import('./oscillate'), 'oscillate'),
  wiggle: one(() => import('./wiggle'), 'wiggle'),
  step: one(() => import('./step'), 'step'),
  each: one(() => import('./each'), 'each'),
  shapevalues: one(() => import('./each'), 'shapevalues'),
  keep: one(() => import('./elements'), 'keep'),
  sort: one(() => import('./elements'), 'sort'),
  // Style
  color: one(() => import('./color'), 'color'),
  gradient: one(() => import('./gradient'), 'gradient'),
  imagefill: one(() => import('./imagefill'), 'imagefill'),
  feather: one(() => import('./feather'), 'feather'),
  mask: one(() => import('./mask'), 'mask'),
  opacity: one(() => import('./opacity'), 'opacity'),
  paint: one(() => import('./paint'), 'paint'),
  tint: one(() => import('./tint'), 'tint'),
  // Filters
  bevel: one(() => import('./filters'), 'bevel'),
  reaction: one(() => import('./filters'), 'reaction'),
  blur: one(() => import('./filters'), 'blur'),
  displace: one(() => import('./filters'), 'displace'),
  glass: one(() => import('./filters'), 'glass'),
  glow: one(() => import('./filters'), 'glow'),
  halo: one(() => import('./filters'), 'halo'),
  grain: one(() => import('./filters'), 'grain'),
  ink: one(() => import('./filters'), 'ink'),
  innershadow: one(() => import('./filters'), 'innershadow'),
  shadow: one(() => import('./filters'), 'shadow'),
  thicken: one(() => import('./filters'), 'thicken'),
  tone: one(() => import('./filters'), 'tone'),
  // Image adjustments
  brightness: one(() => import('./adjust'), 'brightness'),
  contrast: one(() => import('./adjust'), 'contrast'),
  levels: one(() => import('./adjust'), 'levels'),
  shadows: one(() => import('./adjust'), 'shadows'),
  highlights: one(() => import('./adjust'), 'highlights'),
  gamma: one(() => import('./adjust'), 'gamma'),
  fade: one(() => import('./adjust'), 'fade'),
  saturation: one(() => import('./adjust'), 'saturation'),
  vibrance: one(() => import('./adjust'), 'vibrance'),
  hue: one(() => import('./adjust'), 'hue'),
  temperature: one(() => import('./adjust'), 'temperature'),
  tintbalance: one(() => import('./adjust'), 'tintbalance'),
  sepia: one(() => import('./adjust'), 'sepia'),
  colorize: one(() => import('./adjust'), 'colorize'),
  invert: one(() => import('./adjust'), 'invertColors'),
  posterize: one(() => import('./adjust'), 'posterize'),
  threshold: one(() => import('./adjust'), 'threshold'),
  // Glitch
  blocks: one(() => import('./glitch'), 'blocks'),
  corrupt: one(() => import('./corrupt'), 'corrupt'),
  rgbsplit: one(() => import('./glitch'), 'rgbsplit'),
  scanlines: one(() => import('./glitch'), 'scanlines'),
  slices: one(() => import('./glitch'), 'slices'),
  streaks: one(() => import('./glitch'), 'streaks'),
};

/** The name of every effect that exists: what a scene's JSON can ask for. */
export const effectTypes: string[] = Object.keys(effectLoaders);
