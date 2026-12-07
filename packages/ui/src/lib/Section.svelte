<script lang="ts">
  import { Collapsible } from 'bits-ui';
  import type { Snippet } from 'svelte';

  interface Props {
    title: string;
    open?: boolean;
    action?: Snippet;
    children?: Snippet;
  }
  let { title, open = $bindable(true), action, children }: Props = $props();
</script>

<Collapsible.Root bind:open class="sv-section">
  <div class="head">
    <Collapsible.Trigger class="sv-section-trigger">
      <span class="chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
      {title}
    </Collapsible.Trigger>
    {#if action}<span class="action">{@render action()}</span>{/if}
  </div>
  <Collapsible.Content>{@render children?.()}</Collapsible.Content>
</Collapsible.Root>

<style>
  /* A section: a hairline above it, room around it, and a quiet title (the values are what is read). */
  :global(.sv-section) { padding: var(--sv-space-8) 0; border-top: var(--sv-border-1) solid var(--sv-rule-default); }
  :global(.sv-section:first-child) { border-top: 0; }
  /* After loose rows (an effect's main values), the same room above the hairline as a section leaves below. */
  :global(:not(.sv-section) + .sv-section) { margin-top: var(--sv-space-8); }
  .head { display: flex; align-items: center; height: var(--sv-size-row); padding-right: var(--sv-space-8); }
  :global(.sv-section-trigger) {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sv-space-6);
    height: 100%;
    padding: 0 var(--sv-space-12);
    /* Smaller and in capitals: a heading, told apart from the labels under it by more than its grey. */
    font: inherit;
    font-size: var(--sv-font-size-10);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--sv-text-muted);
    background: none;
    border: 0;
    text-align: left;
    cursor: pointer;
  }
  :global(.sv-section-trigger:hover) { color: var(--sv-text-primary); }
  /* The chevron after the title, shown when the section is closed or pointed at. */
  .chevron { order: 1; width: 8px; color: var(--sv-text-muted); font-size: var(--sv-font-size-10); opacity: 0; }
  .head:hover .chevron, :global(.sv-section-trigger:focus-visible) .chevron, :global(.sv-section[data-state='closed']) .chevron { opacity: 1; }
  .action { display: flex; color: var(--sv-text-muted); }
</style>
