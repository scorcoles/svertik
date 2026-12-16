# Spider Web

`type: "spiderweb"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Draw**.

Spins a spider's web inside each closed figure, every thread an open line and an element of its own. Orb: Spokes threads out of Center (a fraction of the figure's box; it may be outside the figure or in a hole), a frame all along the outline and a spiral of Turns across them, each stretch bowed towards the centre by Sag. Tangle: Threads hung from side to side and from one another, as in a corner, dropping by Sag. Irregularity moves them off their regular places and Seed draws another web. The threads are cut at the outline. A Gradient colours them, and a Rope after it lets the web hang and swing as a net, its threads tied where they meet.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `web` | enum | `"orb"` | `orb`, `tangle` | not animatable; label: Type |
| `spokes` | number | `18` | min 3, max 64, step 1 | only when `web` is `orb` |
| `turns` | number | `12` | min 1, max 40, step 1 | only when `web` is `orb` |
| `threads` | number | `80` | min 2, max 400, step 1 | only when `web` is `tangle` |
| `sag` | number | `0.12` | min 0, max 0.5, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `irregularity` | number | `0.25` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `web` is `orb` |
| `seed` | seed | `1` | integer |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "spiderweb-1",
  "type": "spiderweb",
  "params": {
    "web": "orb",
    "spokes": 18,
    "turns": 12,
    "threads": 80,
    "sag": 0.12,
    "irregularity": 0.25,
    "center": [
      0.5,
      0.5
    ],
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
