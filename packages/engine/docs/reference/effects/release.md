# Release

`type: "release"` · Deformer: moves the points of the drawing. · Editor menu: **Motion**.

Lets the elements (Clone copies, letters, pieces, Object Fill copies…) out one after another, Rate a second from Start, in their order; those not out yet are not there for what follows. Each comes out Above (Height px over the drawing's top, straight over its place), from a Point of the drawing's box (Spread px apart across), in place, or Into other objects: inside the chosen ones, shared out by their size, over what has already gone in, until they are as full as Fill says. A Gravity (with Collisions) or a Physics after it takes each one from where it comes out, and keeps what went into an object inside it: a logo filled as poured.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `rate` | number | `6` | min 0.1, max 200, step 0.1 | unit: /s |
| `start` | number | `0` | min 0, step 0.05 | unit: s |
| `from` | enum | `"above"` | `above`, `point`, `place`, `into` | not animatable |
| `into` | nodes | `[]` | array of node ids | not animatable; only when `from` is `into` |
| `fill` | number | `1` | min 0.05, max 1.2, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `from` is `into` |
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
    "into": [],
    "fill": 1,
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
