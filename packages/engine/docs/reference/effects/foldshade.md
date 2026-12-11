# Fold Shade

`type: "foldshade"` · Deformer: moves the points of the drawing. · Editor menu: **GL**.

Shades the drawing by how the deformers nested in it fold it: darker towards Shadow where they squeeze it, lighter towards Highlight where they stretch it (Direction: across, down or both), as a curtain or a folded sheet. Painted by svertikGL; SVG and the command line draw the deformation alone.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `amount` | number | `1` | min 0, max 4, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `direction` | enum | `"across"` | `across`, `down`, `both` | not animatable |
| `shadow` | color | `"#000000"` | #rrggbb |  |
| `light` | color | `"#ffffff"` | #rrggbb | label: Highlight |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "foldshade-1",
  "type": "foldshade",
  "params": {
    "amount": 1,
    "direction": "across",
    "shadow": "#000000",
    "light": "#ffffff"
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
