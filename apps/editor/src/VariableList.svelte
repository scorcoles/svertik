<script lang="ts">
  import { t } from '@svertik/ui';
  import { tick } from 'svelte';
  import { Checkbox, FormulaButton, IconButton, NumberField, Section, Select, Slider } from '@svertik/ui';
  /** The variable just turned into a formula: its editor opens, ready to type. */
  let opening = $state<string | null>(null);
  import { customNumber, isNumericExpression, isRangedVariable, isTextVariable, validateExpression, variableType, type CustomVariable, type RangedVariable, type TextVariable, type VariableType, type VariableUse } from '@svertik/engine';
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
    /** Who reads a variable (objects, effects, other variables): shown under it by its uses button. */
    uses?: (name: string) => VariableUse[];
    /** Goes to one of those uses (selects the object or effect). */
    onshowuse?: (use: VariableUse) => void;
  }
  let { title, open = $bindable(true), values, namespace, prefix = 'var', addLabel = `Add ${title.toLowerCase().replace(/s$/, '')}`, reserved = [], allowRanges = false, fixed = false, changed = [], info, showInfo = true, onchange, onremove, onrename, uses, onshowuse }: Props = $props();
  const NAME = /^[A-Za-z_][A-Za-z_0-9]*$/;
  let renaming = $state<string | null>(null);
  let rangeOpen = $state<Record<string, boolean>>({});
  let usesOpen = $state<Record<string, boolean>>({});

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
  /** A number with nothing else to say is stored as a plain number. */
  const packed = (v: RangedVariable): CustomVariable =>
    (Object.keys(v) as (keyof RangedVariable)[]).some((k) => k !== 'value' && v[k] !== undefined && !(k === 'type' && v.type === 'number')) ? v : v.value;
  const asRanged = (value: unknown): RangedVariable => (isRangedVariable(value) ? { ...value } : { value: customNumber(value) ?? 0 });
  function setNumber(name: string, value: unknown, n: number) {
    const v = isRangedVariable(value) && value.type === 'integer' ? Math.round(n) : n;
    onchange(name, isRangedVariable(value) ? { ...value, value: v } : v);
  }
  function setRange(name: string, value: unknown, key: 'min' | 'max' | 'step', n: number | undefined) {
    const base = asRanged(value);
    if (n === undefined) delete base[key]; else base[key] = n;
    onchange(name, packed(base));
  }
  /** Title or description, on a number or a text. */
  function setNote(name: string, value: unknown, key: 'label' | 'description', text: string) {
    const clean = text.trim();
    if (isTextVariable(value)) {
      const next: TextVariable = { ...value };
      if (clean) next[key] = clean; else delete next[key];
      onchange(name, next);
      return;
    }
    const base = asRanged(value);
    if (clean) base[key] = clean; else delete base[key];
    onchange(name, packed(base));
  }
  /** Changes what a variable holds, keeping its title and description and as much of its value as fits. */
  function setType(name: string, value: unknown, type: VariableType) {
    const notes = isTextVariable(value) || isRangedVariable(value) ? { ...(value.label ? { label: value.label } : {}), ...(value.description ? { description: value.description } : {}) } : {};
    const n = isTextVariable(value) ? (Number.parseFloat(value.value) || 0) : (customNumber(value) ?? 0);
    if (type === 'text') { onchange(name, { type: 'text', value: isTextVariable(value) ? value.value : String(n), ...notes }); return; }
    if (type === 'switch') { onchange(name, { value: n ? 1 : 0, type: 'switch', ...notes }); return; }
    const range = isRangedVariable(value) && value.type !== 'switch' ? { min: value.min, max: value.max, step: value.step, unit: value.unit } : {};
    if (type === 'integer') { onchange(name, packed({ value: Math.round(n), type: 'integer', ...range, ...notes, ...(range.step === undefined ? {} : { step: Math.max(1, Math.round(range.step)) }) })); return; }
    onchange(name, packed({ value: n, ...range, ...notes }));
  }
  const TYPES = [
    { value: 'number', label: t('Number') },
    { value: 'integer', label: t('Integer') },
    { value: 'switch', label: t('Switch') },
    { value: 'text', label: t('Text') },
  ] as const;
  /** Where a use is, as read in the list. */
  const useLabel = (u: VariableUse) => u.node
    ? [u.nodeName, u.effect ? (u.effectName ?? u.effectType) : null, u.param].filter(Boolean).join(' › ')
    : t('Variable {name}', { name: u.variable ?? u.param });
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
    // A prop shown from one of its uses: the object's own list ('sv-prop-show').
    const event = namespace === 'scene.custom' ? 'sv-variable-show' : fixed ? '' : 'sv-prop-show';
    if (!event) return;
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
    window.addEventListener(event, show);
    return () => { window.removeEventListener(event, show); clearTimeout(timer); };
  });
