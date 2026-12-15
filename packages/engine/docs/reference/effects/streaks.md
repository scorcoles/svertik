# Streaks

`type: "streaks"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Glitch**.

Glitch: pixel drag. In Count thin rows (Height, varied by Height variation) the drawing is dragged sideways, as a broken frame stretches a column of pixels: from a column inside the row (From › Inside) or from the drawing's edge, Length px towards Direction (right, left or both), in the drawing's own colours, fading (Fade) over Steps bands. What lay under the drag in that row is gone. Rate: a new set of rows that many times a second (0: one for good). Filled shapes only; lines are left as they are.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `count` | number | `8` | min 1, max 80, step 1 |  |
| `height` | number | `4` | min 0.5, max 60, step 0.5 | unit: px |
| `heightVariation` | number | `0.6` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); label: Height variation |
| `length` | number | `160` | min 0, max 2000, step 1 | unit: px |
| `direction` | enum | `"right"` | `right`, `left`, `both` | not animatable |
| `from` | enum | `"inside"` | `inside`, `edge` | not animatable |
| `fade` | number | `0.7` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `steps` | number | `6` | min 1, max 24, step 1 |  |
| `rate` | number | `0` | min 0, max 30, step 0.5 | unit: /s |
| `seed` | seed | `1` | integer |  |
| `time` | number | `0` | min 0, step 0.01 | unit: s; left out, it follows `scene.time`; group: Advanced |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "streaks-1",
  "type": "streaks",
  "params": {
    "count": 8,
    "height": 4,
    "heightVariation": 0.6,
    "length": 160,
    "direction": "right",
    "from": "inside",
    "fade": 0.7,
    "steps": 6,
    "rate": 0,
    "seed": 1,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    }
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
