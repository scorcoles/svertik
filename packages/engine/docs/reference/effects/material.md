# Material

`type: "material"` · Style: changes colours or paint, not the geometry. · Editor menu: **3D**.

What a solid is made of (a 3D shape, Extrude, Revolve, Inflate, Polyhedron, or Clone 3D of one), worked out per pixel on the GPU (svertikGL), in the document's light and over its own colour, a Texture, an Image Fill or a Marble. Glass lets what is behind it through, bent as a lens bends it: Refraction how much (1 not at all, 1.5 glass, 2.4 diamond), Thickness how far that carries it, Tint how much of the solid's colour it takes, Dispersion a rainbow where it bends most, and Picture how much an Image Fill before it covers the glass (100 %: a label stuck on it, 0: stained glass). Roughness frosts it, and spreads the shine. With Glass at 0 it is opaque: Metalness makes it metal (the reflection takes its colour), Iridescence a pearl or a soap film whose colours follow the slope (Film), Specular the light's shine. Studio: what it mirrors, a Sky and a Ground that meet at a Horizon (0: a sharp line), turned by Env rotation, with Spots round lights in it; Reflection how much. Glass shows everything painted before it and what shares its 3D space, another glass behind it too, but not its own back. On a flat drawing it does nothing (Relief is for those). SVG and other exports keep the plain solid.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `glass` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `refraction` | number | `1.5` | min 1, max 2.5, step 0.01 | group: Glass |
| `body` | number | `60` | min 0, max 600, step 1 | unit: px; group: Glass; label: Thickness |
| `tint` | number | `0.2` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Glass |
| `print` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Glass; label: Picture |
| `dispersion` | number | `0.3` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `roughness` | number | `0.1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Finish |
| `specular` | number | `0.8` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Finish |
| `metalness` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Finish |
| `iridescence` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Finish |
| `film` | number | `1` | min 0.1, max 4, step 0.01 | group: Finish |
| `reflection` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Studio |
| `sky` | color | `"#dfe8f5"` | #rrggbb | group: Studio |
| `ground` | color | `"#20242c"` | #rrggbb | group: Studio |
| `horizon` | number | `0.4` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Studio |
| `envRotation` | angle | `0` | degrees | group: Studio; label: Env rotation |
| `spots` | number | `0` | min 0, max 200, step 1 | group: Studio |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "material-1",
  "type": "material",
  "params": {
    "glass": 1,
    "refraction": 1.5,
    "body": 60,
    "tint": 0.2,
    "print": 1,
    "dispersion": 0.3,
    "roughness": 0.1,
    "specular": 0.8,
    "metalness": 0,
    "iridescence": 0,
    "film": 1,
    "reflection": 1,
    "sky": "#dfe8f5",
    "ground": "#20242c",
    "horizon": 0.4,
    "envRotation": 0,
    "spots": 0
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
