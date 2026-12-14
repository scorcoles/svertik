# Object Fill

`type: "objectfill"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Repeat**.

Object Fill: this drawing (the container) filled with copies of other objects (Objects), each as large as fits where it goes and turned to fit best, until they cover Fill of it. The largest copy goes in the largest free space first, then the next, so they spread evenly. Size variation: how much smaller the copies may get to fill the gaps between the big ones (0: all the same size). Turn: how far each may turn to fit (0: upright). Size: the largest copy across, of the container's shorter side (smaller ones if that can't reach Fill). Pressure: once placed, each copy moves, turns (within Turn) and grows until it touches its neighbours, up to twice Size, so the gaps are as small as the shapes allow (Fill is then the least it covers). Gap: px between copies and from the edge (negative: they overlap by that much). Seed: another arrangement. Each copy is an element with its object's own paint and effects, made again with seeds of its own (a Color › Random in the object gives each copy its colour), in Order: largest first, nearest to Origin, lowest first (filling up) or highest first; a Stagger after it brings them in in that order. Hide container leaves only the copies.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `objects` | nodes | `[]` | array of node ids | not animatable |
| `size` | number | `0.3` | min 0.01, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not animatable |
| `fill` | number | `0.6` | min 0.05, max 0.95, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not animatable |
| `variation` | number | `0.6` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not animatable; label: Size variation |
| `turn` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not animatable |
| `pressure` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not animatable |
| `gap` | number | `2` | min -100, max 100, step 0.5 | unit: px; not animatable |
| `order` | enum | `"size"` | `size`, `origin`, `bottom`, `top` | not animatable |
| `origin` | point | `[0.5,1]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `order` is `origin` |
| `hide` | boolean | `true` |  | not animatable; label: Hide container |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "objectfill-1",
  "type": "objectfill",
  "params": {
    "objects": [],
    "size": 0.3,
    "fill": 0.6,
    "variation": 0.6,
    "turn": 1,
    "pressure": 1,
    "gap": 2,
    "order": "size",
    "origin": [
      0.5,
      1
    ],
    "hide": true,
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
