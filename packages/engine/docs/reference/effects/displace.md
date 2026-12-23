# Displace

`type: "displace"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **Filters**.

The edges tremble or ripple with organic noise. Evolution makes the noise change smoothly in its place (heat, water, smoke) and is back at its start at every whole number: animate it from 0 to 1 for a loop. Stripes, Waves and Grid repeat every Scale px across Pattern angle (0° gives vertical stripes). Phase slides the pattern one repeat per 360°. Direction moves the drawing independently by up to half Amount either way. Map › Object: another object is the map instead (it may be hidden, move, be a photo or carry filters of its own, Ink too): the drawing moves Amount × (value − ½) where the map is, the value its brightness there towards Direction (white pushes it that way, black the other, mid grey leaves it), or with Read › Red-green its red for x and its green for y. Where the map draws nothing, nothing moves.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `from` | enum | `"noise"` | `noise`, `object`, `stripes`, `waves`, `grid` | not animatable; label: Map |
| `source` | node | `""` | id of another node | not animatable; only when `from` is `object`; label: Object |
| `read` | enum | `"brightness"` | `brightness`, `red-green` | not animatable; only when `from` is `object` |
| `direction` | angle | `0` | degrees | only when `from` is `object` or `stripes` or `waves` or `grid` |
| `patternAngle` | angle | `0` | degrees | only when `from` is `stripes` or `waves` or `grid`; label: Pattern angle |
| `phase` | angle | `0` | degrees | only when `from` is `stripes` or `waves` or `grid` |
| `amount` | number | `12` | min 0, max 200, step 0.5 | unit: px; only when `area` is `all` or `radial` or `band` |
| `scale` | number | `40` | min 2, max 500, step 1 | unit: px; only when `from` is `noise` or `stripes` or `waves` or `grid` |
| `detail` | number | `2` | min 1, max 6, step 1 | only when `from` is `noise` |
| `seed` | seed | `1` | integer | only when `from` is `noise` |
| `evolution` | number | `0` | step 0.01 | only when `from` is `noise` |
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
  "id": "displace-1",
  "type": "displace",
  "params": {
    "from": "noise",
    "source": "",
    "read": "brightness",
    "direction": 0,
    "patternAngle": 0,
    "phase": 0,
    "amount": 12,
    "scale": 40,
    "detail": 2,
    "seed": 1,
    "evolution": 0,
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
