# Cast Shadow

`type: "castshadow"` · Style: changes colours or paint, not the geometry. · Editor menu: **Style**.

Each element (Clone copy, letter, Layers' layer, piece) casts its own soft shadow, drawn just behind it: over the elements before it and under itself. In a stack each layer shades the ones below, and where several are close the shadows add up and the crevices darken. Offset moves the shadow (px), Softness is how far it fades past the outline (px), in Color at Opacity. Made of vectors (the outline, then outlines further out, fainter and fainter, as Feather › Contour), so it exports as it looks; unlike the Shadow filter, which shades the whole drawing at once.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `offset` | point | `[0,8]` | [x, y], px | unit: px |
| `softness` | number | `10` | min 0, max 100, step 0.5 | unit: px |
| `color` | color | `"#000000"` | #rrggbb |  |
| `opacity` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "castshadow-1",
  "type": "castshadow",
  "params": {
    "offset": [
      0,
      8
    ],
    "softness": 10,
    "color": "#000000",
    "opacity": 0.5
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
