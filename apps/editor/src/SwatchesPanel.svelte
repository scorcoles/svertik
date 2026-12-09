<script lang="ts">
  // Swatches, after Illustrator's panel: the document's swatches in colour groups (saved with the scene), each
  // colour edited in place, dragged to reorder or into another group; libraries (built-in and this browser's)
  // opened into the document; palettes from other tools imported and written back (.ase, .aco, .gpl, .hex, CSS).
  import { t, Button, ColorField, IconButton, Section, Select } from '@svertik/ui';
  import { PALETTE_LIBRARIES, colorsInText, normalizeHex, readPaletteFile, writePaletteFile, type Palette, type PaletteFormat } from '@svertik/engine';
  import type { Editor } from './editor.svelte';

  let { editor }: { editor: Editor } = $props();

  const groups = $derived(editor.docPalettes);
  let sectionOpen = $state({ document: true, libraries: true });
  let pasted = $state('');
  let fileInput = $state<HTMLInputElement>();
  // The Export menus are actions: they start empty again after each export.
  let exports = $state(0);

  const replaceGroup = (gi: number, next: Palette) => editor.setDocPalettes(groups.map((g, i) => (i === gi ? next : g)));
  const setColor = (gi: number, ci: number, value: string) => {
    const hex = normalizeHex(value);
    if (hex) replaceGroup(gi, { ...groups[gi]!, colors: groups[gi]!.colors.map((c, i) => (i === ci ? hex : c)) });
  };
  const removeColor = (gi: number, ci: number) => editor.setDocPalettes(groups.map((g, i) => (i === gi ? { ...g, colors: g.colors.filter((_, j) => j !== ci) } : g)), true);
  const addColor = (gi: number) => {
    const g = groups[gi]!;
    editor.setDocPalettes(groups.map((x, i) => (i === gi ? { ...g, colors: [...g.colors, g.colors.at(-1) ?? '#ffffff'] } : x)), true);
  };
  const rename = (gi: number, name: string) => {
    const n = name.trim();
    if (!n || n === groups[gi]!.name) return;
    replaceGroup(gi, { ...groups[gi]!, name: editor.freePaletteName(n, groups.filter((_, i) => i !== gi).map((g) => g.name)) });
  };
  const removeGroup = (gi: number) => editor.setDocPalettes(groups.filter((_, i) => i !== gi), true);
  /** Lightest last, as Illustrator's Sort by lightness (OKLab lightness, the same Apply to drawing uses). */
  function sortGroup(gi: number) {
    const g = groups[gi]!;
    const l = (hex: string) => { const [r, gr, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return Math.cbrt(0.4122214708 * r! + 0.5363325363 * gr! + 0.0514459929 * b!); };
    replaceGroup(gi, { ...g, colors: [...g.colors].sort((a, b) => l(a) - l(b)) });
  }

  // Drag a swatch: to another place in its group or into another one (dropped on a swatch: before it; on a group: at its end).
  let dragging: { gi: number; ci: number } | null = null;
  function drop(gi: number, ci: number | null) {
    const from = dragging;
    dragging = null;
    if (!from) return;
    const color = groups[from.gi]!.colors[from.ci]!;
    const lists = groups.map((g) => [...g.colors]);
    lists[from.gi]!.splice(from.ci, 1);
    let at = ci ?? lists[gi]!.length;
    if (gi === from.gi && ci !== null && ci > from.ci) at -= 1;
    lists[gi]!.splice(Math.min(at, lists[gi]!.length), 0, color);
    editor.setDocPalettes(groups.map((g, i) => ({ ...g, colors: lists[i]! })), true);
  }

  function addUsed() {
    if (editor.docColors.length) editor.addDocPalettes([{ name: t('Used colors'), colors: editor.docColors }]);
  }
  function addPasted() {
    const colors = colorsInText(pasted);
    if (!colors.length) {
      editor.notice = t('No colors in that text.');
      return;
    }
    editor.addDocPalettes([{ name: t('Pasted'), colors }]);
    pasted = '';
  }
  async function importFiles(files: FileList | null) {
    let added = 0;
    for (const file of files ?? []) {
      const found = readPaletteFile(file.name, new Uint8Array(await file.arrayBuffer()));
      if (found.length) { editor.addDocPalettes(found); added += found.length; }
    }
    editor.notice = added ? t('{count} color groups imported.', { count: added }) : t('No colors found in that file.');
    if (fileInput) fileInput.value = '';
  }
  const FORMATS: { value: PaletteFormat; label: string; type: string }[] = [
    { value: 'ase', label: 'Adobe (.ase)', type: 'application/octet-stream' },
    { value: 'gpl', label: 'GIMP (.gpl)', type: 'text/plain' },
    { value: 'hex', label: 'Lospec (.hex)', type: 'text/plain' },
    { value: 'css', label: 'CSS', type: 'text/css' },
  ];
  function exportGroup(gi: number, format: string) {
    const f = FORMATS.find((x) => x.value === format);
    if (!f) return;
    const g = groups[gi]!;
    const data = writePaletteFile(g, f.value);
    const url = URL.createObjectURL(new Blob([data as BlobPart], { type: f.type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${g.name}.${f.value}` });
    a.click();
    URL.revokeObjectURL(url);
  }
  const keep = (gi: number) => {
    const name = editor.saveToLibrary(groups[gi]!);
    editor.notice = t('{name} saved in this browser\'s libraries.', { name });
  };
  // Libraries: the ones that come with svertik (svertik, chromotome) and this browser's.
  const BROWSER = '\u0000browser';
  let library = $state('svertik');
  const shownLibrary = $derived(library === BROWSER ? editor.savedPalettes : PALETTE_LIBRARIES.find((l) => l.name === library)?.palettes ?? []);
  const credit = $derived(PALETTE_LIBRARIES.find((l) => l.name === library)?.credit);
</script>

<div class="swatches">
  <Section title={t('Document')} bind:open={sectionOpen.document}>
    <div class="actions">
      <Button label={t('New group')} onclick={() => editor.addDocPalettes([{ name: t('Color group'), colors: ['#ffffff'] }])} />
      <Button label={t('Add used colors')} title={t('A group with the colors the drawing uses')} disabled={!editor.docColors.length} onclick={addUsed} />
      <Button label={t('Import…')} title={t('Adobe (.ase), Photoshop (.aco), GIMP (.gpl), Lospec (.hex) or any text with colors')} onclick={() => fileInput?.click()} />
      <input bind:this={fileInput} type="file" hidden multiple accept=".ase,.aco,.gpl,.hex,.txt,.css,.json,.svg" onchange={(e) => importFiles(e.currentTarget.files)} />
    </div>
    <div class="paste">
      <input
        class="name"
        placeholder={t('Paste colors or a Coolors link')}
        aria-label={t('Colors to add as a group')}
        spellcheck="false"
        bind:value={pasted}
        onkeydown={(e) => e.key === 'Enter' && addPasted()}
      />
      <Button label={t('Add')} disabled={!pasted.trim()} onclick={addPasted} />
    </div>
    {#if !groups.length}
      <p class="empty">{t('No swatches in this document yet: start a group, take the colors the drawing uses, or open a library below.')}</p>
    {/if}
    {#each groups as group, gi (gi)}
      <div class="group" role="group" aria-label={group.name}
        ondragover={(e) => { if (dragging) e.preventDefault(); }}
        ondrop={(e) => { e.preventDefault(); drop(gi, null); }}>
        <div class="group-head">
          <input class="name" value={group.name} aria-label={t('Group name')} spellcheck="false"
            onchange={(e) => rename(gi, e.currentTarget.value)} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          <IconButton icon="color" label={t('Apply to drawing: darkest to darkest, lightest to lightest')} disabled={!group.colors.length} onclick={() => editor.applyPalette(group.name)} />
          <IconButton icon="save" label={t('Keep in this browser\'s libraries')} disabled={!group.colors.length} onclick={() => keep(gi)} />
          <IconButton icon="trash" label={t('Delete group')} onclick={() => removeGroup(gi)} />
        </div>
        <div class="grid">
          {#each group.colors as color, ci (ci)}
            <div class="swatch" role="listitem" draggable="true"
              ondragstart={() => (dragging = { gi, ci })}
              ondragend={() => (dragging = null)}
              ondragover={(e) => { if (dragging) e.preventDefault(); }}
              ondrop={(e) => { e.preventDefault(); e.stopPropagation(); drop(gi, ci); }}>
              <ColorField value={color} compact alpha={false} label={t('Swatch {number} of {group}', { number: ci + 1, group: group.name })} onchange={(v) => setColor(gi, ci, v)} />
              <button type="button" class="remove" aria-label={t('Remove swatch {number}', { number: ci + 1 })} title={t('Remove')} onclick={() => removeColor(gi, ci)}>×</button>
            </div>
          {/each}
          <IconButton icon="plus" label={t('Add a swatch to {group}', { group: group.name })} onclick={() => addColor(gi)} />
        </div>
        <div class="group-foot">
          <Button label={t('Sort by lightness')} disabled={group.colors.length < 2} onclick={() => sortGroup(gi)} />
          {#key exports}<Select value="" options={[{ value: '', label: t('Export…') }, ...FORMATS.map((f) => ({ value: f.value, label: f.label }))]} label={t('Export {group}', { group: group.name })} width="112px" onchange={(v) => { exportGroup(gi, v); exports++; }} />{/key}
        </div>
      </div>
    {/each}
  </Section>

  <Section title={t('Libraries')} bind:open={sectionOpen.libraries}>
    <div class="library-pick">
      <Select value={library} options={[...PALETTE_LIBRARIES.map((l) => l.name), { value: BROWSER, label: t('This browser') }]} label={t('Library')} width="100%" onchange={(v) => (library = v)} />
      {#if credit}<span class="credit">{credit}</span>{/if}
    </div>
    {#if !shownLibrary.length}<p class="empty">{t('Groups kept from the document appear here.')}</p>{/if}
    {#each shownLibrary as lib, li (li)}
      <div class="library">
        <span class="lib-name" title={lib.name}>{lib.name}</span>
        <span class="chips" aria-hidden="true">{#each lib.colors as c, i (i)}<span class="chip" style:background={c}></span>{/each}</span>
        <IconButton icon="color" label={t('Apply {name} to drawing: darkest to darkest, lightest to lightest', { name: lib.name })} onclick={() => editor.applyPalette(lib)} />
        <IconButton icon="plus" label={t('Add {name} to the document', { name: lib.name })} onclick={() => editor.addDocPalettes([lib])} />
        {#if library === BROWSER}<IconButton icon="trash" label={t('Delete {name} from this browser', { name: lib.name })} onclick={() => editor.deletePalette(lib.name)} />{/if}
      </div>
    {/each}
  </Section>
</div>

<style>
  .swatches { display: flex; flex-direction: column; font-family: var(--sv-font-mono); font-size: var(--sv-font-size-11); color: var(--sv-text-primary); }
  /* Clear of the tabs. */
  .swatches { padding-top: var(--sv-space-8); }
  .actions, .group-foot { display: flex; flex-wrap: wrap; gap: var(--sv-space-4) var(--sv-space-8); padding: var(--sv-space-8) var(--sv-space-12) var(--sv-space-4); }
  .paste { display: flex; gap: var(--sv-space-8); padding: var(--sv-space-4) var(--sv-space-12); }
  .empty { margin: var(--sv-space-8) var(--sv-space-12); color: var(--sv-text-muted); line-height: 1.4; }
  .group { margin: var(--sv-space-8) var(--sv-space-12) 0; padding-bottom: var(--sv-space-4); }
  .group + .group { padding-top: var(--sv-space-8); border-top: var(--sv-border-1) solid var(--sv-rule-default); }
  .group-head { display: flex; align-items: center; gap: var(--sv-space-4); }
  .group-foot { padding: var(--sv-space-6) 0 var(--sv-space-4); }
  .grid { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: var(--sv-space-6) 0; }
  .swatch { position: relative; }
  .remove {
    position: absolute; top: -5px; right: -5px; display: none;
    width: 12px; height: 12px; padding: 0; line-height: 10px; font-size: 10px;
    color: var(--sv-text-primary); background: var(--sv-surface-panel); border: var(--sv-border-1) solid var(--sv-rule-strong); cursor: pointer;
  }
  .swatch:hover .remove, .remove:focus-visible { display: block; }
  .library-pick { display: flex; align-items: center; gap: var(--sv-space-8); padding: var(--sv-space-8) var(--sv-space-12) var(--sv-space-4); }
  .credit { flex: none; color: var(--sv-text-muted); }
  .library { display: flex; align-items: center; gap: var(--sv-space-8); padding: var(--sv-space-2) var(--sv-space-12); }
  .lib-name { flex: 0 0 96px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chips { display: flex; flex: 1; flex-wrap: wrap; gap: 3px; min-width: 0; }
  .chip { width: 12px; height: 12px; box-shadow: 0 0 0 1px var(--sv-rule-strong), inset 0 0 0 1px var(--sv-overlay-light-soft); }
  .name {
    flex: 1 1 0; min-width: 0; height: 20px; padding: 0 var(--sv-space-6);
    font: inherit; color: var(--sv-text-primary); background: var(--sv-surface-field);
    border: var(--sv-border-1) solid var(--sv-rule-field); outline: none; box-sizing: border-box;
  }
  .name:focus { border-color: var(--sv-accent-fill); }
</style>
