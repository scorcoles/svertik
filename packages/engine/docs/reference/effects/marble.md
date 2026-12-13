# Marble

`type: "marble"` · Deformer: moves the points of the drawing. · Editor menu: **GL**.

Marble: the fill becomes inks of Colors in a liquid held inside the outline, simulated on the GPU (svertikGL) from frame to frame: slow eddies stir it (Speed, Eddy size, Change, Vorticity), Drops of the inks fall in and spread, Detail darkens the threads where inks meet and Shine lights it as wet. Use it with Infinite time; SVG paints the first colour.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `colors` | palette | `["#ffd21f","#ff6a1a","#e3170f","#22d65e","#1f6bff"]` | non-empty array of #rrggbb colors | not animatable |
| `speed` | number | `80` | min 0, max 1000, step 1 | unit: px/s |
| `eddy` | number | `160` | min 4, max 2000, step 1 | unit: px; label: Eddy size |
| `change` | number | `0.15` | min 0, max 3, step 0.01 | unit: 1/s |
| `vorticity` | number | `1.5` | min 0, max 6, step 0.01 |  |
| `drops` | number | `0.6` | min 0, max 20, step 0.05 | unit: /s; group: Drops |
| `dropSize` | number | `50` | min 1, max 1000, step 1 | unit: px; group: Drops; label: Drop size |
| `detail` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Look |
| `shine` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Look |
| `resolution` | number | `384` | min 64, max 768, step 1 | not animatable; group: Look |
| `time` | number | `0` | min 0, step 0.01 | left out, it follows `scene.time`; label: Time (s) |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "marble-1",
  "type": "marble",
  "params": {
    "colors": [
      "#ffd21f",
      "#ff6a1a",
      "#e3170f",
      "#22d65e",
      "#1f6bff"
    ],
    "speed": 80,
    "eddy": 160,
    "change": 0.15,
    "vorticity": 1.5,
    "drops": 0.6,
    "dropSize": 50,
    "detail": 0.5,
    "shine": 0.5,
    "resolution": 384,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    },
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
