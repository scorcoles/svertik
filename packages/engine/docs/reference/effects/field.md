# Field

`type: "field"` · Effector: acts per element (letters, copies, pieces…), usually through nested effects. · Editor menu: **Effect**.

Field selector: the nested effects act more or less on each element depending on where it is relative to a shape (ellipse, plane, box, another object or a noise). Circle and Box take Width and Height; Linear fades over Distance; Object is full inside the outline of another object of the scene, as it is now (moving, hidden, a text), and fades over Distance outside it (with Outline only, full on the outline and fading over Distance to both sides: a band that follows the edge); Image weighs each element as bright as another object is under it (white full, black or nothing none: its fills, strokes, gradients and pictures as drawn now, hidden or moving, a photo too), Curve shaping the brightness and Invert taking the dark parts; Noise is a soft random pattern over the whole drawing (Frequency: how fine; Coverage: how much of it it reaches; Speed: how fast it changes, patches that come and go). Contain decides when an element counts as inside: its centre, all of it (full) or any part of it (partial). Move the field to sweep the drawing; Softness is how much of the edge is a transition and Curve how the weight crosses it. Blend joins its weight with that of the Field before it in the stack (Multiply: only where both reach; Add or Max: where either does; Subtract: a hole in the one before; Min: the weaker of the two), so several Fields make one area; a Field with nothing nested only passes its weight on. Decay (seconds) leaves a wake: an element the field has left loses its weight over that time instead of at once (while the scene plays on; a jump in time starts it again). In an Effector node the field is one place in the scene (fractions of the document) for all its targets.

Takes nested effects (`children`), weighted per element by its position. Nested effectors are not allowed.

## Parameters

| Param | Type | Default | Range | Notes |
| --- | --- | --- | --- | --- |
| `shape` | enum | `"circle"` | `circle`, `linear`, `box`, `object`, `image`, `noise` | not animatable |
| `target` | node | `""` | id of another node | only when `shape` is `object` or `image`; label: Object |
| `edge` | boolean | `false` |  | not animatable; only when `shape` is `object`; label: Outline only |
| `center` | point | `[0.5,0.5]` | [x, y], fractions of the box (0–1), shown as percentages in the editor | only when `shape` is `circle` or `linear` or `box` |
| `width` | number | `0.7` | min 0.01, max 4, step 0.01 | fraction of the drawing size; only when `shape` is `circle` or `box` |
| `height` | number | `0.7` | min 0.01, max 4, step 0.01 | fraction of the drawing size; only when `shape` is `circle` or `box` |
| `distance` | number | `0.35` | min 0.01, max 2, step 0.01 | fraction of the drawing size; only when `shape` is `linear` or `object` |
| `frequency` | number | `3` | min 0.1, max 40, step 0.1 | only when `shape` is `noise` |
| `coverage` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `shape` is `noise` |
| `speed` | number | `0` | min 0, max 10, step 0.01 | only when `shape` is `noise` |
| `seed` | seed | `1` | integer | only when `shape` is `noise` |
| `contain` | enum | `"center"` | `center`, `full`, `partial`, `points` | not animatable |
| `softness` | number | `0.5` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %); only when `shape` is `circle` or `linear` or `box` or `object` or `noise` |
| `curve` | enum | `"smooth"` | `smooth`, `linear`, `ease-in`, `ease-out`, `ease-in-out`, `expo-in`, `expo-out`, `bounce-out` | not animatable |
| `angle` | angle | `0` | degrees | only when `shape` is `circle` or `linear` or `box` |
| `invert` | boolean | `false` |  | not animatable |
| `amount` | number | `1` | min 0, max 1, step 0.01 | shown as a percentage in the editor (0.5 is 50 %) |
| `decay` | number | `0` | min 0, max 10, step 0.01 | unit: s; group: Decay |
| `time` | number | `0` | min 0, step 0.01 | unit: s; left out, it follows `scene.time`; group: Decay |
| `blend` | enum | `"normal"` | `normal`, `add`, `subtract`, `multiply`, `min`, `max` | not animatable |
| `unit` | enum | `"elements"` | `elements`, `words`, `lines` | not animatable |

Missing parameters take their default. Numbers and angles (and points and colours) can be animated with a track `{ on: "modifier", modifier: "<id>", param: "<name>" }` unless noted.

## In a scene

Inside a node's `stack` (effects run top to bottom):

```json
{
  "id": "field-1",
  "type": "field",
  "params": {
    "shape": "circle",
    "target": "",
    "edge": false,
    "center": [
      0.5,
      0.5
    ],
    "width": 0.7,
    "height": 0.7,
    "distance": 0.35,
    "frequency": 3,
    "coverage": 0.5,
    "speed": 0,
    "seed": 1,
    "contain": "center",
    "softness": 0.5,
    "curve": "smooth",
    "angle": 0,
    "invert": false,
    "amount": 1,
    "decay": 0,
    "time": {
      "$expr": "scene.time",
      "fallback": 0
    },
    "blend": "normal",
    "unit": "elements"
  },
  "children": [
    {
      "id": "twist-1",
      "type": "twist",
      "params": {
        "angle": 30
      }
    }
  ]
}
```

Generated from the schema of `@svertik/engine`. See [the index](../index.md).
