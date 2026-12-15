# Blocks

`type: "blocks"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Glitch**.

Glitch: broken video compression. Blocks on a grid of macroblocks (Grid, px; Size: up to that many cells across) fall in a few rows when Clustering is high, as a line of the signal that failed, or anywhere when it is low. Each block moves sideways by up to Shift (on the grid), repeats the block beside it (Repeat: the smear of a lost frame) or comes out empty (Empty). Rate: a new pattern that many times a second (0: one for good); Seed: another one.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `count` | number | `14` | min 1, max 200, step 1 |  |
| `grid` | number | `16` | min 2, max 128, step 1 | unit: px |
| `size` | number | `4` | min 1, max 24, step 1 |  |
| `cluster` | number | `0.6` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); label: Clustering |
| `shift` | number | `48` | min 0, max 800, step 1 | unit: px |
| `repeat` | number | `0.3` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `empty` | number | `0.15` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `rate` | number | `0` | min 0, max 30, step 0.5 | unit: /s |
| `seed` | seed | `1` | integer |  |
| `time` | number | `0` | min 0, step 0.01 | unit: s; left out, it follows `scene.time`; group: Advanced |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "blocks-1",
  "type": "blocks",
  "params": {
    "count": 14,
    "grid": 16,
    "size": 4,
    "cluster": 0.6,
    "shift": 48,
    "repeat": 0.3,
    "empty": 0.15,
    "rate": 0,
    "seed": 1,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    }
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
