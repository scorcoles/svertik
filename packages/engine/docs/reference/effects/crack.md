# Crack

`type: "crack"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Cut**.

Fractures filled shapes with either branching cracks from an impact or edge-to-edge slices. In Impact pattern, Spread controls where side branches form: lower values strongly concentrate them near the impact without reducing their expected count; 1 distributes them evenly along the cracks. `cut` cuts lines as gaps of `width` px; `shatter` cuts them into elements and pushes the loose pieces apart. Separation sets the distance and Variation controls how much that distance differs between pieces, deterministically from the seed. Polygons pattern: the shape breaks into pieces of Sides sides (3: triangles; 4: four-sided pieces; 5 to 8: cells of up to that many, since no more than six can fill a surface evenly), Size px across by the Point and Grading times larger far from it. Growth is how far the break has got; the pieces are elements in order from the Point. Break › Vector, for Impact and Polygons, draws a break vector from the Point to Towards (two handles on the canvas, joined by an arrow): the break goes that way and not all around, within Opening degrees around the vector, and no further than its end. Impact cracks fan out along it; in Polygons, what lies outside stays whole, in one piece. That whole piece is the last element, after the loose ones: a Range with a Ramp down falloff, or a Stagger, with an Explosion inside throws the pieces by the impact and leaves it where it is. A 3D solid breaks whole, in space, into Pieces that are solids too, with insides of their own: Width opens the cracks, Shatter throws the pieces apart, a Gravity after it lets them fall, a Noise after it makes the break rough.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `mode` | enum | `"cut"` | `cut`, `shatter` | not animatable |
| `pattern` | enum | `"impact"` | `impact`, `slices`, `polygons` | not animatable; not on a 3D solid |
| `pieces` | number | `14` | min 2, max 64, step 1 | only on a 3D solid |
| `growth` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `cracks` | number | `5` | min 1, max 16, step 1 | not on a 3D solid; only when `pattern` is `impact` |
| `length` | number | `0.6` | min 0, max 2, step 0.01 | fraction of the drawing size; not on a 3D solid; only when `pattern` is `impact` |
| `branching` | number | `0.35` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid; only when `pattern` is `impact` |
| `spread` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid; only when `pattern` is `impact` |
| `jagged` | number | `0.4` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid; only when `pattern` is `impact` |
| `width` | number | `1` | min 0, max 10, step 0.1 | unit: px |
| `separation` | number | `6` | min 0, max 80, step 0.5 | unit: px; only when `mode` is `shatter`; group: Shatter |
| `variation` | number | `0.4` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `mode` is `shatter`; group: Shatter |
| `slices` | number | `5` | min 1, max 16, step 1 | not on a 3D solid; only when `pattern` is `slices`; group: Slices; label: Count |
| `angle` | angle | `0` | degrees | not on a 3D solid; only when `pattern` is `slices`; group: Slices |
| `angleVariation` | angle | `24` | degrees | not on a 3D solid; only when `pattern` is `slices`; group: Slices; label: Variation |
| `sides` | number | `3` | min 3, max 8, step 1 | not on a 3D solid; only when `pattern` is `polygons`; group: Polygons |
| `size` | number | `28` | min 4, max 400, step 1 | unit: px; not on a 3D solid; only when `pattern` is `polygons`; group: Polygons |
| `grading` | number | `4` | min 1, max 12, step 0.1 | not on a 3D solid; only when `pattern` is `polygons`; group: Polygons |
| `impact` | point | `[0.4,0.35]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | not on a 3D solid; only when `pattern` is `impact` or `polygons`; group: Impact; label: Point |
| `extent` | enum | `"whole"` | `whole`, `vector` | not animatable; not on a 3D solid; only when `pattern` is `impact` or `polygons`; group: Impact; label: Break |
| `to` | point | `[0.75,0.6]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | not on a 3D solid; only when `pattern` is `impact` or `polygons` and `extent` is `vector`; group: Impact; label: Towards |
| `fan` | number | `90` | min 0, max 360, step 1 | unit: °; not on a 3D solid; only when `pattern` is `impact` or `polygons` and `extent` is `vector`; group: Impact; label: Opening |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "crack-1",
  "type": "crack",
  "params": {
    "mode": "cut",
    "pattern": "impact",
    "pieces": 14,
    "growth": 1,
    "cracks": 5,
    "length": 0.6,
    "branching": 0.35,
    "spread": 1,
    "jagged": 0.4,
    "width": 1,
    "separation": 6,
    "variation": 0.4,
    "slices": 5,
    "angle": 0,
    "angleVariation": 24,
    "sides": 3,
    "size": 28,
    "grading": 4,
    "impact": [
      0.4,
      0.35
    ],
    "extent": "whole",
    "to": [
      0.75,
      0.6
    ],
    "fan": 90,
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
