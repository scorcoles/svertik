# Neon

`type: "neon"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **GL**.

Neon: turns what is painted before it (a Texture, an Image Fill, a gradient, a Marble, a whole group) into a glass ball of light. Coloring › Palette colours it by its brightness, from the first of Colors where it is darkest to the last where it is lightest; Speed makes the colours pass, whole areas changing from one to the next (0: still), Shift is where they start (200 % is a whole turn) and Repeat goes through them that many times, there and back (a smooth gradient: threads inside threads); Drawing keeps its own colours. Lens bends it as a glass ball as large as the drawing. Lines lights up where it changes, Body is how much is seen between the lines, Rim the light along the outline and Glow the light around. Put it last, over a dark background. svertikGL only: SVG, Lottie and the command line show the drawing as it is.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `coloring` | enum | `"palette"` | `palette`, `drawing` | not animatable |
| `colors` | palette | `["#0a0714","#3323a8","#14c79a","#160d33","#ff2f86","#ff9a3d"]` | non-empty array of #rrggbb colors | not animatable; only when `coloring` is `palette` |
| `shift` | number | `0` | min 0, max 2, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `coloring` is `palette` |
| `speed` | number | `0.15` | min -2, max 2, step 0.01 | unit: /s; shown as a percentage in the editor (0.5 is 50 %); only when `coloring` is `palette` |
| `time` | number | `0` | min 0, step 0.01 | unit: s; left out, it follows `scene.time`; only when `coloring` is `palette` |
| `repeat` | number | `1.5` | min 1, max 20, step 0.1 | only when `coloring` is `palette` |
| `body` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `lens` | number | `0.8` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `lines` | number | `3` | min 0, max 20, step 0.1 | group: Lines; label: Strength |
| `width` | number | `5` | min 0.5, max 40, step 0.5 | unit: px; group: Lines |
| `split` | number | `3` | min 0, max 40, step 0.5 | unit: px; group: Lines; label: RGB split |
| `rim` | number | `14` | min 0, max 60, step 0.5 | unit: px; group: Rim; label: Width |
| `rimColor` | color | `"#a9c4ff"` | #rrggbb | group: Rim; label: Color |
| `glow` | number | `2.5` | min 0, max 6, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); group: Glow; label: Strength |
| `size` | number | `70` | min 0, max 200, step 0.5 | unit: px; group: Glow |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "neon-1",
  "type": "neon",
  "params": {
    "coloring": "palette",
    "colors": [
      "#0a0714",
      "#3323a8",
      "#14c79a",
      "#160d33",
      "#ff2f86",
      "#ff9a3d"
    ],
    "shift": 0,
    "speed": 0.15,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    },
    "repeat": 1.5,
    "body": 0.5,
    "lens": 0.8,
    "lines": 3,
    "width": 5,
    "split": 3,
    "rim": 14,
    "rimColor": "#a9c4ff",
    "glow": 2.5,
    "size": 70
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
