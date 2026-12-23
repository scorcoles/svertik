// svertik in the terminal.
//   svertik render <input> [-o out.svg|.png] [--time s] [--scale n] [--background colour]
//                          [--frames folder] [--fps n] [--font "Name=path.ttf"]
//   svertik open <input> [--edit]
//   svertik bake <input> [-o out.json] [--seconds s] [--samples n] [--effect id] [--apart]
//   svertik model <file.glb> [-o out.json]
//   svertik info <input>
//   svertik effects [--json]
//   svertik docs [folder]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { detachBakes, GlbError, packModel, readGlb } from '@svertik/engine';
import { generateDocs, updateGuide } from './docs';
import { openScene } from './open';
import { bakeScene, describeEffects, describeScene, frameTimes, loadInput, loadScript, registerBundledFonts, registerFontFile, registerSceneFonts, renderPNG, renderSVG } from './lib';

const HELP = `svertik: draws svertik projects (JSON, SVG, or svertikJS scripts: .js, .mjs, .ts) without opening the editor.

  svertik render <input> [-o out.svg|out.png]
      --time <s>          animation time (default 0)
      --scale <n>         PNG: pixels per unit (default 2)
      --background <c>    background (#rrggbb), instead of the scene's own; transparent without either
      --frames <folder>   every frame of the animation, as numbered PNGs
      --fps <n>           frames per second for --frames (default: the project's)
      --font <Name=path>  a font file of your own for texts (can be repeated); those of Fontsource are downloaded as they are needed
  svertik open <input>          plays it in the browser, on the editor's local server (started if it isn't running)
      --edit              in the editor instead of Play
  svertik bake <input> [-o out.json]
                                works out its Gravity and Physics once and writes the project with the motion in it,
                                to play it without simulating
      --seconds <s>       how much (default: the animation's duration, 10 at most if it is infinite)
      --samples <n>       positions a second (default 60)
      --effect <id>       only this Gravity or Physics
      --apart             each bake in a file of its own next to the project
  svertik model <file.glb> [-o out.json]
                                a project with that 3D model in it, as a Model object (60000 triangles at most;
                                the editor makes larger ones lighter)
  svertik info <input>          summarises objects, effects and animation
  svertik effects [--json]      lists the effects and primitives with their parameters
  svertik docs [folder]         writes the reference in Markdown (default: packages/engine/docs)
`;

// If the output is cut (| head), exit quietly.
process.stdout.on('error', (e: NodeJS.ErrnoException) => e.code === 'EPIPE' && process.exit(0));

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const flags = (name: string) => args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]!] : []));
const SWITCHES = ['--json', '--apart', '--edit'];
const positional = args.filter((a, i) => !a.startsWith('-') && !(i > 0 && args[i - 1]!.startsWith('-') && !SWITCHES.includes(args[i - 1]!)));

function fail(message: string): never {
  process.stderr.write(`svertik: ${message}\n`);
  process.exit(1);
}

