# Keep Bounds

`type: "keepbounds"` · Deformer: moves the points of the drawing. · Editor menu: **Deform**.

Keeps the deformers nested in it inside the drawing’s box: Edges fades them out towards the outline, so it stays in place; Box stretches the result back into its box.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `mode` | enum | `"edges"` | `edges`, `box` | not animatable; label: Keep |
| `softness` | number | `1` | min 0.01, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `mode` is `edges` |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "keepbounds-1",
  "type": "keepbounds",
  "params": {
    "mode": "edges",
    "softness": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
