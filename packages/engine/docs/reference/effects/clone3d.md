# Clone 3D

`type: "clone3d"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **3D**.

Copies of the drawing placed in space and seen with one camera: Grid (Columns × Rows × Layers, Spacing X, Y and Z in sizes of the drawing; Direction, the side its columns and rows grow towards, the drawing staying put; Lattice, how they are laid: Square, Brick, Hexagon or Triangle, tiles with no gaps between them at Spacing 1; Fill keeps a share of the cells, at random or growing from the side Fill angle says), Line (Count, each Offset further), Radial (Count round an Axis, Radius in sizes, Phase turns the ring; Rings one round another, Ring spacing apart, each with Per ring copies more, or a Count that reads this.ring) Sphere (Count spread evenly over a sphere of Radius, Phase turns it) or Spiral (Count round an Axis from Radius out, each Angle further round and Step further out than the one before, Even by the square root of its number or Linear by Step a turn, and Rise further along the axis: a sunflower's disc, a helix with Step 0, a cone or a shell with both), or on another Object, in the drawing's plane: along its outline (Contour), on its Vertices or Inside it, at random or one Per piece, fitted if asked; in Radial, Sphere and Spiral, Align: None, Face (each turned with the ring, or facing out) or Point (each pointing out from the middle with its top, or along itself if it is a line lying flat, its foot at Radius: strands, spikes; Radius 0: rays out of the middle); on an outline, Face turns each with it and Point stands each on it by its foot. The effects it holds change each copy of a flat drawing on its own before it is placed, with formulas of element.* (a Transform with Scale Y 0.3 + element.random: strands of all lengths, each still starting at the middle). After a solid (Extrude, Revolve, Polyhedron, a 3D shape) it copies the solid as it is seen and lit, and the faces of all the copies are drawn together, the furthest first, so they hide one another as they should; a flat drawing is laid as a card in space, seen by its own View (Rotate X, Y, Z, Perspective) and lit by the document's light as it faces (Shade); in svertikGL its copies are one draw while only Color, Opacity, Transform 3D, Gravity, filters or another Clone 3D follow and it is in plain colours, strokes included (no dashes nor gradients). Another Clone 3D after it copies the whole arrangement (a ring of rings). Flat (not in Sphere) keeps every copy in the drawing's own plane, seen straight on in its own colours and spaced by its width and its height, as Clone does, or in a Grid by a fixed Cell in px, into which each drawing is fitted by its own box (Contain, Cover, Stretch or None; solids keep their size), and with Pack large copies some two cells wide and tall, Gap px apart; a Gravity after it piles a flat drawing's copies up in that plane. Each copy is an element. Rotation jitter turns each copy a random amount up to that about an axis of its own (Seed): a grid out of line, which a Gravity after it lets tumble. Position jitter moves each one (in sizes of the drawing), Scale min and max give each a size of its own, its strokes growing with it, and Pivot is the point of the drawing that stays put as it is sized and turned (its foot, for those that point out); in a Line, Scale step and Rotate step make each larger or smaller than the one before and turn it further round the Axis, and Even gaps keeps the same room between them.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `mode` | enum | `"grid"` | `grid`, `radial`, `sphere`, `line`, `spiral`, `object` | not animatable |
| `flat` | boolean | `false` |  | not animatable; only when `mode` is `grid` or `radial` or `line` or `spiral` or `object` |
| `columns` | number | `3` | min 1, max 256, step 1 | only when `mode` is `grid` |
| `rows` | number | `1` | min 1, max 256, step 1 | only when `mode` is `grid` |
| `layers` | number | `3` | min 1, max 40, step 1 | only when `mode` is `grid` and `flat` is `false` |
| `spacing` | point | `[1.4,1.4,1.4]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `mode` is `grid` |
| `direction` | enum | `"center"` | `nw`, `n`, `ne`, `w`, `center`, `e`, `sw`, `s`, `se` | not animatable; only when `mode` is `grid` |
| `lattice` | enum | `"square"` | `square`, `brick`, `hexagon`, `triangle` | not animatable; only when `mode` is `grid` |
| `packLarge` | enum | `"off"` | `off`, `2x2` | not animatable; only when `mode` is `grid` and `flat` is `true`; label: Pack large copies |
| `largeRatio` | number | `0.16` | min 0, max 0.5, step 0.01 | only when `mode` is `grid` and `flat` is `true` and `packLarge` is `2x2`; label: Big / normal |
| `gap` | number | `12` | min 0, max 500, step 1 | unit: px; only when `mode` is `grid` and `flat` is `true` and `packLarge` is `2x2` |
| `gridSeed` | seed | `1` | integer | only when `mode` is `grid` and `flat` is `true` and `packLarge` is `2x2`; label: Pack seed |
| `fill` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `mode` is `grid` |
| `fillDirection` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `mode` is `grid`; label: Fill direction |
| `fillAngle` | angle | `90` | degrees | only when `mode` is `grid`; label: Fill angle |
| `fillSeed` | seed | `1` | integer | only when `mode` is `grid`; label: Fill seed |
| `cell` | enum | `"drawing"` | `drawing`, `fixed` | not animatable; only when `mode` is `grid` and `flat` is `true` |
| `cellSize` | point | `[100,100]` | [x, y], px | unit: px; only when `mode` is `grid` and `flat` is `true` and `cell` is `fixed`; label: Cell size |
| `cellFit` | enum | `"contain"` | `contain`, `cover`, `stretch`, `none` | not animatable; only when `mode` is `grid` and `flat` is `true` and `cell` is `fixed`; label: Fit in cell |
| `count` | number | `8` | min 1, max 4096, step 1 | only when `mode` is `radial` or `sphere` or `line` or `spiral` or `object` |
| `axis` | enum | `"y"` | `x`, `y`, `z` | not animatable; only when `mode` is `radial` or `spiral` or `line` and `flat` is `false` |
| `radius` | number | `1.5` | min 0, max 60, step 0.05 | fraction of the drawing size; only when `mode` is `radial` or `sphere` or `spiral` |
| `rings` | number | `1` | min 1, max 64, step 1 | only when `mode` is `radial` |
| `ringSpacing` | number | `1.1` | min 0, max 10, step 0.01 | fraction of the drawing size; only when `mode` is `radial`; label: Ring spacing |
| `ringAdd` | number | `0` | min -64, max 64, step 1 | only when `mode` is `radial`; label: Per ring |
| `phase` | angle | `0` | degrees | only when `mode` is `radial` or `sphere` or `spiral` |
| `spiralAngle` | angle | `137.508` | degrees | only when `mode` is `spiral`; label: Angle |
| `spiralStep` | number | `0.3` | min 0, max 10, step 0.01 | fraction of the drawing size; only when `mode` is `spiral`; label: Step |
| `spiralGrowth` | enum | `"even"` | `even`, `linear` | not animatable; only when `mode` is `spiral`; label: Growth |
| `rise` | number | `0` | min -5, max 5, step 0.005 | fraction of the drawing size; only when `mode` is `spiral` and `flat` is `false` |
| `align` | enum | `"face"` | `none`, `face`, `point` | not animatable; only when `mode` is `radial` or `sphere` or `spiral` or `object` |
| `target` | node | `""` | id of another node | only when `mode` is `object`; label: Object |
| `place` | enum | `"contour"` | `contour`, `vertices`, `inside` | not animatable; only when `mode` is `object` |
| `placeSeed` | seed | `1` | integer | only when `mode` is `object` and `place` is `inside`; label: Place seed |
| `perPiece` | boolean | `false` |  | not animatable; only when `mode` is `object` and `place` is `inside`; label: Per piece |
| `anchor` | enum | `"center"` | `center`, `edge` | not animatable; only when `mode` is `object` and `place` is `inside` and `perPiece` is `true` |
| `orient` | enum | `"upright"` | `upright`, `random`, `side` | not animatable; only when `mode` is `object` and `place` is `inside` and `anchor` is `center` |
| `fit` | boolean | `false` |  | not animatable; only when `mode` is `object` and `place` is `inside` |
| `margin` | number | `12` | min 0, max 400, step 0.5 | unit: px; only when `mode` is `object` and `place` is `inside` |
| `share` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `mode` is `object` and `place` is `inside` and `perPiece` is `true` |
| `offsetX` | number | `1.2` | min -10, max 10, step 0.05 | fraction of the drawing size; only when `mode` is `line`; label: Offset X |
| `offsetY` | number | `0` | min -10, max 10, step 0.05 | fraction of the drawing size; only when `mode` is `line`; label: Offset Y |
| `offsetZ` | number | `-1.2` | min -10, max 10, step 0.05 | fraction of the drawing size; only when `mode` is `line` and `flat` is `false`; label: Offset Z |
| `lineDirection` | enum | `"forward"` | `forward`, `both` | not animatable; only when `mode` is `line`; label: Direction |
| `scaleStep` | number | `1` | min 0, max 2, step 0.01 | only when `mode` is `line`; label: Scale step |
| `rotateStep` | angle | `0` | degrees | only when `mode` is `line`; label: Rotate step |
| `even` | boolean | `false` |  | not animatable; only when `mode` is `line`; label: Even gaps |
| `jitter` | point | `[0,0,0]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | group: Variation; label: Position jitter |
| `scaleMin` | number | `1` | min 0.05, max 4, step 0.01 | group: Variation; label: Scale min |
| `scaleMax` | number | `1` | min 0.05, max 4, step 0.01 | group: Variation; label: Scale max |
| `rotateJitter` | angle | `0` | degrees | group: Variation; label: Rotation jitter |
| `pivot` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | group: Variation |
| `seed` | number | `1` | min 0, max 9999, step 1 | group: Variation |
| `rotateX` | angle | `-25` | degrees | only when `flat` is `false`; group: View; label: Rotate X |
| `rotateY` | angle | `-30` | degrees | only when `flat` is `false`; group: View; label: Rotate Y |
| `rotateZ` | angle | `0` | degrees | only when `flat` is `false`; group: View; label: Rotate Z |
| `perspective` | number | `3` | min 0.3, max 20, step 0.027777777777777776 | fraction of the drawing size; only when `flat` is `false`; group: View; label: Focal length |
| `shade` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `flat` is `false`; group: Light |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "clone3d-1",
  "type": "clone3d",
  "params": {
    "mode": "grid",
    "flat": false,
    "columns": 3,
    "rows": 1,
    "layers": 3,
    "spacing": [
      1.4,
      1.4,
      1.4
    ],
    "direction": "center",
    "lattice": "square",
    "packLarge": "off",
    "largeRatio": 0.16,
    "gap": 12,
    "gridSeed": 1,
    "fill": 1,
    "fillDirection": 0,
    "fillAngle": 90,
    "fillSeed": 1,
    "cell": "drawing",
    "cellSize": [
      100,
      100
    ],
    "cellFit": "contain",
    "count": 8,
    "axis": "y",
    "radius": 1.5,
    "rings": 1,
    "ringSpacing": 1.1,
    "ringAdd": 0,
    "phase": 0,
    "spiralAngle": 137.508,
    "spiralStep": 0.3,
    "spiralGrowth": "even",
    "rise": 0,
    "align": "face",
    "target": "",
    "place": "contour",
    "placeSeed": 1,
    "perPiece": false,
    "anchor": "center",
    "orient": "upright",
    "fit": false,
    "margin": 12,
    "share": 1,
    "offsetX": 1.2,
    "offsetY": 0,
    "offsetZ": -1.2,
    "lineDirection": "forward",
    "scaleStep": 1,
    "rotateStep": 0,
    "even": false,
    "jitter": [
      0,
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
    "seed": 1,
    "rotateX": -25,
    "rotateY": -30,
    "rotateZ": 0,
    "perspective": 3,
    "shade": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
