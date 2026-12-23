# Ends

`type: "ends"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Draw**.

A round dot at the ends of every open path: At chooses its end, its start or both, Size is the dot's diameter in px, and Paint takes the path's stroke colour or a Color of its own. Each dot belongs to its path's element (a Clone copy's dots are that copy's). After a Rope: a head at the tip of every strand. Shape › Object puts another object at each end instead of a dot, in its own paint, its longest side Size px; Turn points its right side the way the path goes out. After a Clone 3D of a flat drawing the ends stand in its space: Orient faces them to the viewer, lays them on the surface the lines come out to (on a sphere of rays, on the sphere) or stands them along their line.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `at` | enum | `"end"` | `end`, `start`, `both` | not animatable |
| `shape` | enum | `"dot"` | `dot`, `object` | not animatable |
| `target` | node | `""` | id of another node | only when `shape` is `object`; label: Object |
| `orient` | enum | `"viewer"` | `viewer`, `surface`, `along` | not animatable; only on the copies of a Clone 3D |
| `turn` | boolean | `true` |  | only when `shape` is `object` and `orient` is `viewer` |
| `size` | number | `8` | min 0, max 400, step 0.5 | unit: px |
| `paint` | enum | `"stroke"` | `stroke`, `color` | not animatable; only when `shape` is `dot` |
| `color` | color | `"#ffffff"` | #rrggbb | only when `shape` is `dot` and `paint` is `color` |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "ends-1",
  "type": "ends",
  "params": {
    "at": "end",
    "shape": "dot",
    "target": "",
    "orient": "viewer",
    "turn": true,
    "size": 8,
    "paint": "stroke",
    "color": "#ffffff"
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
