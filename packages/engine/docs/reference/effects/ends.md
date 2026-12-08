# Ends

`type: "ends"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Draw**.

A round dot at the ends of every open path: At chooses its end, its start or both, Size is the dot's diameter in px, and Paint takes the path's stroke colour or a Color of its own. Each dot belongs to its path's element (a Clone copy's dots are that copy's). After a Rope: a head at the tip of every strand.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `at` | enum | `"end"` | `end`, `start`, `both` | not animatable |
| `size` | number | `8` | min 0, max 400, step 0.5 | unit: px |
| `paint` | enum | `"stroke"` | `stroke`, `color` | not animatable |
| `color` | color | `"#ffffff"` | #rrggbb | only when `paint` is `color` |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "ends-1",
  "type": "ends",
  "params": {
    "at": "end",
    "size": 8,
    "paint": "stroke",
    "color": "#ffffff"
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
