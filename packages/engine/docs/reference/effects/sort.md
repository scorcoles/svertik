# Sort

`type: "sort"` · Deformer: moves the points of the drawing. · Editor menu: **Repeat**.

Draws the elements (Clone copies, letters, pieces…) in the order of By, a formula of the element, the highest in front (Reverse: the lowest): -element.distance puts the middle in front, element.y the lower ones. Equal values keep their order; what follows sees the elements numbered in the new order.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `by` | number | `0` | step 0.01 |  |
| `reverse` | boolean | `false` |  | not animatable |
| `seed` | seed | `1` | integer | label: Random seed |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "sort-1",
  "type": "sort",
  "params": {
    "by": 0,
    "reverse": false,
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
