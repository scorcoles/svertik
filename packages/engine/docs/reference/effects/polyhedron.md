# Polyhedron

`type: "polyhedron"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **3D**.

Puts a regular solid in place of the drawing: Solid tetrahedron, cube, octahedron, dodecahedron or icosahedron, as large as fits the drawing's box and in its paint, seen turned in 3D (Rotate X, Rotate Y, Rotate Z, Perspective). Its faces are drawn from the furthest to the nearest, the ones turned away left out, each one an element, lit by the document's light (Document › Lighting; a default one when it is off): Shade is how much the light changes them.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `solid` | enum | `"icosahedron"` | `tetrahedron`, `cube`, `octahedron`, `dodecahedron`, `icosahedron` | not animatable |
| `rotateX` | angle | `-25` | degrees | group: View; label: Rotate X |
| `rotateY` | angle | `-30` | degrees | group: View; label: Rotate Y |
| `rotateZ` | angle | `0` | degrees | group: View; label: Rotate Z |
| `perspective` | number | `3` | min 0.3, max 20, step 0.027777777777777776 | fraction of the drawing size; group: View; label: Focal length |
| `pivot` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | group: View |
| `shade` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Light |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "polyhedron-1",
  "type": "polyhedron",
  "params": {
    "solid": "icosahedron",
    "rotateX": -25,
    "rotateY": -30,
    "rotateZ": 0,
    "perspective": 3,
    "pivot": [
      0.5,
      0.5
    ],
    "shade": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
