# Reaction

`type: "reaction"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **Experimental**.

A reaction-diffusion pattern (Turing's labyrinths, spots, holes, coral) grown over the drawing: its stripes Spacing apart where the drawing is dark and Dense times that where it is light, so the drawing's brightness is the map and the pattern what is seen (a white text on black: a word written in finer stripes). Speed is how many steps a frame; Draw, its outlines (Width) or the stripes filled, in Color over Background. Zones: other Objects (they may be hidden and move) where it fills in denser (Density above 0, up to Dense again) or is kept out (below 0, the stripes going round them), with a Softness px edge. It grows from the frame before: play it with Infinite time. svertikGL only; SVG shows the drawing as it is.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `pattern` | enum | `"labyrinth"` | `labyrinth`, `spots`, `holes`, `coral` | not animatable |
| `spacing` | number | `18` | min 4, max 120, step 0.5 | unit: px |
| `dense` | number | `0.45` | min 0.2, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `speed` | number | `12` | min 1, max 40, step 1 |  |
| `draw` | enum | `"lines"` | `lines`, `fill` | not animatable |
| `width` | number | `1.5` | min 0.25, max 12, step 0.25 | unit: px |
| `color` | color | `"#ffffff"` | #rrggbb |  |
| `background` | color | `"#000000"` | #rrggbb |  |
| `seed` | seed | `1` | integer |  |
| `zones` | nodes | `[]` | array of node ids | not animatable; group: Zones; label: Objects |
| `density` | number | `0.5` | min -1, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Zones |
| `softness` | number | `8` | min 0, max 200, step 0.5 | unit: px; group: Zones |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "reaction-1",
  "type": "reaction",
  "params": {
    "pattern": "labyrinth",
    "spacing": 18,
    "dense": 0.45,
    "speed": 12,
    "draw": "lines",
    "width": 1.5,
    "color": "#ffffff",
    "background": "#000000",
    "seed": 1,
    "zones": [],
    "density": 0.5,
    "softness": 8
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
