<script lang="ts">
  import { t } from '@svertik/ui';
  import { autonomousGenerators } from '@svertik/engine';
  import { modifierTypes, registry, type Editor } from './editor.svelte';
  import GroupMenu from './GroupMenu.svelte';
  import { categoryOf } from './command';
  import UtilsMenu from './UtilsMenu.svelte';

  let { editor }: { editor: Editor } = $props();
  // Each effect under its menu (menuOf: what it is for), from the most common to the most specific and what goes
  // together side by side; any effect not listed goes at the end of its menu.
  const ORDER = [
    // Deform
    'transform', 'rotate3d', 'expand', 'inline', 'roundcorners', 'simplify', 'metaball', 'twist', 'bend', 'wave', 'ripple', 'noise', 'roughen',
    'spherize', 'gather', 'compress', 'taper', 'shear', 'perspective', 'envelope', 'cylinder', 'fold', 'tunnel', 'blob', 'spikes', 'melt',
    'pathwrap', 'morph', 'keepbounds',
    // Cut
    'boolean', 'trim', 'mosaic', 'partition', 'voronoi', 'crack', 'radialcut', 'damage', 'separate', 'layers', 'ribs',
    // Repeat
    'clone', 'mirror', 'objectfill', 'particles', 'dust', 'echo', 'fractal',
    // Draw
    'contour', 'halftone', 'wavelines', 'crosshatch', 'dithering', 'pixelate', 'widthprofile', 'ends', 'connect', 'network', 'weave', 'stringart', 'spiderweb', 'trace',
    // Effect
    'each', 'shapevalues', 'step', 'stagger', 'range', 'field', 'oscillate', 'wiggle', 'pulse', 'shake', 'event', 'sound', 'keep', 'sort', 'intersection', 'overlap', 'life', 'randomseed', 'rigidpieces',
    // Motion
    'gravity', 'physics', 'rigidbody', 'softbody', 'pin', 'wind', 'explosion', 'release', 'swarm', 'arrange', 'hop', 'followpath', 'lookat',
    // Style
    'color', 'gradient', 'imagefill', 'paint', 'tint', 'opacity', 'mask', 'feather', 'castshadow',
    // GL
    'texture', 'relief', 'marble', 'sand', 'cloth', 'flow', 'pixelsorting', 'edges', 'neon', 'feedback',
    // 3D
    'extrude', 'revolve', 'inflate', 'polyhedron', 'bevel', 'chisel', 'clone3d', 'material',
    // Glitch
    'slices', 'blocks', 'scanlines', 'streaks', 'rgbsplit',
    // Filters
    'blur', 'shadow', 'innershadow', 'glow', 'halo', 'emboss', 'grain', 'ink', 'tone', 'thicken', 'glass', 'displace', 'scrape',
    // Experimental
    'rope', 'bones', 'reaction', 'spirograph',
  ];
  const rank = (type: string) => { const i = ORDER.indexOf(type); return i < 0 ? ORDER.length : i; };
  // (Mesh is put in by the object that carries one, never by hand.)
  const of = (menu: string) => modifierTypes.filter((type) => type !== 'mesh').filter((type) => { const d = registry.get(type); return !!d && categoryOf(d) === menu; }).sort((a, b) => rank(a) - rank(b));
  const groups = [
    { label: 'Deform', icon: 'spherize', types: of('Deform') },
    { label: 'Cut', icon: 'partition', types: of('Cut') },
    { label: 'Repeat', icon: 'clone', types: of('Repeat') },
    { label: 'Draw', icon: 'halftone', types: [...of('Draw'), ...autonomousGenerators.map((source) => source.type)] },
    { label: 'Effect', icon: 'step', types: of('Effect') },
    { label: 'Motion', icon: 'gravity', types: of('Motion') },
    { label: 'Style', icon: 'color', types: of('Style') },
    { label: 'Glitch', icon: 'glitch', types: of('Glitch') },
    { label: 'Filters', icon: 'shadow', types: of('Filters') },
  ] as const;
  // Effects still being tried (slow or odd at times): only with svertik → View → Experimental effects.
  const experimental = of('Experimental');
  // What only the GPU paints (svertikGL): only with svertik → View → GL effects.
  const gl = of('GL');
  // Solids (Extrude, Revolve): only with svertik → View → 3D effects.
  const solids = of('3D');
</script>

<nav class="effects" aria-label={t('Effects')}>
  <!-- All effect menus, including Utils, can be hidden from View; the command line has every effect. -->
  {#if editor.showEffectMenus}
    {#each groups as group (group.label)}
      <!-- (Shape only while there is an Each, Field, Range or Stagger selected to hold it.) -->
      <GroupMenu {editor} label={group.label} icon={group.icon} types={group.label === 'Effect' && editor.takesShape ? ['shapevalues', ...group.types] : [...group.types]} />
    {/each}
    <UtilsMenu {editor} />
    {#if editor.showGL}<GroupMenu {editor} label="GL" icon="relief" types={gl} />{/if}
    {#if editor.show3D}<GroupMenu {editor} label="3D" icon="solid-cube" types={solids} compact />{/if}
    {#if editor.showExperimental}<GroupMenu {editor} label="Experimental" icon="experimental" types={experimental} compact />{/if}
  {/if}
</nav>

<style>
  /* Close together: every menu, GL and Experimental too, beside the document's name in a 1440 px window. */
  .effects { display: flex; flex: 1 1 auto; flex-wrap: wrap; align-items: center; gap: var(--sv-space-4) var(--sv-space-2); min-width: 0; overflow: visible; white-space: nowrap; }
  .effects :global(.sv-group-trigger) { flex: none; }
</style>
