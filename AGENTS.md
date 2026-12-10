# svertik Guide for AI Agents (Headless & No-MCP)

> **svertik** is a non-destructive SVG procedural generation and motion graphics engine.  
> Projects and scenes are expressed in **pure JSON (`SceneV1`)**, evaluated through a stack of modifiers on cubic Bézier paths, and output as standard SVG. **No UI or MCP server is needed** to generate demos, construct scenes, or build animated graphics.

---

## Editor UI conventions

- Write user-facing interface text in English, inside `t()` (from `@svertik/ui`, or `@svertik/ui/i18n` in plain modules), with `{name}` placeholders for values instead of template literals; then add its Spanish to `apps/editor/src/i18n/es.ts` (the i18n test lists any missing). Effect, shape and object-kind names stay in English. New or changed effect descriptions need their Spanish in `apps/editor/src/i18n/es-effects.ts`. The editor shows Spanish when the browser asks for it, or when chosen in the svertik menu → Language.
- Use Commit Mono for interface typography, including startup screens and notices.
- Buttons must have square corners (no border radius).
- A button's label stays on one line (Button never wraps its text): give rows of buttons `flex-wrap: wrap` so the buttons move to the next line instead, and keep labels short enough for the panel.
- Avoid decorative separators in notices.

## 📚 Documentation & Reference

- **[Comprehensive Engine & Effects Guide](docs/ENGINE_AND_EFFECTS.md)**: Deep dive into the architecture, execution rules, geometric primitives, and effect parameters, ranges, defaults, and notes.
- **[Scene Recipes (Templates for AI Agents)](docs/SCENE_RECIPES.md)**: 7 fully-formed, validated JSON scene templates (kinetic typography, procedural mandalas, cyberpunk glitch, organic metaballs, mechanical orbital systems, risograph halftone prints, and an interactive physics toy box).
- **Auto-generated Reference Pages**: [`packages/engine/docs/reference/index.md`](packages/engine/docs/reference/index.md) (individual markdown documentation for every effect and shape).

---

## 🚀 Agent Workflow (CLI & Scripts)

### 1. Terminal CLI Execution

Save any scene or project JSON and render it headlessly:

```bash
# Render a static scene to standard SVG
pnpm svertik render scene.json -o out.svg

# Render a crisp PNG (scale x2, solid dark background)
pnpm svertik render scene.json -o out.png --scale 2 --background "#0d0d10"

# Render a specific animation timestamp (seconds)
pnpm svertik render scene.json -o frame.png --time 1.5

# Render the entire animation as numbered PNG frames
pnpm svertik render scene.json --frames ./frames/ --fps 30

# Render a svertikJS script (its default export is the scene; see packages/js/README.md)
pnpm svertik render scene.ts -o out.png

# Dump all effect and primitive parameter schemas in JSON format
pnpm svertik effects --json
```

### 2. Programmatic TypeScript / Node.js

```ts
import { builtins, createEngine, validateScene, type SceneV1 } from '@svertik/engine';

const scene: SceneV1 = {
  version: 1,
  document: { width: 800, height: 450 },
  objects: [
    {
      kind: 'shape',
      id: 'star-1',
      name: 'Star',
      shape: 'star',
      params: { radius: 120, inner: 0.5, points: 5, fill: true, fillColor: '#09fdd1' },
      stack: [
        { id: 'twist-1', type: 'twist', params: { angle: 45, radius: 0.8 } }
      ]
    }
  ]
};

// Always validate: checks for duplicate IDs, unknown params, or missing node targets
const report = validateScene(scene);
if (report.errors.length) console.error('Errors:', report.errors);
if (report.warnings.length) console.warn('Warnings:', report.warnings);

// Evaluate to SVG string
const engine = createEngine(builtins);
const svg = engine.toSVG(scene);
```

For a scene with effects that cut surfaces (Mask, Boolean, Damage, Crack, Voronoi, Partition, Glitch…) or Metaball, `await initKernels()` once before evaluating (from `@svertik/engine`): it loads the Rust kernels the editor, the CLI and Play use, several times faster. Without them the scene still draws, but cut pieces come in another order than in the editor. See Kernels in `docs/ENGINE_AND_EFFECTS.md`.

---

## ⚡ Golden Rules for `SceneV1`

