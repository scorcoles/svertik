# Boolean

`type: "boolean"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Deform**.

Boolean operations between elements (a group's children, a Clone's copies…): union, subtract (the front ones cut the back one), intersect or exclude. Curves are approximated with straight segments. Union's Bridge (px) also joins elements less than twice that far apart, with joins rounded to that radius, their outer corners kept as they were: a grid of squares fused at the corners.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `mode` | enum | `"union"` | `union`, `subtract`, `intersect`, `exclude` | not animatable |
| `bridge` | number | `0` | min 0, max 200, step 0.5 | unit: px; only when `mode` is `union` |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "boolean-1",
  "type": "boolean",
  "params": {
    "mode": "union",
    "bridge": 0
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
