# Glass

`type: "glass"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **Filters**.

Fluted (reeded) glass in front of the drawing: ribs Rib width px wide, tilted by Angle, each one a lens. Profile Lens bends little in the middle of a rib and more towards its edges (thin seams, S-shaped edges); Wedge bends the same all across. Refraction is how much (0 clear glass, negative the other way), Shift pushes what is behind along the rib from one edge to the other, Frost blurs along the ribs. Animate Offset to slide the glass over a drawing that stays put. On the GPU, Dispersion splits red and blue at each rib; SVG leaves it out.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `width` | number | `40` | min 2, max 400, step 0.5 | unit: px; label: Rib width |
| `angle` | angle | `0` | degrees |  |
| `profile` | enum | `"lens"` | `lens`, `wedge` | not animatable |
| `refraction` | number | `1` | min -2, max 2, step 0.01 |  |
| `shift` | number | `0` | min -400, max 400, step 0.5 | unit: px |
| `offset` | number | `0` | min -10000, max 10000, step 0.5 | unit: px |
| `dispersion` | number | `0.15` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `frost` | number | `0` | min 0, max 100, step 0.5 | unit: px |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "glass-1",
  "type": "glass",
  "params": {
    "width": 40,
    "angle": 0,
    "profile": "lens",
    "refraction": 1,
    "shift": 0,
    "offset": 0,
    "dispersion": 0.15,
    "frost": 0
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
