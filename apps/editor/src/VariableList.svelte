<script lang="ts">
  import { t } from '@svertik/ui';
  import { tick } from 'svelte';
  import { FormulaButton, IconButton, NumberField, Section, Slider } from '@svertik/ui';
  /** The variable just turned into a formula: its editor opens, ready to type. */
  let opening = $state<string | null>(null);
  import { customNumber, isNumericExpression, isRangedVariable, validateExpression, type CustomVariable, type RangedVariable } from '@svertik/engine';
  import InfoTip from './InfoTip.svelte';

  interface Props {
    title: string;
    open?: boolean;
    values: Record<string, unknown>;
    namespace: string;
    prefix?: string;
    addLabel?: string;
    reserved?: string[];
    allowRanges?: boolean;
    /** The names are given (another object's): none is added or renamed, and removing one is going back to its value there. */
    fixed?: boolean;
    /** With `fixed`: the names that have a value of their own here (only those can go back). */
    changed?: string[];
    showInfo?: boolean;
    info: string;
    onchange: (name: string, value: CustomVariable | unknown) => void;
    onremove: (name: string) => void;
    onrename: (from: string, to: string) => void;
  }
  let { title, open = $bindable(true), values, namespace, prefix = 'var', addLabel = `Add ${title.toLowerCase().replace(/s$/, '')}`, reserved = [], allowRanges = false, fixed = false, changed = [], info, showInfo = true, onchange, onremove, onrename }: Props = $props();
  const NAME = /^[A-Za-z_][A-Za-z_0-9]*$/;
  let renaming = $state<string | null>(null);
  let rangeOpen = $state<Record<string, boolean>>({});

  async function add() {
    const used = new Set([...Object.keys(values), ...reserved]);
    let i = 1;
    while (used.has(`${prefix}${i}`)) i++;
    const name = `${prefix}${i}`;
    onchange(name, 0);
    renaming = name;
    await tick();
    const input = document.getElementById(`variable-rename-${name}`) as HTMLInputElement | null;
    input?.focus();
    input?.select();
  }
  function rename(from: string, to: string) {
    renaming = null;
    const name = to.trim();
    if (name === from || !NAME.test(name) || Object.hasOwn(values, name) || reserved.includes(name)) return;
    onrename(from, name);
    if (rangeOpen[from]) rangeOpen = { ...rangeOpen, [name]: true };
  }
  function setNumber(name: string, value: unknown, n: number) {
    onchange(name, isRangedVariable(value) ? { ...value, value: n } : n);
  }
  function setRange(name: string, value: unknown, key: 'min' | 'max' | 'step', n: number | undefined) {
    const base: RangedVariable = isRangedVariable(value) ? { ...value } : { value: customNumber(value) ?? 0 };
    if (n === undefined) delete base[key]; else base[key] = n;
    onchange(name, base.min === undefined && base.max === undefined && base.step === undefined ? base.value : base);
  }
  // A document variable is written the short way in a formula: `$name` (`scene.custom.name` works too).
  const referenceOf = (name: string) => (namespace === 'scene.custom' ? `$${name}` : `${namespace}.${name}`);
  async function copy(name: string) {
    const ref = referenceOf(name);
    try { await navigator.clipboard.writeText(ref); }
    catch { /* The visible reference remains available in the inspector. */ }
  }

  // A document variable followed from a formula (⌘/Ctrl+click on `$name`): its row, in view, lit for a moment, and
  // its value ready to edit.
  let list = $state<HTMLElement>();
  let flash = $state<string | null>(null);
  $effect(() => {
    if (namespace !== 'scene.custom') return;
    let timer = 0;
    const show = async (event: Event) => {
      const name = (event as CustomEvent<{ name: string }>).detail?.name;
      if (!name || !(name in values)) return;
      open = true;
      flash = name;
      await tick();
      const row = [...(list?.parentElement?.querySelectorAll<HTMLElement>('[data-variable]') ?? [])].find((el) => el.dataset.variable === name);
      row?.scrollIntoView({ block: 'center' });
      row?.querySelector<HTMLElement>('.var-control input, .var-control button')?.focus({ preventScroll: true });
      clearTimeout(timer);
      timer = window.setTimeout(() => (flash = null), 1400);
    };
    window.addEventListener('sv-variable-show', show);
    return () => { window.removeEventListener('sv-variable-show', show); clearTimeout(timer); };
  });
