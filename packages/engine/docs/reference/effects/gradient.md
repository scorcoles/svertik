# Gradient

`type: "gradient"` · Style: changes colours or paint, not the geometry. · Editor menu: **Style**.

A gradient on the fill or the stroke: linear (with an angle) or radial (centre, radius and focus), with an optional middle colour (`via`) that has its own opacity, for a band denser or fainter than both ends. It spans the whole drawing (a text's whole word, a Clone's whole set) and goes along with it; inside an Each, every letter or copy gets it whole. Points: colours placed anywhere on the drawing (Points, each with its colour beside it; drag them on the canvas), blended smoothly between them, each its own colour at its place; Sharpness from soft blends (0) to almost cells (100 %). Up to 16. svertikGL paints them; SVG draws a radial gradient through them, an approximation. Blend: normal puts it in place of what the fill had (a picture or a texture before it is gone); another mode lays it over that, blending with it (a gradient multiplied over a photo). Opacity, under it: how much of it is laid, what was there showing through.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `kind` | enum | `"linear"` | `linear`, `radial`, `points` | not animatable |
| `from` | color | `"#09fdd1"` | #rrggbb | only when `kind` is `linear` or `radial` |
| `to` | color | `"#5c3cff"` | #rrggbb | only when `kind` is `linear` or `radial` |
| `fromOpacity` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `kind` is `linear` or `radial`; label: From opacity |
| `toOpacity` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `kind` is `linear` or `radial`; label: To opacity |
| `via` | boolean | `false` |  | not animatable; only when `kind` is `linear` or `radial` |
| `viaColor` | color | `"#ffffff"` | #rrggbb | only when `via` is `true` and `kind` is `linear` or `radial`; label: Via color |
| `viaOpacity` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `via` is `true` and `kind` is `linear` or `radial`; label: Via opacity |
| `midpoint` | number | `0.5` | min 0.05, max 0.95, step 0.01 | only when `kind` is `linear` or `radial` |
| `points` | points | `[[0.15,0.2],[0.85,0.3],[0.3,0.85],[0.8,0.8]]` | array of [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `kind` is `points` |
| `colors` | palette | `["#09fdd1","#5c3cff","#ff4fa3","#ffd23f"]` | non-empty array of #rrggbb colors | only when `kind` is `points` |
| `sharpness` | number | `0.2` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `kind` is `points` |
| `angle` | angle | `90` | degrees | only when `kind` is `linear`; group: Linear |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `kind` is `radial`; group: Radial |
| `radius` | number | `0.5` | min 0.05, max 2, step 0.01 | fraction of the drawing size; only when `kind` is `radial`; group: Radial |
| `focus` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `kind` is `radial`; group: Radial |
| `focalRadius` | number | `0` | min 0, max 2, step 0.01 | fraction of the drawing size; only when `kind` is `radial`; group: Radial; label: Focal radius |
| `spread` | enum | `"pad"` | `pad`, `reflect`, `repeat` | not animatable; only when `kind` is `linear` or `radial` |
| `transform` | text | `""` |  | only when `kind` is `linear` or `radial` |
| `apply` | enum | `"fill"` | `fill`, `stroke` | not animatable; label: Apply to |
| `blend` | enum | `"normal"` | `normal`, `multiply`, `screen`, `overlay`, `darken`, `lighten`, `color-dodge`, `color-burn`, `hard-light`, `soft-light`, `difference`, `exclusion`, `hue`, `saturation`, `color`, `luminosity` | not animatable |
| `opacity` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "gradient-1",
  "type": "gradient",
  "params": {
    "kind": "linear",
    "from": "#09fdd1",
    "to": "#5c3cff",
    "fromOpacity": 1,
    "toOpacity": 1,
    "via": false,
    "viaColor": "#ffffff",
    "viaOpacity": 1,
    "midpoint": 0.5,
    "points": [
      [
        0.15,
        0.2
      ],
      [
        0.85,
        0.3
      ],
      [
        0.3,
        0.85
      ],
      [
        0.8,
        0.8
      ]
    ],
    "colors": [
      "#09fdd1",
      "#5c3cff",
      "#ff4fa3",
      "#ffd23f"
    ],
    "sharpness": 0.2,
    "angle": 90,
    "center": [
      0.5,
      0.5
    ],
    "radius": 0.5,
    "focus": [
      0.5,
      0.5
    ],
    "focalRadius": 0,
    "spread": "pad",
    "transform": "",
    "apply": "fill",
    "blend": "normal",
    "opacity": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
