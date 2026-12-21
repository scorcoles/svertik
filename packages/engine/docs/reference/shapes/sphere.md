# Sphere

Primitive · `shape: "sphere"`.

A ball of Radius px, seen turned in 3D (Rotate X, Y, Z, Perspective) and lit by the document's light (Shade: how much the light changes it); Segments is how smooth it is. A solid: Texture, Image Fill, Marble and Material wrap its surface, Clone 3D copies it, and under a 3D camera it shares one space with the other solids.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `radius` | number | `100` | min 1, step 1 | unit: px |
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
  "id": "sphere-1",
  "name": "Sphere",
  "shape": "sphere",
  "params": {
    "radius": 100,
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
