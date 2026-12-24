<script lang="ts">
  import PresetStrip from './PresetStrip.svelte';
  import { setFormulaWhere, t } from '@svertik/ui';
import { variableUses, BLEND_MODES, EASES, mouseParams, apply, compositionParams, hasTextExpressions, isNumericExpression, isRangedVariable, shapeRegistry, walkNodes, type Ease, type ParamSpec, type SceneNode, DEFAULT_DURATION } from '@svertik/engine';
  import { placementOf } from './placement';
  import FontField from './FontField.svelte';
  import VariableList from './VariableList.svelte';
  import { showUse } from './variable-uses';
  import InfoTip from './InfoTip.svelte';
  import ThisValues from './ThisValues.svelte';
  import NodeFormula from './NodeFormula.svelte';
  import ImageAdjust from './ImageAdjust.svelte';
  import { AngleDial, Button, Checkbox, ColorField, IconButton, NodeTargets, NumberField, ParamList, ParamRow, PointField, PointPad, Section, Segmented, Select, Slider, groupOptions } from '@svertik/ui';
  import { layerOf } from './layer-of';
  import { PRESETS, locateNode, registry, type Editor } from './editor.svelte';

  interface Props {
    editor: Editor;
    node: SceneNode;
    onreplace: () => void;
  }
  let { editor, node, onreplace }: Props = $props();
  setFormulaWhere(() => [node.name]);
  const p = $derived(placementOf(node));
  // Placement values may hold formulas: those show as formulas, not as numbers.
  // The camera stands Perspective × the document's longer side away: as a lens in mm on a 36 mm wide frame filling the document's width.
  const lensFactor = $derived.by(() => { const d = editor.scene?.document; return d?.width && d?.height ? (36 * Math.max(d.width, d.height)) / d.width : 36; });
  const raw = $derived({ x: node.transform?.x, y: node.transform?.y, scale: node.transform?.scale, rotation: node.transform?.rotation, z: node.transform?.z, rotateX: node.transform?.rotateX, rotateY: node.transform?.rotateY, perspective: node.transform?.perspective, focus: node.transform?.focus, aperture: node.transform?.aperture, opacity: node.opacity } as Record<string, unknown>);
  const formulaOf = (key: string) => (isNumericExpression(raw[key]) ? (raw[key] as { $expr: string; fallback: number }) : null);
  const setFormula = (key: 'z' | 'rotateX' | 'rotateY' | 'perspective' | 'focus' | 'aperture' | 'x' | 'y' | 'scale' | 'rotation' | 'opacity') => (next: unknown) => editor.setNodeFormula(node.id, key, next);
  const hasFormula = (pair: unknown) => Array.isArray(pair) && pair.some(isNumericExpression);
  const asFormula = (value: number) => ({ $expr: String(value), fallback: value });
  // ƒx on a plain number: turns it into a formula that starts as that number (scene.time * 90 makes it spin).
  const toFormula = (key: 'z' | 'rotateX' | 'rotateY' | 'perspective' | 'focus' | 'aperture' | 'scale' | 'rotation' | 'opacity', label: string, value: number) => ({
    label: t('Use an expression for {name}', { name: label }),
    title: t('Use an expression with scene variables'),
    onclick: () => editor.setNodeFormula(node.id, key, { $expr: String(value), fallback: value }),
  });
  // A camera's movements, as formulas on its placement (a preset is a start: its formulas can be edited after).
  const CAMERA_PRESETS: { name: string; values: Partial<Record<'x' | 'y' | 'scale' | 'rotation', string>> }[] = [
    { name: t('Still'), values: {} },
    { name: t('Push in'), values: { scale: '1 / lerp(1, 1.6, easeInOut(scene.time / 8))' } },
    { name: t('Pull out'), values: { scale: '1 / lerp(1.6, 1, easeInOut(scene.time / 8))' } },
    { name: t('Handheld'), values: { x: 'noise(scene.time * 0.4, 1) * 14', y: 'noise(scene.time * 0.4, 2) * 10', rotation: 'noise(scene.time * 0.3, 3) * 1.2' } },
    { name: t('Earthquake'), values: { x: 'noise(scene.time * 14, 1) * 12', y: 'noise(scene.time * 14, 2) * 12', rotation: 'noise(scene.time * 10, 3) * 1.5' } },
    { name: t('Pan'), values: { x: 'sin(scene.time * 0.4) * 160' } },
    { name: t('Drift'), values: { x: 'cos(scene.time * 0.25) * 90', y: 'sin(scene.time * 0.25) * 50', scale: '1 / (1.15 + 0.05 * sin(scene.time * 0.2))' } },
    { name: t('Breathe'), values: { scale: '1 / (1 + 0.06 * sin(scene.time * 1.2))' } },
    { name: t('Dutch tilt'), values: { rotation: 'sin(scene.time * 0.5) * 6', scale: '1 / 1.12' } },
    { name: t('Spin'), values: { rotation: 'scene.time * 12', scale: '1 / 1.5' } },
  ];
  let positionSpace = $state<'local' | 'world'>('local');
  const parentInfo = $derived.by(() => {
    const parent = editor.scene ? locateNode(editor.scene.objects, node.id)?.parent : null;
    return parent ? editor.infos.get(parent.id) : undefined;
  });
  const receivedProps = $derived.by(() => {
    if (!editor.scene) return {};
    const path: SceneNode[] = [];
    const find = (items: SceneNode[], ancestors: SceneNode[]): boolean => {
      for (const item of items) {
        if (item.id === node.id) { path.push(...ancestors); return true; }
        if (item.children?.length && find(item.children, [...ancestors, item])) return true;
      }
      return false;
    };
    find(editor.scene.objects, []);
    const parent = path[path.length - 1];
    const inherited: Record<string, unknown> = {};
    for (const ancestor of path.slice(0, -1)) Object.assign(inherited, ancestor.props ?? {});
    if (!parent) return inherited;
    const native = parent.kind === 'shape' ? parent.params : {};
    return { ...native, ...(parent.transform ?? {}), ...(parent.opacity === undefined ? {} : { opacity: parent.opacity }), ...inherited, ...(parent.props ?? {}) };
  });
  function setCustomProp(name: string, value: unknown) { editor.setNodeProps(node.id, { ...(node.props ?? {}), [name]: value }); }
  function removeCustomProp(name: string) { const props = { ...(node.props ?? {}) }; delete props[name]; editor.setNodeProps(node.id, props); }
  function renameCustomProp(from: string, to: string) {
    editor.setNodeProps(node.id, Object.fromEntries(Object.entries(node.props ?? {}).map(([key, value]) => [key === from ? to : key, value])));
  }
  const reservedProps = $derived([
    ...Object.keys(receivedProps),
    ...(node.kind === 'shape' ? Object.keys(node.params) : []),
    ...Object.keys(node.transform ?? {}),
  ]);
  const nodeHelp = $derived(node.kind === 'group' && node.composition
    ? t('A nested scene with its own timeline. Open it to edit its objects; Release composition transfers its contents, animation and interactions here.')
    : node.kind === 'camera'
    ? t('Draws nothing. Its layer is seen through it: X and Y where it looks, Rotation its turn, Scale the size of its frame (0.5: zoomed in twice). Animate it as any object. Follow another camera for parallax.')
    : node.kind === 'effector'
    ? t('Draws nothing. Its effects are appended to each target’s own stack and apply separately. Delay offsets their animation.')
    : node.kind === 'instance'
    ? t('A live copy of the original with its own position and effects. Changes to the original appear here too.')
    : node.kind === 'group'
    ? node.stack.some((m) => m.type === 'physics')
      ? t('Physics on this group simulates its children together. Add Rigid Body to set initial motion or make an immovable collider.')
      : t('Effects on a group apply to all its children together; Step treats each child as an element. Blend applies to each child.')
    : t('Effects below apply only to this object. Drag it on the canvas to move it.'));
  const shownPosition = $derived.by((): [number, number] => {
    const point = positionSpace === 'world' && parentInfo ? apply(parentInfo.matrix, [p.x, p.y]) : [p.x, p.y];
    return [point[0]!, point[1]!];
  });
  function setPosition(position: [number, number]) {
    editor.setNodePosition(node.id, position, positionSpace);
  }
  function setShapeParam(name: string, value: unknown) {
    if (node.kind === 'shape' && node.shape === 'rectangle' && name === 'linkCorners') {
      if (value) editor.setShapeParams(node.id, { radius: node.params.radiusTopLeft ?? node.params.radius ?? 0, linkCorners: true });
      else {
        // As stored (px or a percentage): copying keeps the unit.
        const radius = node.params.radius ?? 0;
        editor.setShapeParams(node.id, {
          radiusTopLeft: radius,
          radiusTopRight: radius,
          radiusBottomRight: radius,
          radiusBottomLeft: radius,
          linkCorners: false,
        });
      }
      return;
    }
    editor.setShapeParam(node.id, name, value);
  }
  // The slider widens by octaves so it stays useful at large scales.
  const scaleSliderMax = $derived(p.scale <= 16 ? 16 : 2 ** (Math.floor(Math.log2(p.scale)) + 1));
  const kindLabel = $derived(node.kind === 'group' ? node.composition ? 'composition' : `group · ${node.children.length}` : node.kind === 'shape' ? `${node.shape}` : node.kind === 'instance' ? node.mouse ? 'mouse instance' : node.random ? 'random instance' : 'instance' : node.kind === 'effector' ? `effector · ${node.targets.length}` : node.kind === 'camera' ? 'camera' : 'object');
  // Imported objects: how many shapes their SVG has (to expand it into one object per shape).
  const shapes = $derived(node.kind === 'object' ? editor.shapeCount(node.source) : 0);
  // Instance: of which object (any but itself).
  const others = $derived(editor.scene ? [...walkNodes(editor.scene.objects)].map((x) => x.node).filter((n) => n.id !== node.id && !(n.kind === 'group' && n.layer)) : []);
  // Object pickers group their choices under the layer of each object.
  const layers = $derived(editor.scene ? layerOf(editor.scene.objects) : new Map<string, string>());
  // What a 3D camera can focus on: the objects it sees.
  const isLight = $derived(node.kind === 'shape' && node.shape === 'light');
  const focusable = $derived(node.kind === 'camera' ? others.filter((n) => n.kind !== 'camera' && n.kind !== 'effector' && editor.camera3dOf(n.id)?.id === node.id) : []);
  const sources = $derived(others.filter((n) => n.kind !== 'effector' && !(n.kind === 'instance' && n.mouse)).map((n) => ({ id: n.id, label: n.name, group: layers.get(n.id) })));
  const original = $derived(node.kind === 'instance' ? others.find((n) => n.id === node.of) : undefined);
  // An instance gives its own values for the props its original declares (the original is made again with them).
  const declared = $derived(node.kind === 'instance' && !node.mouse && !node.random ? (original?.props ?? {}) : {});
  const declaredNames = $derived(Object.keys(declared));
  const given = $derived(declaredNames.filter((name) => node.props && name in node.props));
  /** Each declared prop as this instance has it: its own value (a number keeps the original's range), or the original's. */
  const declaredValues = $derived(Object.fromEntries(declaredNames.map((name) => {
    const from = declared[name], own = node.props?.[name];
    if (own === undefined) return [name, from];
    return [name, typeof own === 'number' && isRangedVariable(from) ? { ...from, value: own } : own];
  })));
  function setDeclaredProp(name: string, value: unknown) { setCustomProp(name, isRangedVariable(value) ? value.value : value); }
  const ownProps = $derived(Object.fromEntries(Object.entries(node.props ?? {}).filter(([name]) => !declaredNames.includes(name))));
  // Primitives: their parameters (shape ones at the top; style, in its section).
  const shapeDef = $derived(node.kind === 'shape' ? shapeRegistry.get(node.shape) : undefined);
  const shapeMain = $derived(Object.entries(shapeDef?.params ?? {}).filter(([n, s]) => !s.group && s.type !== 'path' && n !== 'text' && (n !== 'updateRate' || (node.kind === 'shape' && node.shape === 'text' && hasTextExpressions(node.params.text)))));
  const shapeGenerator = $derived([
    ...Object.entries(shapeDef?.params ?? {}).filter(([n]) => shapeDef?.timeDriven && (n === 'fill' || n === 'direction')),
    ...Object.entries(shapeDef?.params ?? {}).filter(([n, s]) => s.group === 'Generator' && n !== 'direction'),
  ]);
  // A 3D shape's view: how it is turned and seen, and how much the light shades it.
  const shapeView = $derived(Object.entries(shapeDef?.params ?? {}).filter(([, s]) => s.group === 'View' || s.group === 'Light'));
  const mouseFields = Object.entries(mouseParams).flatMap<[string, ParamSpec]>(([name, spec]) => name === 'offset'
    ? [['offsetX', { type: 'number', default: 0, step: 1, label: t('Offset X'), unit: 'px' }], ['offsetY', { type: 'number', default: 0, step: 1, label: t('Offset Y'), unit: 'px' }]]
    : [[name, spec]]);
  const mouseValues = $derived(node.kind === 'instance' && node.mouse ? {
    ...node.mouse, offsetX: (node.mouse.offset as unknown[] | undefined)?.[0] ?? 0, offsetY: (node.mouse.offset as unknown[] | undefined)?.[1] ?? 0,
  } : {});
  function setMouseField(name: string, value: unknown) {
    if (node.kind !== 'instance' || !node.mouse) return;
    if (name === 'offsetX' || name === 'offsetY') {
      const offset = Array.isArray(node.mouse.offset) ? [...node.mouse.offset] : [0, 0];
      offset[name === 'offsetX' ? 0 : 1] = value;
      editor.setMouseParam(node.id, 'offset', offset);
    } else editor.setMouseParam(node.id, name, value);
  }
  const ACTIONS = [
    { value: 'tween', label: t('Change a value') },
    { value: 'play', label: t('Play the timeline') },
    { value: 'seed', label: t('New seed') },
    { value: 'toggle', label: t('Toggle an effect') },
  ] as const;
  // Animation: diamonds for the primitive's parameters and the placement.
  /** A camera's zoom: its frame's scale the other way round (Zoom 4: a frame a quarter as large). */
  const changeZoom = (zoom: number) => editor.setNode(node.id, 'scale', 1 / Math.min(100, Math.max(0.01, zoom)));
  function changeScale(value: number) {
    if (editor.selectedNodes.length > 1) editor.scaleSelection(Math.max(0.01, value) / (p.scale || 1));
    else editor.setNode(node.id, 'scale', value);
  }
  const shapeKey = (param: string) => (void editor.time, void editor.animation?.tracks.length, editor.keyState({ node: node.id, on: 'shape', param }));
  const nodeKey = (param: string) => (void editor.time, void editor.animation?.tracks.length, editor.keyState({ node: node.id, on: 'node', param }));
  /** A diamond of the object's own values; with `step`, its arrow to the key before or after. */
  const toggleNode = (step: -1 | 1 | undefined, ...params: string[]) => {
    if (step) return editor.stepKey(params.map((param) => ({ node: node.id, on: 'node' as const, param })), step);
    for (const param of params) editor.toggleKey({ node: node.id, on: 'node', param });
  };
  const toggleShape = (param: string, step?: -1 | 1) => (step ? editor.stepKey([{ node: node.id, on: 'shape', param }], step) : editor.toggleKey({ node: node.id, on: 'shape', param }));
  // Position: one track for x and y (its keys draw a curved path); an older scene's separate x/y tracks still work.
  const separate = () => nodeKey('x') !== 'none' || nodeKey('y') !== 'none';
  const positionKey = () => (separate() && nodeKey('position') === 'none' ? (nodeKey('x') === 'key' || nodeKey('y') === 'key' ? 'key' : 'animated') : nodeKey('position'));
  /** How the position is animated: one curved path, separate x/y tracks, or not at all. */
  const positionPath = () => (nodeKey('position') !== 'none' ? 'curve' : separate() ? 'separate' : 'none');
  const togglePosition = (step?: -1 | 1) => (separate() && nodeKey('position') === 'none' ? toggleNode(step, 'x', 'y') : toggleNode(step, 'position'));
  // Fill and stroke are edited on the rail (bottom left); the rest of the style here.
  const styleParams = $derived(Object.entries(shapeDef?.params ?? {}).filter(([n, s]) => s.group === 'Style' && n !== 'fillColor' && n !== 'strokeColor' && !(shapeDef?.timeDriven && n === 'fill')));
  // The stroke's own options (those shown only while Stroke is on) get a section of their own, Stroke,
  // which appears when it is switched on; the switch stays in Style.
  const strokeOnly = (spec: { showIf?: Record<string, readonly string[]> }) => !!spec.showIf?.stroke;
  const shapeStyle = $derived(styleParams.filter(([, s]) => !strokeOnly(s as never)));
  const shapeStroke = $derived(styleParams.filter(([, s]) => strokeOnly(s as never)));
  const stroked = $derived(node.kind === 'shape' && (!!shapeDef?.fixedStroke || (node.params.stroke ?? shapeDef?.params.stroke?.default) === true));
  // Typography first, followed by layout; text playback is the final advanced section.
  const isText = $derived(node.kind === 'shape' && node.shape === 'text');
  const beforeFont = $derived(isText ? [] : shapeMain);
  const afterFont = $derived(isText ? ['size'].flatMap(name => shapeMain.filter(([n]) => n === name)) : []);
  const textLayout = $derived(isText ? ['align', 'tracking', 'lineHeight', 'anchor'].flatMap(name => shapeMain.filter(([n]) => n === name)) : []);
  const textUpdate = $derived(isText ? shapeMain.filter(([n]) => n === 'updateRate') : []);

