# Width Profile

`type: "widthprofile"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Draw**.

Turns the stroke into a filled band whose width changes along the path: constant, by the pen's pressure, by the hand's speed where it was drawn (a Pencil stroke's gesture; faster is thinner, down to Thinnest at Fast px/s), or by its direction, as a broad nib held at Nib angle (widest across it, Thinnest along it: calligraphy). Taper start and Taper end narrow it to a point over that many px at its ends; Ends are round or flat. The band takes the stroke's colour; a fill stays behind it. For brush and calligraphic strokes.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `width` | number | `12` | min 0, max 400, step 0.5 | unit: px |
| `by` | enum | `"speed"` | `constant`, `pressure`, `speed`, `angle` | not animatable |
| `nib` | number | `45` | min -180, max 180, step 1 | unit: °; only when `by` is `angle`; label: Nib angle |
| `thinnest` | number | `0.2` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `by` is `pressure` or `speed` or `angle` |
| `fast` | number | `2000` | min 10, max 20000, step 10 | unit: px/s; only when `by` is `speed` |
| `taperStart` | number | `0` | min 0, max 2000, step 1 | unit: px; label: Taper start |
| `taperEnd` | number | `0` | min 0, max 2000, step 1 | unit: px; label: Taper end |
| `cap` | enum | `"round"` | `round`, `butt` | not animatable; label: Ends |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "widthprofile-1",
  "type": "widthprofile",
  "params": {
    "width": 12,
    "by": "speed",
    "nib": 45,
    "thinnest": 0.2,
    "fast": 2000,
    "taperStart": 0,
    "taperEnd": 0,
    "cap": "round"
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
