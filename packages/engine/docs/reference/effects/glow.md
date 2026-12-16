# Glow

`type: "glow"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **Filters**.

A coloured halo around the drawing, behind it. From › Light: what is brighter than Threshold in the drawing gives off light of its own colour instead, over it and Size px around, as neon or a lamp does; at 0 % all of it does. Put it last, over a dark background.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `from` | enum | `"shape"` | `shape`, `light` | not animatable |
| `size` | number | `10` | min 0, max 200, step 0.5 | unit: px |
| `color` | color | `"#09fdd1"` | #rrggbb | only when `from` is `shape` |
| `threshold` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `from` is `light` |
| `strength` | number | `0.8` | min 0, max 3, step 0.05 |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "glow-1",
  "type": "glow",
  "params": {
    "from": "shape",
    "size": 10,
    "color": "#09fdd1",
    "threshold": 0.5,
    "strength": 0.8
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
