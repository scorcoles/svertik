# Vibrance

`type: "vibrance"` · Style: changes colours or paint, not the geometry. · Editor menu: **Filters**.

Saturates the dull colours more than the vivid ones, so skin doesn't overdo it. Applied after the colour adjustments; SVG draws it as a plain saturation. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `amount` | number | `0.5` | min -1, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "vibrance-1",
  "type": "vibrance",
  "params": {
    "amount": 0.5
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
