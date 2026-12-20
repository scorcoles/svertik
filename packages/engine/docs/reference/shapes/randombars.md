# Random bars

Primitive · `shape: "randombars"`.

An autonomous seeded signal drawn as vertical bars extending from a horizontal centreline. Bar heights and directions refresh at the selected update rate.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `width` | number | `900` | min 1, step 1 | unit: px; group: Generator |
| `height` | number | `360` | min 1, step 1 | unit: px; group: Generator |
| `bars` | number | `72` | min 4, max 500, step 1 | group: Generator |
| `amplitude` | number | `0.9` | min 0, max 1, step 0.01 | group: Generator |
| `gap` | number | `0.24` | min 0, max 0.9, step 0.01 | group: Generator |
| `direction` | enum | `"both"` | `both`, `top`, `bottom` | group: Generator |
| `seed` | seed | `1` | integer | group: Generator |
| `time` | number | `0` | min 0, max 3600, step 0.01 | group: Generator |
| `fps` | number | `12` | min 1, max 60, step 1 | group: Generator; label: Update rate |
| `fill` | boolean | `true` |  | not animatable; group: Style |
| `fillColor` | color | `"#d9d9d9"` | #rrggbb | group: Style; label: Fill color |

Parameters can be animated with a track `{ on: "shape", param: "<name>" }`.

## In a scene

```json
{
  "kind": "shape",
  "id": "randombars-1",
  "name": "Random bars",
  "shape": "randombars",
  "params": {
    "width": 900,
    "height": 360,
    "bars": 72,
    "amplitude": 0.9,
    "gap": 0.24,
    "direction": "both",
    "seed": 1,
    "time": 0,
    "fps": 12,
    "fill": true,
    "fillColor": "#d9d9d9"
  },
  "stack": [],
  "transform": {
    "x": 0,
    "y": 0
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
