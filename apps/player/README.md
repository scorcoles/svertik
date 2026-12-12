# svertik

Put a scene made in the [svertik editor](https://github.com/scorcoles/svertik) (or written
as JSON) on any web page and it plays. It carries the engine and nothing else, and the browser only downloads
the effects the scene uses. Where the browser has WebGPU it paints with the GPU (svertikGL, as the editor's Play
does): thousands of animated copies, particles and simulations at full speed. Elsewhere it paints SVG.

## Quick start

Mark an `<svg>` with the scene's URL and load the script. It finds every marked `<svg>` on the page and plays it.

```html
<svg data-svertik="scene.json" style="width: 100%"></svg>
<script type="module" src="https://cdn.jsdelivr.net/npm/svertik/dist/svertik.js"></script>
```

Pin a version in production (`svertik@0.1.0/dist/…`). The scene can also go inline:

```html
<svg data-svertik-scene='{"version":1,"objects":[…]}'></svg>
```

## From JavaScript

```js
import { play, loadScene } from 'https://cdn.jsdelivr.net/npm/svertik/dist/svertik.js';

const scene = await loadScene('scene.json');
const player = await play(scene, '#logo');   // a selector, an <svg>, or a container (an <svg> is made inside)
player.stop();                               // stops the animation and removes its listeners
```

Or install it (`npm install svertik`) and `import { play } from 'svertik'` with a bundler.

- `play(scene, target, options?)` plays a scene and returns its player (below). Options:
  `wire` (`true` toggles an outline view with the W key; off by default so an embedded scene takes no keys; it
  paints SVG), `onFrame` (how long each frame took), `renderer` (`auto`, the default: the GPU where the browser
  has WebGPU, else SVG; `svg`: always SVG). In markup, `data-renderer="svg"`. `player.renderer` says which one paints.
- `loadScene(url)` reads a scene: a project file or a bare scene, with the SVGs it keeps apart (`href`)
  resolved relative to the JSON.
- `mountAll(root?)` plays every marked `<svg>` under `root` (it runs by itself when the page loads).

## Driving it from the page

`play()` returns the player, and leaves it on the `<svg>` as `svg.svertik` too (for scenes mounted from markup):

```js
const player = await play(scene, '#logo');
player.pause();                 // freezes the frame: clock, simulations and pointer stop
player.play();                  // carries on from the same time
player.seek(1.5);               // goes to 1.5 s (paused, it shows that frame and stays paused)
player.restart();               // from zero
player.time(); player.duration(); player.paused();
player.set('density', 0.8);     // a document variable (what formulas read as $density); false if there is none
player.variables();             // { density: 0.8, … }: the document variables that are plain numbers
player.renderer;                // 'gl' (the GPU) or 'svg'
player.stop();                  // stops it for good and removes its listeners
```

A scene in an `<iframe>` (the editor's Play page) takes the same as messages:
`frame.contentWindow.postMessage({ svertik: 'seek', time: 1.5 }, '*')`, with `'play'`, `'pause'`, `'restart'`,
`'set'` (`name`, `value`) and `'state'`. Each is answered with
`{ svertik: 'state', time, duration, paused, variables }`, and the page is told `{ svertik: 'ready', … }` once
the scene plays.

The scene is the same JSON the editor saves (`SceneV1`): objects, their effect stacks, the animation and the
interactions, including pointer gestures such as Mouse Instance and Physics' click, drag and double-click.

## What is downloaded

| | gzip |
| --- | --- |
| the core (always: shapes, animation, filters) | ~64 KB |
| each effect the scene uses | +0.3 KB (simple deformers) … +18 KB (polygon clipping, soft bodies) |
| the SVG importer (only for scenes with raw SVG) | +8.5 KB |
| `opentype.js` (only for scenes with text) | +77 KB |
| svertikGL with three.js (only where the GPU paints) | +273 KB |

Fonts come from Fontsource (jsDelivr) when the scene has text.

## Hosting it yourself

Copy the whole `dist/` folder to your server and point the script at `svertik.js`. Keep the
`effects/` folder next to it: each effect is a chunk of its own, loaded with a relative URL when a scene
needs it. Keep `LICENSE`, `NOTICE`, `SOURCE.txt` and `THIRD-PARTY-NOTICES.txt` with it too: they are
the licence of that code and where its source is.

## License

GPL-3.0-only (the package's `LICENSE`). Versions up to 0.1.0 were released under the MIT License; see `NOTICE`. A page or app that ships `svertik.js` distributes svertik's code: keep the `LICENSE`, `NOTICE`, `SOURCE.txt` and `THIRD-PARTY-NOTICES.txt` of `dist/` with it and offer its source (the commit `SOURCE.txt` names). Your scenes are yours. See "License" in the repository's README.
