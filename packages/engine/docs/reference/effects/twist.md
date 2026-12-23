# Twist

`type: "twist"` · Deformer: moves the points of the drawing. · Editor menu: **Deform**.

A whirl: turns more the closer a point is to the center, and nothing at the edge of the radius. A 3D solid is wrung along its Axis instead, as a rag or a barley-sugar column: Angle is the turn from one end to the other, its middle staying still.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | not on a 3D solid; group: Falloff |
| `radius` | number | `0.6` | min 0, max 2, step 0.01 | fraction of the drawing size; not on a 3D solid; group: Falloff |
| `angle` | angle | `90` | degrees |  |
| `axis` | enum | `"y"` | `x`, `y`, `z` | not animatable; only on a 3D solid |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "twist-1",
  "type": "twist",
  "params": {
    "center": [
      0.5,
      0.5
    ],
    "radius": 0.6,
    "angle": 90,
    "axis": "y"
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
