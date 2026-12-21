# Cone

Primitive · `shape: "cone"`.

A cone of Radius (its base) and Height px, seen turned in 3D and lit by the document's light; Segments is how smooth its round side is. A solid, as Sphere.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `radius` | number | `90` | min 1, step 1 | unit: px |
| `height` | number | `200` | min 1, step 1 | unit: px |
| `segments` | number | `48` | min 3, max 128, step 1 |  |
| `rotateX` | angle | `-20` | degrees | group: View; label: Rotate X |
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
  "id": "cone-1",
  "name": "Cone",
  "shape": "cone",
  "params": {
    "radius": 90,
    "height": 200,
    "segments": 48,
    "rotateX": -20,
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
