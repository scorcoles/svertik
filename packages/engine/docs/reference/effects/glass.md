# Glass

`type: "glass"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **Filters**.

Fluted (reeded) glass in front of the drawing: ribs Rib width px wide, tilted by Angle, each one a lens. Profile Lens bends little in the middle of a rib and more towards its edges (thin seams, S-shaped edges); Wedge bends the same all across. Refraction is how much (0 clear glass, negative the other way), Shift pushes what is behind along the rib from one edge to the other, Frost blurs along the ribs. It bends what is inside the drawing and keeps its outline; a drawing of lines alone has the lines themselves bent. Animate Offset to slide the glass over a drawing that stays put. On the GPU, Dispersion splits red and blue at each rib; Taper makes the ribs widest at Center and each one that much narrower outwards (Offset then makes them flow out of it); Bulge magnifies what is behind each rib along its length about Center, most in its middle, so each rib's part of the drawing has rounded ends. Layout Rings makes the ribs concentric rings around Center, with a round lens in the middle: Offset makes them flow out of it like ripples and Shift turns what is behind each ring along it. Layout Spokes makes Spokes ribs out of Center, wider outwards, turned by Angle (animate it to spin them); Shift and Bulge act along each spoke. Layout Blocks makes a grid of square lenses Rib width px across, as glass blocks, turned by Angle; Bulge magnifies each about its own middle. SVG leaves those out (Rings, Spokes and Blocks draw straight ribs there).

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `layout` | enum | `"straight"` | `straight`, `rings`, `spokes`, `blocks` | not animatable |
| `width` | number | `40` | min 2, max 400, step 0.5 | unit: px; only when `layout` is `straight` or `rings` or `blocks`; label: Rib width |
| `spokes` | number | `24` | min 2, max 360, step 1 | only when `layout` is `spokes` |
| `angle` | angle | `0` | degrees | only when `layout` is `straight` or `spokes` or `blocks` |
| `profile` | enum | `"lens"` | `lens`, `wedge` | not animatable |
| `refraction` | number | `1` | min -2, max 2, step 0.01 |  |
| `shift` | number | `0` | min -400, max 400, step 0.5 | unit: px |
| `offset` | number | `0` | min -10000, max 10000, step 0.5 | unit: px; only when `layout` is `straight` or `rings` or `blocks` |
| `dispersion` | number | `0.15` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `frost` | number | `0` | min 0, max 100, step 0.5 | unit: px |
| `taper` | number | `0` | min 0, max 0.9, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `layout` is `straight` or `rings` |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `layout` is `straight` or `rings` or `spokes` |
| `bulge` | number | `0` | min -1, max 1, step 0.01 |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "glass-1",
  "type": "glass",
  "params": {
    "layout": "straight",
    "width": 40,
    "spokes": 24,
    "angle": 0,
    "profile": "lens",
    "refraction": 1,
    "shift": 0,
    "offset": 0,
    "dispersion": 0.15,
    "frost": 0,
    "taper": 0,
    "center": [
      0.5,
      0.5
    ],
    "bulge": 0
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
