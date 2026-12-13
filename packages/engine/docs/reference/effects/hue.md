# Hue

`type: "hue"` · Style: changes colours or paint, not the geometry. · Editor menu: **Filters**.

Turns every colour around the colour wheel by Angle. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `angle` | angle | `90` | degrees |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "hue-1",
  "type": "hue",
  "params": {
    "angle": 90
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
