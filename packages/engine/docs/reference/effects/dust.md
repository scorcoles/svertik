# Dust

`type: "dust"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Repeat**.

Fills the drawing with dust: grains (circles, squares or irregular specks) that gather at the edge, a generator as Clone is. Density is highest at the edge and falls off over Falloff px, shaped by Curve, down to Interior deep inside. Edge: inside the shape, outside (a halo) or both. Each grain is an element: a Field › Image holding a Keep thins them out by a picture, Each or Color colour them, Noise, Wind or Explosion move them. Size, Size jitter and Edge size set their size; their colour comes from the source fill, or with Paint Color from their own Color. Opacity and Opacity jitter vary them, Distribution is random or even, and Source keeps or replaces the drawing. Seeded. Offset (px) lights it from the other side: the dust gathers in a crescent on the side Offset points to, as a ball shaded in dots. In svertikGL its grains are copies of one grain, one draw for hundreds of thousands.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `edge` | enum | `"inside"` | `inside`, `outside`, `both` | not animatable |
| `density` | number | `2000` | min 0, max 5000, step 10 |  |
| `falloff` | number | `40` | min 0.5, max 2000, step 0.5 | unit: px |
| `curve` | number | `1.5` | min 0.1, max 6, step 0.05 |  |
| `interior` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor |  |
| `offset` | point | `[0,0]` | [x, y], px | unit: px |
| `focus` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `focusCurve` | number | `1` | min 0.1, max 6, step 0.05 | label: Focus curve |
| `distribution` | enum | `"random"` | `random`, `even` | not animatable |
| `shape` | enum | `"circle"` | `circle`, `square`, `speck` | not animatable; label: Mark |
| `size` | number | `1.2` | min 0.05, max 50, step 0.05 | unit: px |
| `sizeJitter` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); label: Size jitter |
| `edgeSize` | number | `1` | min 0.1, max 4, step 0.05 | label: Edge size |
| `paint` | enum | `"source"` | `source`, `color` | not animatable |
| `color` | color | `"#000000"` | #rrggbb | only when `paint` is `color` |
| `blend` | enum | `"normal"` | `normal`, `multiply`, `screen`, `overlay`, `darken`, `lighten`, `color-dodge`, `color-burn`, `hard-light`, `soft-light`, `difference`, `exclusion`, `hue`, `saturation`, `color`, `luminosity` | not animatable |
| `opacity` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `opacityJitter` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); label: Opacity jitter |
| `source` | enum | `"keep"` | `keep`, `replace` | not animatable |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "dust-1",
  "type": "dust",
  "params": {
    "edge": "inside",
    "density": 2000,
    "falloff": 40,
    "curve": 1.5,
    "interior": 0,
    "center": [
      0.5,
      0.5
    ],
    "offset": [
      0,
      0
    ],
    "focus": 1,
    "focusCurve": 1,
    "distribution": "random",
    "shape": "circle",
    "size": 1.2,
    "sizeJitter": 0.5,
    "edgeSize": 1,
    "paint": "source",
    "color": "#000000",
    "blend": "normal",
    "opacity": 1,
    "opacityJitter": 0,
    "source": "keep",
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