1. **`version: 1`**: Mandatory field.
2. **Layer Order (`objects`)**: The **first object in the array (`index 0`) is drawn in FRONT** (closest to the viewer), identical to layer stacks in Figma or Illustrator.
3. **Unique IDs**: Every `id` across `objects` and modifier `stack` items must be unique within its scene. Compositions have isolated nested scenes, so their internal IDs may repeat in other compositions.
4. **Coordinate System**: Y increases downwards. Rotations are clockwise in degrees. An object's placement goes in its `transform` (`{ x, y, scale, rotation }`, px from where it is drawn; numbers or formulas), never as loose `x`/`y` on the object (validation warns).
5. **Fractions vs Pixels**: Anchors and centres (`center`, `pivot`, `anchor`) use normalized `[fx, fy]` fractions (`0` to `1`, where `[0.5, 0.5]` is the bounding box centre).
6. **Effector Containers (`step`, `stagger`, `range`, `field`, `oscillate`, `wiggle`, `pulse`, `shake`, `each`, `event`)**: Take nested modifiers inside their `children` array. **Never nest an effector inside another effector**.
7. **Filters (`kind: "filter"`) & Masks (`mask`)**: Always execute after the entire geometry stack has evaluated, regardless of array position.
8. **Text (`shape: "text"`)**: Each glyph is converted into an independent vector element, enabling `step`, `stagger`, `range`, or `explosion` to act character-by-character. Its `font` is a Fontsource family (`weight` and `italic` go apart, never inside the name).
9. **Scene notes**: Before editing, animating, or generating a scene, check its optional `notes` field and treat it as user-provided direction. Preserve the notes unless asked to revise them. Notes are project metadata and are not rendered into SVG.
10. **Expressions and custom variables**: A numeric parameter may store `{ "$expr": "...", "fallback": 12 }` instead of a number. Evaluate it per frame with `scene.time` (seconds), `scene.cycle` (completed duration windows, starting at 0), `scene.frame`, `scene.fps` (default 30), `scene.duration`, `scene.progress`, `scene.seedGenerator`, `scene.width` / `scene.height` (the document's size; 0 when the scene has no fixed document), `scene.aspect` (width / height), `scene.dt` (seconds since the previous frame; one frame in renders), `scene.scroll` (0–1, how far the host page has scrolled), `scene.pixelRatio`, `scene.clock.hour` / `minute` / `second` (the real local time, with fractional seconds; renders and exports see 0 so they stay reproducible; a scene that reads the clock repaints every frame), `scene.device.tiltX` / `tiltY` (a phone's or tablet's tilt in Play, −1…1 from how it was held when the sensor started: right and towards the viewer are positive; iOS asks permission on the first tap) and `scene.device.active` (1 while a motion sensor feeds them; 0 on computers and in renders), and the live pointer `scene.mouse.posX`/`posY` (scene coordinates in px, as an object's x/y), `fracX`/`fracY` (0–1 across the document), `down` and `inside` (0/1), `rightDown`/`middleDown` (0/1), `rightClicks` (right clicks so far; reading `scene.mouse.right…` keeps the browser menu away) and `rightDownMs` (ms the right button has been held, as `downMs`), `clicks` (primary clicks so far) and `clickMs` (ms since the last one, 0 before any), `wheel` (accumulated, 1 per 100 px of deltaY, positive = down), `velX`/`velY` (pointer speed in px/s, smoothed, decaying to 0 when it stops), `moving` (0–1: how much it is moving over the document, 0 when it stops or leaves; `smooth(scene.mouse.moving, 1)` for something that follows the pointer while it moves and goes back to its own when it stops) and `downMs` (milliseconds the primary button has been held; after release it keeps the length of the last press, so a click can read how long it was held; 0 before any press). Mouse Instance formulas read them at the input event, so e.g. `scale: 1 + scene.mouse.downMs / 1000` on a click makes a longer press a bigger copy. The pointer is fed only by the players (`createPlayer`, Play); headless renders and the editor canvas see its neutral values (the document centre, not pressed, not inside), and it keeps its last position when it leaves. Document-level numeric variables live in `custom` and are referenced as `$name` (short for `scene.custom.name`, which works too; prefer the short form in new scenes); their values can also be expressions that reference other custom variables. The engine resolves dependencies; missing references and cycles use each expression's `fallback`. Nested compositions have their own `custom` scope. Use only the expression language's math functions (`min`, `max`, `clamp`, `lerp`, `sin`, `cos`, `tan`, `abs`, `round`, `floor`, `ceil`, `sqrt`, `pow`, `exp`, `hypot` (distance: `hypot(dx, dy)`), `atan`, `atan2`; trig works in radians and `deg(x)` turns radians into degrees for angle parameters, `random(min, max, seed?)`), shaping helpers (`map(x, inMin, inMax, outMin, outMax)`, unclamped; `mod(a, b)`, always with the sign of b, unlike `%`; `step(edge, x)`, 0 below edge and 1 from it, a gate since there are no comparisons; `smoothstep(a, b, x)`; `easeIn(t)` / `easeOut(t)` / `easeInOut(t)`, cubic, t clamped to 0–1; `pick(i, a, b, …)`, the value at index i, wrapping, e.g. `pick(mod(scene.mouse.clicks, 3), 10, 20, 40)`; `noise(x, seed?)`, smooth deterministic noise in −1…1 that follows the document seed), the followers `smooth(x, seconds?)` (eases towards x, ~95% of a jump in `seconds`, 0.3 by default) and `spring(x, seconds?, bounce?)` (a spring of that period, 0.5 s, bounce 0–1, 0.5 by default), plus `scene.countDown(seconds)`; this is not JavaScript. `%` after a value with no value after it is a percentage: `50%` is 0.5, so `lerp(20%, 80%, t)` and `1 - 25%` work (fields shown as percentages in the editor store 0–1, as these do); followed by a value it stays the remainder (`scene.time % 2`), and a sign after it belongs to the percentage (`50% - 10%` is 0.4; write `mod(a, -b)` for a remainder by a negative). `smooth` and `spring` remember the previous frame of the engine's frame-by-frame evaluation (players, editor, sequential frame exports): a single-frame render, a look at another time (trails, history), Mouse copies and nested compositions get the target itself (inside an Each every element follows on its own: `spring(scene.mouse.posX, 0.2 + element.index * 0.05)` on a nested Transform is a trail of copies, each with its own lag), and a step back in time or a jump of more than a second restarts them at the target. In Text shape content, `{{scene.time}}` and other numeric expressions interpolate live values, e.g. `{{scene.countDown(10)}}`; use `{{fixed(scene.time, 2)}}` for fixed decimal places or `{{fixed(scene.time, 2, 2)}}` to zero-pad the integer part too. Numeric expressions replace keyframes on the same parameter. Render-time measurements are diagnostic, machine-dependent data and are not expression variables.
11. **Each (per-element formulas)**: `each` is an effector like Step. Effects nested in it apply to every element (Clone copy, letter, tile…) separately, and their formulas read `element.index`, `count`, `row`, `column`, `u`, `v` (0–1 across the grid), `distance` (0 centre → 1 furthest), `random`, `span` (2 for a Clone copy packed 2×2, 1 otherwise) and `x`, `y` (its centre in px, in the drawing's own coordinates: `1 - smoothstep(0, 300, hypot(element.x - $fx, element.y - $fy))` is a falloff around a point). A nested `shapevalues` (Shape) rebuilds each Clone copy of a shape object with other values for its own parameters, e.g. `{ "innerRadius": { "$expr": "19 * (1 - element.distance)", "fallback": 19 } }`; put Each right after the Clone. Each's `where` (a formula of the element, e.g. `step(0.5, element.random)`) leaves out the elements where it gives 0 or less; inside Each, a copy made of several elements (a group's children) has them as its elements, so a nested Boolean subtract cuts a hole in just those copies. `element.*` only works inside Each. See Each in `docs/ENGINE_AND_EFFECTS.md`.
12. **Effect responsibility**: Keep each effect focused on one job and compose effects through the stack. For example, Clone generates and places copies; Color assigns their colours. Avoid adding another effect's styling or geometry responsibilities to an effect just because the combination is useful in one particular case.

Example shared controls in scene JSON:

```json
{
  "custom": {
    "density": 0.65,
    "spacing": { "$expr": "scene.custom.density * 12", "fallback": 7.8 }
  },
  "objects": [
    {
      "kind": "shape",
      "id": "field",
      "name": "Field",
      "shape": "rectangle",
      "params": { "width": { "$expr": "scene.custom.spacing * 100", "fallback": 780 } },
      "stack": []
    }
  ]
}
```

## Driving a playing scene

The page that plays a scene can drive it: `play()` of the web player returns (and leaves on the `<svg>` as `svg.svertik`) `play()`, `pause()`, `paused()`, `seek(seconds)`, `restart()`, `time()`, `duration()`, `set(name, value)` (a document variable of `custom`, what formulas read as `$name`), `variables()` and `stop()`. `createPlayer` has the same as `resume`, `hold`, `held`, `seek`, `time`, `duration`, `setVariable`, `variables`. The Play page in an `<iframe>` takes them as `postMessage({ svertik: 'seek', time: 1.5 })` (`'play'`, `'pause'`, `'restart'`, `'set'` with `name` and `value`, `'state'`) and answers with `{ svertik: 'state', time, duration, paused, variables }`. So a scene meant to be controlled from outside exposes its controls as `custom` variables. See Driving the player in `docs/ENGINE_AND_EFFECTS.md`.

## svertikGL (GPU painting in Play)

Play, the editor canvas and the embeddable player (`apps/player`, `play()` / `data-svertik`; `renderer: 'svg'` or `data-renderer="svg"` to opt out) paint with the GPU where the browser has WebGPU (`?renderer=gl|svg` overrides, and the choice in Play's debug panel is kept for both; without WebGPU it is SVG; the canvas also shows SVG while a text is being typed; exports stay on SVG). Nothing to author: scenes are the same. For thousands of animated copies, write one Clone (optionally followed by Each, Color, Opacity, Tint, Paint and point deformers such as Spherize or Twist): it is one draw on the GPU, while hundreds of separate objects each cost their own. Inside that Each, Transform (Scale X/Y too), one Noise, one Transform 3D, Opacity, Shape and Color (palette by `index`, or Shift with formulas) stay on the GPU, strokes included when the drawing has round joins; a Color may also go between the Clone and the Each, and a group around it may carry filters. A Range, Field or Stagger after that Clone, and an Arrange, stay one draw too (see Fields and Arrange). A Keep Bounds (Edges) holding only such deformers (Twist, Wave, Spherize…) stays on the GPU too. So does a Rigid Pieces right after the Clone (nothing nested, Amount 1, Pivot center): those deformers then move each copy whole. A Particles at the end of its stack, on one shape in plain colours, is simulated and drawn on the GPU (WebGPU): `count` up to 500000 (512 as SVG), and a Wind before it is the air that carries them (`steady: 0`: smoke that only stirs; the object's `blend: "screen"` makes them add up as light; `hole` on a circle emitter: a ring). A Swarm after that Clone (or Clone and Each) is simulated on the GPU too (WebGPU): thousands to tens of thousands of elements; after it, still on the GPU: a Color › Field (up to 8 points) colours each copy by where it is now, and an Arrange (alone, or alone in a Stagger or Range; `resize: false`) takes each copy from where it flies to its counterpart and back as its amount or the Stagger's progress is animated (a flock that writes a word: target a hidden Clone `mode: "object"`, `place: "inside"` of a hidden text with as many copies); a Color › Field after that Arrange colours by where the copy ends up. Other effects that need each copy's place after a Swarm (a Field effector, Arrange with Resize) bring the simulation back to the CPU. A fill whose contours cross (pieces that overlap in one path) keeps that drawing's copies on the CPU: draw SVGs with outlines that don't overlap (the editor offers **Merge overlaps**; `mergeOverlaps(geometry)` in code), and a Random Instance stays on the GPU with up to 64 targets. See svertikGL in `docs/ENGINE_AND_EFFECTS.md`.

## Project files and external SVGs

Projects are JSON (`{ svertik: "project", version: 1, name, script, embedSources?, scene }`, or a bare SceneV1). An object may keep its SVG outside: `source: ""` plus `href: "logo.svg"` (relative to the project file). The CLI reads it next to the file, the player fetches it relative to the JSON, and the editor asks for it on open. When generating scenes, embed `source` unless asked otherwise. See Project files in `docs/ENGINE_AND_EFFECTS.md`.

## Layers

A layer is a top-level `kind: "group"` with `layer: true` and its objects in `children`. When a scene has layers, every top-level object must be a layer (never nested, never a composition). Layers carry no effects, transform, opacity or blend. `visible: false` keeps the layer in the file but leaves it out of rendering and all exports. A scene without layers is one implicit layer. IDs stay unique across layers, so references work between them. See Layers in `docs/ENGINE_AND_EFFECTS.md`.

## Compositions

Store a composition as a `kind: "group"` with `children: []` and `composition: { scene: SceneV1, params?: { time, start, speed, offset, reverse, loop, frameRate }, modulation?: { type, params } }`. The nested scene owns its IDs, notes, document, animation and interactions. References stay inside that scope. `time` normally stores `{ "$expr": "scene.time", "fallback": 0 }` and is evaluated in the parent; descendants use the remapped local clock. `loop` is `hold`, `loop` or `pingpong`. Do not put stored objects in both `children` and `composition.scene.objects`. See the Compositions section of `docs/ENGINE_AND_EFFECTS.md` for the current interaction/cropping limitations.

Composition clock fields support tracks with `on: "composition"`. Numeric time keys can freeze/reverse a scene; a Time expression replaces those keys. `frameRate: 0` means free playback, positive values quantize local time. Clock modulation accepts Oscillate/Wiggle/Pulse/Shake signals in seconds. Named local timeline markers are stored as `animation.markers: [{ id, name, t }]`.

## Random Instance

An instance with `of: ""` and `random: { targets: ["star", "circle", "letter"], seed?: 7 }` (editor: **Utils → Random Instance**, made from the selection) draws one of its targets per copy: add a Clone (Grid, Radial, Linear or Object) to its `stack` and each copy of that first enabled Clone picks a target at random, with repetitions, stable over time. `seed` (default 1, numbers or `{ "$expr", fallback }`) reshuffles the choice. Without a Clone it draws one target. Targets keep their own geometry, paint and effects (not their placement), may be hidden, and belong to the same scene scope; missing ones are skipped, none or a cycle draws nothing. Effects before that Clone apply to each chosen source; effects after it, to the whole collection. Grid spacing follows the first chosen source's bounds; each copy keeps its own size, centred on its cell. For cells that stay the same whichever sources are drawn, give that Clone `cell: "fixed"` with `cellSize: [w, h]` (px) and `cellFit` (`contain`, `cover`, `stretch` or `none`): each copy is fitted into its cell by its own box. As a Mouse Instance's source, each birth picks its own target. See Random Instance in `docs/ENGINE_AND_EFFECTS.md`.

## Events and sound

`event` (Event) applies its nested effects to an element when something happens to it, for `decay` seconds. `trigger: "impact"`: a body of the Gravity or Physics *before it in the same stack* hits something at `threshold` px/s or more (`full`: the speed that counts as strength 1). `trigger: "appear"`, `"disappear"` or `"color"`: the element (Clone copy, letter…) becomes visible (opacity ≥ 50 %), stops being visible or changes its fill (its stroke, for a line with no fill), as the effects before it leave it, compared frame by frame over the last `decay` seconds; no formula needed (e.g. an Each › Opacity that reveals copies, then Event › Appear with a Sound). Nested formulas read `event.strength` (0–1; 1 for Appear, Disappear and Color), `event.age` (s) and `event.speed`, besides `element.*`. Inside it, `sound` (Sound) plays a note per event with Tone.js: `preset` is `wood`, `metal`, `paper`, `glass`, `drum` or `custom`, and `patch` (with `custom`) is a Tone.js instrument and effects written as data, never code: `{ instrument: 'MembraneSynth', options: { … }, note: 'C2', duration: 0.3, effects: [{ effect: 'Reverb', decay: 1.5, wet: 0.2 }] }` (instruments: Synth, MonoSynth, FMSynth, AMSynth, DuoSynth, MembraneSynth, MetalSynth, PluckSynth, NoiseSynth; effects: Reverb, Freeverb, JCReverb, FeedbackDelay, PingPongDelay, Chorus, Phaser, Tremolo, Vibrato, Distortion, Chebyshev, BitCrusher, Filter, AutoFilter, EQ3, Compressor). `volume`, `pitch` (semitones), `sizePitch` (larger elements lower), `pan` (by where it happened). It sounds in the editor while playing and in Play (mute buttons there), and the MP4 export renders it as an AAC track (offline, the same instruments; other exports are silent). The scene's `volume` (0–1, absent = 1; Document › Sound) is the master volume; a composition's scales the Sounds inside it. Example: Gravity with `collisions: true`, then `{ type: 'event', params: { threshold: 150 }, children: [{ type: 'sound', params: { preset: 'metal' } }, { type: 'color', … }] }`.

## Rope and strands

`rope` (Rope) turns every open path into a Verlet chain: `gravity` (fraction of the drawing's size per s²), `damping`, `stiffness` (passes over the links), `segments`, `pointer` + `radius` (a round obstacle; `space: "scene"` with `scene.mouse.posX`/`posY` formulas for the cursor), `settle`. `pin: "both"` (default) hangs it from its two ends; `pin: "start"` leaves the far end free (hair, tentacles, grass), and `keep` (0–1, Keep shape) pulls every point back to where it was drawn, so with `gravity: 0` the strands stand as drawn and sway. A Wind before it blows it (`steady: 0` on that Wind: air that only stirs, eddies and gusts with no push to one side). In Play (svertikGL) a Clone of open stroked paths followed by an optional Wind and a Rope is simulated and drawn on the GPU: hundreds of strands at 60 fps (draw the source so it starts where it is pinned; for strands out of a centre, a line with Transform `rotation: -90` and then Clone `mode: "radial"`, `radius: 0.5`, `align: true`). Use it with `animation.infinite: true`. `ends` (Ends, Draw) puts a round dot at the ends of every open path (`at`: `end`, `start` or `both`; `size` px; `paint: "stroke"` or `"color"` with `color`): after a Rope, a head at the tip of each strand, on the GPU too. For strands of different lengths and angles out of one centre, give that radial Clone `pivot: [0.5, 1]` (the line's inner end) with `scaleMin`/`scaleMax` and `rotateJitter`. For hair growing out of any shape, a line with `angle: -90`, then Clone `mode: "object"`, `place: "contour"`, `align: true`, `pivot: [0.5, 1]`: in Object mode the Pivot is the point of each copy that sits on the outline, so the strands start on it.

## Swarm and colour fields

`swarm` (Motion) moves every element (Clone copy, letter, piece) at `speed` px/s towards the nearest of `goals` (ids of other objects; to follow the pointer, an object whose x/y are `scene.mouse.posX`/`posY` formulas, hidden if wanted), turning `turn` (0–1) of the way each step and wandering `twitch` degrees; `separation` (px, 0 = off) keeps them apart; `alignment` and `cohesion` (0–1, with `range` px: how far each one looks) make each head as its neighbours do and stay with them, a flock that turns as one (starlings: `turn` ~0.05, `alignment` ~0.6, `cohesion` ~0.3, `range` 40–70, `separation` ~12); `arrive` (px, 0 = off) slows them within that distance of their goal so they fill a cloud around it, and `clumps` (0–1) lets them fly closer in drifting patches (denser zones); `orient` turns them the way they travel (draw the source pointing right). It is a simulation that steps on from the previous frame: use it with `animation.infinite: true`. Color `mode: "field"` with `points: ["id", …]` and `radius` (px) colours each element by nearness to those objects, each giving its own fill colour (full at its centre, none at the radius; out of reach the element keeps its colour); the points may be hidden and may move.

## Fields and Arrange

Field (`field`) weighs its nested effects per element by where the element is: `shape` is `circle`, `linear`, `box`, `object` (with `target`: full inside another object's outline as it is now, fading over `distance` outside; the object may be hidden, move, be a text) or `noise` (a soft random pattern over the whole drawing: `frequency` how fine, `coverage` 0–1 how much of it it reaches, `speed` how fast it changes, `seed`). `softness` is how much of the edge is a transition and `curve` how the weight crosses it (`smooth` by default, or `linear`, `ease-in`, `ease-out`, `ease-in-out`, `expo-in`, `expo-out`, `bounce-out`). Several Fields in a row make one area: `blend` (`normal`, `add`, `subtract`, `multiply`, `min`, `max`) joins a Field's weight with that of the Field right before it in the stack, and a Field with no `children` only passes its weight on (a circle, then a `linear` Field with `blend: "multiply"` and the effects: half a circle). `decay` (seconds) leaves a wake: an element the field has left loses its weight over that time; it remembers the frame before as `smooth()` does, so it shows while playing or exporting frame after frame, not in a single-frame render. A Color in `solid`, `gradient` or `palette` mode nested in a Field, Range or Stagger mixes its colour in by the weight. Prefer these controls to per-element formulas. In Play (svertikGL), a Range, Field or Stagger at the end of a stack, after one Clone, is one draw: the engine only works out each copy's weight and the GPU applies the nested Transform, Transform 3D, Noise, Opacity, Color › Shift and Arrange (a nested Color that gives a whole colour, or a Shape, keeps it on the CPU).

Arrange (`arrange`, Motion) moves each element (Clone copy, letter, piece) to where its counterpart sits in another object (`target`), the first to its first, the second to its second, from its place, turn and size to the other's (`turn: false`, `resize: false` switch those off). `amount` (0–1) plays it: animate it, or nest Arrange in a Stagger (one after another), a Field (a sweep) or an Each. Spare elements here shrink away; the target's spare ones grow in at their places (not when nested). The target is usually a hidden object with its own Clone: `{ "type": "stagger", "params": { "progress": 0.5, "direction": "out" }, "children": [{ "type": "arrange", "params": { "target": "ring", "amount": 1 } }] }`. On the GPU too, alone or nested, while the target has no more elements than the object (those that grow in are the engine's).

## Life (cellular automata)

`life` (Life, an effector) runs a cellular automaton on the elements of a grid (Clone grid copies, Mosaic tiles): each element a cell, a generation every `interval` seconds under `rule` (`life` = Conway's B3/S23, `highlife`, `seeds`, `day-night`, `maze`, `coral`, `life-without-death`, `2x2`; `brians-brain` and `star-wars`, where a dying cell goes through states first; `rule-30`, `rule-90`, `rule-110`, one-dimensional: each row the next generation of the one above, rolling up; or `custom` with `custom: "B36/S23"`, `"B2/S/C3"` or `"W30"`). `start: "center"`: one live cell in the middle. Its nested effects apply to the live cells (`fade`: a dead one fades over that many generations). `start: "random"` with `density`, `species`, `seed`; `start: "targets"` with `targets: ["word", "ring"]`: the cells inside each (hidden) object start alive at `density` (1: solid, which Conway's rule hollows out at once; ~0.5: a shape that boils and keeps its outline a while), each target a species, and a newborn takes its neighbours' majority species. After it, an Each reads `element.alive`, `element.age`, `element.species` and `element.state` (0 dead, 1 alive, 2… dying) (e.g. Color `paletteMode: "index"`, `index: element.species`). `time` follows `scene.time`; use `animation.infinite: true`. In Play (svertikGL) a Clone › Life › Each stays one draw: the Each's formulas read `element.alive`, `age` and `species` per copy on the GPU.

## Pieces and copies per piece

`crack` with `pattern: "polygons"` breaks a filled shape into pieces of `sides` sides (3: triangles; 4: four-sided pieces; 5–8: cells of up to that many), `size` px across by `impact` and `grading` times larger far from it. `growth` (0–1) is how far the break has got. `extent: "vector"` with `to` (a fraction of the box, as `impact`) and `fan` (degrees, 90 by default) is a break vector, for `pattern: "impact"` too: the break goes from `impact` towards `to`, within `fan` degrees around that direction, and stops at its end; in Polygons what lies outside stays whole as the last element. In `mode: "shatter"` each piece is an element, in order from the impact and the whole part last: follow it with a Range (`shape: "ramp down"`) or a Stagger (`direction: "out"`, animate `progress`) holding an Explosion to throw the pieces by the impact and leave the rest.

`partition` cuts a filled shape into tilted pieces (`pieces`, `tilt`, `gap`, `balance`, `seed`), each an element; `drift` (0–1) with `speed` and `time` (`{ "$expr": "scene.time" }`) moves the cuts smoothly without reorganising them, and copies placed per piece follow without jumps. A Clone with `mode: "object"`, `place: "inside"` and `perPiece: true` puts one copy per piece of its `target` (any element-tagged geometry: Partition, Voronoi, Mosaic, Crack shatter, Clone): `anchor: "center"` or `"edge"` (resting on a random side, top pointing in, the bottom of its box `margin` px from it), `orient` for centred copies (`"upright"`, `"random"`, `"side"`: parallel to a random side of the piece), `fit: true` scales each copy to the largest size whose outline fits with `margin` (a centred copy moves to the spot where it fits largest), `share` (0–1) leaves some empty, `seed` picks sides and empties. For a composition that changes per visit, use `{ "$expr": "scene.seedGenerator + n" }` seeds with `seedOnLoad: true`. Example: an ellipse with Trim `{ end: 0.5, close: true }` (a half disc), `anchor: "center"`, `orient: "side"`, `fit: true` on a partitioned sheet: half discs floating in the pieces, parallel to their cuts.

## Mouse Instance

An instance with `mouse: { event, rate?, distance?, button?, count?, lifetime?, limit?, offset?, scale?, rotation?, scatter?, scaleVariation?, rotationVariation? }` generates temporary copies from canvas input in `createPlayer`. Events: `click`, `double-click`, `right-click`, `middle-click`, `move`, `wheel-up`, `wheel-down`. `of` links its source (may be hidden). Each copy starts the source animation at zero. `lifetime: 0` retains copies up to `limit`; headless exports have no input/copies. Generators belong to the outer scene; compositions can be sources. See Mouse Instance in `docs/ENGINE_AND_EFFECTS.md`.

`fullViewport` on SceneV1 fills the whole viewport in both Play hosts (off/absent by default), fitted like CSS `object-fit`: `true` or `"contain"` shows the whole document without distortion (bands where the aspect ratio differs), `"cover"` fills the screen and crops the overflow, `"stretch"` fills both axes and distorts. `createPlayer` sets SVG `preserveAspectRatio` to `xMidYMid meet`, `xMidYMid slice` or `none`; document coordinates, editor bounds and headless exports stay unchanged.

`fullViewport: "adapt"` (needs a fixed `document`) instead gives the document the viewport's shape in Play, around the same centre: `scene.width`/`height` and physics walls follow the screen. `adaptContent` (absent = on) scales the content to fit, like Contain, growing the document along the spare axis; `adaptContent: false` keeps the content at 1 document px per CSS px in the middle. Editor: **Document → Fit → Adapt**, **Content**.

`physicsBounds: true` on SceneV1 (needs a fixed `document`; editor: **Document → Walls**) turns the document's edges into static walls for every Physics in the scene (Adapt: the screen's edges), so bodies bounce inside without hidden wall rectangles.

`clipToDocument: true` on SceneV1 hides, in both Play hosts, whatever lies outside the document (by default it overflows the stage and shows in Contain's bands). `createPlayer` applies it as a CSS `clip-path` on the SVG; exports already stop at the document. Editor: **Document → Clip**. Not the editor-only svertik → View → Hide outside.

`background: "#rrggbb"` on SceneV1 (or `#rrggbbaa`, translucent; absent = transparent; editor: **Document → Background**) is the scene's background colour. Exports (SVG, PNG, frames, video, animated SVG, Lottie) draw it over the whole viewBox; both Play hosts paint it on the whole stage, Contain's bands included (Clip clips it too). Use it instead of a full-size background rectangle. The CLI's `--background` replaces it. Colours anywhere may be `#rrggbbaa` (opacity); palette entries stay `#rrggbb`.

`palettes: [{ "name": "Riso", "colors": ["#2f4bd8", "#ff48b0"] }]` on SceneV1 are the document's swatches in colour groups (`#rrggbb`): the editor's Swatches tab edits them and its colour pickers offer them; rendering ignores them. When a scene is built around a palette, store it there too. `readPaletteFile` / `writePaletteFile` read and write `.ase`, `.aco`, `.gpl`, `.hex` and text.

## Position tracks (curved motion paths)

Animate an object's position with one track `{ "on": "node", "param": "position", "keys": [{ "t": 0, "value": [x, y] }, …] }`: between keys it follows a cubic Bézier (automatic, smooth tangents by default), timed by each key's easing along the curve's length. A key may set `"in"` / `"out"` tangents (`[dx, dy]` px from its point, parent axes; `[0, 0]` on both = corner). `"orient": true` on the track turns the object along its path (auto-orient; its own rotation adds on top). Prefer it to separate `x`/`y` tracks, which still work (each axis on its own) and lose to `position` when both exist. The editor draws the selected object's motion path on the canvas with draggable keys and handles. See Animation in `docs/ENGINE_AND_EFFECTS.md`.

## Infinite time and cycle

Set `animation: { duration: 10, infinite: true, loop: false, fps: 30, tracks: [] }` for procedural or interactive scenes that must keep running. In the editor, **Document → Time → Infinite** and **Timeline → Infinite** control the same flag. Off/absent is the existing finite mode. Infinite disables scene Loop; the clock never wraps or stops at `duration`, in editor playback and both Play hosts. The timeline remains editable within its configured duration, and its playhead stays at the end while the elapsed-time counter continues. Pause/resume keeps elapsed time; Go to start resets it.

- `scene.time` and `scene.frame` continue increasing; `scene.duration` remains the configured timeline/export duration. `scene.progress` reaches 1 and stays there.
- `scene.cycle = floor(scene.time / scene.duration)` (0 if duration is non-positive). It is a zero-based counter of completed duration windows, **not an automatic loop**: for duration 10, time 0–9.999 has cycle 0; time 10 has cycle 1; time 180 has cycle 18. Available in numeric formulas, custom variables and Text `{{scene.cycle}}`. It uses the current scene's local clock/duration, so a looping composition's cycle follows its remapped clock, not the parent's elapsed time.
- Tracks are sampled at `min(scene.time, scene.duration)` in Infinite mode and hold that sample afterwards, including track repeats. Expressions and procedural effect clocks continue using the actual elapsed time. Do not loop the root scene to keep a procedural clock alive.
- To repeat authored animation, put it in a composition with `params: { time: { "$expr": "scene.time", "fallback": 0 }, loop: "loop" }`. Parent Infinite and child composition Loop are independent. A composition with `hold` holds its own final frame, unless its own scene is Infinite (`animation.infinite: true`, no final frame): then its clock keeps running past the duration. The editor makes a composition of an Infinite scene Infinite, and gives it a copy of the scene's `custom` variables.
- `sampleScene(scene, seconds)` preserves unbounded elapsed time in `at`; evaluate it with the engine to resolve expressions. Headless frame rendering can sample arbitrary times. Finite SVG/PNG-frame/video exports still use `animation.duration`; Infinite does not request an endless export or record live mouse input. Exception: the editor's MP4 export of an Infinite scene first asks how long the video is (slider and seconds field, never less than `animation.duration`), so a simulation can run on past the timeline.
- Enabling Infinite saves `infinite: true, loop: false`. Disabling it clamps editor time back to duration and leaves Loop off. Imported scenes with both `infinite: true` and `loop: true` use Infinite (validation warns).

Example: `custom: { variation: { "$expr": "scene.cycle", "fallback": 0 } }` exposes a value that changes once per duration window without restarting the scene. Preserve scene notes when adding these controls, and always validate the scene.

## A head start for simulations (`headStart`)

`headStart: 6` on SceneV1 (seconds, 0–10; 0 or absent = off; editor: **Document → Time → Head start**) makes the scene's simulations (Rope, Swarm, Physics, Gravity) begin as if they had already run that long: at scene time 0 they are in motion, not as drawn. It is their Time that goes ahead; timeline tracks, formulas and `scene.time` stay on scene time, and a given time still always gives the same picture. A Swarm catches up at most 5 s (10 s on the GPU). Use it instead of animating towards a first state.

## Re-seeding on a beat (`seedEvery`)

`seedEvery: 1` on SceneV1 (seconds; 0 or absent = off; editor: **Document → Seed generator → Every**) gives `scene.seedGenerator` a new value each interval of scene time: the base seed plus 7919 per elapsed interval, so seeds offset by small numbers (`scene.seedGenerator + 10`) never collide across intervals. Everything linked to the generator (effect seeds, `random()`, layouts) changes on that beat, and the same time always gives the same seed, in Play and exports alike. Compositions without their own seed follow the parent's live seed. Combine it with `animation.infinite: true` for an endless sequence (a looping timeline repeats the sequence each loop). It makes the scene time-driven.

## A new seed per load (`seedOnLoad`)

`seedOnLoad: true` on SceneV1 (editor: **Document → Seed generator → On load**) makes Play draw a fresh `scene.seedGenerator` each time the scene loads, so seeds written as `{ "$expr": "scene.seedGenerator + n", "fallback": … }` and `random()` differ on every visit. The editor and headless exports keep the stored seed (reproducible).

## Deterministic random in ƒx

Use `random(min, max, seed?)` in numeric expressions, custom-variable formulas or text interpolation. It is reproducible, stateless and based on `scene.seedGenerator` plus the optional numeric seed/salt (default 0). Same base seed and salt give the same result regardless of playback time, evaluation order or export; it does not advance an RNG on each call. Bounds are normalized if reversed; equal bounds return that value. Prefer integer salts for per-event or per-cycle variation; negative and fractional salts are supported.

- `random(0, 100)`: one stable value, changed by the document's seed dice.
- `random(0, 100, scene.cycle)`: a stable value within each duration window; changes in the next cycle with Infinite time.
- `random(0, 100, scene.frame)`: changes per frame; `random(0, 100, floor(scene.time * 2))`: changes twice per second.
- `random(0, 100, scene.cycle + 1000)`: a separate stream. Identical seed/salt calls in different fields are correlated; use different salts for independent values. The third argument supplements rather than replaces the document seed.
- `floor(random(0, 6, scene.cycle)) + 1`: an integer from 1 to 6. `random` normally returns a continuous value in `[min, max)`.

There is no `Math.random()` or JavaScript in ƒx. Inputs must be finite; invalid runtime inputs use the numeric expression's fallback. Each composition uses its own/inherited document seed and local clock. Keep the document seed and salts unchanged to reproduce a render.

Mouse Instance numeric controls also accept `{ "$expr": "...", "fallback": number }`, including rate/distance/count/lifetime/limit, scale/rotation and all variation amounts. Offset is `[number | expression, number | expression]` with separate Offset X/Y controls in the inspector. Event/button/source remain selectors. Expressions are sampled **per input event at the parent scene's current playback time**, before throttling; each copy samples and keeps its own birth transform/lifetime. Custom variables, `scene.cycle` and deterministic `random()` work here. Inside Mouse config, `random(-180, 180)` automatically varies per generated copy using an implicit birth-index salt. An explicit third argument overrides it: `random(0, 90, scene.cycle)` shares a sample within the cycle and `scene.frame` within the frame. Outside Mouse-generated copies, omitted salts remain 0 and random values stay stable. Keep finite fallbacks and respect rate/count/limit caps. See Mouse Instance expressions in the comprehensive guide.

Mouse Instance also propagates its implicit per-copy random salt into the source object's shapes, effect stacks (including Paint Amount), custom-variable formulas, text expressions and nested source compositions. `random(0, 1)` in a Cross source's Paint `fillAmount` gives each generated copy its own mix amount, stable over its lifetime. Explicit third arguments still override per-copy variation. The source's saved formula and document seed stay unchanged. Generated composition wrappers carry the runtime `composition.randomSalt` context; agents should not add this field to authored scene JSON. Paint Amount mixes the base fill with Paint's fill color, so choose different colors to see variation.

## Props and Children expressions

Numeric formulas can read `props.name`: each node receives its direct parent’s native numeric values, while custom props defined on ancestors are forwarded through the hierarchy. Native values do not automatically pass from a grandparent; map them through a custom prop on the intermediate node, for example `props: { inheritedRotation: { "$expr": "props.rotation", "fallback": 0 } }`. A parent can read numeric values from direct children with `children["child-id"].property`; IDs are strings, so hyphens are safe. Child references are read-only. The editor’s Props inspector shows incoming values and supports custom numeric values and formulas. A formula can read another value of its own object or effect with `this.name` (shape params, placement, opacity, or the effect's params; use the param key, not the label): e.g. Donut `innerRadius: { "$expr": "this.radius - 50", "fallback": 30 }` keeps the ring 50 px wide. Defaults are readable; cycles/missing names use the fallback. A formula can also read any other object of the same scene with `scene.object.<name>.<value>`: `<name>` is the object's system name, made from its display name (lowercase, no accents, other characters → `_`: "Esféra Roja copia" → `esfera_roja_copia`; repeated names get `_2`, `_3` in layer order). Values: `x`, `y`, `scale`, `rotation`, `opacity`, shape params (defaults too), `props.<name>`, and effects by their name (or type when unnamed), nested: `scene.object.esfera.grid.each.transform.rotation`. Cross-object formulas resolve in passes; cycles and unknown paths use the fallback. The editor rewrites these references when an object or effect is renamed. Compositions keep their own scope.

## Object props and instances with their own values

An object's `props` are its own parameters: numbers, formulas or ranged values as the document's `custom` (`{ "value": 40, "min": 10, "max": 200, "step": 1, "label": "Size", "unit": "px" }`). Its own formulas (shape values, placement, effects) and its descendants' read them as `props.name`. An instance (`kind: "instance"`, `of`) that gives values for props its source declares (`"props": { "size": 100 }`, numbers or formulas; other names are ignored for this) draws the source made again with those values, where the instance is; what it doesn't give stays the source's. So write one object once, hide it (`visible: false`) and vary it per instance: for many variations from one number, declare `seed` and derive the rest with `random(lo, hi, props.seed * 100 + k)` (a different `k` per value); the instance's own placement can read its `props.seed` too. Each such instance evaluates the source's stack on its own (and keeps its own GPU batch); an instance without props shares the source's result as before. Values are numeric. Not for Mouse or Random Instances. Editor: the source's **Props**, and **Props of <name>** on the instance. See Instances with their own values in `docs/ENGINE_AND_EFFECTS.md`.

## Per-click color palettes

For Mouse Instance source colors, use Color `{ "type": "color", "params": { "mode": "palette", "palette": ["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff"], "paletteMode": "random", "seed": 1, "target": "fill" } }`. Palette chooses one exact entry per accepted input emission, shared by all copies from that click; repeats on consecutive clicks are allowed. The source/nested compositions keep the same choice across frames with static settings. No cycle expression is needed. The inspector exposes editable color entries with add/remove controls. `paletteMode: "index"` enables numeric/ƒx `index` (zero-based, floored, wrapping), bypassing automatic per-click choice. Validate non-empty `#rrggbb` arrays. Color's existing `mode: "random"` now varies per generated Mouse copy using its Seed/Variation, rather than repeating the same source color; it is not palette-constrained. Outside Mouse, normal static seeds retain existing deterministic behavior. See the full guide's Color Palette section.

Mouse Instance can gate input with `mouse.target: "<node-id>"` (default empty: whole canvas). An invisible rectangle is sufficient to define a region, e.g. width 400 / height 600 at x=-200 for the left half of an 800×600 document. It uses the target's evaluated closed contours, transforms and animation, even if hidden; paint/filter opacity does not define the region. Outside input is ignored before rate/distance checks or palette selection; missing targets accept nothing and validation warns. Target and source (`of`) are separate same-scope references. The player provides geometry automatically; direct `.event` callers pass an evaluated DocumentResult as argument 6. Mouse's inspector omits generic Display/Interactions/Animate and footer node actions; manage visibility/removal in layers, and styling/animation through its effect stack or source.


A Mouse Instance inside an ordinary group places its copies in that group (on scene time, each existing from its birth). With Physics on the group each click adds a body to the running simulation: Physics is a live world that only steps forward from the previous frame, so a new body joins at its birth without replaying the rest; seeking back restores a snapshot. A Gravity under a Physics group hands its pull and floor to that Physics instead of simulating twice. Physics `poke` (px/s, Click push) makes a click on one of its bodies in Play push it away from the click (recorded as runtime `scene.pokes`; never author it), and that click does not fire Mouse Instances. Physics `burst` (pieces, 0 = off) and `burstSpeed` make a double-click break a body into pieces that fly apart (runtime `scene.bursts`; never author it). Physics `drag: true` (Drag & throw) lets the pointer grab a body with a spring and throw it on release (runtime `scene.drags`). Physics `push` (px, Hover push) lets the pointer sweep the rigid bodies it passes within that radius, without clicking (runtime `scene.sweeps`: the pointer's last second of path; never author it); with `collisions: false` it stays cheap enough for thousands of pieces. See Physics in `docs/ENGINE_AND_EFFECTS.md`. Physics `settle` (Rest after, seconds, 0 = off) holds the world still once nothing has pushed it for that long, slowing it down over the last second: use it so a pile reaches equilibrium (with `bounce` ~0.1 and `friction` ~0.7; the defaults 1 and 0 never settle). Gravity runs in Physics' live world on its own stack: every object (and Clone copy) of a group is its own body, its floor is the document's bottom edge by default (`floorAt: "object"` uses `floor` in fractions of the object's box), it honours Document → Walls and has `settle` (Rest after) too; its input may animate while it falls (Noise, Partition `drift`), but re-cutting it (animating Partition's pieces or balance) changes the bodies themselves.

Mouse output uses the normal effect pipeline: the player materializes each generator as a runtime group containing all live, placed copies, and applies its saved stack once to that collection in order. No Mouse-specific symmetry fields. Add Mirror with `reference: "<Limit-id>", axis: "horizontal", position: 1, original: "keep"` to reflect the output across a hidden Limit rectangle's right edge. Reference is a general Mirror node parameter; empty uses its usual object bounds. Target gates input only, while Mirror can draw outside it. Source effects animate per copy before the generator stack; effects after Mirror process the combined result. Limit/lifetime govern source births, so reflected geometry disappears automatically with them. Stable birth/emission metadata preserves generator-stack Color Random per copy and Palette per click. See the comprehensive guide.
