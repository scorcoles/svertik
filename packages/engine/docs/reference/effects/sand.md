# Sand

`type: "sand"` · Deformer: moves the points of the drawing. · Editor menu: **GL**.

Sand: sand poured from Drop height px above the drawing fills it up, worked out on the GPU (svertikGL) from frame to frame: the grains fall at Fall speed through everything and settle inside the drawing, on its bottom edges or on the sand already there, in all its parts at once, sliding off each other until it is full; then they fall past it and are lost. Pour: how much of the stream rains (animate it to 0 to stop); Stream width (px, 0: the drawing's whole width) at Stream at across it. Grain: their size; Shade: how much their shades vary. Coloring: One, all the drawing's fill colour; Random, each grain one of Colors; Layers, Colors in turn, a new one every Layer time seconds of pouring (bands, as sand art in a bottle). Grain shape: another object (it may be hidden) whose drawing each grain takes, turned at random as Turn says. Heap: each grain strays from its place and grows at random, over its neighbours, so they lie in a heap rather than a grid. Only the sand settled in the drawing is painted (Falling grains: the rain too), in its fill colour. An Explosion right after it throws its grains one by one (animate its Amount); one before it moves the pieces, and the sand spills from them and fills them where they go. Any other effect after it but filters leaves the drawing plain. Use it with Infinite time; SVG draws the drawing as it is.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `pour` | number | `0.3` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `width` | number | `0` | min 0, max 5000, step 1 | unit: px; label: Stream width |
| `at` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); label: Stream at |
| `drop` | number | `300` | min 0, max 5000, step 1 | unit: px; not animatable; label: Drop height |
| `speed` | number | `500` | min 10, max 5000, step 1 | unit: px/s; label: Fall speed |
| `grain` | number | `3` | min 1, max 40, step 0.5 | unit: px; not animatable |
| `shade` | number | `0.35` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `coloring` | enum | `"one"` | `one`, `random`, `layers` | not animatable |
| `colors` | palette | `["#e9cf9b","#c9773c","#8f3d2c","#f4ead2"]` | non-empty array of #rrggbb colors | not animatable; only when `coloring` is `random` or `layers` |
| `period` | number | `2` | min 0.1, max 10, step 0.05 | unit: s; only when `coloring` is `layers`; label: Layer time |
| `grainShape` | node | `""` | id of another node | label: Grain shape |
| `spin` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); label: Turn |
| `heap` | number | `0.6` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `falling` | boolean | `false` |  | not animatable; label: Falling grains |
| `time` | number | `0` | min 0, step 0.01 | left out, it follows `scene.time`; label: Time (s) |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "sand-1",
  "type": "sand",
  "params": {
    "pour": 0.3,
    "width": 0,
    "at": 0.5,
    "drop": 300,
    "speed": 500,
    "grain": 3,
    "shade": 0.35,
    "coloring": "one",
    "colors": [
      "#e9cf9b",
      "#c9773c",
      "#8f3d2c",
      "#f4ead2"
    ],
    "period": 2,
    "grainShape": "",
    "spin": 1,
    "heap": 0.6,
    "falling": false,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    },
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
