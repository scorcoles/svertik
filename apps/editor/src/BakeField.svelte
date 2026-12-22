<script lang="ts">
  // Gravity, Physics: works the fall out once and keeps it, to read it from then on instead of simulating.
  import { Button, Checkbox, NumberField, ParamRow, Section, Select, t } from '@svertik/ui';
  import { bakeCheck, BakeError, bakeSimulation, builtins, createEngine, sceneDuration, solidBatchOf, type SceneV1, type Shape } from '@svertik/engine';
  import type { Editor } from './editor.svelte';

  let { editor, id }: { editor: Editor; id: string } = $props();
  /** The longest an Infinite scene is offered, and the most that can be asked for (seconds). */
  const OFFERED = 10, MOST = 120;
  const bake = $derived(editor.scene?.bakes?.[id]);
  const offered = $derived.by(() => { const length = editor.scene ? sceneDuration(editor.scene) : 5; return Math.min(MOST, editor.animation?.infinite ? Math.min(OFFERED, length) : length) || 5; });
  let asked = $state<number>();
  const seconds = $derived(asked ?? bake?.seconds ?? offered);
  let rate = $state<string>();
  const fps = $derived(rate ?? String(bake?.fps ?? 60));
  let progress = $state<number>();
  let problem = $state('');
  let stale = $state(false);
  let running: AbortController | null = null;

  /** Solids fall in 3D, which isn't baked. */
  const solid = $derived(!bake && !!editor.activeNode && !!editor.drawn?.resultOf(editor.activeNode.id)?.shapes.some((shape) => solidBatchOf(shape)));
  const snapshot = () => $state.snapshot(editor.scene) as SceneV1;
  const size = (chars: number) => (chars < 1e6 ? `${Math.max(1, Math.round(chars / 1024))} KB` : `${(chars / 1048576).toFixed(1)} MB`);
  const weight = $derived(bake?.data ? size(bake.data.length + (bake.hits?.length ?? 0)) : '');
  /** How many shapes the effect's object has, for how much a bake would weigh: most move on their own. */
  let shapes = $state(0);
  const guess = $derived(shapes * seconds * Number(fps) * 3);
  $effect(() => {
    void editor.revision;
    const owner = editor.activeNode?.id;
    if (bake || !owner) return;
    // (A Clone the GPU draws is one shape that knows how many copies it has.)
    const count = (shape: Shape) => (shape.batch as { binding?: { layout?: { count?: number } } } | undefined)?.binding?.layout?.count ?? 1;
    const timer = setTimeout(() => { shapes = editor.drawn?.resultOf(owner)?.shapes.reduce((n, shape) => n + count(shape), 0) ?? 0; }, 500);
    return () => clearTimeout(timer);
  });

  async function run() {
    if (running) return;
    const mine = (running = new AbortController()), keep = bake?.href;
    problem = '';
    progress = 0;
    try {
      const made = await bakeSimulation(createEngine(builtins), snapshot(), id, { seconds, fps: Number(fps), signal: mine.signal, onprogress: (share) => (progress = share) });
      stale = false;
      editor.setBake(id, { ...made, ...(keep ? { href: keep } : {}) });
    } catch (error) {
      if (!mine.signal.aborted) {
        problem = error instanceof BakeError ? (error.reason === 'soft' ? t('Soft bodies can’t be baked.') : t('Nothing falls here: there is nothing to bake.')) : t('It could not be baked.');
        if (!(error instanceof BakeError)) console.error('svertik: bake', error);
      }
    } finally {
      running = null;
      progress = undefined;
    }
  }
  $effect(() => () => running?.abort());

  // After an edit, once it is left alone: whether what falls is still what was baked.
  $effect(() => {
    void editor.revision;
    const check = bake?.check, until = bake?.seconds;
    if (!check || !until || running) { stale = false; return; }
    let gone = false;
    const timer = setTimeout(() => void bakeCheck(createEngine(builtins), snapshot(), id, until).then((now) => { if (!gone) stale = now !== check; }, () => {}), 500);
    return () => { gone = true; clearTimeout(timer); };
  });
</script>

{#if !solid}
<Section title={t('Bake')} open>
  <ParamRow label={t('Seconds')} for="bake-seconds" info={t('How much of the simulation is worked out. After it, everything stays where it is.')} showInfo={editor.showInfo}>
    <NumberField id="bake-seconds" value={seconds} min={0.1} max={MOST} step={0.1} unit="s" onchange={(v) => (asked = v)} />
  </ParamRow>
  <ParamRow label={t('Samples')} info={t('Positions kept per second. 30 takes half the space; 60 follows fast bounces better.')} showInfo={editor.showInfo}>
    <Select value={fps} label={t('Samples')} width="132px" options={[{ value: '60', label: t('60 a second') }, { value: '30', label: t('30 a second') }]} onchange={(v) => (rate = v)} />
  </ParamRow>
  {#if bake && progress === undefined}
    <ParamRow label={t('File')} for="bake-file" info={t('Off, the bake is saved inside the project. On, in a file of its own next to it, better for a web page.')} showInfo={editor.showInfo}>
      <Checkbox id="bake-file" label={bake.href ?? t('In its own file')} checked={!!bake.href} onchange={(value) => editor.setBakeFile(id, value)} />
    </ParamRow>
  {/if}
  <p class="note" class:warning={stale || problem} role="status">
    {#if progress !== undefined}{t('Baking: {percent} %', { percent: Math.round(progress * 100) })}
    {:else if problem}{problem}
    {:else if bake && !bake.data}{t('Its file is missing: simulating.')}
    {:else if stale}{t('Out of date: what falls has changed since it was baked.')}
    {:else if bake}{t('Baked: {seconds} s, {size}. The pointer no longer moves its bodies.', { seconds: bake.seconds, size: weight })}
    {:else if guess}{t('Keeps the motion, so it plays without simulating, forwards and backwards. Up to about {size}.', { size: size(guess) })}
    {:else}{t('Keeps the motion, so it plays without simulating, forwards and backwards.')}{/if}
  </p>
  <div class="actions">
    {#if progress !== undefined}<Button label={t('Cancel')} onclick={() => running?.abort()} />
    {:else}
      <Button label={bake ? t('Bake again') : t('Bake')} kind={stale || !bake ? 'primary' : undefined} onclick={() => void run()} />
      {#if bake}<Button label={t('Remove bake')} onclick={() => editor.setBake(id, null)} />{/if}
    {/if}
  </div>
</Section>
{/if}

<style>
  .note { margin: var(--sv-space-6) var(--sv-space-12); color: var(--sv-text-muted); font-size: var(--sv-font-size-10); line-height: 1.5; }
  .warning { color: var(--sv-text-primary); }
  .actions { display: flex; flex-wrap: wrap; gap: var(--sv-space-8); padding: 0 var(--sv-space-12) var(--sv-space-12); }
</style>
