# Edges

`type: "edges"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **GL**.

Edges: only the lines where the picture changes, over nothing: a photo, a Marble, a Texture or a gradient becomes threads of light. Width is how thick they are, Strength how bright a soft change gets and Threshold the changes too small to show. Colors: Difference, the colours of the change itself (dark to teal: teal); Drawing, those of the drawing there; One, a colour of yours. Outline draws the drawing's own outline too; Keep drawing brings the drawing back under the lines. Follow it with a Glow › Light for neon. svertikGL only: SVG, Lottie and the command line show the drawing as it is.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `width` | number | `2` | min 0.5, max 40, step 0.5 | unit: px |
| `strength` | number | `2` | min 0, max 20, step 0.1 |  |
| `threshold` | number | `0.02` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `colors` | enum | `"difference"` | `difference`, `drawing`, `one` | not animatable |
| `color` | color | `"#ffffff"` | #rrggbb | only when `colors` is `one` |
| `outline` | boolean | `true` |  |  |
| `keep` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); label: Keep drawing |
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
  "id": "edges-1",
  "type": "edges",
  "params": {
    "width": 2,
    "strength": 2,
    "threshold": 0.02,
    "colors": "difference",
    "color": "#ffffff",
    "outline": true,
    "keep": 0,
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
