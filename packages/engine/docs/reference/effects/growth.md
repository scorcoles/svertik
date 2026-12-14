# Growth

`type: "growth"` · Deformer: moves the points of the drawing. · Editor menu: **GL**.

Growth (differential growth): the drawing's lines grow, worked out on the GPU (svertikGL) from frame to frame. Points Spacing px apart along every path push away the points near them (closer than twice Spacing, of the same line or another), keep their neighbours Spacing away and, with Smooth, the line straight between them; where a piece grows longer than Spacing and a half, a point is put in its middle. The line gets longer and, with little room, folds into meanders, as coral, brains or lettuce leaves. Speed: how fast; Inside (another object, it may be hidden): the lines stay within it; Max points: where it stops growing. Seed: the small irregularity it starts from. Drawn as the stroke (or, without one, the fill colour as a line). Use it with Infinite time. Without the GPU, the drawing as it is.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `spacing` | number | `6` | min 1, max 100, step 0.5 | unit: px; not animatable |
| `speed` | number | `1` | min 0, max 10, step 0.05 |  |
| `smooth` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `within` | node | `""` | id of another node | not animatable; label: Inside |
| `points` | number | `20000` | min 100, max 200000, step 100 | not animatable; label: Max points |
| `time` | number | `0` | min 0, step 0.01 | left out, it follows `scene.time`; label: Time (s) |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "growth-1",
  "type": "growth",
  "params": {
    "spacing": 6,
    "speed": 1,
    "smooth": 0.5,
    "within": "",
    "points": 20000,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    },
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