</script>

<Section {title} bind:open>
  <span bind:this={list} hidden></span>
  {#snippet action()}<div class="section-actions">{#if showInfo}<InfoTip text={info} />{/if}{#if !fixed}<IconButton icon="plus" label={addLabel} onclick={add} />{/if}</div>{/snippet}
  {#each Object.entries(values) as [name, value] (name)}
    {@const expression = isNumericExpression(value) ? value : null}
    {@const expressionError = expression ? validateExpression(expression.$expr) : null}
    {@const kind = variableType(value)}
    {@const text = isTextVariable(value) ? value : null}
    {@const ranged = allowRanges && isRangedVariable(value) ? value : null}
    {@const noted = text ?? (isRangedVariable(value) ? value : null)}
    {@const n = customNumber(value) ?? (expression?.fallback ?? 0)}
    {@const found = usesOpen[name] && uses ? uses(name) : []}
    <div class="var" data-variable={name} data-flash={flash === name || undefined}>
      {#if renaming === name}
        <input id={`variable-rename-${name}`} class="var-rename" value={name} aria-label={t('Variable name')} spellcheck="false"
          onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Enter') rename(name, e.currentTarget.value); else if (e.key === 'Escape') renaming = null; }}
          onblur={(e) => rename(name, e.currentTarget.value)} />
      {:else}
        <span class="var-label">
          <button class="var-name" type="button" data-changed={fixed && changed.includes(name) ? '' : undefined} title={fixed ? t('{reference} · click to copy', { reference: referenceOf(name) }) : t('{reference} · click to copy, double-click to rename', { reference: referenceOf(name) })} onclick={() => void copy(name)} ondblclick={() => { if (!fixed) renaming = name; }}>{noted?.label ?? name}</button>
          {#if noted?.description}<InfoTip text={noted.description} />{/if}
        </span>
      {/if}
      <div class="var-control">
        {#if expression}
          <div class="variable-expression" data-invalid={expressionError || undefined}>
            <FormulaButton label={name} value={expression.$expr} error={expressionError} open={opening === name} commit={(next) => onchange(name, { ...expression, $expr: next })} />
            <button class="expression-toggle" type="button" aria-label={t('Use a number for {name}', { name })} title={t('Switch to a number')} onclick={() => onchange(name, expression.fallback)}>ƒx</button>
            {#if expressionError}<span class="expression-error" role="status">{expressionError}</span>{/if}
          </div>
        {:else if text}
          <input class="var-text" value={text.value} aria-label={t('{name} value', { name })} spellcheck="false"
            onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
            onchange={(e) => onchange(name, { ...text, value: e.currentTarget.value })} />
        {:else if kind === 'switch'}
          <Checkbox checked={n === 1} label={t('{name} value', { name })} onchange={(on) => onchange(name, { ...(isRangedVariable(value) ? value : { type: 'switch' }), value: on ? 1 : 0 })} />
        {:else}
          <NumberField value={n} step={ranged?.step ?? (kind === 'integer' ? 1 : 0.1)} min={ranged?.min} max={ranged?.max} width="64px" label={`${name} value`}
            trailingAction={{ label: t('Use an expression for {name}', { name }), title: t('Use an expression with incoming props, child values, scene variables, and math functions'), onclick: () => { opening = name; onchange(name, { $expr: String(n), fallback: n }); } }}
            onchange={(v) => setNumber(name, value, v)} />
          {#if ranged && ranged.min !== undefined && ranged.max !== undefined}
            <Slider value={n} min={ranged.min} max={ranged.max} step={ranged.step ?? (kind === 'integer' ? 1 : 0.01)} label={name} width="auto" onchange={(v) => setNumber(name, value, v)} />
          {/if}
        {/if}
        <span class="var-actions" data-pinned={rangeOpen[name] || usesOpen[name] || undefined}>
          {#if uses}<IconButton icon="link" label={usesOpen[name] ? t('Hide uses of {name}', { name }) : t('Show uses of {name}', { name })} active={!!usesOpen[name]} onclick={() => (usesOpen = { ...usesOpen, [name]: !usesOpen[name] })} />{/if}
          {#if allowRanges && !expression && !fixed}<IconButton icon="settings" label={rangeOpen[name] ? t('Hide settings of {name}', { name }) : t('Type, title, description and range of {name}', { name })} active={!!rangeOpen[name]} onclick={() => (rangeOpen = { ...rangeOpen, [name]: !rangeOpen[name] })} />{/if}
          {#if !fixed}<IconButton icon="trash" label={t('Remove {name}', { name })} onclick={() => onremove(name)} />
          {:else if changed.includes(name)}<IconButton icon="undo" label={t('Back to the original\'s {name}', { name })} onclick={() => onremove(name)} />{/if}
        </span>
      </div>
    </div>
    {#if rangeOpen[name] && allowRanges && !expression && !fixed}
      <div class="var-settings">
        <Select value={kind} options={TYPES} width="100%" label={t('Type of {name}', { name })} onchange={(v) => setType(name, value, v as VariableType)} />
        <input class="var-note" value={noted?.label ?? ''} placeholder={t('Title')} aria-label={t('Title of {name}', { name })} spellcheck="false"
          onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); }}
          onchange={(e) => setNote(name, value, 'label', e.currentTarget.value)} />
        <textarea class="var-note" rows="2" value={noted?.description ?? ''} placeholder={t('Description: what it changes')} aria-label={t('Description of {name}', { name })}
          onkeydown={(e) => e.stopPropagation()}
          onchange={(e) => setNote(name, value, 'description', e.currentTarget.value)}></textarea>
        {#if kind === 'number' || kind === 'integer'}
          {@const range = isRangedVariable(value) ? value : null}
          <div class="var-range">
            {#each [['min', t('Min')], ['max', t('Max')], ['step', t('Step')]] as const as [key, prefixLabel] (key)}
              {@const set = range?.[key] !== undefined}
              <NumberField value={range?.[key] ?? (key === 'step' ? (kind === 'integer' ? 1 : 0.1) : key === 'min' ? Math.min(0, n) : Math.max(1, n))} step={kind === 'integer' ? 1 : 0.1} prefix={prefixLabel} width="100%" label={`${name} ${key}`} error={false}
                trailingAction={set ? { label: t('Clear {name} {key}', { name, key: t(key) }), title: t('Clear {key}', { key: t(key) }), onclick: () => setRange(name, value, key, undefined) } : undefined}
                onchange={(v) => setRange(name, value, key, kind === 'integer' ? Math.round(v) : v)} />
            {/each}
          </div>
        {/if}
      </div>
    {/if}
    {#if usesOpen[name] && uses}
      <ul class="var-uses" aria-label={t('Uses of {name}', { name })}>
        {#each found as use, i (i)}
          <li><button type="button" onclick={() => onshowuse?.(use)}>{useLabel(use)}</button></li>
        {:else}
          <li class="var-unused">{t('Nothing reads it yet.')}</li>
        {/each}
      </ul>
    {/if}
  {/each}
</Section>

<style>
  .section-actions { display: inline-flex; align-items: center; gap: var(--sv-space-4); }
  /* A variable is a row as any other value of the inspector: its name in the labels' column, its value beside it. */
  .var[data-flash] { background: color-mix(in srgb, var(--sv-accent-fill) 22%, transparent); }
  .var { transition: background 300ms; display: flex; align-items: center; gap: var(--sv-space-8); min-height: var(--sv-size-row); padding: 0 var(--sv-space-12); }
  .var-label, .var-rename { flex: none; width: clamp(100px, 34%, 150px); }
  .var-label { display: flex; align-items: center; justify-content: flex-end; gap: var(--sv-space-4); min-width: 0; }
  .var-label .var-name { flex: 0 1 auto; min-width: 0; }
  .var-text, .var-note { flex: 1 1 auto; min-width: 0; height: 20px; padding: 0 var(--sv-space-6); box-sizing: border-box; font: inherit; color: var(--sv-text-primary); background: var(--sv-surface-field); border: var(--sv-border-1) solid var(--sv-rule-field); outline: none; }
  .var-text:focus, .var-note:focus { border-color: var(--sv-accent-fill); }
  textarea.var-note { height: auto; padding: var(--sv-space-4) var(--sv-space-6); resize: vertical; line-height: 1.35; }
  /* A variable's settings and its uses: under its row, indented to its value. */
  .var-settings, .var-uses { display: flex; flex-direction: column; gap: var(--sv-space-4); margin: 0 0 var(--sv-space-6); padding: 0 var(--sv-space-12); }
  .var-range { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sv-space-4); }
  .var-uses { list-style: none; }
  .var-uses button { width: 100%; padding: 0; font: inherit; font-size: var(--sv-font-size-11); color: var(--sv-text-secondary); text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: none; border: 0; cursor: pointer; }
  .var-uses button:hover { color: var(--sv-accent-text); }
  .var-unused { font-size: var(--sv-font-size-11); color: var(--sv-text-muted); }
  .var-name { padding: 0; font: inherit; color: var(--sv-text-secondary); text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: none; border: 0; cursor: copy; }
  .var-name:hover { color: var(--sv-text-primary); }
  .var-name[data-changed] { color: var(--sv-accent-text); }
  .var-rename { height: 20px; padding: 0 var(--sv-space-4); box-sizing: border-box; font: inherit; color: var(--sv-text-primary); text-align: left; background: var(--sv-surface-field); border: var(--sv-border-1) solid var(--sv-accent-fill); outline: none; }
  .var-control { flex: 1; display: flex; align-items: center; gap: var(--sv-space-4); min-width: 0; }
  /* Its actions take no room until the row is pointed at: the value and its slider have the whole row. */
  .var-actions { display: none; flex: none; margin-left: auto; }
  .var-control > :global(.sv-number-field), .var-control > :global(*) { min-width: 0; }
  .var:hover .var-actions, .var:focus-within .var-actions, .var-actions[data-pinned] { display: flex; }
  .var-actions :global(.sv-icon-button) { width: 18px; height: 20px; }
  .var-control > :global(.sv-slider) { flex: 1 1 auto; min-width: 40px; }
  .variable-expression { position: relative; display: flex; flex: 1 1 auto; align-items: center; gap: var(--sv-space-4); height: 20px; min-width: 0; padding: 0 var(--sv-space-6); box-sizing: border-box; background: var(--sv-surface-field); border: var(--sv-border-1) solid var(--sv-rule-field); }
  .variable-expression:focus-within { outline: 1px solid var(--sv-accent-text); outline-offset: 1px; }
  .variable-expression[data-invalid] { border-color: var(--sv-signal-error); }
  .expression-toggle { flex: none; width: 18px; height: 16px; padding: 0; color: var(--sv-text-muted); background: none; border: 0; font: inherit; font-size: 9px; line-height: 1; cursor: pointer; }
  .expression-toggle:hover { color: var(--sv-accent-text); }
  .expression-error { position: absolute; z-index: 4; top: calc(100% + var(--sv-space-4)); left: 0; width: 100%; padding: var(--sv-space-4) var(--sv-space-6); box-sizing: border-box; color: var(--sv-signal-error); background: var(--sv-surface-panel); border: var(--sv-border-1) solid var(--sv-signal-error); font-size: var(--sv-font-size-11); line-height: 1.3; overflow-wrap: anywhere; }
</style>
