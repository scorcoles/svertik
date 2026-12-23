# @svertik/engine

Non-destructive SVG effects and motion. Describe a scene in JSON (objects, a stack of effects on each one,
keyframes, interactions) and the engine turns it into plain SVG. Nothing is baked: change a parameter and
the result is recomputed. It is the engine behind the svertik editor.

```sh
npm install @svertik/engine
```

It runs in Node.js and in the browser (ES modules, with TypeScript declarations).

```ts
import { builtins, createEngine } from '@svertik/engine';

const svg = createEngine(builtins).toSVG({
  version: 1,
  objects: [{ kind: 'shape', id: 'star', name: 'Star', shape: 'star', params: {}, stack: [{ id: 'tw', type: 'twist', params: { angle: 60 } }] }],
});
```

Effects that cut surfaces (Mask, Boolean, Voronoi, Crack, Partition…) and Metaball run several times faster
with the Rust kernels that ship with the package: `await initKernels()` once before evaluating.

- 161 effects: deformers (Bend, Twist, Spherize, Bones…), generators (Clone, Mosaic, Boolean, Metaball,
  Pixelate…), per-element effectors (Step, Stagger, Range, Field), styles, SVG filters and masks.
- Keyframe animation, interactions (hover, click, scroll, pointer) and a player for the browser.
- Export to plain SVG, animated SVG and Lottie.

**For embedding in a website**, use the minimal entry: `@svertik/engine/player` brings the engine and only
what the scene uses (its effects are loaded on demand, each one its own chunk; the fonts and the SVG
importer only if needed). The ready-made bundle is the [`svertik`](https://www.npmjs.com/package/svertik)
package: `<svg data-svertik="scene.json"></svg>` and one script from
`https://cdn.jsdelivr.net/npm/svertik/dist/svertik.js`.

```ts
import { createEngine, createPlayer, prepareScene } from '@svertik/engine/player';

const effects = await prepareScene(scene);
const player = createPlayer(createEngine(effects), svgElement, scene);
```

The player has `start()` (the timeline from zero), `pause()` (back to the first frame), `hold()` (freezes the
frame on screen: clock, physics and pointer) with `resume()` (goes on from the same time) and `held()`, and
`stop()` (detaches it from the SVG).

**Docs** ship with the package: [`AGENTS.md`](AGENTS.md) (usage and the scene format, written for agents and
developers alike) and [`docs/reference`](docs/reference/index.md) (every effect and primitive, generated
from their schemas).

> Alpha: the API and the scene format may still change between 0.x versions.

Licensed under GPL-3.0-only (`LICENSE`); versions up to 0.0.51 were MIT (see `NOTICE`).
