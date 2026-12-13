# Colorize

`type: "colorize"` · Style: changes colours or paint, not the geometry. · Editor menu: **Filters**.

The picture in one Color, each pixel as light as it was; Amount is how much of the way. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `amount` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `color` | color | `"#e0a060"` | #rrggbb |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "colorize-1",
  "type": "colorize",
  "params": {
    "amount": 1,
    "color": "#e0a060"
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
