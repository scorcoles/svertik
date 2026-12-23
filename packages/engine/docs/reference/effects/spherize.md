# Spherize

`type: "spherize"` · Deformer: moves the points of the drawing. · Editor menu: **Deform**.

Bulges (strength > 0) or pinches (strength < 0) what falls inside a circle. The edge of the circle does not move, so there is no jump with what is outside. At 100 % it is a sphere seen from the front; beyond (up to 400 %) it is a lens: the middle is magnified as many times more and the rest is squeezed against the edge. After Rigid Pieces, each marked element moves and turns as a plate instead of bending. A 3D solid swells whole towards a ball of that Radius round its middle, which it is at 100 % (a cube that becomes a sphere), or is pinched away from it.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | not on a 3D solid; group: Falloff |
| `radius` | number | `0.5` | min 0, max 2, step 0.01 | fraction of the drawing size; group: Falloff |
| `strength` | number | `0.5` | min -4, max 4, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "spherize-1",
  "type": "spherize",
  "params": {
    "center": [
      0.5,
      0.5
    ],
    "radius": 0.5,
    "strength": 0.5
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
