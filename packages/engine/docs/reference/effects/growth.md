# Growth

`type: "growth"` · Deformer: moves the points of the drawing. · Editor menu: **GL**.

Growth (differential growth): a line grows inside the drawing, worked out on the GPU (svertikGL) from frame to frame. It starts as a small ring of Size px at At (a point of the drawing's box), or with Start › Outline as the drawing's own lines; with Inside itself it never leaves the drawing (its closed shapes). Points Spacing px apart along it push away the points near them (closer than twice Spacing, of the same line or another), keep their neighbours Spacing away and, with Smooth, the line straight between them; new points keep appearing along it where it isn't squeezed (and in the middle of any piece longer than Spacing and a half), each needing room. The line gets longer and, with little room, folds into meanders, as coral, brains or lettuce leaves. Speed: how fast; Max points: where it stops growing; Seed: the small irregularity it starts from. Map (another object, it may be hidden or move): its brightness sets the size where it is, Spacing on black and Spacing on map on white (finer or coarser folds there); with Only on map the line grows only where the map isn't black, slower the darker it is, so it goes where the map leads it. Drawn in the stroke (or, without one, the fill colour as a line); the drawing itself isn't drawn. Use it with Infinite time. Without the GPU, the drawing as it is.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `spacing` | number | `6` | min 1, max 100, step 0.5 | unit: px; not animatable |
| `speed` | number | `1` | min 0, max 10, step 0.05 |  |
| `smooth` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `start` | enum | `"point"` | `point`, `outline` | not animatable |
| `at` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | not animatable; only when `start` is `point` |
| `size` | number | `20` | min 1, max 2000, step 1 | unit: px; not animatable; only when `start` is `point` |
| `contain` | boolean | `true` |  | not animatable; label: Inside itself |
| `map` | node | `""` | id of another node | not animatable |
| `mapSpacing` | number | `2` | min 0.5, max 100, step 0.5 | unit: px; not animatable; label: Spacing on map |
| `only` | boolean | `false` |  | not animatable; label: Only on map |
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
    "start": "point",
    "at": [
      0.5,
      0.5
    ],
    "size": 20,
    "contain": true,
    "map": "",
    "mapSpacing": 2,
    "only": false,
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
