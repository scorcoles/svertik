<script lang="ts">
  import { Tabs } from 'bits-ui';
  import type { Snippet } from 'svelte';

  interface Props {
    value: string;
    tabs: readonly string[];
    children?: Snippet<[string]>;
  }
  let { value = $bindable(), tabs, children }: Props = $props();
</script>

<Tabs.Root bind:value class="sv-tabs">
  <Tabs.List class="sv-tabs-list">
    {#each tabs as tab (tab)}
      <Tabs.Trigger value={tab} class="sv-tab">{tab}</Tabs.Trigger>
    {/each}
  </Tabs.List>
  {#each tabs as tab (tab)}
    <Tabs.Content value={tab}>{@render children?.(tab)}</Tabs.Content>
  {/each}
</Tabs.Root>

<style>
  /* The same as the inspector's tabs: plain words over a rule, the open one underlined with the accent. */
  :global(.sv-tabs-list) { display: flex; box-sizing: border-box; border-bottom: var(--sv-border-1) solid var(--sv-rule-default); }
  :global(.sv-tab) {
    position: relative;
    flex: 1;
    height: var(--sv-size-row);
    padding: 0 var(--sv-space-12);
    font: inherit;
    color: var(--sv-text-muted);
    background: none;
    border: 0;
    border-radius: var(--sv-radius-none);
    cursor: pointer;
  }
  :global(.sv-tab:hover) { color: var(--sv-text-primary); background: var(--sv-surface-hover); }
  :global(.sv-tab[data-state='active']) { color: var(--sv-text-primary); background: none; }
  :global(.sv-tab[data-state='active'])::after { content: ''; position: absolute; right: var(--sv-space-8); bottom: -1px; left: var(--sv-space-8); height: 2px; background: var(--sv-accent-fill); }
  :global(.sv-tab:focus-visible) { outline-offset: -2px; }
</style>
