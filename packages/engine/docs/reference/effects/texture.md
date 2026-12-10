# Texture

`type: "texture"` · Style: changes colours or paint, not the geometry. · Editor menu: **Shaders**.

A procedural pattern inside the fill, worked out per pixel on the GPU (svertikGL): Checker, Noise or Voronoi, in the colours of its list. Local keeps it on each shape (each Clone copy its own); World makes it one pattern across the document that the shapes are windows on. Animate Evolution with scene.time to make Noise and Voronoi move. SVG, Lottie and the command line draw the fill colour instead.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `pattern` | enum | `"voronoi"` | `checker`, `noise`, `voronoi` | not animatable |
| `mapping` | enum | `"local"` | `local`, `world` | not animatable |
| `colors` | palette | `["#111114","#ff5a36","#f3ece0","#09fdd1"]` | non-empty array of #rrggbb colors | not animatable |
| `size` | number | `40` | min 1, max 2000, step 1 | unit: px; group: Transform |
| `rotation` | angle | `0` | degrees | group: Transform |
| `offsetX` | number | `0` | step 1 | unit: px; group: Transform; label: Offset X |
| `offsetY` | number | `0` | step 1 | unit: px; group: Transform; label: Offset Y |
| `contrast` | number | `1` | min 0, max 4, step 0.01 | only when `pattern` is `noise` |
| `jitter` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `pattern` is `voronoi` |
| `edge` | number | `2` | min 0, max 100, step 0.1 | unit: px; only when `pattern` is `voronoi` |
| `evolution` | number | `0` | step 0.01 | only when `pattern` is `noise` or `voronoi` |
| `seed` | number | `1` | min 0, max 9999, step 1 | only when `pattern` is `noise` or `voronoi` |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "texture-1",
  "type": "texture",
  "params": {
    "pattern": "voronoi",
    "mapping": "local",
    "colors": [
      "#111114",
      "#ff5a36",
      "#f3ece0",
      "#09fdd1"
    ],
    "size": 40,
    "rotation": 0,
    "offsetX": 0,
    "offsetY": 0,
    "contrast": 1,
    "jitter": 1,
    "edge": 2,
    "evolution": 0,
    "seed": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