</script>

<Section {title} bind:open>
  <span bind:this={list} hidden></span>
  {#snippet action()}<div class="section-actions">{#if showInfo}<InfoTip text={info} />{/if}{#if !fixed}<IconButton icon="plus" label={addLabel} onclick={add} />{/if}</div>{/snippet}
  {#each Object.entries(values) as [name, value] (name)}
    {@const expression = isNumericExpression(value) ? value : null}
    {@const expressionError = expression ? validateExpression(expression.$expr) : null}
    {@const ranged = allowRanges && isRangedVariable(value) ? value : null}
    {@const n = customNumber(value) ?? (expression?.fallback ?? 0)}
    <div class="var" data-variable={name} data-flash={flash === name || undefined}>
      {#if renaming === name}
        <input id={`variable-rename-${name}`} class="var-rename" value={name} aria-label={t('Variable name')} spellcheck="false"
          onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Enter') rename(name, e.currentTarget.value); else if (e.key === 'Escape') renaming = null; }}
          onblur={(e) => rename(name, e.currentTarget.value)} />
      {:else}
        <button class="var-name" type="button" data-changed={fixed && changed.includes(name) ? '' : undefined} title={fixed ? t('{reference} · click to copy', { reference: referenceOf(name) }) : t('{reference} · click to copy, double-click to rename', { reference: referenceOf(name) })} onclick={() => void copy(name)} ondblclick={() => { if (!fixed) renaming = name; }}>{ranged?.label ?? name}</button>
      {/if}
      <div class="var-control">
        {#if expression}
          <div class="variable-expression" data-invalid={expressionError || undefined}>
            <FormulaButton label={name} value={expression.$expr} error={expressionError} open={opening === name} commit={(next) => onchange(name, { ...expression, $expr: next })} />
            <button class="expression-toggle" type="button" aria-label={t('Use a number for {name}', { name })} title={t('Switch to a number')} onclick={() => onchange(name, expression.fallback)}>ƒx</button>
            {#if expressionError}<span class="expression-error" role="status">{expressionError}</span>{/if}
          </div>
        {:else}
          <NumberField value={n} step={ranged?.step ?? 0.1} min={ranged?.min} max={ranged?.max} width="72px" label={`${name} value`}
            trailingAction={{ label: t('Use an expression for {name}', { name }), title: t('Use an expression with incoming props, child values, scene variables, and math functions'), onclick: () => { opening = name; onchange(name, { $expr: String(n), fallback: n }); } }}
            onchange={(v) => setNumber(name, value, v)} />
          {#if ranged && ranged.min !== undefined && ranged.max !== undefined}
            <Slider value={n} min={ranged.min} max={ranged.max} step={ranged.step ?? 0.01} label={name} width="auto" onchange={(v) => setNumber(name, value, v)} />
          {/if}
        {/if}
        <span class="var-actions" data-pinned={rangeOpen[name] || undefined}>
          {#if allowRanges && !expression && !fixed}<IconButton icon="range" label={rangeOpen[name] ? t('Hide {name} range', { name }) : t('Set a range for {name} (slider)', { name })} active={!!rangeOpen[name]} onclick={() => (rangeOpen = { ...rangeOpen, [name]: !rangeOpen[name] })} />{/if}
          {#if !fixed}<IconButton icon="trash" label={t('Remove {name}', { name })} onclick={() => onremove(name)} />
          {:else if changed.includes(name)}<IconButton icon="undo" label={t('Back to the original\'s {name}', { name })} onclick={() => onremove(name)} />{/if}
        </span>
      </div>
    </div>
    {#if rangeOpen[name] && ranged && !expression}
      <div class="var var-range">
        <span class="var-name-spacer" aria-hidden="true"></span>
        <div class="var-control">
          {#each [['min', t('Min')], ['max', t('Max')], ['step', t('Step')]] as const as [key, prefixLabel] (key)}
            {@const set = ranged[key] !== undefined}
            <NumberField value={ranged[key] ?? (key === 'step' ? 0.1 : key === 'min' ? Math.min(0, n) : Math.max(1, n))} step={0.1} prefix={prefixLabel} width="58px" label={`${name} ${key}`} error={false}
              trailingAction={set ? { label: t('Clear {name} {key}', { name, key: t(key) }), title: t('Clear {key}', { key: t(key) }), onclick: () => setRange(name, value, key, undefined) } : undefined}
              onchange={(v) => setRange(name, value, key, v)} />
          {/each}
        </div>
      </div>
    {/if}
  {/each}
</Section>

<style>
  .section-actions { display: inline-flex; align-items: center; gap: var(--sv-space-4); }
  /* A variable is a row as any other value of the inspector: its name in the labels' column, its value beside it. */
  .var[data-flash] { background: color-mix(in srgb, var(--sv-accent-fill) 22%, transparent); }
  .var { transition: background 300ms; display: flex; align-items: center; gap: var(--sv-space-8); min-height: var(--sv-size-row); padding: 0 var(--sv-space-12); }
  .var-name, .var-rename, .var-name-spacer { flex: none; width: clamp(100px, 34%, 150px); }
  .var-name { padding: 0; font: inherit; color: var(--sv-text-secondary); text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: none; border: 0; cursor: copy; }
  .var-name:hover { color: var(--sv-text-primary); }
  .var-name[data-changed] { color: var(--sv-accent-text); }
  .var-rename { height: 20px; padding: 0 var(--sv-space-4); box-sizing: border-box; font: inherit; color: var(--sv-text-primary); text-align: left; background: var(--sv-surface-field); border: var(--sv-border-1) solid var(--sv-accent-fill); outline: none; }
  .var-control { flex: 1; display: flex; align-items: center; gap: var(--sv-space-4); min-width: 0; }
  /* Its actions take no room until the row is pointed at: the value and its slider have the whole row. */
  .var-actions { display: none; margin-left: auto; }
  .var:hover .var-actions, .var:focus-within .var-actions, .var-actions[data-pinned] { display: flex; }
  .var-actions :global(.sv-icon-button) { width: 20px; height: 20px; }
  .var-control > :global(.sv-slider) { flex: 1 1 auto; min-width: 40px; }
  .variable-expression { position: relative; display: flex; flex: 1 1 auto; align-items: center; gap: var(--sv-space-4); height: 20px; min-width: 0; padding: 0 var(--sv-space-6); box-sizing: border-box; background: var(--sv-surface-field); border: var(--sv-border-1) solid var(--sv-rule-field); }
  .variable-expression:focus-within { outline: 1px solid var(--sv-accent-text); outline-offset: 1px; }
  .variable-expression[data-invalid] { border-color: var(--sv-signal-error); }
  .expression-toggle { flex: none; width: 18px; height: 16px; padding: 0; color: var(--sv-text-muted); background: none; border: 0; font: inherit; font-size: 9px; line-height: 1; cursor: pointer; }
  .expression-toggle:hover { color: var(--sv-accent-text); }
  .expression-error { position: absolute; z-index: 4; top: calc(100% + var(--sv-space-4)); left: 0; width: 100%; padding: var(--sv-space-4) var(--sv-space-6); box-sizing: border-box; color: var(--sv-signal-error); background: var(--sv-surface-panel); border: var(--sv-border-1) solid var(--sv-signal-error); font-size: var(--sv-font-size-11); line-height: 1.3; overflow-wrap: anywhere; }
</style>
