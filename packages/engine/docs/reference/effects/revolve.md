# Revolve

`type: "revolve"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **3D**.

Turns the drawing about an axis into a solid, as on a lathe: a half circle beside the axis makes a ball, a circle away from it a ring, a slanted line a cone. Axis: vertical or horizontal; At: where it stands across the drawing's box (0: its left or top edge; beyond it, away from the drawing). Sweep: how far round (less than 360°: an open solid, its ends closed with the profile when it is filled); Close gaps closes an open profile through the axis (its ends drawn in to it): no holes where its ends turn, and the cuts of an open sweep closed too; Segments: how many steps round. Seen turned in 3D (Rotate X, Rotate Y, Rotate Z, Perspective), its faces are drawn from the furthest to the nearest, each one an element, lit by the document's light (Document › Lighting; a default one when it is off): Shade is how much the light changes them.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `axis` | enum | `"vertical"` | `vertical`, `horizontal` | not animatable |
| `at` | number | `0` | min -3, max 3, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `sweep` | number | `360` | min 1, max 360, step 1 | unit: ° |
| `close` | boolean | `false` |  | label: Close gaps |
| `segments` | number | `32` | min 3, max 128, step 1 |  |
| `rotateX` | angle | `-25` | degrees | group: View; label: Rotate X |
| `rotateY` | angle | `-30` | degrees | group: View; label: Rotate Y |
| `rotateZ` | angle | `0` | degrees | group: View; label: Rotate Z |
| `perspective` | number | `3` | min 0.3, max 20, step 0.027777777777777776 | fraction of the drawing size; group: View; label: Focal length |
| `shade` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Light |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "revolve-1",
  "type": "revolve",
  "params": {
    "axis": "vertical",
    "at": 0,
    "sweep": 360,
    "close": false,
    "segments": 32,
    "rotateX": -25,
    "rotateY": -30,
    "rotateZ": 0,
    "perspective": 3,
    "shade": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
