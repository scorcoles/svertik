# RGB Split

`type: "rgbsplit"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **Glitch**.

Glitch: a filter that splits the picture into its red, green and blue channels: red shifted Distance one way along Angle, blue the other, green in place, added back (on a Light background, the CMY plates multiplied). Jitter jumps further at some moments (Chance of them, Rate a second) with no formula; with Band (px), rows of that height jump on their own instead, a picture torn in rows. On the GPU and in SVG.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `distance` | number | `4` | min 0, max 100, step 0.5 | unit: px |
| `angle` | angle | `0` | degrees |  |
| `jitter` | number | `0` | min 0, max 200, step 0.5 | unit: px |
| `chance` | number | `0.3` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `rate` | number | `8` | min 0, max 30, step 0.5 | unit: /s |
| `band` | number | `0` | min 0, max 400, step 1 | unit: px |
| `background` | enum | `"dark"` | `dark`, `light` | not animatable |
| `seed` | seed | `1` | integer |  |
| `time` | number | `0` | min 0, step 0.01 | unit: s; left out, it follows `scene.time`; group: Advanced |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "rgbsplit-1",
  "type": "rgbsplit",
  "params": {
    "distance": 4,
    "angle": 0,
    "jitter": 0,
    "chance": 0.3,
    "rate": 8,
    "band": 0,
    "background": "dark",
    "seed": 1,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    }
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
