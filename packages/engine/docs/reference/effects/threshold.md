# Threshold

`type: "threshold"` · Style: changes colours or paint, not the geometry. · Editor menu: **Filters**.

Black and white only: white where the pixel is lighter than Level. Applied last; a second one replaces the first. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `level` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "threshold-1",
  "type": "threshold",
  "params": {
    "level": 0.5
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
