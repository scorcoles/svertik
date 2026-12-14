# Feedback

`type: "feedback"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **GL**.

The picture keeps its history: each frame what was there before is turned (Turn, degrees a second), grown (Zoom, how much larger a second) and moved (Drift, px a second) about Center (a point of the document), and fades (Persistence: seconds to half), with the drawing as it is now over it. Trails, tunnels, a cloud that draws its own path. It covers the whole document and runs on from the frame before, so it shows while playing, forwards or backwards (a jump clears it); changed with time still, it shows its settings on the drawing as it is. svertikGL only: SVG, Lottie and the command line show the drawing as it is.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `persistence` | number | `0.6` | min 0.02, max 20, step 0.01 | unit: s |
| `turn` | number | `30` | min -720, max 720, step 0.5 | unit: °/s |
| `zoom` | number | `0.2` | min -0.9, max 4, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `drift` | point | `[0,0]` | [x, y], px | unit: px |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor |  |
| `time` | number | `0` | min 0, step 0.01 | unit: s; left out, it follows `scene.time` |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "feedback-1",
  "type": "feedback",
  "params": {
    "persistence": 0.6,
    "turn": 30,
    "zoom": 0.2,
    "drift": [
      0,
      0
    ],
    "center": [
      0.5,
      0.5
    ],
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    }
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
