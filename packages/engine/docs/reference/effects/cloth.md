# Cloth

`type: "cloth"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **Experimental**.

The whole drawing (a text, a picture, a group) printed on a sheet of cloth that hangs, folds and waves in depth, simulated and lit on the GPU (svertikGL; SVG keeps the drawing). Hold is where it hangs from: its top edge (a curtain), its left edge (a flag), its two top corners, any Points, or nothing, and it falls. Gather draws the held edge together in Pleats (animate it to open a curtain). A Wind on the same object blows it. Bodies are other objects, hidden or moving, that push it towards the viewer from behind, each as a ball as wide as it is; Press is how far they come through. Stiffness makes its folds wider, Stretch makes it elastic, and it does not pass through itself. Use it with Infinite time.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `hold` | enum | `"top"` | `top`, `left`, `corners`, `points`, `none` | not animatable |
| `points` | points | `[[0.5,0]]` | array of [x, y], fractions of the box (0–1), shown as percentages in the editor | not animatable; only when `hold` is `points` |
| `gather` | number | `0.2` | min 0, max 0.85, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `hold` is `top` or `left` or `corners` |
| `pleats` | number | `7` | min 1, max 24, step 1 | only when `hold` is `top` or `left` |
| `gravity` | number | `900` | min -3000, max 3000, step 10 | unit: px/s² |
| `stiffness` | number | `0.3` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `stretch` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `damping` | number | `0.8` | min 0, max 10, step 0.05 | unit: 1/s |
| `detail` | number | `56` | min 12, max 96, step 1 | not animatable |
| `bodies` | nodes | `[]` | array of node ids | not animatable; group: Bodies |
| `press` | number | `0.4` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Bodies |
| `friction` | number | `0.3` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Bodies |
| `light` | angle | `-130` | degrees | group: Light |
| `shade` | number | `0.7` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Light |
| `shine` | number | `0.2` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Light |
| `perspective` | number | `0.4` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Light |
| `time` | number | `0` | min 0, step 0.01 | unit: s; left out, it follows `scene.time` |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "cloth-1",
  "type": "cloth",
  "params": {
    "hold": "top",
    "points": [
      [
        0.5,
        0
      ]
    ],
    "gather": 0.2,
    "pleats": 7,
    "gravity": 900,
    "stiffness": 0.3,
    "stretch": 0,
    "damping": 0.8,
    "detail": 56,
    "bodies": [],
    "press": 0.4,
    "friction": 0.3,
    "light": -130,
    "shade": 0.7,
    "shine": 0.2,
    "perspective": 0.4,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    }
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
