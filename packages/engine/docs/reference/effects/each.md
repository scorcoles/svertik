# Each

`type: "each"` · Effector: acts per element (letters, copies, pieces…), usually through nested effects. · Editor menu: **Effect**.

Applies the effects nested in it to every element separately (Clone copies, letters, tiles…), with formulas that read the element: element.index, element.count, element.row and element.column (grid), element.u and element.v (0–1 across the grid), element.distance (0 at the centre of the elements, 1 for the furthest), element.random (a fixed 0–1 number per element; Random seed varies it) element.span (grid cells it covers along each side: 2 for a packed 2×2 copy, 1 otherwise), element.ring (its ring in a radial Clone: 1 the innermost, up to Rings), element.speed, element.pressure and element.time (for a Clone along a stroke drawn with the Pencil: how fast it was drawn there in px/s, the pen's pressure 0–1, and when, in s from its start) and element.x and element.y (the centre of the element in px, in the drawing's own coordinates). For example, Each › Transform with scale = 1 - element.distance. A Shape inside it rebuilds each copy with other values for the shape's own parameters. Where (a formula of the element, e.g. step(0.5, element.random)) leaves out the elements where it gives 0 or less. A copy made of several elements (a group's children, a copy of copies) has them as its elements inside Each, so a nested Boolean cuts within each copy: a hole in some of them. An effect inside it that breaks the copies (Voronoi, Crack, Partition…) leaves the pieces as the elements of what follows: Each › Voronoi and then another Each › Texture works piece by piece, while a Texture in the same Each reads the copy.

Takes nested effects (`children`): applies them to each element separately, evaluating their formulas with `element.*` for that element. A `shapevalues` (Shape) child rebuilds each copy of a shape object with other values for its own parameters. Nested effectors are not allowed.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `where` | number | `1` | step 1 |  |
| `seed` | seed | `1` | integer | label: Random seed |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "each-1",
  "type": "each",
  "params": {
    "where": 1,
    "seed": 1
  },
  "children": [
    {
      "id": "twist-1",
      "type": "twist",
      "params": {
        "angle": {
          "$expr": "90 * element.u",
          "fallback": 30
        }
      }
    },
    {
      "id": "shapevalues-1",
      "type": "shapevalues",
      "params": {
        "inner": {
          "$expr": "0.2 + 0.6 * element.distance",
          "fallback": 0.45
        }
      }
    }
  ]
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
