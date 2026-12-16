<script lang="ts">
  import { richText, type Span } from './rich-text';
  let { text, labels = [] }: { text: string; labels?: readonly string[] } = $props();
  const blocks = $derived(richText(text, labels));
</script>

{#snippet line(spans: Span[])}{#each spans as span, i (i)}{#if span.kind === 'param'}<strong>{span.text}</strong>{:else if span.kind === 'code'}<code>{span.text}</code>{:else}{span.text}{/if}{/each}{/snippet}

<div class="rich">
  {#each blocks as block, i (i)}
    {#if block.kind === 'list'}<ul>{#each block.items as item, k (k)}<li>{@render line(item)}</li>{/each}</ul>{:else}<p>{@render line(block.spans)}</p>{/if}
  {/each}
</div>

<style>
  .rich { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sv-space-8); color: var(--sv-text-secondary); font-size: var(--sv-font-size-11); line-height: 1.6; overflow-wrap: break-word; user-select: text; }
  p, ul { margin: 0; }
  /* What the effect is, before how it works. */
  .rich > p:first-child { color: var(--sv-text-primary); font-size: var(--sv-font-size-12); }
  ul { display: grid; gap: var(--sv-space-4); padding: 0 0 0 var(--sv-space-16); list-style: square; }
  strong { color: var(--sv-text-primary); font-weight: var(--sv-font-weight-bold); }
  code { padding: 0 3px; color: var(--sv-text-primary); background: var(--sv-surface-field); font: inherit; }
</style>
