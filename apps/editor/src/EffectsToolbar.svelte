<script lang="ts">
  import { t } from '@svertik/ui';
  import { autonomousGenerators } from '@svertik/engine';
  import { modifierTypes, registry, type Editor } from './editor.svelte';
  import GroupMenu from './GroupMenu.svelte';
  import { categoryOf } from './command';
  import UtilsMenu from './UtilsMenu.svelte';

  let { editor }: { editor: Editor } = $props();
  // Each effect under its menu (menuOf: what it is for). Rigid Body right after Physics: the two go together.
  const of = (menu: string) => modifierTypes.filter((type) => { const d = registry.get(type); return !!d && categoryOf(d) === menu; });
  const motion = of('Motion').filter((type) => type !== 'rigidbody');
  motion.splice(motion.indexOf('physics') + 1, 0, ...(registry.get('rigidbody') ? ['rigidbody'] : []));
  // Deform from the most common to the most specific; any effect not listed goes at the end.
  const deformOrder = [
    'transform', 'expand', 'boolean', 'roundcorners', 'trim', 'mosaic', 'rotate3d', 'perspective', 'twist', 'bend', 'wave',
    'noise', 'roughen', 'spherize', 'taper', 'shear', 'envelope', 'ripple', 'blob', 'spikes', 'melt', 'metaball',
    'crack', 'partition', 'voronoi', 'radialcut', 'damage', 'gather', 'compress', 'cylinder', 'pathwrap', 'morph', 'bones',
  ];
  const rank = (type: string) => { const i = deformOrder.indexOf(type); return i < 0 ? deformOrder.length : i; };
  const deform = of('Deform').sort((a, b) => rank(a) - rank(b));
  const groups = [
    { label: 'Deform', icon: 'spherize', types: deform },
    { label: 'Repeat', icon: 'clone', types: of('Repeat') },
    { label: 'Draw', icon: 'halftone', types: [...of('Draw'), ...autonomousGenerators.map((source) => source.type)] },
    { label: 'Effect', icon: 'step', types: of('Effect') },
    { label: 'Motion', icon: 'gravity', types: motion },
    { label: 'Style', icon: 'color', types: of('Style') },
    { label: 'Glitch', icon: 'glitch', types: of('Glitch') },
    { label: 'Filters', icon: 'shadow', types: of('Filters') },
  ] as const;
  // Effects still being tried (slow or odd at times): only with svertik → View → Experimental effects.
  const experimental = of('Experimental');
  // What only the GPU paints (svertikGL): only with svertik → View → GL effects.
  const gl = of('GL');
</script>

<nav class="effects" aria-label={t('Effects')}>
  <!-- All effect menus, including Utils, can be hidden from View; the command line has every effect. -->
  {#if editor.showEffectMenus}
    {#each groups as group (group.label)}
      <GroupMenu {editor} label={group.label} icon={group.icon} types={[...group.types]} adjustments={group.label === 'Filters'} />
    {/each}
    <UtilsMenu {editor} />
    {#if editor.showGL}<GroupMenu {editor} label="GL" icon="relief" types={gl} />{/if}
    {#if editor.showExperimental}<GroupMenu {editor} label="Experimental" icon="experimental" types={experimental} />{/if}
  {/if}
</nav>

<style>
  .effects { display: flex; flex: 1 1 auto; flex-wrap: wrap; align-items: center; gap: var(--sv-space-4) var(--sv-space-8); min-width: 0; overflow: visible; white-space: nowrap; }
  .effects :global(.sv-group-trigger) { flex: none; }
</style>
