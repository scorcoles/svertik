# Clone

`type: "clone"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Repeat**.

Duplicates the drawing in a grid, concentric rings or a line, around the original. Direction is which way the copies go from the drawing: in Grid, around it (the centre) or towards a side or a corner, the drawing staying where it is (down: more Rows only add rows below it); in Linear, Both around it or Forward along Offset, the drawing first. Grid › Lattice lays the cells square, Brick (every other row half a cell along), Hexagon (as Brick, rows 3/4 of a cell apart: hexagons with a vertex up fit) or Triangle (copies half a cell apart, every other one turned half a turn: triangles with a vertex up fit); with Spacing 1, fitting tiles leave no gaps. Grid can pack 2×2 large copies by reserving their cells, so the copies do not overlap; Gap sets the clear space between cells, Big / normal sets their share and Seed shuffles their placement. Cell Fixed gives the cells a size of their own (Cell size, px) instead of the size of the drawing, and fits each copy into its cell by its own box (each drawing of a Random Instance as it is): Contain, whole and in proportion; Cover, filling the cell (what is left over is not cut); Stretch, to the shape of the cell; None, as it is, centred. In Radial, Count copies are placed on each of Rings circles; Ring spacing controls the distance between radii, and Per ring adds that many copies in each ring outwards (Count 4 and Per ring 1: 4, 5, 6…); a Count formula may read this.ring (1 the innermost) for any other rule. In Spiral, Count copies each Angle further round than the one before and further out: Growth Even, out by the square root of its number, so they lie about Step sizes apart all over a disc (Angle 137.5°, the golden angle: a sunflower's seeds), or Linear, out by Step sizes a turn (arms that wind out); Align turns each one with the spiral. In `object` mode, on another object: along its outline, on its vertices or inside it (random, with a seed). Each copy is an element. Fill keeps a share of the grid cells (a 2×2 copy counts as four): at random with Fill direction 0, or growing from the side Fill angle points to (90° is the bottom) towards 1, with a ragged edge; Fill seed varies it. Inside can also put one copy per piece of the object (Per piece: its elements, e.g. Partition, Voronoi or Mosaic pieces), at the piece's centre or resting on one of its sides picked as a random direction, so an animated piece keeps the same side (Anchor Edge: its top points into the piece, the bottom of its box Margin px from that side); Orient turns a centred copy upright, at random or parallel to one of its piece's sides; Fit scales each copy to the largest size whose outline fits inside its piece with Margin to every edge (centred, at the spot where it fits largest), and Share leaves some pieces empty. Variation moves, scales and turns each copy at random; Pivot is the point of the drawing (a fraction of its box, its centre by default) that the scale and the turn leave in place: at an end of a line cloned around a centre, strands of different lengths and angles that all start there. In Object mode, on an outline or its vertices, the Pivot is also the point of each copy that sits on the target: a line pivoted at its root grows out of the outline (hair, spines, grass).

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `mode` | enum | `"grid"` | `grid`, `radial`, `linear`, `object`, `spiral` | not animatable |
| `count` | number | `6` | min 1, max 2048, step 1 | only when `mode` is `radial` or `linear` or `object` or `spiral` |
| `columns` | number | `3` | min 1, max 256, step 1 | group: Grid |
| `rows` | number | `3` | min 1, max 256, step 1 | group: Grid |
| `direction` | enum | `"center"` | `nw`, `n`, `ne`, `w`, `center`, `e`, `sw`, `s`, `se` | not animatable; group: Grid |
| `lattice` | enum | `"square"` | `square`, `brick`, `hexagon`, `triangle` | not animatable; only when `packLarge` is `off`; group: Grid |
| `spacing` | point | `[1.1,1.1]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `packLarge` is `off`; group: Grid |
| `packLarge` | enum | `"off"` | `off`, `2x2` | not animatable; group: Grid; label: Pack large copies |
| `largeRatio` | number | `0.16` | min 0, max 0.5, step 0.01 | only when `packLarge` is `2x2`; group: Grid; label: Big / normal |
| `gridSeed` | seed | `1` | integer | only when `packLarge` is `2x2`; group: Grid; label: Seed |
| `gap` | number | `12` | min 0, max 500, step 1 | unit: px; only when `packLarge` is `2x2`; group: Grid |
| `cell` | enum | `"drawing"` | `drawing`, `fixed` | not animatable; group: Grid |
| `cellSize` | point | `[100,100]` | [x, y], px | unit: px; only when `cell` is `fixed`; group: Grid; label: Cell size |
| `cellFit` | enum | `"contain"` | `contain`, `cover`, `stretch`, `none` | not animatable; only when `cell` is `fixed`; group: Grid; label: Fit in cell |
| `fill` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Grid |
| `fillDirection` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Grid; label: Fill direction |
| `fillAngle` | angle | `90` | degrees | group: Grid; label: Fill angle |
| `fillSeed` | seed | `1` | integer | group: Grid; label: Fill seed |
| `radius` | number | `1` | min 0, max 5, step 0.01 | fraction of the drawing size; group: Radial |
| `rings` | number | `1` | min 1, max 64, step 1 | group: Radial |
| `ringSpacing` | number | `1.1` | min 0, max 5, step 0.01 | fraction of the drawing size; group: Radial; label: Ring spacing |
| `ringAdd` | number | `0` | min -64, max 64, step 1 | group: Radial; label: Per ring |
| `align` | boolean | `true` |  |  |
| `startAngle` | angle | `0` | degrees | group: Radial; label: Start |
| `spiralAngle` | angle | `137.508` | degrees | group: Spiral; label: Angle |
| `spiralStep` | number | `0.6` | min 0, max 10, step 0.01 | fraction of the drawing size; group: Spiral; label: Step |
| `spiralGrowth` | enum | `"even"` | `even`, `linear` | not animatable; group: Spiral; label: Growth |
| `offset` | point | `[1.1,0]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | group: Linear |
| `lineDirection` | enum | `"both"` | `both`, `forward` | not animatable; group: Linear; label: Direction |
| `scaleStep` | number | `1` | min 0, max 2, step 0.01 | group: Linear; label: Scale step |
| `rotateStep` | angle | `0` | degrees | group: Linear; label: Rotate step |
| `even` | boolean | `false` |  | not animatable; group: Linear; label: Even gaps |
| `target` | node | `""` | id of another node | group: Object; label: Object |
| `place` | enum | `"contour"` | `contour`, `vertices`, `inside` | not animatable; group: Object |
| `seed` | seed | `1` | integer | group: Object |
| `perPiece` | boolean | `false` |  | not animatable; only when `place` is `inside`; group: Object; label: Per piece |
| `anchor` | enum | `"center"` | `center`, `edge` | not animatable; only when `place` is `inside` and `perPiece` is `true`; group: Object |
| `orient` | enum | `"upright"` | `upright`, `random`, `side` | not animatable; only when `place` is `inside` and `anchor` is `center`; group: Object |
| `fit` | boolean | `false` |  | not animatable; only when `place` is `inside`; group: Object |
| `margin` | number | `12` | min 0, max 400, step 0.5 | unit: px; only when `place` is `inside`; group: Object |
| `share` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `place` is `inside` and `perPiece` is `true`; group: Object |
| `jitter` | point | `[0,0]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | group: Variation; label: Position jitter |
| `scaleMin` | number | `1` | min 0.05, max 4, step 0.01 | group: Variation; label: Scale min |
| `scaleMax` | number | `1` | min 0.05, max 4, step 0.01 | group: Variation; label: Scale max |
| `rotateJitter` | angle | `0` | degrees | group: Variation; label: Rotation jitter |
| `pivot` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | group: Variation |
| `variationSeed` | seed | `1` | integer | group: Variation; label: Variation seed |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "clone-1",
  "type": "clone",
  "params": {
    "mode": "grid",
    "count": 6,
    "columns": 3,
    "rows": 3,
    "direction": "center",
    "lattice": "square",
    "spacing": [
      1.1,
      1.1
    ],
    "packLarge": "off",
    "largeRatio": 0.16,
    "gridSeed": 1,
    "gap": 12,
    "cell": "drawing",
    "cellSize": [
      100,
      100
    ],
    "cellFit": "contain",
    "fill": 1,
    "fillDirection": 0,
    "fillAngle": 90,
    "fillSeed": 1,
    "radius": 1,
    "rings": 1,
    "ringSpacing": 1.1,
    "ringAdd": 0,
    "align": true,
    "startAngle": 0,
    "spiralAngle": 137.508,
    "spiralStep": 0.6,
    "spiralGrowth": "even",
    "offset": [
      1.1,
      0
    ],
    "lineDirection": "both",
    "scaleStep": 1,
    "rotateStep": 0,
    "even": false,
    "target": "",
    "place": "contour",
    "seed": 1,
    "perPiece": false,
    "anchor": "center",
    "orient": "upright",
    "fit": false,
    "margin": 12,
    "share": 1,
    "jitter": [
      0,
      0
    ],
    "scaleMin": 1,
    "scaleMax": 1,
    "rotateJitter": 0,
    "pivot": [
      0.5,
      0.5
    ],
    "variationSeed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