</script>

<header>
  <input
    class="name"
    value={node.name}
    aria-label={t('Name')}
    spellcheck="false"
    onchange={(e) => editor.setNode(node.id, 'name', e.currentTarget.value, true)}
    onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
  />
  <span class="meta">{kindLabel}</span>
  <InfoTip text={nodeHelp} visible={editor.showInfo} />
  {#if node.kind === 'shape' && shapeDef?.timeDriven}
    <IconButton icon="zero" label={t('Set generator values to zero')} onclick={() => editor.zeroShape(node.id)} />
    <IconButton icon="dice" label={t('Randomize generator values')} onclick={() => editor.randomizeShape(node.id)} />
  {/if}
</header>
<div class="params">
  {#if node.kind === 'shape' && shapeDef?.timeDriven && editor.showPresets}<PresetStrip {editor} shape />{/if}
  {#if editor.selectedNodes.length > 1}<InfoTip text={t('{count} selected. Scale applies to all around their shared center.', { count: editor.selectedNodes.length })} visible={editor.showInfo} />{/if}
  {#if node.kind === 'group' && node.composition}
    <Section title={t('Composition')}>
      {@const clock = node.composition.params?.time}
      {@const timeKey = editor.keyState({ node: node.id, on: 'composition', param: 'time' }) === 'key' ? t('Remove time key') : editor.track({ node: node.id, on: 'composition', param: 'time' }) ? t('Add time key') : t('Animate time')}
      <!-- In the field column, one line each: they never wrap, and a label too long for a narrow panel ends in "…". -->
      <ParamRow label="">
        <div class="row-buttons">
          <Button class="row-button" label={t('Open composition')} title={t('Open composition')} onclick={() => editor.openComposition(node.id)} />
          <div class="row-buttons-pair">
            <Button class="row-button" label={timeKey} title={timeKey} onclick={() => editor.toggleCompositionKey(node.id, 'time')} />
            <Button class="row-button" label={t('Follow scene time')} title={t('Follow scene time')} disabled={clock === undefined || (isNumericExpression(clock) && clock.$expr.trim() === 'scene.time')} onclick={() => editor.setCompositionParam(node.id, 'time', { $expr: 'scene.time', fallback: 0 })} />
          </div>
        </div>
      </ParamRow>
      <ParamList params={Object.entries(compositionParams)} values={{ time: { $expr: 'scene.time', fallback: 0 }, ...node.composition.params }} keyOf={(param) => (void editor.time, void editor.animation?.tracks.length, editor.keyState({ node: node.id, on: 'composition', param }))} onkey={(param) => editor.toggleCompositionKey(node.id, param)} onchange={(name, value) => editor.setCompositionParam(node.id, name, value)} />
      <ParamRow label={t('Clock signal')}>
        <Select value={node.composition.modulation?.type ?? 'none'} options={['none', 'oscillate', 'wiggle', 'pulse', 'shake']} label={t('Clock signal')} onchange={(type) => editor.setClockModulator(node.id, type)} />
      </ParamRow>
      {#if node.composition.modulation}
        {@const signal = node.composition.modulation}
        <Section title={t('Clock signal · seconds')}>
          <ParamList params={Object.entries(registry.get(signal.type)!.params).filter(([name]) => !['perElement', 'elementPhase', 'elementDelay'].includes(name))} values={signal.params} onchange={(name, value) => editor.setClockSignalParam(node.id, name, value)} />
        </Section>
      {/if}
      {#if node.composition.scene.animation?.markers?.length}
        <ParamRow label={t('From marker')}>
          <Select value="—" options={['—', ...node.composition.scene.animation.markers.map((m, i) => `${i + 1}. ${m.name}`)]} label={t('Start from marker')} onchange={(name) => {
            const marker = node.kind === 'group' && node.composition?.scene.animation?.markers?.[parseInt(name, 10) - 1];
            if (marker) editor.setCompositionParam(node.id, 'offset', marker.t);
          }} />
        </ParamRow>
      {/if}
    </Section>
  {/if}
  {#if node.kind === 'instance'}
    <Section title={node.mouse ? "Mouse Instance" : node.random ? t('Random Instance') : "Instance"}>
      {#if node.random}
        <NodeTargets value={node.random.targets} nodes={sources} onadd={(id) => editor.setRandomInstance(node.id, 'targets', [...node.random!.targets, id])} onremove={(id) => editor.setRandomInstance(node.id, 'targets', node.random!.targets.filter(target => target !== id))} onselect={(id) => (editor.selected = id)} />
        <ParamList params={[["seed", { type: 'seed', default: 1, label: 'Seed' }]]} values={{ seed: node.random.seed ?? 1 }} onchange={(_key, value) => editor.setRandomInstance(node.id, 'seed', value)} />
        <p class="note random-help">{t('Each Clone copy chooses a target. Seed keeps the choices reproducible.')}</p>
      {:else}
      <ParamRow label={t('Of')} info={node.of && !original ? t('The original no longer exists. Pick another one.') : undefined} showInfo={editor.showInfo}>
        <Select
          value={original ? original.id : ''}
          options={[{ value: '', label: '—' }, ...groupOptions(sources)]}
          label={t('Of')}
          onchange={(id) => editor.setInstanceOf(node.id, id)}
        />
      </ParamRow>
      {/if}
      {#if node.mouse}
        <ParamList params={mouseFields} values={mouseValues} nodes={sources} onselectnode={(id) => (editor.selected = id)} onchange={setMouseField} />
        <p class="note mouse-help">{t('Generate copies on the canvas in Play. Target restricts input to its closed shape, even when hidden. Each copy starts its animation at zero. Life 0 keeps copies until the limit replaces the oldest.')}</p>
      {/if}
      {#if original}
        <div class="actions">
          <Button label={t('Select original')} onclick={() => (editor.selected = original.id)} />
          <Button label={original.visible === false ? t('Show original') : t('Hide original')} title={t('A hidden original still feeds its instances: use it as a master.')} onclick={() => editor.setNode(original.id, 'visible', original.visible === false, true)} />
        </div>
      {/if}
    </Section>
  {/if}
  {#if node.kind === 'camera'}
    <Section title={t('Camera')}>
      <ParamRow label={t('Preset')} for="cam-preset">
        <Select value="" options={[{ value: '', label: t('Choose…') }, ...CAMERA_PRESETS.map((c, i) => ({ value: String(i), label: c.name }))]} label={t('Preset')} onchange={(v) => { const c = CAMERA_PRESETS[Number(v)]; if (v !== '' && c) editor.applyCameraPreset(node.id, c.values); }} />
      </ParamRow>
      <ParamRow label={t('3D')} for="cam-3d">
        <Checkbox id="cam-3d" checked={editor.is3d(node)} label={t('3D')} onchange={(v) => editor.setCamera3d(node.id, v)} />
        {#if editor.showInfo}<InfoTip text={t('The solids of its layer share one space and cut each other, its objects have a Z, and the camera can go round them.')} />{/if}
      </ParamRow>
      {#if editor.is3d(node)}
      <ParamRow label={t('Rotate X')} for="cam-rx" keyState={nodeKey('rotateX')} onkey={(step) => toggleNode(step, 'rotateX')} scrub={formulaOf('rotateX') ? undefined : { value: p.rotateX ?? 0, step: 1, onchange: (v) => editor.setNode(node.id, 'rotateX', v) }}>
        {#if formulaOf('rotateX')}<NodeFormula label={t('Rotate X')} value={formulaOf('rotateX')!} onchange={setFormula('rotateX')} />{:else}
        <NumberField id="cam-rx" value={p.rotateX ?? 0} step={1} unit="°" trailingAction={toFormula('rotateX', t('Rotate X'), p.rotateX ?? 0)} onchange={(v) => editor.setNode(node.id, 'rotateX', v)} />
        <AngleDial value={p.rotateX ?? 0} label={t('Rotate X')} onchange={(v) => editor.setNode(node.id, 'rotateX', v)} />{/if}
      </ParamRow>
      <ParamRow label={t('Rotate Y')} for="cam-ry" keyState={nodeKey('rotateY')} onkey={(step) => toggleNode(step, 'rotateY')} scrub={formulaOf('rotateY') ? undefined : { value: p.rotateY ?? 0, step: 1, onchange: (v) => editor.setNode(node.id, 'rotateY', v) }}>
        {#if formulaOf('rotateY')}<NodeFormula label={t('Rotate Y')} value={formulaOf('rotateY')!} onchange={setFormula('rotateY')} />{:else}
        <NumberField id="cam-ry" value={p.rotateY ?? 0} step={1} unit="°" trailingAction={toFormula('rotateY', t('Rotate Y'), p.rotateY ?? 0)} onchange={(v) => editor.setNode(node.id, 'rotateY', v)} />
        <AngleDial value={p.rotateY ?? 0} label={t('Rotate Y')} onchange={(v) => editor.setNode(node.id, 'rotateY', v)} />{/if}
      </ParamRow>
      <ParamRow label={t('Focal length')} for="cam-persp" keyState={nodeKey('perspective')} onkey={(step) => toggleNode(step, 'perspective')} scrub={formulaOf('perspective') ? undefined : { value: p.perspective ?? 3, step: 1 / lensFactor, min: 0.1, onchange: (v) => editor.setNode(node.id, 'perspective', v) }}>
        {#if formulaOf('perspective')}<NodeFormula label={t('Focal length')} value={formulaOf('perspective')!} onchange={setFormula('perspective')} />{:else}
        <NumberField id="cam-persp" value={p.perspective ?? 3} step={1 / lensFactor} min={0.1} max={20} factor={lensFactor} unit="mm" trailingAction={toFormula('perspective', t('Focal length'), p.perspective ?? 3)} onchange={(v) => editor.setNode(node.id, 'perspective', v)} />
        <Slider value={p.perspective ?? 3} min={0.1} max={20} step={0.01} curve="quadratic" label={t('Focal length')} onchange={(v) => editor.setNode(node.id, 'perspective', v)} />{/if}
        {#if editor.showInfo}<InfoTip text={t('As a lens on a camera whose frame is 36 mm wide: 14 mm is wide and bends the space, 85 mm and more flattens it.')} />{/if}
      </ParamRow>
      <ParamRow label={t('Aperture')} for="cam-aperture" keyState={nodeKey('aperture')} onkey={(step) => toggleNode(step, 'aperture')} scrub={formulaOf('aperture') ? undefined : { value: p.aperture ?? 0, step: 0.1, min: 0, onchange: (v) => editor.setNode(node.id, 'aperture', v) }}>
        {#if formulaOf('aperture')}<NodeFormula label={t('Aperture')} value={formulaOf('aperture')!} onchange={setFormula('aperture')} />{:else}
        <NumberField id="cam-aperture" value={p.aperture ?? 0} step={0.1} min={0} unit="px" trailingAction={toFormula('aperture', t('Aperture'), p.aperture ?? 0)} onchange={(v) => editor.setNode(node.id, 'aperture', v)} />
        <Slider value={p.aperture ?? 0} min={0} max={40} step={0.1} curve="quadratic" label={t('Aperture')} onchange={(v) => editor.setNode(node.id, 'aperture', v)} />{/if}
        {#if editor.showInfo}<InfoTip text={t('Depth of field: how many px of blur for every 100 px an object stands in front of or behind the focus. 0: everything is sharp. Only with WebGPU.')} />{/if}
      </ParamRow>
      {#if formulaOf('aperture') || (p.aperture ?? 0) > 0}
      <ParamRow label={t('Focus on')} for="cam-focus-on">
        <Select value={node.focusOn ?? ''} options={[{ value: '', label: t('None') }, ...focusable.map((n) => ({ value: n.id, label: n.name }))]} label={t('Focus on')} onchange={(v) => editor.setCameraFocus(node.id, String(v))} />
      </ParamRow>
      <ParamRow label={t('Focus')} for="cam-focus" keyState={nodeKey('focus')} onkey={(step) => toggleNode(step, 'focus')} scrub={formulaOf('focus') ? undefined : { value: p.focus ?? 0, step: 1, onchange: (v) => editor.setNode(node.id, 'focus', v) }}>
        {#if formulaOf('focus')}<NodeFormula label={t('Focus')} value={formulaOf('focus')!} onchange={setFormula('focus')} />{:else}
        <NumberField id="cam-focus" value={p.focus ?? 0} step={1} unit="px" trailingAction={toFormula('focus', t('Focus'), p.focus ?? 0)} onchange={(v) => editor.setNode(node.id, 'focus', v)} />
        <Slider value={p.focus ?? 0} min={-1000} max={1000} step={1} label={t('Focus')} onchange={(v) => editor.setNode(node.id, 'focus', v)} />{/if}
        {#if editor.showInfo}<InfoTip text={t('What is sharp: px towards the viewer from what the camera looks at, or from the object in Focus on.')} />{/if}
      </ParamRow>
      {/if}
      {/if}
      <ParamRow label={t('Follow')} for="cam-follow">
        <Select value={node.follow ?? ''} options={[{ value: '', label: t('None') }, ...others.filter((n) => n.kind === 'camera').map((n) => ({ value: n.id, label: n.name }))]} label={t('Follow')} onchange={(v) => editor.setCameraFollow(node.id, String(v))} />
      </ParamRow>
      {#if node.follow}
        <ParamRow label={t('Depth')} for="cam-depth">
          <NumberField id="cam-depth" value={node.depth ?? 1} min={0} max={4} step={0.05} onchange={(v) => editor.setCameraDepth(node.id, v)} />
        </ParamRow>
      {/if}
    </Section>
  {/if}
  {#if node.kind === 'effector'}
    <Section title={t('Targets')}>
      <NodeTargets value={node.targets} nodes={others.filter((n) => n.kind !== 'effector').map((n) => ({ id: n.id, label: n.name, group: layers.get(n.id) }))} onadd={(id) => editor.setEffectorTarget(node.id, id, true)} onremove={(id) => editor.setEffectorTarget(node.id, id, false)} onselect={(id) => (editor.selected = id)} />
      <ParamRow label={t('Delay')} for="eff-delay">
        <NumberField id="eff-delay" value={node.delay ?? 0} min={0} step={0.05} unit="s" onchange={(v) => editor.setEffectorDelay(node.id, v)} />
      </ParamRow>
    </Section>
  {/if}
  {#if node.kind === 'shape' && shapeDef}
    {#if shapeMain.length || isText}
      <Section title={shapeDef.section ?? shapeDef.label}>
        <ParamList swatches={editor.docColors} params={beforeFont} values={node.params} schema={Object.entries(shapeDef.params)} unitContext={{ document: editor.scene?.document ?? null }} keyOf={shapeKey} onkey={toggleShape} onchange={setShapeParam} />
        {#if isText}
          <FontField {editor} {node} />
          <ParamList swatches={editor.docColors} params={afterFont} values={node.params} schema={Object.entries(shapeDef.params)} unitContext={{ document: editor.scene?.document ?? null }} keyOf={shapeKey} onkey={toggleShape} onchange={setShapeParam} />
        {/if}
      </Section>
    {/if}
    {#if isText && node.kind === 'shape'}
      <Section title={t('Text layout')}><ParamList params={textLayout} values={node.params} keyOf={shapeKey} onkey={toggleShape} onchange={setShapeParam} /></Section>
      <Section title={t('Dynamic text')}><div class="actions"><Button label={t('Text ƒx')} onclick={() => editor.openTextFx(node.id)} /></div></Section>
    {/if}
    {#if shapeStyle.length}
      <Section title={t('Style')}>
        <ParamList swatches={editor.docColors} params={shapeStyle} values={node.params} keyOf={shapeKey} onkey={toggleShape} onchange={(n, v) => editor.setShapeParam(node.id, n, v)} />
      </Section>
    {/if}
    {#if shapeStroke.length && stroked}
      <Section title={t('Stroke')}>
        <ParamList swatches={editor.docColors} params={shapeStroke} values={node.params} keyOf={shapeKey} onkey={toggleShape} onchange={(n, v) => editor.setShapeParam(node.id, n, v)} />
      </Section>
    {/if}
    {#if shapeView.length}
      <Section title={t('View')}>
        <ParamList swatches={editor.docColors} params={shapeView} values={node.params} keyOf={shapeKey} onkey={toggleShape} onchange={(n, v) => editor.setShapeParam(node.id, n, v)} />
      </Section>
    {/if}
    {#if shapeGenerator.length}
      <Section title={t('Generator')}>
        <ParamList swatches={editor.docColors} params={shapeGenerator} values={node.params} keyOf={shapeKey} onkey={toggleShape} onchange={(n, v) => editor.setShapeParam(node.id, n, v)} />
      </Section>
    {/if}
  {/if}
  <!-- X and Y when one of them holds a formula: each as it is, a formula or a number (its ƒx makes it one too). -->
  {#snippet axes(label: string, id: string, pair: readonly unknown[], step: number, write: (axis: 0 | 1, next: unknown) => void, change: (axis: 0 | 1, next: number) => void)}
    <div class="axes">
      {#each [0, 1] as const as i (i)}
        {@const value = pair[i]}
        <div class="axis-row">
          <span class="axis">{i ? 'Y' : 'X'}</span>
          {#if isNumericExpression(value)}
            <NodeFormula label={`${label} ${i ? 'Y' : 'X'}`} {value} onchange={(next) => write(i, next)} />
          {:else}
            <NumberField id={i ? undefined : id} label={`${label} ${i ? 'Y' : 'X'}`} value={Number(value)} {step} trailingAction={{ label: t('Use an expression for {name}', { name: `${label} ${i ? 'Y' : 'X'}` }), title: t('Use an expression with scene variables'), onclick: () => write(i, asFormula(Number(value))) }} onchange={(v) => change(i, v)} />
          {/if}
        </div>
      {/each}
    </div>
  {/snippet}
  {#if node.kind !== 'effector' && !(node.kind === 'instance' && node.mouse)}
  {#if !(node.kind === 'instance' && node.mouse)}
  <Section title={t('Transform')}>
    {#if parentInfo}
      <ParamRow label={t('Position space')}>
        <Segmented value={positionSpace} label={t('Position space')} options={[{ value: 'local', label: t('Local') }, { value: 'world', label: t('Canvas') }]} onchange={(value) => (positionSpace = value as 'local' | 'world')} />
      </ParamRow>
    {/if}
    <ParamRow label={t('Position')} for="node-x" keyState={positionKey()} onkey={togglePosition}>
      {#if formulaOf('x') || formulaOf('y')}
        {@render axes(t('Position'), 'node-x', [node.transform?.x ?? 0, node.transform?.y ?? 0], 1, (i, next) => setFormula(i ? 'y' : 'x')(next), (i, v) => editor.setNode(node.id, i ? 'y' : 'x', v))}
      {:else}
        <PointField id="node-x" label={t('Position')} step={1} width="72px" value={shownPosition} onchange={setPosition} onformula={(i) => setFormula(i ? 'y' : 'x')(asFormula(i ? p.y : p.x))} />
      {/if}
      <span class="mini">
        {#if formulaOf('x') || formulaOf('y')}
          <IconButton icon="center" label={t('Center in document')} disabled={!editor.infos.has(node.id)} onclick={() => editor.centerNode(node.id)} />
        {:else}
          <PointPad value={shownPosition} step={1} label={t('Center in document')} disabled={!editor.infos.has(node.id)} onclick={() => editor.centerNode(node.id)} onchange={setPosition} />
        {/if}
      </span>
    </ParamRow>
    {#if node.kind !== 'camera' && (isLight || p.z || formulaOf('z') || editor.camera3dOf(node.id) || editor.fliesInDepth)}
    <ParamRow label={t('Position Z')} for="node-z" keyState={nodeKey('z')} onkey={(step) => toggleNode(step, 'z')} scrub={formulaOf('z') ? undefined : { value: p.z ?? 0, step: 1, onchange: (v) => editor.setNode(node.id, 'z', v) }}>
      {#if formulaOf('z')}<NodeFormula label={t('Position Z')} value={formulaOf('z')!} onchange={setFormula('z')} />{:else}
      <NumberField id="node-z" value={p.z ?? 0} step={1} unit="px" trailingAction={toFormula('z', t('Position Z'), p.z ?? 0)} onchange={(v) => editor.setNode(node.id, 'z', v)} />{/if}
    </ParamRow>
    {/if}
    {#if positionPath() !== 'none'}
      <ParamRow label={t('Motion path')} for="node-orient">
        {#if positionPath() === 'curve'}
          <Checkbox id="node-orient" checked={!!editor.track({ node: node.id, on: 'node', param: 'position' })?.orient} label={t('Orient along path')} onchange={(v) => editor.setPositionOrient(node.id, v)} />
          <span class="path-label">{t('Orient')}</span>
          <Button label={t('Separate X and Y')} title={t('One track per axis, each with its own easing; the path’s curves are lost')} onclick={() => editor.separatePosition(node.id)} />
        {:else}
          <Button label={t('Join X and Y')} title={t('One position track: a path you can curve on the canvas')} onclick={() => editor.joinPosition(node.id)} />
        {/if}
      </ParamRow>
    {/if}
    {#if node.kind === 'camera' && !formulaOf('scale')}
    <!-- A camera's Scale is the size of its frame: shown as Zoom (1 / scale), so close-ups are large numbers. -->
    <ParamRow label={t('Zoom')} for="node-zoom" keyState={nodeKey('scale')} onkey={(step) => toggleNode(step, 'scale')} scrub={{ value: 1 / (p.scale || 1), step: 0.05, min: 0.01, onchange: changeZoom }}>
      <NumberField id="node-zoom" value={Math.round(10000 / (p.scale || 1)) / 10000} step={0.05} min={0.01} max={100} trailingAction={toFormula('scale', t('Scale'), p.scale)} onchange={changeZoom} />
      <Slider value={1 / (p.scale || 1)} min={0.1} max={100} step={0.01} curve="quadratic" label={t('Zoom')} onchange={changeZoom} />
    </ParamRow>
    {:else}
    <ParamRow label={t('Scale')} for="node-scale" keyState={nodeKey('scale')} onkey={(step) => toggleNode(step, 'scale')} scrub={formulaOf('scale') ? undefined : { value: p.scale, step: 0.01, min: 0, onchange: changeScale }}>
      {#if formulaOf('scale')}<NodeFormula label={t('Scale')} value={formulaOf('scale')!} onchange={setFormula('scale')} />{:else}
      <NumberField id="node-scale" value={p.scale} step={0.01} min={0} trailingAction={toFormula('scale', t('Scale'), p.scale)} onchange={changeScale} />
      <Slider value={p.scale} min={0} max={scaleSliderMax} step={0.01} curve="quadratic" label={t('Scale')} onchange={changeScale} />{/if}
    </ParamRow>
    {/if}
    <ParamRow label={t('Stretch')} for="node-stretch">
      {#if hasFormula(node.transform?.stretch)}
        {@render axes(t('Stretch'), 'node-stretch', node.transform!.stretch!, 0.01, (i, next) => editor.setNodeAxis(node.id, 'stretch', i, next), (i, v) => editor.setNodeAxis(node.id, 'stretch', i, Math.max(0.01, v)))}
      {:else}
        <PointField id="node-stretch" label={t('Stretch')} step={0.01} width="72px" value={p.stretch ?? [1, 1]} onchange={(v) => editor.setNode(node.id, 'stretch', v)} onformula={(i) => editor.setNodeAxis(node.id, 'stretch', i as 0 | 1, asFormula((p.stretch ?? [1, 1])[i]!))} />
      {/if}
    </ParamRow>
    <ParamRow label={t('Rotation')} for="node-rot" keyState={nodeKey('rotation')} onkey={(step) => toggleNode(step, 'rotation')} scrub={formulaOf('rotation') ? undefined : { value: p.rotation, step: 1, onchange: (v) => editor.setNode(node.id, 'rotation', v) }}>
      {#if formulaOf('rotation')}<NodeFormula label={t('Rotation')} value={formulaOf('rotation')!} onchange={setFormula('rotation')} />{:else}
      <NumberField id="node-rot" value={p.rotation} step={1} unit="°" trailingAction={toFormula('rotation', t('Rotation'), p.rotation)} onchange={(v) => editor.setNode(node.id, 'rotation', v)} />
      <AngleDial value={p.rotation} label={t('Rotation')} onchange={(v) => editor.setNode(node.id, 'rotation', v)} />{/if}
    </ParamRow>
    <ParamRow label={t('Pivot')} for="node-pivot">
      {#if hasFormula(node.transform?.pivot)}
        {@render axes(t('Pivot'), 'node-pivot', node.transform!.pivot!, 0.01, (i, next) => editor.setNodeAxis(node.id, 'pivot', i, next), (i, v) => editor.setPivot(node.id, i ? [p.pivot![0], v] : [v, p.pivot![1]]))}
      {:else}
        <PointField id="node-pivot" label={t('Pivot')} step={0.01} width="72px" value={p.pivot ?? [0.5, 0.5]} onchange={(v) => editor.setPivot(node.id, v)} onformula={(i) => editor.setNodeAxis(node.id, 'pivot', i as 0 | 1, asFormula((p.pivot ?? [0.5, 0.5])[i]!))} />
      {/if}
      <span class="mini">
        <PointPad value={(p.pivot ?? [0.5, 0.5]) as [number, number]} label={t('Center the pivot')} onclick={() => editor.setPivot(node.id, [0.5, 0.5], true)} onchange={(v) => editor.setPivot(node.id, v)} />
      </span>
    </ParamRow>
    <ParamRow label={t('Flip')}>
      <IconButton icon="flip-h" label={t('Flip horizontally')} active={!!p.flipX} onclick={() => editor.setNode(node.id, 'flipX', !p.flipX, true)} />
      <IconButton icon="flip-v" label={t('Flip vertically')} active={!!p.flipY} onclick={() => editor.setNode(node.id, 'flipY', !p.flipY, true)} />
    </ParamRow>
  </Section>
  {/if}
  <Section title={t('Display')}>
    <ParamRow label={t('Opacity')} for="node-op" keyState={nodeKey('opacity')} onkey={(step) => toggleNode(step, 'opacity')}>
      {#if formulaOf('opacity')}<NodeFormula label={t('Opacity')} value={formulaOf('opacity')!} onchange={setFormula('opacity')} />{:else}
      <NumberField id="node-op" value={node.opacity ?? 1} step={0.01} min={0} max={1} percent trailingAction={toFormula('opacity', t('Opacity'), node.opacity ?? 1)} onchange={(v) => editor.setNode(node.id, 'opacity', v)} />
      <Slider value={node.opacity ?? 1} min={0} max={1} step={0.01} label={t('Opacity')} onchange={(v) => editor.setNode(node.id, 'opacity', v)} />{/if}
    </ParamRow>
    <ParamRow label={t('Blend')} for="node-blend">
      <Select value={node.blend ?? 'normal'} options={BLEND_MODES} label={t('Blend mode')} onchange={(v) => editor.setNode(node.id, 'blend', v, true)} />
    </ParamRow>
    <ParamRow label={t('Visible')} for="node-vis">
      <Checkbox id="node-vis" checked={node.visible !== false} onchange={(v) => editor.setNode(node.id, 'visible', v, true)} />
    </ParamRow>
  </Section>
  {#if node.kind === 'object' && /<image\b/i.test(node.source)}<ImageAdjust {editor} {node} />{/if}
  {#if declaredNames.length}
    <VariableList title={t('Props of {name}', { name: original?.name ?? '' })} values={declaredValues} namespace="props" allowRanges fixed changed={given} showInfo={editor.showInfo}
      info={t('The values its original declares in Props. Change one here and this instance draws the original made with it; the others stay as the original has them.')}
      onchange={setDeclaredProp} onremove={removeCustomProp} onrename={() => {}} />
  {/if}
  <VariableList title={t('Props')} values={ownProps} namespace="props" prefix="prop" addLabel="Add custom prop" reserved={[...reservedProps, ...declaredNames]} allowRanges showInfo={editor.showInfo}
    info={t('The object\'s own values: its formulas and its descendants\' read them as props.name, and an instance of it can give its own. Map a parent value with an expression such as props.rotation; direct-parent native values do not pass through automatically.')}
    uses={(name) => (editor.scene ? variableUses(editor.scene, name, node.id) : [])} onshowuse={(use) => showUse(use, false)}
    onchange={setCustomProp} onremove={removeCustomProp} onrename={renameCustomProp} />
  <Section title={t('Interactions')}>
    {#snippet action()}{#if editor.showInfo}<InfoTip text="Hover acts while the pointer is over the drawing. Click toggles. Enter triggers when the drawing scrolls into view. Pointer makes a value follow the mouse or finger in Play." />{/if}{/snippet}
    {#each (editor.scene?.interactions ?? []).filter((x) => x.node === node.id) as it (it.id)}
      {@const targets = editor.interactionTargets(node.id)}
      {@const current = targets.find((t) => t.target.on === it.target.on && t.target.param === it.target.param && (t.target.modifier ?? '') === (it.target.modifier ?? '')) ?? targets[2]}
      {@const effects = editor.interactionEffects(node.id)}
      {@const act = it.action ?? 'tween'}
      <div class="interaction">
        <ParamRow label={t('On')}>
          <Segmented value={it.trigger} label={t('Trigger')} options={[{ value: 'hover', label: 'hover' }, { value: 'click', label: 'click' }, { value: 'enter', label: 'enter' }, { value: 'pointer', label: 'pointer' }]} onchange={(v) => editor.setInteractionTrigger(it.id, v as 'hover' | 'click' | 'enter' | 'pointer')} />
        </ParamRow>
        {#if it.trigger === 'pointer'}
          {@const follows = editor.followTargets(node.id)}
          {@const ft = follows.find((t) => t.target.on === it.target.on && t.target.param === it.target.param && (t.target.modifier ?? '') === (it.target.modifier ?? '')) ?? follows[0]}
          <ParamRow label={t('Follow')}>
            <Select
              value={ft?.label ?? ''}
              options={follows.map((t) => t.label)}
              label={t('What follows the pointer')}
              width="172px"
              onchange={(v) => {
                const t = follows.find((x) => x.label === v);
                if (t) editor.setFollowTarget(it.id, t.target, t.kind);
              }}
            />
          <span class="mini">
            <IconButton icon="trash" label={t('Remove interaction')} onclick={() => editor.removeInteraction(it.id)} />
          </span>
          </ParamRow>
          <ParamRow label={t('Axis')}>
            <Segmented
              value={it.axis ?? (ft?.kind === 'point' ? 'both' : 'x')}
              label={t('Axis')}
              options={ft?.kind === 'point' ? [{ value: 'both', label: 'both' }, { value: 'x', label: 'x' }, { value: 'y', label: 'y' }] : [{ value: 'x', label: 'across' }, { value: 'y', label: 'down' }]}
              onchange={(v) => editor.updateInteraction(it.id, { axis: v as 'x' | 'y' | 'both' })}
            />
          </ParamRow>
          {#if ft && ft.kind !== 'point'}
            {@const r = it.range ?? [0, 1]}
            <ParamRow label={t('From')}>
              <NumberField value={r[0]} step={ft.kind === 'angle' ? 1 : 0.01} unit={ft.kind === 'angle' ? '°' : ''} onchange={(v) => editor.updateInteraction(it.id, { range: [v, r[1]] })} />
              <span class="dim">{t('to')}</span>
              <NumberField value={r[1]} step={ft.kind === 'angle' ? 1 : 0.01} unit={ft.kind === 'angle' ? '°' : ''} onchange={(v) => editor.updateInteraction(it.id, { range: [r[0], v] })} />
            </ParamRow>
          {/if}
          <ParamRow label={t('Lag')}>
            <NumberField value={it.duration} min={0} step={0.05} unit="s" onchange={(v) => editor.updateInteraction(it.id, { duration: Math.max(0, v) })} />
          </ParamRow>
          <ParamRow label={t('Stay')} for={`stay-${it.id}`}>
            <Checkbox id={`stay-${it.id}`} checked={!!it.stay} onchange={(v) => editor.updateInteraction(it.id, { stay: v })} />
          </ParamRow>
        {:else}
        <ParamRow label={t('Do')}>
          <Select
            value={ACTIONS.find((x) => x.value === act)!.label}
            options={ACTIONS.map((x) => x.label)}
            label={t('Action')}
            width="172px"
            onchange={(v) => editor.setInteractionAction(it.id, ACTIONS.find((x) => x.label === v)!.value)}
          />
        <span class="mini">
          <IconButton icon="trash" label={t('Remove interaction')} onclick={() => editor.removeInteraction(it.id)} />
        </span>
        </ParamRow>
        {#if act === 'tween'}
          <ParamRow label={t('Change')}>
            <Select
              value={current?.label ?? ''}
              options={targets.map((t) => t.label)}
              label={t('What changes')}
              width="172px"
              onchange={(v) => {
                const t = targets.find((x) => x.label === v);
                if (t) editor.updateInteraction(it.id, { target: t.target, to: t.kind === 'color' ? '#09fdd1' : t.target.param === 'scale' ? 1.2 : t.target.param === 'opacity' ? 0.5 : 0 });
              }}
            />
          </ParamRow>
          <ParamRow label={t('To')}>
            {#if current?.kind === 'color'}
              <ColorField value={String(it.to)} label={t('To')} onchange={(v) => editor.updateInteraction(it.id, { to: v })} />
            {:else}
              <NumberField value={Number(it.to) || 0} step={current?.kind === 'angle' ? 1 : 0.01} unit={current?.kind === 'angle' ? '°' : ''} onchange={(v) => editor.updateInteraction(it.id, { to: v })} />
            {/if}
          </ParamRow>
          <ParamRow label={t('Time')}>
            <NumberField value={it.duration} min={0.01} step={0.05} unit="s" onchange={(v) => editor.updateInteraction(it.id, { duration: v })} />
            <Select value={it.ease ?? 'ease-out'} options={EASES.filter((e) => e !== 'hold')} label={t('Ease')} width="104px" onchange={(v) => editor.updateInteraction(it.id, { ease: v as Ease })} />
          </ParamRow>
        {:else if act === 'play'}
          {@const seg = it.segment ?? [0, editor.animation?.duration ?? DEFAULT_DURATION]}
          <ParamRow label={t('From')}>
            <NumberField value={seg[0]} min={0} step={0.05} unit="s" onchange={(v) => editor.updateInteraction(it.id, { segment: [v, seg[1]] })} />
            <span class="dim">{t('to')}</span>
            <NumberField value={seg[1]} min={0} step={0.05} unit="s" onchange={(v) => editor.updateInteraction(it.id, { segment: [seg[0], v] })} />
          </ParamRow>
        {:else}
          {@const list = act === 'seed' ? effects.filter((x) => x.hasSeed) : effects}
          <ParamRow label={t('Effect')}>
            <Select
              value={list.find((x) => x.id === it.target.modifier)?.label ?? '— none —'}
              options={['— none —', ...list.map((x) => x.label)]}
              label={t('Effect')}
              width="172px"
              onchange={(v) => {
                const m = list.find((x) => x.label === v);
                editor.updateInteraction(it.id, { target: { node: node.id, on: 'modifier', modifier: m?.id, param: act === 'seed' ? 'seed' : '' } });
              }}
            />
          </ParamRow>
        {/if}
        {/if}
      </div>
    {/each}
    <div class="presets">
      <Button label={t('+ Add interaction')} onclick={() => editor.addInteraction(node.id)} />
    </div>
  </Section>
  <Section title={t('Animate')}>
    {#snippet action()}{#if editor.showInfo}<InfoTip text="Letters, copies, tiles or pieces arrive one after another. Fall makes them leave. This adds a Stagger with two keyframes that you can edit." />{/if}{/snippet}
    <div class="presets">
      {#each PRESETS as name (name)}
        <Button label={name.charAt(0).toUpperCase() + name.slice(1)} onclick={() => editor.applyPreset(name)} />
      {/each}
    </div>
  </Section>
  {/if}
  {#if !(node.kind === 'instance' && node.mouse)}
  <div class="actions">
    {#if node.kind === 'effector' || node.kind === 'camera' || isLight}
      <!-- An Effector, a camera or a light is not grouped: it draws nothing. -->
    {:else if node.kind === 'group' && node.composition}
      <Button label={t('Release composition')} title={t('Move contents into a regular group; bake its clock into the parent timeline and transfer interactions')} onclick={() => editor.releaseComposition(node.id)} />
    {:else}
      {#if node.kind === 'object'}<Button label={t('Replace')} title={t('Replace SVG…')} onclick={onreplace} />{/if}
      {#if node.kind === 'object' && !/<image\b/i.test(node.source)}<Button label={t('Convert to paths')} title={t('Turn this SVG into svertik paths, one per shape: their fill, stroke, gradients and opacity become values you edit here. Position, effects and animation stay.')} onclick={() => editor.toPaths(node.id)} />{/if}
      {#if node.kind === 'object' && shapes > 1}
        <Button
          label={`Expand (${shapes} shapes)`}
          title={t('One object per shape, in a group that keeps its place, its effects and its animation')}
          onclick={() => editor.expand(node.id)}
        />
      {/if}
      {#if editor.pictureOf(node) === 'plain'}<Button label={t('Generate outline')} title={t('Trace the opaque part of the picture: the object becomes that shape, filled with the picture, so Object Fill, Physics and the rest see its silhouette instead of its rectangle.')} onclick={() => editor.generateOutline(node.id)} />{/if}
      {#if editor.pictureOf(node) === 'outlined'}<Button label={t('Remove outline')} title={t('Back to the picture\'s rectangle.')} onclick={() => editor.removeOutline(node.id)} />{/if}
      {#if node.kind === 'object' && editor.overlaps(node.id)}<Button label={t('Merge overlaps')} title={t('Make each fill whose pieces overlap into one clean outline, so copies of this SVG draw all at once on the GPU. Curves become short straight pieces.')} onclick={() => editor.mergeOverlaps(node.id)} />{/if}
      {#if node.kind === 'shape' && node.shape !== 'path'}<Button label={t('Convert to path')} title={t('Bake this primitive into SVG paths. Position and effects stay; shape parameters can no longer be edited.')} onclick={() => editor.outline(node.id)} />{/if}
    {/if}
    {#if node.kind !== 'camera' && node.kind !== 'effector' && !(node.kind === 'group' && node.layer) && node.transform?.rotation !== undefined && node.transform.rotation !== 0}
      <Button label={t('Reset frame')} title={t('Rotation 0 and the frame upright: the turn goes into the drawing (a Transform before its first Repeat effect), so it looks the same and its copies lay out upright')} onclick={() => editor.resetFrame(node.id)} />
    {/if}
    {#if node.kind === 'group' && node.pack}
      <Button label={t('Unpack')} title={t('A group again: what it holds and the effects it had show, followed by those added to the pack.')} onclick={() => editor.unpack(node.id)} />
    {:else if node.kind === 'group' && !node.composition}
      <Button label={t('Ungroup')} onclick={() => editor.ungroup(node.id)} />
      {#if !node.layer}<Button label={t('Pack')} title={t('Show it closed: its objects and effects out of sight, new effects after them.')} onclick={() => editor.pack(node.id)} />{/if}
    {:else if node.kind !== 'effector' && node.kind !== 'group'}
      <Button label={t('Group')} onclick={() => editor.group(node.id)} />
      {#if node.kind !== 'camera'}<Button label={t('Pack')} title={t('Show it closed: its objects and effects out of sight, new effects after them.')} onclick={() => editor.pack(node.id)} />{/if}
    {/if}
    <Button label={t('Remove')} onclick={() => editor.remove(node.id)} />
  </div>
  {/if}
  {#if Object.keys(receivedProps).length}
    <Section title={t('Incoming props')}>
      {#snippet action()}{#if editor.showInfo}<InfoTip text="Read incoming values in formulas as props.name. Native values come only from the direct parent. Custom props can be mapped and passed down multiple levels." />{/if}{/snippet}
      <div class="props-list" aria-label={t('Incoming props')}>
        {#each Object.entries(receivedProps) as [name, value] (name)}
          <div class="prop-row"><code>props.{name}</code><span>{typeof value === 'number' ? value : (isNumericExpression(value) ? value.fallback : '—')}</span></div>
        {/each}
      </div>
    </Section>
  {/if}
  {#if node.kind !== 'group' || !node.layer}
    <div class="formula-values"><Section title={t('Values for formulas')} open={false}>
      {#snippet action()}{#if editor.showInfo}<InfoTip text={t('A formula of this object reads these as this.name, e.g. this.radius - 50. Click one to copy it.')} />{/if}{/snippet}
      <div class="this-list"><ThisValues
        schema={shapeDef?.params ?? {}}
        values={node.kind === 'shape' ? node.params : undefined}
        extra={[
          { name: 'x', label: 'X', value: node.transform?.x ?? 0 },
          { name: 'y', label: 'Y', value: node.transform?.y ?? 0 },
          { name: 'scale', label: t('Scale'), value: node.transform?.scale ?? 1 },
          { name: 'rotation', label: t('Rotation'), value: node.transform?.rotation ?? 0 },
          ...(node.opacity === undefined ? [] : [{ name: 'opacity', label: t('Opacity'), value: node.opacity }]),
        ]}
        oncopied={(message) => (editor.notice = message)} /></div>
    </Section></div>
  {/if}
  {#if isText && node.kind === 'shape' && textUpdate.length}
    <Section title={t('Text playback')}>
      <ParamList params={textUpdate} values={node.params} onchange={setShapeParam} />
    </Section>
  {/if}
</div>

<style>
  header { display: flex; align-items: center; gap: var(--sv-space-8); height: 28px; padding: 0 var(--sv-space-12); }
  .name {
    flex: 1;
    min-width: 0;
    padding: 0;
    font: inherit;
    font-weight: var(--sv-font-weight-bold);
    color: var(--sv-text-primary);
    background: none;
    border: 0;
    border-bottom: 1px solid transparent;
    outline: none;
  }
  .name:hover { border-bottom-color: var(--sv-rule-strong); }
  .name:focus { border-bottom-color: var(--sv-accent-text); }
  .random-help {
    margin: var(--sv-space-8) 0;
    padding: 0 var(--sv-space-8);
    color: var(--sv-text-secondary);
    font-size: var(--sv-font-size-10);
    line-height: 1.5;
  }
  .meta { color: var(--sv-text-muted); font-size: var(--sv-font-size-10); }
  .mini { display: flex; }
  .path-label { margin-right: auto; color: var(--sv-text-secondary); }
  .dim { color: var(--sv-text-muted); }
  .interaction { margin: 0 0 var(--sv-space-6); padding-bottom: var(--sv-space-4); border-bottom: var(--sv-border-1) solid var(--sv-rule-default); }
  .presets { display: flex; flex-wrap: wrap; gap: var(--sv-space-4); padding: var(--sv-space-4) var(--sv-space-8) 0 120px; }
  .mini :global(.sv-icon-button) { width: 18px; height: 18px; }
  .params { padding: 0 0 var(--sv-space-6); }
  /* Clear of the action buttons above it. */
  .axes { flex: 1; display: flex; flex-direction: column; gap: var(--sv-space-4); min-width: 0; padding: var(--sv-space-4) 0; }
  .axis-row { display: flex; align-items: center; gap: var(--sv-space-6); min-width: 0; }
  .axis { flex: none; color: var(--sv-text-muted); font-size: var(--sv-font-size-10); }
  .formula-values { margin-top: var(--sv-space-12); }
  .this-list { padding: 0 var(--sv-space-12) var(--sv-space-8); }
  .props-list { padding: 0 var(--sv-space-8) var(--sv-space-4) 120px; }
  .prop-row { display: flex; justify-content: space-between; gap: var(--sv-space-8); padding: 2px 0; color: var(--sv-text-secondary); font-size: var(--sv-font-size-10); }
  .prop-row code { color: var(--sv-accent-text); }
  /* The composition's buttons: the top one as wide as the pair below, space between them and before the fields. */
  .row-buttons { flex: 1; display: flex; flex-direction: column; gap: var(--sv-space-8); max-width: 320px; min-width: 0; padding: var(--sv-space-4) 0 var(--sv-space-12); }
  /* Side by side while both labels fit whole; else the second goes under the first. */
  .row-buttons-pair { display: flex; flex-wrap: wrap; gap: var(--sv-space-8); min-width: 0; }
  /* Every button keeps Button's own height: flex only shares out the width, and only in the pair (in the column,
     flex would size the height and squash the top one). */
  .params :global(.row-button) { flex: none; min-width: 0; height: var(--sv-size-row); }
  .row-buttons-pair :global(.row-button) { flex: 1 1 auto; }
  .params :global(.row-button > span) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .actions { display: flex; flex-wrap: wrap; gap: var(--sv-space-8); padding: var(--sv-space-8) var(--sv-space-8) 0 120px; }
</style>
