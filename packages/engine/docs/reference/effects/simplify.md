# Simplify

`type: "simplify"` · Deformer: moves the points of the drawing. · Editor menu: **Deform**.

Redraws every path with fewer points: smooth curves that stay within Tolerance px of the drawing, with a corner wherever it turns more sharply than Corner angle. A drawn stroke keeps how it was drawn (element.speed, pressure, time). For hand-drawn strokes, imported SVGs or traced outlines with too many points. On a Path, Apply writes the result into the Path's own points and removes the effect (Undo restores it).

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `tolerance` | number | `2` | min 0, max 100, step 0.1 | unit: px |
| `corner` | number | `70` | min 0, max 180, step 1 | unit: °; label: Corner angle |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "simplify-1",
  "type": "simplify",
  "params": {
    "tolerance": 2,
    "corner": 70
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
