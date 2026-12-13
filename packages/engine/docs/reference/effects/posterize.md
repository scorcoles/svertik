# Posterize

`type: "posterize"` · Style: changes colours or paint, not the geometry. · Editor menu: **Filters**.

Few tones: each channel cut into Levels steps. Applied after the colour adjustments; a second one replaces the first. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `levels` | number | `4` | min 2, max 16, step 1 |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "posterize-1",
  "type": "posterize",
  "params": {
    "levels": 4
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
