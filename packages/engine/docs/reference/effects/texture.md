# Texture

`type: "texture"` · Style: changes colours or paint, not the geometry. · Editor menu: **GL**.

A procedural pattern inside the fill, worked out per pixel on the GPU (svertikGL), in the colours of its list: Checker, Noise, Voronoi, Stripes, Rings, Contours (bands that follow the outline inwards, Size px apart, from the distance to it or the Inflate membrane's hills, up to a flat top after Levels; Offset moves the higher bands more, the outline still: seen from aside; for real stacked layers, Layers), Dots, Smoke, Marble, Wood, Strata (fine lines that follow the curves of a smooth relief, as in agate or layered rock: Lines is how many, Detail how much fine thread runs between them and Stretch how drawn out the curves are, along the pattern's Rotation; Size is how large each curve is), Caustics, Glitter, Bubbles, or Custom, a formula of your own (pixel.x, pixel.y, pixel.r, pixel.a in cells, pixel.t the Evolution, pixel.d how far inside the outline: 0 on it, 1 at the deepest point; noise2(x, y, z?) is smooth noise over a plane) that gives each pixel a value through the colours: bands of pixel.d follow the drawing's shape, as contour lines, and under a Relief the value is the height. Warp bends any of them with noise. Local keeps it on each shape (each Clone copy its own); World makes it one pattern across the document that the shapes are windows on. Animate Evolution with scene.time to make it move. Per copy, on the copies of a Clone or an Echo before it: each one that much further into the Evolution than the one before, so the pattern changes from copy to copy (copies that shrink one behind another: a tunnel whose colours run inwards). SVG, Lottie and the command line draw the fill colour instead. Blend: normal puts it in place of what the fill had (a picture or a texture before it is gone); another mode lays it over that, blending with it (a gradient multiplied over a photo). Opacity, under it: how much of it is laid, what was there showing through. Through, on a 3D solid, works the pattern out in space, as if the solid were made of it, and its surface shows a cut through it: no pinch at a ball's poles nor seams, each side of a cube goes on from the next (planks with their rings at the end, a block of marble). It takes the solid as it is at that place of the stack: after a Chisel the cuts bare the veins, before a Twist the veins are wrung with it (not for Contours). Per copy gives each copy of a Clone 3D its own vein.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `pattern` | enum | `"voronoi"` | `checker`, `noise`, `voronoi`, `stripes`, `rings`, `contours`, `dots`, `smoke`, `marble`, `wood`, `strata`, `caustics`, `glitter`, `bubbles`, `custom` | not animatable |
| `mapping` | enum | `"local"` | `local`, `world` | not animatable |
| `through` | boolean | `false` |  | not animatable; only on a 3D solid |
| `colors` | palette | `["#111114","#ff5a36","#f3ece0","#09fdd1"]` | non-empty array of #rrggbb colors | not animatable |
| `size` | number | `40` | min 1, max 600, step 1 | unit: px; group: Transform |
| `rotation` | angle | `0` | degrees | group: Transform |
| `offset` | point | `[0,0]` | [x, y], px | unit: px; group: Transform |
| `formula` | text | `"0.5 + 0.5 * sin(pixel.x * 6 + noise2(pixel.x, pixel.y, pixel.t) * 3)"` |  | only when `pattern` is `custom` |
| `source` | enum | `"distance"` | `distance`, `inflate` | not animatable; only when `pattern` is `contours` |
| `levels` | number | `0` | min 0, max 64, step 1 | only when `pattern` is `contours` |
| `lines` | number | `24` | min 1, max 200, step 1 | only when `pattern` is `strata` |
| `detail` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `pattern` is `strata` |
| `stretch` | number | `0.65` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `pattern` is `strata` |
| `contrast` | number | `1` | min 0, max 4, step 0.01 | only when `pattern` is `noise` or `smoke` or `marble` or `wood` or `strata` or `bubbles` or `custom` |
| `amount` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `pattern` is `stripes` or `rings` or `contours` or `dots` or `caustics` or `glitter` |
| `jitter` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `pattern` is `voronoi` or `caustics` or `bubbles` |
| `edge` | number | `2` | min 0, max 100, step 0.1 | unit: px; only when `pattern` is `voronoi` |
| `evolution` | number | `0` | step 0.01 |  |
| `copyStep` | number | `0` | step 0.001 | label: Per copy |
| `seed` | number | `1` | min 0, max 9999, step 1 |  |
| `warp` | number | `0` | min 0, max 4, step 0.01 | group: Warp |
| `warpScale` | number | `0.5` | min 0.02, max 8, step 0.01 | group: Warp; label: Warp size |
| `blend` | enum | `"normal"` | `normal`, `multiply`, `screen`, `overlay`, `darken`, `lighten`, `color-dodge`, `color-burn`, `hard-light`, `soft-light`, `difference`, `exclusion`, `hue`, `saturation`, `color`, `luminosity` | not animatable |
| `opacity` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |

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
    "through": false,
    "colors": [
      "#111114",
      "#ff5a36",
      "#f3ece0",
      "#09fdd1"
    ],
    "size": 40,
    "rotation": 0,
    "offset": [
      0,
      0
    ],
    "formula": "0.5 + 0.5 * sin(pixel.x * 6 + noise2(pixel.x, pixel.y, pixel.t) * 3)",
    "source": "distance",
    "levels": 0,
    "lines": 24,
    "detail": 0.5,
    "stretch": 0.65,
    "contrast": 1,
    "amount": 0.5,
    "jitter": 1,
    "edge": 2,
    "evolution": 0,
    "copyStep": 0,
    "seed": 1,
    "warp": 0,
    "warpScale": 0.5,
    "blend": "normal",
    "opacity": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
