<script lang="ts">
  import { t } from '@svertik/ui';
  import { IconButton, type IconName } from '@svertik/ui';
  import type { Editor } from './editor.svelte';

  let { editor }: { editor: Editor } = $props();
  // The Platonic ones are one shape with its Solid; the rest, a shape each.
  const PLATONIC = ['tetrahedron', 'octahedron', 'dodecahedron', 'icosahedron'];
  const addSolid = (id: string) => (PLATONIC.includes(id) ? editor.addShape('platonic', { solid: id }) : editor.addShape(id === 'cylinder' ? 'cylinder3d' : id));
  // The 3D primitives, as their names go (in English, as shapes'): each a shape made solid by its effect.
  const SOLIDS: [string, string][] = [
    ['sphere', 'Sphere'], ['cube', 'Cube'], ['cylinder', 'Cylinder'], ['cone', 'Cone'], ['torus', 'Torus'], ['prism', 'Prism'], ['pyramid', 'Pyramid'],
    ['tetrahedron', 'Tetrahedron'], ['octahedron', 'Octahedron'], ['dodecahedron', 'Dodecahedron'], ['icosahedron', 'Icosahedron'],
  ];
</script>

<div class="solids" role="toolbar" aria-label={t('3D primitives')} aria-orientation="vertical">
  {#each SOLIDS as [id, label] (id)}
    <IconButton icon={`solid-${id}` as IconName} label={t('{tool} — adds it in the center: a shape made solid by its effect, all editable', { tool: label })} disabled={!editor.scene} onclick={() => addSolid(id)} />
  {/each}
</div>

<style>
  /* Beside the tools, the same size as them. */
  .solids { display: flex; flex-direction: column; align-items: center; gap: var(--sv-space-2); }
  .solids :global(.sv-icon-button) { width: 32px; height: 32px; }
</style>
