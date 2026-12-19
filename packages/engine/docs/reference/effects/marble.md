# Marble

`type: "marble"` · Deformer: moves the points of the drawing. · Editor menu: **GL**.

Marble: the fill becomes inks of Colors in a liquid held inside the outline, simulated on the GPU (svertikGL) from frame to frame: slow eddies stir it (Speed, Eddy size, Change, Vorticity), Drops of the inks fall in and spread, Detail darkens the threads where inks meet and Shine lights it as wet. Start: how the inks lie before anything stirs them, poured or as one of Texture's patterns in the same Colors (stripes, rings, checker…), which stays sharp however fine the liquid draws it. Stir: everywhere at once, or from a Point, as far as Radius and Spread px further each second, the rest lying still. Deformers after it (Spherize, Twist, Wave, Noise…) bend the painted liquid: a Spherize makes it a ball. Use it with Infinite time; SVG paints the first colour. Inside an Each every element (up to 24) has a liquid of its own; after the Each, one liquid for all of them, its walls their outlines. On a solid (a 3D shape, Extrude, Revolve, Polyhedron) one liquid runs over its whole surface and takes its light: it goes round a ball or a ring with no seam, while a cube's or an Extrude's sides each show a part of it; a Clone 3D's copies all show the same one.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `colors` | palette | `["#ffd21f","#ff6a1a","#e3170f","#22d65e","#1f6bff"]` | non-empty array of #rrggbb colors | not animatable |
| `start` | enum | `"poured"` | `poured`, `checker`, `noise`, `voronoi`, `stripes`, `rings`, `contours`, `dots`, `smoke`, `marble`, `wood`, `caustics`, `bubbles` | not animatable; group: Start; label: Pattern |
| `startSize` | number | `40` | min 1, max 600, step 1 | unit: px; only when `start` is `checker` or `noise` or `voronoi` or `stripes` or `rings` or `contours` or `dots` or `smoke` or `marble` or `wood` or `caustics` or `bubbles`; group: Start; label: Size |
| `startAmount` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `start` is `voronoi` or `stripes` or `rings` or `contours` or `dots` or `caustics`; group: Start; label: Amount |
| `startAngle` | angle | `0` | degrees | only when `start` is `checker` or `noise` or `voronoi` or `stripes` or `rings` or `contours` or `dots` or `smoke` or `marble` or `wood` or `caustics` or `bubbles`; group: Start; label: Angle |
| `startOffset` | point | `[0,0]` | [x, y], px | unit: px; only when `start` is `checker` or `noise` or `voronoi` or `stripes` or `rings` or `contours` or `dots` or `smoke` or `marble` or `wood` or `caustics` or `bubbles`; group: Start; label: Offset |
| `stir` | enum | `"everywhere"` | `everywhere`, `point` | not animatable; group: Stir; label: From |
| `stirPoint` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `stir` is `point`; group: Stir; label: Point |
| `stirRadius` | number | `150` | min 1, max 4000, step 1 | unit: px; only when `stir` is `point`; group: Stir; label: Radius |
| `stirSpread` | number | `60` | min 0, max 2000, step 1 | unit: px/s; only when `stir` is `point`; group: Stir; label: Spread |
| `speed` | number | `80` | min 0, max 1000, step 1 | unit: px/s |
| `eddy` | number | `160` | min 4, max 2000, step 1 | unit: px; label: Eddy size |
| `change` | number | `0.15` | min 0, max 3, step 0.01 | unit: 1/s |
| `vorticity` | number | `1.5` | min 0, max 6, step 0.01 |  |
| `drops` | number | `0.6` | min 0, max 20, step 0.05 | unit: /s; group: Drops |
| `dropSize` | number | `50` | min 1, max 1000, step 1 | unit: px; group: Drops; label: Drop size |
| `detail` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Look |
| `shine` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Look |
| `resolution` | number | `384` | min 64, max 1024, step 1 | not animatable; group: Look |
| `time` | number | `0` | min 0, step 0.01 | left out, it follows `scene.time`; label: Time (s) |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "marble-1",
  "type": "marble",
  "params": {
    "colors": [
      "#ffd21f",
      "#ff6a1a",
      "#e3170f",
      "#22d65e",
      "#1f6bff"
    ],
    "start": "poured",
    "startSize": 40,
    "startAmount": 0.5,
    "startAngle": 0,
    "startOffset": [
      0,
      0
    ],
    "stir": "everywhere",
    "stirPoint": [
      0.5,
      0.5
    ],
    "stirRadius": 150,
    "stirSpread": 60,
    "speed": 80,
    "eddy": 160,
    "change": 0.15,
    "vorticity": 1.5,
    "drops": 0.6,
    "dropSize": 50,
    "detail": 0.5,
    "shine": 0.5,
    "resolution": 384,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    },
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
