# Keep

`type: "keep"` · Deformer: moves the points of the drawing. · Editor menu: **Repeat**.

Leaves only the elements (Clone copies, letters, pieces, tiles…) where Where gives more than 0, a formula of the element: 1 - step(0.7, element.distance) cuts a grid to a disc, step(0.5, element.random) leaves about half. The others are gone for what follows, which counts only those left (unlike Each’s Where, which only leaves them out of its own effects).

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `where` | number | `1` | step 1 |  |
| `seed` | seed | `1` | integer | label: Random seed |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "keep-1",
  "type": "keep",
  "params": {
    "where": 1,
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
