<script lang="ts">
  import { setFormulaWhere, t } from '@svertik/ui';
  import { Button, Checkbox, IconButton, ParamList, ParamRow, Section, Tabs } from '@svertik/ui';
  import { effectDescriptions, importSVG, resolveParams, isNumericExpression, shapeRegistry, walkNodes, type ModifierInstance, type ParamSpec, type SceneNode } from '@svertik/engine';
  import { layerOf } from './layer-of';
  import { registry, shapeHolders, type Editor } from './editor.svelte';
  import NodeAttributes from './NodeAttributes.svelte';
  import VariableList from './VariableList.svelte';
  import ShapeValues from './ShapeValues.svelte';
  import InfoTip from './InfoTip.svelte';
  import RichText from './RichText.svelte';
  import { labelsOf } from './rich-text';
  import ThisValues from './ThisValues.svelte';
  import PresetStrip from './PresetStrip.svelte';
  import PatternGallery from './PatternGallery.svelte';
  import MeshField from './MeshField.svelte';
  import BakeField from './BakeField.svelte';
  import { categoryOf } from './command';

  let { editor, onreplace }: { editor: Editor; onreplace: () => void } = $props();
  let tab = $state('Params');
  let panel = $state<HTMLElement>();
  // When the selection changes: back to the top and to Params (otherwise a short panel could end up
  // out of view because of the previous scroll, or open on the Info tab).
  let shown: string | null = null;
  $effect(() => {
    const id = editor.selected;
    if (id === shown) return;
    shown = id;
    tab = 'Params';
    if (panel) panel.scrollTop = 0;
  });
  const m = $derived(editor.current);
  // The formula editor's title: Object › Parent effect › Effect › field.
  setFormulaWhere(() => {
    const label = (i: { type: string; name?: string } | null | undefined) => (i ? i.name || registry.get(i.type)?.label || i.type : '');
    return [editor.activeNode?.name ?? '', label(editor.currentParent), label(m)];
  });
  // Animation: the diamond of each effect parameter (a track on this effect of this object).
  const target = (param: string) => ({ node: editor.activeNode?.id ?? '', on: 'modifier' as const, modifier: m?.id, param });
  const keyOf = (param: string) => (void editor.time, void editor.animation?.tracks.length, editor.keyState(target(param)));
  const onkey = (param: string, step?: -1 | 1) => (step ? editor.stepKey([target(param)], step) : editor.toggleKey(target(param)));
  function numericProps(values?: Record<string, unknown>) {
    return Object.fromEntries(Object.entries(values ?? {}).flatMap(([key, value]) => {
      if (typeof value === 'number' && Number.isFinite(value)) return [[key, value]];
      if (isNumericExpression(value)) return [[key, value.fallback]];
      return [];
    }));
  }
  const incomingProps = $derived.by(() => {
    if (!m || !editor.scene || !editor.activeNode) return {};
    const owner = editor.activeNode;
    const nodePath: SceneNode[] = [];
    const findNode = (items: SceneNode[], ancestors: SceneNode[]): boolean => {
      for (const item of items) {
        if (item.id === owner.id) { nodePath.push(...ancestors, item); return true; }
        if (item.children?.length && findNode(item.children, [...ancestors, item])) return true;
      }
      return false;
    };
    findNode(editor.scene.objects, []);
    const values: Record<string, number> = {};
    for (const ancestor of nodePath.slice(0, -1)) Object.assign(values, numericProps(ancestor.props));
    if (owner.kind === 'shape') Object.assign(values, numericProps(owner.params));
    Object.assign(values, numericProps(owner.transform as Record<string, unknown>), numericProps(owner.opacity === undefined ? undefined : { opacity: owner.opacity }), numericProps(owner.props));

    const modifierPath: ModifierInstance[] = [];
    const findModifier = (items: ModifierInstance[], ancestors: ModifierInstance[]): boolean => {
      for (const item of items) {
        if (item.id === m.id) { modifierPath.push(...ancestors); return true; }
        if (item.children?.length && findModifier(item.children, [...ancestors, item])) return true;
      }
      return false;
    };
    findModifier(owner.stack, []);
    for (const parent of modifierPath) Object.assign(values, numericProps(parent.params), numericProps(parent.props));
    return values;
  });
  /** What an Each gives the formulas in it, the ones of any Clone (the rest are in the formula editor's suggestions). */
  const copyValues = $derived([
    { name: 'index', about: t('Its order, from 0') },
    { name: 'count', about: t('How many there are') },
    { name: 'row', about: t('Grid row, from 0') },
    { name: 'column', about: t('Grid column, from 0') },
    { name: 'u', about: t('Across, 0 to 1') },
    { name: 'v', about: t('Down, 0 to 1') },
    { name: 'distance', about: t('Centre 0, furthest 1') },
    { name: 'random', about: t('Its own, 0 to 1') },
    { name: 'x', about: t('Its centre, px') },
    { name: 'y', about: t('Its centre, px') },
  ]);
  const copyPropReference = (name: string) => copyReference(`props.${name}`);
  async function copyReference(reference: string) {
    try {
      await navigator.clipboard.writeText(reference);
      editor.notice = t('Copied {reference}', { reference });
    } catch {
      editor.notice = t('Use {reference} in a formula', { reference });
    }
  }
  function setModifierProp(name: string, value: unknown) { if (m) editor.setModifierProps(m.id, { ...(m.props ?? {}), [name]: value }); }
  function removeModifierProp(name: string) { if (m) { const props = { ...(m.props ?? {}) }; delete props[name]; editor.setModifierProps(m.id, props); } }
  function renameModifierProp(from: string, to: string) {
    if (m) editor.setModifierProps(m.id, Object.fromEntries(Object.entries(m.props ?? {}).map(([key, value]) => [key === from ? to : key, value])));
  }
  // What an object is, for parameters that take only some (`accepts`): `image`, an imported SVG holding a raster.
  const pictures = new Map<string, boolean>();
  const kindsOf = (n: SceneNode): string[] => {
    if (n.kind !== 'object' || !n.source) return [];
    let has = pictures.get(n.source);
    if (has === undefined) {
      try { has = importSVG(n.source).shapes.some((shape) => shape.image); } catch { has = false; }
      pictures.set(n.source, has);
    }
    return has ? ['image'] : [];
  };
  // For effects that use another object: all but the effect's owner.
  // Grouped by layer in the picker; the layers themselves are its headings, not choices.
  const layers = $derived(editor.scene ? layerOf(editor.scene.objects) : new Map<string, string>());
  const others = $derived(
    editor.scene ? [...walkNodes(editor.scene.objects)].map((x) => x.node).filter((n) => n.id !== editor.activeNode?.id && !(n.kind === 'group' && n.layer) && (!['gravity', 'physics'].includes(m?.type ?? '') || (n.kind !== 'effector' && ![...walkNodes([n])].some(({ node }) => node.id === editor.activeNode?.id) && ![...walkNodes(editor.activeNode ? [editor.activeNode] : [])].some(({ node }) => node.id === n.id)))).map((n) => ({ id: n.id, label: n.name, group: layers.get(n.id), kinds: kindsOf(n) })) : [],
  );
  const def = $derived(m ? registry.get(m.type) : undefined);
  /** Whether a parameter that only counts in space (`in3d`) has what it counts on before this effect. */
  const inSpace = (spec: ParamSpec) => !spec.in3d || (spec.in3d === 'flat' ? !m || editor.in3d(m.id) !== 'solid' : !!m && editor.in3d(m.id) === (spec.in3d === 'solid' ? 'solid' : 'cards'));
  // No group: at the top. With groups: collapsible sections, in schema order.
  const main = $derived(
    Object.entries(def?.params ?? {}).filter(
      ([name, s]) => !s.group && inSpace(s) && !(m?.type === 'gradient' && name === 'transform'),
    ),
  );
  const groups = $derived.by(() => {
    const out = new Map<string, [string, ParamSpec][]>();
    const visible = (spec: ParamSpec) => inSpace(spec) && (!spec.showIf || Object.entries(spec.showIf).every(([param, allowed]) => {
      const value = m?.params?.[param] ?? def?.params[param]?.default;
      return allowed.includes(String(value));
    }));
    for (const [name, spec] of Object.entries(def?.params ?? {})) if (spec.group && visible(spec)) out.set(spec.group, [...(out.get(spec.group) ?? []), [name, spec]]);
    // With a `mode`, groups named like another mode are hidden (Clone: Grid, Radial, Linear, Object).
    const mode = def?.params.mode ?? def?.params.kind;
    if (mode?.type === 'enum') {
      const current = String(m?.params?.mode ?? m?.params?.kind ?? mode.default);
      for (const g of [...out.keys()]) if (mode.options.includes(g.toLowerCase()) && g.toLowerCase() !== current) out.delete(g);
    }
    return [...out];
  });
  const schema = $derived(Object.entries(def?.params ?? {}) as [string, ParamSpec][]);
  // Mesh effects (Envelope's nine points, Perspective's four corners) are edited on a picture; their numbers
  // stay a click away.
  const MESH: Record<string, { kind: 'envelope' | 'perspective'; names: string[] }> = {
    envelope: { kind: 'envelope', names: ['p00', 'p10', 'p20', 'p01', 'p11', 'p21', 'p02', 'p12', 'p22'] },
    perspective: { kind: 'perspective', names: ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] },
  };
  const mesh = $derived(m ? MESH[m.type] : undefined);
  let meshNumbers = $state(false);
  const meshDefaults = $derived(Object.fromEntries((mesh?.names ?? []).map((n) => [n, (def?.params[n]?.default ?? [0, 0]) as [number, number]])));
  // Texture's patterns are chosen from pictures where the canvas paints with the GPU (without it they would all be plain).
  const patterns = $derived(m?.type === 'texture' && editor.canvasRenderer === 'gl');
  const mainShown = $derived(mesh && !meshNumbers ? main.filter(([name]) => !mesh.names.includes(name)) : patterns ? main.filter(([name]) => name !== 'pattern') : main);
  // Where a simulation is one of its own: not a Gravity that hands its pull to the group's Physics, nor one per element.
  const bakeable = $derived((m?.type === 'physics' || m?.type === 'gravity') && (!editor.currentParent || ['field', 'range', 'stagger'].includes(editor.currentParent.type))
    && !(m.type === 'gravity' && insidePhysics(editor.activeNode?.id)));
  function insidePhysics(id: string | undefined): boolean {
    for (const { node } of walkNodes(editor.scene?.objects ?? [])) if (node.kind === 'group' && node.id !== id && node.stack.some((s) => s.type === 'physics' && s.enabled !== false) && [...walkNodes(node.children)].some((x) => x.node.id === id)) return true;
    return false;
  }
  const help = $derived.by(() => {
    if (!m || !def) return '';
    if (editor.currentParent?.type === 'wiggle' && m.type === 'transform') return t('Wiggle rotates and scales around this Transform pivot. Drag the Pivot handle to change its center of action.');
    if (editor.currentParent?.type === 'step') return t('Per element: numbers grow ×1, ×2, ×3… Centers are each element’s own.');
    if (editor.currentParent?.type === 'stagger') return t('Per element: where it starts (In) or ends (Out). Centers are each element’s own.');
    if (editor.currentParent) return t('Per element: numbers go from their neutral value to this one, by how much the element is selected (0–1).');
    if (m.type === 'physics') return t('Simulates the children of this group as rigid bodies. Add Rigid Body to set initial velocity, spin, immovability or attraction. Add a hollow filled path as an immovable body to make an arena.');
    if (m.type === 'rigidbody') return t('Sets this child’s initial motion for a Physics group or Gravity. Immovable bodies stay fixed and can be used as colliders. In Physics, Attractor pulls other rigid bodies and receives their reaction unless Immovable is on. Absorption damps motion in its field so bodies can settle.');
    if (def.kind === 'filter') return t('Applies to the whole object, after its other effects, wherever it is in the stack. Drawn by the browser: a large or animated blur can be heavy on phones.');
    if (m.children) {
      if (m.type === 'each') return t('Applies nested effects to each element separately (Clone copies, letters, tiles…). Their formulas can read element.distance, element.u, element.index… A Shape inside rebuilds each copy with other values for the shape\'s own parameters.');
      if (m.type === 'step') return t('Applies nested modifiers to each element, stepping their numbers. Drop modifiers here or select Step and add.');
      if (m.type === 'stagger') return t('Each element makes its own transition, a little after the previous one. Animate Progress from 0 to 1. In starts with the nested effects; Out ends with them.');
      if (m.type === 'range') return t('Selects elements by order. Nested modifiers act on selected letters, words, lines, copies, tiles or pieces. Animate Offset to sweep.');
      return t('Selects elements by where they are. Nested modifiers act more near the field; move or animate it to sweep.');
    }
    return '';
  });
