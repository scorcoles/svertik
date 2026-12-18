# Lift

`type: "lift"` · Deformer: moves the points of the drawing. · Editor menu: **Deform**.

Raises the drawing into a relief of smooth noise and shows it tilted, as a sheet held in front of the camera and leant back. Height (a fraction of the drawing's size), Frequency and Detail shape the relief, Evolution moves it and Seed changes it; Tilt leans it (0: seen from straight above, flat; towards 90: edge on), Turn sets the way it leans, Perspective makes what comes nearer larger, about Center. From Object takes the height from another object's brightness instead (white the highest: a hidden gradient, text or picture), Softness px soft at its edges: 0 sharp steps, more gentle slopes; Edge says where that slope lies: across the outline (Center), wholly Outside it (the object keeps its full height up to its outline) or Inside it (nothing rises past the outline; a Softness over half the object's thickness leaves it low). The noise's values are not used then. Points spread evenly over the sheet bunch up where it is seen edge on: after Dust, folds appear there by themselves, bright ridges of dust; lines become a landscape of wire. In svertikGL it bends the drawing on the GPU, after a Clone or Dust too. With a document light (Document › Lighting) it is shaded by its slopes, lit from that side.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `from` | enum | `"noise"` | `noise`, `object` | not animatable |
| `source` | node | `""` | id of another node | only when `from` is `object`; label: Object |
| `softness` | number | `12` | min 0, max 400, step 1 | unit: px; only when `from` is `object` |
| `edge` | enum | `"center"` | `center`, `outside`, `inside` | not animatable; only when `from` is `object` |
| `height` | number | `0.15` | min 0, max 1, step 0.005 | fraction of the drawing size |
| `scale` | number | `3` | min 0.1, max 40, step 0.1 | only when `from` is `noise`; label: Frequency |
| `octaves` | number | `3` | min 1, max 4, step 1 | only when `from` is `noise`; label: Detail |
| `tilt` | angle | `60` | degrees | group: View |
| `turn` | angle | `0` | degrees | group: View |
| `perspective` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: View |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | group: View |
| `evolution` | number | `0` | step 0.01 | only when `from` is `noise`; group: Variation |
| `seed` | seed | `1` | integer | only when `from` is `noise`; group: Variation |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "lift-1",
  "type": "lift",
  "params": {
    "from": "noise",
    "source": "",
    "softness": 12,
    "edge": "center",
    "height": 0.15,
    "scale": 3,
    "octaves": 3,
    "tilt": 60,
    "turn": 0,
    "perspective": 0,
    "center": [
      0.5,
      0.5
    ],
    "evolution": 0,
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
