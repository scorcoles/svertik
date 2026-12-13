# Network

`type: "network"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Draw**.

Draws elastic links between the shapes while leaving them in place. Nearest links each to its nearest neighbours; Mesh triangulates them all (a distributed net, every shape with a few neighbours), without the links longer than Max distance; Hubs makes some of them hubs spread over the set (Hubs, Seed), links every other to its nearest hub and the hubs to each other by the shortest tree (one hub: a star, a centralized net; several: a decentralized one). Links stay attached under Explosion, Gravity and Physics, sag with slack, and break when stretched past their resistance. Neighbour count, distance and link width are adjustable; links inherit the source colour, which Color or Tint can change after Network.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `mode` | enum | `"nearest"` | `nearest`, `mesh`, `hubs` | not animatable |
| `neighbors` | number | `2` | min 1, max 8, step 1 | only when `mode` is `nearest` |
| `hubs` | number | `5` | min 1, max 64, step 1 | only when `mode` is `hubs` |
| `seed` | seed | `1` | integer | only when `mode` is `hubs` |
| `maxDistance` | number | `180` | min 0, max 1200, step 5 | unit: px; only when `mode` is `nearest` or `mesh`; label: Max distance |
| `gap` | number | `2` | min 0, max 100, step 0.5 | unit: px; label: Edge gap |
| `elasticity` | number | `0.35` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `resistance` | number | `3` | min 1, max 8, step 0.1 |  |
| `width` | number | `1.5` | min 0.1, max 24, step 0.1 | unit: px; label: Link width |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "network-1",
  "type": "network",
  "params": {
    "mode": "nearest",
    "neighbors": 2,
    "hubs": 5,
    "seed": 1,
    "maxDistance": 180,
    "gap": 2,
    "elasticity": 0.35,
    "resistance": 3,
    "width": 1.5
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
