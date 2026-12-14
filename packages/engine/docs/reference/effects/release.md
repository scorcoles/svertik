# Release

`type: "release"` · Deformer: moves the points of the drawing. · Editor menu: **Motion**.

Lets the elements (Clone copies, letters, pieces, Object Fill copies…) out one after another, Rate a second from Start, in their order; those not out yet are not there for what follows. Each comes out Above (Height px over the drawing's top, straight over its place), from a Point of the drawing's box (Spread px apart across) or in place. A Gravity or Physics after it takes each one from where it comes out: a container filled as poured.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `rate` | number | `6` | min 0.1, max 200, step 0.1 | unit: /s |
| `start` | number | `0` | min 0, step 0.05 | unit: s |
| `from` | enum | `"above"` | `above`, `point`, `place` | not animatable |
| `height` | number | `100` | min 0, max 5000, step 1 | unit: px; only when `from` is `above` |
| `point` | point | `[0.5,0]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `from` is `point` |
| `spread` | number | `0` | min 0, max 2000, step 1 | unit: px; only when `from` is `point` |
| `time` | number | `0` | min 0, step 0.01 | left out, it follows `scene.time`; label: Time (s) |
| `seed` | seed | `1` | integer | label: Random seed |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "release-1",
  "type": "release",
  "params": {
    "rate": 6,
    "start": 0,
    "from": "above",
    "height": 100,
    "point": [
      0.5,
      0
    ],
    "spread": 0,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    },
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
