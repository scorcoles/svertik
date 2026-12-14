# Pixel Sorting

`type: "pixelsorting"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **GL**.

Sorts runs of pixels along Direction by brightness or a channel. Low and High limit the range. Transparent pixels and values outside the range break a run. Samples sets the block length, Pixel step the spacing between samples and Offset the block origin, in render pixels. A flat colour stays flat. Try a photo, gradient or Texture. WebGPU only. SVG keeps the original.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `direction` | angle | `0` | degrees |  |
| `channel` | enum | `"brightness"` | `brightness`, `red`, `green`, `blue`, `alpha` | not animatable |
| `low` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `high` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `length` | number | `16` | min 2, max 32, step 1 | label: Samples |
| `stride` | number | `1` | min 1, max 16, step 1 | label: Pixel step |
| `offset` | number | `0` | min -2000, max 2000, step 1 |  |
| `reverse` | boolean | `false` |  |  |
| `area` | enum | `"all"` | `all`, `radial`, `band`, `points` | not animatable; group: Area |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `area` is `radial` or `band`; group: Area |
| `radius` | number | `0.3` | min 0, max 2, step 0.01 | fraction of the drawing size; only when `area` is `radial` or `band`; group: Area |
| `falloff` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `area` is `radial` or `band`; group: Area |
| `angle` | angle | `0` | degrees | only when `area` is `band`; group: Area |
| `points` | points | `[[0.5,0.2,0],[0.5,0.8,1]]` | array of [x, y], fractions of the box (0–1), shown as percentages in the editor | not animatable; only when `area` is `points`; group: Area |
| `invert` | boolean | `false` |  | only when `area` is `radial` or `band`; group: Area |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "pixelsorting-1",
  "type": "pixelsorting",
  "params": {
    "direction": 0,
    "channel": "brightness",
    "low": 0,
    "high": 1,
    "length": 16,
    "stride": 1,
    "offset": 0,
    "reverse": false,
    "area": "all",
    "center": [
      0.5,
      0.5
    ],
    "radius": 0.3,
    "falloff": 0.5,
    "angle": 0,
    "points": [
      [
        0.5,
        0.2,
        0
      ],
      [
        0.5,
        0.8,
        1
      ]
    ],
    "invert": false
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
