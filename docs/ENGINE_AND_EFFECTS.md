# Comprehensive svertik Engine & Effects Guide

> **Technical Reference for AI Agents & Headless Developers**<br>
> Complete documentation for authoring procedural SVG motion graphics and scenes directly with `@svertik/engine` and the terminal CLI, **without requiring a graphical user interface (UI) or MCP server**.

---

## 1. Engine Philosophy & Architecture

**svertik** is a non-destructive vector procedural generation and animation engine for SVG. Unlike traditional vector software that destructively bakes coordinates and control points:
1. **The Source Remains Untouched:** Base shapes (primitives or imported SVG files) are never mutated.
2. **Modifier Stack:** Each node maintains a linear stack of modifiers evaluated from top to bottom. Adjusting any parameter recalculates only the affected downstream pipeline using staged step-caching.
3. **Pure Standard SVG:** The engine outputs standard cubic Bézier paths (`<path>`), native SVG attributes, `<defs>` gradients, and standard `<filter>` primitives. There are zero proprietary runtime dependencies for rendering; output SVGs render in any modern browser or SVG viewer.
4. **Deterministic:** All procedural variation (noise, fractures, edge wear, jitter) is governed by an integer `seed`. The identical scene JSON will always produce bit-for-bit identical SVG geometry.

```
┌────────────────────────────────────────────────────────┐
│                   Scene (SceneV1)                      │
│  - Document bounds (fixed viewBox or fit-to-drawing)   │
│  - Objects array (1st element is in FRONT, like layers)│
└──────────────────────────┬─────────────────────────────┘
                           │
             ┌─────────────┴─────────────┐
             ▼                           ▼
      Shape / SVG Object          Instance / Effector
             │                           │
             ▼                           ▼
   ┌───────────────────┐       ┌───────────────────┐
   │   Modifier Stack  │       │   Modifier Stack  │
   │   - Deformers     │       │   - Deformers     │
   │   - Generators    │       │   - Generators    │
   │   - Effectors     │       │   - Effectors     │
   │   - Styles        │       │   - Styles        │
   └─────────┬─────────┘       └─────────┬─────────┘
             │                           │
             ▼                           ▼
     SVG Filters & Mask          SVG Filters & Mask
             │                           │
             └─────────────┬─────────────┘
                           │
                           ▼
                  Flat SVG String
             or Live DOM Mount (<svg>)
```

---

## 2. Headless Operation (No UI or MCP Required)

AI agents can generate scenes to disk and evaluate or render them immediately without opening a browser:

### A. Terminal CLI

```bash
# Render a scene to flat SVG
pnpm svertik render scene.json -o out.svg

# Play it in the browser (--edit: in the editor), on the local server, started if it isn't running
pnpm svertik open scene.json

# Render a high-resolution PNG with background colour
pnpm svertik render scene.json -o out.png --scale 3 --background "#0d0d10"

# Render a specific animation timestamp (e.g. at 1.5 seconds)
pnpm svertik render scene.json -o frame.svg --time 1.5

# Export the entire animation as numbered PNG frames
pnpm svertik render scene.json --frames ./frames/ --fps 30

# Inspect objects, modifiers, and animation tracks
pnpm svertik info scene.json

# Dump the full JSON schema of all effects and shapes
pnpm svertik effects --json
```

### B. Programmatic TypeScript / Node.js

Inside the repository the package is already linked; anywhere else, `npm install @svertik/engine` (and
`@svertik/js` for svertikJS). The CLI runs from the repository only.

```ts
import { builtins, createEngine, validateScene, type SceneV1 } from '@svertik/engine';
import { writeFileSync } from 'node:fs';

const scene: SceneV1 = {
  version: 1,
  document: { width: 800, height: 600, x: 0, y: 0 },
  objects: [
    {
      kind: 'shape',
      id: 'star-1',
      name: 'Star',
      shape: 'star',
      params: { radius: 150, inner: 0.5, points: 6, fillColor: '#09fdd1' },
      stack: [
        { id: 'twist-1', type: 'twist', params: { angle: 45, radius: 0.8 } }
      ]
    }
  ]
};

// 1. Always validate before evaluating
const report = validateScene(scene);
if (report.errors.length > 0) {
  throw new Error(`Scene validation errors: ${report.errors.join(', ')}`);
}

// 2. Instantiate engine with builtin modifiers
const engine = createEngine(builtins);

// 3. Render directly to standalone SVG string
const svg = engine.toSVG(scene);
writeFileSync('out.svg', svg, 'utf8');
```

---

## 3. Scene Specification (`SceneV1`)

A scene is a plain JSON structure typed as `SceneV1`:

```ts
interface SceneV1 {
  version: 1;                         // Required: must be 1
  document?: {                        // Optional: fixed frame/viewBox
    width: number;                    // Canvas width in px
    height: number;                   // Canvas height in px
    x?: number;                       // Centre X coordinate (default 0)
    y?: number;                       // Centre Y coordinate (default 0)
  } | null;
  resolution?: number;                // Curve subdivision tolerance (default 0.01)
  objects: SceneNode[];               // Layer nodes. THE FIRST OBJECT IS IN FRONT!
  animation?: {                       // Optional: keyframe timeline
    duration: number;                 // Total duration in seconds
    loop?: boolean;                   // Repeat loop (default true)
    autoplay?: boolean;               // Autoplay on load
    fps?: number;                     // Animation framerate (default 30)
    tracks: Track[];                  // Animation tracks
  };
  interactions?: Interaction[];       // Optional: hover, click, pointer triggers
}
```

### Critical Rules for AI Agents
1. **Layer Hierarchy:** In `scene.objects`, index `0` is **drawn in front** (closest to the viewer). Subsequent array indices are drawn behind, exactly like layers in Illustrator or Figma.
2. **Unique Identifiers (`id`):** Every node and every modifier inside a `stack` must have a globally unique string `id`. Animation tracks and interactions bind to elements via these IDs.
3. **Coordinate System:**
   - **Y increases downwards.**
   - Rotations are in **degrees clockwise**.
   - `transform.x` and `transform.y` are in pixels relative to the document centre.
4. **Fractions vs Pixels:**
   - Anchor and center parameters (e.g. `center: [0.5, 0.5]`, `pivot: [0.5, 0.5]`) use normalized fractions where `[0.5, 0.5]` is the exact centre of the node's bounding box.
   - Spatial parameters with unit `fraction` (such as `radius: 0.6` in Spherize or Twist) are relative to the bounding box dimension.
5. **Filters & Masks Run Last:** Modifiers of kind `filter` (`shadow`, `blur`, `glow`, `grain`, `displace`, `bevel`, `thicken`, `tone`) and `mask` are applied natively by SVG **after the full geometry stack has evaluated**, regardless of where they sit in the `stack` array.
6. **Expressions:** Supported numeric parameters, including effect seeds, may use `{ "$expr": "...", "fallback": 12 }` instead of a number. Expressions are evaluated per frame with `scene.time` in seconds, `scene.frame`, `scene.fps` (30 by default), `scene.duration`, `scene.progress`, `scene.seedGenerator` (the scene-wide random seed, 1 by default), `scene.width` and `scene.height` (the document's size; 0 when the scene has no fixed document; a nested composition reads its own), `scene.aspect` (width / height, 0 without a document), `scene.dt` (seconds since the previous frame; 1 / fps in renders), `scene.scroll` (0–1, host page scroll), `scene.pixelRatio` and `scene.clock.hour` / `minute` / `second` (real local time with fractional seconds; the players supply them, renders and exports see neutral values so they stay reproducible), `scene.device.tiltX` and `tiltY` (how a phone or tablet is tilted in Play, −1…1 from the position it was held in when the sensor started, axes following the screen: right and the top edge towards the viewer are positive; iOS asks for permission on the first tap on the drawing) and `scene.device.active` (1 while a motion sensor feeds them; 0 on a computer, in renders and exports, so a scene can fall back to the mouse or a scripted path), the live pointer `scene.mouse.posX`, `posY` (scene coordinates in px), `fracX`, `fracY` (0–1 across the viewBox), `down`, `inside` (0/1), `rightDown`, `middleDown`, `clicks` (primary clicks so far), `clickMs` (ms since the last, 0 before any), `rightClicks` (right clicks so far; reading `scene.mouse.right…` keeps the browser menu away), `rightDownMs` (ms the right button has been held, as `downMs`), `wheel` (accumulated: 1 per 100 px of deltaY, positive = down), `velX`, `velY` (px/s, smoothed; 0 once it stops) and `downMs` (ms the primary button has been held; after release, the length of the last press, 0 before any; Mouse Instance formulas see all of these at the input event); fed by the players, neutral in headless renders; a nested composition sees the parent's values as they are), and custom document variables such as `scene.custom.density`. Custom variables can be numbers or expressions that reference other custom variables; dependencies are resolved automatically and cycles use the stored fallback values. Variables are scoped to their scene, so nested compositions use their own variables. The safe math language supports `min`, `max`, `clamp`, `lerp`, `sin`, `cos`, `tan`, `abs`, `round`, `floor`, `ceil`, `sqrt`, `pow`, `exp`, `hypot` (distance: `hypot(dx, dy)`), `atan`, `atan2`, `deg` (radians to degrees), `pi`, and `e`, plus `scene.countDown(seconds)`; it does not execute JavaScript. `%` after a value is a percentage when no value follows it: `50%` is 0.5 (`lerp(20%, 80%, t)`, `1 - 25%`, `30% * scene.custom.k`), matching the editor's percentage fields, which store 0–1; followed by a number, a name or `(` it is the remainder (`scene.time % 2`), and a `+` or `-` after it belongs to the percentage (`50% - 10%` is 0.4; use `mod(a, -b)` for a remainder by a negative). A formula may span several lines and be indented freely (spaces and line breaks don't change it), up to 4096 characters; in the editor, a ƒx field shows its formula on one line and a click opens it in the formula editor below the canvas, titled Object › Effect › field (turning a field into a formula opens it there directly). The editor's **Console** (status bar) evaluates an expression at the current time as you type it, with suggestions and parameter help, pins live expressions on top, and runs commands: `play()`, `pause()`, `stop()`, `goto(seconds)`, `frame(n)`, `select(name)`, `set(name.value, number)`, `seed(n?)`, `undo()`, `redo()`, `objects()`, `pin(expression)`, `unpin()`, `clear()`, `help()`. Shaping helpers: `map(x, inMin, inMax, outMin, outMax)` (unclamped), `mod(a, b)` (sign of b: `mod(-1, 3)` is 2, where `%` gives -1), `step(edge, x)` (0 below edge, 1 from it: a gate, since there are no comparisons), `smoothstep(a, b, x)`, `easeIn(t)` / `easeOut(t)` / `easeInOut(t)` (cubic, t clamped to 0–1), `pick(i, a, b, …)` (value at index i from 0, wrapping: `pick(mod(scene.mouse.clicks, 3), 10, 20, 40)` steps through them on each click) and `noise(x, seed?)` (smooth deterministic noise in −1…1, e.g. `40 * noise(scene.time)`; follows the document seed, the optional seed picks another curve); over a plane or space, `noise2(x, y, z?)`, `perlin(x, y, z?)` (−1…1), `fbm(x, y, z?, octaves?)` (layered: clouds, terrain), `worley(x, y, z?, jitter?)` (distance to the nearest random point: cells, bubbles) and `cells(x, y, z?)` (one random 0–1 per cell); in a Texture's Custom formula these are three.js's MaterialX noises on the GPU). Followers: `smooth(x, seconds?)` eases towards x, reaching about 95% of a jump in `seconds` (0.3 by default); `spring(x, seconds?, bounce?)` follows x like a spring of that period (0.5 s) with bounce 0–1 (0.5; 0 never overshoots). Both remember the previous frame of the engine's frame-by-frame evaluation (players, editor, frame exports rendered in order with one engine), so `smooth(scene.mouse.posX, 0.4)` follows the pointer with lag. Without that memory (a single-frame render, looks at other times for trails or history, Mouse copies, nested compositions) they return x; a step back in time or a jump of more than a second restarts them at x. Text shape content also interpolates expressions inside braces, e.g. `{{scene.time}}` or `{{scene.countDown(10)}}`; use `{{fixed(scene.time, 2)}}` to keep exactly two decimal places, optionally zero-padding the integer part with `{{fixed(scene.time, 2, 2)}}`. A numeric expression replaces keyframes on the same parameter. Render-time measurements are machine-dependent diagnostics and are not available to expressions. `$name` is short for `scene.custom.name` (`$orbit * cos(scene.time * $pace)`); both forms work, and the editor rewrites them when a variable is renamed. A variable (document `custom` or object `props`) may also be `{ "value": 5, "type": "integer" }` (read rounded), `{ "value": 1, "type": "switch" }` (1 on, 0 off) or `{ "type": "text", "value": "Hola" }` (formulas can't read it; a Text shows it with `{{$name}}` or `{{props.name}}`, and `char($name, i)` / `word($name, i)` take it), and any of them a `label` (title) and a `description` (what it changes, shown beside it in the editor); `variableUses(scene, name, ownerId?)` lists the objects, effects and variables that read one (the editor's uses button).

### Props and Children expressions

Numeric formulas in a node can read `props.name`. A child receives the direct parent’s native numeric values (shape parameters, transform and opacity) plus custom props explicitly declared on ancestors. Native values are local to the direct parent; they are not implicitly forwarded from a grandparent. To forward or rename one, add a custom prop on the intermediate parent, for example `{ "$expr": "props.rotation", "fallback": 0 }` under `props.inheritedRotation`. Custom props flow to descendants and may be overridden lower in the hierarchy.

A parent can read a numeric value from a direct child with `children["child-id"].property`, for example `children["shape-1"].rotation`. The child ID is a string, so hyphens are safe. Child references are read-only and direct-child only; use custom props to forward values across levels. Missing or unresolved references use the expression fallback. The editor’s **Props** section shows incoming values and lets you define custom numeric props, including formulas.

A formula can also read another value of its own object or effect with `this.name`: the shape's parameters, its placement (`x`, `y`, `scale`, `rotation`…) and `opacity`, or the effect's own parameters. Use the parameter's key, not its inspector label: a Donut whose ring is always 50 px wide stores `innerRadius: { "$expr": "this.radius - 50", "fallback": 30 }` (the inspector shows `radius` as Outer). Values left at their default are readable too. Formulas that read each other resolve in dependency order; a cycle or a missing name uses the fallback. The ƒx reference lists the `this.*` names of the selection.

Any other object of the same scene can be read with `scene.object.<name>.<value>`. The name is the object's **system name**, made from its display name: lowercase, without accents, every other character becomes `_` ("Esféra Roja copia" → `esfera_roja_copia`); a name that starts with a digit gets a leading `_`, and repeated names get `_2`, `_3`… in layer order. It reads the object's placement (`x`, `y`, `scale`, `rotation`), `opacity`, its shape values (also those left at their default) and `props.<name>`; its effects go by their name (or their type when unnamed) and nest: `scene.object.esfera.grid.each.transform.rotation`. Values are those of the current frame, with keyframes and formulas applied; formulas that read each other across objects resolve in passes, and a cycle or an unknown path uses the fallback. Document variables can read objects too. Per-copy values computed inside Each are not readable from outside. In the editor, renaming an object or an effect rewrites the formulas that refer to it. A nested composition is its own scope.

### Fields and Arrange

Field (`field`) weighs its nested effects per element by where the element is: `shape` is `circle`, `linear`, `box`, `object` (with `target`: full inside another object's outline as it is now, fading over `distance` outside, or with `edge: true` (Outline only) full on its outline and fading over `distance` to both sides, a band that follows the edge; the object may be hidden, move, be a text), `image` (with `target`: each element weighs as bright as that object is under its centre, white 1 and black or nothing 0, with its fills, plain, gradient or picture, one over another as drawn now; a hidden photo turns a Clone of dots into a portrait; `curve` shapes the brightness, `invert` takes the dark parts; `softness` doesn't apply) or `noise` (a soft random pattern over the whole drawing: `frequency` how fine, `coverage` 0–1 how much of it it reaches, `speed` how fast it changes, `seed`). `softness` is how much of the edge is a transition and `curve` how the weight crosses it (`smooth` by default, or `linear`, `ease-in`, `ease-out`, `ease-in-out`, `expo-in`, `expo-out`, `bounce-out`). Several Fields in a row make one area: `blend` (`normal`, `add`, `subtract`, `multiply`, `min`, `max`) joins a Field's weight with that of the Field right before it in the stack, and a Field with no `children` only passes its weight on (a circle, then a `linear` Field with `blend: "multiply"` and the effects: half a circle). `decay` (seconds) leaves a wake: an element the field has left loses its weight over that time; it remembers the frame before as `smooth()` does, so it shows while playing or exporting frame after frame, not in a single-frame render. A Color in `solid`, `gradient` or `palette` mode nested in a Field, Range or Stagger mixes its colour in by the weight. Prefer these controls to per-element formulas. In Play (svertikGL), a Range, Field or Stagger at the end of a stack, after one Clone, is one draw: the engine only works out each copy's weight and the GPU applies the nested Transform, Transform 3D, Noise, Opacity, Color › Shift and Arrange, and mixes in a nested Color › Solid or Palette (first in the list, no formulas) by the weight (a Color › Gradient or Random, or a Shape, keeps it on the CPU). A Field › Noise (by each element's centre, `curve` `smooth` or `linear`, no `decay`, no nested whole colour), also after up to three Fields › Noise joined by `blend`, is weighed by the GPU itself: prefer it for thousands of copies.

Arrange (`arrange`, Motion) moves each element (Clone copy, letter, piece) to where its counterpart sits in another object (`target`), the first to its first, the second to its second, from its place, turn and size to the other's (`turn: false`, `resize: false` switch those off). `amount` (0–1) plays it: animate it, or nest Arrange in a Stagger (one after another), a Field (a sweep) or an Each. Spare elements here shrink away; the target's spare ones grow in at their places (not when nested). The target is usually a hidden object with its own Clone: `{ "type": "stagger", "params": { "progress": 0.5, "direction": "out" }, "children": [{ "type": "arrange", "params": { "target": "ring", "amount": 1 } }] }`. On the GPU too, alone or nested, while the target has no more elements than the object (those that grow in are the engine's).

### Life: cellular automata on a grid

**Life** (`type: "life"`, an effector) treats the elements of a grid (a Clone grid's copies, Mosaic tiles) as cells, alive or dead, and lets a generation go by every **Interval** seconds under the **Rule**: Life (Conway's B3/S23: born with three live neighbours, survives with two or three), HighLife, Seeds, Day & Night, Maze, Coral, Life without death, 2×2; Brian's Brain (`B2/S/C3`) and Star Wars (`B2/S345/C4`), Generations rules where a cell that dies goes through C − 2 dying states before it is dead, and nothing is born there meanwhile; Rule 30, 90 and 110 (`W30`…), elementary automata in one dimension: the top row is the first generation (a column starts alive if any of its cells does), each row below the next, and once the grid is full the rows roll up, the newest at the bottom; or Custom: `B36/S23`, `B2/S/C3` or `W` and a number from 0 to 255. The effects nested in it apply to the cells alive, as a Field's do to its weight; **Fade** keeps a dead cell fading for that many generations. **Start → Center** brings one cell to life in the middle (for a rule in one dimension, the top row's middle: Rule 30's classic triangle). **Start → Random** fills the grid at **Density** with **Species** kinds of cell (**Seed** reshuffles them); **Start → Targets** makes the cells whose centre is inside each target object start alive (at **Density**: 100 % fills a shape solid, which Conway's rule hollows out in a few generations; around 50 % fills it with scattered life that boils and keeps its outline a while), each target a species (1 for the first, 2 for the second…), and a cell that is born takes the species most of its live neighbours have, so two or more shapes compete. **Wrap edges** joins the borders. After it, an Each reads `element.alive` (0/1), `element.age` (generations alive), `element.species` (0 when dead) and `element.state` (0 dead, 1 alive, 2… dying: a palette by state shows Brian's Brain). **Time** follows `scene.time`: the generation at a time is worked out from the start (carried on from the last one while time goes forward), so a time always gives the same picture. In Play (svertikGL) a Clone followed by Life and an Each is one draw: the engine works out the generation, the GPU places and colours every cell.

```json
{ "id": "life", "type": "life", "params": { "start": "targets", "targets": ["word", "ring"], "interval": 0.12, "fade": 6 },
  "children": [{ "id": "grow", "type": "transform", "params": { "scale": 2.8 } }] },
{ "id": "paint", "type": "each", "params": {}, "children": [
  { "id": "c", "type": "color", "params": { "mode": "palette", "paletteMode": "index", "palette": ["#26262c", "#ff4fa3", "#09fdd1"], "index": { "$expr": "element.species", "fallback": 0 } } }] }
```

### Each: per-element formulas

**Each** (`type: "each"`, Effect menu) is an effector like Step: the effects nested in it apply to every element separately (Clone copies, letters, Mosaic tiles…), and their numeric formulas can read the element being processed: `element.index` (from 0), `element.count`, `element.row` and `element.column` (Clone grid, from 0), `element.u` and `element.v` (place across the grid, 0–1; along the elements outside a grid), `element.distance` (0 at the centre of the elements, 1 for the furthest), `element.random` (a fixed 0–1 number per element; Each's Random seed varies it), `element.span` (Clone grid cells the element covers along each side: 2 for a copy packed 2×2 by Pack large copies, 1 otherwise; e.g. a gap that stays the same width in big and small copies), `element.ring` (its ring in a radial Clone: 1 the innermost, up to Rings; 0 outside one), `element.speed`, `element.pressure` and `element.time` (for a Clone › Object › Contour along a stroke drawn with the Pencil: how fast it was drawn there in px/s, the pen's pressure 0–1 (a mouse gives 0.5) and when, in seconds from the stroke's start; 0 otherwise: e.g. `scale: map(element.speed, 0, 2500, 1.6, 0.3)`, smaller where the hand went faster) and `element.x` / `element.y` (the centre of the element in px, in the drawing's own coordinates, the ones a nested Transform's x and y move it in; e.g. a falloff around a point: `1 - smoothstep(0, 300, hypot(element.x - $fx, element.y - $fy))`), plus everything else formulas read (`scene.*`, `props.*`, math). `element.*` is only available inside Each.

A **Gravity** nested in a Field, Range or Stagger drops its elements in one world, each with the pull (measured on the whole drawing) times its weight; `collisions` works among them. Moving the Field starts the fall again from where the elements are drawn. With a Field on an `object`, `distance` is a fraction of the drawing's larger side: 0.01–0.02 keeps it to the outline.

A **Shape** (`type: "shapevalues"`) nested in Each rebuilds every copy of a shape object with other values for the shape's own numeric parameters, by their scene names. It needs copies a Clone placed, so put Each right after the Clone.

```json
{ "kind": "shape", "id": "donut", "name": "Donut", "shape": "donut",
  "params": { "radius": 26, "innerRadius": 19, "fill": true },
  "stack": [
    { "id": "grid", "type": "clone", "params": { "mode": "grid", "columns": 21, "rows": 14 } },
    { "id": "each-1", "type": "each", "params": { "seed": 1 }, "children": [
      { "id": "shape-1", "type": "shapevalues", "params": { "innerRadius": { "$expr": "19 * (1 - element.distance)", "fallback": 19 } } },
      { "id": "turn-1", "type": "transform", "params": { "rotation": { "$expr": "360 * element.random", "fallback": 0 } } }
    ] }
  ] }
```

Validation warns about a Shape outside Each, on something that is not a shape object, or with names that are not numeric parameters of the shape. Scenes saved by 0.0.8 with a node-level `each` are converted to Each › Shape when the editor opens them.

**Where** (`where`, default 1) picks the elements Each acts on: a formula of the element, and Each leaves out those where it gives 0 or less (`step(0.5, element.random)`: about half, at random; Random seed reshuffles them). Inside Each, a copy made of several elements (a group's children, a copy of copies) has them as its elements again, so effects that work between elements (Boolean, Step…) work within each copy. A plus with a hole in some copies: a group of a small square in front of a Cross, a Clone, then

```json
{ "id": "holes", "type": "each", "params": { "where": { "$expr": "step(0.5, element.random)", "fallback": 1 } },
  "children": [{ "id": "cut", "type": "boolean", "params": { "mode": "subtract" } }] }
```

where the copies left out keep the small square over the Cross, the same colour once a Color paints the copy.

---

## 4. Node Types (`SceneNode`)

Every node in `objects` includes:
- `id`: Unique string.
- `name`: Human-readable label.
- `stack`: Array of `ModifierInstance[]`.
- `transform`: `{ x?: number, y?: number, scale?: number, rotation?: number, flipX?: boolean, flipY?: boolean, pivot?: [fx, fy] }`.
- `opacity`: Number between `0` (transparent) and `1` (opaque).
- `blend`: CSS blend mode (`"normal"`, `"multiply"`, `"screen"`, `"overlay"`, `"darken"`, `"lighten"`, `"color-dodge"`, `"color-burn"`, `"hard-light"`, `"soft-light"`, `"difference"`, `"exclusion"`, `"hue"`, `"saturation"`, `"color"`, `"luminosity"`).
- `visible`: Boolean flag (`true`/`false`).

#### Keep and Sort

Two more effects of the Effect menu read the same `element.*` values as Each, worked out per element:

- **Keep** (`keep`, `where`): leaves only the elements where the formula gives more than 0. The others are gone for what follows, which counts and numbers only those left (`element.index`, `count`). Each's own `where` only leaves elements out of its nested effects; use Keep to remove them. `1 - step(0.7, element.distance)` cuts a grid Clone to a disc; `step(0.5, element.random)` leaves about half.
- **Sort** (`sort`, `by`, `reverse`): draws the elements in the order of the formula, the highest in front (`reverse`: the lowest). Equal values keep their order, and what follows sees them numbered in the new order. `-element.distance` puts the middle in front (a cluster); `element.y` draws the lower ones in front.

Both run on the CPU: after them a Clone's copies are drawn one by one, not as one GPU draw. Nested in a Range, Field or Stagger, Keep goes by the weight instead: of the elements its Where leaves out (Where 0: all), only a share as large as each one's weight goes, drawn at random by its Seed. That stays on the GPU after a Clone, and it is how a picture becomes density: a Clone grid of tiny dots with `jitter`, then Field `shape: "image"` (`target`: a hidden map, `invert: true`) holding Keep `where: 0` leaves the dots where the map is bright (strokes count: wide soft strokes draw folds of dust).

#### Layers and Cast Shadow

Layers (`layers`, Cut) cuts the drawing into a stack of layers, one inside the other, each an element (`element.index` 0 the drawing itself at the bottom, each next one over it). `source: "distance"`: the part of the drawing at least `step` px from its outline, 2 × `step`, and so on (terraces parallel to it); `source: "inflate"`: the drawing blown up as Relief › Inflate's membrane, cut at heights `step` px apart (smooth hills, one on each lobe; join shapes with Metaball first). `count` stops them after so many (0: as many as fit). `source: "image"` with `map` (an object's id, usually hidden): the parts of the drawing where that object is at least so bright, `count` levels evenly from black to white (0: 16), its brightness softened first by `smoothing` px: isolines of a picture. A linear gradient gives straight bands; a grey shape over it, half transparent, flattens the gradient there so the bands widen into it (a letter that shows up in the stripes); a Noise after it bends every band alike, and Cast Shadow before that Noise keeps its shadows cached while the map stands still. Every filled shape is taken as one outline; the layers are smooth curves through the field's levels. Cast Shadow (`castshadow`, Style) gives every element its own soft shadow drawn just behind it, over the elements before it: `offset` ([x, y] px), `softness` (px past the outline), `color`, `opacity`; vectors (the outline and fainter outlines further out, as Feather › Contour), cached per outline so a moving stack stays cheap. `stretch` (0: off) is light grazing past things that stand up: the shadow is the element stretched away from its base (its side opposite `offset`) towards `offset`, up to `stretch` × its height at each point, fading as it goes, so tall parts cast long shadows and low parts short ones (then `softness` is not used): after Ribs, `{ "offset": [0, -1], "stretch": 0.35, "opacity": 0.7 }` darkens the ribs behind where the ribs in front rise, and leaves the flat ones clean. Paper cut in layers: a word grown with Expand, then `{ "type": "layers", "params": { "step": 14, "count": 8 } }`, an Each with Transform `y: element.index * -6` and Color › Palette (`paletteMode: "index"`, `index: element.index`), then `{ "type": "castshadow", "params": { "offset": [0, 6], "softness": 8, "opacity": 0.45 } }`.

#### Tunnel

Tunnel (`tunnel`, Deform) wraps the drawing around a centre: across it goes around (`width` px cover `sweep` degrees, clockwise, the drawing's middle at the top; `width` 0: the drawing's own width) and down it goes in. `profile: "tunnel"` takes it towards the centre ever faster, r = `radius` · e^(−k·(y − middle)) with k = sweep / width, so it keeps angles and proportions: a grid of squares becomes rings of squares shrinking towards the middle (it never reaches it); `radius` (px) is where the drawing's middle row goes. `profile: "disc"` takes it in evenly, its top edge at `radius` and its bottom edge at the centre. Drawings with the same middle and `width` wrap alike whatever their size: grids of tiles of several sizes (one Clone each, one draw each) stay nested. `shift` (px) moves the drawing down before it is wrapped, `turn` (degrees) turns it, `center` (fractions of the drawing's box) places it. A flight into a tunnel: Clone a tile in a grid (`cell: "fixed"`, 24 columns, 34 rows), an Each › Color whose formula repeats every two rows (`mod(element.row, 2)`), then `{ "type": "tunnel", "params": { "radius": 1500, "shift": { "$expr": "mod(scene.time * 70, 200)", "fallback": 0 }, "turn": { "$expr": "scene.time * 4", "fallback": 0 } } }`: Shift loops over two rows, so the flight never jumps. In svertikGL it is a warp on the GPU, after a Clone too (one draw).

#### Ribs

Ribs (`ribs`, Cut) cuts the drawing like a body by parallel planes, `spacing` px apart along `angle` (degrees): each cut is a rib standing up, its foot the cut line inside the drawing and its top that line raised by `thickness` plus `lift` × the body's height there (0–1). `source: "inflate"` (Relief's Inflate membrane: a hill on every lobe), `"distance"` (a ridge along its middle) or `"image"` with `map` (another object's brightness: white high, black flat; `smoothing` px softens it). The height is read smoothly between the field's texels and each rib's top is a smooth curve. Seen a little from above, the nearer ribs hide the ones behind; each rib is an element, the furthest first. White stripes on black with a letter rising in them: a full-frame white rectangle with `{ "type": "ribs", "params": { "source": "image", "map": "map", "smoothing": 45, "spacing": 44, "angle": 0, "lift": 230, "thickness": 20 } }`, where `map` is a hidden group of a large white letter over a black rectangle, then `{ "type": "castshadow", "params": { "offset": [0, -1], "stretch": 0.35, "opacity": 0.7 } }`: the raised ribs shade the ones behind, the flat stripes stay clean.

#### Echo

**Echo** (`echo`, Repeat menu) draws copies of the drawing as it was earlier in the animation: `count` echoes, `delay` seconds apart (negative: as it will be), behind it (`order: "back"`) or in front (`"front"`, the farthest on top: rings of a growing shape). Animate the object's scale, position or shape and the echoes trail it. `follow` (on by default) keeps each echo where the object was then, with its animated position, scale and turn; off, only the drawing's own changes echo (what its stack made before Echo). `fade` is how much of the previous echo's opacity each keeps. Before time 0 there is nothing to echo, unless `loop` takes those times from the end of the timeline (a seamless loop of a repeating animation). Each echo is an element (`element.index` 0 is the drawing, 1 the nearest echo), so a Color in `gradient` or `palette` mode, an Each, a Field or a Stagger after it styles them: `{ "type": "echo", "params": { "count": 14, "delay": 0.12, "order": "front" } }, { "type": "color", "params": { "mode": "gradient", "from": "#b81d00", "to": "#fff3c4" } }` over a text that grows from scale 0.08 to 1. Echo reads its own input at past times (as Physics and Event do): the scene is evaluated at each echo's time, on the frame grid, so playing adds about one evaluation per frame and the same time always gives the same picture. A Physics or Event earlier in the same stack is cut out of what the echoes see.

### Node Kinds

| `kind` | Additional Properties | Description |
|---|---|---|
| `shape` | `shape: string`, `params: Record<string, unknown>` | Parametric vector primitive (`rectangle`, `ellipse`, `polygon`, `star`, `line`, `spiral`, `text`, `cross`, `pawn`). |
| `object` | `source: string`, `href?: string` | Raw SVG string imported directly (`<svg viewBox="...">...</svg>`). With `href` and an empty `source`, the SVG lives outside the project (see below). |
| `group` | `children: SceneNode[]`, `layer?: boolean` | Container for child nodes. The group's `stack` acts upon all children as individual elements. With `layer: true` it is a layer (see Layers). |
| `instance` | `of: string` | Dynamic live copy of another node (`of` specifies the target node `id`). Inherits source effects while adding its own independent transform and stacked modifiers. With `random: { targets, seed? }` (and `of: ""`) it is a **Random Instance**: each Clone or Clone 3D copy draws one of the targets at random (see Random Instance). |
| `effector` | `targets: string[]`, `delay?: number` | Invisible utility node. Injects its own `stack` into each target node separately. `delay` (seconds) staggers the animation timing per target. A `field` in its stack measures in the scene instead: `center`, `width`, `height` and `distance` are fractions of the document (1000 × 1000 at the origin without one), shared by all targets, so objects outside the field are left alone. Targets inside transformed groups are measured in their group's coordinates. |

### Project files and external SVGs

The editor saves a project as JSON: `{ "svertik": "project", "version": 1, "name", "canvas"?, "script", "embedSources"?, "scene": SceneV1 }`. Every host also opens a bare SceneV1. By default imported SVGs are embedded in each object's `source`. With **Document → Included SVGs** off (`embedSources: false`), each object keeps `source: ""` and an `href`: a file name relative to the project (identical SVGs share one file; different ones never do, e.g. `logo.svg`, `logo-2.svg`). Saving then writes those files next to the project: the editor asks once for the project's folder (browsers can't write beside a saved file otherwise) and rewrites only the files that changed; without folder access it downloads them.

- **CLI:** reads each `href` next to the project file and fails naming the missing file.
- **Player:** `loadScene(url)` fetches each `href` relative to the JSON's URL; inline `data-svertik-scene` resolves against the page.
- **Editor:** opening such a project asks for the missing SVGs (choose them or drop them on the canvas, matched by file name). Until then those objects draw nothing and validation warns.
- **API:** `detachSources(scene)` → `{ scene, files }`, `missingSources(scene)`, `attachSources(scene, files)`, `resolveSources(scene, read)`.

**Fills whose pieces overlap.** svertikGL fills all of a drawing's copies at once (a Clone's, a Random Instance's) only when none of the contours of each fill crosses another or itself. An SVG drawn with overlapping pieces in one fill (two bars of a hash laid over each other, an X of two crossing bands) still draws the same, but copy by copy on the CPU, which costs far more with hundreds of copies and every time they are made again (a reshuffle). Importing such an SVG shows a notice with **Merge overlaps**, and the object's inspector keeps that button while it has any: each such fill becomes the surface it paints, under its own fill rule (even-odd: where pieces overlap is a hole; nonzero: it is painted), as contours that never cross; a stroke stays as it was, on its own. Curves become short straight pieces, and Undo brings the original back. In code: `overlappingFills(geometry)` lists them and `mergeOverlaps(geometry)` makes them so (`importSVG` and `toSVG` to go from and back to SVG). When drawing for svertik, give each fill outlines that don't overlap: one path per design is fine.

### Image adjustments

Colour corrections of a picture are effects of the stack, in **Filters › Image adjustments**, one each, and only for images (on anything without a picture they do nothing; the editor offers them only with an image selected). Each adds its step to what the picture already has, so they add up in the stack's order, with their values as numbers, formulas or keys like any other effect's:

- In the colour matrix, in the stack's order: `brightness` (`amount` −1…1, multiplies: 0.5 is 1.5×), `contrast` (`amount` −1…1, about mid grey), `levels` (`black` 0–0.95 and `white` 0.05–1: the rest stretched between them), `fade` (`amount` 0–1, blacks lifted towards grey, whites kept), `saturation` (`amount` −1 grey … 1 twice as vivid), `hue` (`angle`, degrees), `temperature` (`amount` −1 cool … 1 warm), `tintbalance` (Tint balance, `amount` −1 green … 1 magenta), `sepia`, `invert` and `colorize` (`amount` 0–1; Colorize with its `color`, `#rrggbb`: the picture in that one colour, each pixel as light as it was, mid grey giving the colour itself). Hue, saturation, sepia, brightness, contrast and invert are the CSS / SVG filter shorthands (W3C Filter Effects matrices).
- Wherever they are in the stack: before the matrix a curve per channel, `gamma` (`gamma` 0.2–5, 1 as it is; above 1 lightens the mid tones; two multiply), then `shadows` and `highlights` (`amount` −1…1: the dark or the light tones raised or lowered, black and white kept; two add up); after the matrix `vibrance` (`amount` −1…1: duller colours saturated more than vivid ones; SVG draws it as a plain saturation), `posterize` (`levels` 2–16 a channel) and `threshold` (`level` 0–1: white where the luminance reaches it, black elsewhere); a second Posterize or Threshold replaces the first.

They change the picture's colours, not the drawing, so the rest of the stack works as ever, and on the GPU a deformed picture keeps them (they may go before or after the deformers). SVG draws them as filter primitives on the `<image>` (a table, a colour matrix, discrete tables), svertikGL in the picture's own shader: next to free. `composeAdjust(a, type, params)` adds one step, `adjustPixel(a, r, g, b)` gives one pixel. Editor: the image's **Adjust** section (after Display, while its stack has adjustments on) has **Apply**, which after a warning writes them into the picture's pixels (PNG, or JPEG if it was one; formulas with their value at the current time) and removes them and their keys; only Undo reverts it.

```json
{ "kind": "object", "id": "photo", "name": "Photo", "source": "<svg …><image href=\"data:image/jpeg;base64,…\" …/></svg>",
  "stack": [
    { "id": "grey", "type": "saturation", "params": { "amount": -1 } },
    { "id": "punch", "type": "contrast", "params": { "amount": 0.3 } },
    { "id": "breathe", "type": "brightness", "params": { "amount": { "$expr": "0.2 * sin(scene.time)", "fallback": 0 } } }
  ] }
```

### Effects on an image

An image object takes what moves, turns, copies or hides it whole (Transform, Shear, Opacity, Mask, Clone, Mirror, Echo, the effectors with those inside, Follow Path, Look At, Arrange, Hop, Swarm, Gravity, Rigid Body), the filters, and the deformers svertikGL bends a picture with: Spherize, Twist, Cylinder, Wave, Bend, Ripple, Taper, Compress, Perspective and Fold (also inside Keep Bounds). On the GPU its picture becomes the fill of a mesh (as an Image Fill, Local) that they move, finely cut so the picture bends with it; its adjustments go along. SVG, the command line and Lottie can't bend a picture: they lay it on the bent outline's corners. Cuts (Crack, Voronoi, Round Corners…) and the effects that read or set a fill colour (Halftone, Color…) are not offered for images in the editor.

### Web export (editor)

**svertik menu → Export → Web (.zip)** (command line: `export web`) packs the scene as a folder for any web server: `index.html` (the Play page), `scene.json` (`{ scene, name, canvas? }`), `favicon.svg` and `assets/` (the engine and every effect chunk, Tone.js included; a visitor's browser downloads only what the scene uses). Unzip it into a folder of the server and open it there: browsers block it from the disk. With no scene in its address the Play page reads the `scene.json` next to it (also a project file or a bare scene) and hides the PNG/MP4 buttons; the sound and full-screen buttons stay. For shared links it asks for the page's address (optional, remembered): the zip carries `preview.jpg` (the current frame, 1200 × 630) and Open Graph / Twitter tags pointing at its full address (relative without one, which not every site follows), and the page title is the scene's name. Text fonts still come from Fontsource's CDN. It needs the built editor (it reads `play-manifest.json`); the dev server reports that.

---

## 5. The "Elements" System (Pieces of Geometry)

Many advanced procedural effects operate on collections of **individual elements**:
- Text (`shape: "text"`): Each character/glyph is an individual element.
- Cloner (`clone`): Each duplicated copy is an element.
- Mosaic (`mosaic`): Each cut tile is an element.
- Fracture/Wear (`crack` in `"shatter"` mode, `damage`): Each broken shard is an element.
- Voronoi (`voronoi`): Each clipped cell is an element.
- Groups (`kind: "group"`): Each child node acts as an element.

**Rigid Pieces** (`rigidpieces`) marks each current element as a rigid plate. Place it after a generator such as Voronoi, Mosaic or Clone; nested deformers then apply independently to each piece using its own bounds. **Color, Tint, Opacity, Paint, Gradient, Image Fill** and **Feather** can also be nested to style each piece independently. Feather expands each piece's boundary; Mask remains outside because it applies to the whole object after its stack. Nested Transform and Transform 3D are deferred until a downstream deformer actually moves a piece; a neutral deformer or a piece outside its influence leaves them inactive. Transform 3D provides translation along camera Z and three-axis rotation, projected into apparent scale. **Amount** blends downstream deformation from normal point-by-point bending (0) to whole-piece rigid motion (1). **Pivot** is shared with nested Transform and Transform 3D, so it sets their rotation/scale anchor and the anchor for compatible downstream deformers such as Spherize, Twist, Bend, Wave, Ripple, Noise, Taper, Shear, Cylinder and Perspective. For example: `Voronoi → Rigid Pieces [Transform 3D] → Spherize`. This is a geometry behavior, not a physics simulation; Gravity and Physics still control falling and collisions. In svertikGL, Rigid Pieces right after a Clone (or Clone › Each) with nothing nested, Amount 100 % and Pivot Center stays one draw on the GPU: the deformers after it that the GPU does (Spherize, Twist, Wave… and Keep Bounds holding them) move each copy whole in the shader. On the CPU, whole pieces (Amount 100 %) no longer work out the bending they would have mixed with.

The **Effector** modifiers (`step`, `stagger`, `range`, `field`, `explosion`, `color`) distribute procedural values across elements:
- `step`: Multiplies child modifier parameters by the element index (0, 1, 2...).
- `range`: Selects a sliding window of elements (e.g. animate a wave sweeping across characters).
- `field`: Attenuates child modifier strength according to where each element is relative to a geometric field (ellipse, plane, box). `contain` picks the test: `center` (default), `full` (entirely inside) or `partial` (touching).
- `explosion`: Propels elements outward from a blast centre with spin, displacement, and scaling.

**Clone copies as `<use>`.** Each Clone copy (Grid, Radial, Linear, Object, and Random Instance's copies) remembers its source outline and the matrix that places it (runtime `Shape.instance`). Whatever afterwards moves, turns or scales the copy as a whole (Each › Transform, including Scale X/Y, the object's and its groups' placement) carries that matrix along. When the copy is drawn and its points still are exactly its source through its matrix, `renderInto` (the player, Play and the editor canvas outside Wire) writes the outline once in `<defs>` and the copy as `<use href transform="matrix(…)">` with its own paint, so per frame only the matrices change: a grid of 112 patterned halves goes from about 800 KB of path data per frame to 50 KB. A copy bent afterwards (Twist, Noise, Rotate 3D's perspective, physics), one painted with a gradient or an image, or a stroked one that is scaled, is drawn as a path as before: the result is the same either way. `toSVG` keeps plain paths unless `{ instances: true }`. To flip copies and keep this, use Transform's Scale X or Scale Y (−1 mirrors; 1 → 0 → −1 is a card turning over) instead of Rotate 3D.

> [!WARNING]
> Container effectors (`step`, `stagger`, `range`, `field`) hold nested modifiers inside their `children` array. Selector effectors Range and Field can also contain the time-signal effectors Oscillate, Wiggle, Pulse and Shake, limiting those signals to the selected elements. Other effector nesting is not supported.

---

## 6. Geometric Primitives (`shapes`)

**Percent sizes.** Rectangle and Ellipse `width`/`height`, and Rectangle `radius` and its four corner radii, accept a percentage written as text, like CSS: `"width": "50%"`. A plain number is still px. Width is a percentage of the document width, height of the document height (1000 px when the scene has no fixed document), and a corner radius of half the shorter side (`"100%"` makes a pill or a circle). Percentages resolve to px before the shape is built, so effects see plain numbers. Two percentage keyframes interpolate as percentages; a px key next to a % key jumps. `validateScene` warns on a percentage where it is not accepted or on text that is not one. In the editor, click a field's unit (`px` / `%`) to switch: the value is converted, so the drawing stays the same.

Use **Image Fill** from the Style effects menu to paint a shape from a raster image object in the same document. Select that object in **Source**. **Hide source** is on by default: the raster remains available to the fill but is omitted from drawing and from a parent's physics input, so it cannot fall as a second body. Turn it off to show the source object. Choose Cover, Contain or Stretch, then adjust Scale and Position. Image Fill uses the original bounds of the stack as one shared frame, so Crack shards sample the matching region whether Image Fill is before or after Crack. Clone copies retain that image material, and Voronoi transfers it to each generated cell. The frame follows Gravity as pieces fall. SVG and Canvas rendering preserve image fills; Lottie export warns that it cannot.

**Colours** are hex strings. `#rrggbbaa` adds opacity (`"#ff000080"` is red at 50%); the editor's colour picker writes it when its opacity bar is below 100% and keeps opaque colours as `#rrggbb`. The opacity multiplies with Opacity and Paint's opacities. Palette entries (Color's `palette`) stay `#rrggbb`; gradient stops carry their own `opacity`.

**Swatches** (`palettes` on SceneV1): the document's colours in named groups, `[{ "name": "Riso", "colors": ["#2f4bd8", "#ff48b0"] }]`, saved with the scene and ignored by rendering. The editor's **Swatches** tab (beside Stack and Document, after Illustrator's Swatches panel) edits them in place: each swatch opens the colour picker, drags to another place or group, and goes with its ×; a group can be renamed, sorted by lightness, applied to the drawing (darkest to darkest, lightest to lightest), kept in this browser's libraries or exported as Adobe Swatch Exchange (`.ase`, Illustrator's Swatches › Open Swatch Library › Other Library), GIMP (`.gpl`), Lospec (`.hex`) or CSS. **Add used colors** makes a group of the drawing's colours; **Import…** reads `.ase`, Photoshop's `.aco`, `.gpl`, `.hex` or any text with colours, and the paste field takes a list of colours, CSS or a Coolors link. **Libraries** come with svertik (`svertik`, its own; `chromotome`, 172 palettes for generative art by Kjetil Golid, MIT) or are kept in this browser: each one can be applied to the drawing straight away, or copied into the document with `+`. In code they are `PALETTE_LIBRARIES`. The colour pickers offer the document's groups first; a palette parameter (Color) has a **Load a palette…** menu that copies any of them in. In code, `readPaletteFile(name, bytesOrText)` and `writePaletteFile(palette, format)` (from `@svertik/engine`) read and write those files.

<!-- generated:catalog:start -->

*Generated from the engine schemas by `pnpm svertik docs`; do not edit by hand. Each parameter: type (or options), default, range, unit and when it applies.*

All shapes share these style parameters:

- `fill`: boolean, default `true`, not animatable
- `fillColor` (**Fill color**): color, default `"#d9d9d9"`
- `stroke`: boolean, default `false`, not animatable
- `strokeColor` (**Stroke color**): color, default `"#ededed"`, only when `stroke` is `true`
- `strokeWidth` (**Stroke width**): number, default `2`, 0..400, px, only when `stroke` is `true`
- `strokeJoin` (**Join**): "miter" | "round" | "bevel", default `"round"`, not animatable, only when `stroke` is `true`
- `strokeCap` (**Cap**): "butt" | "round" | "square", default `"round"`, not animatable, only when `stroke` is `true`
- `dash`: number, default `0`, 0..400, px, only when `stroke` is `true`
- `gap`: number, default `0`, 0..400, px, only when `stroke` is `true`
- `dashOffset` (**Dash offset**): number, default `0`, -10000..10000, px, only when `stroke` is `true`
- `behind` (**Behind fill**): boolean, default `false`, not animatable, only when `stroke` is `true`

### Shape Registry

1. **`rectangle`** (Rectangle): A rectangle, with optional rounded corners. Each radius is capped at half the shorter side of the rectangle, then adjacent corners are scaled together if needed to fit.
   - `width`: number, default `160`, 1..∞, px
   - `height`: number, default `120`, 1..∞, px
   - `radius`: number, default `0`, 0..∞, px, only when `linkCorners` is `true`
   - `linkCorners` (**Link corners**): boolean, default `true`, not animatable
   - `radiusTopLeft` (**Top left**): number, default `0`, 0..∞, px, only when `linkCorners` is `false`
   - `radiusTopRight` (**Top right**): number, default `0`, 0..∞, px, only when `linkCorners` is `false`
   - `radiusBottomRight` (**Bottom right**): number, default `0`, 0..∞, px, only when `linkCorners` is `false`
   - `radiusBottomLeft` (**Bottom left**): number, default `0`, 0..∞, px, only when `linkCorners` is `false`
2. **`ellipse`** (Ellipse): An ellipse (a circle when width and height match).
   - `width`: number, default `140`, 1..∞, px
   - `height`: number, default `140`, 1..∞, px
3. **`donut`** (Donut): A ring: a circle of radius Outer with a round hole of radius Inner, both exact curves. Inner 0 (or not smaller than Outer) leaves a plain circle. Stretch the object for an elliptical ring.
   - `radius` (**Outer**): number, default `80`, 1..∞, px
   - `innerRadius` (**Inner**): number, default `45`, 0..∞, px
4. **`polygon`** (Polygon): A regular polygon with any number of sides.
   - `radius`: number, default `80`, 1..∞, px
   - `sides`: number, default `6`, 3..64
   - `rotation`: angle, default `0`
5. **`star`** (Star): A star with any number of points and an inner radius (2 points make a needle or a diamond).
   - `radius`: number, default `80`, 1..∞, px
   - `points`: number, default `5`, 2..64
   - `inner` (**Inner radius**): number, default `0.45`, 0.01..1
   - `rotation`: angle, default `0`
6. **`cross`** (Cross): A filled plus sign: Size controls the overall extent and Width the thickness of its arms, clamped to Size. Rotate the object 45 degrees for an X.
   - `size`: number, default `140`, 1..∞, px
   - `width`: number, default `28`, 1..∞, px
7. **`arrow`** (Arrow): A continuous arrow outline with independent Start head and End head selectors: none, triangular, V, square or round. Head / length sets the head length relative to the total; Head / body width controls its width. V depth controls the chevron notch. Numeric proportions can be animated.
   - `length`: number, default `240`, 1..∞, px
   - `width` (**Body width**): number, default `24`, 1..∞, px
   - `startHead` (**Start head**): "none" | "triangle" | "v" | "square" | "circle", default `"none"`, not animatable
   - `endHead` (**End head**): "none" | "triangle" | "v" | "square" | "circle", default `"triangle"`, not animatable
   - `headLength` (**Head / length**): number, default `0.28`, 0.01..0.5, fraction
   - `headWidth` (**Head / body width**): number, default `3`, 1..12
   - `notch` (**V depth**): number, default `0.45`, 0..0.9, fraction
8. **`line`** (Line): A straight line, by length and angle. Stroke only by default.
   - `length`: number, default `200`, 1..∞, px
   - `angle`: angle, default `0`
9. **`spiral`** (Spiral): An Archimedean spiral, by radius and number of turns. Stroke only by default.
   - `radius`: number, default `90`, 1..∞, px
   - `turns`: number, default `4`, 0.25..30
10. **`text`** (Text): Text turned into outlines, one piece per letter (so Step, Stagger and Range can treat letters, words and lines separately). Uses the registered fonts.
   - `text`: text, default `"svertik"`
   - `updateRate` (**Update rate**): number, default `12`, 1..60, Hz, not animatable
   - `font`: font, default `"Commit Mono"`
   - `weight`: number, default `400`, 100..900, not animatable
   - `italic`: boolean, default `false`, not animatable
   - `size`: number, default `72`, 1..∞, px
   - `tracking`: number, default `0`, -500..2000
   - `lineHeight` (**Line height**): number, default `1.2`, 0.5..4
   - `align`: "left" | "center" | "right", default `"center"`, not animatable
   - `anchor`: "ink" | "left" | "center" | "right", default `"ink"`, not animatable
11. **`path`** (Path): An editable source path with open or closed cubic Bézier contours. Each point’s `mode`: `corner` (no handles: its `in` and `out` are ignored, straight segments), `free` (independent handles), `smooth` (aligned handles, each with its own length) or `symmetric` (aligned, same length). Handles (`in`, `out`) are offsets in px from the point. Coordinates stay in local pixels, so moving points preserves the source origin and the procedural effect stack.
   - `contours`: path, default `[{"closed":false,"points":[{"point":[-100,50],"in":[0,0],"out":[0,0],"mode":"corner"},{"point":[0,-50],"in":[-40,0],"out":[40,0],"mode":"symmetric"},{"point":[100,50],"in":[0,0],"out":[0,0],"mode":"corner"}]}]`, not animatable
12. **`pawn`** (Pawn): A chess pawn: svertik's test shape, with curves and straight parts.
   - `height`: number, default `200`, 1..∞, px
13. **`randomwave`** (Random wave): An autonomous synthesizer-style wave source with random, sine, square, triangle and sawtooth modes. Cycles, speed, phase and amplitude shape the signal; it needs no input shape.
   - `width`: number, default `900`, 1..∞, px
   - `height`: number, default `360`, 1..∞, px
   - `points` (**Samples**): number, default `90`, 8..600
   - `amplitude`: number, default `0.46`, 0..1
   - `waveform`: "random" | "sine" | "square" | "triangle" | "sawtooth", default `"random"`
   - `cycles`: number, default `3`, 0.1..30
   - `speed`: number, default `0.5`, -10..10
   - `phase`: angle, default `0`
   - `direction`: "middle" | "bottom", default `"middle"`
   - `seed`: seed, default `1`
   - `time`: number, default `0`, 0..3600
   - `fps` (**Update rate**): number, default `12`, 1..60
14. **`randombars`** (Random bars): An autonomous seeded signal drawn as vertical bars extending from a horizontal centreline. Bar heights and directions refresh at the selected update rate.
   - `width`: number, default `900`, 1..∞, px
   - `height`: number, default `360`, 1..∞, px
   - `bars`: number, default `72`, 4..500
   - `amplitude`: number, default `0.9`, 0..1
   - `direction`: "both" | "top" | "bottom", default `"both"`
   - `seed`: seed, default `1`
   - `time`: number, default `0`, 0..3600
   - `fps` (**Update rate**): number, default `12`, 1..60
15. **`sphere`** (Sphere): A ball of Radius px, seen turned in 3D (Rotate X, Y, Z, Perspective) and lit by the document's light (Shade: how much the light changes it); Segments is how smooth it is. A solid: Texture, Image Fill, Marble and Material wrap its surface, Clone 3D copies it, and under a 3D camera it shares one space with the other solids.
   - `radius`: number, default `100`, 1..∞, px
   - `segments`: number, default `48`, 3..128
   - `rotateX` (**Rotate X**): angle, default `-20`
   - `rotateY` (**Rotate Y**): angle, default `0`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20
   - `shade`: number, default `1`, 0..1
16. **`cube`** (Cube): A cube of Size px a side, seen turned in 3D (Rotate X, Y, Z, Perspective) and lit by the document's light (Shade). A solid, as Sphere: an Image Fill shows whole on each side, Bevel takes its edges off.
   - `size`: number, default `160`, 1..∞, px
   - `rotateX` (**Rotate X**): angle, default `-25`
   - `rotateY` (**Rotate Y**): angle, default `-30`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20
   - `shade`: number, default `1`, 0..1
17. **`cylinder3d`** (Cylinder): A cylinder of Radius and Height px, seen turned in 3D and lit by the document's light; Segments is how smooth its round side is. A solid, as Sphere.
   - `radius`: number, default `80`, 1..∞, px
   - `height`: number, default `200`, 1..∞, px
   - `segments`: number, default `48`, 3..128
   - `rotateX` (**Rotate X**): angle, default `-20`
   - `rotateY` (**Rotate Y**): angle, default `0`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20
   - `shade`: number, default `1`, 0..1
18. **`cone`** (Cone): A cone of Radius (its base) and Height px, seen turned in 3D and lit by the document's light; Segments is how smooth its round side is. A solid, as Sphere.
   - `radius`: number, default `90`, 1..∞, px
   - `height`: number, default `200`, 1..∞, px
   - `segments`: number, default `48`, 3..128
   - `rotateX` (**Rotate X**): angle, default `-20`
   - `rotateY` (**Rotate Y**): angle, default `0`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20
   - `shade`: number, default `1`, 0..1
19. **`torus`** (Torus): A ring: a tube of Tube px round a circle of Radius px, seen turned in 3D and lit by the document's light; Segments is how smooth it is. A solid, as Sphere: a Marble or an Image Fill goes round it with no seam.
   - `radius`: number, default `100`, 1..∞, px
   - `tube`: number, default `40`, 1..∞, px
   - `segments`: number, default `48`, 3..128
   - `rotateX` (**Rotate X**): angle, default `55`
   - `rotateY` (**Rotate Y**): angle, default `0`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20
   - `shade`: number, default `1`, 0..1
20. **`prism`** (Prism): An upright prism of Sides faces round, Radius px across to its edges and Height px tall, seen turned in 3D and lit by the document's light. A solid, as Sphere.
   - `radius`: number, default `90`, 1..∞, px
   - `sides`: number, default `6`, 3..64
   - `height`: number, default `160`, 1..∞, px
   - `rotateX` (**Rotate X**): angle, default `-20`
   - `rotateY` (**Rotate Y**): angle, default `0`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20
   - `shade`: number, default `1`, 0..1
21. **`pyramid`** (Pyramid): A pyramid on a base of Sides sides, Radius px to its corners and Height px tall, seen turned in 3D and lit by the document's light. A solid, as Sphere.
   - `radius`: number, default `100`, 1..∞, px
   - `sides`: number, default `4`, 3..64
   - `height`: number, default `180`, 1..∞, px
   - `rotateX` (**Rotate X**): angle, default `-20`
   - `rotateY` (**Rotate Y**): angle, default `0`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20
   - `shade`: number, default `1`, 0..1
22. **`platonic`** (Platonic solid): A regular solid (Solid: tetrahedron, cube, octahedron, dodecahedron or icosahedron) of Radius px, seen turned in 3D and lit by the document's light, each face an element. A solid, as Sphere.
   - `solid`: "tetrahedron" | "cube" | "octahedron" | "dodecahedron" | "icosahedron", default `"icosahedron"`, not animatable
   - `radius`: number, default `100`, 1..∞, px
   - `rotateX` (**Rotate X**): angle, default `-25`
   - `rotateY` (**Rotate Y**): angle, default `-30`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20
   - `shade`: number, default `1`, 0..1
23. **`model`** (Model): A 3D model from a GLB file (dropped on the editor, or `svertik model file.glb`), kept in the object: Size px is its longest side, Colors Model keeps its own colours and pictures and One paints it in the fill colour. Seen turned in 3D and lit by the document's light; a solid, as Sphere. Up to 60,000 triangles.
   - `size`: number, default `300`, 1..∞, px
   - `paint` (**Colors**): "model" | "one", default `"model"`, not animatable
   - `rotateX` (**Rotate X**): angle, default `-15`
   - `rotateY` (**Rotate Y**): angle, default `-30`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20
   - `shade`: number, default `1`, 0..1
24. **`light`** (Light): A light: it draws nothing, and lights the 3D solids of its layer from where it is, its Position and its Position Z towards the viewer (behind them, it shines through glass). Intensity is how bright, Range how many px it reaches, fading on the way, and Color its colour. Up to eight in each layer, besides the document's light, whose own Intensity turned down leaves only these. Only with WebGPU.
   - `intensity`: number, default `1`, 0..10
   - `range`: number, default `500`, 1..10000, px
   - `color`: color, default `"#ffffff"`

## 7. Complete Modifier Catalog

Every built-in effect, by kind. The pages in `packages/engine/docs/reference/` carry the same with a JSON snippet each; longer notes on some effects follow in the sections after the catalog.

### 7.1 Deformers (`kind: "deformer"`): move the points of the drawing

1. **`transform`** (Transform, menu Deform): Moves, rotates and scales the whole drawing, around a pivot. Offsets are in drawing units (px).
   - `x`: number, default `0`, px
   - `y`: number, default `0`, px
   - `rotation`: angle, default `0`
   - `scale`: number, default `1`, 0..∞
   - `scaleX` (**Scale X**): number, default `1`
   - `scaleY` (**Scale Y**): number, default `1`
   - `pivot`: point, default `[0.5,0.5]`, fraction
2. **`rotate3d`** (Transform 3D, menu Deform): Moves, scales and rotates the drawing in 3D around a pivot, then projects it onto 2D with perspective. Position moves it in space: X across, Y down and Z toward the viewer, where it appears larger (negative: farther away). Rotate X/Y tilt and Rotate Z spins the drawing; Scale makes it larger or smaller about the pivot. After a solid (a 3D shape, Extrude, Revolve, Polyhedron) or the copies of a Clone 3D, it moves, scales and turns them in space about their middle and draws them again, lit as they now face (put it right after them: effects in between that change the drawing leave only its flat picture to turn).
   - `rotateX` (**Rotate X**): angle, default `30`
   - `rotateY` (**Rotate Y**): angle, default `0`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `x`: number, default `0`, px
   - `y`: number, default `0`, px
   - `translateZ` (**Z**): number, default `0`, px
   - `scale`: number, default `1`, 0..∞
   - `perspective` (**Focal length**): number, default `2`, 0.3..10, fraction
   - `pivot`: point, default `[0.5,0.5]`, fraction
3. **`spherize`** (Spherize, menu Deform): Bulges (strength > 0) or pinches (strength < 0) what falls inside a circle. The edge of the circle does not move, so there is no jump with what is outside. At 100 % it is a sphere seen from the front; beyond (up to 400 %) it is a lens: the middle is magnified as many times more and the rest is squeezed against the edge. After Rigid Pieces, each marked element moves and turns as a plate instead of bending. A 3D solid swells whole towards a ball of that Radius round its middle, which it is at 100 % (a cube that becomes a sphere), or is pinched away from it.
   - `center`: point, default `[0.5,0.5]`, fraction, not on a 3D solid
   - `radius`: number, default `0.5`, 0..2, fraction
   - `strength`: number, default `0.5`, -4..4
4. **`lift`** (Lift, menu Deform): Raises the drawing into a relief of smooth noise and shows it tilted, as a sheet held in front of the camera and leant back. Height (a fraction of the drawing's size), Frequency and Detail shape the relief, Evolution moves it and Seed changes it; Tilt leans it (0: seen from straight above, flat; towards 90: edge on), Turn sets the way it leans, Perspective makes what comes nearer larger, about Center. From Object takes the height from another object's brightness instead (white the highest: a hidden gradient, text or picture), Softness px soft at its edges: 0 sharp steps, more gentle slopes; Edge says where that slope lies: across the outline (Center), wholly Outside it (the object keeps its full height up to its outline) or Inside it (nothing rises past the outline; a Softness over half the object's thickness leaves it low). The noise's values are not used then. Points spread evenly over the sheet bunch up where it is seen edge on: after Dust, folds appear there by themselves, bright ridges of dust; lines become a landscape of wire. In svertikGL it bends the drawing on the GPU, after a Clone or Dust too. With a document light (Document › Lighting) it is shaded by its slopes, lit from that side.
   - `from`: "noise" | "object", default `"noise"`, not animatable
   - `source` (**Object**): node, default `""`, only when `from` is `object`
   - `softness`: number, default `12`, 0..400, px, only when `from` is `object`
   - `edge`: "center" | "outside" | "inside", default `"center"`, not animatable, only when `from` is `object`
   - `height`: number, default `0.15`, 0..1, fraction
   - `scale` (**Frequency**): number, default `3`, 0.1..40, only when `from` is `noise`
   - `octaves` (**Detail**): number, default `3`, 1..4, only when `from` is `noise`
   - `tilt`: angle, default `60`
   - `turn`: angle, default `0`
   - `perspective`: number, default `0`, 0..1
   - `center`: point, default `[0.5,0.5]`, fraction
   - `evolution`: number, default `0`, only when `from` is `noise`
   - `seed`: seed, default `1`, only when `from` is `noise`
5. **`attractor`** (Attractor, menu Deform): Pulls the drawing's points towards other objects (Targets, as they are now: they may be hidden or move), or towards Center when there are none. Strength is how hard, as a share of Reach; Repel pushes them away instead. Towards Outline (the default) measures from the targets' outlines: Repel clears their inside (all of it at full Strength) and keeps what is near away from their edges, the pull brings points onto the outline; Towards Center goes by the centre of each. Move › Elements (the default) shifts each element (Clone copy, letter, piece) whole, by where its centre goes: they gather or clear out without bending; Points bends the drawing itself. Dust's grains move whole: they leave a gap, never a smear. Reach (px) is how far it is felt, fading smoothly to nothing there. A point never goes past the target, and several targets pull one after another. Nothing is simulated. Nested in a Field with Contain › Points it acts only where the field is; after Rigid Pieces it moves each copy or piece whole instead of bending it. In svertikGL it is a GPU warp, after a Clone or Dust too.
   - `targets`: nodes, default `[]`, not animatable
   - `to` (**Towards**): "center" | "outline", default `"outline"`, not animatable
   - `move`: "elements" | "points", default `"elements"`, not animatable
   - `center`: point, default `[0.5,0.5]`, fraction
   - `strength`: number, default `0.5`, 0..1
   - `repel`: boolean, default `false`, not animatable
   - `reach`: number, default `300`, 1..4000, px
6. **`twist`** (Twist, menu Deform): A whirl: turns more the closer a point is to the center, and nothing at the edge of the radius. A 3D solid is wrung along its Axis instead, as a rag or a barley-sugar column: Angle is the turn from one end to the other, its middle staying still.
   - `center`: point, default `[0.5,0.5]`, fraction, not on a 3D solid
   - `radius`: number, default `0.6`, 0..2, fraction, not on a 3D solid
   - `angle`: angle, default `90`
   - `axis`: "x" | "y" | "z", default `"y"`, not animatable, only on a 3D solid
7. **`bend`** (Bend, menu Deform): Curves the drawing like a sheet: the chosen axis becomes an arc of `angle` degrees. Positive angles bend the ends down (∩), negative ones up (∪). A 3D solid is bent whole along its Axis, into a horseshoe or a ring, its ends going towards Direction.
   - `angle`: angle, default `90`
   - `axis`: "horizontal" | "vertical", default `"horizontal"`, not animatable, not on a 3D solid
   - `along` (**Axis**): "x" | "y" | "z", default `"y"`, not animatable, only on a 3D solid
   - `direction`: angle, default `0`, only on a 3D solid
8. **`bones`** (Bones, menu Experimental): A chain of 2 to 6 bones from Start to End, each with its own length (relative to the others). Each bone turns on its joint (relative to the previous one) and drags what is around it; at each joint the drawing bends round an arc, keeping its thickness, and Smooth sets how long that arc is. With a Target, the angles are solved (IK) so the tip reaches it.
   - `segments`: number, default `3`, 2..6
   - `angle1` (**Bone 1**): angle, default `12`, only when `ik` is `false`
   - `angle2` (**Bone 2**): angle, default `12`, only when `ik` is `false`
   - `angle3` (**Bone 3**): angle, default `12`, only when `ik` is `false` and `segments` is `3` or `4` or `5` or `6`
   - `angle4` (**Bone 4**): angle, default `12`, only when `ik` is `false` and `segments` is `4` or `5` or `6`
   - `angle5` (**Bone 5**): angle, default `12`, only when `ik` is `false` and `segments` is `5` or `6`
   - `angle6` (**Bone 6**): angle, default `12`, only when `ik` is `false` and `segments` is `6`
   - `smooth`: number, default `0.5`, 0..1
   - `ik`: boolean, default `false`, not animatable
   - `target`: point, default `[0.8,0.1]`, fraction, only when `ik` is `true`
   - `start`: point, default `[0,0.5]`, fraction
   - `end`: point, default `[1,0.5]`, fraction
   - `length1` (**Length 1**): number, default `1`, 0.1..10
   - `length2` (**Length 2**): number, default `1`, 0.1..10
   - `length3` (**Length 3**): number, default `1`, 0.1..10, only when `segments` is `3` or `4` or `5` or `6`
   - `length4` (**Length 4**): number, default `1`, 0.1..10, only when `segments` is `4` or `5` or `6`
   - `length5` (**Length 5**): number, default `1`, 0.1..10, only when `segments` is `5` or `6`
   - `length6` (**Length 6**): number, default `1`, 0.1..10, only when `segments` is `6`
9. **`taper`** (Taper, menu Deform): Narrows (or widens) one end: the width across the axis changes along it. A 3D solid narrows all round towards one end of its Axis, to a point at 100 %.
   - `amount`: number, default `0.5`, -1..1
   - `curve`: number, default `0`, -1..1
   - `axis`: "vertical" | "horizontal", default `"vertical"`, not animatable, not on a 3D solid
   - `along` (**Axis**): "x" | "y" | "z", default `"y"`, not animatable, only on a 3D solid
10. **`simplify`** (Simplify, menu Deform): Redraws every path with fewer points: smooth curves that stay within Tolerance px of the drawing, with a corner wherever it turns more sharply than Corner angle. A drawn stroke keeps how it was drawn (element.speed, pressure, time). For hand-drawn strokes, imported SVGs or traced outlines with too many points. On a Path, Apply writes the result into the Path's own points and removes the effect (Undo restores it).
   - `tolerance`: number, default `2`, 0..100, px
   - `corner` (**Corner angle**): number, default `70`, 0..180, °
11. **`gather`** (Gather, menu Deform): Squeezes the drawing towards one side along an axis, by an amount that changes across it: Start applies at one edge (top for axis x, left for axis y), End at the other, positive towards the left/top and negative towards the right/bottom. Straight lines across the axis stay straight, so a row of bars becomes a fan whose spacing drifts (weaves, moiré, fake perspective). Strokes keep their width.
   - `axis`: "x" | "y", default `"x"`, not animatable
   - `start`: number, default `0.5`, -0.99..0.99
   - `end`: number, default `-0.5`, -0.99..0.99
12. **`compress`** (Compress, menu Deform): Crowds the drawing towards a center line along one axis (Strength > 0) or spreads it away from it (Strength < 0); both ends of the box stay put and the order of points is kept. The center goes from Start at one edge (top for axis x, left for axis y) to End at the other (fractions across the axis). With Rigid Pieces first, evenly spaced marks keep their shape and pile into a solid bar at the center, so a Clone grid gets a dense band that can sweep diagonally row by row.
   - `axis`: "x" | "y", default `"x"`, not animatable
   - `start`: number, default `0.5`, 0..1, fraction
   - `end`: number, default `0.5`, 0..1, fraction
   - `strength`: number, default `0.7`, -1..1
13. **`rope`** (Rope, menu Experimental): Open paths hang as ropes pinned at both ends: a Verlet chain with the drawn length, Gravity and Damping, that settles and swings; a Wind before it blows it. Slack gives each rope that much more length than it was drawn with, so a straight line has something to fall and hang with; Elastic lets it stretch under its own weight and spring back. Pinned › Start leaves the far end free (a hair, a tentacle), and Keep shape pulls every point back to where it was drawn, so with no Gravity the strands stand as drawn and sway. Pointer and Radius place a round obstacle that pushes the ropes out of its way (bind Pointer to the cursor with `scene.mouse` formulas, Space set to Scene). Time follows scene.time unless it is set; the ropes keep their state between frames, also while the lines they are made of change (Wave Lines). A Pin before it says where the paths hang from instead of Pinned, closed ones too: each stretch between one held point and the next is a rope, and a closed path held at a single point hangs whole from it, keeping its fill (Pin's Radius and Regions keep what they cover as drawn). Closed paths no Pin holds are left alone.
   - `time` (**Time (s)**): number, default `scene.time` (ƒx; `0` as fallback), 0..100000
   - `gravity`: number, default `1`, 0..10, fraction
   - `damping`: number, default `0.8`, 0..20
   - `stiffness`: number, default `14`, 1..60, not animatable
   - `segments`: number, default `24`, 4..120, not animatable
   - `slack`: number, default `0`, 0..2
   - `elastic`: number, default `0`, 0..1
   - `pin` (**Pinned**): "both" | "start", default `"both"`, not animatable
   - `keep` (**Keep shape**): number, default `0`, 0..1
   - `pointer`: point, default `[-2,-2]`, fraction
   - `space` (**Pointer in**): "box" | "scene", default `"box"`, not animatable
   - `radius`: number, default `0`, 0..1, fraction
   - `settle` (**Settle (s)**): number, default `0`, 0..10, s, not animatable
14. **`shear`** (Shear, menu Deform): Slants the drawing: X shifts with the height and Y with the width, around the center.
   - `x` (**Shear X**): angle, default `20`
   - `y` (**Shear Y**): angle, default `0`
15. **`wave`** (Wave, menu Deform): Makes the drawing wavy: moves each point across the direction of the wave. A 3D solid sways whole, in space: the wave runs along its Axis and goes Towards any side round it (animate Phase: a tentacle, a flag of stone).
   - `amplitude`: number, default `0.05`, 0..0.5, fraction
   - `wavelength`: number, default `0.5`, 0.01..2, fraction
   - `phase`: angle, default `0`
   - `direction`: angle, default `0`, not on a 3D solid
   - `along` (**Axis**): "x" | "y" | "z", default `"y"`, not animatable, only on a 3D solid
   - `towards`: angle, default `0`, only on a 3D solid
16. **`ripple`** (Ripple, menu Deform): Concentric waves from a point, like a drop in water; they fade with the distance. A 3D solid rises and falls along its Axis, in rings round it: a slab like the water a drop falls in (an Extrude: Axis z).
   - `amplitude`: number, default `0.03`, 0..0.2, fraction
   - `wavelength`: number, default `0.15`, 0.02..1, fraction
   - `phase`: angle, default `0`
   - `decay`: number, default `1`, 0..5
   - `center`: point, default `[0.5,0.5]`, fraction, not on a 3D solid
   - `along` (**Axis**): "x" | "y" | "z", default `"y"`, not animatable, only on a 3D solid
17. **`noise`** (Noise, menu Deform): Moves each point with smooth noise: an organic, hand-drawn look. Layers adds finer noise over it, each layer twice as fine and half as strong: torn paper, coastlines, ink. On a 3D solid it moves the whole surface in space, lit as it is then: stones, clay, dented metal.
   - `amount`: number, default `0.03`, 0..∞, fraction
   - `scale` (**Frequency**): number, default `4`, 0.1..∞
   - `layers`: number, default `1`, 1..6
   - `evolution`: number, default `0`
   - `seed`: seed, default `1`
18. **`roughen`** (Roughen, menu Deform): Fractal edges on any drawing: `organic` tears the outline (midpoint displacement, like a coastline or torn paper); `koch` turns each segment into a Koch peak, `iterations` times. Curves become straight segments.
   - `mode`: "organic" | "koch", default `"organic"`, not animatable
   - `amount`: number, default `0.5`, 0..1
   - `detail`: number, default `0.02`, 0.004..0.2, fraction
   - `seed`: seed, default `1`
   - `iterations`: number, default `2`, 1..4
   - `height` (**Peak**): number, default `0.29`, -0.6..0.6
19. **`roundcorners`** (Round Corners, menu Deform): Rounds the corners: wherever the path changes direction sharply, it cuts both segments and joins them with an arc of `radius` px (or a straight cut, `chamfer`). A corner radius is capped at half the length of either adjoining side. Smooth curves are left alone; `limit` keeps corners wider than that angle. Set Corners to Random to choose a stable seeded subset independently for each clone.
   - `radius`: number, default `12`, 0..500, px
   - `limit` (**Angle limit**): number, default `180`, 0..180, °
   - `shape`: "round" | "chamfer", default `"round"`, not animatable
   - `corners`: "all" | "random", default `"all"`, not animatable
   - `seed`: seed, default `1`
20. **`blob`** (Blob, menu Deform): Turns every outline into a blob: a smooth closed curve with no straight sides or corners. Inset first pulls the outline inwards (px; negative grows it), which on touching cells such as Voronoi or Mosaic opens the gaps between them; a cell smaller than the inset disappears. Roundness sets how much of each side the corners take: 0 keeps the polygon, 1 is a tangent-continuous curve through the middle of every side. Curved input is sampled first, so circles stay round and straight sides keep their real corners. Open paths keep their ends. Stack Noise or Displace after it for an irregular, organic edge.
   - `roundness`: number, default `1`, 0..1
   - `inset`: number, default `0`, -100..200, px
21. **`spikes`** (Spikes, menu Deform): Regular spikes along the outline: `count` tips per path, evenly spaced, `height` px out (negative: inwards). `curve` shapes the sides: 0 straight, towards 1 hollow like thorns, towards -1 bulging like petals. `width` leaves outline between spikes, `lean` tilts the tips and `phase` slides them along.
   - `count`: number, default `12`, 1..200
   - `height`: number, default `30`, -500..500, px
   - `curve`: number, default `0`, -1..1
   - `width`: number, default `1`, 0.05..1, fraction
   - `lean`: number, default `0`, -1..1
   - `phase`: number, default `0`, 0..1, fraction
22. **`melt`** (Melt, menu Deform): The drawing drips downwards, more the lower it is; noise decides where the drops fall.
   - `amount`: number, default `0.25`, 0..1, fraction
   - `drips`: number, default `6`, 1..30
   - `sharpness`: number, default `2`, 0.5..6
   - `seed`: seed, default `1`
23. **`cylinder`** (Cylinder, menu Deform): Wraps the drawing around a vertical cylinder (like the label of a can). `wrap` is the part of the turn the drawing covers; the sides compress and move closer or away.
   - `wrap`: number, default `0.5`, 0.01..1
   - `rotation`: angle, default `0`
   - `perspective`: number, default `0.15`, 0..1
24. **`perspective`** (Perspective, menu Deform): Free perspective: each corner of the drawing goes where you drag its handle.
   - `topLeft` (**Top left**): point, default `[0.1,0]`, fraction
   - `topRight` (**Top right**): point, default `[0.9,0]`, fraction
   - `bottomRight` (**Bottom right**): point, default `[1,1]`, fraction
   - `bottomLeft` (**Bottom left**): point, default `[0,1]`, fraction
25. **`envelope`** (Envelope, menu Deform): Envelope distortion: drag the nine points of the mesh and the drawing bends with it.
   - `p00` (**Top left**): point, default `[0,0]`, fraction
   - `p10` (**Top**): point, default `[0.5,0]`, fraction
   - `p20` (**Top right**): point, default `[1,0]`, fraction
   - `p01` (**Left**): point, default `[0,0.5]`, fraction
   - `p11` (**Middle**): point, default `[0.5,0.5]`, fraction
   - `p21` (**Right**): point, default `[1,0.5]`, fraction
   - `p02` (**Bottom left**): point, default `[0,1]`, fraction
   - `p12` (**Bottom**): point, default `[0.5,1]`, fraction
   - `p22` (**Bottom right**): point, default `[1,1]`, fraction
26. **`keepbounds`** (Keep Bounds, menu Deform): Keeps the deformers nested in it inside the drawing’s box: Edges fades them out towards the outline, so it stays in place; Box stretches the result back into its box.
   - `mode` (**Keep**): "edges" | "box", default `"edges"`, not animatable
   - `softness`: number, default `1`, 0.01..1, only when `mode` is `edges`
27. **`fold`** (Fold, menu Deform): The drawing as a sheet folded in pleats (a curtain, a fan), soft waves or sharp ones (Profile Sharp: an accordion): Amount is how folded it is, as how much narrower it is seen (0 flat, 50 % half as wide, 1 closed up into its Origin; negative: folded the other way, each crest a crease and each crease a crest), Perspective (crests nearer and taller, creases shorter), Folds how many creases across it (1: folded once, through the Origin), Angle which way and Phase where (animate it to make them travel). svertikGL lights each pleat from Light, lighter towards Highlight on the side facing it and darker towards Shadow on the other, with Shine on the crests, as much as Lighting says (0: the fold alone); SVG and the command line draw the folded shape alone.
   - `profile`: "soft" | "sharp", default `"soft"`, not animatable
   - `amount`: number, default `0.5`, -1..1
   - `origin`: point, default `[0.5,0.5]`, fraction
   - `folds`: number, default `6`, 1..60
   - `perspective`: number, default `0.3`, 0..1
   - `angle`: angle, default `0`
   - `phase`: angle, default `0`
   - `light`: angle, default `200`
   - `lighting`: number, default `1`, 0..1
   - `shine`: number, default `0.35`, 0..1
   - `shadow`: color, default `"#000000"`
   - `highlight`: color, default `"#ffffff"`
28. **`bevel`** (Bevel, menu 3D): Takes the edge off a solid (a 3D shape, Extrude, Revolve, Polyhedron), put right after it: its sharp edges and corners become Round, as a pebble's, or Flat, as a chamfer, and catch the light; Material's glass and metal gain most. Size is how round, in px: where the solid is too thin for it (a fine stroke of a letter) the edge is as wide as fits. Edges that go inwards stay sharp, and curved surfaces stay as they are; a ball, a ring or an Inflate have no edges to round. A picture or a Texture goes on over the edge, and the solid stays whole on the GPU.
   - `size`: number, default `12`, 0..400, px
   - `profile`: "round" | "flat", default `"round"`, not animatable
29. **`chisel`** (Chisel, menu 3D): Strikes a 3D solid flat here and there, as a stone is dressed: each of its Cuts takes off what stands out of a plane, Depth (a fraction of the solid) at most, all round it. Seed changes where they fall. A fraction of a cut is one not yet as deep, so animating Cuts hews it blow by blow. Before or after a Noise, whose Layers give it its grain.
   - `count` (**Cuts**): number, default `14`, 0..64
   - `depth`: number, default `0.08`, 0..0.5, fraction
   - `seed`: seed, default `1`
30. **`pathwrap`** (Path Wrap, menu Deform): Wraps the drawing along another object's path (its longest one). The drawing's axis follows the path; what is across it moves away from it. `stretch` fills the whole path; `keep` keeps its length and starts at `offset`.
   - `target` (**Path**): node, default `""`
   - `axis`: "horizontal" | "vertical", default `"horizontal"`, not animatable
   - `fit`: "stretch" | "keep", default `"stretch"`, not animatable
   - `offset`: number, default `0`, -1..1, fraction
31. **`followpath`** (Follow Path, menu Motion): Moves the whole object, without bending it, to a point on another object's path: `position` is the fraction of the way (0 start, 1 end; closed paths loop). `anchor` is the point of the object that sits on the path; `orient` turns it with the path.
   - `target` (**Path**): node, default `""`
   - `position`: number, default `0`, 0..1
   - `orient`: boolean, default `true`
   - `angle`: angle, default `0`
   - `offset`: number, default `0`, -500..500, px
   - `anchor`: point, default `[0.5,0.5]`, fraction
32. **`lookat`** (Look At, menu Motion): Turns the object so that it faces another one (its center), around `pivot`. `facing` says which side is the front (0 right, -90 up, 90 down, 180 left); `amount`, how much it turns. If the other moves, it keeps looking.
   - `target`: node, default `""`
   - `facing`: angle, default `0`
   - `amount`: number, default `1`, 0..1
   - `pivot`: point, default `[0.5,0.5]`, fraction
33. **`swarm`** (Swarm, menu Motion): Every element (Clone copy, letter, piece) travels at `speed` towards the nearest of the `goals` (other objects, wherever they are now), turning towards it little by little (`turn`) and wandering (`twitch`). With `separation` they steer away from the ones closer than that, so they make a cloud instead of piling up. `alignment` makes each one head the way its neighbours within `range` do, and `cohesion` draws it towards where they are: together they make a flock that turns as one, in waves and ribbons (starlings, fish). `arrive` slows each one down within that distance of its goal, so they fill a cloud around it instead of circling it; `clumps` lets them fly closer than `separation` in drifting patches, for denser and lighter zones. Without goals each one circles its own place. `aim: outline` sends each one to a spot of its own on the goals' outlines instead, spread evenly and on its own side (a hidden ring around an object surrounds it; a text is written), and `flow` moves those spots along the outlines; each keeps its own as the goals move. `avoid` keeps them out of other objects (a logo, each letter, each copy of a Clone) and `clearance` px away from their outlines, the harder the nearer, following those objects as they move; the ones that start inside make their own way out at `speed`. From another Swarm they keep that far from the centre of each copy. `orient` turns each element the way it travels. With `depth` they also fly nearer and further, up to that many px from the drawing's plane, larger and in front the nearer they come (`perspective`: how far the camera stands, in times the Depth); in a layer with a 3D camera, that camera goes round them. Goals are then as near as their Position Z says; a 3D shape to avoid is its real surface, which they go round on every side, and any other drawing a sheet at its Position Z that they fly over or under (all the way through, when the Depth leaves no room for the Clearance). With `aim: outline` a 3D shape is covered all over. A Wind before it in the stack, or a Flow (svertikGL), carries them besides, each taking its speed at its Catch: without goals, `speed` is then how hard each pulls back to its place and `arrive` how far it gives, so a grid waves and streams while Avoid keeps its hole still. It is a simulation: it steps on from the frame before.
   - `goals`: nodes, default `[]`, not animatable
   - `speed`: number, default `120`, 0..2000, px/s
   - `turn`: number, default `0.06`, 0..1
   - `twitch`: angle, default `12`
   - `separation`: number, default `0`, 0..500, px
   - `alignment`: number, default `0`, 0..1
   - `cohesion`: number, default `0`, 0..1
   - `range`: number, default `60`, 0..1000, px
   - `arrive`: number, default `0`, 0..2000, px
   - `clumps`: number, default `0`, 0..1
   - `avoid`: nodes, default `[]`, not animatable
   - `clearance`: number, default `40`, 0..1000, px
   - `aim`: "centre" | "outline", default `"centre"`, not animatable
   - `flow`: number, default `0`, -2000..2000, px/s
   - `depth`: number, default `0`, 0..3000, px
   - `perspective`: number, default `2`, 1.1..20
   - `orient`: boolean, default `true`, not animatable
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s
   - `seed` (**Random seed**): seed, default `1`
34. **`morph`** (Morph, menu Deform): Morphs this drawing into another object's shape. Elements (Clone copies, letters) are paired in their order, the first with the first, and their paths the largest with the largest, resampled to the same number of points and interpolated; extra paths grow from (or shrink to) a point. Fill and stroke blend too. With `steps`, the in-between shapes as separate elements. Nested in a Stagger, Field, Range or Each, each element goes to its own counterpart by the effector's turn or weight: the letters of a word turn into those of another one after another (Stagger, Direction Out).
   - `target` (**To**): node, default `""`
   - `amount`: number, default `0.5`, 0..1
   - `points`: number, default `200`, 16..1000
   - `colors` (**Blend colors**): boolean, default `true`, not animatable
   - `steps`: number, default `0`, 0..100
35. **`arrange`** (Arrange, menu Motion): Moves each element (Clone copy, letter, piece…) to where its counterpart sits in another object: the first to its first, the second to its second… Each keeps its own drawing and goes from its place, turn and size to the other one's (Turn and Resize switch those off); a piece Physics or Gravity turned is turned back. Amount from 0 to 1 plays it, and on through the objects of Then, one more each 100 % (200 %: the first of them, 300 %: the next): a Clone that changes from one layout to another and another: animate it, or nest Arrange in a Stagger (one after another), a Field (a sweep) or an Each. With more elements here than there, the spare ones shrink away; with fewer, the other object's spare ones grow in at their places (not when nested).
   - `target` (**To**): node, default `""`
   - `then`: nodes, default `[]`, not animatable
   - `amount`: number, default `0.5`, 0..9
   - `turn`: boolean, default `true`, not animatable
   - `resize`: boolean, default `true`, not animatable
36. **`trim`** (Trim, menu Cut): Trims paths (draws them): only the part of each path between Start and End (fractions of its length) remains, shifted by Offset; closed paths wrap around. Animate End from 0 to 1 and the stroke draws itself. Close joins the endpoints with a straight segment, making each remaining contour closed for subsequent effects.
   - `start`: number, default `0`, 0..1
   - `end`: number, default `0.5`, 0..1
   - `close`: boolean, default `false`, not animatable
   - `offset`: number, default `0`, -1..1
37. **`hop`** (Hop, menu Motion): Moves the elements of a grid (Clone grid copies, Mosaic tiles) to neighbouring cells, where they stay: every Interval a Share of them sets off in a random direction (Directions: straight, diagonal or all) up to Steps cells, never off the grid (Free cells only: never two in one cell), and gets there in Travel seconds along its Ease. The same time always gives the same picture. A Clone per layer, each with its own Hop and Seed, makes layers that rearrange on their own.
   - `interval`: number, default `1`, 0.05..20, s
   - `travel`: number, default `0.5`, 0..20, s
   - `ease`: "linear" | "ease-in" | "ease-out" | "ease-in-out" | "expo-in" | "expo-out" | "back-in" | "back-out" | "elastic-in" | "elastic-out" | "bounce-in" | "bounce-out", default `"ease-in-out"`, not animatable
   - `share`: number, default `0.2`, 0..1
   - `directions`: "straight" | "diagonal" | "all", default `"straight"`, not animatable
   - `steps`: number, default `1`, 1..16
   - `free` (**Free cells only**): boolean, default `false`, not animatable
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s
   - `seed`: seed, default `1`
38. **`shapevalues`** (Shape, menu Effect): Inside Each, Field, Range or Stagger, on a shape object after a Clone: rebuilds every copy with other values for the shape's own parameters, by name, usually formulas with element.* in Each (Inner = 19 * (1 - element.distance) closes the holes of a donut grid towards the edges). In a Field, Range or Stagger each copy goes only as far as its weight from its own values; a Shape after another starts from what that one gave. The new copy keeps its place and style.
39. **`separate`** (Separate, menu Cut): Each separate figure of a compound path becomes an element of its own, without changing how it looks or the object itself: a logo of four pieces drawn as one Path falls as four bodies under a Gravity with Collisions after it, and Each, Color, Stagger, Explosion and the rest reach each piece. An outline keeps its holes (an O is one element; what lies inside a hole is another) and a gradient goes on across all of them. Put it before the effects that should see the pieces.
40. **`intersection`** (Intersection, menu Effect): Puts a point on the path wherever it crosses something, and the deformers nested in it (a Transform, a Noise…) act on those points only. With says what it crosses: Any, Itself, the objects Below or Above it, or the Objects you choose. Radius 0 moves the points alone, as dragged by hand; more takes the path around them along. Act: Together, as one drawing, or Each around itself. Moves: This drawing, the Others where it crosses them (a frame passing over a text bends it and stays as it is), or Both, so the paths stay joined. Hide self leaves only what it does to them in sight.
   - `with`: "any" | "itself" | "below" | "above" | "objects", default `"any"`, not animatable
   - `objects`: nodes, default `[]`, not animatable, only when `with` is `objects`
   - `moves`: "this" | "others" | "both", default `"this"`, not animatable, only when `with` is `any` or `below` or `above` or `objects`
   - `hide` (**Hide self**): boolean, default `false`, not animatable, only when `moves` is `others` or `both`
   - `act`: "together" | "each", default `"together"`, not animatable
   - `radius`: number, default `0`, 0..1000, px
   - `smooth`: boolean, default `true`, not animatable
   - `amount`: number, default `1`, 0..1
41. **`overlap`** (Overlap, menu Effect): Makes its object a lens: the deformers nested in it (a Transform, a Twist, a Noise…) act on what other objects have inside its outline, as it passes over them, and it stays as it is. With says which: those Below it, Above, Any or the Objects you choose. Act says how: Together, everything inside as one drawing, or Each, every element (a copy, a letter) whose centre is inside moves whole, around itself. Together measures on the lens: a scale magnifies from its centre. Softness fades them out towards the outline; 0 is a hard edge. Hide self leaves only what it does to them in sight.
   - `with`: "below" | "above" | "any" | "objects", default `"below"`, not animatable
   - `objects`: nodes, default `[]`, not animatable, only when `with` is `objects`
   - `softness`: number, default `40`, 0..500, px
   - `act`: "together" | "each", default `"together"`, not animatable
   - `hide` (**Hide self**): boolean, default `false`, not animatable
   - `amount`: number, default `1`, 0..1
42. **`keep`** (Keep, menu Effect): Leaves only the elements (Clone copies, letters, pieces, tiles…) where Where gives more than 0, a formula of the element: 1 - step(0.7, element.distance) cuts a grid to a disc, step(0.5, element.random) leaves about half. The others are gone for what follows, which counts only those left (unlike Each’s Where, which only leaves them out of its own effects). Nested in a Range, Field or Stagger, only a share of the ones it leaves out go, as large as each one’s weight, picked at random by its Seed: Where 0 in a Field › Image thins a Clone out where the picture is dark (Invert) or bright, a cloud of dots dense where it is drawn. On the GPU in svertikGL, after a Clone too.
   - `where`: number, default `1`
   - `seed` (**Random seed**): seed, default `1`
43. **`sort`** (Sort, menu Effect): Draws the elements (Clone copies, letters, pieces…) in the order of By, a formula of the element, the highest in front (Reverse: the lowest): -element.distance puts the middle in front, element.y the lower ones. Equal values keep their order; what follows sees the elements numbered in the new order.
   - `by`: number, default `0`
   - `reverse`: boolean, default `false`, not animatable
   - `seed` (**Random seed**): seed, default `1`
44. **`release`** (Release, menu Motion): Lets the elements (Clone copies, letters, pieces, Object Fill copies…) out one after another, Rate a second from Start, in their order; those not out yet are not there for what follows. Each comes out Above (Height px over the drawing's top, straight over its place), from a Point of the drawing's box (Spread px apart across), in place, or Into other objects: inside the chosen ones, shared out by their size, over what has already gone in, until they are as full as Fill says. A Gravity (with Collisions) or a Physics after it takes each one from where it comes out, and keeps what went into an object inside it: a logo filled as poured.
   - `rate`: number, default `6`, 0.1..200, /s
   - `start`: number, default `0`, 0..∞, s
   - `from`: "above" | "point" | "place" | "into", default `"above"`, not animatable
   - `into`: nodes, default `[]`, not animatable, only when `from` is `into`
   - `fill`: number, default `1`, 0.05..1.2, only when `from` is `into`
   - `height`: number, default `100`, 0..5000, px, only when `from` is `above`
   - `point`: point, default `[0.5,0]`, fraction, only when `from` is `point`
   - `spread`: number, default `0`, 0..2000, px, only when `from` is `point`
   - `time` (**Time (s)**): number, default `scene.time` (ƒx; `0` as fallback), 0..∞
   - `seed` (**Random seed**): seed, default `1`
45. **`softbody`** (Soft Body, menu Motion): Elastic material for open fibres and closed bodies. Stiffness, Bending, Keep area, Damping and Recovery define deformation and recovery; Pin holds points of it. Body model defaults to Outline; Beam adds a flexible internal spine and cross-sections that carry a broad bend through a closed, elongated body, then recover toward its rigid rest shape as impacts settle. Recovery controls how strongly it returns once internal motion dies down; Bounce and floor contacts still come from Gravity or Physics. Changes no geometry by itself. Apply to chooses both, fibres only or closed bodies only.
   - `mode` (**Apply to**): "auto" | "fibers" | "bodies", default `"auto"`, not animatable
   - `body` (**Body model**): "outline" | "beam", default `"outline"`, not animatable
   - `stiffness`: number, default `0.8`, 0..1
   - `bending`: number, default `0.15`, 0..1
   - `volume` (**Keep area**): number, default `0.9`, 0..1
   - `damping`: number, default `0.4`, 0..1
   - `recovery`: number, default `10`, 0..100
   - `segments` (**Resolution**): number, default `24`, 4..64, not animatable
46. **`pin`** (Pin, menu Motion): Holds points of the drawing while the next simulation moves the rest: a following Gravity or Rope (the stretches between its points hang), or the Physics of an enclosing group. One Pin can hold several at once, all added up: those within Radius of each of its Points (each Point at least the nearest one; add and remove them in the inspector, move them on the canvas), those inside the closed contours of its Regions (other objects, hidden or not; the material only has particles on the outline, so a Region must cover part of it), and the Start, End or both Path ends of open paths. The points are chosen when the element starts: a Region that moves later doesn't change them. Anchor: Scene keeps them where they were when the simulation started, even if the object is animated; Object makes them follow another object (To), which can be animated: they move as far as it moves (not its rotation). Strength 1 holds them still; less, they hang from their anchor on a spring that softens towards 0. For other points with another strength or anchor, add another Pin; a point held by more than one takes the strongest. A shape without Soft Body is held as a rigid body (one point is a hinge, two fix it). Changes no geometry by itself. Object anchors need Physics: a standalone Gravity holds them like Scene. A rigid shape held at Strength 1 by two or more Points or a Region is fixed, and by one Point hangs from it, in the rigid simulation itself (no particles): cheap enough to hold every letter of a text and let each go at its moment (Each › Pin with Strength 1 − step(moment, scene.time)).
   - `points`: points, default `[[0.5,0]]`, fraction, not animatable
   - `radius`: number, default `0.05`, 0..1, fraction
   - `regions`: nodes, default `[]`, not animatable
   - `ends` (**Path ends**): "none" | "start" | "end" | "both", default `"none"`, not animatable
   - `anchor`: "scene" | "object", default `"scene"`, not animatable
   - `to`: node, default `""`, not animatable, only when `anchor` is `object`
   - `strength`: number, default `1`, 0..1
47. **`wind`** (Wind, menu Motion): Air blowing through the drawing, for the next simulation: a following Gravity, the Physics of an enclosing group (on a child, or on the group before Physics), a Rope, a Swarm or Particles. Direction and Speed (px/s) are its mean velocity. Gusts make the speed rise and drop over time, about Gust rate times per second, never blowing backwards; Turbulence bends its speed and direction from place to place, in eddies of Eddy size that travel with the wind. Steady is how much of that mean velocity pushes, and how much the eddies travel with it: at 0 the air only stirs, with its gusts and eddies, carries nothing away, and its eddies stay where they are, changing there (smoke that curls, dust that crumples in place). With Aim: Outward the air blows out of Center instead of one way, and Direction is measured from the line out of it at each place (0 away from it, 90 around it, 180 towards it): a blast, a whirl or a drain, with eddies that stay in place. Catch is how fast what it carries takes the air's speed (per second): what it moves tends to that speed instead of accelerating for ever. Fibres, outlines and ropes catch it across their surface (hardly along it), so a ribbon or a cord waves; a rigid body is dragged by the air at its centre. Rise leans the wind towards the viewer (90: straight at them) or away (below 0), for a Swarm with Depth, whose eddies push it nearer and further too and change with how near it is. Several Winds add up. Put after a Rope or a Gravity, with no other simulation after it, it blows that one all the same. Changes no geometry by itself. Deterministic: the same Seed and time give the same air, in Play and exports.
   - `aim`: "fixed" | "outward", default `"fixed"`, not animatable
   - `center`: point, default `[0.5,0.5]`, fraction, only when `aim` is `outward`
   - `direction`: angle, default `0`
   - `rise`: angle, default `0`
   - `speed`: number, default `300`, 0..3000, px/s
   - `steady`: number, default `1`, 0..1
   - `gust` (**Gusts**): number, default `0.4`, 0..1
   - `gustRate` (**Gust rate**): number, default `0.4`, 0..5, Hz
   - `turbulence`: number, default `0.3`, 0..1
   - `scale` (**Eddy size**): number, default `200`, 1..4000, px
   - `catch`: number, default `3`, 0..30, 1/s
   - `seed`: seed, default `1`
48. **`flow`** (Flow, menu GL): Flow: a fluid that carries the Particles or the Swarm of the same stack (before or after it), simulated on the GPU (svertikGL) on a square grid of Resolution × Resolution cells centred on this drawing, Reach px out on every side (it stays put while the obstacles move or change: put this drawing in the middle of where the fluid should be). A stream of Speed comes in along Direction and goes around the Obstacles (other objects, by their real outline as they are now, hidden or moving), shedding eddies behind them: Turbulence makes it waver as it comes in, Vorticity keeps the eddies turning. Catch: how fast what it carries takes its speed. With Particles › Emitter: Object on the same obstacle, ink coming out of a letter and curling round it. With a Swarm, the copies of a Clone stream around the obstacles. With a Swarm with Depth it is a fluid in space, as deep as the Swarm flies: it goes round 3D shapes on every side and over and under flat drawings at their Position Z, and Rise leans the stream towards the viewer or away (its cells are larger than Resolution asks when there would be too many). SVG, the command line and the CPU simulations leave it out.
   - `obstacles`: nodes, default `[]`, not animatable
   - `direction`: angle, default `90`
   - `rise`: angle, default `0`
   - `speed`: number, default `120`, 0..2000, px/s
   - `turbulence`: number, default `0.3`, 0..1
   - `vorticity`: number, default `0.5`, 0..3
   - `catch`: number, default `4`, 0..30, 1/s
   - `reach`: number, default `600`, 0..4000, px
   - `resolution`: number, default `192`, 32..512, not animatable
   - `seed`: seed, default `1`
49. **`marble`** (Marble, menu GL): Marble: the fill becomes inks of Colors in a liquid held inside the outline, simulated on the GPU (svertikGL) from frame to frame: slow eddies stir it (Speed, Eddy size, Change, Vorticity), Drops of the inks fall in and spread, Detail darkens the threads where inks meet and Shine lights it as wet. Start: how the inks lie before anything stirs them, poured or as one of Texture's patterns in the same Colors (stripes, rings, checker…), which stays sharp however fine the liquid draws it. Stir: everywhere at once, or from a Point, as far as Radius and Spread px further each second, the rest lying still. Deformers after it (Spherize, Twist, Wave, Noise…) bend the painted liquid: a Spherize makes it a ball. Use it with Infinite time; SVG paints the first colour. Inside an Each every element (up to 24) has a liquid of its own; after the Each, one liquid for all of them, its walls their outlines. On a solid (a 3D shape, Extrude, Revolve, Polyhedron) one liquid runs over its whole surface and takes its light: it goes round a ball or a ring with no seam, while a cube's or an Extrude's sides each show a part of it; a Clone 3D's copies all show the same one.
   - `colors`: palette, default `["#ffd21f","#ff6a1a","#e3170f","#22d65e","#1f6bff"]`, not animatable
   - `start` (**Pattern**): "poured" | "checker" | "noise" | "voronoi" | "stripes" | "rings" | "contours" | "dots" | "smoke" | "marble" | "wood" | "caustics" | "bubbles", default `"poured"`, not animatable
   - `startSize` (**Size**): number, default `40`, 1..600, px, only when `start` is `checker` or `noise` or `voronoi` or `stripes` or `rings` or `contours` or `dots` or `smoke` or `marble` or `wood` or `caustics` or `bubbles`
   - `startAmount` (**Amount**): number, default `0.5`, 0..1, only when `start` is `voronoi` or `stripes` or `rings` or `contours` or `dots` or `caustics`
   - `startAngle` (**Angle**): angle, default `0`, only when `start` is `checker` or `noise` or `voronoi` or `stripes` or `rings` or `contours` or `dots` or `smoke` or `marble` or `wood` or `caustics` or `bubbles`
   - `startOffset` (**Offset**): point, default `[0,0]`, px, only when `start` is `checker` or `noise` or `voronoi` or `stripes` or `rings` or `contours` or `dots` or `smoke` or `marble` or `wood` or `caustics` or `bubbles`
   - `stir` (**From**): "everywhere" | "point", default `"everywhere"`, not animatable
   - `stirPoint` (**Point**): point, default `[0.5,0.5]`, fraction, only when `stir` is `point`
   - `stirRadius` (**Radius**): number, default `150`, 1..4000, px, only when `stir` is `point`
   - `stirSpread` (**Spread**): number, default `60`, 0..2000, px/s, only when `stir` is `point`
   - `speed`: number, default `80`, 0..1000, px/s
   - `eddy` (**Eddy size**): number, default `160`, 4..2000, px
   - `change`: number, default `0.15`, 0..3, 1/s
   - `vorticity`: number, default `1.5`, 0..6
   - `drops`: number, default `0.6`, 0..20, /s
   - `dropSize` (**Drop size**): number, default `50`, 1..1000, px
   - `detail`: number, default `0.5`, 0..1
   - `shine`: number, default `0.5`, 0..1
   - `resolution`: number, default `384`, 64..1024, not animatable
   - `time` (**Time (s)**): number, default `scene.time` (ƒx; `0` as fallback), 0..∞
   - `seed`: seed, default `1`
50. **`sand`** (Sand, menu GL): Sand: sand poured from Drop height px above the drawing fills it up, worked out on the GPU (svertikGL) from frame to frame: the grains fall at Fall speed through everything and settle inside the drawing, on its bottom edges or on the sand already there, in all its parts at once, sliding off each other until it is full; then they fall past it and are lost. Pour: how much of the stream rains (animate it to 0 to stop); Stream width (px, 0: the drawing's whole width) at Stream at across it. Grain: their size; Shade: how much their shades vary. Coloring: One, all the drawing's fill colour; Random, each grain one of Colors; Layers, Colors in turn, a new one every Layer time seconds of pouring (bands, as sand art in a bottle). Grain shape: another object (it may be hidden) whose drawing each grain takes, turned at random as Turn says. Heap: each grain strays from its place and grows at random, over its neighbours, so they lie in a heap rather than a grid. Only the sand settled in the drawing is painted (Falling grains: the rain too), in its fill colour. An Explosion right after it throws its grains one by one (animate its Amount); one before it moves the pieces, and the sand spills from them and fills them where they go. Any other effect after it but filters leaves the drawing plain. Use it with Infinite time; SVG draws the drawing as it is.
   - `pour`: number, default `0.3`, 0..1
   - `width` (**Stream width**): number, default `0`, 0..5000, px
   - `at` (**Stream at**): number, default `0.5`, 0..1
   - `drop` (**Drop height**): number, default `300`, 0..5000, px, not animatable
   - `speed` (**Fall speed**): number, default `500`, 10..5000, px/s
   - `grain`: number, default `3`, 1..40, px, not animatable
   - `shade`: number, default `0.35`, 0..1
   - `coloring`: "one" | "random" | "layers", default `"one"`, not animatable
   - `colors`: palette, default `["#e9cf9b","#c9773c","#8f3d2c","#f4ead2"]`, not animatable, only when `coloring` is `random` or `layers`
   - `period` (**Layer time**): number, default `2`, 0.1..10, s, only when `coloring` is `layers`
   - `grainShape` (**Grain shape**): node, default `""`
   - `spin` (**Turn**): number, default `1`, 0..1
   - `heap`: number, default `0.6`, 0..1
   - `falling` (**Falling grains**): boolean, default `false`, not animatable
   - `time` (**Time (s)**): number, default `scene.time` (ƒx; `0` as fallback), 0..∞
   - `seed`: seed, default `1`
51. **`tunnel`** (Tunnel, menu Deform): Wraps the drawing around a centre: across it goes around (Width px cover Sweep degrees, clockwise, its middle at the top; Width 0: the drawing's own width) and down it goes in. Profile Tunnel takes it towards the centre ever faster, so each shape keeps its proportions: a grid of squares becomes rings of squares shrinking towards the middle, a tunnel that never reaches it; its middle row goes Radius px from the centre. Disc takes it in evenly, its top edge at Radius and its bottom edge at the centre. Drawings with the same middle and Width wrap alike whatever their size, so grids of tiles of several sizes stay nested (one Clone each, one draw each on the GPU); Shift moves the drawing down before it is wrapped (animate it to fly in: a grid that repeats every two rows, Shift looping over two rows, flies on without a jump); Turn turns it; Center places it. On the GPU in svertikGL, after a Clone too.
   - `profile`: "tunnel" | "disc", default `"tunnel"`, not animatable
   - `radius`: number, default `800`, 1..4000, px
   - `sweep`: angle, default `360`
   - `width`: number, default `0`, 0..20000, px
   - `shift`: number, default `0`, px
   - `turn`: angle, default `0`
   - `center`: point, default `[0.5,0.5]`, fraction
52. **`rigidbody`** (Rigid Body, menu Motion): How a child of a Physics group (or of an object with Gravity) starts: initial Velocity and Spin, Immovable to make it a fixed collider, and the Mass center (Auto uses the geometry's; Custom moves it with a handle, changing how the body turns and rests). Attractor pulls the other rigid bodies towards the nearest point of its solid geometry with an inverse-square field (holes kept): Strength and Range are relative to the largest body, moving or fixed; the reaction moves the attractor unless it is Immovable. Absorption reduces bounce and damps motion on impact while keeping the approach speed, and Settle zeroes residual motion below a speed, so bodies rebound a few times and come to rest. Pin holds one point of the body (Point, fractions of its box; the left middle, where Bones' chain starts, by default) where it is: the body turns about it, as a hinge, and contacts turn it instead of shifting it.
   - `velocity`: point, default `[0,0]`, px
   - `spin`: number, default `0`, °/s
   - `immovable`: boolean, default `false`
   - `pin`: boolean, default `false`, not animatable, only when `immovable` is `false`
   - `pinPoint` (**Point**): point, default `[0,0.5]`, fraction, only when `immovable` is `false` and `pin` is `true`
   - `centerOfMassMode` (**Mass center**): "auto" | "custom", default `"auto"`
   - `centerOfMass` (**Position**): point, default `[0.5,0.5]`, fraction, only when `centerOfMassMode` is `custom`
   - `attractor`: boolean, default `false`
   - `attractionStrength` (**Strength**): number, default `1`, 0..10, fraction
   - `attractionRange` (**Range**): number, default `0`, 0..10, fraction
   - `attractionAbsorption` (**Absorption**): number, default `0.5`, 0..1, fraction
   - `attractionSleepThreshold` (**Settle**): number, default `0.03`, 0..0.2, fraction

### 7.2 Generators (`kind: "generator"`): make new geometry (copies, pieces, marks…)

1. **`widthprofile`** (Width Profile, menu Draw): Turns the stroke into a filled band whose width changes along the path: constant, by the pen's pressure, by the hand's speed where it was drawn (a Pencil stroke's gesture; faster is thinner, down to Thinnest at Fast px/s), or by its direction, as a broad nib held at Nib angle (widest across it, Thinnest along it: calligraphy). Taper start and Taper end narrow it to a point over that many px at its ends; Ends are round or flat. The band takes the stroke's colour; a fill stays behind it. For brush and calligraphic strokes.
   - `width`: number, default `12`, 0..400, px
   - `by`: "constant" | "pressure" | "speed" | "angle", default `"speed"`, not animatable
   - `nib` (**Nib angle**): number, default `45`, -180..180, °, only when `by` is `angle`
   - `thinnest`: number, default `0.2`, 0..1, only when `by` is `pressure` or `speed` or `angle`
   - `fast`: number, default `2000`, 10..20000, px/s, only when `by` is `speed`
   - `taperStart` (**Taper start**): number, default `0`, 0..2000, px
   - `taperEnd` (**Taper end**): number, default `0`, 0..2000, px
   - `cap` (**Ends**): "round" | "butt", default `"round"`, not animatable
2. **`ends`** (Ends, menu Draw): A round dot at the ends of every open path: At chooses its end, its start or both, Size is the dot's diameter in px, and Paint takes the path's stroke colour or a Color of its own. Each dot belongs to its path's element (a Clone copy's dots are that copy's). After a Rope: a head at the tip of every strand. Shape › Object puts another object at each end instead of a dot, in its own paint, its longest side Size px; Turn points its right side the way the path goes out. After a Clone 3D of a flat drawing the ends stand in its space: Orient faces them to the viewer, lays them on the surface the lines come out to (on a sphere of rays, on the sphere) or stands them along their line.
   - `at`: "end" | "start" | "both", default `"end"`, not animatable
   - `shape`: "dot" | "object", default `"dot"`, not animatable
   - `target` (**Object**): node, default `""`, only when `shape` is `object`
   - `orient`: "viewer" | "surface" | "along", default `"viewer"`, not animatable, only on the copies of a Clone 3D
   - `turn`: boolean, default `true`, only when `shape` is `object` and `orient` is `viewer`
   - `size`: number, default `8`, 0..400, px
   - `paint`: "stroke" | "color", default `"stroke"`, not animatable, only when `shape` is `dot`
   - `color`: color, default `"#ffffff"`, only when `shape` is `dot` and `paint` is `color`
3. **`wavelines`** (Wave Lines, menu Draw): Turns sampled tone into horizontal vector lines. Darkness shapes each line’s offset and weight; Line spacing, Sample spacing, Wave amount and Wavelength control the texture. Speed moves the wave over Time, which follows scene.time unless it is set. Lines stay within the sampled silhouette and take the colour of the drawing below (its fill, else its stroke), changing where it changes; use Color or Tint after Wave Lines to style them.
   - `spacing` (**Line spacing**): number, default `12`, 2..120, px
   - `resolution` (**Sample spacing**): number, default `6`, 1..40, px
   - `amplitude` (**Wave amount**): number, default `22`, 0..160, px
   - `wavelength`: number, default `180`, 12..1200, px
   - `width` (**Line width**): number, default `1.4`, 0.1..12, px
   - `weight` (**Tone weight**): number, default `0.8`, 0..1
   - `gamma`: number, default `1`, 0.1..4
   - `invert`: boolean, default `false`
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..3600, s
   - `speed`: number, default `0.35`, -4..4, Hz
4. **`connect`** (Connect, menu Draw): Joins two objects with a line that follows them: the drawing becomes the stretch from `from` to `to` (their anchors, fractions of their box), keeping its style. Straight, arc, horizontal or vertical; from edge to edge with a `gap`; optional arrowheads. Utils → Connector creates it.
   - `from`: node, default `""`
   - `to`: node, default `""`
   - `shape`: "straight" | "arc" | "horizontal" | "vertical", default `"straight"`, not animatable
   - `bend`: number, default `0.3`, -2..2
   - `edges`: boolean, default `true`
   - `gap`: number, default `6`, 0..200, px
   - `arrow`: "none" | "end" | "start" | "both", default `"none"`, not animatable
   - `arrowSize` (**Arrow size**): number, default `10`, 1..100, px, only when `arrow` is `end` or `start` or `both`
   - `fromAnchor` (**From anchor**): point, default `[0.5,0.5]`, fraction
   - `toAnchor` (**To anchor**): point, default `[0.5,0.5]`, fraction
5. **`network`** (Network, menu Draw): Draws elastic links between the shapes while leaving them in place. Nearest links each to its nearest neighbours; Mesh triangulates them all (a distributed net, every shape with a few neighbours), without the links longer than Max distance; Hubs makes some of them hubs spread over the set (Hubs, Seed), links every other to its nearest hub and the hubs to each other by the shortest tree (one hub: a star, a centralized net; several: a decentralized one). Links stay attached under Explosion, Gravity and Physics, sag with slack, and break when stretched past their resistance. Neighbour count, distance and link width are adjustable; links inherit the source colour, which Color or Tint can change after Network.
   - `mode`: "nearest" | "mesh" | "hubs", default `"nearest"`, not animatable
   - `neighbors`: number, default `2`, 1..8, only when `mode` is `nearest`
   - `hubs`: number, default `5`, 1..64, only when `mode` is `hubs`
   - `seed`: seed, default `1`, only when `mode` is `hubs`
   - `maxDistance` (**Max distance**): number, default `180`, 0..1200, px, only when `mode` is `nearest` or `mesh`
   - `gap` (**Edge gap**): number, default `2`, 0..100, px
   - `elasticity`: number, default `0.35`, 0..1
   - `resistance`: number, default `3`, 1..8
   - `width` (**Link width**): number, default `1.5`, 0.1..24, px
6. **`weave`** (Weave, menu Draw): At every crossing between open stroked paths, alternates which path passes over and cuts a small gap into the path underneath. Use it on linework such as two cloned grids; it keeps the source elements editable.
   - `gap`: number, default `12`, 0..120, px
   - `samples` (**Curve detail**): number, default `10`, 4..24, not animatable
7. **`stringart`** (String Art, menu Draw): Samples evenly spaced points around each closed contour and connects each point to another a fixed number of steps ahead, drawing a modular chord pattern as editable vector lines. Points controls the sampling resolution, Skip changes the star pattern and Phase shifts where sampling begins. Inside cuts the strings at the outline, so they stay within the drawing (none across a hollow or a hole); off, they go straight from point to point.
   - `points`: number, default `120`, 8..256
   - `skip`: number, default `37`, 1..255
   - `phase`: angle, default `0`
   - `inside`: boolean, default `true`, not animatable
8. **`spiderweb`** (Spider Web, menu Draw): Spins a spider's web inside each closed figure, every thread an open line and an element of its own. Orb: Spokes threads out of Center (a fraction of the figure's box; it may be outside the figure or in a hole), a frame all along the outline and a spiral of Turns across them, each stretch bowed towards the centre by Sag. Tangle: Threads hung from side to side and from one another, as in a corner, dropping by Sag. Irregularity moves them off their regular places and Seed draws another web. The threads are cut at the outline. A Gradient colours them, and a Rope after it lets the web hang and swing as a net, its threads tied where they meet.
   - `web` (**Type**): "orb" | "tangle", default `"orb"`, not animatable
   - `spokes`: number, default `18`, 3..64, only when `web` is `orb`
   - `turns`: number, default `12`, 1..40, only when `web` is `orb`
   - `threads`: number, default `80`, 2..400, only when `web` is `tangle`
   - `sag`: number, default `0.12`, 0..0.5
   - `irregularity`: number, default `0.25`, 0..1
   - `center`: point, default `[0.5,0.5]`, fraction, only when `web` is `orb`
   - `seed`: seed, default `1`
9. **`spirograph`** (Spirograph, menu Experimental): Draws a closed rolling-gear curve inside the input bounds. Hypo rolls a wheel inside a ring; Epi rolls it outside. Ring teeth and Wheel teeth determine the gear ratio, Pen offset moves the drawing point away from the wheel centre, and Detail controls curve resolution.
   - `mode` (**Gear**): "hypo" | "epi", default `"hypo"`, not animatable
   - `ring` (**Ring teeth**): number, default `84`, 12..160
   - `wheel` (**Wheel teeth**): number, default `23`, 2..80
   - `pen` (**Pen offset**): number, default `0.82`, 0..2
   - `phase`: angle, default `0`
   - `detail`: number, default `1800`, 120..4096, not animatable
10. **`trace`** (Trace, menu Draw): A trail: the drawing becomes the path another object's center followed during the last `length` seconds of the animation, keeping its style. Shown while playing or scrubbing. Utils → Tracer creates it.
   - `target` (**Object**): node, default `""`
   - `length`: number, default `1`, 0.05..20, s
   - `samples`: number, default `40`, 2..240, not animatable
   - `smooth`: boolean, default `true`
11. **`echo`** (Echo, menu Repeat): Copies of the drawing as it was earlier in the animation, Delay seconds apart (negative: as it will be), behind it or in front (Order): animate its scale, position or shape and the echoes trail it. Each echo is an element (element.index 0 is the drawing, 1 the nearest echo), so an Each, a Color by index (palette or gradient), a Field or a Stagger after it styles them. Fade is how much of the previous echo's opacity each one keeps. Follow placement keeps the echoes where the object was then (its animated position, scale and turn); off, only the drawing's own changes echo. Before time 0 there is nothing to echo, unless Loop takes those times from the end of the timeline.
   - `count` (**Echoes**): number, default `8`, 1..64
   - `delay`: number, default `0.1`, -5..5, s
   - `fade`: number, default `1`, 0..1
   - `order`: "back" | "front", default `"back"`, not animatable
   - `follow` (**Follow placement**): boolean, default `true`
   - `loop`: boolean, default `false`
12. **`crack`** (Crack, menu Cut): Fractures filled shapes with either branching cracks from an impact or edge-to-edge slices. In Impact pattern, Spread controls where side branches form: lower values strongly concentrate them near the impact without reducing their expected count; 1 distributes them evenly along the cracks. `cut` cuts lines as gaps of `width` px; `shatter` cuts them into elements and pushes the loose pieces apart. Separation sets the distance and Variation controls how much that distance differs between pieces, deterministically from the seed. Polygons pattern: the shape breaks into pieces of Sides sides (3: triangles; 4: four-sided pieces; 5 to 8: cells of up to that many, since no more than six can fill a surface evenly), Size px across by the Point and Grading times larger far from it. Growth is how far the break has got; the pieces are elements in order from the Point. Break › Vector, for Impact and Polygons, draws a break vector from the Point to Towards (two handles on the canvas, joined by an arrow): the break goes that way and not all around, within Opening degrees around the vector, and no further than its end. Impact cracks fan out along it; in Polygons, what lies outside stays whole, in one piece. That whole piece is the last element, after the loose ones: a Range with a Ramp down falloff, or a Stagger, with an Explosion inside throws the pieces by the impact and leaves it where it is. A 3D solid breaks whole, in space, into Pieces that are solids too, with insides of their own: Width opens the cracks, Shatter throws the pieces apart, a Gravity after it lets them fall, a Noise after it makes the break rough.
   - `mode`: "cut" | "shatter", default `"cut"`, not animatable
   - `pattern`: "impact" | "slices" | "polygons", default `"impact"`, not animatable, not on a 3D solid
   - `pieces`: number, default `14`, 2..64, only on a 3D solid
   - `growth`: number, default `1`, 0..1
   - `cracks`: number, default `5`, 1..16, not on a 3D solid, only when `pattern` is `impact`
   - `length`: number, default `0.6`, 0..2, fraction, not on a 3D solid, only when `pattern` is `impact`
   - `branching`: number, default `0.35`, 0..1, not on a 3D solid, only when `pattern` is `impact`
   - `spread`: number, default `1`, 0..1, not on a 3D solid, only when `pattern` is `impact`
   - `jagged`: number, default `0.4`, 0..1, not on a 3D solid, only when `pattern` is `impact`
   - `width`: number, default `1`, 0..10, px
   - `separation`: number, default `6`, 0..80, px, only when `mode` is `shatter`
   - `variation`: number, default `0.4`, 0..1, only when `mode` is `shatter`
   - `slices` (**Count**): number, default `5`, 1..16, not on a 3D solid, only when `pattern` is `slices`
   - `angle`: angle, default `0`, not on a 3D solid, only when `pattern` is `slices`
   - `angleVariation` (**Variation**): angle, default `24`, not on a 3D solid, only when `pattern` is `slices`
   - `sides`: number, default `3`, 3..8, not on a 3D solid, only when `pattern` is `polygons`
   - `size`: number, default `28`, 4..400, px, not on a 3D solid, only when `pattern` is `polygons`
   - `grading`: number, default `4`, 1..12, not on a 3D solid, only when `pattern` is `polygons`
   - `impact` (**Point**): point, default `[0.4,0.35]`, fraction, not on a 3D solid, only when `pattern` is `impact` or `polygons`
   - `extent` (**Break**): "whole" | "vector", default `"whole"`, not animatable, not on a 3D solid, only when `pattern` is `impact` or `polygons`
   - `to` (**Towards**): point, default `[0.75,0.6]`, fraction, not on a 3D solid, only when `pattern` is `impact` or `polygons` and `extent` is `vector`
   - `fan` (**Opening**): number, default `90`, 0..360, °, not on a 3D solid, only when `pattern` is `impact` or `polygons` and `extent` is `vector`
   - `seed`: seed, default `1`
13. **`radialcut`** (Radial Cut, menu Cut): Cuts filled shapes into radial sectors like slices of a cake. Count controls the number of pieces. Offset rotates the whole cut. Spin progressively rotates each sector around its own centre to create a pinwheel or spiral. Drag Center to move the pivot. Separation pulls each sector outward from that point.
   - `count`: number, default `8`, 2..72
   - `angleOffset` (**Offset**): angle, default `0`
   - `spin`: angle, default `0`
   - `separation`: number, default `0`, 0..100, px
   - `center`: point, default `[0.5,0.5]`, fraction
14. **`partition`** (Partition, menu Cut): Cuts each filled shape into pieces with straight, slightly tilted cuts, one at a time: every cut splits the largest piece across its longer side, near the middle (Balance: how far from it it may fall), turned up to Tilt degrees. Gap is the space between neighbouring pieces; the outer edge stays where it was. Each piece is an element (for Each, Color, Step, a Clone placed Inside per piece…). Seed varies the cuts; with the scene seed and Seed on load, every visit gets another composition. Drift (with Speed and Time) moves the cuts without reorganising them: the cuts are laid out once and each slides and turns a little with smooth noise, so the pieces breathe and keep their element numbers.
   - `pieces`: number, default `9`, 2..64
   - `tilt`: angle, default `14`
   - `gap`: number, default `16`, 0..200, px
   - `balance`: number, default `0.6`, 0..1
   - `seed`: seed, default `1`
   - `drift`: number, default `0`, 0..1
   - `speed`: number, default `0.3`, 0..3
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s
15. **`damage`** (Damage, menu Cut): Wear: cracks coming in from the edges, chips on the edge and specks, cut as holes. Everything comes from a seed; `growth` makes the cracks advance. Surfaces only.
   - `seed`: seed, default `1`
   - `growth`: number, default `1`, 0..1
   - `roughness`: number, default `0.5`, 0..1
   - `cracks` (**Count**): number, default `3`, 0..12
   - `through`: number, default `0`, 0..8
   - `length`: number, default `0.55`, 0.05..1.5, fraction
   - `width`: number, default `0.012`, 0.001..0.06, fraction
   - `jagged`: number, default `0.5`, 0..1
   - `taper`: number, default `0.75`, 0..1
   - `chips` (**Count**): number, default `4`, 0..30
   - `chipSize` (**Size**): number, default `0.035`, 0.005..0.15, fraction
   - `specks` (**Count**): number, default `30`, 0..300
   - `speckSize` (**Size**): number, default `0.006`, 0.001..0.03, fraction
   - `edgeBias` (**Near edges**): number, default `0.7`, 0..1
16. **`clone`** (Clone, menu Repeat): Duplicates the drawing in a grid, concentric rings or a line, around the original. Direction is which way the copies go from the drawing: in Grid, around it (the centre) or towards a side or a corner, the drawing staying where it is (down: more Rows only add rows below it); in Linear, Both around it or Forward along Offset, the drawing first. Grid › Lattice lays the cells square, Brick (every other row half a cell along), Hexagon (as Brick, rows 3/4 of a cell apart: hexagons with a vertex up fit) or Triangle (copies half a cell apart, every other one turned half a turn: triangles with a vertex up fit); with Spacing 1, fitting tiles leave no gaps. Grid can pack 2×2 large copies by reserving their cells, so the copies do not overlap; Gap sets the clear space between cells, Big / normal sets their share and Seed shuffles their placement. Cell Fixed gives the cells a size of their own (Cell size, px) instead of the size of the drawing, and fits each copy into its cell by its own box (each drawing of a Random Instance as it is): Contain, whole and in proportion; Cover, filling the cell (what is left over is not cut); Stretch, to the shape of the cell; None, as it is, centred. In Radial, Count copies are placed on each of Rings circles; Ring spacing controls the distance between radii, and Per ring adds that many copies in each ring outwards (Count 4 and Per ring 1: 4, 5, 6…); a Count formula may read this.ring (1 the innermost) for any other rule. In Spiral, Count copies each Angle further round than the one before and further out: Growth Even, out by the square root of its number, so they lie about Step sizes apart all over a disc (Angle 137.5°, the golden angle: a sunflower's seeds), or Linear, out by Step sizes a turn (arms that wind out); Align turns each one with the spiral. In `object` mode, on another object: along its outline, on its vertices or inside it (random, with a seed). Each copy is an element. Fill keeps a share of the grid cells (a 2×2 copy counts as four): at random with Fill direction 0, or growing from the side Fill angle points to (90° is the bottom) towards 1, with a ragged edge; Fill seed varies it. Inside can also put one copy per piece of the object (Per piece: its elements, e.g. Partition, Voronoi or Mosaic pieces), at the piece's centre or resting on one of its sides picked as a random direction, so an animated piece keeps the same side (Anchor Edge: its top points into the piece, the bottom of its box Margin px from that side); Orient turns a centred copy upright, at random or parallel to one of its piece's sides; Fit scales each copy to the largest size whose outline fits inside its piece with Margin to every edge (centred, at the spot where it fits largest), and Share leaves some pieces empty. Variation moves, scales and turns each copy at random; Pivot is the point of the drawing (a fraction of its box, its centre by default) that the scale and the turn leave in place: at an end of a line cloned around a centre, strands of different lengths and angles that all start there. In Object mode, on an outline or its vertices, the Pivot is also the point of each copy that sits on the target: a line pivoted at its root grows out of the outline (hair, spines, grass).
   - `mode`: "grid" | "radial" | "linear" | "object" | "spiral", default `"grid"`, not animatable
   - `count`: number, default `6`, 1..2048, only when `mode` is `radial` or `linear` or `object` or `spiral`
   - `columns`: number, default `3`, 1..256
   - `rows`: number, default `3`, 1..256
   - `direction`: "nw" | "n" | "ne" | "w" | "center" | "e" | "sw" | "s" | "se", default `"center"`, not animatable
   - `lattice`: "square" | "brick" | "hexagon" | "triangle", default `"square"`, not animatable, only when `packLarge` is `off`
   - `spacing`: point, default `[1.1,1.1]`, fraction, only when `packLarge` is `off`
   - `packLarge` (**Pack large copies**): "off" | "2x2", default `"off"`, not animatable
   - `largeRatio` (**Big / normal**): number, default `0.16`, 0..0.5, only when `packLarge` is `2x2`
   - `gridSeed` (**Seed**): seed, default `1`, only when `packLarge` is `2x2`
   - `gap`: number, default `12`, 0..500, px, only when `packLarge` is `2x2`
   - `cell`: "drawing" | "fixed", default `"drawing"`, not animatable
   - `cellSize` (**Cell size**): point, default `[100,100]`, px, only when `cell` is `fixed`
   - `cellFit` (**Fit in cell**): "contain" | "cover" | "stretch" | "none", default `"contain"`, not animatable, only when `cell` is `fixed`
   - `fill`: number, default `1`, 0..1
   - `fillDirection` (**Fill direction**): number, default `0`, 0..1
   - `fillAngle` (**Fill angle**): angle, default `90`
   - `fillSeed` (**Fill seed**): seed, default `1`
   - `radius`: number, default `1`, 0..5, fraction
   - `rings`: number, default `1`, 1..64
   - `ringSpacing` (**Ring spacing**): number, default `1.1`, 0..5, fraction
   - `ringAdd` (**Per ring**): number, default `0`, -64..64
   - `align`: boolean, default `true`
   - `startAngle` (**Start**): angle, default `0`
   - `spiralAngle` (**Angle**): angle, default `137.508`
   - `spiralStep` (**Step**): number, default `0.6`, 0..10, fraction
   - `spiralGrowth` (**Growth**): "even" | "linear", default `"even"`, not animatable
   - `offset`: point, default `[1.1,0]`, fraction
   - `lineDirection` (**Direction**): "both" | "forward", default `"both"`, not animatable
   - `scaleStep` (**Scale step**): number, default `1`, 0..2
   - `rotateStep` (**Rotate step**): angle, default `0`
   - `even` (**Even gaps**): boolean, default `false`, not animatable
   - `target` (**Object**): node, default `""`
   - `place`: "contour" | "vertices" | "inside", default `"contour"`, not animatable
   - `seed`: seed, default `1`
   - `perPiece` (**Per piece**): boolean, default `false`, not animatable, only when `place` is `inside`
   - `anchor`: "center" | "edge", default `"center"`, not animatable, only when `place` is `inside` and `perPiece` is `true`
   - `orient`: "upright" | "random" | "side", default `"upright"`, not animatable, only when `place` is `inside` and `anchor` is `center`
   - `fit`: boolean, default `false`, not animatable, only when `place` is `inside`
   - `margin`: number, default `12`, 0..400, px, only when `place` is `inside`
   - `share`: number, default `1`, 0..1, only when `place` is `inside` and `perPiece` is `true`
   - `jitter` (**Position jitter**): point, default `[0,0]`, fraction
   - `scaleMin` (**Scale min**): number, default `1`, 0.05..4
   - `scaleMax` (**Scale max**): number, default `1`, 0.05..4
   - `rotateJitter` (**Rotation jitter**): angle, default `0`
   - `pivot`: point, default `[0.5,0.5]`, fraction
   - `variationSeed` (**Variation seed**): seed, default `1`
17. **`particles`** (Particles, menu Repeat): Seeded particle generator that uses the complete source object as its particle: geometry, colours and relative proportions are preserved. Burst or continuous stream, lifetime and fade, emitter area (a circle may have a Hole: a ring), direction (fixed, or with Aim › Outward measured from the line out of the emitter's centre: 0 flies straight out, 90 goes around it), spread, velocity and spin. Free motion supports gravity, drag, constant wind drift, smooth seeded turbulence and spiral motion. Lifetimes can vary; particles can fade in, fade out and change size over their life, and Stretch by speed lengthens each one along its direction of travel (motion streaks for sparks, rain or fireworks). Explicit birth rate, prewarm and reference size separate emission and motion scale from the source artwork. Burst impulse mode passes velocity and spin to a following Gravity or to the Physics of an enclosing group. Time follows scene.time unless it is set (a number, keys or a formula). Up to 512 live particles, reduced for very complex sources; in Play, svertikGL simulates and draws them on the GPU, up to 500,000, and there a Wind before it is the air that carries them (they take its speed, gusts and eddies, Catch per second): smoke, dust, snow; or a Flow before it, a fluid that goes around other objects. Emitter: Object makes them be born along another object's outline as it is now (a text, a shape; hidden or moving), and Aim › Outward measures Direction from the way out of it there. With Depth (svertikGL) they fly in space, up to that far nearer and further, where they fade out: Spread opens a cone, Rise leans it towards the viewer, Thickness gives the emitter body (a circle becomes a ball), Emitter › Object on a 3D shape is its whole surface, and a 3D camera goes round them, in front of and behind its solids.
   - `time` (**Time (s)**): number, default `scene.time` (ƒx; `1` as fallback), 0..∞
   - `emission`: "burst" | "stream", default `"burst"`, not animatable
   - `count`: number, default `64`, 1..500000
   - `lifetime` (**Lifetime (s)**): number, default `3`, 0.05..30
   - `lifetimeRandom` (**Life variation**): number, default `0`, 0..1
   - `rate` (**Birth rate (0 = auto)**): number, default `0`, 0..500000, /s, only when `emission` is `stream`
   - `prewarm`: boolean, default `false`, not animatable, only when `emission` is `stream`
   - `seed`: seed, default `1`
   - `center` (**Position**): point, default `[0.5,0.5]`, fraction, only when `emitter` is `point` or `line` or `box` or `circle`
   - `emitter` (**Shape**): "point" | "line" | "box" | "circle" | "object", default `"circle"`, not animatable
   - `from` (**Object**): node, default `""`, only when `emitter` is `object`
   - `within` (**From**): "outline" | "inside", default `"outline"`, not animatable, only when `emitter` is `object`
   - `falloff`: number, default `0`, 0..2000, px, only when `within` is `inside`
   - `toward` (**Densest towards**): angle, default `-90`, only when `within` is `inside`
   - `area`: point, default `[0.15,0.15]`, fraction, only when `emitter` is `line` or `box` or `circle`
   - `hole`: number, default `0`, 0..1, only when `emitter` is `circle`
   - `referenceSize` (**Reference size (0 = source)**): number, default `0`, 0..∞, px
   - `motion`: "free" | "impulse", default `"free"`, not animatable, only when `emission` is `burst`
   - `aim`: "fixed" | "outward", default `"fixed"`, not animatable, only when `emitter` is `line` or `box` or `circle` or `object`
   - `direction`: angle, default `-90`
   - `spread` (**Spread (°)**): number, default `90`, 0..360
   - `speed`: number, default `0.8`, 0..5, fraction
   - `speedRandom` (**Speed variation**): number, default `0.5`, 0..1
   - `spin`: angle, default `180`
   - `gravity`: number, default `0.6`, 0..5, fraction
   - `wind`: point, default `[0,0]`, fraction
   - `drag`: number, default `0`, 0..20
   - `turbulence`: number, default `0`, 0..2
   - `turbulenceFrequency` (**Turbulence frequency**): number, default `0.5`, 0.05..5, Hz
   - `swirl` (**Swirl (°/s)**): angle, default `0`
   - `alignToMotion` (**Align to motion**): boolean, default `false`, not animatable
   - `stretch` (**Stretch by speed**): number, default `0`, 0..5
   - `depth`: number, default `0`, 0..3000, px
   - `perspective`: number, default `2`, 1.1..20
   - `rise`: angle, default `0`
   - `thickness`: number, default `0`, 0..3000, px
   - `size`: number, default `0.05`, 0.001..1, fraction
   - `sizeRandom` (**Size variation**): number, default `0.6`, 0..1
   - `rotationRandom` (**Rotation variation**): angle, default `360`
   - `fade` (**Fade out**): number, default `0.2`, 0..1
   - `fadeIn` (**Fade in**): number, default `0`, 0..1
   - `sizeEnd` (**End size ×**): number, default `1`, 0..5
   - `keepSource` (**Keep source**): boolean, default `false`, not animatable
18. **`mirror`** (Mirror, menu Repeat): Reflects the drawing on an axis at a fraction of its box. `keep` keeps the original and adds the reflection (symmetry); `transform` replaces it with its reflection. Reference optionally measures another node (even hidden), allowing a fixed axis for generated collections.
   - `reference`: node, default `""`, not animatable
   - `axis`: "horizontal" | "vertical", default `"horizontal"`, not animatable
   - `position` (**Axis at**): number, default `1`, -1..2, fraction
   - `original`: "keep" | "transform", default `"keep"`, not animatable
19. **`mosaic`** (Mosaic, menu Cut): Cuts the drawing into tiles on a grid of columns × rows, with a gutter and a rotated grid: rectangles, triangles, hexagons, or one shape per cell (circle, polygon, star or another object). `cut` clips the drawing with each tile; `whole` places whole tiles where the drawing covers at least half.
   - `columns`: number, default `8`, 1..60
   - `rows`: number, default `8`, 1..60
   - `tile`: "rect" | "triangle" | "hexagon" | "circle" | "polygon" | "star" | "shape", default `"rect"`, not animatable
   - `sides`: number, default `5`, 3..12, only when `tile` is `polygon` or `star`
   - `source` (**Shape**): node, default `""`, only when `tile` is `shape`
   - `fit`: "cut" | "whole", default `"cut"`, not animatable
   - `gutter`: point, default `[4,4]`, px
   - `angle`: angle, default `0`
20. **`voronoi`** (Voronoi, menu Cut): Turns filled artwork into jittered Voronoi cells, clipped to its silhouette. Cell size controls density; Jitter and Seed shape the tessellation. Gap (2 px by default) leaves an even space between neighbouring cells, so they read even on a flat fill; set it to 0 for a closed tessellation. Cells sample and preserve source colour; use Color or Tint after Voronoi to style them. Optional Drift moves the sites smoothly and recomputes all cells together, keeping their shared borders aligned. Cells remain separate elements for effects such as Step, Color and Physics. Large grids coarsen automatically above about 1,000 sites.
   - `spacing` (**Cell size**): number, default `32`, 8..200, px
   - `jitter`: number, default `0.8`, 0..1
   - `gap`: number, default `2`, 0..60, px
   - `seed`: seed, default `1`
   - `drift`: number, default `0`, 0..0.5, fraction
   - `speed`: number, default `0.5`, 0..3
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s
21. **`fractal`** (Fractal, menu Repeat): Repeats the drawing inside itself, smaller each time (an iterated function system): Sierpinski triangle, Sierpinski carpet, a branching tree or a spiral. Capped at 4,096 copies.
   - `preset`: "sierpinski" | "carpet" | "tree" | "spiral", default `"sierpinski"`, not animatable
   - `depth`: number, default `4`, 1..12
   - `ratio` (**Scale**): number, default `0.7`, 0.2..0.95
   - `angle`: angle, default `25`
   - `fit`: boolean, default `true`, not animatable
22. **`halftone`** (Halftone, menu Draw): A halftone screen: the drawing sampled on a rotated grid where each cell becomes a mark (circle, square, diamond, line or ring) sized by the tone. Spacing, angle, min/max size, gamma, invert and jitter control the geometry. Marks retain sampled source colour; use Color or Tint after Halftone to style them.
   - `spacing`: number, default `10`, 1..200, px
   - `angle`: angle, default `45`
   - `min`: number, default `0`, 0..1.5
   - `max`: number, default `0.9`, 0..1.5
   - `gamma`: number, default `1`, 0.1..4
   - `shape`: "circle" | "square" | "diamond" | "line" | "ring", default `"circle"`, not animatable
   - `invert`: boolean, default `false`
   - `jitter`: number, default `0`, 0..1
   - `seed`: seed, default `1`
   - `offset`: point, default `[0,0]`, fraction
   - `merge` (**Merge marks**): boolean, default `false`, not animatable
23. **`dust`** (Dust, menu Repeat): Fills the drawing with dust: grains (circles, squares or irregular specks) that gather at the edge, a generator as Clone is. Density is highest at the edge and falls off over Falloff px, shaped by Curve, down to Interior deep inside. Edge: inside the shape, outside (a halo) or both. Each grain is an element: a Field › Image holding a Keep thins them out by a picture, Each or Color colour them, Noise, Wind or Explosion move them. Size, Size jitter and Edge size set their size; their colour comes from the source fill, or with Paint Color from their own Color. Opacity and Opacity jitter vary them, Distribution is random or even, and Source keeps or replaces the drawing. Seeded. Offset (px) lights it from the other side: the dust gathers in a crescent on the side Offset points to, as a ball shaded in dots. In svertikGL its grains are copies of one grain, one draw for hundreds of thousands.
   - `edge`: "inside" | "outside" | "both", default `"inside"`, not animatable
   - `density`: number, default `2000`, 0..5000
   - `falloff`: number, default `40`, 0.5..2000, px
   - `curve`: number, default `1.5`, 0.1..6
   - `interior`: number, default `0`, 0..1
   - `center`: point, default `[0.5,0.5]`, fraction
   - `offset`: point, default `[0,0]`, px
   - `focus`: number, default `1`, 0..1
   - `focusCurve` (**Focus curve**): number, default `1`, 0.1..6
   - `distribution`: "random" | "even", default `"random"`, not animatable
   - `shape` (**Mark**): "circle" | "square" | "speck", default `"circle"`, not animatable
   - `size`: number, default `1.2`, 0.05..50, px
   - `sizeJitter` (**Size jitter**): number, default `0.5`, 0..1
   - `edgeSize` (**Edge size**): number, default `1`, 0.1..4
   - `paint`: "source" | "color", default `"source"`, not animatable
   - `color`: color, default `"#000000"`, only when `paint` is `color`
   - `blend`: "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten" | "color-dodge" | "color-burn" | "hard-light" | "soft-light" | "difference" | "exclusion" | "hue" | "saturation" | "color" | "luminosity", default `"normal"`, not animatable
   - `opacity`: number, default `1`, 0..1
   - `opacityJitter` (**Opacity jitter**): number, default `0`, 0..1
   - `source`: "keep" | "replace", default `"keep"`, not animatable
   - `seed`: seed, default `1`
24. **`crosshatch`** (Crosshatch, menu Draw): Pen-drawing shading with parallel lines: up to four layers of hatching (at Angle, then +90°, +45° and −45°), each drawn only where the tone is darker than its threshold, so dark areas get denser cross-hatching. Spacing, line width, gamma, invert and offset control the look; Fix lines anchors the screen to the scene as the object moves, rotates or scales; off, the lines follow the object. Lines retain sampled source colour; use Color or Tint after Crosshatch to style them. Merge joins lines into one path per sampled source style and keeps the whole drawing as one physics body (Gravity or Physics), on both Solids and the Floor; off, each line is a separate body. Canvas handles adjust Offset, Angle and Spacing. Add Roughen after it for a hand-drawn line.
   - `spacing`: number, default `6`, 1..100, px
   - `angle`: angle, default `45`
   - `layers`: number, default `3`, 1..4
   - `width` (**Line width**): number, default `1`, 0.1..20, px
   - `gamma`: number, default `1`, 0.1..4
   - `invert`: boolean, default `false`
   - `offset`: point, default `[0,0]`, fraction
   - `fixLines` (**Fix lines**): boolean, default `false`, not animatable
   - `merge` (**Merge lines**): boolean, default `false`, not animatable
25. **`dithering`** (Dithering, menu Draw): Converts sampled tone into a binary grid of vector cells. Bayer uses an ordered 2×2 to 16×16 threshold matrix; Floyd–Steinberg and Atkinson diffuse quantization error for smoother tonal patterns; Noise uses a repeatable seeded random threshold. Cell size, angle, threshold, gamma and invert control the pattern. Cells retain sampled source colour; use Color or Tint after Dithering to style them. Merge combines contiguous cells into larger rectangles and same-colour paths. Large grids increase cell size automatically to keep sampling bounded.
   - `spacing` (**Cell size**): number, default `6`, 1..100, px
   - `angle`: angle, default `0`
   - `algorithm`: "bayer" | "floyd-steinberg" | "atkinson" | "noise", default `"bayer"`, not animatable
   - `matrix` (**Bayer matrix**): "2" | "4" | "8" | "16", default `"4"`, not animatable, only when `algorithm` is `bayer`
   - `threshold`: number, default `0.5`, 0..1
   - `gamma`: number, default `1`, 0.1..4
   - `invert`: boolean, default `false`
   - `seed`: seed, default `1`
   - `offset`: point, default `[0,0]`, fraction
   - `merge` (**Merge cells**): boolean, default `true`, not animatable
26. **`contour`** (Contour, menu Draw): Draws vector isolines through equal tones in the input, like elevation lines on a map. Sample spacing controls detail; Levels sets how many tone bands are outlined. Gamma and Invert reshape the tonal map; line width and Merge control the paths. Lines retain sampled source colour; use Color or Tint after Contour to style them. Large grids adapt their spacing to bound work.
   - `spacing` (**Sample spacing**): number, default `6`, 1..100, px
   - `levels`: number, default `6`, 1..16
   - `width` (**Line width**): number, default `1`, 0.1..20, px
   - `gamma`: number, default `1`, 0.1..4
   - `invert`: boolean, default `false`
   - `merge` (**Merge contours**): boolean, default `true`, not animatable
27. **`slices`** (Slices, menu Glitch): Glitch: horizontal bands of the drawing shifted sideways, each one an element.
   - `count`: number, default `14`, 1..60
   - `chance` (**Shifted**): number, default `0.45`, 0..1
   - `shift`: number, default `0.05`, 0..0.4, fraction
   - `seed`: seed, default `1`
28. **`blocks`** (Blocks, menu Glitch): Glitch: broken video compression. Blocks on a grid of macroblocks (Grid, px; Size: up to that many cells across) fall in a few rows when Clustering is high, as a line of the signal that failed, or anywhere when it is low. Each block moves sideways by up to Shift (on the grid), repeats the block beside it (Repeat: the smear of a lost frame) or comes out empty (Empty). Rate: a new pattern that many times a second (0: one for good); Seed: another one.
   - `count`: number, default `14`, 1..200
   - `grid`: number, default `16`, 2..128, px
   - `size`: number, default `4`, 1..24
   - `cluster` (**Clustering**): number, default `0.6`, 0..1
   - `shift`: number, default `48`, 0..800, px
   - `repeat`: number, default `0.3`, 0..1
   - `empty`: number, default `0.15`, 0..1
   - `rate`: number, default `0`, 0..30, /s
   - `seed`: seed, default `1`
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s
29. **`scanlines`** (Scanlines, menu Glitch): Glitch: thin lines cut out of the drawing, at Angle. Evenly spaced, or crowding about Center (0 to 1 across the drawing) as much as Focus says, thinning out from there along Curve (Power, Sine or Expo). Width variation makes them thicker where they crowd. Roll runs them through the drawing (px a second), passing through the crowd.
   - `count`: number, default `80`, 1..400
   - `width`: number, default `1`, 0.1..12, px
   - `angle`: angle, default `0`
   - `center`: number, default `0.5`, 0..1
   - `focus`: number, default `0`, 0..1
   - `curve`: "power" | "sine" | "expo", default `"power"`, not animatable
   - `widthVariation` (**Width variation**): number, default `0`, 0..1
   - `roll`: number, default `0`, -500..500, px/s
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s
30. **`streaks`** (Streaks, menu Glitch): Glitch: pixel drag. In Count thin rows (Height, varied by Height variation) the drawing is dragged sideways, as a broken frame stretches a column of pixels: from a column inside the row (From › Inside) or from the drawing's edge, Length px towards Direction (right, left or both), in the drawing's own colours, fading (Fade) over Steps bands. What lay under the drag in that row is gone. Rate: a new set of rows that many times a second (0: one for good). Filled shapes only; lines are left as they are.
   - `count`: number, default `8`, 1..80
   - `height`: number, default `4`, 0.5..60, px
   - `heightVariation` (**Height variation**): number, default `0.6`, 0..1
   - `length`: number, default `160`, 0..2000, px
   - `direction`: "right" | "left" | "both", default `"right"`, not animatable
   - `from`: "inside" | "edge", default `"inside"`, not animatable
   - `fade`: number, default `0.7`, 0..1
   - `steps`: number, default `6`, 1..24
   - `rate`: number, default `0`, 0..30, /s
   - `seed`: seed, default `1`
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s
31. **`boolean`** (Boolean, menu Cut): Boolean operations between elements (a group's children, a Clone's copies…): union, subtract (the front ones cut the back one), intersect or exclude. Curves are approximated with straight segments. Union's Bridge (px) also joins elements less than twice that far apart, with joins rounded to that radius, their outer corners kept as they were: a grid of squares fused at the corners.
   - `mode`: "union" | "subtract" | "intersect" | "exclude", default `"union"`, not animatable
   - `bridge`: number, default `0`, 0..200, px, only when `mode` is `union`
32. **`metaball`** (Metaball, menu Deform): The elements melt together through a smooth union of their two nearest distance fields, keeping multiway junctions stable. Reach is the gap (px) at which two elements start to touch: closer, a neck grows between them, wider the closer they are. Negative Grow contracts the result and can separate narrow joins. Quality adds contour detail and is automatically capped to keep field sampling responsive.
   - `reach`: number, default `30`, 0..400, px
   - `grow`: number, default `0`, -100..100, px
   - `quality`: number, default `100`, 30..400, not animatable
33. **`expand`** (Expand, menu Deform): Moves the outline of each filled shape outwards (positive Amount, with round corners) or inwards (negative: thinner, and parts thinner than twice the amount vanish), following its real outline, holes included. Each shape on its own; to grow several into one, Metaball. Quality sets the detail. Put it before a Clone so the copies share one result.
   - `amount`: number, default `12`, -200..200, px
   - `quality`: number, default `100`, 30..300, not animatable
34. **`inline`** (Inline, menu Deform): Keeps only bands along the inside of each filled shape's outline: Width px wide, Lines of them Gap px apart, following its real outline (holes too). A text becomes hollow letters, or letters drawn with several inner lines; wide enough, a band reaches the middle and the shape is whole again, so animating Width fills it from the edge inwards. Nested in a Stagger, Range or Field it is hollow where the weight is full and whole where it is none: letters that fill in one after another.
   - `width`: number, default `4`, 0..200, px
   - `lines`: number, default `1`, 1..12
   - `gap`: number, default `4`, 0..200, px
   - `quality`: number, default `100`, 30..300, not animatable
35. **`pixelate`** (Pixelate, menu Draw): Everything made of little squares, like pixel art: a grid of `size` px where each cell takes the colour of what is on top at its centre (stroke or fill). Runs of the same colour are merged; `gap` and `dot` give an LED-screen look. Vector, sharp at any size.
   - `size`: number, default `8`, 0..200, px
   - `gap`: number, default `0`, 0..50, px
   - `shape`: "square" | "dot", default `"square"`, not animatable
   - `offset`: point, default `[0,0]`, fraction
36. **`objectfill`** (Object Fill, menu Repeat): Object Fill: this drawing (the container) filled with copies of other objects (Objects), each as large as fits where it goes and turned to fit best, until they cover Fill of it. The largest copy goes in the largest free space first, then the next, so they spread evenly. Size variation: how much smaller the copies may get to fill the gaps between the big ones (0: all the same size). Turn: how far each may turn to fit (0: upright). Size: the largest copy across, of the container's shorter side (smaller ones if that can't reach Fill). Pressure: once placed, each copy moves, turns (within Turn) and grows until it touches its neighbours, up to twice Size, so the gaps are as small as the shapes allow (Fill is then the least it covers). Gap: px between copies and from the edge (negative: they overlap by that much). Seed: another arrangement. Each copy is an element with its object's own paint and effects, made again with seeds of its own (a Color › Random in the object gives each copy its colour), in Order: largest first, nearest to Origin, lowest first (filling up) or highest first; a Stagger after it brings them in in that order. Hide container leaves only the copies.
   - `objects`: nodes, default `[]`, not animatable
   - `size`: number, default `0.3`, 0.01..1, not animatable
   - `fill`: number, default `0.6`, 0.05..0.95, not animatable
   - `variation` (**Size variation**): number, default `0.6`, 0..1, not animatable
   - `turn`: number, default `1`, 0..1, not animatable
   - `pressure`: number, default `1`, 0..1, not animatable
   - `gap`: number, default `2`, -100..100, px, not animatable
   - `order`: "size" | "origin" | "bottom" | "top", default `"size"`, not animatable
   - `origin`: point, default `[0.5,1]`, fraction, only when `order` is `origin`
   - `hide` (**Hide container**): boolean, default `true`, not animatable
   - `seed`: seed, default `1`
37. **`layers`** (Layers, menu Cut): Cuts the drawing into a stack of layers, one inside the other: the drawing itself at the bottom, then the part of it at least Step px in, twice that, and so on. Source Distance: outlines parallel to it (a word becomes terraces of itself); Inflate: the drawing blown up as Relief's Inflate membrane and cut at heights Step px apart (smooth hills, one on each lobe: join shapes with Metaball first). Count stops them after so many (0: as many as fit). Source Image: the parts of the drawing where another object (Map) is at least so bright, Count levels from black to white, its brightness first softened by Smoothing px (isolines of a picture): a linear gradient gives straight bands, and a grey shape over it, half transparent, widens them where it is, as the brightness changes slowly there; a Noise after it bends them all alike. Each layer is an element, the bottom one first: an Each with a Transform by element.index stacks them as seen from aside, a Color › Palette by index alternates their colours, and Cast Shadow lays each one's shadow on the ones below: paper cut in layers. Every filled shape is taken together as one outline.
   - `source`: "distance" | "inflate" | "image", default `"distance"`, not animatable
   - `map`: node, default `""`, not animatable, only when `source` is `image`
   - `step`: number, default `12`, 1..200, px, only when `source` is `distance` or `inflate`
   - `count`: number, default `8`, 0..64
   - `smoothing`: number, default `0`, 0..200, px, only when `source` is `image`
38. **`ribs`** (Ribs, menu Cut): Cuts the drawing like a body by parallel planes, Spacing px apart along Angle: each cut a rib standing up, as the ribs of a wing. Its foot is the cut line inside the drawing, its top that line raised by Thickness plus Lift × the body's height there; where that is nothing (Thickness 0 over flat ground) there is no rib, so a rib starts where something rises. Tilt lays each rib forwards or back about its foot (90°: lying flat; past it, over to the other side), Tilt step adds that much more to each rib from the furthest, and Lean slants them sideways along the cut. Source Inflate: the drawing blown up as Relief's Inflate membrane (a hill on every lobe); Distance: a ridge along its middle; Image: another object's brightness (Map, white high, black flat, softened by Smoothing px), so a hidden white letter on black raises it in a sheet of stripes. Seen a little from above, the nearer ribs hide the ones behind; each rib is an element, the furthest first, so Color › Palette, Cast Shadow (shadows between them) and a Noise after it (waving them) act on every rib.
   - `source`: "inflate" | "distance" | "image", default `"inflate"`, not animatable
   - `map`: node, default `""`, not animatable, only when `source` is `image`
   - `smoothing`: number, default `0`, 0..200, px, only when `source` is `image`
   - `spacing`: number, default `14`, 2..200, px
   - `angle`: angle, default `0`
   - `lift`: number, default `120`, 0..1000, px
   - `thickness`: number, default `2`, 0..100, px
   - `tilt`: number, default `0`, -180..180, °
   - `tiltStep` (**Tilt step**): number, default `0`, -90..90, °
   - `lean`: number, default `0`, -80..80, °
39. **`extrude`** (Extrude, menu 3D): Pushes the drawing back Depth px into a solid and shows it turned in 3D (Rotate X, Rotate Y, Rotate Z about Pivot, with Perspective). Its fill is the front face (and the back one, seen from behind), each stretch of its outline a side, and an open line becomes a wall. Faces turned away are left out and the rest are drawn from the furthest to the nearest, each one an element (Each, Color, Explosion act face by face), lit by the document's light (Document › Lighting; a default one when it is off): Shade is how much the light changes them. One solid per object: two solids that cross don't cut each other.
   - `depth`: number, default `60`, 0..2000, px
   - `rotateX` (**Rotate X**): angle, default `-25`
   - `rotateY` (**Rotate Y**): angle, default `-30`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20, fraction
   - `pivot`: point, default `[0.5,0.5]`, fraction
   - `shade`: number, default `1`, 0..1
40. **`revolve`** (Revolve, menu 3D): Turns the drawing about an axis into a solid, as on a lathe: a half circle beside the axis makes a ball, a circle away from it a ring, a slanted line a cone. Axis: vertical or horizontal; At: where it stands across the drawing's box (0: its left or top edge; beyond it, away from the drawing). Sweep: how far round (less than 360°: an open solid, its ends closed with the profile when it is filled); Close gaps closes an open profile through the axis (its ends drawn in to it): no holes where its ends turn, and the cuts of an open sweep closed too; Segments: how many steps round. Seen turned in 3D (Rotate X, Rotate Y, Rotate Z, Perspective), its faces are drawn from the furthest to the nearest, each one an element, lit by the document's light (Document › Lighting; a default one when it is off): Shade is how much the light changes them.
   - `axis`: "vertical" | "horizontal", default `"vertical"`, not animatable
   - `at`: number, default `0`, -3..3
   - `sweep`: number, default `360`, 1..360, °
   - `close` (**Close gaps**): boolean, default `false`
   - `segments`: number, default `32`, 3..128
   - `rotateX` (**Rotate X**): angle, default `-25`
   - `rotateY` (**Rotate Y**): angle, default `-30`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20, fraction
   - `shade`: number, default `1`, 0..1
41. **`inflate`** (Inflate, menu 3D): Blows the filled drawing up into a solid: two sheets sewn together along its outline (holes too) with air between them, higher where the drawing is wide, seen turned in 3D (Rotate X, Rotate Y, Rotate Z, Perspective). Amount is how much air (100 %: a circle becomes a ball; 0: flat), Back how much of it the sheet behind swells (0 %: flat, a relief), Roundness how it leaves the outline: straight up as a balloon, or sloping as a cushion. Detail is how fine its triangles are, smaller by themselves where the drawing is narrow. Each shape of the drawing (a letter, a piece of a logo) swells on its own, in its paint; lines with no fill are left out. Lit by the document's light (Document › Lighting; a default one when it is off): Shade is how much the light changes it.
   - `amount`: number, default `0.6`, 0..3
   - `back`: number, default `1`, 0..1
   - `roundness`: number, default `1`, 0..1
   - `detail`: number, default `32`, 8..80, not animatable
   - `rotateX` (**Rotate X**): angle, default `-25`
   - `rotateY` (**Rotate Y**): angle, default `-30`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20, fraction
   - `pivot`: point, default `[0.5,0.5]`, fraction
   - `shade`: number, default `1`, 0..1
42. **`polyhedron`** (Polyhedron, menu 3D): Puts a regular solid in place of the drawing: Solid tetrahedron, cube, octahedron, dodecahedron or icosahedron, as large as fits the drawing's box and in its paint, seen turned in 3D (Rotate X, Rotate Y, Rotate Z, Perspective). Its faces are drawn from the furthest to the nearest, the ones turned away left out, each one an element, lit by the document's light (Document › Lighting; a default one when it is off): Shade is how much the light changes them.
   - `solid`: "tetrahedron" | "cube" | "octahedron" | "dodecahedron" | "icosahedron", default `"icosahedron"`, not animatable
   - `rotateX` (**Rotate X**): angle, default `-25`
   - `rotateY` (**Rotate Y**): angle, default `-30`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20, fraction
   - `pivot`: point, default `[0.5,0.5]`, fraction
   - `shade`: number, default `1`, 0..1
43. **`mesh`** (Mesh, menu 3D): The 3D model that an object of shape Model carries (made from a GLB file: drop it on the editor, or svertik model on the command line), with its own colours and pictures, or all in one colour (Colors: one). The object puts this effect in by itself: there is nothing to add by hand.
   - `mesh`: text, default `""`, not animatable
   - `paint` (**Colors**): "model" | "one", default `"model"`, not animatable
   - `rotateX` (**Rotate X**): angle, default `-25`
   - `rotateY` (**Rotate Y**): angle, default `-30`
   - `rotateZ` (**Rotate Z**): angle, default `0`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20, fraction
   - `pivot`: point, default `[0.5,0.5]`, fraction
   - `shade`: number, default `1`, 0..1
44. **`clone3d`** (Clone 3D, menu 3D): Copies of the drawing placed in space and seen with one camera: Grid (Columns × Rows × Layers, Spacing X, Y and Z in sizes of the drawing; Direction, the side its columns and rows grow towards, the drawing staying put; Lattice, how they are laid: Square, Brick, Hexagon or Triangle, tiles with no gaps between them at Spacing 1; Fill keeps a share of the cells, at random or growing from the side Fill angle says), Line (Count, each Offset further), Radial (Count round an Axis, Radius in sizes, Phase turns the ring; Rings one round another, Ring spacing apart, each with Per ring copies more, or a Count that reads this.ring) Sphere (Count spread evenly over a sphere of Radius, Phase turns it) or Spiral (Count round an Axis from Radius out, each Angle further round and Step further out than the one before, Even by the square root of its number or Linear by Step a turn, and Rise further along the axis: a sunflower's disc, a helix with Step 0, a cone or a shell with both), or on another Object, in the drawing's plane: along its outline (Contour), on its Vertices or Inside it, at random or one Per piece, fitted if asked; in Radial, Sphere and Spiral, Align: None, Face (each turned with the ring, or facing out) or Point (each pointing out from the middle with its top, or along itself if it is a line lying flat, its foot at Radius: strands, spikes; Radius 0: rays out of the middle); on an outline, Face turns each with it and Point stands each on it by its foot. The effects it holds change each copy of a flat drawing on its own before it is placed, with formulas of element.* (a Transform with Scale Y 0.3 + element.random: strands of all lengths, each still starting at the middle). After a solid (Extrude, Revolve, Polyhedron, a 3D shape) it copies the solid as it is seen and lit, and the faces of all the copies are drawn together, the furthest first, so they hide one another as they should; a flat drawing is laid as a card in space, seen by its own View (Rotate X, Y, Z, Perspective) and lit by the document's light as it faces (Shade); in svertikGL its copies are one draw while only Color, Opacity, Transform 3D, Gravity, filters or another Clone 3D follow and it is in plain colours, strokes included (no dashes nor gradients). Another Clone 3D after it copies the whole arrangement (a ring of rings). Flat (not in Sphere) keeps every copy in the drawing's own plane, seen straight on in its own colours and spaced by its width and its height, as Clone does, or in a Grid by a fixed Cell in px, into which each drawing is fitted by its own box (Contain, Cover, Stretch or None; solids keep their size), and with Pack large copies some two cells wide and tall, Gap px apart; a Gravity after it piles a flat drawing's copies up in that plane. Each copy is an element. Rotation jitter turns each copy a random amount up to that about an axis of its own (Seed): a grid out of line, which a Gravity after it lets tumble. Position jitter moves each one (in sizes of the drawing), Scale min and max give each a size of its own, its strokes growing with it, and Pivot is the point of the drawing that stays put as it is sized and turned (its foot, for those that point out); in a Line, Scale step and Rotate step make each larger or smaller than the one before and turn it further round the Axis, and Even gaps keeps the same room between them.
   - `mode`: "grid" | "radial" | "sphere" | "line" | "spiral" | "object", default `"grid"`, not animatable
   - `flat`: boolean, default `false`, not animatable, only when `mode` is `grid` or `radial` or `line` or `spiral` or `object`
   - `columns`: number, default `3`, 1..256, only when `mode` is `grid`
   - `rows`: number, default `1`, 1..256, only when `mode` is `grid`
   - `layers`: number, default `3`, 1..40, only when `mode` is `grid` and `flat` is `false`
   - `spacing`: point, default `[1.4,1.4,1.4]`, fraction, only when `mode` is `grid`
   - `direction`: "nw" | "n" | "ne" | "w" | "center" | "e" | "sw" | "s" | "se", default `"center"`, not animatable, only when `mode` is `grid`
   - `lattice`: "square" | "brick" | "hexagon" | "triangle", default `"square"`, not animatable, only when `mode` is `grid`
   - `packLarge` (**Pack large copies**): "off" | "2x2", default `"off"`, not animatable, only when `mode` is `grid` and `flat` is `true`
   - `largeRatio` (**Big / normal**): number, default `0.16`, 0..0.5, only when `mode` is `grid` and `flat` is `true` and `packLarge` is `2x2`
   - `gap`: number, default `12`, 0..500, px, only when `mode` is `grid` and `flat` is `true` and `packLarge` is `2x2`
   - `gridSeed` (**Pack seed**): seed, default `1`, only when `mode` is `grid` and `flat` is `true` and `packLarge` is `2x2`
   - `fill`: number, default `1`, 0..1, only when `mode` is `grid`
   - `fillDirection` (**Fill direction**): number, default `0`, 0..1, only when `mode` is `grid`
   - `fillAngle` (**Fill angle**): angle, default `90`, only when `mode` is `grid`
   - `fillSeed` (**Fill seed**): seed, default `1`, only when `mode` is `grid`
   - `cell`: "drawing" | "fixed", default `"drawing"`, not animatable, only when `mode` is `grid` and `flat` is `true`
   - `cellSize` (**Cell size**): point, default `[100,100]`, px, only when `mode` is `grid` and `flat` is `true` and `cell` is `fixed`
   - `cellFit` (**Fit in cell**): "contain" | "cover" | "stretch" | "none", default `"contain"`, not animatable, only when `mode` is `grid` and `flat` is `true` and `cell` is `fixed`
   - `count`: number, default `8`, 1..4096, only when `mode` is `radial` or `sphere` or `line` or `spiral` or `object`
   - `axis`: "x" | "y" | "z", default `"y"`, not animatable, only when `mode` is `radial` or `spiral` or `line` and `flat` is `false`
   - `radius`: number, default `1.5`, 0..60, fraction, only when `mode` is `radial` or `sphere` or `spiral`
   - `rings`: number, default `1`, 1..64, only when `mode` is `radial`
   - `ringSpacing` (**Ring spacing**): number, default `1.1`, 0..10, fraction, only when `mode` is `radial`
   - `ringAdd` (**Per ring**): number, default `0`, -64..64, only when `mode` is `radial`
   - `phase`: angle, default `0`, only when `mode` is `radial` or `sphere` or `spiral`
   - `spiralAngle` (**Angle**): angle, default `137.508`, only when `mode` is `spiral`
   - `spiralStep` (**Step**): number, default `0.3`, 0..10, fraction, only when `mode` is `spiral`
   - `spiralGrowth` (**Growth**): "even" | "linear", default `"even"`, not animatable, only when `mode` is `spiral`
   - `rise`: number, default `0`, -5..5, fraction, only when `mode` is `spiral` and `flat` is `false`
   - `align`: "none" | "face" | "point", default `"face"`, not animatable, only when `mode` is `radial` or `sphere` or `spiral` or `object`
   - `target` (**Object**): node, default `""`, only when `mode` is `object`
   - `place`: "contour" | "vertices" | "inside", default `"contour"`, not animatable, only when `mode` is `object`
   - `placeSeed` (**Place seed**): seed, default `1`, only when `mode` is `object` and `place` is `inside`
   - `perPiece` (**Per piece**): boolean, default `false`, not animatable, only when `mode` is `object` and `place` is `inside`
   - `anchor`: "center" | "edge", default `"center"`, not animatable, only when `mode` is `object` and `place` is `inside` and `perPiece` is `true`
   - `orient`: "upright" | "random" | "side", default `"upright"`, not animatable, only when `mode` is `object` and `place` is `inside` and `anchor` is `center`
   - `fit`: boolean, default `false`, not animatable, only when `mode` is `object` and `place` is `inside`
   - `margin`: number, default `12`, 0..400, px, only when `mode` is `object` and `place` is `inside`
   - `share`: number, default `1`, 0..1, only when `mode` is `object` and `place` is `inside` and `perPiece` is `true`
   - `offsetX` (**Offset X**): number, default `1.2`, -10..10, fraction, only when `mode` is `line`
   - `offsetY` (**Offset Y**): number, default `0`, -10..10, fraction, only when `mode` is `line`
   - `offsetZ` (**Offset Z**): number, default `-1.2`, -10..10, fraction, only when `mode` is `line` and `flat` is `false`
   - `lineDirection` (**Direction**): "forward" | "both", default `"forward"`, not animatable, only when `mode` is `line`
   - `scaleStep` (**Scale step**): number, default `1`, 0..2, only when `mode` is `line`
   - `rotateStep` (**Rotate step**): angle, default `0`, only when `mode` is `line`
   - `even` (**Even gaps**): boolean, default `false`, not animatable, only when `mode` is `line`
   - `jitter` (**Position jitter**): point, default `[0,0,0]`, fraction
   - `scaleMin` (**Scale min**): number, default `1`, 0.05..4
   - `scaleMax` (**Scale max**): number, default `1`, 0.05..4
   - `rotateJitter` (**Rotation jitter**): angle, default `0`
   - `pivot`: point, default `[0.5,0.5]`, fraction
   - `seed`: number, default `1`, 0..9999
   - `rotateX` (**Rotate X**): angle, default `-25`, only when `flat` is `false`
   - `rotateY` (**Rotate Y**): angle, default `-30`, only when `flat` is `false`
   - `rotateZ` (**Rotate Z**): angle, default `0`, only when `flat` is `false`
   - `perspective` (**Focal length**): number, default `3`, 0.3..20, fraction, only when `flat` is `false`
   - `shade`: number, default `1`, 0..1, only when `flat` is `false`

### 7.3 Effectors (`kind: "effector"`): act per element, usually through nested effects

1. **`event`** (Event, menu Effect): Applies the effects nested in it to an element when something happens to it, for Decay seconds. Trigger Impact: a body of the Gravity or Physics before it in the same stack hits something (another body, the floor, a Solid, a wall) at Threshold px/s or more; hits closer than 0.06 s are one. Trigger Appear, Disappear or Color: the element becomes visible, stops being visible or changes its fill colour (its stroke, for a line with no fill), as the effects before it leave it (a dot a tide reaches, a cell a wave lights up); event.strength is 1. The nested effects read event.strength (0–1: the speed over Full), event.age (seconds since) and event.speed, besides element.*: a Color that flashes, a Transform that squashes, a Sound that plays. An element with no event is left as it is. Takes nested effects (`children`): applies them to an element for Decay seconds after its event (an Impact of the Gravity or Physics before it, or its appearing, disappearing or changing colour), evaluating their formulas with `event.*` (strength, age, speed) and `element.*`. A `sound` (Sound) child plays a note per event. Nested effectors are not allowed.
   - `trigger`: "impact" | "appear" | "disappear" | "color", default `"impact"`, not animatable
   - `threshold`: number, default `120`, 0..5000, px/s, only when `trigger` is `impact`
   - `full`: number, default `1200`, 10..10000, px/s, only when `trigger` is `impact`
   - `decay`: number, default `0.5`, 0..10, s
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s
   - `seed` (**Random seed**): seed, default `1`
2. **`step`** (Step, menu Effect): Incremental effector: applies the modifiers nested in it to each element separately, with their numbers multiplied by the element's position. A 10° Twist under Step turns the first copy 10°, the second 20°… Takes nested effects (`children`): applies them to each element with their numbers multiplied by the element position. Nested effectors (Step, Stagger, Range, Field) are not allowed.
   - `strength`: number, default `1`, 0..2
   - `reverse`: boolean, default `false`, not animatable
3. **`each`** (Each, menu Effect): Applies the effects nested in it to every element separately (Clone copies, letters, tiles…), with formulas that read the element: element.index, element.count, element.row and element.column (grid), element.u and element.v (0–1 across the grid), element.distance (0 at the centre of the elements, 1 for the furthest), element.random (a fixed 0–1 number per element; Random seed varies it) element.span (grid cells it covers along each side: 2 for a packed 2×2 copy, 1 otherwise), element.ring (its ring in a radial Clone: 1 the innermost, up to Rings), element.speed, element.pressure and element.time (for a Clone along a stroke drawn with the Pencil: how fast it was drawn there in px/s, the pen's pressure 0–1, and when, in s from its start) and element.x and element.y (the centre of the element in px, in the drawing's own coordinates). For example, Each › Transform with scale = 1 - element.distance. A Shape inside it rebuilds each copy with other values for the shape's own parameters. Where (a formula of the element, e.g. step(0.5, element.random)) leaves out the elements where it gives 0 or less. A copy made of several elements (a group's children, a copy of copies) has them as its elements inside Each, so a nested Boolean cuts within each copy: a hole in some of them. An effect inside it that breaks the copies (Voronoi, Crack, Partition…) leaves the pieces as the elements of what follows: Each › Voronoi and then another Each › Texture works piece by piece, while a Texture in the same Each reads the copy. Takes nested effects (`children`): applies them to each element separately, evaluating their formulas with `element.*` for that element. A `shapevalues` (Shape) child rebuilds each copy of a shape object with other values for its own parameters. Nested effectors are not allowed.
   - `where`: number, default `1`
   - `seed` (**Random seed**): seed, default `1`
4. **`oscillate`** (Oscillate, menu Effect): Periodic modulation of nested effects: sine, triangle, square or saw. Frequency is cycles per second; amplitude and offset control signal strength. Phase and Element phase are degrees. Disable Per element to move the whole object together. Time follows scene.time unless it is set; numeric child parameters move around their neutral values (scale around 1).
   - `wave`: "sine" | "triangle" | "square" | "saw", default `"sine"`, not animatable
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), s
   - `frequency`: number, default `1`, 0..20, Hz
   - `amplitude`: number, default `1`, 0..2
   - `offset`: number, default `0`, -2..2
   - `phase`: angle, default `0`
   - `perElement` (**Per element**): boolean, default `true`, not animatable
   - `elementPhase` (**Element phase**): angle, default `20`, only when `perElement` is `true`
5. **`wiggle`** (Wiggle, menu Effect): Smooth seeded random modulation of nested effects. Frequency controls the rate of change, amplitude its strength, offset its centre. Per element gives each clone or glyph an independent reproducible signal. Time follows scene.time unless it is set; seeking backwards gives the same result.
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), s
   - `frequency`: number, default `1`, 0..20, Hz
   - `amplitude`: number, default `1`, 0..2
   - `offset`: number, default `0`, -2..2
   - `phase`: angle, default `0`
   - `perElement` (**Per element**): boolean, default `true`, not animatable
   - `elementPhase` (**Element phase**): angle, default `20`, only when `perElement` is `true`
   - `seed`: seed, default `1`
6. **`pulse`** (Pulse, menu Effect): Repeated pulses of nested effects, from neutral to full strength and back. Attack and Decay are fractions of one cycle; any remaining time is rest. If their sum exceeds 1 they are fitted to one cycle. Frequency, amplitude, offset and per-element phase work as in Oscillate. Time follows scene.time unless it is set.
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), s
   - `frequency`: number, default `1`, 0..20, Hz
   - `amplitude`: number, default `1`, 0..2
   - `offset`: number, default `0`, -2..2
   - `phase`: angle, default `0`
   - `perElement` (**Per element**): boolean, default `true`, not animatable
   - `elementPhase` (**Element phase**): angle, default `20`, only when `perElement` is `true`
   - `attack` (**Attack / cycle**): number, default `0.1`, 0..1, fraction
   - `decay` (**Decay / cycle**): number, default `0.4`, 0..1, fraction
7. **`shake`** (Shake, menu Effect): A seeded one-shot impact that loses strength and returns exactly to neutral at Duration. Start schedules the hit; Frequency sets its vibration rate and Decay how quickly it settles. Per element adds independent signals and an Element delay. The default Transform child shakes position and rotation; seeking is deterministic.
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), s
   - `start`: number, default `0`, s
   - `duration`: number, default `1`, 0.01..10, s
   - `frequency`: number, default `8`, 0..20, Hz
   - `amplitude`: number, default `1`, 0..2
   - `decay`: number, default `2`, 0.1..8
   - `perElement` (**Per element**): boolean, default `false`, not animatable
   - `elementDelay` (**Element delay**): number, default `0.04`, 0..1, s, only when `perElement` is `true`
   - `seed`: seed, default `1`
8. **`stagger`** (Stagger, menu Effect): Each element makes its own transition, with its curve, a little after the previous one. Progress (0–1) is the whole animation: animate it with two keys. `in` brings elements in, `out` takes them away. Takes nested effects (`children`): each element goes from them to its rest (in) or the other way (out), one after another. Nested effectors are not allowed.
   - `progress`: number, default `1`, 0..1
   - `direction`: "in" | "out", default `"in"`, not animatable
   - `stagger`: number, default `0.5`, 0..1
   - `ease`: "linear" | "ease-in" | "ease-out" | "ease-in-out" | "expo-in" | "expo-out" | "back-in" | "back-out" | "elastic-in" | "elastic-out" | "bounce-in" | "bounce-out", default `"ease-out"`, not animatable
   - `jitter`: number, default `0`, 0..64
   - `order`: "forward" | "reverse" | "center" | "edges" | "random", default `"forward"`, not animatable
   - `unit`: "elements" | "words" | "lines", default `"elements"`, not animatable
   - `seed`: seed, default `1`
9. **`range`** (Range, menu Effect): Selects elements, text words/lines or Clone grid rows/columns for nested effects. Select: All, Even, Odd or CSS-style An+B (one-based). Start/End/Offset limit the selection; Falloff (stored as shape) controls strength, with Square applying a uniform amount. Odd grid rows are 1, 3, 5… and keep their original indices through partial grids. In Wire, only the Range selected in the stack highlights its affected elements, using a stable five-colour palette. Takes nested effects (`children`), weighted per element by its order. Nested effectors are not allowed.
   - `selector` (**Select**): "all" | "even" | "odd" | "nth", default `"all"`, not animatable
   - `nth` (**An+B**): text, default `"2n"`, not animatable, only when `selector` is `nth`
   - `start`: number, default `0`, 0..1
   - `end`: number, default `1`, 0..1
   - `offset`: number, default `0`, -1..1
   - `shape` (**Falloff**): "square" | "ramp up" | "ramp down" | "triangle" | "round" | "smooth", default `"square"`, not animatable
   - `unit`: "elements" | "words" | "lines" | "rows" | "columns", default `"elements"`, not animatable
   - `amount`: number, default `1`, 0..1
   - `random` (**Random order**): boolean, default `false`, not animatable
   - `seed`: seed, default `1`
10. **`field`** (Field, menu Effect): Field selector: the nested effects act more or less on each element depending on where it is relative to a shape (ellipse, plane, box, another object or a noise). Circle and Box take Width and Height; Linear fades over Distance; Object is full inside the outline of another object of the scene, as it is now (moving, hidden, a text), and fades over Distance outside it (with Outline only, full on the outline and fading over Distance to both sides: a band that follows the edge); Image weighs each element as bright as another object is under it (white full, black or nothing none: its fills, strokes, gradients and pictures as drawn now, hidden or moving, a photo too), Curve shaping the brightness and Invert taking the dark parts; Noise is a soft random pattern over the whole drawing (Frequency: how fine; Coverage: how much of it it reaches; Speed: how fast it changes, patches that come and go). Contain decides when an element counts as inside: its centre, all of it (full) or any part of it (partial). Move the field to sweep the drawing; Softness is how much of the edge is a transition and Curve how the weight crosses it. Blend joins its weight with that of the Field before it in the stack (Multiply: only where both reach; Add or Max: where either does; Subtract: a hole in the one before; Min: the weaker of the two), so several Fields make one area; a Field with nothing nested only passes its weight on. Decay (seconds) leaves a wake: an element the field has left loses its weight over that time instead of at once (while the scene plays on; a jump in time starts it again). In an Effector node the field is one place in the scene (fractions of the document) for all its targets. Takes nested effects (`children`), weighted per element by its position. Nested effectors are not allowed.
   - `shape`: "circle" | "linear" | "box" | "object" | "image" | "noise", default `"circle"`, not animatable
   - `target` (**Object**): node, default `""`, only when `shape` is `object` or `image`
   - `edge` (**Outline only**): boolean, default `false`, not animatable, only when `shape` is `object`
   - `center`: point, default `[0.5,0.5]`, fraction, only when `shape` is `circle` or `linear` or `box`
   - `width`: number, default `0.7`, 0.01..4, fraction, only when `shape` is `circle` or `box`
   - `height`: number, default `0.7`, 0.01..4, fraction, only when `shape` is `circle` or `box`
   - `distance`: number, default `0.35`, 0.01..2, fraction, only when `shape` is `linear` or `object`
   - `frequency`: number, default `3`, 0.1..40, only when `shape` is `noise`
   - `coverage`: number, default `0.5`, 0..1, only when `shape` is `noise`
   - `speed`: number, default `0`, 0..10, only when `shape` is `noise`
   - `seed`: seed, default `1`, only when `shape` is `noise`
   - `contain`: "center" | "full" | "partial" | "points", default `"center"`, not animatable
   - `softness`: number, default `0.5`, 0..1, only when `shape` is `circle` or `linear` or `box` or `object` or `noise`
   - `curve`: "smooth" | "linear" | "ease-in" | "ease-out" | "ease-in-out" | "expo-in" | "expo-out" | "bounce-out", default `"smooth"`, not animatable
   - `angle`: angle, default `0`, only when `shape` is `circle` or `linear` or `box`
   - `invert`: boolean, default `false`, not animatable
   - `amount`: number, default `1`, 0..1
   - `decay`: number, default `0`, 0..10, s
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s
   - `blend`: "normal" | "add" | "subtract" | "multiply" | "min" | "max", default `"normal"`, not animatable
   - `unit`: "elements" | "words" | "lines", default `"elements"`, not animatable
11. **`life`** (Life, menu Effect): Life: a cellular automaton on the elements of a grid (Clone copies, Mosaic tiles…). Each element is a cell, alive or dead; every Interval seconds a generation goes by under the Rule (Life is Conway's B3/S23: born with 3 live neighbours, survives with 2 or 3; HighLife, Seeds, Day & Night, Maze, Coral, Life without death, 2×2; Brian's Brain and Star Wars, where a cell that dies goes through dying states first and nothing is born there meanwhile; Rule 30, 90 and 110, in one dimension: each row is the next generation of the one above, rolling up once the grid is full; or Custom: B/S, B/S/C with C states, or W and a number from 0 to 255). The effects nested in it apply to the cells alive; Fade keeps a dead one fading for that many generations. Start Center brings one cell to life in the middle (the classic start of Rule 30); Start Random fills it at Density (Species: how many kinds, Seed reshuffles); Start Targets makes the cells inside each target object start alive (at Density: 100 % fills it solid, less fills it with scattered life that keeps the shape a while), each target a species of its own, and a cell that is born takes the species most of its neighbours have, so two or more shapes compete. Wrap edges joins the borders. It leaves element.alive, element.age (generations alive), element.species and element.state (0 dead, 1 alive, 2… dying) on each element, for an Each after it (a palette by species). Time follows scene.time; the same time always gives the same generation.
   - `rule`: "life" | "highlife" | "seeds" | "day-night" | "maze" | "coral" | "life-without-death" | "2x2" | "brians-brain" | "star-wars" | "rule-30" | "rule-90" | "rule-110" | "custom", default `"life"`, not animatable
   - `custom` (**Rule text**): text, default `"B3/S23"`, only when `rule` is `custom`
   - `interval`: number, default `0.2`, 0.01..10, s
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s
   - `start`: "random" | "center" | "targets", default `"random"`, not animatable
   - `density`: number, default `0.3`, 0..1
   - `species`: number, default `1`, 1..8, not animatable, only when `start` is `random`
   - `seed`: seed, default `1`
   - `targets`: nodes, default `[]`, not animatable, only when `start` is `targets`
   - `wrap` (**Wrap edges**): boolean, default `true`, not animatable
   - `fade`: number, default `0`, 0..50
   - `amount`: number, default `1`, 0..1
12. **`explosion`** (Explosion, menu Motion): Each element (a piece of Damage or Crack, a Mosaic tile, a Clone copy, a letter…) flies away from a centre: it moves out, spins and shrinks a little, each in its own way. `amount` from 0 to 1 plays the explosion. Motion: impulse launches the pieces through a following Gravity or an enclosing Physics group, preserving velocity and spin; offset keeps the direct displacement mode. Motion: inertia throws them at Start (seconds) and they fly on by themselves instead of stopping: Force is how fast they leave, in sizes of the drawing a second, Drag brakes them (0: never) and Gravity pulls them down. Aim › Vector: every element flies the way of the vector from Center to Towards (two handles on the canvas, joined by an arrow) instead of away from the centre, and as far as the vector is long times Force; Chaos still opens them out.
   - `motion`: "offset" | "inertia" | "impulse", default `"offset"`, not animatable
   - `amount`: number, default `0.5`, 0..1, only when `motion` is `offset` or `impulse`
   - `start`: number, default `0`, 0..60, s, only when `motion` is `inertia`
   - `force`: number, default `0.5`, 0..10, fraction
   - `spin`: angle, default `90`
   - `shrink`: number, default `0.3`, 0..1
   - `chaos`: number, default `0.5`, 0..1
   - `center`: point, default `[0.5,0.5]`, fraction
   - `aim`: "outward" | "vector", default `"outward"`, not animatable
   - `to` (**Towards**): point, default `[0.9,0.3]`, fraction, only when `aim` is `vector`
   - `drag`: number, default `0.3`, 0..20, only when `motion` is `inertia`
   - `gravity`: number, default `0`, -5..5, fraction, only when `motion` is `inertia`
   - `time` (**Time (s)**): number, default `scene.time` (ƒx; `0` as fallback), 0..∞, only when `motion` is `inertia`
   - `seed`: seed, default `1`
13. **`gravity`** (Gravity, menu Motion): Drops each element of the drawing onto a floor: the document's bottom edge by default (inside a composition, that composition's document), or Floor Object, at Floor position in fractions of the object's box; Floor rotation is measured from the scene horizon. It runs in Physics' live world, stepping forward from the previous frame, so what it drops may change while it falls (Noise, Partition Drift, an animated shape): the bodies follow instead of the fall being replayed. Elements are rigid bodies, or elastic with Soft Body; they inherit velocity and spin from Explosion, Particles or Rigid Body, and Pin, Wind and Network links work as in Physics. Body collisions makes them push each other; Solids are fixed obstacles from other objects; Friction and Bounce apply to every contact. With Document → Walls the document's edges hold them too. Rest after holds the world still once it has been calm (hardly anything still moving, pieces thrown by a burst included) and unpushed for that long, then slows it to a stop over a second more. Inside a group with Physics it does not simulate on its own: it adds its pull and floor to that Physics, for the bodies it is on. On a solid (a 3D shape, Extrude, Revolve, Polyhedron) or a Clone 3D's copies it falls in 3D: each copy is a rigid body (a box, a ball or its own convex hull) that tumbles in depth onto a floor seen at the document's bottom edge; with Document → Walls, in a room half as deep as it is wide whose floor stays within the document. The copies of a flat drawing fall there too, as sheets of card (with Solids, a Floor rotation, a Bake or an Event after it, or inside a group with Physics, in the plane). With Towards, svertikGL pulls a solid's copies, or a Clone's flat ones, to that object from every side instead of down: there is no floor, they pile up on it and go after it when it moves (to solids, another solid is its real surface, a ring wrapped all round its tube, and any other drawing a ball; to flat copies, it is its outline); Gravity says how hard. There too, 3D solids among the Solids are in the way of what falls in space, by their real surface. Where the CPU works out the fall (SVG, letters, loose objects) they fall down as ever.
   - `time` (**Time (s)**): number, default `scene.time` (ƒx; `1` as fallback), 0..3600
   - `gravity`: number, default `1`, 0..100, fraction
   - `towards`: node, default `""`
   - `floorAt` (**Floor**): "document" | "object", default `"document"`, not animatable
   - `floor` (**Floor position**): point, default `[0.5,1.5]`, fraction, only when `floorAt` is `object`
   - `rotation` (**Floor rotation**): angle, default `0`
   - `collisions` (**Body collisions**): boolean, default `false`, not animatable
   - `solids`: nodes, default `[]`, not animatable
   - `friction`: number, default `0.7`, 0..1
   - `bounce`: number, default `0.15`, 0..1
   - `settle` (**Rest after**): number, default `0`, 0..120, s, not animatable
14. **`physics`** (Physics, menu Motion): A 2D dynamics simulation for the children of a group: each element is a rigid body, or elastic when it carries Soft Body. Collisions between bodies are optional; Solids are fixed obstacles from other objects (holes are kept, so a hollow shape can contain bodies). Acceleration is a constant force for all; Air drag slows moving bodies down; Friction and Bounce apply to every contact. Each child's start (velocity, spin, immovable, attraction) comes from Rigid Body, and a Gravity on a child adds its own pull and floor. A live world: it steps forward from the previous frame, so a body that appears (a Mouse Instance click in the group, a child that starts to exist, an Explosion's pieces) joins the running simulation at that moment, and seeking back restores a snapshot; editing the scene restarts it. In Play, the pointer can act on the body under it: Click push pushes it away from the click, Double-click burst breaks it into pieces that fly out from its centre, and Drag & throw grabs it with a spring and throws it on release; Hover push (a radius in px) lets the pointer sweep the bodies it passes near without clicking, carrying them along and aside (rigid bodies; turn Body collisions off for thousands of pieces). The document's edges can be walls for every Physics (Document → Walls). Network links follow the bodies they join. Up to 3600 seconds. Rest after (seconds, 0 = off) holds the world still once it has been calm (hardly anything still moving, pieces thrown by a burst included) and unpushed for that long (a click, a drag, a sweep or a new body wakes it): a pile that never quite stops shaking slows down over a second more, comes to rest and costs nothing per frame.
   - `time` (**Time (s)**): number, default `scene.time` (ƒx; `0` as fallback), 0..3600
   - `acceleration`: point, default `[0,0]`, px
   - `damping` (**Air drag**): number, default `0`, 0..20, 1/s
   - `collisions` (**Body collisions**): boolean, default `true`
   - `solids`: nodes, default `[]`, not animatable
   - `friction`: number, default `0`, 0..1
   - `bounce`: number, default `1`, 0..1
   - `poke` (**Click push**): number, default `0`, 0..5000, px/s
   - `burst` (**Double-click burst**): number, default `0`, 0..16, not animatable
   - `drag` (**Drag & throw**): boolean, default `false`, not animatable
   - `push` (**Hover push**): number, default `0`, 0..600, px
   - `settle` (**Rest after**): number, default `0`, 0..120, s, not animatable
   - `burstSpeed` (**Burst speed**): number, default `250`, 0..3000, px/s
15. **`randomseed`** (Random Seed, menu Effect): Gives each copy a seed of its own for the effects after it: put it after a Clone (or a Clone 3D) and before a Noise, Roughen, Crack or Chisel, and every copy is bent, roughened, broken or cut in its own way. Letters, tiles and pieces too. Variants is how many different ones there are, dealt evenly among the copies: up to that many copies, no two are alike; each variant is worked out once, so thousands of copies are cheap. After it, the effects with a seed that rework a drawing (and, on 3D solids, all those that bend them) work on each copy by itself, not on the whole arrangement. Seed changes them all.
   - `variants`: number, default `8`, 1..64
   - `seed`: seed, default `1`
16. **`rigidpieces`** (Rigid Pieces, menu Effect): Marks each current element as a rigid piece. Amount blends normal pointwise deformation with whole-piece motion: 0 bends normally, 1 preserves the piece shape. Nested Transform and Transform 3D wait until a downstream deformer actually moves the piece. Transform 3D also moves each piece along camera Z, projecting that depth into scale. Nest Color, Tint, Opacity, Paint, Gradient or Feather to style pieces individually; Pivot sets the shared rotation anchor. Takes nested deformers and per-piece style effects (`color`, `tint`, `opacity`, `paint`, `gradient`, `feather`). Transform and Rotate 3D are deferred until a downstream deformer moves the piece. Nested effectors are not allowed.
   - `amount`: number, default `1`, 0..1
   - `pivot`: "center" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw", default `"center"`, not animatable

### 7.4 Style (`kind: "style"`): colour and paint, not geometry

1. **`texture`** (Texture, menu GL): A procedural pattern inside the fill, worked out per pixel on the GPU (svertikGL), in the colours of its list: Checker, Noise, Voronoi, Stripes, Rings, Contours (bands that follow the outline inwards, Size px apart, from the distance to it or the Inflate membrane's hills, up to a flat top after Levels; Offset moves the higher bands more, the outline still: seen from aside; for real stacked layers, Layers), Dots, Smoke, Marble, Wood, Strata (fine lines that follow the curves of a smooth relief, as in agate or layered rock: Lines is how many, Detail how much fine thread runs between them and Stretch how drawn out the curves are, along the pattern's Rotation; Size is how large each curve is), Caustics, Glitter, Bubbles, or Custom, a formula of your own (pixel.x, pixel.y, pixel.r, pixel.a in cells, pixel.t the Evolution, pixel.d how far inside the outline: 0 on it, 1 at the deepest point; noise2(x, y, z?) is smooth noise over a plane) that gives each pixel a value through the colours: bands of pixel.d follow the drawing's shape, as contour lines, and under a Relief the value is the height. Warp bends any of them with noise. Local keeps it on each shape (each Clone copy its own); World makes it one pattern across the document that the shapes are windows on. Animate Evolution with scene.time to make it move. Per copy, on the copies of a Clone or an Echo before it: each one that much further into the Evolution than the one before, so the pattern changes from copy to copy (copies that shrink one behind another: a tunnel whose colours run inwards). SVG, Lottie and the command line draw the fill colour instead. Blend: normal puts it in place of what the fill had (a picture or a texture before it is gone); another mode lays it over that, blending with it (a gradient multiplied over a photo). Opacity, under it: how much of it is laid, what was there showing through. Through, on a 3D solid, works the pattern out in space, as if the solid were made of it, and its surface shows a cut through it: no pinch at a ball's poles nor seams, each side of a cube goes on from the next (planks with their rings at the end, a block of marble). It takes the solid as it is at that place of the stack: after a Chisel the cuts bare the veins, before a Twist the veins are wrung with it (not for Contours). Per copy gives each copy of a Clone 3D its own vein.
   - `pattern`: "checker" | "noise" | "voronoi" | "stripes" | "rings" | "contours" | "dots" | "smoke" | "marble" | "wood" | "strata" | "caustics" | "glitter" | "bubbles" | "custom", default `"voronoi"`, not animatable
   - `mapping`: "local" | "world", default `"local"`, not animatable
   - `through`: boolean, default `false`, not animatable, only on a 3D solid
   - `colors`: palette, default `["#111114","#ff5a36","#f3ece0","#09fdd1"]`, not animatable
   - `size`: number, default `40`, 1..600, px
   - `rotation`: angle, default `0`
   - `offset`: point, default `[0,0]`, px
   - `formula`: text, default `"0.5 + 0.5 * sin(pixel.x * 6 + noise2(pixel.x, pixel.y, pixel.t) * 3)"`, only when `pattern` is `custom`
   - `source`: "distance" | "inflate", default `"distance"`, not animatable, only when `pattern` is `contours`
   - `levels`: number, default `0`, 0..64, only when `pattern` is `contours`
   - `lines`: number, default `24`, 1..200, only when `pattern` is `strata`
   - `detail`: number, default `0.5`, 0..1, only when `pattern` is `strata`
   - `stretch`: number, default `0.65`, 0..1, only when `pattern` is `strata`
   - `contrast`: number, default `1`, 0..4, only when `pattern` is `noise` or `smoke` or `marble` or `wood` or `strata` or `bubbles` or `custom`
   - `amount`: number, default `0.5`, 0..1, only when `pattern` is `stripes` or `rings` or `contours` or `dots` or `caustics` or `glitter`
   - `jitter`: number, default `1`, 0..1, only when `pattern` is `voronoi` or `caustics` or `bubbles`
   - `edge`: number, default `2`, 0..100, px, only when `pattern` is `voronoi`
   - `evolution`: number, default `0`
   - `copyStep` (**Per copy**): number, default `0`
   - `seed`: number, default `1`, 0..9999
   - `warp`: number, default `0`, 0..4
   - `warpScale` (**Warp size**): number, default `0.5`, 0.02..8
   - `blend`: "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten" | "color-dodge" | "color-burn" | "hard-light" | "soft-light" | "difference" | "exclusion" | "hue" | "saturation" | "color" | "luminosity", default `"normal"`, not animatable
   - `opacity`: number, default `1`, 0..1
2. **`relief`** (Relief, menu GL): Depth and light over what a Texture or Image Fill before it paints, worked out per pixel on the GPU (svertikGL): Voronoi cells bulge, Noise becomes hills, Checker squares are bevelled, and a picture’s brightness is its height. Height › Object takes the height from another object’s brightness instead (Map: white stands out, black and nothing lie low), over any fill, a plain colour too: a picture, a text, a Texture or a gradient, hidden or moving, with its own filters (a Blur rounds its edges). Mapping Local lays it on the drawing, where its Image Fill’s picture is or covering its box; World leaves it where it is in the document. Inflate blows the drawing itself up from its outline like a soap film, smooth with no ridges, over those or over a plain fill: a circle becomes a sphere, a letter puffs up (up to 300 %, taller); Occlusion darkens it towards the outline, as where rounded things touch; Dome bulges the whole drawing, all its pieces, as one sphere over its box (a disc cut into Voronoi cells: pillows on a ball). Light angle and Elevation say where the light comes from (it stays put in the document, so a copy that turns shows it moving over its relief); Lights RGB puts three in its place, red from Light angle and green and blue a third of a turn further each: grey where the surface is flat and a hue for each way a slope faces (holographic folds; turn Light angle to run through them, Ambient at 0 for the strongest). Ambient, Specular and Roughness shape the shading and the shine. Finish: Reflection mirrors a studio around it (Sky above, Ground below, a bright horizon, turned by Env rotation; Horizon from a sharp line at 0 to soft at 100 %), Dispersion splits the mirrored studio by colour so a sharp horizon shows a rainbow along it, as in glass, Metalness makes it metal (the reflection takes its colour and its diffuse light goes), Iridescence adds a thin-film shimmer whose colours follow the slope (Thickness). Spots hangs that many round lights in the studio, in the light's colour. Mirrors cuts the surface into flat square tiles as a disco ball's: Tile px across (0: smooth), Gap px apart, each reflecting one point of the studio and leaning its own way by Tilt; a deformer after it (Twist, Wave, Spherize…) bends the tiles with the drawing, and turning Env rotation makes them sparkle. Parallax shifts the pattern or picture by its height, as if seen from View angle: animate the angle and the relief seems to have real depth. The shape stays flat for every other effect. SVG, Lottie and the command line leave it out. On a 3D solid (a 3D shape, Extrude, Revolve, Inflate, Polyhedron, or a Clone 3D of one) only Depth counts: the height of the Texture, Image Fill or Marble before it leans the solid’s own light at each pixel, for pores, cracks and grain with no more triangles; the light is the document’s, and Material says how it shines.
   - `height`: "own" | "object", default `"own"`, not animatable, not on a 3D solid
   - `source` (**Map**): node, default `""`, not animatable, not on a 3D solid, only when `height` is `object`
   - `mapping`: "local" | "world", default `"local"`, not animatable, not on a 3D solid, only when `height` is `object`
   - `depth`: number, default `12`, 0..200, px
   - `inflate`: number, default `0`, 0..3, not on a 3D solid
   - `occlusion`: number, default `0`, 0..1, not on a 3D solid
   - `dome`: number, default `0`, 0..1, not on a 3D solid
   - `angle` (**Light angle**): angle, default `225`, not on a 3D solid
   - `elevation`: number, default `40`, 1..90, °, not on a 3D solid
   - `lights`: "one" | "rgb", default `"one"`, not animatable, not on a 3D solid
   - `light` (**Light color**): color, default `"#ffffff"`, not on a 3D solid
   - `ambient`: number, default `0.35`, 0..1, not on a 3D solid
   - `specular`: number, default `0.4`, 0..1, not on a 3D solid
   - `roughness`: number, default `0.5`, 0..1, not on a 3D solid
   - `reflection`: number, default `0`, 0..1, not on a 3D solid
   - `metalness`: number, default `0`, 0..1, not on a 3D solid
   - `sky`: color, default `"#dfe8f5"`, not on a 3D solid
   - `ground`: color, default `"#4a4642"`, not on a 3D solid
   - `envRotation` (**Env rotation**): angle, default `0`, not on a 3D solid
   - `horizon`: number, default `1`, 0..1, not on a 3D solid
   - `dispersion`: number, default `0`, 0..1, not on a 3D solid
   - `spots`: number, default `0`, 0..200, not on a 3D solid
   - `iridescence`: number, default `0`, 0..1, not on a 3D solid
   - `thickness`: number, default `1`, 0.1..4, not on a 3D solid
   - `tile`: number, default `0`, 0..200, px, not on a 3D solid
   - `gap`: number, default `1.5`, 0..40, px, not on a 3D solid
   - `tilt`: number, default `0.15`, 0..1, not on a 3D solid
   - `parallax`: number, default `0`, 0..100, px, not on a 3D solid
   - `view` (**View angle**): angle, default `270`, not on a 3D solid
3. **`material`** (Material, menu 3D): What a solid is made of (a 3D shape, Extrude, Revolve, Inflate, Polyhedron, or Clone 3D of one), worked out per pixel on the GPU (svertikGL), in the document's light and over its own colour, a Texture, an Image Fill or a Marble. Glass lets what is behind it through, bent as a lens bends it: Refraction how much (1 not at all, 1.5 glass, 2.4 diamond), Thickness how far that carries it, Tint how much of the solid's colour it takes, Dispersion a rainbow where it bends most, and Picture how much an Image Fill before it covers the glass (100 %: a label stuck on it, 0: stained glass). Roughness frosts it, and spreads the shine. With Glass at 0 it is opaque: Metalness makes it metal (the reflection takes its colour), Iridescence a pearl or a soap film whose colours follow the slope (Film), Specular the light's shine. Studio: what it mirrors, a Sky and a Ground that meet at a Horizon (0: a sharp line), turned by Env rotation, with Spots round lights in it; Reflection how much. Glass shows everything painted before it and what shares its 3D space, another glass behind it too, but not its own back. On a flat drawing it does nothing (Relief is for those). SVG and other exports keep the plain solid.
   - `glass`: number, default `1`, 0..1
   - `refraction`: number, default `1.5`, 1..2.5
   - `body` (**Thickness**): number, default `60`, 0..600, px
   - `tint`: number, default `0.2`, 0..1
   - `print` (**Picture**): number, default `1`, 0..1
   - `dispersion`: number, default `0.3`, 0..1
   - `roughness`: number, default `0.1`, 0..1
   - `specular`: number, default `0.8`, 0..1
   - `metalness`: number, default `0`, 0..1
   - `iridescence`: number, default `0`, 0..1
   - `film`: number, default `1`, 0.1..4
   - `reflection`: number, default `1`, 0..1
   - `sky`: color, default `"#dfe8f5"`
   - `ground`: color, default `"#20242c"`
   - `horizon`: number, default `0.4`, 0..1
   - `envRotation` (**Env rotation**): angle, default `0`
   - `spots`: number, default `0`, 0..200
4. **`sound`** (Sound, menu Effect): Inside an Event, plays a note each time it fires, with Tone.js: a Material (struck: Wood, Marimba, Metal, Bell, Glass; played: Pluck, Bass, Pad; noises: Paper, Click; drums: Drum, Kick, Snare, Hihat) shaped by its Character: Length stretches or shortens it, Brightness makes it duller or brighter, Echo repeats it and Reverb puts it in a room. Harder events play louder, larger elements lower (Size pitch), Pitch moves it up or down in semitones, and the note sits left or right where it happened (Pan). It plays in the editor while playing and in Play, with a mute button (browsers only allow sound after a click on the page), and goes into the MP4 export as its sound track.
   - `preset` (**Material**): "wood" | "marimba" | "metal" | "bell" | "glass" | "pluck" | "bass" | "pad" | "paper" | "click" | "drum" | "kick" | "snare" | "hihat", default `"wood"`, not animatable
   - `patch`: text, default `""`, not animatable, JSON only, not shown in the editor
   - `volume`: number, default `0.8`, 0..1
   - `pitch`: number, default `0`, -36..36, st
   - `sizePitch` (**Size pitch**): number, default `0.5`, 0..1
   - `pan`: number, default `0.6`, 0..1
   - `length`: number, default `1`, 0.25..4, ×
   - `brightness`: number, default `0`, -1..1
   - `echo`: number, default `0`, 0..1
   - `reverb`: number, default `0`, 0..1
5. **`castshadow`** (Cast Shadow, menu Style): Each element (Clone copy, letter, Layers' layer, piece) casts its own soft shadow, drawn just behind it: over the elements before it and under itself. In a stack each layer shades the ones below, and where several are close the shadows add up and the crevices darken. Offset moves the shadow (px), Softness is how far it fades past the outline (px), in Color at Opacity. Made of vectors (the outline, then outlines further out, fainter and fainter, as Feather › Contour), so it exports as it looks; unlike the Shadow filter, which shades the whole drawing at once. Stretch (0: off) is light grazing past things that stand up: the shadow is the element stretched away from its base towards Offset, up to Stretch × its height at each point, fading as it goes, so tall parts cast long shadows and low parts short ones (raised Ribs darken the ones behind, flat ones hardly); then Softness is not used.
   - `offset`: point, default `[0,8]`, px
   - `softness`: number, default `10`, 0..100, px
   - `color`: color, default `"#000000"`
   - `opacity`: number, default `0.5`, 0..1
   - `stretch`: number, default `0`, 0..5
6. **`color`** (Color, menu Style): Assign or vary colour per element: `solid` assigns the selected colour to fill, stroke or both; `shift` rotates the hue and adjusts saturation and lightness; `gradient` spreads a gradient across the elements; `random` varies them at random (a grey, black or white takes any hue, the more vivid the more Variation); `palette` picks one exact colour from an editable list for each element, including each Clone copy. Copies emitted by one Mouse Instance input event share a palette choice. `field` colours each element by how near it is to other objects (`points`): each gives its own colour, full at its centre and none at `radius`; between several, an element takes their colours by nearness, and out of reach it keeps its own. `image` gives each element the colour another object (`source`: a picture, a drawing, a text, a gradient, hidden or moving) has under its centre, as drawn now; where it draws nothing, the element keeps its own. On a 3D solid each copy of a Clone 3D, each piece of a Crack or, on a solid alone, each face is an element, and the solid stays whole.
   - `mode`: "solid" | "shift" | "gradient" | "random" | "palette" | "field" | "image", default `"shift"`, not animatable
   - `palette` (**Colors**): palette, default `["#ff6b5e","#ffc857","#09fdd1","#4d8dff","#b894f6"]`, not animatable, only when `mode` is `palette`
   - `paletteMode` (**Choose**): "random" | "index", default `"random"`, not animatable, only when `mode` is `palette`
   - `index`: number, default `0`, only when `mode` is `palette` and `paletteMode` is `index`
   - `color`: color, default `"#D2502F"`, only when `mode` is `solid`
   - `hue`: angle, default `30`, only when `mode` is `shift`
   - `saturation`: number, default `0`, -1..1, only when `mode` is `shift`
   - `lightness`: number, default `0`, -1..1, only when `mode` is `shift`
   - `points`: nodes, default `[]`, not animatable, only when `mode` is `field`
   - `radius`: number, default `300`, 1..4000, px, only when `mode` is `field`
   - `source` (**Object**): node, default `""`, only when `mode` is `image`
   - `from`: color, default `"#09fdd1"`
   - `to`: color, default `"#ff6b5e"`
   - `variation`: number, default `0.3`, 0..1
   - `seed`: seed, default `1`
   - `target`: "fill" | "stroke" | "both", default `"fill"`, not animatable
7. **`tint`** (Tint, menu Style): Pushes the colour towards a target colour. Inside Step the amount grows copy by copy (white lightens, black darkens).
   - `color`: color, default `"#ffffff"`
   - `amount`: number, default `0.3`, 0..1
   - `target`: "fill" | "stroke" | "both", default `"fill"`, not animatable
8. **`paint`** (Paint, menu Style): Fill and stroke: lays a colour over the fill (amount 1 replaces it) and adds or changes the stroke: width, opacity, joins, caps, dashes and paint order.
   - `fill`: boolean, default `true`, not animatable
   - `fillColor` (**Color**): color, default `"#09fdd1"`
   - `fillAmount` (**Amount**): number, default `1`, 0..1
   - `fillOpacity` (**Opacity**): number, default `1`, 0..1
   - `fillEmpty` (**Fill empty**): boolean, default `false`, not animatable
   - `stroke`: boolean, default `false`, not animatable
   - `strokeColor` (**Color**): color, default `"#000000"`
   - `strokeWidth` (**Width**): number, default `1`, 0..200, px
   - `strokeOpacity` (**Opacity**): number, default `1`, 0..1
   - `strokeJoin` (**Join**): "keep" | "miter" | "round" | "bevel", default `"keep"`, not animatable
   - `strokeCap` (**Cap**): "keep" | "butt" | "round" | "square", default `"keep"`, not animatable
   - `dash`: number, default `0`, 0..400, px, only when `stroke` is `true`
   - `gap`: number, default `0`, 0..400, px, only when `stroke` is `true`
   - `dashOffset` (**Dash offset**): number, default `0`, -10000..10000, px, only when `stroke` is `true`
   - `behind` (**Behind fill**): boolean, default `false`, not animatable, only when `stroke` is `true`
9. **`gradient`** (Gradient, menu Style): A gradient on the fill or the stroke: linear (with an angle) or radial (centre, radius and focus), with an optional middle colour (`via`) that has its own opacity, for a band denser or fainter than both ends. It spans the whole drawing (a text's whole word, a Clone's whole set) and goes along with it; inside an Each, every letter or copy gets it whole. Points: colours placed anywhere on the drawing (Points, each with its colour beside it; drag them on the canvas), blended smoothly between them, each its own colour at its place; Sharpness from soft blends (0) to almost cells (100 %). Up to 16. svertikGL paints them; SVG draws a radial gradient through them, an approximation. Blend: normal puts it in place of what the fill had (a picture or a texture before it is gone); another mode lays it over that, blending with it (a gradient multiplied over a photo). Opacity, under it: how much of it is laid, what was there showing through.
   - `kind`: "linear" | "radial" | "points", default `"linear"`, not animatable
   - `from`: color, default `"#09fdd1"`, only when `kind` is `linear` or `radial`
   - `to`: color, default `"#5c3cff"`, only when `kind` is `linear` or `radial`
   - `fromOpacity` (**From opacity**): number, default `1`, 0..1, only when `kind` is `linear` or `radial`
   - `toOpacity` (**To opacity**): number, default `1`, 0..1, only when `kind` is `linear` or `radial`
   - `via`: boolean, default `false`, not animatable, only when `kind` is `linear` or `radial`
   - `viaColor` (**Via color**): color, default `"#ffffff"`, only when `via` is `true` and `kind` is `linear` or `radial`
   - `viaOpacity` (**Via opacity**): number, default `1`, 0..1, only when `via` is `true` and `kind` is `linear` or `radial`
   - `midpoint`: number, default `0.5`, 0.05..0.95, only when `kind` is `linear` or `radial`
   - `points`: points, default `[[0.15,0.2],[0.85,0.3],[0.3,0.85],[0.8,0.8]]`, fraction, only when `kind` is `points`
   - `colors`: palette, default `["#09fdd1","#5c3cff","#ff4fa3","#ffd23f"]`, only when `kind` is `points`
   - `sharpness`: number, default `0.2`, 0..1, only when `kind` is `points`
   - `angle`: angle, default `90`, only when `kind` is `linear`
   - `center`: point, default `[0.5,0.5]`, fraction, only when `kind` is `radial`
   - `radius`: number, default `0.5`, 0.05..2, fraction, only when `kind` is `radial`
   - `focus`: point, default `[0.5,0.5]`, fraction, only when `kind` is `radial`
   - `focalRadius` (**Focal radius**): number, default `0`, 0..2, fraction, only when `kind` is `radial`
   - `spread`: "pad" | "reflect" | "repeat", default `"pad"`, not animatable, only when `kind` is `linear` or `radial`
   - `transform`: text, default `""`, only when `kind` is `linear` or `radial`
   - `apply` (**Apply to**): "fill" | "stroke", default `"fill"`, not animatable
   - `blend`: "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten" | "color-dodge" | "color-burn" | "hard-light" | "soft-light" | "difference" | "exclusion" | "hue" | "saturation" | "color" | "luminosity", default `"normal"`, not animatable
   - `opacity`: number, default `1`, 0..1
10. **`imagefill`** (Image Fill, menu Style): Fills each shape from a raster image object in the scene. Hide source is on by default: the image stays available as a fill but is not drawn or treated as a separate physics body. Turn it off to show the source object. Cover preserves proportions and crops, Contain preserves proportions and leaves the fill colour behind, and Stretch fills the whole shape. Local (default) keeps the picture on the drawing: Crack shards and Voronoi cells share one frame from the original bounds and carry their part as they move (with Gravity too), and each Clone copy shows the whole picture fitted to its drawing. World lays it over the document, and the shapes are windows on it. Rotation turns it; Repeat tiles it (Mirror turns every other tile over) on the GPU, while SVG draws one picture. Blend: normal puts it in place of what the fill had (a picture or a texture before it is gone); another mode lays it over that, blending with it (a gradient multiplied over a photo). Opacity, under it: how much of it is laid, what was there showing through. On a solid (a 3D shape, Extrude, Revolve, Inflate, Polyhedron) Local wraps it round the surface and turns with it: once round a ball or a ring, whole on each side of a cube, over the whole front of a text; a Material after it makes it a label on glass or a photo in chrome.
   - `source`: node, default `""`, not animatable
   - `hideSource` (**Hide source**): boolean, default `true`, not animatable
   - `fit`: "cover" | "contain" | "stretch", default `"cover"`, not animatable
   - `scale`: number, default `1`, 0.1..5
   - `position`: point, default `[0.5,0.5]`, fraction
   - `rotation`: angle, default `0`
   - `mapping`: "local" | "world", default `"local"`, not animatable
   - `repeat`: "none" | "repeat" | "mirror", default `"none"`, not animatable
   - `blend`: "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten" | "color-dodge" | "color-burn" | "hard-light" | "soft-light" | "difference" | "exclusion" | "hue" | "saturation" | "color" | "luminosity", default `"normal"`, not animatable
   - `opacity`: number, default `1`, 0..1
11. **`feather`** (Feather, menu Style): Softens a solid fill outwards from its edge, keeping it solid inside, with vectors (no raster filter). Contour: the fade follows the real outline of each separate piece (every blob of a Metaball), as Bands outlines further and further out, more and more transparent. Radial: one native radial gradient from the centre of the whole drawing (a text's whole word, a Clone's whole set); inside an Each, each element gets its own, much lighter for hundreds of round copies (dots, particles).
   - `mode`: "contour" | "radial", default `"contour"`, not animatable
   - `softness`: number, default `0.2`, 0..0.6, fraction
   - `bands`: number, default `12`, 3..32, not animatable, only when `mode` is `contour`
12. **`mask`** (Mask, menu Style): Native SVG mask: the object only shows where another object lets it (`source`). `shape`: inside the mask's shape (`invert`: outside). `luminance`: the mask's colours decide (white shows, black hides; a gradient gives soft fades). Whole elements discards copies crossing the boundary instead of clipping them (shape mode). The mask can be hidden and still works.
   - `source` (**Mask**): node, default `""`
   - `mode`: "shape" | "luminance", default `"shape"`, not animatable
   - `whole` (**Whole elements**): boolean, default `false`, not animatable, only when `mode` is `shape`
   - `invert`: boolean, default `false`, not animatable, only when `mode` is `shape`
13. **`opacity`** (Opacity, menu Style): Makes the drawing transparent. With Range or Field, letters or pieces that appear or fade away.
   - `opacity`: number, default `0.5`, 0..1
14. **`brightness`** (Brightness, menu Filters): Lighter or darker picture: every channel multiplied (negative darkens). An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `amount`: number, default `0.2`, -1..1
15. **`contrast`** (Contrast, menu Filters): More or less difference between light and dark, about mid grey. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `amount`: number, default `0.2`, -1..1
16. **`levels`** (Levels, menu Filters): Stretches the tones: Black point becomes black and White point white, the rest spread between them. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `black` (**Black point**): number, default `0.1`, 0..0.95
   - `white` (**White point**): number, default `0.9`, 0.05..1
17. **`shadows`** (Shadows, menu Filters): Lifts the dark tones (negative sinks them), leaving black, white and the mid tones almost as they are. Applied before the colour adjustments. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `amount`: number, default `0.4`, -1..1
18. **`highlights`** (Highlights, menu Filters): Brings the light tones down (positive brightens them), leaving the shadows. Applied before the colour adjustments. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `amount`: number, default `-0.4`, -1..1
19. **`gamma`** (Gamma, menu Filters): Bends the tones: above 1 lighter mid tones, below 1 darker; black and white stay. Applied before the colour adjustments. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `gamma`: number, default `1.4`, 0.2..5
20. **`fade`** (Fade, menu Filters): Lifts the blacks towards grey: a matte, faded print. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `amount`: number, default `0.5`, 0..1
21. **`saturation`** (Saturation, menu Filters): More or less colour: −100 % is grey, positive makes colours more vivid. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `amount`: number, default `-1`, -1..1
22. **`vibrance`** (Vibrance, menu Filters): Saturates the dull colours more than the vivid ones, so skin doesn't overdo it. Applied after the colour adjustments; SVG draws it as a plain saturation. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `amount`: number, default `0.5`, -1..1
23. **`hue`** (Hue, menu Filters): Turns every colour around the colour wheel by Angle. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `angle`: angle, default `90`
24. **`temperature`** (Temperature, menu Filters): Warmer (more red, less blue) or cooler. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `amount`: number, default `0.4`, -1..1
25. **`tintbalance`** (Tint balance, menu Filters): Magenta (positive) or green: Temperature's partner in a white balance. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `amount`: number, default `0.4`, -1..1
26. **`sepia`** (Sepia, menu Filters): Brownish old-photo tones, by Amount. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `amount`: number, default `1`, 0..1
27. **`colorize`** (Colorize, menu Filters): The picture in one Color, each pixel as light as it was; Amount is how much of the way. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `amount`: number, default `1`, 0..1
   - `color`: color, default `"#e0a060"`
28. **`invert`** (Invert, menu Filters): A negative of the picture, by Amount (50 % is flat grey). An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `amount`: number, default `1`, 0..1
29. **`posterize`** (Posterize, menu Filters): Few tones: each channel cut into Levels steps. Applied after the colour adjustments; a second one replaces the first. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `levels`: number, default `4`, 2..16
30. **`threshold`** (Threshold, menu Filters): Black and white only: white where the pixel is lighter than Level. Applied last; a second one replaces the first. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.
   - `level`: number, default `0.5`, 0..1

### 7.5 SVG filters (`kind: "filter"`): applied by the browser after the whole stack

1. **`rgbsplit`** (RGB Split, menu Glitch): Glitch: a filter that splits the picture into its red, green and blue channels: red shifted Distance one way along Angle, blue the other, green in place, added back (on a Light background, the CMY plates multiplied). Jitter jumps further at some moments (Chance of them, Rate a second) with no formula; with Band (px), rows of that height jump on their own instead, a picture torn in rows. On the GPU and in SVG.
   - `distance`: number, default `4`, 0..100, px
   - `angle`: angle, default `0`
   - `jitter`: number, default `0`, 0..200, px
   - `chance`: number, default `0.3`, 0..1
   - `rate`: number, default `8`, 0..30, /s
   - `band`: number, default `0`, 0..400, px
   - `background`: "dark" | "light", default `"dark"`, not animatable
   - `seed`: seed, default `1`
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s
2. **`shadow`** (Shadow, menu Filters): Drop shadow: a blurred, shifted copy behind the drawing, in one colour.
   - `offset`: point, default `[6,8]`, px
   - `blur`: number, default `6`, 0..100, px
   - `color`: color, default `"#000000"`
   - `opacity`: number, default `0.5`, 0..1
3. **`innershadow`** (Inner Shadow, menu Filters): Inner shadow: a blurred, shifted shadow cast inwards from the edges, only inside the drawing. It follows the contour, so necks and dents shade too. Stack several for coloured rims lit from different sides.
   - `offset`: point, default `[4,6]`, px
   - `blur`: number, default `10`, 0..200, px
   - `color`: color, default `"#000000"`
   - `opacity`: number, default `0.6`, 0..1
4. **`blur`** (Blur, menu Filters): Blur in both directions or only one (motion blur: horizontal, vertical, or Angle, a line at any angle that turns with the object), on the whole drawing or only in an area. With an area the blur itself grows with it, from sharp to Amount (no double image between them). Area › Points: as many points as wanted, each with its own blur in px (Amount then hidden), moved and sized with its handles on the canvas; between them it blends by distance. The other filters with an Area take Points too.
   - `amount`: number, default `4`, 0..400, px, only when `area` is `all` or `radial` or `band`
   - `direction`: "both" | "horizontal" | "vertical" | "angle", default `"both"`, not animatable
   - `along` (**Angle**): angle, default `0`, only when `direction` is `angle`
   - `area`: "all" | "radial" | "band" | "points", default `"all"`, not animatable
   - `center`: point, default `[0.5,0.5]`, fraction, only when `area` is `radial` or `band`
   - `radius`: number, default `0.3`, 0..2, fraction, only when `area` is `radial` or `band`
   - `falloff`: number, default `0.5`, 0..1, only when `area` is `radial` or `band`
   - `angle`: angle, default `0`, only when `area` is `band`
   - `points`: points, default `[[0.5,0.2,0],[0.5,0.8,24]]`, fraction, not animatable, only when `area` is `points`
   - `invert`: boolean, default `false`, only when `area` is `radial` or `band`
5. **`glow`** (Glow, menu Filters): A coloured halo around the drawing, behind it. From › Light: what is brighter than Threshold in the drawing gives off light of its own colour instead, over it and Size px around, as neon or a lamp does; at 0 % all of it does. Put it last, over a dark background.
   - `from`: "shape" | "light", default `"shape"`, not animatable
   - `size`: number, default `10`, 0..200, px
   - `color`: color, default `"#09fdd1"`, only when `from` is `shape`
   - `threshold`: number, default `0.5`, 0..1, only when `from` is `light`
   - `strength`: number, default `0.8`, 0..3
6. **`halo`** (Halo, menu Filters): Halo: matter around the drawing, outside its outline, in its own Color. Its strength follows the distance to the outline: Density at the edge, none from Reach on, thinning out along Falloff (1: a straight ramp; more: sooner). Reach variation and Density variation make it uneven along the outline, each by a slow noise of its own, Scale across: reaching up to twice as far here and hardly there, denser and thinner (Seed changes where). Side › Inside puts it within the drawing instead, from the outline inwards and over the fill. Matter, in svertikGL: Turbulence bends its masses and wears it away the further out it is, in structures of several sizes (Detail: how many; Roughness: how strong the small ones), leaving the outline as it is; Evolution moves it (a formula such as scene.time * 0.3: the masses drift and the structures churn) (for pigment, put a Grain inside the Halo: Stipple makes specks, more of them where it is stronger). Streaks, in svertikGL: threads straight out from the outline, most short and a few up to twice the reach, Width across at the outline, and Lean tilts them all one way (a swirl). Offset moves where it is measured from, so it is wider on one side and thinner or gone on the other (a crescent). Several Halos on one object are layers: each measures from the drawing itself, not from the Halo before it (an Inside and an Outside, or two Outside with different settings), and Hide object goes for all of them. Filters placed inside it (Grain, Ink, Blur, Displace…) apply to the halo alone, not to the drawing; deformers placed inside it (Spherize, Twist, Cylinder, Wave, Bend, Ripple, Taper, Shear, Compress, Perspective) warp the halo as a picture, in svertikGL, and Hide object leaves only the halo, with the place of the drawing empty. It ends at a finite distance, unlike Glow, and leaves the drawing itself as it is, so another shape laid over it makes an eclipse. Blend: how the halo is laid on the drawing (Inside) or on the Halos before it where they meet; what is behind the object is the object's own Blend. svertikGL measures the real distance, whatever the shape; as an SVG filter it is an approximation, shorter at thin parts and corners.
   - `side`: "outside" | "inside", default `"outside"`
   - `color`: color, default `"#000000"`
   - `reach`: number, default `30`, 0..1000, px
   - `density`: number, default `0.8`, 0..1
   - `falloff`: number, default `2`, 0.2..8
   - `offset`: point, default `[0,0]`, px
   - `variation` (**Reach variation**): number, default `0`, 0..1
   - `densityVariation` (**Density variation**): number, default `0`, 0..1
   - `scale`: number, default `120`, 4..1000, px
   - `seed`: seed, default `1`
   - `turbulence`: number, default `0`, 0..1
   - `detail`: number, default `3`, 1..5
   - `roughness`: number, default `0.5`, 0..1
   - `evolution`: number, default `0`
   - `streaks`: number, default `0`, 0..1
   - `streakWidth` (**Width**): number, default `12`, 2..200, px
   - `lean`: number, default `0`, -80..80, °
   - `hide` (**Hide object**): boolean, default `false`, not animatable
   - `blend`: "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten" | "color-dodge" | "color-burn" | "hard-light" | "soft-light" | "difference" | "exclusion" | "hue" | "saturation" | "color" | "luminosity", default `"normal"`, not animatable
7. **`grain`** (Grain, menu Filters): Grain over the drawing. Tone: fine noise that lightens and darkens it (only inside), like film or print, coloured or, with Monochrome, grey. Stipple: dotted dust, each pixel on or off in the drawing’s colour, more often where it is more opaque: solid areas stay solid and the dots appear where it fades, so put Blur (or a Gradient’s opacity) before it for an edge that turns into dust. Amount sets how strong the noise is (Tone) or how far the dots reach (Stipple), Curve how quickly they thin out (more leaves more black between them); Size, the grain or the dots; animate Seed with scene.frame for grain that boils. Dither: by brightness instead of transparency, each pixel's channels fully on or off, as likely as their value: white and black stay solid and greys become dots, denser the darker (Monochrome: black and white; without, dots of pure colours, as print); after Cast Shadow a soft shadow turns into dust, and Amount mixes the dots with the drawing.
   - `mode`: "tone" | "stipple" | "dither", default `"tone"`, not animatable
   - `amount`: number, default `0.35`, 0..1, only when `area` is `all` or `radial` or `band`
   - `size`: number, default `1`, 0.25..10, px
   - `mono` (**Monochrome**): boolean, default `false`, only when `mode` is `tone` or `dither`
   - `curve`: number, default `2`, 0.5..6, only when `mode` is `stipple`
   - `seed`: seed, default `1`
   - `area`: "all" | "radial" | "band" | "points", default `"all"`, not animatable
   - `center`: point, default `[0.5,0.5]`, fraction, only when `area` is `radial` or `band`
   - `radius`: number, default `0.3`, 0..2, fraction, only when `area` is `radial` or `band`
   - `falloff`: number, default `0.5`, 0..1, only when `area` is `radial` or `band`
   - `angle`: angle, default `0`, only when `area` is `band`
   - `points`: points, default `[[0.5,0.2,0],[0.5,0.8,0.6]]`, fraction, not animatable, only when `area` is `points`
   - `invert`: boolean, default `false`, only when `area` is `radial` or `band`
8. **`ink`** (Ink, menu Filters): Ink: the drawing as printed or painted by hand, uneven. Mottle: large patches with more and less ink, Scale across. Dry: fine gaps where the ink did not reach, more where there is less ink (Grain: their size). Edge: the ink gathers along the outline, the inside lighter, as a wash of watercolour dries; with Mottle it gathers more in some stretches than in others. Streaks: bands with less ink and thin scratches along Angle, as a roller or a brush leaves them. Marks: Lift takes the ink away there; Stain lays more of it instead, in Color, mixed with the drawing as Blend says, Amount of it (dark patches, a darker rim, streaks of ink).
   - `mottle`: number, default `0.4`, 0..1
   - `scale`: number, default `120`, 4..1000, px
   - `dry`: number, default `0.2`, 0..1
   - `grain`: number, default `1.5`, 0.5..12, px
   - `edge`: number, default `0.3`, 0..1
   - `width` (**Edge width**): number, default `8`, 0.5..100, px
   - `streaks`: number, default `0`, 0..1
   - `angle`: angle, default `0`
   - `seed`: seed, default `1`
   - `marks`: "lift" | "stain", default `"lift"`, not animatable
   - `color`: color, default `"#1b1f3a"`, only when `marks` is `stain`
   - `tint` (**Amount**): number, default `1`, 0..1, only when `marks` is `stain`
   - `blend`: "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten" | "color-dodge" | "color-burn" | "hard-light" | "soft-light" | "difference" | "exclusion" | "hue" | "saturation" | "color" | "luminosity", default `"normal"`, not animatable, only when `marks` is `stain`
9. **`displace`** (Displace, menu Filters): The edges tremble or ripple with organic noise. Evolution makes the noise change smoothly in its place (heat, water, smoke) and is back at its start at every whole number: animate it from 0 to 1 for a loop. Stripes, Waves and Grid repeat every Scale px across Pattern angle (0° gives vertical stripes). Phase slides the pattern one repeat per 360°. Direction moves the drawing independently by up to half Amount either way. Map › Object: another object is the map instead (it may be hidden, move, be a photo or carry filters of its own, Ink too): the drawing moves Amount × (value − ½) where the map is, the value its brightness there towards Direction (white pushes it that way, black the other, mid grey leaves it), or with Read › Red-green its red for x and its green for y. Where the map draws nothing, nothing moves.
   - `from` (**Map**): "noise" | "object" | "stripes" | "waves" | "grid", default `"noise"`, not animatable
   - `source` (**Object**): node, default `""`, not animatable, only when `from` is `object`
   - `read`: "brightness" | "red-green", default `"brightness"`, not animatable, only when `from` is `object`
   - `direction`: angle, default `0`, only when `from` is `object` or `stripes` or `waves` or `grid`
   - `patternAngle` (**Pattern angle**): angle, default `0`, only when `from` is `stripes` or `waves` or `grid`
   - `phase`: angle, default `0`, only when `from` is `stripes` or `waves` or `grid`
   - `amount`: number, default `12`, 0..200, px, only when `area` is `all` or `radial` or `band`
   - `scale`: number, default `40`, 2..500, px, only when `from` is `noise` or `stripes` or `waves` or `grid`
   - `detail`: number, default `2`, 1..6, only when `from` is `noise`
   - `seed`: seed, default `1`, only when `from` is `noise`
   - `evolution`: number, default `0`, only when `from` is `noise`
   - `area`: "all" | "radial" | "band" | "points", default `"all"`, not animatable
   - `center`: point, default `[0.5,0.5]`, fraction, only when `area` is `radial` or `band`
   - `radius`: number, default `0.3`, 0..2, fraction, only when `area` is `radial` or `band`
   - `falloff`: number, default `0.5`, 0..1, only when `area` is `radial` or `band`
   - `angle`: angle, default `0`, only when `area` is `band`
   - `points`: points, default `[[0.5,0.2,0],[0.5,0.8,24]]`, fraction, not animatable, only when `area` is `points`
   - `invert`: boolean, default `false`, only when `area` is `radial` or `band`
10. **`glass`** (Glass, menu Filters): Fluted (reeded) glass in front of the drawing: ribs Rib width px wide, tilted by Angle, each one a lens. Profile Lens bends little in the middle of a rib and more towards its edges (thin seams, S-shaped edges); Wedge bends the same all across. Refraction is how much (0 clear glass, negative the other way), Shift pushes what is behind along the rib from one edge to the other, Frost blurs along the ribs. It bends what is inside the drawing and keeps its outline; a drawing of lines alone has the lines themselves bent. Animate Offset to slide the glass over a drawing that stays put. On the GPU, Dispersion splits red and blue at each rib; Taper makes the ribs widest at Center and each one that much narrower outwards (Offset then makes them flow out of it); Bulge magnifies what is behind each rib along its length about Center, most in its middle, so each rib's part of the drawing has rounded ends. Layout Rings makes the ribs concentric rings around Center, with a round lens in the middle: Offset makes them flow out of it like ripples and Shift turns what is behind each ring along it. Layout Spokes makes Spokes ribs out of Center, wider outwards, turned by Angle (animate it to spin them); Shift and Bulge act along each spoke. Layout Blocks makes a grid of square lenses Rib width px across, as glass blocks, turned by Angle; Bulge magnifies each about its own middle. SVG leaves those out (Rings, Spokes and Blocks draw straight ribs there).
   - `layout`: "straight" | "rings" | "spokes" | "blocks", default `"straight"`, not animatable
   - `width` (**Rib width**): number, default `40`, 2..400, px, only when `layout` is `straight` or `rings` or `blocks`
   - `spokes`: number, default `24`, 2..360, only when `layout` is `spokes`
   - `angle`: angle, default `0`, only when `layout` is `straight` or `spokes` or `blocks`
   - `profile`: "lens" | "wedge", default `"lens"`, not animatable
   - `refraction`: number, default `1`, -2..2
   - `shift`: number, default `0`, -400..400, px
   - `offset`: number, default `0`, -10000..10000, px, only when `layout` is `straight` or `rings` or `blocks`
   - `dispersion`: number, default `0.15`, 0..1
   - `frost`: number, default `0`, 0..100, px
   - `taper`: number, default `0`, 0..0.9, only when `layout` is `straight` or `rings`
   - `center`: point, default `[0.5,0.5]`, fraction, only when `layout` is `straight` or `rings` or `spokes`
   - `bulge`: number, default `0`, -1..1
11. **`scrape`** (Scrape, menu Filters): Stretches a line of pixels through Center in the direction of Angle. Offset moves the sampling line. Amount extends it in px and pushes the rest of the picture along. Both sides extends it equally in both directions.
   - `center`: point, default `[0.5,0.5]`, fraction
   - `angle`: angle, default `0`
   - `offset`: number, default `0`, -2000..2000, px
   - `amount`: number, default `80`, 0..2000, px
   - `both` (**Both sides**): boolean, default `false`
12. **`edges`** (Edges, menu GL): Edges: only the lines where the picture changes, over nothing: a photo, a Marble, a Texture or a gradient becomes threads of light. Width is how thick they are, Strength how bright a soft change gets and Threshold the changes too small to show. Colors: Difference, the colours of the change itself (dark to teal: teal); Drawing, those of the drawing there; One, a colour of yours. Outline draws the drawing's own outline too; Keep drawing brings the drawing back under the lines. Follow it with a Glow › Light for neon. svertikGL only: SVG, Lottie and the command line show the drawing as it is.
   - `width`: number, default `2`, 0.5..40, px
   - `strength`: number, default `2`, 0..20
   - `threshold`: number, default `0.02`, 0..1
   - `colors`: "difference" | "drawing" | "one", default `"difference"`, not animatable
   - `color`: color, default `"#ffffff"`, only when `colors` is `one`
   - `outline`: boolean, default `true`
   - `keep` (**Keep drawing**): number, default `0`, 0..1
   - `area`: "all" | "radial" | "band" | "points", default `"all"`, not animatable
   - `center`: point, default `[0.5,0.5]`, fraction, only when `area` is `radial` or `band`
   - `radius`: number, default `0.3`, 0..2, fraction, only when `area` is `radial` or `band`
   - `falloff`: number, default `0.5`, 0..1, only when `area` is `radial` or `band`
   - `angle`: angle, default `0`, only when `area` is `band`
   - `points`: points, default `[[0.5,0.2,0],[0.5,0.8,1]]`, fraction, not animatable, only when `area` is `points`
   - `invert`: boolean, default `false`, only when `area` is `radial` or `band`
13. **`neon`** (Neon, menu GL): Neon: turns what is painted before it (a Texture, an Image Fill, a gradient, a Marble, a whole group) into a glass ball of light. Coloring › Palette colours it by its brightness, from the first of Colors where it is darkest to the last where it is lightest; Speed makes the colours pass, whole areas changing from one to the next (0: still), Shift is where they start (200 % is a whole turn) and Repeat goes through them that many times, there and back (a smooth gradient: threads inside threads); Drawing keeps its own colours. Lens bends it as a glass ball as large as the drawing. Lines lights up where it changes, Body is how much is seen between the lines, Rim the light along the outline and Glow the light around. Put it last, over a dark background. svertikGL only: SVG, Lottie and the command line show the drawing as it is.
   - `coloring`: "palette" | "drawing", default `"palette"`, not animatable
   - `colors`: palette, default `["#0a0714","#3323a8","#14c79a","#160d33","#ff2f86","#ff9a3d"]`, not animatable, only when `coloring` is `palette`
   - `shift`: number, default `0`, 0..2, only when `coloring` is `palette`
   - `speed`: number, default `0.15`, -2..2, /s, only when `coloring` is `palette`
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s, only when `coloring` is `palette`
   - `repeat`: number, default `1.5`, 1..20, only when `coloring` is `palette`
   - `body`: number, default `0.5`, 0..1
   - `lens`: number, default `0.8`, 0..1
   - `lines` (**Strength**): number, default `3`, 0..20
   - `width`: number, default `5`, 0.5..40, px
   - `split` (**RGB split**): number, default `3`, 0..40, px
   - `rim` (**Width**): number, default `14`, 0..60, px
   - `rimColor` (**Color**): color, default `"#a9c4ff"`
   - `glow` (**Strength**): number, default `2.5`, 0..6
   - `size`: number, default `70`, 0..200, px
14. **`pixelsorting`** (Pixel Sorting, menu GL): Sorts runs of pixels along Direction by brightness or a channel. Low and High limit the range. Transparent pixels and values outside the range break a run. Samples sets the block length, Pixel step the spacing between samples and Offset the block origin, in render pixels. A flat colour stays flat. Try a photo, gradient or Texture. WebGPU only. SVG keeps the original.
   - `direction`: angle, default `0`
   - `channel`: "brightness" | "red" | "green" | "blue" | "alpha", default `"brightness"`, not animatable
   - `low`: number, default `0`, 0..1
   - `high`: number, default `1`, 0..1
   - `length` (**Samples**): number, default `16`, 2..32
   - `stride` (**Pixel step**): number, default `1`, 1..16
   - `offset`: number, default `0`, -2000..2000
   - `reverse`: boolean, default `false`
   - `area`: "all" | "radial" | "band" | "points", default `"all"`, not animatable
   - `center`: point, default `[0.5,0.5]`, fraction, only when `area` is `radial` or `band`
   - `radius`: number, default `0.3`, 0..2, fraction, only when `area` is `radial` or `band`
   - `falloff`: number, default `0.5`, 0..1, only when `area` is `radial` or `band`
   - `angle`: angle, default `0`, only when `area` is `band`
   - `points`: points, default `[[0.5,0.2,0],[0.5,0.8,1]]`, fraction, not animatable, only when `area` is `points`
   - `invert`: boolean, default `false`, only when `area` is `radial` or `band`
15. **`emboss`** (Emboss, menu Filters): Relief: light and shade on the edges, as if the drawing had volume. The light comes from `angle` at `elevation`; `depth` is how wide the edge is, `height` how much it stands out, `shine` the highlight.
   - `depth`: number, default `4`, 0.5..60, px
   - `height`: number, default `3`, 0..20
   - `angle` (**Light**): angle, default `-135`
   - `elevation`: number, default `45`, 5..85, °
   - `strength`: number, default `0.8`, 0..1
   - `shine`: number, default `0.5`, 0..2
   - `shininess`: number, default `20`, 1..128
16. **`reaction`** (Reaction, menu Experimental): A reaction-diffusion pattern (Turing's labyrinths, spots, holes, coral) grown over the drawing: its stripes Spacing apart where the drawing is dark and Dense times that where it is light, so the drawing's brightness is the map and the pattern what is seen (a white text on black: a word written in finer stripes). Speed is how many steps a frame; Draw, its outlines (Width) or the stripes filled, in Color over Background. Zones: other Objects (they may be hidden and move) where it fills in denser (Density above 0, up to Dense again) or is kept out (below 0, the stripes going round them), with a Softness px edge. It grows from the frame before: play it with Infinite time. svertikGL only; SVG shows the drawing as it is.
   - `pattern`: "labyrinth" | "spots" | "holes" | "coral", default `"labyrinth"`, not animatable
   - `spacing`: number, default `18`, 4..120, px
   - `dense`: number, default `0.45`, 0.2..1
   - `speed`: number, default `12`, 1..40
   - `draw`: "lines" | "fill", default `"lines"`, not animatable
   - `width`: number, default `1.5`, 0.25..12, px
   - `color`: color, default `"#ffffff"`
   - `background`: color, default `"#000000"`
   - `seed`: seed, default `1`
   - `zones` (**Objects**): nodes, default `[]`, not animatable
   - `density`: number, default `0.5`, -1..1
   - `softness`: number, default `8`, 0..200, px
17. **`cloth`** (Cloth, menu GL): The whole drawing (a text, a picture, a group) printed on a sheet of cloth that hangs, folds and waves in depth, simulated and lit on the GPU (svertikGL; SVG keeps the drawing). Hold is where it hangs from: its top edge (a curtain), its left edge (a flag), its two top corners, any Points, or nothing, and it falls. Gather draws the held edge together in Pleats (animate it to open a curtain). A Wind on the same object blows it. Bodies are other objects, hidden or moving, that push it towards the viewer from behind, each as a ball as wide as it is; Press is how far they come through. Stiffness makes its folds wider, Stretch makes it elastic, and it does not pass through itself. Use it with Infinite time.
   - `hold`: "top" | "left" | "corners" | "points" | "none", default `"top"`, not animatable
   - `points`: points, default `[[0.5,0]]`, fraction, not animatable, only when `hold` is `points`
   - `gather`: number, default `0.2`, 0..0.85, only when `hold` is `top` or `left` or `corners`
   - `pleats`: number, default `7`, 1..24, only when `hold` is `top` or `left`
   - `gravity`: number, default `900`, -3000..3000, px/s²
   - `stiffness`: number, default `0.3`, 0..1
   - `stretch`: number, default `0`, 0..1
   - `damping`: number, default `0.8`, 0..10, 1/s
   - `detail`: number, default `56`, 12..96, not animatable
   - `bodies`: nodes, default `[]`, not animatable
   - `press`: number, default `0.4`, 0..1
   - `friction`: number, default `0.3`, 0..1
   - `light`: angle, default `-130`
   - `shade`: number, default `0.7`, 0..1
   - `shine`: number, default `0.2`, 0..1
   - `perspective`: number, default `0.4`, 0..1
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s
18. **`feedback`** (Feedback, menu GL): The picture keeps its history: each frame what was there before is turned (Turn, degrees a second), grown (Zoom, how much larger a second) and moved (Drift, px a second) about Center (a point of the document), and fades (Persistence: seconds to half), with the drawing as it is now over it. Trails, tunnels, a cloud that draws its own path. It covers the whole document and runs on from the frame before, so it shows while playing, forwards or backwards (a jump clears it); changed with time still, it shows its settings on the drawing as it is. svertikGL only: SVG, Lottie and the command line show the drawing as it is.
   - `persistence`: number, default `0.6`, 0.02..5, s
   - `turn`: number, default `30`, -720..720, °/s
   - `zoom`: number, default `0.2`, -0.9..4
   - `drift`: point, default `[0,0]`, px
   - `center`: point, default `[0.5,0.5]`, fraction
   - `time`: number, default `scene.time` (ƒx; `0` as fallback), 0..∞, s
19. **`thicken`** (Thicken, menu Filters): Makes the drawing thicker (or thinner with a negative amount), or adds a coloured outline around it like a sticker (`outline`). Works on whatever is painted: text, strokes, anything.
   - `mode`: "grow" | "outline", default `"grow"`, not animatable
   - `amount`: number, default `3`, -40..40, px
   - `color`: color, default `"#ffffff"`, only when `mode` is `outline`
20. **`tone`** (Tone, menu Filters): Tone: posterize (few levels per channel, like a poster), duotone (shadows in one colour and lights in another) or invert the colours. On the whole drawing or only in an area.
   - `mode`: "posterize" | "duotone" | "invert", default `"posterize"`, not animatable
   - `levels`: number, default `4`, 2..16, only when `mode` is `posterize`
   - `dark` (**Shadows**): color, default `"#1b1464"`, only when `mode` is `duotone`
   - `light` (**Lights**): color, default `"#ff4fa3"`, only when `mode` is `duotone`
   - `area`: "all" | "radial" | "band" | "points", default `"all"`, not animatable
   - `center`: point, default `[0.5,0.5]`, fraction, only when `area` is `radial` or `band`
   - `radius`: number, default `0.3`, 0..2, fraction, only when `area` is `radial` or `band`
   - `falloff`: number, default `0.5`, 0..1, only when `area` is `radial` or `band`
   - `angle`: angle, default `0`, only when `area` is `band`
   - `points`: points, default `[[0.5,0.2,0],[0.5,0.8,1]]`, fraction, not animatable, only when `area` is `points`
   - `invert`: boolean, default `false`, only when `area` is `radial` or `band`

<!-- generated:catalog:end -->

## 8. Animation & Keyframe Tracks

Timeline tracks belong in `scene.animation.tracks`:

```json
{
  "id": "track-1",
  "node": "star-1",
  "on": "modifier",
  "modifier": "twist-1",
  "param": "angle",
  "keys": [
    { "t": 0, "value": 0, "ease": "ease-in-out" },
    { "t": 2, "value": 180, "ease": "ease-in-out" },
    { "t": 4, "value": 0 }
  ],
  "repeat": 0,
  "every": 4
}
```

In the editor, click a keyframe to select it without moving the playhead. Drag empty timeline space to marquee-select keys across tracks; Shift adds keys to the selection. Drag any selected key to move the selection as a block. Drag a selected key at the rightmost time to retime the selection proportionally around its leftmost time, preserving the intervals; a move that would collide with another key on the same track is rejected. Delete removes the selected keys together. Clicking empty track space still scrubs the playhead, and dragging the ruler scrubs continuously. Tracks are grouped by object: each object is a header row in its own colour (a palette of five that repeats), used by its keys, the line between them and its bar from the first key to the last. Click the row to select the object; drag the bar to move all its keys together. A segment's easing curve shows on hover (click it to change the ease); hold segments are dotted, and a faint line after the last key shows the value staying.

- `on: "node"`: Animates `"position"`, `"x"`, `"y"`, `"scale"`, `"rotation"`, `"opacity"`, `"pivot"`.
- `param: "position"`: x and y in one track, with `[x, y]` keys whose path can curve (as After Effects' spatial interpolation). Between two keys the object travels a cubic Bézier; the first key's easing says how far along it is, measured by length, so `"linear"` is constant speed along the curve and back/elastic carry on straight past the ends. Each key may have `"in"` (towards the previous key) and `"out"` (towards the next) tangents, `[dx, dy]` in px from the key's point, in the parent's axes. Absent: automatic and smooth (an inner key's handles lie along the line between its neighbours, a third of the way to each; the ends point at their neighbour, so two keys make a straight line). `[0, 0]` on both: a corner. Separate `"x"`/`"y"` tracks still work, each axis on its own (useful for a bounce on y while x stays linear); when both exist, `position` wins. `"orient": true` on a position track turns the object to face where it is going (After Effects' auto-orient): its rotation plus the path's direction at that time, so rotation 0 points its right side along the path; standing still before the first key or after the last, it keeps the direction it leaves or arrives with. Example: `{ "id": "p", "node": "ball", "on": "node", "param": "position", "keys": [{ "t": 0, "value": [-200, 0], "ease": "linear" }, { "t": 1, "value": [0, -150], "ease": "linear" }, { "t": 2, "value": [200, 0], "in": [-80, -60] }] }`.
- Editor: the ◇ next to Position keys a `position` track. With **svertik → View → Motion path** (on by default) the selected object's trajectory shows on the canvas: a dot per frame (spacing shows speed) and a square per key. Drag a key to move it (⇧ keeps one axis); click it to move the playhead there. On a `position` track each key shows its handles: drag them to bend the path (they stay opposite; Alt moves one alone); Alt-click a key to make it a corner or put it back to automatic. Under Position, the inspector's **Motion path** row has **Orient** and **Separate X and Y** (one track per axis, each with its own easing; the curves are lost); an object animated with separate x/y shows **Join X and Y** instead, which makes one position track with a key wherever either axis had one, all corners (so the path keeps its straight segments; each key takes the x key's easing, else the y key's). The path is drawn in the parent's space with the parent as it is now.
- `on: "shape"`: Animates primitive parameters (e.g. `radius`, `innerRadius`, `dashOffset`, `strokeWidth`).
- `on: "modifier"`: Animates any animatable modifier parameter (e.g. `angle`, `phase`, `distance`, or `enabled: true/false`).
- Supported Easings: `"linear"`, `"ease-in"`, `"ease-out"`, `"ease-in-out"`, `"expo-in"`, `"expo-out"`, `"back-in"`, `"back-out"`, `"elastic-in"`, `"elastic-out"`, `"bounce-in"`, `"bounce-out"`, `"hold"`. A custom curve is written as in CSS: `"cubic-bezier(x1, y1, x2, y2)"` (x within 0–1, y free, so it can overshoot), e.g. `"cubic-bezier(0.34, 1.56, 0.64, 1)"` for a springy arrival. In the editor, the curve popover of a segment has a box at the top to drag its two handles; it starts from the named curve and becomes Custom.

---

## 9. Realtime Interactions

### Driving the player from the page

`createPlayer` returns, besides `start`, `pause`, `hold`, `resume` and `stop`: `time()` (seconds, as `scene.time`), `duration()`, `seek(seconds)` (goes there and carries on; held, it shows that frame and stays held), `restart()` (the scene as it opened, playing: from zero and without what the visitor did, Mouse copies and clicks included; the button in Play does it), `setVariable(name, value)` (a document variable of `custom`, the ones formulas read as `$name`; false when there is none so named) and `variables()` (the ones that are plain numbers). The web player's `play()` (`apps/player`) wraps them as `play`, `pause`, `paused`, `seek`, `restart`, `time`, `duration`, `set`, `variables` and `stop`, and leaves that object on the `<svg>` as `svg.svertik`. The Play page in an `<iframe>` takes `postMessage({ svertik: 'play' | 'pause' | 'restart' | 'seek' | 'set' | 'state', time?, name?, value? })` and answers `{ svertik: 'state', time, duration, paused, variables }`; it posts `{ svertik: 'ready', … }` to its parent once. Simulations that only step forwards (Physics, Swarm) start again when the time goes back. A Marble on the GPU goes back too: while held, each `seek` is a moment looked for, and the liquid keeps its states in the GPU's memory (some 200 MB at most: every half second of a 10 s scene at Resolution 512, every quarter at 256, which costs a quarter of the work: use it on phones, with `play(scene, target, { pixelRatio: 1.25 })`, the most pixels painted per CSS px, 2 by default), so a page can tie the scene to its scroll: `pause()`, then `seek(seconds)` as it scrolls, in either direction, with no preparation. The same moment always gives the same picture. A high `animation.fps` (120) makes slow scrolls smooth, since a time falls on its scene's frame. `play()` goes on from there and frees those states.

Interactions execute inside browser runtimes (`createPlayer` or editor Play mode):

```json
{
  "id": "int-1",
  "node": "star-1",
  "trigger": "pointer",
  "action": "follow",
  "target": { "node": "star-1", "on": "modifier", "modifier": "spherize-1", "param": "center" },
  "duration": 0.25
}
```

- `trigger`: `"hover"`, `"click"`, `"enter"` (scrolls into view), `"pointer"`.
- `action`: `"tween"` (lerp to target value and return), `"play"` (play timeline segment), `"seed"` (re-roll random seed), `"toggle"` (enable/disable modifier), `"follow"` (follows pointer coordinate with exponential inertia lag).

### Gravity (`gravity`)

Falls each element (glyph, clone, fragment or independent shape) onto an infinite virtual floor, without changing its geometry. Add it from **Effectors → Gravity**. With the effect selected, drag the floor line or its centre to move it; drag its end handle to rotate it (Shift snaps to 15°). The floor guide is editor-only and does not render.

- `time`: elapsed seconds, `0–3600`. Left out, it follows `scene.time` (playback); set a number or keys to drive it yourself.
- `gravity`: downward acceleration in source bounding-box sizes per second squared, default `1`.
- `floor`: floor position as fractions of an upright source reference box, default `[0.5, 1.5]`. The reference follows placement and scale while its axes stay aligned to the scene horizon.
- `rotation`: floor angle in clockwise degrees **from the scene horizon**, default `0` (horizontal). It does not inherit object or parent rotation. Gravity acts downwards in scene axes; the positive normal side of the floor is solid. The canvas guide and its position/rotation handles use the same reference as the simulation.

- `physics`: rigid-body dynamics, enabled by default. Disable for the original translation-only, frictionless mode.
- `friction`: contact friction, `0–1`, default `0.7`. Controls sliding and rolling at the floor.
- `bounce`: restitution, `0–1`, default `0.15`. Small resting impacts are damped to let bodies settle.

**Inside a Physics group.** A Gravity on a node whose ancestor group has Physics does not simulate on its own (two simulations of the same bodies used to fight each other). It becomes a force of that Physics: its pull (`gravity`, straight down the page) and its floor (`floor`, `rotation`) apply to the bodies it was on, rigid or Soft Body, on top of Physics' own Acceleration; other children are unaffected. Physics owns the clock, the contacts and the bodies, so Gravity's `time`, `collisions`, `solids`, `physics`, `friction` and `bounce` are ignored there (use Physics' own). This is how to give only some children of a world a floor or a pull.

All numeric parameters and floor position support animation. Rigid bodies use uniform-area centres of mass and rotational inertia: off-centre contacts generate rotation, so unstable pieces tip onto a supporting face. Shapes sharing a clone tag move as one body, preserving paint order. Curves are sampled for mass/contact dynamics; exact cubic support prevents penetration of the rendered floor. Open paths use approximate mass properties. Crosshatch outputs explicit line bodies: their stroke width contributes to floor support and Solid contacts. With **Merge lines** off each line can rotate and settle independently on either surface. With Merge on, all colour paths stay together as one body and use the convex envelope of the marks for Solid contacts. When Collisions is enabled, the initial crossings in an unmerged screen do not create separation impulses: each initially overlapping pair becomes collidable after it separates. This state is included in deterministic seek/replay checkpoints. Other ordinary open paths still use floor-only dynamics; their stroke thickness is not included.

Physics integrates fixed 120 Hz steps, with a fractional final step. Mass properties are cached per input geometry; quarter-second checkpoints and the last full step are reused, so advancing time does not replay the entire fall. Geometry or physics parameter changes invalidate those states. Seeking backwards and headless rendering are deterministic. The current gravity, floor, friction and bounce values are held constant during that replay: their earlier animated values are not integrated. Collisions between pieces are optional (`collisions: true`). The floor guide remains editor-only.

### Soft Body material (`softbody`)

**Effect → Soft Body**, beside Rigid Body, defines a material. It does not move or deform the drawing by itself and has no Time, Gravity, Floor, Solids, friction or restitution controls. A following **Gravity**, or **Physics on an ancestor group**, owns the clock, forces and contacts. Each effect has one responsibility.

- `mode`: `"auto"` (default) applies elasticity to both open fibres and closed bodies; `"fibers"` or `"bodies"` limits the material to that path type. Other path types keep rigid dynamics.
- `body`: `"outline"` (default) keeps the existing contour-based body behaviour; `"beam"` adds a flexible internal spine and linked cross-sections so a closed, elongated body bends as a whole, then recovers toward its rigid rest shape as impacts settle. Bounce and floor contacts still come from Gravity or Physics. Choose per Soft Body effect; open fibres are unchanged. Beam adds solver constraints and costs more to simulate.
- `stiffness`: 0–1, default `0.8`. The defaults aim at firm rubber: limited deformation on impact and quick recovery. Lower values soften the material.
- `bending`: 0–1, default `0.15`, resistance to bending, especially for fibres.
- `volume`: 0–1, default `0.9`; **Keep area** for closed contours, including holes.
- `damping`: 0–1, default `0.4`. Damps internal deformation relative to the body's translation and rigid spin. It is not air drag and does not slow the fall of the whole body.
- `recovery`: 0–100, default `10`. For **Body model → Beam**, controls the return toward the original rigid shape as internal motion dies down. `0` leaves the beam deformed; `100` restores the full rest shape when it has settled. It does not replace Gravity/Physics Bounce.
- `segments`: 4–64, default `24`; **Resolution**, approximate material samples per contour. Physics uses a coarse material cage based on contour length, retains authored vertices, and adapts subdivision for dense inputs. Rest-pose cubics, paint and gradients remain intact.

### Pin (`pin`)

**Effect → Pin** (menu Motion) holds points of the drawing while the next simulation moves the rest: a following **Gravity** or **Rope** (each stretch between one held point and the next is a rope, on closed paths too; Strength and Anchor don't count there: they are held still), or **Physics on an ancestor group**. Like Soft Body it only adds metadata; without a simulation after it nothing moves, and validation warns when it is after the last one.

One Pin holds several selections at once, all added up:

- `points` (**Points**): a list of fraction points, default `[[0.5, 0]]` (top centre); each holds the particles within `radius` of it, and at least the nearest one. In the editor each point has its own handle on the canvas, and a double click on the canvas adds one there while Pin is selected; the inspector adds, selects and removes them. `[]` for none.
- `radius`: fraction of the drawing's size, default `0.05`, shared by all the points.
- `regions` (**Regions**): node ids; the particles inside their closed contours (hidden or not; paint doesn't matter). The material only has particles on the outline: a Region must cover part of the outline, not only cross the inside.
- `ends` (**Path ends**): `"none"` (default), `"start"`, `"end"` or `"both"` ends of open paths.
- `anchor`: `"scene"` (default, absolute) keeps the points where they were when the simulation started, even if the object itself is animated; `"object"` (relative) makes them follow the `to` object, which can be animated: they move as far as it moves (translation; the target's rotation is not followed), keeping their offset to it.
- `strength`: 0–1, default `1`. `1` holds the points still; less, they hang from their anchor on a spring that softens towards 0 (weighted pin).

The points are chosen when the element starts (the simulation's start, or its birth for a Mouse copy) and travel with it: a Region or Point that moves later doesn't change them. For points with another strength or anchor, add another Pin; a point held by more than one takes the strongest. A shape without Soft Body that carries a Pin is simulated with the particle solver as a rigid body held by those points: one point is a hinge, two or more fix it. Relative pins to a moving object need **Physics** (its live world steps forward from the previous frame); a standalone Gravity holds them like Scene pins.

```json
{ "kind": "shape", "id": "pole", "name": "Pole", "shape": "rectangle", "params": { "width": 8, "height": 220, "fill": true }, "transform": { "x": -76, "y": 60 }, "stack": [] },
{ "kind": "group", "id": "world", "name": "World", "stack": [{ "id": "physics", "type": "physics", "params": { "acceleration": [0, 300] } }], "children": [
  { "kind": "shape", "id": "flag", "name": "Flag", "shape": "rectangle", "params": { "width": 160, "height": 100, "fill": true }, "stack": [
    { "id": "flag-soft", "type": "softbody", "params": { "stiffness": 0.5, "bending": 0.1 } },
    { "id": "flag-pin", "type": "pin", "params": { "points": [], "regions": ["pole"], "anchor": "object", "to": "pole" } }
  ] }
] }
```

For selected copies, use **Clone → Range (Transform + Soft Body) → Gravity**. Putting Range/Soft Body after Gravity assigns a material after the simulation has already run; it cannot affect that earlier motion. Validation warns about this order. In a Physics group, put Soft Body on the child; keep Time, Acceleration, Solids, Friction and Bounce on the group's Physics effect. Gravity's Physics toggle must remain enabled to simulate elastic material.

The internal deformable solver uses fixed 120 Hz steps and cached checkpoints, using the Gravity/Physics Time up to 3600 seconds. In a Physics group it runs in Physics' live world (see Physics), so a soft body born at runtime joins the running simulation instead of replaying it. Forces, material values and targets are held at their current values throughout replay, as with the rigid simulation. It handles the floor, filled static solids and optional body contacts; no self-collision is applied within one material body. Contacts are sampled, rather than exact analytic curve intersections. A particle inside another body leaves by the side its own body is on (the other's edge nearest its body's centre), so a body pushed deep into another or into a thin wall comes back out the way it went in, and one born inside another (a click on a pile) gets out by its side; only open fibres born crossed (a hatching screen) ignore each other until they separate. Keep input topology stable during a simulation: changing cuts or tessellation rebuilds the material cage and replays that input from rest. Use fewer samples for complex imported paths. Run `node scripts/bench-softbody.mjs` for a CPU-only benchmark of nine crosses, four with the material; the sample scene is `scripts/fixtures/softbody-material.json`. Merge on Crosshatch keeps its marks in one elastic structure; off leaves separate fibres. Merely assigning Soft Body does not turn on a simulation or Wire's body diagnostics.

**Performance.** The material plan and its replay checkpoints are cached by the input's content (outlines and material), so sequential playback only advances the few solver steps since the previous frame: per-frame cost stays flat over time. As a reference, 26 soft circles piling up in a Physics group take about 16 ms per frame on average (6 circles: about 3 ms). Seeking to a far, uncached time still simulates up to it.

### Wind (`wind`)

**Motion → Wind** is air blowing through the drawing, for the next simulation: a following **Gravity**, **Physics** on an ancestor group (put Wind on a child, or on the group itself before Physics) a **Rope**, a **Swarm** (which it carries besides where each one flies) or **Particles**. Like Pin it only adds metadata (`shape.wind`, carried with the shape as it is placed); validation warns when it is after the last Gravity/Physics. Several Winds add up.

- `direction` (angle, default `0`: towards the right; y grows downwards, so `90` blows down) and `speed` (px/s, default `300`): the mean air velocity.
- `gust` (0–1, default `0.4`) and `gustRate` (Hz, default `0.4`): the speed rises and drops over time following smooth noise; it never blows backwards.
- `turbulence` (0–1, default `0.3`) and `scale` (**Eddy size**, px, default `200`): the speed and direction vary from place to place in eddies that travel with the mean wind (turbulence is relative to the speed: with speed 0 there is no air).
- `steady` (0–1, default `1`): how much of the mean velocity pushes. At `0` the air only stirs: gusts and eddies keep their strength (they still follow `speed`) and still travel along `direction`, but nothing is carried away, so strands pinned at a centre wriggle without leaning to one side.
- `aim` (`fixed` | `outward`, default `fixed`) and `center` (fractions of the drawing's box, default `[0.5, 0.5]`): with `outward` the air blows out of that point and `direction` is measured from the line out of it at each place: `0` away from it, `90` around it (a whirl), `180` towards it (a drain). Animate `speed` for a blast: what a simulation holds takes that speed, `catch` per second. Its eddies stay in place. On the GPU too (Rope, Particles).
- `catch` (1/s, default `3`): how fast what it carries takes the air's speed. It is a drag towards the air: bodies tend to the wind's speed instead of accelerating for ever (`v = speed · (1 − e^(−catch·t))` for a free body in steady air).
- `seed`: the noise of gusts and eddies.

How each simulator feels it: Soft Body particles on an outline or fibre (and Pinned rigid shapes, simulated as particles) catch the air **across** their contour (15% along it), so a ribbon or a cord waves and a pinned fibre streams out downwind; Rope links do the same. Rigid bodies (Physics, Gravity) are dragged by the air at their centre (no torque from eddies). Gusts follow the simulation's own clock (it starts at 0 with the simulation), so frame-by-frame Play and a direct render of the same time agree. Particles keeps its own analytic `wind` drift and `turbulence`.

```json
{ "id": "breeze", "type": "wind", "params": { "direction": -10, "speed": 500, "gust": 0.6, "gustRate": 0.5, "turbulence": 0.5, "scale": 260, "catch": 4 } }
```

### Flow (`flow`)

A fluid worked out on the GPU (GL menu; SVG and the command line leave it out) that carries the **Particles** or the **Swarm** of the same stack, before or after it. A stream of `speed` px/s comes in along `direction` and goes around the `obstacles` (other objects, by their real outline, hidden or moving), leaving eddies behind them.

- **Where it is**: a square centred on this object's own drawing, `reach` px out on every side. Past it the particles only get the plain stream, with no obstacles: put the object in the middle and give `reach` enough to cover the obstacles (a Particles may still be born elsewhere: its `center` goes past 0–1).
- `catch` (1/s): how closely what it carries follows it; low, it goes by its own speed. `turbulence` makes the stream waver as it comes in, `vorticity` keeps the eddies turning, `resolution` is the grid's cells a side (finer outlines).
- With Particles, it needs the ones the GPU runs: a single shape in a plain colour, without Keep source or Impulse, and no effects after Particles but filters, Wind and Flow. When it can carry nothing, its row (or the Particles') says why.
- The stream leaves the far side of a large obstacle dry. To make rain draw a whole logo, add a second object whose Particles are born on its outline (`emitter: "object"`, `from`, `aim: "outward"`, a short `lifetime` and some `gravity`): splashes.

```json
[
  { "id": "rain", "type": "particles", "params": { "emission": "stream", "prewarm": true, "count": 30000, "rate": 6000, "lifetime": 2.4, "referenceSize": 400, "emitter": "line", "center": [0.5, -249], "area": [3.5, 0], "direction": 90, "spread": 0, "speed": 1.5, "gravity": 0, "spin": 0, "rotationRandom": 0, "alignToMotion": true, "stretch": 4, "size": 0.005, "time": { "$expr": "scene.time", "fallback": 0 } } },
  { "id": "flow", "type": "flow", "params": { "obstacles": ["logo"], "direction": 90, "speed": 600, "catch": 14, "reach": 720, "turbulence": 0.05, "resolution": 512 } }
]
```

### Swarm (`swarm`)

Moves every element (Clone copy, letter, piece) towards its `goals` from frame to frame; without goals, each stays around its own place. `avoid` keeps them out of other objects, `clearance` px from their real outlines (0: just outside).

**Carried by the air.** A **Wind** or a **Flow** (GPU only) in the same stack carries the elements besides, each taking its speed at that effect's Catch. Without goals the Swarm is then what holds them: `speed` is how hard each pulls back to its place, and `arrive` how far it gives before pulling with all of it. Keep `speed` above the air's, or they are carried away; `turn: 1` and `twitch: 0` bring them back straight. The hole `avoid` leaves stays still while the rest waves, which a Noise over the copies can't do (it moves the hole too). A Wind with `steady: 0` only stirs them; a Flow with the same object in `obstacles` streams around it.

```json
[
  { "id": "grid", "type": "clone", "params": { "mode": "grid", "columns": 270, "rows": 270, "spacing": [1.83, 1.83], "jitter": [1, 1] } },
  { "id": "flow", "type": "flow", "params": { "obstacles": ["logo"], "direction": 0, "speed": 60, "turbulence": 0.8, "vorticity": 1.5, "catch": 3, "reach": 80, "resolution": 256 } },
  { "id": "swarm", "type": "swarm", "params": { "speed": 90, "turn": 1, "twitch": 0, "arrive": 90, "avoid": ["logo"], "clearance": 8, "orient": false, "time": { "$expr": "scene.time", "fallback": 0 } } }
]
```

Use both with `animation.infinite: true`; `headStart` begins with the drawing already moving.

### Physics (`physics`)

A general rigid-body simulation for the children of a group. Add **Physics** to the group, then add **Rigid Body** to any child whose initial velocity, spin, mass center, fixed state or attraction field you want to set. Children without a Rigid Body start at rest and can still be pushed by collisions. **Mass center** defaults to Auto, which uses the geometry's center. Choose Custom and drag the Position handle on the canvas while Rigid Body is selected in the stack to move the center; this changes the body's rotation and collision response without changing its outline. Make a child **Immovable** to use it as a fixed collider; other bodies collide with it but cannot move it. Enable **Attractor** to pull other rigid bodies toward the nearest point on that child's solid geometry. Hollow shapes preserve their holes, so an object in a donut opening is attracted toward the ring, not the hole's centre. The inverse-square field has a **Strength** and a **Range** relative to the largest body, fixed or moving; a range of 0 is unlimited. Attraction is reciprocal, with the reaction force scaled by mass; an Immovable attractor absorbs it and stays fixed. **Absorption** reduces bounce and damps linear and angular motion on impact with the attractor, preserving the approach speed and allowing a few rebounds before settling despite perfectly elastic global collisions. Its default 0.5 keeps half the global bounce on impact; at 1, impacts with the attractor are fully inelastic. **Settle** sets the residual speed below which the solver zeros a body's motion after impact; it defaults to 3% of the largest body's scale per second. Set it to 0 to disable the cutoff. Set Absorption to 0 for conservative motion. The whole group shares one simulation and time.

- `time`: simulation time in seconds, `0–3600`. Left out, it follows `scene.time`.
- `acceleration`: constant `[x, y]` acceleration in px/s²; `[0, 0]` gives free, frictionless motion between impacts.
- `damping`: **Air drag**, 1/s, default `0`. Every moving body (and every Soft Body particle) loses this fraction of its speed and spin per second, so a thrown body slides and stops: with `2`, a body at 200 px/s covers about 100 px. Use it for top-down scenes without gravity (a table, a fridge door).
- `collisions`: whether dynamic children collide with each other (on by default). Immovable children and `solids` collide regardless.
- `solids`: optional fixed scene objects that act as colliders, including filled paths with holes.
- `friction`: contact friction, `0–1`, default `0`.
- `bounce`: restitution, `0–1`, default `1` for elastic impacts.
- `poke`: **Click push**, px/s, default `0` (off). In Play, a click on a body of the group pushes it straight away from the click point with this speed (rigid or Soft Body, Mouse copies included), and that click does not also fire the scene's Mouse Instances: click empty space to generate, click a body to push it. Each click is recorded on scene time and replayed at the same simulation step, so seeking back and playing again gives the same; going back before a click forgets it. Headless renders have no clicks.
- `burst`: **Double-click burst**, pieces, default `0` (off; 2–16 on). In Play, a double-click on a body of the group breaks it, once, into about that many pieces (Crack in shatter mode from the body's centre, with straight cracks, simplified outlines and no tiny splinters). Each piece goes on from where the body was, with its angle, speed and spin (Soft Body pieces too, turned as the body is), and leaves the centre at `burstSpeed`. Like Poke, it is recorded on scene time (runtime `scene.bursts`): seeking back before it makes the body whole again. The clicks of a double-click are one gesture: if the first one pushed the body from under the pointer (Click push), the second click and the double-click still belong to that body (within half a second and 40 px), so it bursts and no Mouse Instance fires. On a touch screen two quick taps (within 350 ms and 40 px) are a double-click, since browsers don't fire a dependable `dblclick` for them; a scene with these gestures also sets the SVG's `touch-action` (`manipulation`, or `none` with Drag & throw) so a double tap doesn't zoom the page and a drag doesn't scroll it, and restores it when the player stops.
- `burstSpeed`: px/s, default `250`: how fast the pieces of a burst body fly out from its centre.
- Gestures act on **the body under the pointer**, not on the whole object: one letter of a Text, one Clone copy, one piece of a burst body. Physics marks each body it can act on with its identity (runtime `body`) and the player picks the one whose outline holds the point.
- `drag`: **Drag & throw**, default `false`. In Play, pressing on a body of the group and moving more than 5 px grabs it by that point: a critically damped spring (about 4 Hz, like Matter.js's mouse constraint) pulls the grabbed point towards the pointer, so a rigid body held off its centre swings and a Soft Body stretches where it is held. Letting go removes the spring and the body keeps the speed it was given: a throw. A press that doesn't move stays a click (Click push), and the release of a drag is not a click. The pointer's path is recorded on scene time (runtime `scene.drags`, document coordinates) and replayed at the same simulation steps, so seeking back and playing again throws the same.
- `push`: **Hover push**, px, default `0` (off). In Play, moving the pointer over the stage sweeps the rigid bodies of the group that its path passes within this radius, without clicking: each takes on part of the pointer's velocity and is pushed aside from its path, more the nearer it is, and a body off the path turns a little. Air drag then slows them down. The player keeps the pointer's last second of path on scene time (runtime `scene.sweeps`, document coordinates); a sweep only pushes the world forward from where it is (seeking back forgets it), and leaving the stage ends the stroke. With Body collisions off, each body only answers to the pointer (and to Solids), cheap enough for a couple of thousand pieces: a confetti poster you can brush with the mouse. Soft bodies ignore it.

Rigid Body's `velocity` is the child’s initial `[x, y]` velocity in px/s; `spin` is its initial angular velocity in degrees/s. Filled contours, including interior holes, are used for collisions; open paths and stroke thickness are ignored. The simulation uses deterministic 120 Hz steps and is seekable and exportable. For a circular arena, use a hollow filled shape as an immovable child or select it under `solids`.

**A live world.** Physics keeps one world per effect that steps forward from frame to frame and remembers what happened: bodies born, gone or cut, and a snapshot every quarter second. Playing costs only the steps since the previous frame. When a body appears (a Mouse Instance click, a child that starts to exist, an Explosion), it joins the running simulation at that moment, at rest where it is (with its Rigid Body impulse); the other bodies go on exactly as they were, and nothing before that moment changes or is recomputed. Seeking back restores the nearest snapshot and replays what was recorded; a runtime copy whose birth lies after the new time disappears. Editing the scene (any parameter, shape or object other than runtime copies) starts the world again from 0. `time` goes up to 3600 s, so infinite interactive scenes can keep simulating; bind it to `scene.time`. Rigid bodies and Soft Body materials use the same world. A Gravity on a child adds its own pull and floor to that child's bodies (see Gravity).

**When the pieces change.** If what enters Physics changes over time (a Mosaic on a child whose rows are animated, an Explosion that starts, children that appear), the simulation does not start over with the new pieces. Physics reads its own input in the past (the engine evaluates the scene at earlier times with the stack cut right before Physics, on a quarter-second grid refined to the exact 120 Hz step of each change) and simulates stretch by stretch: at each change, every new piece starts where the earlier body it comes from was (the one of the same object that overlaps it most at rest), with its angle, its spin and the speed of that point of the body. A piece with no origin starts at rest where it is, with its own Rigid Body impulse. The result is the same playing, jumping or exporting; the first jump far into a long simulation costs one evaluation of the scene per sample, and later frames only search the time since the previous one. Changes of shape that keep the same pieces (an animated outline) carry each body over rigidly, with its state, at the frame they are seen. A re-cut that crosses earlier cuts (Mosaic recuts the whole source, not its pieces) gives each new piece the motion of the earlier piece it overlaps most. Effects that read their past declare `history: true` and receive `ctx.history`. Put together, for example: a Physics group with an upward Acceleration (balloons rise), cells with their own Gravity (they sink), all Soft Body, two Mouse Instances in the group (click drops a cell, right-click releases a balloon with a palette colour per click) Click push (click a body to push it) Double-click burst (double-click a body to break it into pieces) and Drag & throw (drag a body and let go). **Fridge Magnets** does it without gravity: letter magnets (Text, one body per glyph) on a door, with Air drag so a thrown letter slides, knocks the others and stops.

### Cloth (`cloth`)

The whole drawing, its picture as it is painted, printed on a sheet of cloth simulated in three dimensions on the GPU and lit by its folds. An effect of svertikGL (GL menu): SVG, Lottie and the CLI keep the drawing. Put it on a text, an image or a group and use `animation.infinite: true`.

- `hold`: `top` (a curtain), `left` (a flag), `corners` (the two top ones), `points` (with `points`, fractions of the box) or `none` (it falls).
- `gather` (0–0.85) with `pleats`: the held edge drawn together, the cloth keeping its width; animate it to open a curtain.
- `gravity` (px/s²), `stiffness` (wider folds), `stretch` (elastic), `damping`, `detail` (cells along the longer side: finer folds cost more).
- `bodies` (ids; they may be hidden and move) push it from behind towards the viewer, each shape as a ball as wide as its box, 24 at most; `press` is how far through they come (0.5: half the ball), `friction` how much they drag it. For the pointer, a hidden ellipse whose `x`/`y` are `smooth(scene.mouse.posX, 0.2)` and `smooth(scene.mouse.posY, 0.2)`.
- `light` (degrees), `shade`, `shine`, `perspective`.

A Wind in the same stack blows it (the first one counts), wherever it is in it; before a Particles it carries the particles too, after it only the cloth. The cloth doesn't pass through itself. The sheet is the box of the drawing, its empty parts included: they weigh too, and only what is painted is seen. Over a Particles, which fly out of their box, it is the whole document. Only the picture moves: effects that read the outline see the drawing as it was, and filters after Cloth (Shadow, Grain) see the cloth. What falls outside the canvas in the drawing as it was isn't printed on it. After a seek it starts again about two and a half seconds earlier.

### Rope (`rope`)

Every **open** path becomes a hanging rope pinned at its first and last point (closed paths are left alone): a Verlet chain whose links keep the length of the drawn path, so a path that already is a catenary stays at rest and a slack one drops and swings. Output is smooth cubics through the chain.

- `time`: seconds; left out, it follows `scene.time`.

A stress test: one Path with 48 slack open contours between two poles, Rope at 120 segments (about 5,800 particles), a Wind before it (gusts and travelling eddies) and the Pointer bound to `scene.mouse` (Pointer in: Scene, Radius `0.055 * scene.mouse.inside`) so it parts the wires as it moves through them.
- `gravity`: fraction of the drawing size per s², default `1`. Wind comes from a **Wind** effect before Rope (see Wind), which drags each link towards the air's speed across the rope.
- `damping` (1/s), `stiffness` (constraint iterations, higher = less stretch; default 14), `segments` (chain links per path, 4–120; default 24). The cost grows with paths × segments × stiffness: 16 segments and stiffness 8 look the same on smooth threads and cost about a third.
- `pointer` and `radius` (fraction of the size, `0` = off): a round obstacle that pushes the ropes out of its way. `space: "box"` (default) reads `pointer` as fractions of the rope's box; `space: "scene"` reads it in px of the rope's own coordinates, which is what `scene.mouse.posX`/`posY` give: `pointer: [{ "$expr": "scene.mouse.posX", "fallback": 0 }, { "$expr": "scene.mouse.posY", "fallback": 0 }]`, `radius: { "$expr": "scene.mouse.inside * 0.07", "fallback": 0 }`. That replaces the follow + hover pair below, which still works. Bind `pointer` with a `follow` interaction (`stay: true`) and tween `radius` on `hover` so it only exists while the cursor is over the drawing.

It is **stateful**: the chain is stepped (120 Hz) from the last time shown. The state is cached on the input geometry (by object, or by a fingerprint of its open paths when an upstream effect such as Clone hands over a new object every frame), so two Ropes over the same drawing share one chain: duplicate the drawing if they need different settings. `settle` (seconds, default 0) pre-simulates the drawn pose falling into its rest shape before time 0, so a path drawn as a slack arc starts already hanging. Hanging threads need no precomputed paths: a `line` bent with Bend, cloned with Clone → Object → Inside a filled region, then Rope on the group. A jump back or a long jump forward restarts the chain at rest two seconds before and replays it with the current pointer; sequential frame export is deterministic. Obstacle motion is not recorded in exports (no pointer there). For a responsive pointer set `animation.fps` to 60: the player quantizes `scene.time` to the scene's fps and Rope only steps when it changes, so at 30 the chain reacts in 33 ms jumps; give the follow interaction `duration: 0` (no extra lag) and keep the hover tween that opens `radius` short.

#### Explosion → Gravity: inertia

Set Explosion's `motion` to `impulse` to launch pieces using `force` (source sizes/s), `spin` (degrees/s) and `amount` (impulse strength). In this mode Explosion leaves each piece in place instead of applying a position/angle offset. Follow it with Gravity and animate Gravity's `time` from the burst: linear and angular velocity persist in free flight, then respond to floor friction and impacts. This also works with gravity set to zero. Shrink still changes the source geometry; use `shrink: 0` for a rigid launch.

The default `motion: "offset"` preserves Explosion's direct displacement/rotation behavior and also supplies a launch velocity to a following Gravity. Use `impulse` when the launch should be integrated entirely by physics, without adding a positional offset. Impulses are local geometry metadata, transformed with Transform/node placement and consumed by Gravity; they do not render into SVG. Other deformations do not remap their velocity field.

The first seek to an uncached late frame still needs to simulate up to that time.

#### Collisions and solid targets

Under **Contacts**, enable **Collisions** to let the pieces of this Gravity collide, transfer momentum and stack. It defaults to `false` and does not couple separate Gravity effects. Select any number of **Solids** to use those scene objects as fixed collision obstacles (`solids: ["platform-id", "wall-id"]`). Selecting solids works independently of piece-to-piece collisions; rigid bodies must be enabled. The owner, its ancestors/descendants and effector nodes are excluded from the editor picker.

Contacts use the targets' evaluated filled paths in the Gravity object's local coordinates, including translation, rotation, scale and groups. Gravity runs in Physics' live world, so interior contours are kept as Physics keeps them: a hollow shape can contain moving bodies.

Gravity steps forward from the previous frame (a live world, see Physics): animated Solids and an animated input are followed as they move, a body that appears joins the running fall, and seeking back restores a snapshot. Large initial overlaps may produce abrupt separation; leave a small gap between bodies that start touching. Very fast movement through thin objects can require a thicker collider.

Use `node scripts/bench-gravity.mjs --solids` to measure BOOM as a solid, or add `--collisions` to include fragment contacts. CPU timings exclude browser updates/painting. The first jump into an uncached time still costs more than continuing playback.

### Particles (`particles`)

A seeded generator, available in **Generate → Particles**, that duplicates the complete source object as particles. The source itself determines their geometry, colours and proportions; there is no particle-shape selector or object target. The source's bounding box supplies a stable reference for the emitter, sizes and velocities. Use **Color** after Particles for per-particle colour variation, or nest Color in Step for incremental hue changes; Particles itself preserves the source styling. When added in the editor, Time follows `scene.time` automatically; use the compact playback controls or scrub the scene. The emitter position, area and direction can also be dragged on the canvas.

- **Emission**: `burst` creates Count particles at time zero; `stream` emits Count particles per Lifetime seconds, keeping at most Count alive. Each birth has a stable id and seeded random values, so seeking needs no simulation history.
- **Source**: apply Particles directly to the circle, rectangle, star, text, SVG or group you want to emit. All its evaluated paths form one complete particle, preserving their colours and relative positions.
- **Time / Lifetime**: seconds. Time has no sixty-second cap and keeps evolving in Infinite scenes; particles disappear at the end of their individual lifetime. The default lifetime is 3 seconds.
- **Emitter**: `point`, `line`, `box`, or `circle`. `hole` (0–1, circle only) leaves that part of the radius empty: the particles are born in a ring (`1`: on the circle itself). `referenceSize: 0` preserves source-relative units; a positive pixel value supplies an independent square reference for area, particle size, speed, wind and gravity. Position is a normalized source-box point; Area is width/height in source-box fractions. The circular emitter samples uniformly inside an ellipse.
- **Motion**: Direction and Spread define a cone in clockwise degrees (−90 points up). `aim: "outward"` measures Direction from the line out of the emitter's centre through where each particle is born, instead of from the horizontal: `0` flies straight out (a shockwave, rays, a corona), `90` goes around the centre (with `swirl` at `speed / radius`, in the same units, they keep circling it). Speed is source sizes per second, Gravity is source sizes per second squared. Speed variation and Size variation range from 0 to 1. Spin supplies a seeded angular velocity up to the given degrees/s in either direction; Rotation variation controls the initial orientation.
- **Emission controls**: `rate: 0` retains the legacy Count/Lifetime rate. A positive rate emits that many births per second, independently of Lifetime; Count and the complexity budget remain hard live-birth limits. `prewarm: true` evaluates the stream one maximum lifetime ahead so it starts populated. `lifetimeRandom` shortens each seeded life by up to that fraction without changing its other random attributes.
- **Organic motion**: `drag` exponentially damps launch velocity and gives gravity a terminal velocity. `wind` is a constant drift vector in reference sizes/second. `turbulence` adds smooth seeded displacement, starting at zero, with `turbulenceFrequency` in Hz; it is analytical wandering, not a spatial fluid/force solver. `swirl` rotates launch displacement in degrees/second. `alignToMotion` orients the source X axis along its instantaneous path; initial rotation and spin remain additive. These free-motion controls do not affect impulse births delegated to Gravity.
- **Appearance**: Size is the longest particle dimension as a source-size fraction. Particles preserve their source's colours. Fade out is the final fraction of life over which opacity falls to zero. `fadeIn` controls the initial fraction over which opacity rises, and `sizeEnd` is the terminal size multiplier (1 preserves size, 0 shrinks to zero). Keep source retains the emitter drawing as well; subsequent effects apply to that drawing too. **Stretch by speed** (`stretch`, 0–5, default 0) lengthens each particle along its direction of travel in proportion to its speed, for motion streaks (sparks, rain, fireworks): 1 doubles its length at a speed of one reference size per second, the width across stays, and the streak shortens as drag slows the particle. It combines with Align to motion, which turns the particle without lengthening it.

For bursts, `motion: "impulse"` leaves particles at their birth positions and passes velocity/spin to a following rigid-body Gravity. Animate Gravity's Time using the same clock as Particles. In this mode Gravity controls acceleration, floor contacts, collisions and solids; Particles' own Gravity is ignored. Stream emission always uses free analytical motion, because births have different ages; it does not replay a shared collision world with historical births.

**On the GPU (svertikGL, in Play).** With WebGPU, a Particles that nothing else reads (the last effect of its stack, filters aside) whose source is one shape in plain colours is simulated in a compute shader and drawn in one draw: Count goes up to `500000` (less for a complex source: about six million outline points in all), and `rate` up to `500000` births per second. The same parameters mean the same; the random values of each birth are the shader's own, so a scene does not look particle by particle as its SVG. There, and only there, a **Wind** before Particles is the air that carries them: each one takes the air's speed `catch` per second, with its gusts and eddies (`steady: 0` for air that only stirs: its eddies stay in place and curl the same way in every direction), which is what makes smoke, dust, mist or snow instead of sparks. The object's blend mode Screen (`blend: "screen"`) adds each particle's light to what is there, so where thousands gather it burns white. The simulation steps on from the previous frame (it catches up at most 10 s after a jump), so use it with `animation.infinite: true`. A filter over it (Blur, Glow…) covers the whole document, since the air may take the particles anywhere; on the editor's canvas the object is picked and dragged by its emitter (the circle, box or line they are born in). Impulse motion, Keep source, a source of several shapes or with a gradient, and any effect after Particles other than a filter keep the engine's particles (512 at most).

**In space.** With `depth` (px; 0, the default, is flat) the GPU's particles also fly nearer and further, up to that far from the drawing's plane, fading out as they get there. `spread` is then a cone about `direction`, leant towards the viewer by `rise` (degrees); `thickness` (px) gives the emitter body: a circle becomes a ball (with `hole`, a shell of it), a box a block, an object's outline a slab. With `emitter: "object"` on a solid (3D shape, Extrude, Revolve…) they come out of its whole surface, and `aim: "outward"` is the way out of it; on a Clone 3D, out of its copies' centres. They are pictures facing the viewer, larger the nearer (`perspective`, in times the Depth). A Wind or a Flow in the stack carries them in space as it does a Swarm with Depth. In a layer with a 3D camera they belong to its space: in front of and behind its solids (pixel by pixel) and its flat drawings, and blurred by its Aperture. The engine's own particles (SVG, and what the GPU doesn't take) stay flat.

```json
{ "kind": "shape", "id": "dust", "name": "Dust", "shape": "rectangle", "blend": "screen", "params": { "width": 900, "height": 900, "fill": true, "fillColor": "#ffffff40" }, "stack": [
  { "id": "air", "type": "wind", "params": { "speed": 200, "steady": 0, "turbulence": 1, "scale": 120, "catch": 3 } },
  { "id": "smoke", "type": "particles", "params": { "emission": "stream", "count": 100000, "lifetime": 6, "emitter": "circle", "area": [0.5, 0.5], "hole": 0.7, "speed": 0.02, "gravity": 0, "size": 0.002, "fade": 0.5, "fadeIn": 0.15 } }
] }
```

Count is capped at 512 live particles and reduced for complex source objects to a budget of roughly 100,000 segments per frame. Multiple paths of one particle share a clone tag, so following effectors operate on the whole particle. The source bounds are computed once per evaluation, and stream evaluation visits only live births rather than all past particles.

The Particles inspector offers ten motion presets: Dust, Sparks, Confetti, Fireworks, Fountain, Rain, Snow, Smoke, Bubbles and Swirl. Each sets its own Reference size, so it behaves the same whatever the size of the source; Rain and Snow emit from a wide line (place the source above the scene), Fountain, Smoke and Bubbles rise from it. Presets preserve the source artwork/colors, emitter position, seed and Time expression, and apply as one undo step. Color and Glow remain separate effects.

### Editor: new document dimensions

New editor documents start with a fixed 1400×900 frame centred at the origin. This also applies when the first primitive, imported SVG or pasted objects create a document. Opening an existing project preserves its saved frame or automatic sizing. Automatic sizing remains available in the document controls.

### Color: assigning a colour

In **Color**, select `solid` to assign a colour with the colour picker; Target chooses `fill`, `stroke`, or `both`. Shapes with `fill: none` stay unfilled and missing strokes are not enabled. Newly added Color effects in the editor start in Solid mode. Existing scenes keep their stored mode; the headless schema default remains Shift for compatibility. Shift, Gradient and Random remain available for variations, including inside Step.

### Color › Image: the colour of another object under each element

`mode: "image"` with `source` (an object's id) gives each element (Clone copy, letter, piece) the colour that object paints under the element's centre, as it is drawn now: fills, strokes, gradients and pictures, one over the other; a translucent paint mixes in by its opacity, and where it draws nothing the element keeps its own colour. The source may be hidden, may move or be a photo, a text, a gradient, a Marble or a group: a hidden illustration under a grid of dots redraws it in dots, a moving one passes over them. In svertikGL a Clone followed by it stays one draw, its colours read again every frame.

```json
{ "id": "paint", "type": "color", "params": { "mode": "image", "source": "art" } }
```

### Filling a shape with other objects

For a regular pattern, create a small Cross, apply **Clone → Grid**, then **Mask** with a triangle as its source. Make the grid cover the whole triangle and hide the triangle itself: hidden objects still work as masks. Enable **Whole elements** in Mask to discard boundary-crossing copies and keep every cross complete. With it off, the mask trims the crosses at the boundary. For a random distribution, use **Clone → Object → Inside** and select the triangle; this places particle centres inside it, and an additional Mask trims any arms crossing its border.

Clone Grid sliders support up to **64 columns × 64 rows**, with a quadratic slider curve for finer control at small counts. Columns and Rows can be linked to change proportionally. Count is hidden in Grid: the total is Columns × Rows.

Grid can optionally pack large 2×2 copies. Set **Pack large copies** to `2x2`, then set **Big / normal**, **Gap** in pixels, and the seed. A large copy is exactly twice the source width and height. The generator reserves its four cells before placing normal copies, so the grid copies do not overlap. Each copy stays a separate element and can be varied with Range, Step or other effectors.

### Clone: concentric radial rings

In **Clone → Radial**, **Rings** chooses 1–64 concentric circles; **Count** is the number of copies on each ring. **Radius** sets the innermost radius and **Ring spacing** adds the distance between successive radii, in source-size fractions. Both ring controls support animation; fractional ring counts are rounded. Copies keep unique element tags, ordered from the innermost ring outwards, so Step and Color work across the whole result. Selecting Clone shows all rings on the canvas, with a handle for spacing. One ring preserves the previous radial result.

### Gravity on solids (3D)

Gravity after a solid (a 3D shape, Extrude, Revolve, Polyhedron) or a Clone 3D of one falls in 3D (each copy as heavy as it is large: by its volume, or by its area among flat drawings, so a small one hardly moves a large one): each copy is a rigid body in the solid's own space (a box when its corners fill their box, a ball when they all lie as far from its centre, its own convex hull when it is convex, a box otherwise) that falls along its down (+y), tumbles in depth and, with Body collisions, hits the others. The floor is the level seen at the document's bottom edge (or Floor position); with Document → Walls the bodies are held in a room half as deep as it is wide, whose floor, seen by the solid's camera, stays within the document's sides, its front edge on the bottom, with a ceiling at the top. Gravity, Friction, Bounce and Rest after work as on a flat drawing (Rest after: once hardly anything has moved for that long, the world slows to a stop over a second and stays). It steps on from the frame before; sought backwards, it goes back to a state kept every half second. In svertikGL (Play, the editor canvas, MP4 export) the fall is simulated on the GPU instead, while only effects that keep a solid whole (Texture, Image Fill, Marble, Material, Opacity, Color, Bevel, filters) follow it: each body is a cluster of balls (one for a ball, a grid of up to 32 inside it otherwise: a box's faces exactly) pushed by springs against the floor, the room and, with Body collisions, the other bodies' balls, and each copy's place is written straight into the buffers its solid is drawn from, so nothing comes back to the CPU; it steps 60 times a second and is drawn between two steps, evenly at any screen's rate; sought backwards, it starts again from the beginning. SVG and the CLI's SVG renders keep the engine's simulation. The copies of a Clone of one flat closed drawing fall on the GPU too, in the plane, still one draw: each copy up to 32 discs along its outline (a circle: one), onto the floor, between the document's walls and against its Solids (their filled outlines, holes included, 1024 stretches in all), which push and drag the copies along as they move or turn. A group's Clone falls so too, each copy whole, by what its drawings cover together, and so does a Random Instance's (each target in one paint, of 16 copies or more), all of them in one world and a draw for each drawing. Copies drawn into one another ease apart as they fall, solids too. The engine's Physics keeps what only it does: Bake, a Wind or Event with it, copies that change while they fall, open lines, loose objects, a text's letters, and a Gravity inside a group with Physics. Rest after counts from the last change of the pull, so what floats still falls once it is pulled. The copies stay one draw on the GPU, also with an Each › Marble before it (a liquid of its own in each copy, 24 at most, then again from the first) and a Neon after it (in svertikGL each copy gets its own lens, rim and lines). A grid in perfect line falls into columns: Clone 3D's Rotation jitter (with Seed) turns each copy a little about an axis of its own so they tumble.

```json
{ "kind": "shape", "id": "cube", "name": "Cube", "shape": "cube", "params": { "size": 70 }, "stack": [
  { "id": "grid", "type": "clone3d", "params": { "mode": "grid", "columns": 5, "rows": 3, "layers": 3, "rotateJitter": 12 } },
  { "id": "fall", "type": "gravity", "params": { "gravity": { "$expr": "1.2 * step(0.6, scene.time)", "fallback": 1.2 }, "collisions": true, "bounce": 0.55, "friction": 0.4, "settle": 2 } } ] }
```

#### Towards an object

`towards` (an object's id) pulls them to that object from every side instead of down, with the same strength (`gravity`): there is no floor, a little air slows them so they gather instead of swinging past, and with Body collisions they pile up round it. For solids, another solid (a 3D shape, Extrude, Revolve, a model; up to 64 copies of a Clone 3D) is its real surface: each body goes to the nearest place of it, lies down on it and wraps it all round, inside a ring's hole too, and is carried along as it moves or turns. Any other object is a ball to them, as wide as its shorter side, at its `transform.z`. The same goes for `solids`: 3D solids listed there are obstacles to what falls in space, also straight down (flat drawings listed there are not). The surface is read from a grid of distances worked out once for each shape, so details finer than about a hundredth of its size come out rounded, and a shape that changes every frame (an animated Noise) costs that work each time. For a Clone's flat copies, its outline (and Document → Walls still holds them). It may move, a pointer's formulas included, and they go after it. svertikGL only, where it simulates the fall: elsewhere (SVG, letters, loose objects) they fall down. The effects that repaint a solid (Material, Texture, Opacity…) may go before the Gravity or after it.

```json
{ "id": "pull", "type": "gravity", "params": { "towards": "core", "gravity": 1, "collisions": true, "friction": 0.3, "bounce": 0.1 } }
```

### Clone: spirals (polar layout)

**Clone → Spiral** places **Count** copies (up to 2048) each **Angle** further round than the one before and further out. **Growth** `even` (default) moves copy *i* out by `Step × √i` sizes of the drawing, so the copies lie about Step apart all over a disc: with Angle 137.508° (the golden angle, the default) they form a sunflower's seed head, whose arms appear by themselves; other angles give other families of arms. `linear` moves them out by Step sizes per turn: arms that wind outwards (an Archimedean spiral; Angle 8–15° draws continuous arms, angles near a divisor of 360° give spokes). **Align** turns each copy with the spiral. `element.index` grows outwards and `element.distance` is 0 in the middle, 1 at the rim: an Each with `scale: 0.25 + element.distance` grows the seeds outwards.

```json
{ "type": "clone", "params": { "mode": "spiral", "count": 1100, "spiralAngle": 137.508, "spiralStep": 0.95 } }
```

**Clone 3D → Spiral** does it in space round its **Axis**, from **Radius** out, with **Rise** (sizes of the drawing per copy) along the axis: Step 0 and Rise > 0 is a helix, both a cone or a shell, Rise 0 a flat disc seen in perspective. **Phase** turns the whole spiral; **Align** as in Radial (`face`, `point`, `none`).

### Arrow primitive

`arrow` generates a continuous closed outline pointing right. `length` (240 px) and `width` (24 px) set its total length and body thickness. `startHead` (default `none`) and `endHead` (default `triangle`) independently select `none`, `triangle`, `v`, `square` or `circle`. Different head types can be combined; both `none` produces a plain body. `headLength` (0.28, 0.01–0.5) is the head length divided by total length; `headWidth` (3, 1–12) multiplies body width. The round head is elliptical when these proportions differ. `notch` (0.45, 0–0.9) controls V depth. All numeric dimensions/proportions support animation and expressions; rotate the node to change direction. Heads and body share one outline, including cubic curves for round heads, so stroke never draws internal seams.

### Oscillate and Wiggle — time modulators

Both are effector containers: nest Transform, Color, Opacity or another non-effector inside `children`. Numeric child parameters vary from their neutral values to the configured amplitudes: Transform `y: 30` means ±30 px, `rotation: 15` means ±15°, and `scale: 1.2` means 0.8–1.2 at full bipolar strength. Color in shift mode modulates hue, saturation and lightness. Non-numeric choices (including solid color) do not interpolate. Child parameters marked `ramp: false` remain fixed. Range and Field can contain Oscillate, Wiggle, Pulse or Shake; the selector gates each signal to its elements, scales signal Amplitude and Offset by its weight, and preserves original Clone indices for per-element phase or delay.

- `time` (seconds) follows `scene.time` when it is left out, as in Particles, Gravity and every effect with a Time. Replace it with a number to freeze, or an expression such as `scene.time * 0.5` to use a slower local clock.
- `frequency` (Hz, default 1, slider 0–20), `amplitude` (default 1, slider 0–2), `offset` (default 0, slider −2–2), `phase` (degrees, default 0). The signal is `offset + amplitude × waveform`.
- `perElement` (default true) gives each clone/glyph its own pivot and signal. `elementPhase` (degrees per element, default 20) adds phase progressively. Disable Per element to apply to the entire drawing with one pivot.
- **Oscillate** (`oscillate`): `wave` is `sine` (default), `triangle`, `square` or `saw`; each has a bipolar range −1 to 1.
- **Wiggle** (`wiggle`): smooth bounded seeded noise, with `seed` (default 1). In Per element mode each element has an independent signal. Seeking, reverse playback and export are deterministic, without simulation history. Frequency zero freezes the signal at its phase.

In the editor both start with a Transform child so they work immediately.

### Pulse and Shake — rhythm and impacts

Like Oscillate and Wiggle, these are effector containers with non-effector children. The editor adds a Transform child and a `time: { "$expr": "scene.time", "fallback": 1 }` clock. Numeric child values set motion amplitudes relative to their neutral values. Both support deterministic seeking and export, including reverse local clocks.

- **Pulse** (`pulse`) uses the shared Time, Frequency, Amplitude, Offset, Phase, Per element and Element phase controls. Its signal is unipolar (0–1) before amplitude and offset. `attack` (default 0.1) and `decay` (default 0.4) are fractions of a cycle, with smooth transitions and rest for the remainder. If their sum exceeds 1, both are proportionally shortened to fit one period. Zero attack gives an immediate hit; zero decay returns immediately after the peak. Both zero produce rest. Frequency zero freezes at the specified phase. Default child: Transform scale 1.2.
- **Shake** (`shake`) is a single decaying seeded disturbance. `start` (default 0 seconds), `duration` (default 1 second), `frequency` (default 8 Hz), `amplitude` (default 1), `decay` (default 2; higher settles faster), `seed` (default 1). It is exactly neutral before Start and at/after Start + Duration. `perElement` defaults false so the object moves as one body; enabling it gives independent signals, local pivots and an `elementDelay` (default 0.04 seconds per element). Default child: Transform x 12, y 8, rotation 3°. Shake does not repeat by itself; loop/remap its Time expression to repeat hits.

### Layers — splitting a scene into work zones

A layer is a top-level `group` with `layer: true`. When a scene uses layers, **every** top-level object is a layer and the objects live in their `children`; layers are never nested. The first layer is drawn in front, like any `objects` list. A scene without layers is one implicit layer: existing files need no change.

Layers only organize: no effects, transform, opacity or blend (validation warns if they carry any; opacity/blend would apply per object, not to the layer as a whole). `visible: false` keeps the layer in the project JSON but leaves it out of rendering and every export (SVG, PNG, video, Lottie). `locked: true` locks everything inside it in the editor. Ids stay unique across the whole scene, so references (Instance, Mask, Mouse target…) work across layers. A Mouse Instance inside a layer draws its copies at the front of that layer. Each composition's scene has its own layers.

```json
{
  "version": 1,
  "objects": [
    { "kind": "group", "id": "layer-ui", "name": "UI", "layer": true, "stack": [], "children": [ { "kind": "shape", "id": "title", "name": "Title", "shape": "text", "params": { "text": "Hello" }, "stack": [] } ] },
    { "kind": "group", "id": "layer-bg", "name": "Background", "layer": true, "visible": false, "stack": [], "children": [ { "kind": "shape", "id": "sky", "name": "Sky", "shape": "rectangle", "params": { "width": "100%", "height": "100%" }, "stack": [] } ] }
  ]
}
```

In the editor, the Layers panel (above the Stack) adds, renames, reorders, hides, locks and deletes layers; the Stack lists only the active layer, new objects go into it, and "Move to…" sends the selection to another layer. Selecting an object on the canvas activates its layer.

### Cameras

In a layer with a 3D camera, Gravity drops solids straight down in the layer's space, however each solid is turned: its floor is level, and Document → Walls are the document's edges in that space. What starts above the ceiling, or in it, falls with the rest.

With a 3D camera selected, the editor draws a **floor** in its perspective, squared, behind the drawing, at the document's bottom edge or where the solids a Gravity drops in its layer land, and its **horizon**: the line where a floor lying flat would end, turned with the camera. With a long lens it soon leaves the canvas; an arrow at the edge then says which way it is.

When something is seen through a 3D camera, buttons at the bottom of the canvas choose where to **look from**: the camera, the front, above or either side, with nearly no perspective. Dragging an object, or the arrow keys, moves it along the axes seen: X and Z from above, Z and Y from a side. With several selected, align and distribute work along them too. It is only how the editor shows it: the scene, Play and exports keep the camera. Taking a drawing tool, or editing points or a text, goes back to the camera.

A camera is an object, `{ "kind": "camera", "id": "cam", "name": "Camera", "stack": [], "transform": { "x": 0, "y": 0, "scale": 1, "rotation": 0 } }` (editor: **Utils → Camera**), the first object of its layer (of the scene, without layers); it draws nothing, has no effects or children, and what its layer shows is seen through it: `x`/`y` where it looks (px from the document's centre), `rotation` its turn, `scale` the size of its frame (0.5: zoomed in twice). Animate it as any object (keys, `position` tracks, formulas). A layer without a camera stays put (titles, labels). `follow: "cam"` with `depth: 0.5` makes another layer's camera move half as much as that one: parallax with no formulas. Only what is seen moves: simulations, walls and `scene.mouse.*` stay in the document's coordinates. Use it instead of zooming content with huge Transforms. The GPU paints it as one matrix per layer. Filters keep their radius in px under a zoom. **3D:** a camera with any of `rotateX`, `rotateY` (degrees) or `perspective` (how far it stands, in times the document's longer side; 3 by default) in its `transform` puts its layer in one 3D space (editor: the camera's **3D**). Its solids (3D shapes, Extrude, Revolve, Polyhedron, Clone 3D) share it, their faces sorted together, so a ring goes round a ball; their own Rotate X/Y/Z is how each one stands, and their own Perspective is not used. Every other object is a flat plane at its `transform.z` (px towards the viewer, a group's added to its children's; 0 by default). The camera turns about what it looks at, e.g. `rotateY: { "$expr": "scene.time * 20", "fallback": 0 }` to go round. In svertikGL two solids that cross cut each other pixel by pixel, and so do a solid and a flat drawing; SVG sorts whole faces, and so does svertikGL for a solid it can't draw whole (see Extrude and Revolve). **Depth of field** (svertikGL only; SVG keeps everything sharp): `aperture` in the camera's `transform` is how many px of blur for every 100 px something stands in front of or behind the focus (0: off; 2–6 is a good start; 60 px at most), and what is sharp is `focus` px towards the viewer from what the camera looks at, or from the object in `focusOn` (an id, on the camera itself beside `follow`), wherever it goes: animate `focus` to pull focus. It blurs its whole layer by depth (a layer without it stays sharp); while it is on, that layer's Clones are drawn copy by copy, not as one draw (keep them to hundreds; a Swarm with Depth stays one), and Particles with no Depth stay sharp. Solids after which another effect has changed the drawing, or in a group with effects, are flat.

## Compositions — nested scenes and local clocks

A composition is stored as a group with empty `children` and a `composition` containing its isolated SceneV1 and clock parameters. It stays a single selectable object in the parent; its child scene is expanded only for rendering. Local node/effect IDs can repeat in other compositions; references resolve within their own scene. Files remain SceneV1 JSON and project files embed all nested scenes.

```json
{
  "kind": "group", "id": "comp-1", "name": "Composition", "children": [], "stack": [],
  "composition": {
    "scene": { "version": 1, "document": { "width": 1400, "height": 900 }, "objects": [] },
    "params": { "time": { "$expr": "scene.time", "fallback": 0 }, "speed": 1, "loop": "hold" }
  }
}
```

- **Utils → Empty composition / Composition from selection / Import composition…**. Import accepts project JSON and SceneV1 JSON without replacing the current project. A selection must share a parent; include linked objects/targets so references are not broken. Its tracks and interactions move into the child scene, retaining paint order and placement.
- Select the composition and use **Open composition** in the inspector. Its objects, document, notes and timeline are edited locally. The toolbar breadcrumbs return to ancestors and restore the parent playhead. Saving and undo/redo always retain the whole project, even while editing inside it.
- `time` is evaluated in the parent scene; by default it follows parent time. `start` holds the first local frame until that parent time. `speed` multiplies elapsed time (0 freezes; negative plays backwards with a suitable offset). `offset` is added in seconds. `reverse` reverses the resulting local clock. `loop` is `hold` (clamp to the child duration; a child scene that is Infinite has no last frame, so its clock keeps running), `loop`, or `pingpong`. The editor makes a composition of an Infinite scene Infinite too, and gives it a copy of the scene's `custom` variables (a composition is its own scope for them).
- Local keyframes, numeric/text expressions, temporal effectors, Particles and Gravity receive this local clock. Numeric clock fields accept expressions for remapping. Each nested scene uses its own duration and FPS. Missing parent timelines derive a duration from their compositions.
- Position, scale, rotation, opacity, blend and effect stacks act on the composition in the parent. The child document provides a stable transform frame, including empty scenes. Its frame does not crop content in this first version. Interactions of internal objects are retained and can be tested while the child is open; dispatching them from the parent is pending. Native masks/filters retain the existing group rendering semantics.
- Cyclic or deeper-than-32 nesting is rejected. Existing document caches still reuse unchanged geometry/effect results; exporting SVG/PNG and sampled animation evaluates the same nested scene clocks.

### Time Remap, clock signals, stop motion and markers

Composition numeric clock fields support tracks with `on: "composition"`: `time`, `start`, `speed`, `offset`, and `frameRate`. Use **Animate time** in the inspector to replace the default scene.time expression with a numeric key at the playhead. Editing Time then auto-keys an existing track; equal values or hold easing freeze a frame, descending values rewind. **Follow scene time** restores the expression and removes the Time track. Expressions have the usual priority over keyframes on the same field.

`composition.modulation` optionally stores `{ type: "oscillate" | "wiggle" | "pulse" | "shake", params, enabled? }`. **Clock signal** selects it in the inspector. These share the exact signal schemas with their geometric effects; amplitude and offset are seconds added to the primary remapped clock before wrapping/reversal/quantization. Signal Time follows the parent clock unless overridden. A single composition has one signal; Per element controls do not apply to its clock.

**Playback FPS** (`frameRate`, default 0 = free) quantizes the resulting local time downward to intervals of 1/FPS. This can run an 8- or 12-FPS composition in a 30-FPS parent; child expressions, particles and physics all use the same sampled instant. The exact final frame is retained when playback is held at the child's duration.

`animation.markers` is an optional array of `{ id, name, t }` in scene-local seconds. Add markers at the playhead with the timeline flag button, rename/change time/remove them in the Markers list, and click their ruler flags to seek. The compact playback controls offer **Markers** jumps even with the timeline closed. A composition's **From marker** picker copies a child marker's time into Offset. Markers are scoped to each scene and preserved in projects, navigation and undo; shortening the timeline clamps them to its duration.

A title card can key its composition Time to play, freeze, rewind and play out, so the card's own `{{fixed(scene.time, 2, 2)}}` timecode runs backwards during the rewind.

### Number fields in the inspector

Drag a number sideways to change it, or click it to type (sums such as `360*2` work). Where a point has a cross beside its X and Y (Offset, Center, Position, Pivot…), hold the cross and drag to move both at once, X sideways and Y up and down; a click on it resets or centres the point. In both, Shift goes ten times faster and Alt ten times finer.

### Scaling multiple selected objects

With several objects selected, canvas corner handles scale the entire selection about its combined document-space bounding-box center. Geometry sizes and spacing change proportionally; no group is created. The inspector's Scale field/slider applies the same relative factor to the selection. Parent/child selections are deduplicated to avoid double transforms; nested group placements and existing x/y/scale tracks are updated, and each drag is one undo operation.

### Spikes (`spikes`) — regular tips along an outline

A deformer that walks each path by length and raises `count` evenly spaced tips, `height` px along the outline's normal (negative values point inwards). On a circle it gives a sunburst, a badge or a flower.

- `count` (number, default 12, 1–200): tips per path.
- `height` (number, default 30, px, −500–500): how far each tip stands out.
- `curve` (number, default 0, −1–1): the sides. `0` is straight; towards `1` they hollow out like thorns; towards `−1` they bulge like petals.
- `width` (number, default 1, 0.05–1): the share of its stretch each spike takes; the rest keeps the original outline.
- `lean` (number, default 0, −1–1): tilts the tips along the outline.
- `phase` (number, default 0, 0–1): slides the row along a closed outline (1 = one whole spike).

```json
{ "id": "spikes-1", "type": "spikes", "params": { "count": 12, "height": 35, "curve": 1 } }
```

Curved outlines are walked as fine polylines, so the stretches left between spikes (`width` below 1) become straight segments. A spike that straddles a sharp corner can cross itself.

## Mouse Instance

Add **Utils → Mouse Instance**, choose a source object/group in **Of**, then enter **Play**. Input is received anywhere on the SVG canvas, including its empty background. The source may be hidden; its generated copies still render. Mouse Instance has its own mouse icon in the layer list.

A Mouse Instance is an instance node with a `mouse` configuration. It draws nothing in the editor or in a headless render. The player generates temporary copies without changing saved scene objects. Each copy starts the source's animation at local time zero, holds its final frame, and disappears after `lifetime` seconds. A composition source keeps its own playback settings. `lifetime: 0` keeps copies until newer copies replace them at `limit`. Stopping/restarting Play clears generated copies. SVG/MP4 timeline exports do not record mouse input; a Play frame capture includes the visible copies.

```json
{
  "kind": "instance",
  "id": "mouse-brush",
  "name": "Mouse Instance",
  "of": "source-object-id",
  "stack": [],
  "mouse": {
    "event": "move",
    "button": "left",
    "rate": 20,
    "distance": 8,
    "count": 1,
    "lifetime": 3,
    "limit": 100,
    "offset": [0, 0],
    "scale": 1,
    "rotation": 0,
    "scatter": 0,
    "scaleVariation": 0,
    "rotationVariation": 0
  }
}
```

- `event`: `click` (default), `double-click`, `right-click`, `middle-click`, `move`, `wheel-up`, `wheel-down`. Multiple Mouse Instance nodes can listen to different events.
- `button`: for movement only, `any` (no button required), `left`, `right`, or `middle` (must be held).
- `rate`: maximum emissions per second (default 20, 0.1–120), with no queued emissions. Movement also requires `distance` pixels since the last emission (default 0).
- `count`: copies per emission (1–50). `limit`: maximum live copies per generator (1–500); oldest copies are removed first. `lifetime`: seconds, default 3; zero keeps copies.
- `offset`: canvas coordinates relative to the cursor; `scale` and `rotation`: additional transform on the source; `scatter`: random ±px per axis; `scaleVariation`: random relative scale (0–1); `rotationVariation`: random ±degrees.

**Inside a group.** A Mouse Instance placed in an ordinary group (not a layer or a composition) puts its copies in that group, in its own place in the children, so the group's effects treat them as its own children. With **Physics** on the group, every click adds a body to the running simulation (see Physics → A live world): click empty space to drop a new cell into a pile. Those copies live on scene time: each remembers its birth time, does not exist before it (seeking back before it removes it for good) and runs its own animation from that moment.

The source's initial local position is aligned with the cursor; its scale, rotation, effects and subsequent position animation are retained. Its parent placement does not affect cursor positioning. Generator transform controls are replaced by the explicit mouse offset/scale/rotation controls. The generator's effects, opacity and blend apply to its copies. Right-click and wheel suppress browser defaults only when a matching generator handles the input. A double-click also produces the browser's normal click events, so separate click generators respond too. Mouse generators inside nested compositions are not activated; place them in the outer scene and use the composition as their source.

## Full viewport

**Document → Size → Full** (Full viewport) is off by default. Enable it to fill the complete viewport in Play/shared Play, without the usual presentation margins. The editor retains its saved document size, canvas margins and bounds as a reference. **Fit** chooses how the document meets the screen, as CSS `object-fit`: **Contain** (default) shows all of it without distortion, with bands where the aspect ratios differ (`preserveAspectRatio="xMidYMid meet"`); **Cover** fills the screen without distortion and crops what overflows (`xMidYMid slice`); **Stretch** maps the document edge to edge on both axes and distorts it (`none`), so objects on its edges stay at the viewport edges.

The setting is saved as optional `SceneV1.fullViewport`: `true` (contain), `"cover"`, `"stretch"` or `"adapt"` (`"contain"` is also accepted). Document dimensions and geometry stay unchanged in the editor and in headless exports. Both the editor's full-screen Play and the shared-link Play size their SVG to the full viewport. Embedded pages should size their SVG to the intended viewport; `createPlayer` applies the same edge-to-edge mapping. Mouse Instance coordinates use the SVG screen transform, including this scaling.

**Adapt** (`fullViewport: "adapt"`, **Document → Fit → Adapt**, needs a fixed document) does not scale the document onto the screen: the document itself takes the viewport's shape, around the same centre, so `scene.width` / `scene.height`, `scene.mouse.fracX/Y` and the physics walls below follow the screen. With `adaptContent` on (absent, the default; **Document → Content**) the content scales as Contain would fit it and the document grows along the spare axis: a 1400 × 900 document in a 1920 × 1080 viewport becomes 1600 × 900 at × 1.2. With `adaptContent: false` the content keeps its size (1 document px = 1 CSS px) in the middle, and the document is the viewport in px (1920 × 1080). `createPlayer` measures the SVG, evaluates every frame with that document and follows resizes. The editor and headless exports keep the authored document.

Optional `SceneV1.physicsBounds: true` (**Document → Walls**, needs a fixed document) makes the document's edges walls for every Physics in the scene: four static solids just outside the document, as thick as the document is large, in addition to each Physics' own Solids. Bodies bounce off them with that Physics' Bounce and Friction, in the editor, in Play and in exports; with Adapt, the walls are the screen's edges. Hidden wall rectangles are no longer needed for a closed box. Resizing the window while an Adapt scene plays moves the walls once the resize settles; the Physics then recomputes its world from the start up to the current time with the new walls, so bodies may jump.

Optional `SceneV1.clipToDocument: true` (**Document → Clip**) hides in Play whatever lies outside the document: by default drawing overflows the stage and shows in Contain's bands. `createPlayer` sets a CSS `clip-path: inset(…)` on the SVG from where the viewBox lands on screen, and updates it on resize and when the viewBox changes. The Canvas renderer already stops at the viewBox; headless exports are unaffected (they already end at the document). The editor's svertik → View → Hide outside is a separate, editor-only view setting.

Optional `SceneV1.background` (**Document → Background**) is the scene's background colour: `#rrggbb`, or `#rrggbbaa` for a translucent one; absent means transparent. `toSVG`, PNG and frame renders, video, animated SVG and Lottie (a solid layer at the back, its alpha as the layer's opacity) draw it as a rectangle over the whole viewBox: the document, or the drawing's box when there is none. `createPlayer` paints it as the SVG element's CSS background, so it fills the whole stage, Contain's bands included; `clipToDocument` clips it with the drawing, and Wire keeps its dark background. The editor shows it behind the canvas (over white when translucent). Prefer it to a background rectangle the size of the document. `svertik render --background` replaces it. Projects saved before it kept this colour as the editor-only `canvas` field; the editor and the player move it into `scene.background` on open.

## Infinite time

Enable **Document → Time → Infinite** or **Timeline → Playback → Infinite** for procedural/interactive scenes that should never stop. Infinite is off by default, persists as `animation.infinite: true`, and works in editor timeline playback, the editor's full-screen Play and shared-link Play. Scene Loop is disabled while Infinite is on: the elapsed clock advances beyond duration instead of wrapping. The configured duration and timeline stay available. After the first duration window, tracks hold their sample at the window's end; expression and procedural clocks keep running. Track repeats are evaluated within that first window and then held too.

```json
{
  "version": 1,
  "animation": { "duration": 10, "infinite": true, "loop": false, "fps": 30, "tracks": [] },
  "custom": {
    "variation": { "$expr": "scene.cycle", "fallback": 0 }
  },
  "objects": [
    {
      "kind": "shape", "id": "procedural-star", "name": "Procedural star",
      "shape": "star",
      "params": { "radius": { "$expr": "80 + sin(scene.time) * 20", "fallback": 80 } },
      "stack": []
    }
  ]
}
```

`scene.cycle` counts completed duration windows: `floor(scene.time / scene.duration)`, starting at zero (zero for non-positive duration). At time 180 in a 10-second scene, `scene.cycle` is 18. It works in numeric parameter expressions, custom formulas and text such as `Cycle {{scene.cycle}}`. The cycle counter does not restart playback. `scene.duration` stays 10 and `scene.progress` stays at 1 after 10 seconds, while `scene.time`, `scene.frame` and `scene.cycle` can continue increasing. With regular finite playback, cycle follows the sampled scene time; a normal scene loop resets that time, so this is not a cumulative counter of normal loops.

To loop authored motion, use a composition with `params: { time: { "$expr": "scene.time", "fallback": 0 }, loop: "loop" }` inside the infinite parent. A child composition owns its remapped clock and duration: its own `scene.cycle` is based on that local time and may reset on a child loop. `loop: "hold"` still holds the child at its duration. Infinite does not override composition playback settings.

The timeline ruler, key editing range and scrubber retain the configured duration. The playhead stays at the end after that window, while the elapsed counter continues. Pause/resume preserves elapsed time; Go to start resets it. Editing duration in Infinite mode preserves elapsed time and updates the cycle calculation. Turning Infinite off clamps editor time to duration and leaves Loop off. Enabling it stores `loop: false`; imported scenes with both flags set prefer Infinite and receive a validation warning.

For headless use, `sampleScene(scene, 180)` sets elapsed `at: 180`, holds timeline tracks at duration, and allows the engine to resolve expressions at 180 seconds. Exporting SVG animations or PNG sequences still renders the finite interval specified by duration; Infinite neither starts an endless export nor captures live input. The editor's MP4 export of an Infinite scene asks first how many seconds the video has (a slider up to ten cycles or two minutes, and a field for any length), never less than the duration; a finite scene exports one cycle. The shared-link Play page still exports one duration. Reduced-motion playback retains the player's existing non-animating behavior.

## A new seed on every load (`seedOnLoad`)

`seedOnLoad: true` on SceneV1 (editor: **Document → Seed generator → On load**) makes Play draw a new `scene.seedGenerator` each time the scene loads (`createPlayer` picks it before the first frame). Everything linked to the generator (effect seeds written as `scene.seedGenerator + n`, `random()`) comes out different on every visit: a generative poster that is new each time it opens. The stored seed stays as it is, and the editor and headless exports use it, so what you see while editing is reproducible. Link the seeds you want to vary (**Link all seeds** links each effect's `seed`; other seed parameters such as Clone's `fillSeed` or `variationSeed` take the same formula by hand).

## Bake (a simulation worked out beforehand)

A Gravity or a Physics can be **baked**: its motion is worked out once and kept, and from then on the scene reads where each body is instead of simulating. It plays at any time, forwards and backwards, for a small part of the cost: for long falls of many bodies, scenes tied to a page's scroll, and phones.

- **Editor**: in the effect's parameters, **Bake** with **Seconds** (the timeline's length; with Infinite time, choose it: 10 at most is offered, 120 can be asked for) and **Samples** (60 or 30 a second). After those seconds everything stays where it is. If what falls changes, it says that the bake is out of date: **Bake again** or **Remove bake**.
- **File**: inside the project, or **In its own file** beside it (`Name.bake.json`), written when the project is saved. The web player, the CLI and the editor read it from there, as they do SVGs kept apart.
- **CLI**: `svertik bake scene.json -o baked.json --seconds 5 --samples 30 --apart`.
- **JSON**: `SceneV1.bakes`, by the id of the effect: `{ "fall": { fps, start, frames, seconds, unit, bodies, data, hits?, check } }`, or `{ "fall": { "href": "Name.bake.json" } }`. Don't write it by hand; `bakeSimulation(engine, scene, id, { seconds })` makes one. A bake whose file is missing is ignored: the scene simulates.

What is kept is the motion (and the hits, so Event › Impact and its Sounds still fire); colours and other effects stay live. While baked, the pointer doesn't move the bodies (Click push, Hover push, Drag & throw, Burst), and the fall is the one of the size it was baked at: with Adapt, or with a seed that changes on load, it doesn't follow the screen or the seed. Soft bodies, and the simulations on the GPU (Sand, Marble, Swarm…), can't be baked.

## Extrude and Revolve (solids)

Three generators (the 3D menu; the editor shows it only with svertik → View → 3D effects, off by default) make a solid of any drawing and show it turned in 3D:

- **Extrude** (`extrude`): pushed back `depth` px. Its fill is the front face (and the back one, seen from behind), each stretch of its outline a side (straight runs one side each), an open line a wall seen from both sides. Holes keep their sides facing into them.
- **Revolve** (`revolve`): the drawing as a profile turned about an axis, as on a lathe. `axis` `vertical` or `horizontal`, `at` where it stands across the drawing's box (0: its left or top edge; negative or above 1: away from the drawing), `sweep` degrees (less than 360: an open solid, its ends closed with the profile when filled), `segments` steps round. A half circle beside the axis makes a ball, a circle away from it a ring, a rectangle touching it a cylinder.

- **Clone 3D** (`clone3d`): copies placed in space and seen with one camera. `mode: "grid"` (`columns`, `rows`, `layers`; `spacing` `[x, y, z]` in sizes of the drawing, linked by default), `"radial"` (`count` round `axis` `x`, `y` or `z`, `radius` in sizes, `phase` turns the ring (animate it: a carousel)), `"sphere"` (`count` spread evenly over a sphere of `radius`, `phase` turns it about the upright axis); in both `align` is `"none"`, `"face"` (each turned with the ring, or facing out of the sphere) or `"point"` (each points out from the centre with its top, its foot at `radius`: a dandelion of strands with a thin rectangle and `radius: 0`, a spiky ball with cones). Effects nested in its `children` change each copy of a flat drawing on its own before it is placed, with formulas of `element.*` (`index`, `count`, `random`, `distance`, `row`, `column`): a Transform with `scaleY: 0.3 + element.random` and `rotation: random(-12, 12, element.index)` gives strands of all lengths and slightly off their line, each still starting at the centre (with Align Point the foot of each copy, as changed, goes on the sphere). Not on solids yet or `"line"` (`count`, each `offsetX`/`offsetY`/`offsetZ` further). After a solid (a 3D shape, Extrude, Revolve, Polyhedron: put it after them in the stack) it copies the solid as it is seen and lit, and the faces of all the copies are sorted together, so they hide one another; the camera stands back for the whole arrangement. On a flat drawing each copy is a card in space seen by Clone 3D's own `rotateX`, `rotateY`, `rotateZ` and `perspective` (lit by the document's light as each card faces, `shade`; plain colours only, gradients and pictures stay; strokes thinner further away). A second Clone 3D after it copies the whole arrangement, solids or cards: a ring round `y` then a ring round `z` is a ring of rings. Each copy is an element (`element.index`; `row` and `column` in a grid). Clone keeps copying the picture as it is drawn.
  - **Flat and what follows it.** With `flat: true` and no effects of its own inside, a flat drawing's copies are handed over as Clone's: Each, Range, Field, Stagger, Noise, Twist, Wave, Texture, Hop, Life, Swarm, Arrange… work on them as on a Clone's, in one draw on the GPU where a Clone's are, and strokes keep their width. When a Gravity, a Transform 3D or another Clone 3D comes next (with only Color, Opacity or effectors before it), or the layer has a turned 3D camera, they stay the copies of a solid with no thickness, placed in space, and strokes scale with them. Copies that are not Flat are always those: an effect that solids don't keep takes them apart, a shape per copy.
- **Polyhedron** (`polyhedron`): a regular solid in place of the drawing, `solid` `tetrahedron`, `cube`, `octahedron`, `dodecahedron` or `icosahedron`, as large as fits the drawing's box (its circumscribed sphere) and in its paint.

The 3D shapes are primitives of their own, made solid by one of these inside them (not in their stack, which stays free): `sphere` (`radius`, `segments`), `cube` (`size`), `cylinder3d` (`radius`, `height`, `segments`), `cone` (`radius`, `height`, `segments`), `torus` (`radius`, `tube`, `segments`), `prism` (`radius`, `sides`, `height`, standing as the cylinder), `pyramid` (`radius`, `sides`, `height`) and `platonic` (`solid`, `radius`), each with `rotateX`, `rotateY`, `rotateZ`, `perspective`, `shade`, `fill` and `fillColor`. Extrude turns its solid about the middle of its depth.

All take `rotateX`, `rotateY`, `rotateZ` and `perspective` (turned Z, then Y about the solid's own upright axis, then X towards the viewer, so its uprights stay upright; round faces are shaded smoothly, creases over 40° stay sharp) as Transform 3D (Extrude also `pivot`; Revolve turns about the middle of its axis). The faces are flat shapes drawn from the furthest to the nearest (by their centres), the ones turned away left out, each an element (`clone` index), so Each, Color or Explosion act face by face. Each face takes its paint's colour lit by the document light (Document › Lighting; a default one when it is off): as its own colour facing the viewer straight, darker turned away from the light, brighter towards it, with a shine; `shade` (0–1) is how much. Curves are sampled, so round sides are faceted. They work everywhere (SVG, Lottie, CLI, GPU). One solid per object: two solids that cross don't cut each other, they overlap by layer order.

In svertikGL a solid goes to the GPU whole: turning it, moving the camera or the light costs next to nothing, and it is lit at each pixel. That holds while it has one opacity and only Bevel, Texture (Local mapping, not Contours nor blended), Image Fill (Local, not blended), Marble, Material, Opacity, Color, Clone 3D, Transform 3D or filters follow it, translucent and blended too (it fades as a whole: its own far side isn't seen through it); after any other effect it is still whole (see below). Color after a Clone 3D gives each copy its colour (after a Crack, each piece; on a solid alone, each face) still in one draw, and so does an Each, Step, Range, Field or Stagger holding only Colors: thousands of copies with `element.*` formulas. On what a Gravity drops on the GPU, `field` and `image` read where each copy started, not where it falls.

**Never by its faces.** svertikGL takes no solid apart, whatever comes after it. An effect that moves, turns, grows, copies, colours, fades or removes elements (Transform, Explosion, Tint, Arrange, Swarm, Clone, an Each, Range or Stagger of those…) does it to each copy of a Clone 3D whole; a lone solid is one element. One that needs its faces or an outline (Voronoi, Mosaic, Round Corners, Cast Shadow, a Transform 3D nested in an Each…) leaves it as it is, and a Texture or an Image Fill set to World or blended goes on the solid itself. SVG still works on the faces. To break a solid into pieces, use Crack.

### Noise on solids (stones, clay)

After a solid (a 3D shape, Extrude, Revolve, Polyhedron, Inflate, a Model), `noise` moves every point of its surface in space, not the picture of it: it is lit as it is then, turns with the solid, and stays one solid for what follows (Texture, Image Fill, Marble, Material, Opacity, Clone 3D, Gravity, a 3D camera). `amount` is a fraction of its largest side, `scale` (Frequency) how many waves fit in it, and `layers` (1–6; solids only) adds finer noise over the first, each layer twice as fine and half as strong. A stone: a `sphere` or a `platonic`, Noise `{ "amount": 0.12, "scale": 2, "layers": 4 }`. Edges stay edges, bent.

The solid is cut once into triangles fine enough for its Frequency and Layers (60,000 at most), and svertikGL moves them in the vertex shader: animating `evolution`, `amount` or `seed` costs next to nothing, while changing Frequency or Layers cuts it again. SVG draws the moved triangles one by one: thousands of paths. Before a Clone 3D each copy is the same stone, still one draw; after it, one noise goes over the whole arrangement and each copy differs. In a Gravity the bodies are the solid's own faces as the Noise leaves them at Evolution 0. A Bevel goes before a Noise, not after. In a Noise put after another one, each adds to what the one before left (four on the GPU; more, the first ones on the CPU).

### Chisel (flat cuts)

After a solid, `chisel` (3D menu) strikes it flat here and there, as a stone is dressed: each of its `count` cuts (Cuts, up to 64) takes off what stands out of a plane, at most `depth` (a fraction of the solid's largest side) into it, some less. The planes are spread all round it, so a few already shape it, and `seed` changes where they fall. A fraction of a cut is one that has not got as deep yet: animate `count` to hew it blow by blow. It works as Noise on solids does: on the GPU, one solid still, animating Cuts or Depth costs next to nothing, and svertikGL finds the edges between cuts at each pixel. It chains with Noise in any order. A rock: a `sphere`, Noise `{ "amount": 0.12, "scale": 1.6, "layers": 3 }` (its lumps), Chisel `{ "count": 18, "depth": 0.12 }`, Noise `{ "amount": 0.012, "scale": 7, "layers": 3 }` (its grain). On a long, thin solid (an extruded text) only what is on its outside is cut.

### Random Seed (each copy its own way)

`randomseed` (Random Seed, Effect menu) goes between a Clone 3D and the effects whose seed should differ from copy to copy: Clone 3D › Random Seed › Chisel cuts every prism in its own way, and so do Noise and Crack. `variants` (8; 64 at most) is how many different ones there are, dealt evenly: up to that many copies, no two are alike, and adding copies doesn't change the ones there were. Each variant is one draw (a Crack: one per piece), all sharing one mesh, so thousands of copies cost as many draws as there are variants. `seed` changes them all.

After it, the effects that bend a solid (Noise, Chisel, Twist, Bend, Taper, Spherize, Wave, Ripple) and Crack work on each copy by itself, not on the whole arrangement as they do right after a Clone 3D. Color, Material, Gravity, Transform 3D… go on as ever. It works on several solids too (a Random Instance's, the pieces of a Crack: each piece its own Noise). Copies that are already falling are left as they are. SVG draws one variant after another, so copies that overlap may cover each other in the wrong order there; svertikGL sorts them pixel by pixel.

On flat drawings it goes after a Clone (letters, tiles and pieces have seeds of their own too): Noise, Roughen, Round Corners, Melt, Crack, Partition, Damage, Voronoi, Halftone, Dust, Dithering, Spider Web, Slices, Blocks, Streaks and Object Fill after it are done to each copy by itself, on the drawing the copies are placed from: a copy turned or larger shows its variant so. An Explosion after a Crack or a Voronoi throws each copy's pieces about that copy; on whole copies it throws them all, as ever. A variant is one outline, shared by its copies (thousands of copies, as many draws as variants); a copy with a gradient, a picture or an effect that follows another object is worked out in its place. Effects without a seed (Twist, Wave…) and those nested in an Each, Range or Stagger go on as they do without it, and a Clone, Echo or Mirror after it ends it.

```json
"stack": [
  { "id": "copies", "type": "clone3d", "params": { "mode": "sphere", "count": 24, "radius": 2 } },
  { "id": "each-own", "type": "randomseed", "params": { "variants": 12 } },
  { "id": "cuts", "type": "chisel", "params": { "count": 20 } },
  { "id": "fall", "type": "gravity", "params": { "time": { "$expr": "scene.time", "fallback": 0 }, "collisions": true } }
]
```

### Twist on solids (columns, drills)

After a solid, `twist` wrings it along its own `axis` (`x`, `y` or `z`, solids only; `y`, up and down, by default) instead of whirling the picture: `angle` is the whole turn from one end to the other, half each way, so the middle stays still. Center and Radius don't count there. It works as Noise on solids does, and chains with it and with Chisel: animating Angle costs next to nothing and never cuts the solid again. A barley-sugar column: a tall `prism` of 4 sides or an extruded star along `z`, Twist `{ "angle": 360 }`. A ball or a cylinder twisted about its own axis looks the same but for what is painted on it.

### Bend on solids (arches, horseshoes, rings)

After a solid, `bend` curves it whole along its own `along` axis (`x`, `y` or `z`; `y`, up and down, by default) into an arc of `angle` degrees: 180 is a horseshoe, 360 closes it into a ring. `direction` turns the way its ends go about that axis (0: to the right along `y`, down along `x` and `z`); animate it and the solid sways round. The middle stays where it was and the length along the middle is kept, so the outside stretches and the inside shrinks: a solid thicker than its arc's radius goes through itself. `axis` is the flat drawing's and doesn't count there. It works as Twist on solids does, chained with it, Noise and Chisel in any order: Twist and then Bend is a twisted handle. Animating Angle or Direction costs next to nothing.

### Taper and Spherize on solids

After a solid, `taper` narrows it all round towards one end of its own `along` axis (`x`, `y` or `z`; `y`, towards the bottom, by default): `amount` 1 ends in a point (a cylinder is a cone, a box a pyramid), a negative one widens that end, and `curve` bows the sides. `spherize` takes the whole solid towards a ball round its middle, `radius` of its largest side (0.5: as large as it): at `strength` 1 it is that ball (animate it: a cube that becomes a sphere), below 0 it is pinched away from it, its corners drawn out. `center` and `axis` are the flat drawing's and don't count there. Both work as Twist on solids does and chain with the others. A solid with a hole (a ring) spherized all the way has its two sides on the same ball: stop before 1. An extruded text swells into shells, for what is near the middle is pushed out the most: to bulge a word, put the Spherize before its Extrude.

### Crack on solids (broken into solid pieces)

After a solid, `crack` breaks it whole, in space, into `pieces` pieces (2–64), each a closed solid with flat insides of its own in the paint of the outside (a Texture with `through: true` before it runs on inside). In `mode: "cut"` they stay in place, `width` px apart; in `"shatter"` they also go out from the middle, `separation` px on average (`variation`: some more than others, each turning a little; at 0 they never touch). `growth` (0–1) opens it from whole. The pattern, the impact point and the break vector are the flat drawing's and don't count there. It is cut once: animating Width, Separation, Variation or Growth only moves the pieces, while changing Pieces, Seed or anything animated that bends the solid before it cuts it anew (tens to hundreds of milliseconds). After it, a Gravity lets each piece fall as a body (they start touching: with `collisions: true` they push one another apart a little), a Noise makes each piece rough on its own, paint goes on each, and a Clone 3D or Transform 3D takes them all as one solid (made again every frame while the pieces move: keep them still, or few). A surface that isn't closed gets no insides where it is open.

### Wave and Ripple on solids

After a solid, `wave` sways it whole: the wave runs along its own `along` axis (`x`, `y` or `z`; `y` by default) and goes `towards` a side round it (degrees, as Bend's `direction`: 0 is right along y, down along x and z), `amplitude` and `wavelength` in fractions of its largest side; animate `phase` for a tentacle that swims. `ripple` raises and lowers it along that axis in rings round it that fade by `decay`: a slab or a disc like the water a drop falls in (an Extrude faces z: `along: "z"`). `direction` and `center` are the flat drawing's and don't count there. Both work as Twist on solids does and chain with the others; a short wavelength cuts the solid into more triangles, and with few left (a text of many letters) its crests lose their roundness.

### Relief on solids (pores, cracks, grain)

After a solid, `relief` reads the height of what a Texture, an Image Fill or a Marble before it lays on the surface (the pattern's height, the picture's brightness, the liquid's lightness) and leans the solid's own light by it at each pixel, `depth` px deep. Nothing moves: no more triangles, the outline and the shadow line stay smooth, and animating `depth` or the pattern is cheap. It is what a rock needs over its shape: Noise and Chisel give the volume, a Texture and a Relief the pores and cracks. Only `depth` counts there; the light is the document's, and the shine, glass or metal are a Material's, before or after it. It works on a Clone 3D too, whose copies share it. With nothing laid on the surface it does nothing. svertikGL only: SVG and the CLI draw the solid smooth.

```json
{
  "kind": "shape", "id": "rock", "name": "Rock", "shape": "sphere", "params": { "radius": 300, "fillColor": "#96918a" },
  "stack": [
    { "id": "lumps", "type": "noise", "params": { "amount": 0.13, "scale": 1.5, "layers": 3 } },
    { "id": "cuts", "type": "chisel", "params": { "count": 26, "depth": 0.12 } },
    { "id": "stone", "type": "texture", "params": { "pattern": "smoke", "size": 60, "colors": ["#5f5b55", "#96918a", "#b5afa6"] } },
    { "id": "pores", "type": "relief", "params": { "depth": 8 } }
  ]
}
```

### Textures through a solid (veins, wood, strata)

A Texture on a solid lies on its surface laid out flat, so it is pinched at a ball's poles and starts anew on each side of a cube. With `through: true` (Through) its pattern is worked out in space, `size` px a cell, from the solid's middle, and the surface shows a cut through it, as through a block of the real thing. Every pattern but Contours has it: Wood is a trunk along x (rings at the ends, long flames along the sides), Strata beds that pile up along x (`rotation: 90`: level ones), Stripes slabs, Rings shells round the middle, Dots balls and Checker cubes; a Custom formula reads `pixel.z` too, e.g. `fbm(pixel.x, pixel.y, pixel.z)`. `rotation` and `offset` turn and move it in the plane that faces the viewer before the solid is turned.

It takes the solid as it is at the Texture's place in the stack: after a Noise and a Chisel, the cuts bare the veins; before a Twist or a Bend, the veins are wrung with it, and after them they run straight through the bent solid. A Relief after it follows the veins. The copies of a Clone 3D are all alike, unless `copyStep` (Per copy) puts each that much further into the pattern's evolution than the one before: at 1, a vein of its own for each, still one draw. svertikGL only, and it asks more of the GPU than the flat pattern (Voronoi and Caustics the most).

### Bevel (round or flat edges)

Bevel (`bevel`, 3D menu), right after a solid (a 3D shape, Extrude, Revolve, Polyhedron), takes the edge off it: its sharp edges and corners become `profile` `round` or `flat` (a chamfer), `size` px. Where the solid is too thin for that (a fine stroke of a letter) the edge is as wide as fits. Edges that turn less than 40° are part of a curved surface and stay as they are, as do those that go inwards and the tip of a cone; a ball, a ring and an Inflate have none to round. Pictures (Image Fill) and Textures go on over the edge, before or after it, and the solid stays whole on the GPU, so Material, Clone 3D, Transform 3D and a 3D camera may follow. Its shape is worked out once for each Size: turning the solid costs nothing, animating Size on a long text does. The filter that paints light and shade on the edges of a flat drawing is **Emboss** (`emboss`).

### Models (GLB)

A shape object with `shape: "model"` is a 3D model brought from another program, kept in the object's `mesh` (a text, as an SVG object keeps its `source`; never write or edit it by hand). It is made from a glTF 2.0 file, a `.glb` or a `.gltf` with its data inside: drop it on the editor, use **Model** in the 3D primitives column, or `pnpm svertik model chair.glb -o chair.json`. In code, `packModel((await readGlb(bytes)).model)`.

Its parameters are `size` (its longest side, px), `paint` (Colors: `model`, the colour and picture of each of its materials; `one`, all of it in `fillColor`) and the view of any 3D shape (`rotateX`, `rotateY`, `rotateZ`, `perspective`, `shade`). It is a solid as the others: Material, Image Fill and Texture (laid by the model's own UVs; seen from the front where it has none), Marble, Opacity and Clone 3D keep it whole on the GPU, and so does a 3D camera. Bevel leaves it as it is. Any other effect after it works on its faces one by one: thousands of them are slow.

It is a still model: animations are left out (a skinned figure keeps the pose of its nodes), and so are transparency, colours per vertex, metalness, roughness and normal maps (put a Material after it). Draco-compressed files aren't read; meshopt ones are, in the editor. The editor makes a model of more than 60,000 triangles lighter and its pictures at most 2048 px; the CLI refuses a larger one. Animate the object's scale rather than `size`, which makes the solid again.

### Material (glass, metal, pearl)

Material (`material`, 3D menu, svertikGL only; SVG keeps the plain solid) says what a solid is made of: a 3D shape, Extrude, Revolve, Inflate, Polyhedron or a Clone 3D of one, over its colour, a Texture, an Image Fill or a Marble, in the document's light. The solid stays whole on the GPU, so Clone 3D, Transform 3D, Texture and Marble may go before or after it.

- **Glass** (`glass` 0–1) shows what is behind it through a lens: `refraction` (1: none, 1.5: glass, 2.4: diamond), `body` px of thickness (how far what is seen is carried), `tint` (how much of the solid's own colour it takes), `dispersion` (a rainbow where it bends most) and `roughness` (frosted). Over an Image Fill, `print` (Picture) is how much the picture covers the glass: 1, a label stuck on it (where the picture is clear, glass); 0, stained glass.
- **Opaque** (`glass: 0`): `metalness`, `iridescence` with `film`, `specular`, `roughness`.
- **Studio**: `reflection` of a `sky` and a `ground` that meet at a `horizon`, turned by `envRotation`, with `spots` round lights.

Glass looks through to everything painted before it and to what shares its 3D space (particles and a Swarm's elements in front of it stay in front, and are seen through it as well). Of two glasses in one space the nearer shows the further one, but a glass doesn't show its own back. The object's opacity fades it into what is behind it; one with a Blend mode sees nothing through itself. Glass needs something behind it: over an empty background only its reflections are seen.

```json
[
  { "id": "swell", "type": "inflate", "params": { "amount": 0.6, "detail": 64 } },
  { "id": "glass", "type": "material", "params": { "glass": 1, "refraction": 1.5, "body": 120, "tint": 0, "dispersion": 0.45, "roughness": 0, "horizon": 0.12 } }
]
```

## Document light (`light`)

`light` on SceneV1 (absent = off; editor: **Document → Lighting**) is one light for everything with relief, so it is all lit from the same side: `{ "angle": 225, "elevation": 45, "color": "#ffffff", "ambient": 0.35, "shine": 0.3 }` (`angle` in degrees, where it comes from: 0 right, 90 below; `elevation` degrees above the page, 1–90; `ambient` 0–1, how much the side turned away keeps; `shine` 0–1). Numbers or formulas (`{ "$expr", "fallback" }`), so it can move.

- **Lift** has no light of its own: with a document light each pixel of the lifted sheet is shaded by its slope, darker turned away and a little brighter towards it, tinted by the light's colour, with a shine. Flat ground keeps its colour.
- **Fold** and **Relief** take it instead of their own (Fold's Light, Highlight and Shine; Relief's angle, elevation, light colour, ambient and specular).
- The solids (the 3D shapes, Extrude, Revolve, Polyhedron, Clone 3D) take it too, in SVG and on the GPU alike.
- Flat drawings are not lit, but the cards Clone 3D lays in space.
- `"type": "bulb"` (Type › Bulb; default `"sun"`, from Angle and Elevation) makes it a light at `x`, `y` (px, the document's coordinates, as an object's place) and `height` px towards the viewer, fading with distance over `range` px (0: no fading): the solids and Clone 3D's cards are lit by it point by point, each face or card with a gradient across it, nearer brighter. Lift, Fold and Relief keep its Angle and Elevation. Example: `{ "type": "bulb", "x": -120, "y": -120, "height": 150, "range": 250 }`.

Lift, Fold and Relief: svertikGL only (SVG, Lottie and the CLI draw them as before).

### Light objects

The document light's `intensity` (0–3, 1 by default) is how bright the document's light is on the solids: turned down (0.1–0.3), the scene is lit by its **Light objects**: `{ "kind": "shape", "id": "bulb", "name": "Bulb", "shape": "light", "params": { "intensity": 2, "range": 500, "color": "#ffb060" }, "stack": [], "transform": { "x": 0, "y": -200, "z": 150 } }` (editor: **Utils → Light**). A light draws nothing and has no effects; it lights the solids of its layer (of the scene, without layers) from its place and its `z` towards the viewer, fading to nothing at `range` px (its scale, and its groups', grows it). Eight per layer at most (the first eight); keys and formulas on everything (a flicker: `intensity: 1.5 + 0.3 * noise(scene.time * 6)`). Behind or among glass solids it shines through them in their colour: warm ones inside, cold ones at the sides. No shadows. svertikGL only. Moving one makes nothing again: the lights are read by the shader of the solids.

## A head start for simulations (`headStart`)

`headStart: 6` on SceneV1 (seconds, 0–10; 0 or absent = off; editor: **Document → Time → Head start**) makes the scene's simulations (Rope, Swarm, Physics, Gravity, Particles, Marble, Sand) begin as if they had already run that long: at scene time 0 they are in motion, not as drawn. It is their Time that goes ahead; timeline tracks, formulas and `scene.time` stay on scene time, and a given time still always gives the same picture. A Swarm catches up at most 5 s (10 s on the GPU). Use it instead of animating towards a first state.

## Re-seeding on a beat (`seedEvery`)

`seedEvery: 1` on SceneV1 (seconds; 0 or absent = off; editor: **Document → Seed generator → Every**) gives `scene.seedGenerator` a new value each interval of scene time: the base seed plus 7919 per elapsed interval, so seeds offset by small numbers (`scene.seedGenerator + 10`) never collide across intervals. Everything linked to the generator (effect seeds, `random()`, layouts) changes on that beat, and the same time always gives the same seed, in Play and exports alike. Compositions without their own seed follow the parent's live seed. Combine it with `animation.infinite: true` for an endless sequence (a looping timeline repeats the sequence each loop). It makes the scene time-driven.

## Random in expressions (ƒx)

`random(min, max, seed?)` returns a deterministic continuous random value. It is available wherever numeric expressions are accepted, in document custom variables and inside Text interpolation. It uses `scene.seedGenerator` as the base seed, combined with an optional numeric salt (third argument, default 0). Change the document seed with its dice to get a new result. Equal seed pairs reproduce the same result regardless of time, field evaluation order or seeking, including headless exports; no mutable random sequence is consumed.

| Formula | Behavior |
| --- | --- |
| `random(0, 100)` | Stable until the document seed changes. |
| `random(-10, 10, scene.cycle)` | Changes per duration window with Infinite time. |
| `random(0, 100, scene.frame)` | Changes per frame. |
| `random(0, 100, floor(scene.time * 2))` | Changes twice per second. |
| `random(0, 100, scene.cycle + 1000)` | Separate variation from the same cycle counter. |
| `floor(random(0, 6, scene.cycle)) + 1` | Integer from 1 to 6. |
| `{{fixed(random(0, 100, scene.cycle), 2)}}` | Text interpolation with two decimal places. |
| `{{char("THOMAS", scene.time * 8)}}` | The character of a text at a formula's index (floored, wrapping): a letter that changes eight times a second. |
| `{{word('one\|two\|three', scene.cycle)}}` | A word of a list separated by `\|`, picked the same way. |

The third argument supplements the document seed; it does not replace it. Identical seed/salt pairs produce correlated values in separate fields, so assign different salts for independent variation. Fractional and negative salts are supported without truncation. `random(100, 0)` normalizes the reversed bounds; equal bounds return that number. Values normally lie in `[min, max)`. All inputs must be finite; runtime errors use the numeric expression's `fallback`. This is part of the expression language, not `Math.random()` or JavaScript.

Example numeric field: `{ "$expr": "random(40, 120, scene.cycle)", "fallback": 80 }`. A custom variable can store the same formula and be referenced with `scene.custom.name`. Compositions use their own/inherited seed and remapped local time, so their random variation follows their local `scene.frame`/`scene.cycle`.

### Steps in time: a new value every so often

`floor(scene.time / interval)` counts 0, 1, 2… and goes up once every `interval` seconds. As the salt of `random`, it gives a value that holds for that long and then jumps to another:

```
random(0, 360, floor(scene.time / 0.3))
```

a new angle every 300 ms. Two of these in different fields change together but differently when their salts differ (`floor(scene.time / 0.3) + 100`). Keep the interval in a document variable (`custom: { "interval": 0.3 }`) to tune it in one place: `floor(scene.time / $interval)`.

To go from one value to the next instead of jumping, either follow it with `smooth`:

```
smooth(random(0, 360, floor(scene.time / 0.3)), 0.2)
```

which eases towards each new value over about 0.2 s (it remembers the frame before, so it shows while playing or exporting frame after frame; a single-frame render gets the value itself), or blend this step's value into the next one's:

```
lerp(random(0, 360, floor(scene.time / 0.3)), random(0, 360, floor(scene.time / 0.3) + 1), easeInOut(mod(scene.time / 0.3, 1)))
```

which works at any time, seeking and single frames included: `mod(scene.time / 0.3, 1)` goes from 0 to 1 within each step. With it the value never rests; to hold it and change only at the end of each step, use `smoothstep(0.6, 1, mod(scene.time / 0.3, 1))` as the third argument (still for 60 % of the step, turning in the last 40 %). For angles, a follower may go the long way round (350° to 10° turns 340°); the blend goes straight from one value to the other as well, so keep the range narrow if that matters.

### Mouse Instance expressions

All Mouse Instance numeric controls accept ƒx: Rate, Min distance, Copies / event, Life, Max copies, Scale, Rotation, Position variation, Scale variation and Rotation variation. Offset X and Offset Y each have a separate ƒx control; JSON keeps them in `mouse.offset: [x, y]`, with a number or numeric expression per component. Event, While pressed and source remain selectors.

Formulas resolve when input arrives using the **parent scene's current playback clock**, fps, duration, cycle, document seed and custom variables. This is independent of browser uptime and of each copy's local animation clock. Rate, minimum distance, count and limit are sampled per input event. Birth properties (transform, lifetime and variation) are sampled separately for every generated copy, including copies from the same emission; each stores its own result. Later events reevaluate the configuration and do not change existing copies. Rate and distance formulas are evaluated before throttling input. The player uses the same clock for input sampling and frame rendering, including Infinite mode and finite scene loops.

Example `mouse` configuration:

```json
{
  "event": "click",
  "count": { "$expr": "2 + scene.cycle", "fallback": 2 },
  "lifetime": { "$expr": "scene.custom.life", "fallback": 3 },
  "rotation": { "$expr": "random(-180, 180)", "fallback": 0 },
  "scale": { "$expr": "random(0.5, 1.5, scene.frame + 1000)", "fallback": 1 },
  "offset": [
    { "$expr": "random(-20, 20, scene.frame + 2000)", "fallback": 0 },
    { "$expr": "random(-20, 20, scene.frame + 3000)", "fallback": 0 }
  ]
}
```

Keep finite fallbacks. Invalid formulas use their fallback; invalid non-finite results/fallbacks use safe numeric defaults. Copies per event and Max copies are floored and capped at 50/500, Rate stays within 0.1–120/s, scale stays positive and life/distance/variation distances are non-negative. Scale variation stays within 0–1. A lifetime of zero keeps copies subject to the limit. `random(min, max)` inside Mouse Instance config uses an implicit deterministic birth-index salt, so each copy receives a fresh value, including several copies emitted by one event. Explicit third arguments override that salt: `random(0, 90, scene.cycle)` intentionally shares a value for that cycle; `random(..., scene.frame)` shares a value within the sampled scene frame. Outside Mouse-generated copies, omitted seeds still default to 0 and remain stable. Runtime geometry is still temporary and saved formulas remain intact.

Mouse random example: set Rotation to `random(0, 90)` to give each emitted cross a distinct angle that remains fixed after birth. Replaying the same accepted emission sequence with the same document seed reproduces those values. Other numeric birth properties and custom-variable random formulas evaluated for that config use the same per-copy context.

Mouse Instance also propagates its implicit per-copy random salt into the source object's shapes, effect stacks (including Paint Amount), custom-variable formulas, text expressions and nested source compositions. `random(0, 1)` in a Cross source's Paint `fillAmount` gives each generated copy its own mix amount, stable over its lifetime. Explicit third arguments still override per-copy variation. The source's saved formula and document seed stay unchanged. Generated composition wrappers carry the runtime `composition.randomSalt` context; agents should not add this field to authored scene JSON. Paint Amount mixes the base fill with Paint's fill color, so choose different colors to see variation.

## Color Palette with Mouse Instance

For an exact random color from a list, add **Color** to the Cross/source, set **Mode → palette** and keep **Choose → random**. The Palette section starts with five editable color pickers; use + or × to add/remove colors (at least one remains). Set Target to fill, stroke or both. This replaces the target with one exact palette entry, without blending neighboring colors. Each accepted mouse input picks a new random palette entry; all copies created by that one emission share the pick. The next click may legitimately pick the previous color again. The choice stays stable across frames with the default seed, and the saved source remains unchanged.

```json
{
  "id": "palette-color",
  "type": "color",
  "params": {
    "mode": "palette",
    "palette": ["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff"],
    "paletteMode": "random",
    "seed": 1,
    "target": "fill"
  }
}
```

Palette entries are a non-empty `#rrggbb` array. The document seed, Color's Seed and accepted emission sequence determine the choices reproducibly. Throttled input does not consume a choice. Movement/wheel/other mouse triggers follow the same rule per accepted emission. Source compositions inherit the emission context. A static scene outside Mouse uses the effect's Seed for a stable choice.

For manual/procedural selection, choose **index** and set numeric/ƒx `index`; index 0 is the first entry, fractional values are floored and out-of-range/negative indices wrap. Explicit index mode bypasses automatic per-click selection. Empty/malformed palettes fail validation; runtime rendering safely ignores an empty palette. None/transparent fills are preserved, and stroke targeting follows the existing Color behavior.

**Color → random** remains a different mode: it varies hue/lightness according to Variation rather than restricting the result to the palette. In Mouse Instance it now uses a distinct seed per generated copy, including multiple copies from one click, and retains its color with the default static settings. Use Variation > 0 to see a difference. This per-copy rule applies whether Color is on the generator's own stack or on its source/nested source composition. **Palette** deliberately picks per emission instead.

## Mouse Instance Target area

Mouse Instance's **Target** optionally limits where its input is accepted. Create a rectangle covering the desired part of the scene, select it as Target, and hide it in the layer list. Hidden target geometry still gates clicks, double/right/middle clicks, movement and wheel events in both Play hosts. No Target means the whole SVG canvas. Source (**Of**) and Target are independent references.

Example: an invisible rectangle makes only the left half interactive:

```json
{
  "version": 1,
  "document": { "width": 800, "height": 600 },
  "objects": [
    {
      "kind": "instance", "id": "mouse", "name": "Mouse Instance",
      "of": "cross", "stack": [], "mouse": { "event": "click", "target": "left-half" }
    },
    {
      "kind": "shape", "id": "cross", "name": "Cross", "shape": "cross",
      "params": { "size": 80 }, "visible": false, "stack": []
    },
    {
      "kind": "shape", "id": "left-half", "name": "Left half", "shape": "rectangle",
      "params": { "width": 400, "height": 600 }, "transform": { "x": -200 },
      "visible": false, "stack": []
    }
  ]
}
```

The player tests the target's evaluated closed contours in document coordinates, including transforms, effects and animation, rather than just its bounding box or DOM hit-testing. Fill/stroke color, opacity, visibility and filter extents do not define the area. Target contours respect nonzero/even-odd holes; borders are included. Use a closed shape (a line alone has no interior). A missing/deleted target accepts no input, with a validation warning. Input outside the target does not emit copies, consume palette choices, update the rate/distance gate or suppress browser context-menu/wheel defaults. Full viewport screen transforms still map input into the same scene coordinates.

Set `mouse.target: "<node-id>"` in JSON; the reference belongs to the same scene scope. Direct runtime callers pass the evaluated `DocumentResult` as the sixth argument to `.event(kind, point, monotonicSeconds, buttons?, sceneTime?, document?)`; `createPlayer` supplies the currently displayed document automatically. Input with a target and no geometry context is ignored. Composition extraction checks target references; pasted targets remap when copied alongside their generators.

The Mouse Instance inspector contains its source, target and generation controls; it omits the generic Display, Interactions, Animate, Group/Remove blocks. Use the layer list to toggle/remove the generator. The effect stack remains available; animate or style the source to define what its emitted copies do.

## Mouse output and chained effects

Mouse Instance generates a live collection of placed copies. Its normal modifier stack applies once to that collection, in stack order, after each source copy has evaluated its own geometry/effects/animation. This is a reusable pipeline rather than a Mouse-specific symmetry setting.

For reflection from a left-side Target into the right half, add **Mirror** to Mouse Instance's stack. Choose **Reference → Limit**, **Axis → horizontal**, **Axis at → 1**, **Original → keep**:

```json
{
  "id": "mirror-click-output",
  "type": "mirror",
  "params": { "reference": "left-half", "axis": "horizontal", "position": 1, "original": "keep" }
}
```

Mirror's optional `reference` is a general node parameter: it measures that node's evaluated bounds (including hidden objects) in the effect owner's coordinate space. Position 1 is its right/bottom edge, 0.5 its center. Empty Reference preserves the existing behavior based on the input bounds. Mouse Target gates original input only; reflected output may appear outside it.

Mirror now receives the copies already placed, so it reflects their complete animated results, color and handedness. Stack order matters: Mirror then Transform moves both sides together; Transform then Mirror reflects the moved source result. Chain a second Mirror (vertical) for four-way reflection, or add Color, Clone, deformers and effectors normally. Put per-copy effects/animation on the source; put effects intended for the entire generated result on Mouse's stack. Generator-stack expressions use the parent scene clock; source expressions use each copy's local clock.

The runtime collection has the generator's ID, so references can address its evaluated result. Stable element/emission metadata keeps Color Random choices per birth and Color Palette choices per click when new copies arrive. Mouse limit/lifetime govern source births; geometry produced by downstream Mirror disappears with its source birth. No extra Mouse symmetry options are stored. Generated collections and click history remain temporary in Play; authored JSON keeps the Mouse generator plus ordinary effects.

## Wire view and selection

Press **W** in the editor or either player to switch the evaluated geometry to Wire. The views share body classification, palette and screen-sized hatch patterns: mobile bodies use cyan, fixed bodies use yellow. Wire changes presentation only. Its invisible interaction geometry retains the original fills, stroke widths, opacity and masks, so selecting, dragging and clicking use the same areas as normal rendering. Wire is never saved as scene paint or exported.

Where svertikGL paints (the editor's canvas, Play and the Presenter), Wire is painted by it too, so switching it is immediate (`wireGeometry` of `@svertik/gl`): each shape becomes a line one screen pixel wide in its object's colour (cyan and yellow for physics bodies), without fills, gradients, pictures, filters, masks or blending, and copies drawn together stay one draw. Picking works as outside Wire. The hatching of physics bodies and the Range highlight belong to the SVG view (without WebGPU, or with the SVG renderer). A painter given to `mountCanvas` paints Wire when it has `wire(geo, color, width)`; without it, Wire frames go to SVG.

In the editor, selecting a Range in the stack highlights only the elements that Range affects. Five stable colours distinguish different Ranges, one active highlight at a time; no new random colour is sampled during playback. Switching to an object or a different kind of effect clears the Range highlight. Range preview also works before adding children. View zoom changes pattern scale, not evaluated scene geometry.

In Wire, in the editor and in both players, every visible object with Bones shows its chain (bones and joints, root marked) as it is in that frame, following formulas and playback. The evaluated document gives them as `doc.guides()` (document coordinates; `effectGuides` and `drawGuides` are exported for custom hosts). In the editor, selecting a Bones effect draws its chain as an actuator: drag a joint to turn the bone that ends there (⇧ snaps to 15°); with IK, move Target instead.

## Keep Bounds (deformers that stay in their box)

`keepbounds` (Keep Bounds, menu Deform) holds deformers in its `children` (Twist, Wave, Spherize, Ripple, Bend, Noise…; only deformers) and keeps what they do inside the drawing's box. `mode: "edges"` (default) fades their movement out towards the box, so the outline stays exactly where it was: a Twist turns the middle and leaves the border pinned, a Spherize is a fisheye that never grows past its box. `softness` (0.01–1, default 1) is how much of the way from the outline to the middle that fade takes: 1, smooth all across; low, a hard rim with the deformation in full inside. `mode: "box"` lets them act in full and stretches the result back into the box it had (a Wave whose edges ripple too, still filling the same rectangle). Envelope stays as it is: put Keep Bounds before or after it. The canvas shows the box and, in Edges, the inner box where the deformation is full; its corner handle sets Softness. Each nested deformer keeps its own handles. Deformers that add or drop points (rather than moving each one by where it is) act unfaded. In svertikGL, Edges stays on the GPU (after a Clone or Each, or on a plain shape as the last effect) when every deformer in it is one the GPU does (Spherize, Twist, Cylinder, Wave, Bend, Ripple, Taper, Shear, Compress, Perspective): the shader fades them by the same weight. Box, or any other deformer inside, runs on the CPU. Its presets (Swirl, Hard rim, Fisheye, Pond, Flag) bring the deformer they hold, replacing what was inside.

```json
{ "id": "kb", "type": "keepbounds", "params": { "mode": "edges", "softness": 1 },
  "children": [{ "id": "tw", "type": "twist", "params": { "angle": 140, "radius": 0.8 } }] }
```

## Intersection (effects on the points where paths cross)

`intersection` (Intersection, Effect menu) puts a point on the path wherever it crosses something and applies the deformers in its `children` to those points alone: those that say where any point goes (Transform, Transform 3D, Twist, Bend, Wave, Ripple, Noise, Spherize, Gather, Compress, Taper, Shear, Perspective, Envelope, Cylinder, Fold, Tunnel, Melt, Path Wrap and Bones). Others (Round Corners, Roughen, Morph, colours, filters, effectors) do nothing inside it. The saved Path keeps its own points. `with` says what it crosses:

- `any` (default): itself and every visible object above or below it;
- `itself`: its own paths, with one another and each with itself (overlapping Clone copies and letters too);
- `below`, `above`: the visible objects behind it or in front of it, in other groups and layers too, up to its composition;
- `objects`: those listed in `objects` (ids), hidden ones too.

Crossings are measured on outlines as evaluated, strokes by their centre line. They follow objects that move. `radius` 0 moves each point with its handles; above 0, the path around it goes along, less and less up to that many px. `smooth: false` keeps straight sides straight at radius 0, with a corner at the point. `act: "together"` sends the points through as one drawing (a Transform's scale spreads them from the object's centre); `"each"` sends each crossing apart, around itself, so a turn or a scale there acts on its handles, or on the path within `radius`. `amount` mixes it in.

`moves` (not with `itself`) says which drawings move: `this` (default); `others`, those it crosses, while it stays as it is (a frame with `with: "below"` that passes over a text, a logo and a grid bends each where it cuts them); or `both`, so the paths stay joined at the crossings: one Transform pulls a whole grid of lines by its knots. With `others` and `both` the points are added at the end of the other objects' stacks, and only its crossings with this object count there. Crossings are those of the drawings before this effect, so nothing chases what it has moved; `hide: true` (Hide self, with `others` or `both`) doesn't draw this object, only what it does to the others; avoid two objects that move each other.

The points are drawn on the canvas while the effect, or one inside it, is selected, and for every object in Wire. Up to 4000 crossings are used.

```json
{ "id": "knots", "type": "intersection", "params": { "with": "below", "moves": "both", "radius": 40 },
  "children": [{ "id": "pull", "type": "transform", "params": { "y": { "$expr": "sin(scene.time * 2) * 30", "fallback": 20 } } }] }
```

## Overlap (its object is a lens)

`overlap` (Overlap, Effect menu) goes on the object that passes over the others: the deformers in its `children` (the same ones Intersection takes) act on what those objects have inside its outline, and it stays as it is. `with`: `below` (default), `above`, `any` or `objects` (ids in `objects`), as in Intersection, whose sister it is: Intersection acts on the crossings, Overlap on the area. The deformers measure on the lens's box: a Transform `scale: 1.6` magnifies from its centre, a Twist turns around it. `softness` px fades them out towards the outline, inwards; 0 is a hard edge, where a straight side joins what moved with what didn't. What is moved is not clipped to the lens. `amount` mixes it in.

`act`: `together` (default) acts on the points inside as one drawing, so what crosses the outline is bent and, with Softness, stretched from where it was to where it goes. `each` takes every element (a Clone's copy, a letter, a piece) whose centre is inside as a whole, around itself: a Transform `rotation: 45` turns each cross of a grid in its place, and Softness gives the ones near the outline less. With Transforms only, copies wholly inside or outside stay copies, so a lens moves over thousands of them.

The lens is its filled area (even-odd: a ring has a hole), painted or not, and may be a text or a Clone. `hide: true` (Hide self) doesn't draw it, keeping its frame on the canvas to select and move it; hiding the object itself gives the same picture. It acts at the end of the other objects' stacks, on their outlines; pictures are not warped by it. For colours, or to change the parameters of each copy (a Field holding a Shape), use a Field `shape: "object"` instead.

```json
{ "id": "lens", "type": "overlap", "params": { "with": "below", "softness": 60 },
  "children": [{ "id": "zoom", "type": "transform", "params": { "scale": 1.6 } }] }
```

A glass that follows the pointer in Play: an ellipse with `x`/`y` of `spring(scene.mouse.posX, 0.35, 0.2)` / `scene.mouse.posY`, Overlap with `hide: true` and `softness: 0`, and a Spherize `radius: 0.5` inside (its effect ends at the rim of a round lens by itself). With a Transform whose `x`/`y` are `spring(scene.mouse.velX * 0.12, 0.7, 0.6)` / `velY` and a wide `softness`, the pointer drags what it passes over, which springs back. Use `animation.infinite: true`.

## Texture (procedural patterns on the GPU)

Texture (`texture`, GL menu: shown with svertik → View → GL effects, off by default) paints a procedural pattern inside every filled path, worked out per pixel by svertikGL. `pattern`: `checker` (the first two of `colors`), `noise` (smooth noise across the list as a gradient; `contrast`), `voronoi` (a colour per cell from the list after the first, which draws the edges `edge` px wide; `jitter` 0–1 how irregular the cells are), `stripes` and `rings` (lines a cell apart, across or around the centre, `amount` 0–1 as wide, each band the next colour after the first), `contours` (bands that follow the drawing's outline inwards, `size` px apart and `amount` as wide, the first starting on the outline, each the next colour after the first, as contour lines: on a letter bent by Blob or Noise, the stripes of a psychedelic poster; Warp bends them and Evolution moves them inwards, a whole band each 1; `source`: `distance` (parallel to the outline) or `inflate` (the heights of Relief's Inflate membrane, smooth: a drawing with lobes gives a hill on each, ringed); `levels` (0 = all the way) stops them after so many bands, the rest a flat top in a band's colour; `offset` ([x, y] px) moves each height by its share of it, the outline still and the top the whole offset (a view from aside; animate it); for layers really stacked, each with its own outline and shadow, use Layers and Cast Shadow), `dots` (a dot per cell, `amount` as big, from the colours after the first), `smoke` (layered noise), `marble` (veins), `wood` (growth rings with grain), `strata` (fine lines that follow the level curves of a smooth relief, as agate or layered rock: `lines`, `detail` 0–1 the finest threads, `stretch` 0–1 how drawn out; `size` is how large each curve is, so give it a large one), `caustics` (a net of light, as at the bottom of a pool; `amount` how wide), `glitter` (flakes that catch the light as Evolution goes on; `amount` how many), `bubbles` (Worley cells, dark at their points, `jitter`) or `custom`: `formula`, a ƒx formula giving each pixel a value 0–1 through the colours, with `pixel.x`, `pixel.y` (in cells, after Warp), `pixel.r`, `pixel.a` (polar, radians), `pixel.t` (the Evolution) and `pixel.d` (how far inside the drawing's outline: 0 on it, 1 at the deepest point, as Relief › Inflate measures it: bands of it follow the drawing's shape like contour lines; `floor((pixel.d * 4 + noise2(pixel.x, pixel.y, pixel.t)) * 6) / 6` over colours that alternate, under a Relief, is a shape in lit terraces), the math functions and `noise2(x, y, z?)` (smooth noise over a plane in −1…1; also available in every other formula), `perlin`, `fbm`, `worley` and `cells` (MaterialX's noises from three.js), e.g. `0.5 + 0.5 * sin(pixel.r * 5 - pixel.t * 3 + noise2(pixel.x, pixel.y, pixel.t) * 3)`; each formula is its own shader, built once. `contrast` steepens the value patterns (Noise, Smoke, Marble, Wood, Custom). `warp` (cells, 0 = off) and `warpScale` bend any pattern with noise: a checker or stripes turned liquid. `size` is a cell across in px, with `rotation`, `offset` ([x, y] px) and `seed`; `evolution` makes Noise and Voronoi change in place (animate it, e.g. `{ "$expr": "scene.time * 0.8" }`): numbers are uniforms, so animating them builds nothing again. `mapping`: `local` (the drawing's own frame: the pattern goes along with the shape, and each Clone copy has its own, turning and scaling with it) or `world` (document coordinates: one pattern the shapes are windows on). `colors` takes up to 8 `#rrggbb`. `copyStep` (Per copy, added to `evolution`) makes each copy of the Clone › Each or Morph › Steps before it that much further into the pattern than the one before, in one draw. Open tubes whose colours run inwards: a small grid of Donuts, Morph (`amount: 1`, `steps: 100`) to a hidden larger grid, then Texture `custom`, `mapping: "world"`, `formula: "mod(pixel.a / (2 * pi) + pixel.t, 1)"` (the last colour the same as the first), `copyStep: 0.007`. Morph pairs elements in order, the first with the first; with `steps` between copies of one drawing in one colour it is one draw.

On a single shape it is its own pass; after a Clone, or a Clone › Each, it stays the batch's one draw (put it after the Clone). It is GPU-only: SVG, animated SVG, Lottie and the command line draw the shape's fill colour instead, and the editor's SVG, animated SVG and Lottie exports say so; PNG and MP4 export paint with svertikGL when the canvas does. In the editor its patterns are chosen from a gallery, painted by svertikGL in the effect's own colours; it has no presets. Image Fill has the presets Tiles and Kaleido, whose thumbnails svertikGL paints too when it paints the canvas.

### Relief (light and depth on the GPU)

Feedback (`feedback`, GL menu, a filter) makes the picture keep its history. Each frame, what was painted before is turned `turn` degrees a second, grown `zoom` a second (0.2: 20 % larger; negative, smaller) and moved `drift` px a second, about `center` (a fraction of the document: its middle by default), and fades with `persistence` (the seconds it takes to fade to half); the drawing as it is now goes over it. A dot that moves leaves a trail; a word that stays with Zoom and Turn becomes a tunnel or a vortex. Its area is the whole document (the trails may go anywhere); its state goes on from the frame before, kept in document coordinates (panning or zooming the canvas doesn't move it), so it shows while playing and exporting frame after frame, not in a single-frame render; it runs the same playing backwards; a jump of more than a second (a seek) clears it (`time` follows `scene.time`). Its settings changed with time standing still (while editing) make its history again as if the drawing had stayed as it is for a few seconds, so what they do shows at once. Use it with `animation.infinite: true`. SVG, Lottie and the command line show the drawing as it is.

Relief (`relief`, GL menu) lights what a Texture or Image Fill before it paints as a surface, per pixel in svertikGL. `inflate` (0–3) blows the drawing itself up from its outline as a membrane (a soap film held at the outline: smooth, with no ridge along the middle of a stroke nor creases from its corners), over those or over a plain colour fill: a circle becomes a sphere, a letter or any shape puffs up (at 1 a circle's top is as high as its radius; up to 3 times that); `occlusion` (0–1) darkens it towards the outline, as where rounded things touch; `dome` (0–1) bulges the whole drawing, all its pieces, as one sphere over its box (a disc cut by Voronoi with `inflate` ~0.4: pillows on a ball; not across a Clone's copies, each of which is its own drawing). Both work on single shapes and on a Clone's copies, still one draw. Without Inflate or Occlusion, and with no Texture or Image Fill before it, it does nothing. The height is the pattern's (Voronoi: cells high in the middle, low along their edges; Noise: its value; Checker: squares bevelled at their edges) or the picture's brightness, times `depth` px. `angle` (degrees, where the light comes from, clockwise from the right; default 225, the top left) and `elevation` (1–90°) place the light, which stays put in the document: a copy that turns shows the light moving over its relief. `ambient` (0–1) is how much of the colour shows in shade, `specular` and `roughness` (0–1) the shine (low roughness: a small sharp highlight), `light` its colour. The slope is sampled a pixel away in the pattern or picture (two more samples per pixel, smooth across hard edges) and it stays one draw on a Clone (or Clone › Each). Finish: `reflection` (0–1) mirrors a procedural studio around it (`sky` above, `ground` below, a bright horizon, turned by `envRotation` degrees), more at grazing angles; `metalness` (0–1) makes it metal (the reflection and highlight take its colour, its diffuse light goes); `iridescence` (0–1) adds a thin-film shimmer whose colours follow the slope, `thickness` (0.1–4) shifting them. Parallax: `parallax` (px) shifts the pattern or picture by its height, the high parts against the low, as if seen from `view` (degrees, default 270: from the top); animate `view` for a relief that seems to have real depth (one step: keep it a fraction of the pattern's detail). The geometry stays flat for every other effect. SVG, Lottie and the CLI leave it out. Presets: Stone, Hammered, Emboss, Glossy, Deep, Chrome, Gold, Brushed, Soap, Beetle.

**Height map** (`height: "object"`, `source`: an object's id, `mapping`): the height is that object's brightness (white high; black, or where it draws nothing, 0) instead of the fill's own, so the colour comes from one place and the relief from another. It works over any fill: a Texture, an Image Fill, a gradient, a plain colour. The map may be a picture, a text, a Texture, a gradient or a group, hidden or moving, and it is painted with its own filters (a Blur rounds its edges; it also fades at the map's own border). `mapping: "local"` (default) lays it on the drawing, going along with it: where its Image Fill's picture is (a photo and its height map line up, Scale, Rotation and Repeat included), or else covering the drawing's box without distortion, on each copy of a Clone. `"world"` leaves it where it is in the document, and the drawing is seen passing over it. Parallax and Mirrors follow the map too. It is light only: the outline stays as it is. Particles, Marble, Sand, Swarm and Rope as a map are not simulated there.

**Mirrors** (`tile`, `gap`, `tilt`) cut that surface into flat square tiles, as a disco ball's: each faces as the surface does at its middle and reflects one point of the studio. They need something to reflect: `spots` hangs round lights in it (in the light's colour), over a dark `sky` and `ground`, with `reflection` and `metalness` at 1; turn `envRotation` and they sparkle. The surface is whatever Relief lights: `inflate` (a circle: a ball), `dome`, or the hills of a Texture or a picture with `depth`. Tiles are measured on the drawing, so a Twist, Wave or Spherize after it bends them too (each stays flat), and a Clone's copies scale theirs. Glass with `layout: "blocks"` is the other way to cut a drawing in tiles: a straight grid in front of it, which stays put.

```json
[
  { "id": "hills", "type": "texture", "params": { "pattern": "noise", "size": 170, "colors": ["#f2f3ff", "#f2f3ff"] } },
  { "id": "mirrors", "type": "relief", "params": { "depth": 110, "inflate": 0.25, "ambient": 0.05, "specular": 0, "reflection": 1, "metalness": 1, "sky": "#23252f", "ground": "#020203", "horizon": 0.5, "spots": 110, "tile": 11, "gap": 1.6, "tilt": 0.05, "envRotation": { "$expr": "scene.time * 12", "fallback": 0 } } },
  { "id": "bend", "type": "wave", "params": { "amplitude": 0.05, "wavelength": 0.42, "direction": 90 } }
]
```

### Image Fill: Mapping, Repeat, Rotation

Image Fill (`imagefill`) has `mapping`: `local` (default: the picture stays on the drawing; Crack shards and Voronoi cells share one frame from the original bounds and carry their part as they move, and after a Clone each copy shows the whole picture fitted to the copies' drawing) or `world` (the picture covers the document, which needs a fixed `document`, and the shapes are windows on it, whatever moves them). `rotation` (degrees) turns it about its box's centre. `repeat`: `none`, `repeat` (tiles) or `mirror` (every other tile turned over): drawn by svertikGL, while SVG draws one picture. In svertikGL a Clone (or Clone › Each) with an Image Fill, before or after it, stays one draw.

On a **solid** (a 3D shape, Extrude, Revolve, Inflate, Polyhedron) `local` wraps the picture round the surface, upright and read from outside, and it turns with the solid: once round a ball, a ring or a cylinder (stretched towards a ball's poles, with a seam where it meets itself: turn the solid to put it behind), whole on each side of a cube or a polyhedron, and over the whole front, the back and each side of an Extrude, all the letters of a text sharing one; an Inflate carries it as the flat drawing would. The solid stays whole on the GPU, so Material, Clone 3D, Transform 3D and a 3D camera may follow. `world` or a Blend mode takes it apart into its faces.

## Effect presets and the mesh editor (editor)

Selecting an effect in the editor shows its presets above the parameters (62 effects; also the generator primitives Random wave and Random bars, whose presets keep the object's size, style, seed and clock): live thumbnails of the selected object with each preset applied, drawn on the canvas colour; hovering one plays it (presets may hold `scene.time` formulas), clicking applies it in one undo step. A preset sets its own values and puts the others back to their defaults, keeping the effect's placement and links (centre-like points, node targets, the clock `time`, seeds). Effects whose look lives in fine detail (Halftone, Dithering, Crosshatch, Pixelate, Scanlines, Wave Lines, Grain) show a close-up. Weave's presets only differ on crossing open strokes. **svertik → View → Show presets** hides them. Presets are ordinary parameter values: nothing about them is stored in the scene.

Envelope and Perspective are edited on a picture in the panel: the box at rest, the warped grid the effect makes (Envelope's control net too) and the points to drag (⇧ locks an axis, double-click resets a point); **Show values** lists the numbers. Point handles there and on the canvas turn into diamonds when animated (filled where there is a key at the playhead); Alt+click a point to add or remove a key.

## Working with an AI agent from the editor

**svertik menu → Copy for AI agent** copies a ready prompt for any agent (a chat, Claude Code, Cursor…): what svertik is, links to this guide and the effect reference, what is selected (so "this" in a request means it), the scene as JSON, and a place for the request (left empty, the scene's notes are the request). Without scene notes, it asks the agent to ask first what the scene is for and to keep the answer as notes. Long embedded data (imported SVG markup, images) travels as short `svertik:kept:N` stand-ins, restored when the answer comes back. Paste the agent's answer anywhere in the editor (not in a text field): the scene in it — the whole text, a JSON code block, or the outermost braces — is validated and applied as one undo step. If it doesn't validate, nothing changes and a message asking the agent to fix the listed errors goes to the clipboard.

Fill and stroke on the rail also offer **None** (a white square crossed by a red line), which turns them off while keeping their colour, and a swap button (**⇧X**) that exchanges fill and stroke.

## Manual Path primitive (0.0.4)

`shape: "path"` stores editable source contours in `params.contours`. Each contour has `closed: boolean` and `points`, with each point storing `point: [x, y]`, `in: [dx, dy]`, `out: [dx, dy]`, and `mode: "corner" | "free" | "smooth" | "symmetric"`. Handles are offsets from their anchor in local pixels. Corner removes handles; Free moves them independently; Smooth links their angle while retaining separate lengths; Symmetric links angle and length. Multiple contours share the shape's fill/stroke and procedural stack.

Path coordinates have a stable local origin `[0, 0]`; editing a point does not recenter the source. With the default transform pivot, rotation/scale use that origin, so unchanged points stay put when editing transformed paths. Explicit user pivots keep their existing fractional-bounds meaning. Effects continue to operate on the updated source; editing does not bake the result.

In the editor, use Path (pencil) to click corners or drag symmetric Bézier handles. Enter or double-click finishes an open path; click its first anchor to close a path of at least three points. Use **Edit points (N)** below the object selector, then click a Path, or double-click an existing Path/press Enter to edit. Drag anchors and handles; Alt-drag a handle breaks linkage and Shift constrains the drag to an axis. The toolbar switches node modes, adds points or contours, toggles closure and removes points. Double-click a source segment to insert a node using exact cubic subdivision. Arrow keys move the selected anchor (Shift: ten pixels); Delete removes it; Escape/Enter, the close icon, another tool or a double-click on empty canvas exits. The Path toolbar is centered below the canvas selection and fits its icon controls. Each completed drag is one undoable edit.

### Text editing (0.0.4)

Ordinary text is edited on the canvas by double-click or Enter. The inspector groups typography (font, weight, italic, size), Text layout (align, tracking, line height, anchor), and Dynamic text. It has no content textarea. **Text ƒx** opens a resizable lower panel with a template editor, insertion presets, expression tips and the same text zoom/copy/maximize controls as Notes. Convert to plain text freezes the evaluated template at the current editor time, keeps its evaluated anchor and supports Undo. The Clock preset runs on real local time in Play and displays `00:00:00` in the canvas/headless exports. A text containing `{{…}}` opens that panel on double-click/Enter and shows a green ƒx badge outside the upper-right corner of its selection. Dynamic text's **Update rate** is the last property, under Text playback.

#### Path point selection and animation

The Edit points tool uses its own cursor. Drag empty canvas to marquee-select source anchors; Shift extends the selection, and Shift-click toggles individual anchors. Dragging a selected anchor moves the selected anchors together; arrow keys and point-mode controls affect the selection. These gestures do not move/select whole objects. Double-click a segment's widened hit area to insert a point without changing its cubic geometry. The overlay follows canvas resize, panel changes, zoom and pan.

**Alt/Option-click an anchor** adds or replaces its position keyframe at the current timeline time. It does not drag the point or remove an existing key. Change time, move a point, then Alt-click again to author another position; moving a point at an existing key updates that key. Keyed anchors are marked on the canvas and their tracks are named Point N → Position. Position keys interpolate as `[x, y]` pairs before the procedural effect stack.

Animated points have an optional stable `id` (unique within their Path). A normal shape track targets `param: "point:<id>:point"`; `:in` and `:out` address handle offsets for headless authoring. Inserting a point does not retarget existing animation. Removing a keyed anchor removes its tracks in the editor; Undo restores geometry and keys together.

## Random Instance

**Utils → Random Instance** creates a live instance with several source objects. The current selection
becomes its initial Targets; use the inspector target picker to add or remove sources, including hidden
masters. Each source keeps its geometry, paint and effect stack. Its placement is omitted, as for Instance.

Add **Clone → Grid** (or Radial, Linear or Object) to distribute independently selected sources.
A **Clone 3D** does the same in space: each copy one of the targets, centred on its place and spaced by the
smallest of them, so none overlaps another; solid targets (3D shapes, Extrude…) stay solids, one draw each on the GPU.
With several targets they are all seen by the Clone 3D's own Rotate X, Y and Z (one camera for all), and a Gravity
after it drops them together in 3D, each copy a body of its own solid.
Selection has equal probability, allows repetitions, and stays stable across animation frames. **Seed**
reshuffles it and accepts numeric expressions. Without Clone, the utility draws one selected source.
The first enabled Clone selects sources; later Clone effects duplicate that resulting collection.
Effects before that Clone process each selected source; effects afterwards process the collection.
Grid spacing uses the initially selected source's bounds; sources keep their own sizes and are centred
on their cells. With the Clone's **Cell → Fixed**, the cells have a size of their own (`cellSize`, px) and
each copy is fitted into its cell by its own box (`cellFit`: `contain`, `cover`, `stretch` or `none`), so the
grid stays the same whichever sources are drawn (`{ "cell": "fixed", "cellSize": [140, 44], "cellFit": "contain" }`). Missing sources are skipped; no valid sources, or a cyclic dependency, draws nothing.

The JSON representation extends the existing instance node:

```json
{
  "kind": "instance", "id": "mix", "name": "Random Instance", "of": "",
  "random": { "targets": ["star", "circle", "letter"], "seed": 7 },
  "stack": [
    { "id": "mix-grid", "type": "clone", "params": { "columns": 8, "rows": 6 } }
  ]
}
```

All targets belong to the same scene scope. Duplicating or creating a composition preserves/remaps
these references. A Mouse Instance can use Random Instance as its source: each birth chooses a stable,
independent source (and, with Clone, a new distribution). Authored JSON remains unchanged.

## Instances with their own values

An object's `props` are its own parameters. Each is a number, a formula or a number with a range, written as the
document's variables are: `{ "value": 40, "min": 10, "max": 200, "step": 1, "label": "Size", "unit": "px" }`. The
object's own formulas read them as `props.name` (shape values, placement, opacity and effects, nested ones and Each
included), and so do its descendants'.

An instance that gives values for props its source declares draws the source **made again with those values**:

```json
{ "kind": "shape", "id": "dot", "name": "Dot", "shape": "ellipse", "visible": false,
  "props": { "size": { "value": 40, "min": 10, "max": 200 }, "copies": 3 },
  "params": { "width": { "$expr": "props.size", "fallback": 40 }, "height": { "$expr": "props.size", "fallback": 40 } },
  "stack": [{ "id": "c", "type": "clone", "params": { "mode": "linear", "count": { "$expr": "props.copies", "fallback": 3 } } }] },
{ "kind": "instance", "id": "big", "name": "Big", "of": "dot", "props": { "size": 120, "copies": 7 }, "stack": [] }
```

- Only names the source declares count; what the instance doesn't give stays as the source has it. The instance's
  values may be formulas (evaluated where the instance is), and its own placement and effects come on top as always.
- The source's formulas are evaluated for that instance where the instance is in the tree (its parent's values are
  what `props.rotation` and the like read).
- For many variations from one number, declare a `seed` and derive the rest:
  `random(lo, hi, props.seed * 100 + k)`, with a different `k` per value. Two instances with the same seed are equal.
- Cost: each instance with values of its own runs the source's stack once more (in svertikGL it keeps a batch of
  its own). An instance without them shares what the source made. A hidden source that only has such instances
  costs next to nothing.
- Values are numeric. Mouse Instances and Random Instances don't take them. Compositions keep their own scope.
- Editor: the object's **Props** section (ranges with the slider button), and on an instance **Props of <original>**,
  one field per declared prop (the name lights up when the instance has its own value; the arrow goes back to the
  original's).

## Kernels (Rust, WebAssembly)

The engine's heaviest calculations have a Rust version, compiled to one WebAssembly module (`packages/kernels`,
built with `./packages/kernels/build.sh` into `packages/engine/src/kernels/`): Metaball's field, and the boolean
operations (union, intersection, difference, xor) that everything that cuts surfaces goes through: Mask, Boolean,
Damage, Crack, Voronoi, Partition, Mosaic, Radial Cut, the Glitch effects, and the outlines Gravity and Physics
give their bodies. The editor loads it as it starts, the CLI always, and `prepareScene` (Play, the web player)
when the scene has one of those effects, so a scene without them downloads nothing more.

- **In your own code**: `await initKernels()` once, before evaluating (it is exported by `@svertik/engine` and
  `@svertik/engine/player`). Without it the engine uses its TypeScript versions and the scene still draws.
- **Not the same points**: Metaball gives exactly what its TypeScript version gives. The boolean operations are
  another algorithm (the `i_overlay` crate in place of `polygon-clipping`): the same surfaces, but their rings
  start elsewhere and come in another order, and where torn edges cross over themselves the slivers left
  (a few px² at most) may not be the same ones. What depends on the order of the pieces (which shard an
  Explosion sends where) therefore differs between an engine with the kernels and one without: load them
  wherever the scene has to look as it does in the editor.
- **Cost**: with the CPU slowed five times, a Glitch title goes from 35 to 58 fps and Damage's cut takes less than
  half. The module is about 90 KB gzipped.
- `KERNELS=1 pnpm --filter @svertik/engine test` runs the engine's tests with the kernels loaded.

## svertikGL: painting with the GPU

Play (the Play page, shared links and the editor's Play) paints with **svertikGL** where the browser has WebGPU:
the same engine evaluates the scene and the GPU draws it (three.js `WebGPURenderer`, package `@svertik/gl`).
Nothing changes in the scene: there is no GL field in `SceneV1` and nothing to author. The editor's canvas, the CLI
and every export (SVG, PNG, frames, video, Lottie, Web) stay on the CPU engine and SVG.

- **Choosing the renderer**: the Play debug panel offers GL and SVG (kept in the browser), and `?renderer=gl|svg`
  in the address overrides it. svertikGL is WebGPU only: without it Play paints as SVG, whatever is asked.
- **What it draws**: fills (nonzero and evenodd), strokes (dashed too), gradients, the ten filters as its own shaders, masks,
  images and Image Fill, and the fifteen blend modes. It looks like SVG, not pixel for pixel: Grain's stipple uses
  another noise, and color-dodge follows the specification where Chrome's SVG doesn't.
- **Copies in one draw**: what makes it fast. These stay on the GPU with thousands of copies, moving each frame:
  - a Clone (Grid, Radial, Linear, Object) of a shape, of text or on a group's stack, up to 16 drawings per copy;
  - Each with Transform (uniform scale), one Noise, Color, Opacity and Shape nested in it;
  - Color, Opacity, Tint and Paint after them;
  - the point deformers after them, or on a shape of its own: Spherize, Twist, Cylinder, Wave, Bend, Ripple, Taper,
    Shear, Compress, Perspective;
  - Event › Sound on those copies;
  - copies with a picture or Texture that Object Fill, Physics or Gravity place and move: one draw per drawing,
    built once, even where copies of different drawings overlap (opaque fills without a stroke: each copy at its
    own depth, so the nearer ones cover the others as in SVG).
- **What goes copy by copy** (correct, only slower): a Gradient, Feather or Image Fill after a Clone, copies with
  unequal opacities, more than 16 drawings per copy, a Random Instance without Each, a stroke added to stretched
  copies, an object another one reads (`node` / `nodes` parameters) or uses as a mask. Where copies of different
  drawings overlap in an Each over a Random Instance, the order may differ from the engine's.
- **Known limits**: a line folded onto itself by an extreme deformer has no round join at the fold; remote images
  need CORS; the first second can stutter while shaders compile.

For a scene that must run on phones, prefer one Clone with Each over hundreds of separate objects: 3,200 animated
copies are a single draw, while each separate object costs its own evaluation and draw.

**What keeps an Each one draw.** Nested in it: Transform (Scale X and Scale Y too), one Noise, one Transform 3D,
Opacity, Shape (values that only stretch the drawing) and Color (fixed values, a palette by a formula's `index`, or
Shift with formulas for `hue`, `saturation` and `lightness`). Strokes keep their width on copies that are stretched
or tilted, as long as the drawing has round joins (the default) or no corners; with mitre or bevel joins those
copies go back to the engine. A Color before the Each (a Gradient along the Clone's copies) and Color, Opacity,
Tint or Paint after it keep the draw as well, and so does a group around the object whose own stack is only filters
or a mask (Grain, Blur over all of it). What sends the copies back to the CPU: any other effect nested in the Each
or after it, a formula the shader can't run (`smooth`, `spring`), a Transform that stretches after a Noise, or
another object reading the copies. Screen as the object's blend mode is the GPU's own blending there: every copy adds its light to what is already painted, the copies of its own object included (SVG blends the object as a whole, so its own lines don't brighten each other), at no extra cost. Any other blend mode keeps the draw but costs a full pass per object.

After a Swarm on the GPU, two effects stay there with it. A **Color › Field** (up to 8 points) colours each copy in the shader by where the simulation has it now. An **Arrange** (alone, or alone in a Stagger or a Range, with `resize: false`) takes each copy from where it flies to its counterpart in the other object, as far as its Amount or the weight says, and back when that goes down again: the engine only says where each counterpart is and how much of the way each copy goes. A Color › Field after that Arrange colours by where the copy ends up. For a flock that writes a word, the Arrange's target is a hidden Clone (`mode: "object"`, `place: "inside"`) of a hidden text, with as many copies as the flock. A Field as the effector, or Arrange with Resize, need each copy's place on the CPU and bring the simulation back to it.

**Rope** after a Clone of open, stroked paths (a line, an arc) runs on the GPU too: each copy is a chain simulated in a compute shader (the engine's own steps, one rope per invocation) and drawn there as a ribbon along the curve through its nodes, with its edge faded by coverage so hundreds of thin strands side by side make no moiré. A Wind between the Clone and the Rope blows them (one Wind; its Direction may be a formula). Six hundred strands of 28 links keep 60 fps with the CPU slowed five times. Dashes and round caps are worked out per pixel there (a dash of almost 0 with a gap and round caps: a string of beads; a gap as long as the line and a thick stroke: one dot at its start). Not there: a fill, closed paths, an Each before the Rope (the engine's shapes then). An **Ends** after that Rope keeps its dots there too: one draw more, a disc where each rope's end is now.
