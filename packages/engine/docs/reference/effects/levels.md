# Levels

`type: "levels"` · Style: changes colours or paint, not the geometry. · Editor menu: **Filters**.

Stretches the tones: Black point becomes black and White point white, the rest spread between them. An image adjustment (Filters › Image adjustments): only on images, cheap on the GPU and in SVG, and it adds up with the others in the stack's order.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `black` | number | `0.1` | min 0, max 0.95, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); label: Black point |
| `white` | number | `0.9` | min 0.05, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); label: White point |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "levels-1",
  "type": "levels",
  "params": {
    "black": 0.1,
    "white": 0.9
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
