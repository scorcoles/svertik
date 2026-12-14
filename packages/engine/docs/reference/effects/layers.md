# Layers

`type: "layers"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Repeat**.

Cuts the drawing into a stack of layers, one inside the other: the drawing itself at the bottom, then the part of it at least Step px in, twice that, and so on. Source Distance: outlines parallel to it (a word becomes terraces of itself); Inflate: the drawing blown up as Relief's Inflate membrane and cut at heights Step px apart (smooth hills, one on each lobe: join shapes with Metaball first). Count stops them after so many (0: as many as fit). Source Image: the parts of the drawing where another object (Map) is at least so bright, Count levels from black to white, its brightness first softened by Smoothing px (isolines of a picture): a linear gradient gives straight bands, and a grey shape over it, half transparent, widens them where it is, as the brightness changes slowly there; a Noise after it bends them all alike. Each layer is an element, the bottom one first: an Each with a Transform by element.index stacks them as seen from aside, a Color › Palette by index alternates their colours, and Cast Shadow lays each one's shadow on the ones below: paper cut in layers. Every filled shape is taken together as one outline.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `source` | enum | `"distance"` | `distance`, `inflate`, `image` | not animatable |
| `map` | node | `""` | id of another node | not animatable; only when `source` is `image` |
| `step` | number | `12` | min 1, max 200, step 0.5 | unit: px; only when `source` is `distance` or `inflate` |
| `count` | number | `8` | min 0, max 64, step 1 |  |
| `smoothing` | number | `0` | min 0, max 200, step 1 | unit: px; only when `source` is `image` |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "layers-1",
  "type": "layers",
  "params": {
    "source": "distance",
    "map": "",
    "step": 12,
    "count": 8,
    "smoothing": 0
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
