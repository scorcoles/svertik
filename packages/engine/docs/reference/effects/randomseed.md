# Random Seed

`type: "randomseed"` · Effector: acts per element (letters, copies, pieces…), usually through nested effects. · Editor menu: **Effect**.

Gives each copy a seed of its own for the effects after it: put it after a Clone (or a Clone 3D) and before a Noise, Roughen, Crack or Chisel, and every copy is bent, roughened, broken or cut in its own way. Letters, tiles and pieces too. Variants is how many different ones there are, dealt evenly among the copies: up to that many copies, no two are alike; each variant is worked out once, so thousands of copies are cheap. After it, the effects with a seed that rework a drawing (and, on 3D solids, all those that bend them) work on each copy by itself, not on the whole arrangement. Seed changes them all.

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
