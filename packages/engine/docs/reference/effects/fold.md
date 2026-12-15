# Fold

`type: "fold"` · Deformer: moves the points of the drawing. · Editor menu: **Deform**.

The drawing as a sheet folded in pleats (a curtain, a fan), soft waves or sharp ones (Profile Sharp: an accordion): Amount is how folded it is, as how much narrower it is seen (0 flat, 50 % half as wide, 1 closed up into its Origin; negative: folded the other way, each crest a crease and each crease a crest), Perspective (crests nearer and taller, creases shorter), Folds how many creases across it (1: folded once, through the Origin), Angle which way and Phase where (animate it to make them travel). svertikGL lights each pleat from Light, lighter towards Highlight on the side facing it and darker towards Shadow on the other, with Shine on the crests, as much as Lighting says (0: the fold alone); SVG and the command line draw the folded shape alone.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `profile` | enum | `"soft"` | `soft`, `sharp` | not animatable |
| `amount` | number | `0.5` | min -1, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `origin` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor |  |
| `folds` | number | `6` | min 1, max 60, step 1 |  |
| `perspective` | number | `0.3` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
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
    "amount": 0.5,
    "origin": [
      0.5,
      0.5
    ],
    "folds": 6,
    "perspective": 0.3,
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
