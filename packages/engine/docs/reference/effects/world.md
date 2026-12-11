# World

`type: "world"` · Style: changes colours or paint, not the geometry. · Editor menu: **GL**.

A small 3D world raymarched inside the fill on the GPU (svertikGL): a Sphere, Blobs that drift and melt together (Count, Blend; animate Evolution with scene.time) or an endless Lattice (Cell, Size), seen through its own camera (Distance, FOV, Rotation X/Y/Z) and lit as a Relief is (light, shine, reflection, metalness, iridescence). Background Fill shows the shape's colour where nothing is hit, Transparent nothing. Quality sets how far each ray looks; the cost grows with the area on screen. The shape stays flat for every other effect, and 3D never hides other objects. SVG, Lottie and the command line draw the fill colour instead.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `scene` | enum | `"blobs"` | `sphere`, `blobs`, `lattice` | not animatable |
| `colors` | palette | `["#ff5a36","#ffc857","#09fdd1","#4d8dff"]` | non-empty array of #rrggbb colors | not animatable |
| `count` | number | `5` | min 1, max 8, step 1 | only when `scene` is `blobs` |
| `blend` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `scene` is `blobs` |
| `evolution` | number | `0` | step 0.01 | only when `scene` is `blobs` |
| `cell` | number | `1.5` | min 0.5, max 10, step 0.01 | only when `scene` is `lattice` |
| `size` | number | `0.35` | min 0.05, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `scene` is `lattice` |
| `background` | enum | `"fill"` | `fill`, `transparent` | not animatable |
| `quality` | enum | `"medium"` | `low`, `medium`, `high` | not animatable |
| `distance` | number | `4` | min 1.2, max 30, step 0.01 | group: Camera |
| `fov` | number | `45` | min 10, max 120, step 1 | unit: °; group: Camera |
| `rotateX` | angle | `-20` | degrees | group: Camera; label: Rotation X |
| `rotateY` | angle | `30` | degrees | group: Camera; label: Rotation Y |
| `rotateZ` | angle | `0` | degrees | group: Camera; label: Rotation Z |
| `angle` | angle | `225` | degrees | group: Light; label: Light angle |
| `elevation` | number | `40` | min 1, max 90, step 1 | unit: °; group: Light |
| `light` | color | `"#ffffff"` | #rrggbb | group: Light; label: Light color |
| `ambient` | number | `0.35` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Light |
| `specular` | number | `0.4` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Shine |
| `roughness` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Shine |
| `reflection` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Finish |
| `metalness` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Finish |
| `sky` | color | `"#dfe8f5"` | #rrggbb | group: Finish |
| `ground` | color | `"#4a4642"` | #rrggbb | group: Finish |
| `envRotation` | angle | `0` | degrees | group: Finish; label: Env rotation |
| `iridescence` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Finish |
| `thickness` | number | `1` | min 0.1, max 4, step 0.01 | group: Finish |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "world-1",
  "type": "world",
  "params": {
    "scene": "blobs",
    "colors": [
      "#ff5a36",
      "#ffc857",
      "#09fdd1",
      "#4d8dff"
    ],
    "count": 5,
    "blend": 0.5,
    "evolution": 0,
    "cell": 1.5,
    "size": 0.35,
    "background": "fill",
    "quality": "medium",
    "distance": 4,
    "fov": 45,
    "rotateX": -20,
    "rotateY": 30,
    "rotateZ": 0,
    "angle": 225,
    "elevation": 40,
    "light": "#ffffff",
    "ambient": 0.35,
    "specular": 0.4,
    "roughness": 0.5,
    "reflection": 0,
    "metalness": 0,
    "sky": "#dfe8f5",
    "ground": "#4a4642",
    "envRotation": 0,
    "iridescence": 0,
    "thickness": 1
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
