# Image Fill

`type: "imagefill"` · Style: changes colours or paint, not the geometry. · Editor menu: **Style**.

Fills each shape from a raster image object in the scene. Hide source is on by default: the image stays available as a fill but is not drawn or treated as a separate physics body. Turn it off to show the source object. Cover preserves proportions and crops, Contain preserves proportions and leaves the fill colour behind, and Stretch fills the whole shape. Local (default) keeps the picture on the drawing: Crack shards and Voronoi cells share one frame from the original bounds and carry their part as they move (with Gravity too), and each Clone copy shows the whole picture fitted to its drawing. World lays it over the document, and the shapes are windows on it. Rotation turns it; Repeat tiles it (Mirror turns every other tile over) on the GPU, while SVG draws one picture. Blend: normal puts it in place of what the fill had (a picture or a texture before it is gone); another mode lays it over that, blending with it (a gradient multiplied over a photo). Opacity, under it: how much of it is laid, what was there showing through. On a solid (a 3D shape, Extrude, Revolve, Inflate, Polyhedron) Local wraps it round the surface and turns with it: once round a ball or a ring, whole on each side of a cube, over the whole front of a text; a Material after it makes it a label on glass or a photo in chrome.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `source` | node | `""` | id of another node | not animatable |
| `hideSource` | boolean | `true` |  | not animatable; group: Source; label: Hide source |
| `fit` | enum | `"cover"` | `cover`, `contain`, `stretch` | not animatable |
| `scale` | number | `1` | min 0.1, max 5, step 0.01 | group: Adjust |
| `position` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | group: Adjust |
| `rotation` | angle | `0` | degrees | group: Adjust |
| `mapping` | enum | `"local"` | `local`, `world` | not animatable |
| `repeat` | enum | `"none"` | `none`, `repeat`, `mirror` | not animatable |
| `blend` | enum | `"normal"` | `normal`, `multiply`, `screen`, `overlay`, `darken`, `lighten`, `color-dodge`, `color-burn`, `hard-light`, `soft-light`, `difference`, `exclusion`, `hue`, `saturation`, `color`, `luminosity` | not animatable |
| `opacity` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "imagefill-1",
  "type": "imagefill",
  "params": {
    "source": "",
    "hideSource": true,
    "fit": "cover",
    "scale": 1,
    "position": [
      0.5,
      0.5
    ],
    "rotation": 0,
    "mapping": "local",
    "repeat": "none",
    "blend": "normal",
    "opacity": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
