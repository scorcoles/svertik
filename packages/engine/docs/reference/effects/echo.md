# Echo

`type: "echo"` · Generator: makes new geometry (copies, pieces, cuts…). · Editor menu: **Repeat**.

Copies of the drawing as it was earlier in the animation, Delay seconds apart (negative: as it will be), behind it or in front (Order): animate its scale, position or shape and the echoes trail it. Each echo is an element (element.index 0 is the drawing, 1 the nearest echo), so an Each, a Color by index (palette or gradient), a Field or a Stagger after it styles them. Fade is how much of the previous echo's opacity each one keeps. Follow placement keeps the echoes where the object was then (its animated position, scale and turn); off, only the drawing's own changes echo. Before time 0 there is nothing to echo, unless Loop takes those times from the end of the timeline.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `count` | number | `8` | min 1, max 64, step 1 | label: Echoes |
| `delay` | number | `0.1` | min -5, max 5, step 0.01 | unit: s |
| `fade` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `order` | enum | `"back"` | `back`, `front` | not animatable |
| `follow` | boolean | `true` |  | label: Follow placement |
| `loop` | boolean | `false` |  |  |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "echo-1",
  "type": "echo",
  "params": {
    "count": 8,
    "delay": 0.1,
    "fade": 1,
    "order": "back",
    "follow": true,
    "loop": false
  }
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
