# Scanlines

`type: "scanlines"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Glitch**.

Glitch: thin lines cut out of the drawing, at Angle. Evenly spaced, or crowding about Center (0 to 1 across the drawing) as much as Focus says, thinning out from there along Curve (Power, Sine or Expo). Width variation makes them thicker where they crowd. Roll runs them through the drawing (px a second), passing through the crowd.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `count` | number | `80` | min 1, max 400, step 1 |  |
| `width` | number | `1` | min 0.1, max 12, step 0.05 | unit: px |
| `angle` | angle | `0` | degrees |  |
| `center` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `focus` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `curve` | enum | `"power"` | `power`, `sine`, `expo` | not animatable |
| `widthVariation` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); label: Width variation |
| `roll` | number | `0` | min -500, max 500, step 1 | unit: px/s |
| `time` | number | `0` | min 0, step 0.01 | unit: s; left out, it follows `scene.time`; group: Advanced |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "scanlines-1",
  "type": "scanlines",
  "params": {
    "count": 80,
    "width": 1,
    "angle": 0,
    "center": 0.5,
    "focus": 0,
    "curve": "power",
    "widthVariation": 0,
    "roll": 0,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    }
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
