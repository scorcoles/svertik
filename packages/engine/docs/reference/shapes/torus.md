# Torus

Primitive · `shape: "torus"`.

A ring: a tube of Tube px round a circle of Radius px, seen turned in 3D and lit by the document's light; Segments is how smooth it is. A solid, as Sphere: a Marble or an Image Fill goes round it with no seam.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `radius` | number | `100` | min 1, step 1 | unit: px |
| `tube` | number | `40` | min 1, step 1 | unit: px |
| `segments` | number | `48` | min 3, max 128, step 1 |  |
| `rotateX` | angle | `55` | degrees | group: View; label: Rotate X |
| `rotateY` | angle | `0` | degrees | group: View; label: Rotate Y |
| `rotateZ` | angle | `0` | degrees | group: View; label: Rotate Z |
| `perspective` | number | `3` | min 0.3, max 20, step 0.027777777777777776 | group: View; label: Focal length |
| `shade` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Light |
| `fill` | boolean | `true` |  | not animatable; group: Style |
| `fillColor` | color | `"#d9d9d9"` | #rrggbb | group: Style; label: Fill color |

Parameters can be animated with a track `{ on: "shape", param: "<name>" }`.

## In a scene

```json
{
  "kind": "shape",
  "id": "torus-1",
  "name": "Torus",
  "shape": "torus",
  "params": {
    "radius": 100,
    "tube": 40,
    "segments": 48,
    "rotateX": 55,
    "rotateY": 0,
    "rotateZ": 0,
    "perspective": 3,
    "shade": 1,
    "fill": true,
    "fillColor": "#d9d9d9"
  },
  "stack": [],
  "transform": {
    "x": 0,
    "y": 0
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
