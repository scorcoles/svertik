# Light

Primitive · `shape: "light"`.

A light: it draws nothing, and lights the 3D solids of its layer from where it is, its Position and its Position Z towards the viewer (behind them, it shines through glass). Intensity is how bright, Range how many px it reaches, fading on the way, and Color its colour. Up to eight in each layer, besides the document's light, whose own Intensity turned down leaves only these. Only with WebGPU.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `intensity` | number | `1` | min 0, max 10, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `range` | number | `500` | min 1, max 10000, step 1 | unit: px |
| `color` | color | `"#ffffff"` | #rrggbb |  |

Parameters can be animated with a track `{ on: "shape", param: "<name>" }`.

## In a scene

```json
{
  "kind": "shape",
  "id": "light-1",
  "name": "Light",
  "shape": "light",
  "params": {
    "intensity": 1,
    "range": 500,
    "color": "#ffffff"
  },
  "stack": [],
  "transform": {
    "x": 0,
    "y": 0
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