try {
  const [command, input] = positional;
  if (!command || command === 'help' || args.includes('--help') || args.includes('-h')) {
    process.stdout.write(HELP);
  } else if (command === 'docs') {
    const out = input ?? join(import.meta.dirname, '../../engine/docs');
    process.stdout.write(`${generateDocs(out)} pages in ${join(out, 'reference')}/\n`);
    // The catalog inside the engine guide, when run from the repository.
    const guide = join(import.meta.dirname, '../../../docs/ENGINE_AND_EFFECTS.md');
    if (!input && updateGuide(guide)) process.stdout.write(`catalog updated in ${guide}\n`);
  } else if (command === 'effects') {
    const d = describeEffects();
    if (args.includes('--json')) process.stdout.write(JSON.stringify(d, null, 2) + '\n');
    else for (const e of [...d.effects, ...d.shapes.map((s) => ({ ...s, kind: 'shape' }))]) process.stdout.write(`${e.type.padEnd(12)} ${String(e.kind).padEnd(10)} ${Object.keys(e.params).join(', ')}\n`);
  } else if (command === 'model') {
    if (!input) fail('missing input (svertik model <file.glb>)');
    const name = basename(input).replace(/\.(glb|gltf)$/i, ''), out = flag('-o') ?? flag('--out') ?? join(dirname(input), `${name}.json`);
    const { model, triangles, left } = await readGlb(readFileSync(input), { most: 60_000 }).catch((e: unknown) => fail(e instanceof GlbError && e.problem === 'too-large' ? `${input} has ${e.detail} triangles, more than 60000: open it in the editor, which makes it lighter` : e instanceof Error ? e.message.replace(/^svertik: /, '') : String(e)));
    const scene = { version: 1, document: { width: 800, height: 600 }, objects: [{ kind: 'shape', id: 'model', name, shape: 'model', params: { size: 400 }, mesh: packModel(model), stack: [] }] };
    writeFileSync(out, JSON.stringify({ svertik: 'project', version: 1, name, scene }, null, 2) + '\n');
    process.stdout.write(`${out}: ${triangles[1]} triangles${left.length ? `, without its ${left.join(', ')}` : ''}\n`);
  } else {
    if (!input) fail(`missing input (svertik ${command} <file>)`);
    await registerBundledFonts();
    for (const f of flags('--font')) await registerFontFile(f);
    const { scene, name } = /\.(m?[jt]s)$/i.test(input)
      ? await loadScript(input).then((r) => { r.warnings.forEach((w) => process.stderr.write(`svertik: ${w}\n`)); return r; })
      : loadInput(readFileSync(input, 'utf8'), input);
    if (command === 'render' || command === 'bake') for (const family of await registerSceneFonts(scene)) process.stderr.write(`svertik: couldn't load the font "${family}" from Fontsource; its texts are drawn in Commit Mono (--font "${family}=file.ttf" gives it one)\n`);
    if (command === 'open') process.stdout.write(`${await openScene(input, { scene, name }, args.includes('--edit'))}\n`);
    else if (command === 'bake') {
      const out = flag('-o') ?? flag('--out') ?? join(dirname(input), `${name}-baked.json`);
      const { scene: baked, done } = await bakeScene(scene, { seconds: flag('--seconds') ? Number(flag('--seconds')) : undefined, samples: flag('--samples') ? Number(flag('--samples')) : undefined, effect: flag('--effect'), apart: args.includes('--apart') ? basename(out).replace(/\.json$/i, '') : undefined });
      const { scene: light, files } = detachBakes(baked);
      writeFileSync(out, JSON.stringify({ svertik: 'project', version: 1, name, scene: light }, null, 2) + '\n');
      for (const [file, text] of files) writeFileSync(join(dirname(out), file), text);
      process.stdout.write(`${done.map((line) => `${line}\n`).join('')}${out}\n`);
    } else if (command === 'info') process.stdout.write(describeScene(scene) + '\n');
    else if (command === 'render') {
      const scale = Number(flag('--scale') ?? 2);
      const background = flag('--background');
      const frames = flag('--frames');
      if (frames) {
        mkdirSync(frames, { recursive: true });
        const times = frameTimes(scene, flag('--fps') ? Number(flag('--fps')) : undefined);
        times.forEach((t, i) => writeFileSync(join(frames, `${name}-${String(i).padStart(4, '0')}.png`), renderPNG(renderSVG(scene, t, background), scale)));
        process.stdout.write(`${times.length} frames in ${frames}/\n`);
      } else {
        const out = flag('-o') ?? flag('--out') ?? `${name}.svg`;
        const svg = renderSVG(scene, Number(flag('--time') ?? 0), background);
        writeFileSync(out, /\.png$/i.test(out) ? renderPNG(svg, scale) : svg);
        process.stdout.write(`${out}\n`);
      }
    } else fail(`unknown command: ${command}\n\n${HELP}`);
  }
} catch (e) {
  fail(e instanceof Error ? e.message : String(e));
}
