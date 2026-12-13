# Ink

`type: "ink"` · SVG filter: does not change the geometry; the browser applies it to the whole object after the rest of its stack. · Editor menu: **Filters**.

Ink: the drawing as printed or painted by hand, uneven. Mottle: large patches with more and less ink, Scale across. Dry: fine gaps where the ink did not reach, more where there is less ink (Grain: their size). Edge: the ink gathers along the outline, the inside lighter, as a wash of watercolour dries; with Mottle it gathers more in some stretches than in others. Streaks: bands with less ink and thin scratches along Angle, as a roller or a brush leaves them. Marks: Lift takes the ink away there; Stain lays more of it instead, in Color, mixed with the drawing as Blend says, Amount of it (dark patches, a darker rim, streaks of ink).

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `mottle` | number | `0.4` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `scale` | number | `120` | min 4, max 1000, step 1 | unit: px |
| `dry` | number | `0.2` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `grain` | number | `1.5` | min 0.5, max 12, step 0.05 | unit: px |
| `edge` | number | `0.3` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `width` | number | `8` | min 0.5, max 100, step 0.5 | unit: px; label: Edge width |
| `streaks` | number | `0` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `angle` | angle | `0` | degrees |  |
| `seed` | seed | `1` | integer |  |
| `marks` | enum | `"lift"` | `lift`, `stain` | not animatable |
| `color` | color | `"#1b1f3a"` | #rrggbb | only when `marks` is `stain` |
| `tint` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `marks` is `stain`; label: Amount |
| `blend` | enum | `"normal"` | `normal`, `multiply`, `screen`, `overlay`, `darken`, `lighten`, `color-dodge`, `color-burn`, `hard-light`, `soft-light`, `difference`, `exclusion`, `hue`, `saturation`, `color`, `luminosity` | not animatable; only when `marks` is `stain` |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "ink-1",
  "type": "ink",
  "params": {
    "mottle": 0.4,
    "scale": 120,
    "dry": 0.2,
    "grain": 1.5,
    "edge": 0.3,
    "width": 8,
    "streaks": 0,
    "angle": 0,
    "seed": 1,
    "marks": "lift",
    "color": "#1b1f3a",
    "tint": 1,
    "blend": "normal"
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
