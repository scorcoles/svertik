# Corrupt

`type: "corrupt"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Experimental**.

Glitch: the edge of the drawing breaks into pixels, as a damaged image does. On a grid of Pixel px, cells near the outline (up to Reach away, outside and inside) go wrong in clumps: outside they appear in a colour of Colors; inside they are painted over or, a Bite share of them, missing (cut out). Only stretches of the outline are touched (Coverage, in zones of Zone size), fewer cells the farther from it; Amount is how many. Cells of one colour are one element. Evolution changes which cells go wrong (animate it for a flicker). Surfaces only: lines pass as they are.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `pixel` | number | `8` | min 1, max 200, step 0.5 | unit: px |
| `reach` | number | `48` | min 0, max 600, step 1 | unit: px |
| `amount` | number | `0.6` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `coverage` | number | `0.35` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `zone` | number | `180` | min 4, max 2000, step 1 | unit: px; label: Zone size |
| `bite` | number | `0.3` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `palette` | palette | `["#ff0000","#00ff00","#0000ff","#00ffff","#ff00ff","#ffff00"]` | non-empty array of #rrggbb colors | not animatable; label: Colors |
| `evolution` | number | `0` | min 0, max 1000, step 0.01 |  |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "corrupt-1",
  "type": "corrupt",
  "params": {
    "pixel": 8,
    "reach": 48,
    "amount": 0.6,
    "coverage": 0.35,
    "zone": 180,
    "bite": 0.3,
    "palette": [
      "#ff0000",
      "#00ff00",
      "#0000ff",
      "#00ffff",
      "#ff00ff",
      "#ffff00"
    ],
    "evolution": 0,
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
