# Scrape

`type: "scrape"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **Filters**.

Stretches a line of pixels through Center in the direction of Angle. Offset moves the sampling line. Amount extends it in px and pushes the rest of the picture along. Both sides extends it equally in both directions.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor |  |
| `angle` | angle | `0` | degrees |  |
| `offset` | number | `0` | min -2000, max 2000, step 0.5 | unit: px |
| `amount` | number | `80` | min 0, max 2000, step 0.5 | unit: px |
| `both` | boolean | `false` |  | label: Both sides |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "scrape-1",
  "type": "scrape",
  "params": {
    "center": [
      0.5,
      0.5
    ],
    "angle": 0,
    "offset": 0,
    "amount": 80,
    "both": false
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
