# Relief

`type: "relief"` · Style: changes colours or paint, not the geometry. · Editor menu: **GL**.

Depth and light over what a Texture or Image Fill before it paints, worked out per pixel on the GPU (svertikGL): Voronoi cells bulge, Noise becomes hills, Checker squares are bevelled, and a picture’s brightness is its height. Height › Object takes the height from another object’s brightness instead (Map: white stands out, black and nothing lie low), over any fill, a plain colour too: a picture, a text, a Texture or a gradient, hidden or moving, with its own filters (a Blur rounds its edges). Mapping Local lays it on the drawing, where its Image Fill’s picture is or covering its box; World leaves it where it is in the document. Inflate blows the drawing itself up from its outline like a soap film, smooth with no ridges, over those or over a plain fill: a circle becomes a sphere, a letter puffs up (up to 300 %, taller); Occlusion darkens it towards the outline, as where rounded things touch; Dome bulges the whole drawing, all its pieces, as one sphere over its box (a disc cut into Voronoi cells: pillows on a ball). Light angle and Elevation say where the light comes from (it stays put in the document, so a copy that turns shows it moving over its relief); Lights RGB puts three in its place, red from Light angle and green and blue a third of a turn further each: grey where the surface is flat and a hue for each way a slope faces (holographic folds; turn Light angle to run through them, Ambient at 0 for the strongest). Ambient, Specular and Roughness shape the shading and the shine. Finish: Reflection mirrors a studio around it (Sky above, Ground below, a bright horizon, turned by Env rotation; Horizon from a sharp line at 0 to soft at 100 %), Dispersion splits the mirrored studio by colour so a sharp horizon shows a rainbow along it, as in glass, Metalness makes it metal (the reflection takes its colour and its diffuse light goes), Iridescence adds a thin-film shimmer whose colours follow the slope (Thickness). Spots hangs that many round lights in the studio, in the light's colour. Mirrors cuts the surface into flat square tiles as a disco ball's: Tile px across (0: smooth), Gap px apart, each reflecting one point of the studio and leaning its own way by Tilt; a deformer after it (Twist, Wave, Spherize…) bends the tiles with the drawing, and turning Env rotation makes them sparkle. Parallax shifts the pattern or picture by its height, as if seen from View angle: animate the angle and the relief seems to have real depth. The shape stays flat for every other effect. SVG, Lottie and the command line leave it out. On a 3D solid (a 3D shape, Extrude, Revolve, Inflate, Polyhedron, or a Clone 3D of one) only Depth counts: the height of the Texture, Image Fill or Marble before it leans the solid’s own light at each pixel, for pores, cracks and grain with no more triangles; the light is the document’s, and Material says how it shines.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `height` | enum | `"own"` | `own`, `object` | not animatable; not on a 3D solid |
| `source` | node | `""` | id of another node | not animatable; not on a 3D solid; only when `height` is `object`; label: Map |
| `mapping` | enum | `"local"` | `local`, `world` | not animatable; not on a 3D solid; only when `height` is `object` |
| `depth` | number | `12` | min 0, max 200, step 0.1 | unit: px |
| `inflate` | number | `0` | min 0, max 3, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid |
| `occlusion` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid |
| `dome` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid |
| `angle` | angle | `225` | degrees | not on a 3D solid; group: Light; label: Light angle |
| `elevation` | number | `40` | min 1, max 90, step 1 | unit: °; not on a 3D solid; group: Light |
| `lights` | enum | `"one"` | `one`, `rgb` | not animatable; not on a 3D solid; group: Light |
| `light` | color | `"#ffffff"` | #rrggbb | not on a 3D solid; group: Light; label: Light color |
| `ambient` | number | `0.35` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid; group: Light |
| `specular` | number | `0.4` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid; group: Shine |
| `roughness` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid; group: Shine |
| `reflection` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid; group: Finish |
| `metalness` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid; group: Finish |
| `sky` | color | `"#dfe8f5"` | #rrggbb | not on a 3D solid; group: Finish |
| `ground` | color | `"#4a4642"` | #rrggbb | not on a 3D solid; group: Finish |
| `envRotation` | angle | `0` | degrees | not on a 3D solid; group: Finish; label: Env rotation |
| `horizon` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid; group: Finish |
| `dispersion` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid; group: Finish |
| `spots` | number | `0` | min 0, max 200, step 1 | not on a 3D solid; group: Finish |
| `iridescence` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid; group: Finish |
| `thickness` | number | `1` | min 0.1, max 4, step 0.01 | not on a 3D solid; group: Finish |
| `tile` | number | `0` | min 0, max 200, step 0.5 | unit: px; not on a 3D solid; group: Mirrors |
| `gap` | number | `1.5` | min 0, max 40, step 0.1 | unit: px; not on a 3D solid; group: Mirrors |
| `tilt` | number | `0.15` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); not on a 3D solid; group: Mirrors |
| `parallax` | number | `0` | min 0, max 100, step 0.1 | unit: px; not on a 3D solid; group: Parallax |
| `view` | angle | `270` | degrees | not on a 3D solid; group: Parallax; label: View angle |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "relief-1",
  "type": "relief",
  "params": {
    "height": "own",
    "source": "",
    "mapping": "local",
    "depth": 12,
    "inflate": 0,
    "occlusion": 0,
    "dome": 0,
    "angle": 225,
    "elevation": 40,
    "lights": "one",
    "light": "#ffffff",
    "ambient": 0.35,
    "specular": 0.4,
    "roughness": 0.5,
    "reflection": 0,
    "metalness": 0,
    "sky": "#dfe8f5",
    "ground": "#4a4642",
    "envRotation": 0,
    "horizon": 1,
    "dispersion": 0,
    "spots": 0,
    "iridescence": 0,
    "thickness": 1,
    "tile": 0,
    "gap": 1.5,
    "tilt": 0.15,
    "parallax": 0,
    "view": 270
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
