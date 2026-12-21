# Inflate

`type: "inflate"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **3D**.

Blows the filled drawing up into a solid: two sheets sewn together along its outline (holes too) with air between them, higher where the drawing is wide, seen turned in 3D (Rotate X, Rotate Y, Rotate Z, Perspective). Amount is how much air (100 %: a circle becomes a ball; 0: flat), Back how much of it the sheet behind swells (0 %: flat, a relief), Roundness how it leaves the outline: straight up as a balloon, or sloping as a cushion. Detail is how fine its triangles are, smaller by themselves where the drawing is narrow. Each shape of the drawing (a letter, a piece of a logo) swells on its own, in its paint; lines with no fill are left out. Lit by the document's light (Document › Lighting; a default one when it is off): Shade is how much the light changes it.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `amount` | number | `0.6` | min 0, max 3, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `back` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `roundness` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `detail` | number | `32` | min 8, max 80, step 1 | not animatable |
| `rotateX` | angle | `-25` | degrees | group: View; label: Rotate X |
| `rotateY` | angle | `-30` | degrees | group: View; label: Rotate Y |
| `rotateZ` | angle | `0` | degrees | group: View; label: Rotate Z |
| `perspective` | number | `3` | min 0.3, max 20, step 0.027777777777777776 | fraction of the drawing size; group: View; label: Focal length |
| `pivot` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | group: View |
| `shade` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Light |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "inflate-1",
  "type": "inflate",
  "params": {
    "amount": 0.6,
    "back": 1,
    "roundness": 1,
    "detail": 32,
    "rotateX": -25,
    "rotateY": -30,
    "rotateZ": 0,
    "perspective": 3,
    "pivot": [
      0.5,
      0.5
    ],
    "shade": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
