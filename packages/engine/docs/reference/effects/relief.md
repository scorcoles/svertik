# Relief

`type: "relief"` · Style: changes colours or paint, not the geometry. · Editor menu: **Shaders**.

Depth and light over what a Texture or Image Fill before it paints, worked out per pixel on the GPU (svertikGL): Voronoi cells bulge, Noise becomes hills, Checker squares are bevelled, and a picture’s brightness is its height. Light angle and Elevation say where the light comes from (it stays put in the document, so a copy that turns shows it moving over its relief); Ambient, Specular and Roughness shape the shading and the shine. The shape stays flat for every other effect. SVG, Lottie and the command line leave it out.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `depth` | number | `12` | min 0, max 200, step 0.1 | unit: px |
| `angle` | angle | `225` | degrees | group: Light; label: Light angle |
| `elevation` | number | `40` | min 1, max 90, step 1 | unit: °; group: Light |
| `light` | color | `"#ffffff"` | #rrggbb | group: Light; label: Light color |
| `ambient` | number | `0.35` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Light |
| `specular` | number | `0.4` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Shine |
| `roughness` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Shine |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "relief-1",
  "type": "relief",
  "params": {
    "depth": 12,
    "angle": 225,
    "elevation": 40,
    "light": "#ffffff",
    "ambient": 0.35,
    "specular": 0.4,
    "roughness": 0.5
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
