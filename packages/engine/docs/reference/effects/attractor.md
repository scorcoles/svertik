# Attractor

`type: "attractor"` · Deformer: moves the points of the drawing. · Editor menu: **Deform**.

Pulls the drawing's points towards other objects (Targets, as they are now: they may be hidden or move), or towards Center when there are none. Strength is how hard, as a share of Reach; Repel pushes them away instead. Towards Outline (the default) measures from the targets' outlines: Repel clears their inside (all of it at full Strength) and keeps what is near away from their edges, the pull brings points onto the outline; Towards Center goes by the centre of each. Move › Elements (the default) shifts each element (Clone copy, letter, piece) whole, by where its centre goes: they gather or clear out without bending; Points bends the drawing itself. Dust's grains move whole: they leave a gap, never a smear. Reach (px) is how far it is felt, fading smoothly to nothing there. A point never goes past the target, and several targets pull one after another. Nothing is simulated. Nested in a Field with Contain › Points it acts only where the field is; after Rigid Pieces it moves each copy or piece whole instead of bending it. In svertikGL it is a GPU warp, after a Clone or Dust too.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `targets` | nodes | `[]` | array of node ids | not animatable |
| `to` | enum | `"outline"` | `center`, `outline` | not animatable; label: Towards |
| `move` | enum | `"elements"` | `elements`, `points` | not animatable |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor |  |
| `strength` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `repel` | boolean | `false` |  | not animatable |
| `reach` | number | `300` | min 1, max 4000, step 1 | unit: px |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "attractor-1",
  "type": "attractor",
  "params": {
    "targets": [],
    "to": "outline",
    "move": "elements",
    "center": [
      0.5,
      0.5
    ],
    "strength": 0.5,
    "repel": false,
    "reach": 300
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
