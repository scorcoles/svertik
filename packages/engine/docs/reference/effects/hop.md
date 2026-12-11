# Hop

`type: "hop"` · Deformer: moves the points of the drawing. · Editor menu: **Motion**.

Moves the elements of a grid (Clone grid copies, Mosaic tiles) to neighbouring cells, where they stay: every Interval a Share of them sets off in a random direction (Directions: straight, diagonal or all) up to Steps cells, never off the grid (Free cells only: never two in one cell), and gets there in Travel seconds along its Ease. The same time always gives the same picture. A Clone per layer, each with its own Hop and Seed, makes layers that rearrange on their own.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `interval` | number | `1` | min 0.05, max 20, step 0.05 | unit: s |
| `travel` | number | `0.5` | min 0, max 20, step 0.05 | unit: s |
| `ease` | enum | `"ease-in-out"` | `linear`, `ease-in`, `ease-out`, `ease-in-out`, `expo-in`, `expo-out`, `back-in`, `back-out`, `elastic-in`, `elastic-out`, `bounce-in`, `bounce-out` | not animatable |
| `share` | number | `0.2` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `directions` | enum | `"straight"` | `straight`, `diagonal`, `all` | not animatable |
| `steps` | number | `1` | min 1, max 16, step 1 |  |
| `free` | boolean | `false` |  | not animatable; label: Free cells only |
| `time` | number | `0` | min 0, step 0.01 | unit: s; left out, it follows `scene.time` |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "hop-1",
  "type": "hop",
  "params": {
    "interval": 1,
    "travel": 0.5,
    "ease": "ease-in-out",
    "share": 0.2,
    "directions": "straight",
    "steps": 1,
    "free": false,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    },
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