</script>

{#snippet meshEditor()}
  {#if m && mesh}
    <MeshField kind={mesh.kind} values={(m.params ?? {}) as Record<string, unknown>} defaults={meshDefaults} onchange={(name, value) => editor.setParam(name, value)} {keyOf} {onkey} />
    <div class="mesh-actions"><button type="button" class="mesh-toggle" aria-pressed={meshNumbers} onclick={() => (meshNumbers = !meshNumbers)}>{meshNumbers ? t('Hide values') : t('Show values')}</button></div>
  {/if}
{/snippet}

<section class="attrs" aria-label={t('Attributes')} bind:this={panel}>
  {#if m && def}
    <header>
      <h2>{m.name || def.label}</h2>
      <span class="meta">{editor.currentParent ? t('in {name}', { name: registry.get(editor.currentParent.type)?.label ?? '' }) : categoryOf(def)}</span>
      {#if help && editor.showInfo}<InfoTip text={help} />{/if}
      <IconButton icon="zero" label={t('Set values to zero')} onclick={() => editor.zero()} />
      <IconButton icon="dice" label={t('Randomize (R)')} onclick={() => editor.randomize()} />
    </header>
    <Tabs bind:value={tab} tabs={['Params', 'Info']}>
      {#snippet children(tab)}
        {#if tab === 'Params'}
          <div class="params">
            {#if editor.effectWarnings[m.id]}<p class="warning-note" role="status">{editor.effectWarnings[m.id]}</p>{/if}
            {#if editor.showPresets}<PresetStrip {editor} />{/if}
            {#if m.type === 'shapevalues'}
              {@const owner = editor.activeNode}
              {@const shapeDef = owner?.kind === 'shape' ? shapeRegistry.get(owner.shape) : undefined}
              <ShapeValues each={m.params ?? {}} schema={shapeDef?.params ?? {}} values={owner?.kind === 'shape' ? owner.params : {}} showInfo={editor.showInfo}
                problem={!shapeHolders.has(editor.currentParent?.type ?? '') ? t('Shape only works inside Each, Field, Range or Stagger.') : !shapeDef || owner?.kind !== 'shape' || owner.shape === 'text' || owner.shape === 'path' ? t('Shape works on shape objects (not Text or Path).') : undefined}
                onchange={(values) => editor.setFreeParams(m.id, values)} />
            {/if}
            {#if mesh?.kind === 'perspective'}{@render meshEditor()}{/if}
            {#if patterns}<PatternGallery {editor} value={String(m.params?.pattern ?? def.params.pattern?.default)} values={(m.params ?? {}) as Record<string, unknown>} onchange={(pattern) => { editor.setParam('pattern', pattern); editor.flush(); }} />{/if}
            <ParamList swatches={editor.docColors} params={mainShown} {schema} values={m.params} pickedPoint={editor.pickedPoint} onpickpoint={(i) => editor.pickPoint(i)} nodes={others} onselectnode={(id) => (editor.selected = id)} {keyOf} {onkey} onchange={(n, v) => editor.setParam(n, v)} />
            {#each groups as [group, entries] (group)}
              <!-- Advanced: rarely changed (an effect's own clock, its seed), so it starts folded. -->
              <Section title={group} open={group !== 'Advanced'}>
                {#if mesh?.kind === 'envelope' && group === 'Mesh'}{@render meshEditor()}{/if}
                {#if !(mesh?.kind === 'envelope' && group === 'Mesh') || meshNumbers}<ParamList swatches={editor.docColors} params={entries} {schema} values={m.params} pickedPoint={editor.pickedPoint} onpickpoint={(i) => editor.pickPoint(i)} nodes={others} onselectnode={(id) => (editor.selected = id)} {keyOf} {onkey} onchange={(n, v) => editor.setParam(n, v)} />{/if}
              </Section>
            {/each}
            {#if bakeable}{#key m.id}<BakeField {editor} id={m.id} />{/key}{/if}
            {#if m.type !== 'shapevalues'}<VariableList title={t('Props')} values={m.props ?? {}} namespace="props" prefix="prop" showInfo={editor.showInfo} reserved={Object.keys(m.params ?? {})}
              info={t('Custom numeric values are forwarded to nested modifiers. Formulas can map an incoming value with props.name; native modifier parameters do not pass through automatically.')}
              onchange={setModifierProp} onremove={removeModifierProp} onrename={renameModifierProp} />{/if}
            {#if m.type === 'simplify' && editor.canApplySimplify}
              <div class="actions boolean-path-actions">
                <Button label={t('Apply')} title={t('Write the simplified points into this Path and remove the effect; Undo restores it')} onclick={() => editor.applySimplify()} />
              </div>
            {/if}
            {#if m.type === 'boolean' && editor.activeNode?.kind === 'group'}
              <div class="actions boolean-path-actions">
                <Button label={t('To Path')} title={t('Destructively bake the Boolean result at this frame. Its source objects, effects and animation will be removed; Undo restores them.')} onclick={() => editor.booleanToPath()} />
              </div>
            {/if}
          </div>
        {:else}
          {@const about = effectDescriptions[m.type] ? t(effectDescriptions[m.type]!) : undefined}
          {#if about}<div class="about"><RichText text={about} labels={labelsOf(def.params ?? {})} /></div>{/if}
          <dl class="info" class:ruled={about}>
            <dt>{t('Type')}</dt><dd>{m.type}</dd>
            <dt>{t('Category')}</dt><dd>{categoryOf(def)}</dd>
            <dt>{t('Id')}</dt><dd>{m.id}</dd>
          </dl>
          {#if m.type === 'each' || editor.currentParent?.type === 'each'}
            <section class="incoming-info" aria-label={t('Values of each copy')}>
              <h3>{t('Values of each copy')}</h3>
              <p class="incoming-note">{m.type === 'each' ? t('For formulas of the effects inside this Each. Click one to copy it.') : t('For this effect’s formulas, inside the Each. Click one to copy it.')}</p>
              {#each copyValues as { name, about } (name)}
                <div class="incoming-row"><button class="prop-reference" type="button" title={t('Copy {reference}', { reference: `element.${name}` })} onclick={() => void copyReference(`element.${name}`)}>element.{name}</button><span>{about}</span></div>
              {/each}
            </section>
          {/if}
          <section class="incoming-info" aria-label={t('Values for formulas')}>
            <h3>{t('Values for formulas')}</h3>
            <ThisValues schema={def.params ?? {}} values={m.params} oncopied={(message) => (editor.notice = message)} />
          </section>
          {#if Object.keys(incomingProps).length}
            <section class="incoming-info" aria-label={t('Incoming props')}>
              <h3>{t('Incoming props')}</h3>
              {#each Object.entries(incomingProps) as [name, value] (name)}
                <div class="incoming-row"><button class="prop-reference" type="button" title={t('Copy {reference}', { reference: `props.${name}` })} onclick={() => void copyPropReference(name)}>props.{name}</button><span>{value}</span></div>
              {/each}
            </section>
          {/if}
          <div class="actions">
            <Button label={t('Reset')} onclick={() => editor.reset()} />
            <Button label={t('Remove')} onclick={() => editor.remove()} />
          </div>
        {/if}
      {/snippet}
    </Tabs>
  {:else if editor.currentNode}
    {#key editor.currentNode.id}<NodeAttributes {editor} node={editor.currentNode} {onreplace} />{/key}
  {:else if editor.scene}
    <p class="empty">{t('Select an object or modifier to edit its parameters. Document settings are in the Document tab.')}</p>
  {/if}
</section>

<style>
  .mesh-actions { display: flex; justify-content: center; padding: 0 var(--sv-space-8) var(--sv-space-8); }
  .mesh-toggle { height: 20px; padding: 0 var(--sv-space-6); font: inherit; font-size: var(--sv-font-size-10); color: var(--sv-text-secondary); background: none; border: var(--sv-border-1) solid var(--sv-rule-default); border-radius: 0; cursor: pointer; }
  .mesh-toggle:hover { color: var(--sv-text-primary); border-color: var(--sv-text-muted); }
  /* (Room under the last control: it never sits on the panel's edge.) */
  .attrs { flex: 1; min-height: 0; overflow-y: auto; padding-bottom: var(--sv-space-12); }
  header { display: flex; align-items: center; justify-content: space-between; gap: var(--sv-space-8); height: 28px; padding: 0 var(--sv-space-4) 0 var(--sv-space-12); }
  /* The effect's name and its tabs stay in sight while its values scroll under them. */
  .attrs > header { position: sticky; top: 0; z-index: 6; background: var(--sv-surface-panel); }
  .attrs > :global(.sv-tabs > .sv-tabs-list) { position: sticky; top: 28px; z-index: 6; background: var(--sv-surface-panel); }
  .meta { margin-left: auto; }
  h2 { margin: 0; font-size: var(--sv-font-size-11); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .meta { color: var(--sv-text-muted); font-size: var(--sv-font-size-10); }
  .params { padding: var(--sv-space-6) 0 var(--sv-space-8); }
  .info { display: grid; grid-template-columns: 100px 1fr; gap: var(--sv-space-6) var(--sv-space-8); margin: 0; padding: var(--sv-space-12); }
  .info dt { color: var(--sv-text-secondary); text-align: left; }
  .info dd { margin: 0; color: var(--sv-text-primary); }
  .about { padding: var(--sv-space-12); }
  .info.ruled { margin: 0 var(--sv-space-12); padding: var(--sv-space-12) 0; border-top: var(--sv-border-1) solid var(--sv-rule-default); }
  .incoming-info { margin: 0; padding: 0 var(--sv-space-12) var(--sv-space-12); }
  .incoming-note { margin: 0 0 var(--sv-space-6); color: var(--sv-text-muted); font-size: var(--sv-font-size-10); }
  .incoming-info h3 { margin: var(--sv-space-4) 0 var(--sv-space-8); padding-top: var(--sv-space-8); color: var(--sv-text-secondary); border-top: var(--sv-border-1) solid var(--sv-rule-default); font: inherit; }
  .incoming-row { display: flex; justify-content: space-between; gap: var(--sv-space-8); min-height: 20px; align-items: center; }
  .incoming-row span { color: var(--sv-text-primary); text-align: right; }
  .prop-reference { padding: 0; color: var(--sv-accent-text); background: transparent; border: 0; font: inherit; text-align: left; cursor: copy; }
  .prop-reference:hover { color: var(--sv-text-primary); text-decoration: underline; }
  .actions { display: flex; flex-wrap: wrap; gap: var(--sv-space-8); padding: 0 var(--sv-space-8) var(--sv-space-12) 120px; }
  .boolean-path-actions { margin-top: var(--sv-space-12); }
  .empty { margin: 0; padding: var(--sv-space-12); color: var(--sv-text-muted); font-size: var(--sv-font-size-11); line-height: 1.5; }
  /* A limit the effect hit (the same text as the mark on its row). */
  .warning-note { margin: var(--sv-space-8); padding: var(--sv-space-6) var(--sv-space-8); background: color-mix(in srgb, var(--sv-signal-warning) 12%, transparent); color: var(--sv-text-primary); font-size: var(--sv-font-size-11); line-height: 1.4; }
</style>
