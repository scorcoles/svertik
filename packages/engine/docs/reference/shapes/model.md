# Model

Primitive · `shape: "model"`.

A 3D model from a GLB file (dropped on the editor, or `svertik model file.glb`), kept in the object: Size px is its longest side, Colors Model keeps its own colours and pictures and One paints it in the fill colour. Seen turned in 3D and lit by the document's light; a solid, as Sphere. Up to 60,000 triangles.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `size` | number | `300` | min 1, step 1 | unit: px |
| `paint` | enum | `"model"` | `model`, `one` | not animatable; label: Colors |
| `rotateX` | angle | `-15` | degrees | group: View; label: Rotate X |
| `rotateY` | angle | `-30` | degrees | group: View; label: Rotate Y |
| `rotateZ` | angle | `0` | degrees | group: View; label: Rotate Z |
| `perspective` | number | `3` | min 0.3, max 20, step 0.027777777777777776 | group: View; label: Focal length |
| `shade` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Light |
| `fill` | boolean | `true` |  | not animatable; group: Style |
| `fillColor` | color | `"#d9d9d9"` | #rrggbb | only when `paint` is `one`; group: Style; label: Fill color |

Parameters can be animated with a track `{ on: "shape", param: "<name>" }`.

## In a scene

```json
{
  "kind": "shape",
  "id": "model-1",
  "name": "Model",
  "shape": "model",
  "params": {
    "size": 300,
    "paint": "model",
    "rotateX": -15,
    "rotateY": -30,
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
