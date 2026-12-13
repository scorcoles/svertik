# Gamma

`type: "gamma"` · Style: changes colours or paint, not the geometry. · Editor menu: **Filters**.

Bends the tones: above 1 lighter mid tones, below 1 darker; black and white stay. Applied before the colour adjustments. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `gamma` | number | `1.4` | min 0.2, max 5, step 0.01 |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "gamma-1",
  "type": "gamma",
  "params": {
    "gamma": 1.4
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
