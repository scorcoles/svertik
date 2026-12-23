# Random Seed

`type: "randomseed"` · Effector: acts per element (letters, copies, pieces…), usually through nested effects. · Editor menu: **Effect**.

Gives each copy of a 3D solid a seed of its own for the effects after it: put it after a Clone 3D and before a Chisel, Noise or Crack, and every copy is cut, roughened or broken in its own way. Variants is how many different ones there are, dealt evenly among the copies: up to that many copies, no two are alike; each variant is one draw. After it, effects that bend a solid work on each copy by itself, not on the whole arrangement. Seed changes them all. Flat drawings are left as they are.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `variants` | number | `8` | min 1, max 64, step 1 |  |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "randomseed-1",
  "type": "randomseed",
  "params": {
    "variants": 8,
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
