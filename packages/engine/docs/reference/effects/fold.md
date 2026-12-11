# Fold

`type: "fold"` · Deformer: moves the points of the drawing. · Editor menu: **Deform**.

The drawing as a sheet folded in pleats (a curtain, a fan): soft waves or sharp ones (Profile Sharp: /\/\/, an accordion), Folds across it, Depth (it is seen foreshortened where it turns away), Angle and Phase (animate it to make them travel). svertikGL lights each pleat from Light, lighter towards Highlight on the side facing it and darker towards Shadow on the other, with Shine on the crests, as much as Lighting says (0: the fold alone); SVG and the command line draw the folded shape alone.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `profile` | enum | `"soft"` | `soft`, `sharp` | not animatable |
| `folds` | number | `6` | min 0.5, max 60, step 0.5 |  |
| `depth` | number | `0.6` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `angle` | angle | `0` | degrees |  |
| `phase` | angle | `0` | degrees |  |
| `light` | angle | `200` | degrees |  |
| `lighting` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `shine` | number | `0.35` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `shadow` | color | `"#000000"` | #rrggbb |  |
| `highlight` | color | `"#ffffff"` | #rrggbb |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "fold-1",
  "type": "fold",
  "params": {
    "profile": "soft",
    "folds": 6,
    "depth": 0.6,
    "angle": 0,
    "phase": 0,
    "light": 200,
    "lighting": 1,
    "shine": 0.35,
    "shadow": "#000000",
    "highlight": "#ffffff"
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
