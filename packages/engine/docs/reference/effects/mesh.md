# Mesh

`type: "mesh"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **3D**.

The 3D model that an object of shape Model carries (made from a GLB file: drop it on the editor, or svertik model on the command line), with its own colours and pictures, or all in one colour (Colors: one). The object puts this effect in by itself: there is nothing to add by hand.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `mesh` | text | `""` |  | not animatable |
| `paint` | enum | `"model"` | `model`, `one` | not animatable; label: Colors |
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
  "id": "mesh-1",
  "type": "mesh",
  "params": {
    "mesh": "",
    "paint": "model",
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
