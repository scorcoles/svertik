# Taper

`type: "taper"` · Deformer: moves the points of the drawing. · Editor menu: **Deform**.

Narrows (or widens) one end: the width across the axis changes along it. A 3D solid narrows all round towards one end of its Axis, to a point at 100 %.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `amount` | number | `0.5` | min -1, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `curve` | number | `0` | min -1, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `axis` | enum | `"vertical"` | `vertical`, `horizontal` | not animatable; not on a 3D solid |
| `along` | enum | `"y"` | `x`, `y`, `z` | not animatable; only on a 3D solid; label: Axis |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "taper-1",
  "type": "taper",
  "params": {
    "amount": 0.5,
    "curve": 0,
    "axis": "vertical",
    "along": "y"
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
