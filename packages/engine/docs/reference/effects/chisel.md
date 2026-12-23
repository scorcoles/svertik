# Chisel

`type: "chisel"` · Deformer: moves the points of the drawing. · Editor menu: **3D**.

Strikes a 3D solid flat here and there, as a stone is dressed: each of its Cuts takes off what stands out of a plane, Depth (a fraction of the solid) at most, all round it. Seed changes where they fall. A fraction of a cut is one not yet as deep, so animating Cuts hews it blow by blow. Before or after a Noise, whose Layers give it its grain.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `count` | number | `14` | min 0, max 64, step 1 | label: Cuts |
| `depth` | number | `0.08` | min 0, max 0.5, step 0.005 | fraction of the drawing size |
| `seed` | seed | `1` | integer | group: Variation |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "chisel-1",
  "type": "chisel",
  "params": {
    "count": 14,
    "depth": 0.08,
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
