# Ribs

`type: "ribs"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Repeat**.

Cuts the drawing like a body by parallel planes, Spacing px apart along Angle: each cut a rib standing up, as the ribs of a wing. Its foot is the cut line inside the drawing, its top that line raised by Thickness plus Lift × the body's height there; where that is nothing (Thickness 0 over flat ground) there is no rib, so a rib starts where something rises. Source Inflate: the drawing blown up as Relief's Inflate membrane (a hill on every lobe); Distance: a ridge along its middle; Image: another object's brightness (Map, white high, black flat, softened by Smoothing px), so a hidden white letter on black raises it in a sheet of stripes. Seen a little from above, the nearer ribs hide the ones behind; each rib is an element, the furthest first, so Color › Palette, Cast Shadow (shadows between them) and a Noise after it (waving them) act on every rib.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `source` | enum | `"inflate"` | `inflate`, `distance`, `image` | not animatable |
| `map` | node | `""` | id of another node | not animatable; only when `source` is `image` |
| `smoothing` | number | `0` | min 0, max 200, step 1 | unit: px; only when `source` is `image` |
| `spacing` | number | `14` | min 2, max 200, step 0.5 | unit: px |
| `angle` | angle | `0` | degrees |  |
| `lift` | number | `120` | min 0, max 1000, step 1 | unit: px |
| `thickness` | number | `2` | min 0, max 100, step 0.5 | unit: px |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "ribs-1",
  "type": "ribs",
  "params": {
    "source": "inflate",
    "map": "",
    "smoothing": 0,
    "spacing": 14,
    "angle": 0,
    "lift": 120,
    "thickness": 2
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
