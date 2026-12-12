# Blur

`type: "blur"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **Filters**.

Blur in both directions or only one (motion blur: horizontal, vertical, or Angle, a line at any angle that turns with the object), on the whole drawing or only in an area. With an area the blur itself grows with it, from sharp to Amount (no double image between them). Area › Points: as many points as wanted, each with its own blur in px (Amount then hidden), moved and sized with its handles on the canvas; between them it blends by distance. The other filters with an Area take Points too.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `amount` | number | `4` | min 0, max 400, step 0.5 | unit: px; only when `area` is `all` or `radial` or `band` |
| `direction` | enum | `"both"` | `both`, `horizontal`, `vertical`, `angle` | not animatable |
| `along` | angle | `0` | degrees | only when `direction` is `angle`; label: Angle |
| `area` | enum | `"all"` | `all`, `radial`, `band`, `points` | not animatable; group: Area |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `area` is `radial` or `band`; group: Area |
| `radius` | number | `0.3` | min 0, max 2, step 0.01 | fraction of the drawing size; only when `area` is `radial` or `band`; group: Area |
| `falloff` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `area` is `radial` or `band`; group: Area |
| `angle` | angle | `0` | degrees | only when `area` is `band`; group: Area |
| `points` | points | `[[0.5,0.2,0],[0.5,0.8,24]]` | array of [x, y], fractions of the box (0–1), shown as percentages in the editor | not animatable; only when `area` is `points`; group: Area |
| `invert` | boolean | `false` |  | only when `area` is `radial` or `band`; group: Area |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "blur-1",
  "type": "blur",
  "params": {
    "amount": 4,
    "direction": "both",
    "along": 0,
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
        24
      ]
    ],
    "invert": false
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
