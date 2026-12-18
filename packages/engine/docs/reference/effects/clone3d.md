# Clone 3D

`type: "clone3d"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **3D**.

Copies of the drawing placed in space and seen with one camera: Grid (Columns × Rows × Layers, Spacing X, Y and Z in sizes of the drawing), Radial (Count round an Axis, Radius in sizes; Align turns each copy as the ring does) or Line (Count, each Offset further). After a solid (Extrude, Revolve, Polyhedron, a 3D shape) it copies the solid as it is seen and lit, and the faces of all the copies are drawn together, the furthest first, so they hide one another as they should; a flat drawing is laid as a card in space, seen by its own View (Rotate X, Y, Z, Perspective). Each copy is an element.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `mode` | enum | `"grid"` | `grid`, `radial`, `line` | not animatable |
| `columns` | number | `3` | min 1, max 40, step 1 | only when `mode` is `grid` |
| `rows` | number | `1` | min 1, max 40, step 1 | only when `mode` is `grid` |
| `layers` | number | `3` | min 1, max 40, step 1 | only when `mode` is `grid` |
| `spacingX` | number | `1.4` | min 0, max 10, step 0.05 | fraction of the drawing size; only when `mode` is `grid`; label: Spacing X |
| `spacingY` | number | `1.4` | min 0, max 10, step 0.05 | fraction of the drawing size; only when `mode` is `grid`; label: Spacing Y |
| `spacingZ` | number | `1.4` | min 0, max 10, step 0.05 | fraction of the drawing size; only when `mode` is `grid`; label: Spacing Z |
| `count` | number | `8` | min 1, max 200, step 1 | only when `mode` is `radial` or `line` |
| `axis` | enum | `"y"` | `x`, `y`, `z` | not animatable; only when `mode` is `radial` |
| `radius` | number | `1.5` | min 0, max 20, step 0.05 | fraction of the drawing size; only when `mode` is `radial` |
| `align` | boolean | `true` |  | only when `mode` is `radial` |
| `offsetX` | number | `1.2` | min -10, max 10, step 0.05 | fraction of the drawing size; only when `mode` is `line`; label: Offset X |
| `offsetY` | number | `0` | min -10, max 10, step 0.05 | fraction of the drawing size; only when `mode` is `line`; label: Offset Y |
| `offsetZ` | number | `-1.2` | min -10, max 10, step 0.05 | fraction of the drawing size; only when `mode` is `line`; label: Offset Z |
| `rotateX` | angle | `-25` | degrees | group: View; label: Rotate X |
| `rotateY` | angle | `-30` | degrees | group: View; label: Rotate Y |
| `rotateZ` | angle | `0` | degrees | group: View; label: Rotate Z |
| `perspective` | number | `3` | min 0.5, max 20, step 0.1 | fraction of the drawing size; group: View |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "clone3d-1",
  "type": "clone3d",
  "params": {
    "mode": "grid",
    "columns": 3,
    "rows": 1,
    "layers": 3,
    "spacingX": 1.4,
    "spacingY": 1.4,
    "spacingZ": 1.4,
    "count": 8,
    "axis": "y",
    "radius": 1.5,
    "align": true,
    "offsetX": 1.2,
    "offsetY": 0,
    "offsetZ": -1.2,
    "rotateX": -25,
    "rotateY": -30,
    "rotateZ": 0,
    "perspective": 3
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
