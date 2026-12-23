# Bend

`type: "bend"` · Deformer: moves the points of the drawing. · Editor menu: **Deform**.

Curves the drawing like a sheet: the chosen axis becomes an arc of `angle` degrees. Positive angles bend the ends down (∩), negative ones up (∪). A 3D solid is bent whole along its Axis, into a horseshoe or a ring, its ends going towards Direction.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `angle` | angle | `90` | degrees |  |
| `axis` | enum | `"horizontal"` | `horizontal`, `vertical` | not animatable; not on a 3D solid |
| `along` | enum | `"y"` | `x`, `y`, `z` | not animatable; only on a 3D solid; label: Axis |
| `direction` | angle | `0` | degrees | only on a 3D solid |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "bend-1",
  "type": "bend",
  "params": {
    "angle": 90,
    "axis": "horizontal",
    "along": "y",
    "direction": 0
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
