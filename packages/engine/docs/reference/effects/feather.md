# Feather

`type: "feather"` · Style: changes colours or paint, not the geometry. · Editor menu: **Style**.

Softens a solid fill outwards from its edge, keeping it solid inside, with vectors (no raster filter). Contour: the fade follows the real outline of each separate piece (every blob of a Metaball), as Bands outlines further and further out, more and more transparent. Radial: one native radial gradient from the centre of the whole drawing (a text's whole word, a Clone's whole set); inside an Each, each element gets its own, much lighter for hundreds of round copies (dots, particles).

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `mode` | enum | `"contour"` | `contour`, `radial` | not animatable |
| `softness` | number | `0.2` | min 0, max 0.6, step 0.01 | fraction of the drawing size |
| `bands` | number | `12` | min 3, max 32, step 1 | not animatable; only when `mode` is `contour` |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "feather-1",
  "type": "feather",
  "params": {
    "mode": "contour",
    "softness": 0.2,
    "bands": 12
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
